import {reconcileManualResolution} from './reconcileManualResolution.js';
import {processAnonymousPix} from './anonymousAsaasPix.js';
import {assertCommercialChargeAccess} from './commercialChargeAuthorization.js';
import {hasPermission} from './permissionService.js';
import { boletoInstructions } from './boletoInstructions.js';
import {query,transaction,pool} from '../database/pool.js';
import {check,installments,receive} from './saleHub.js';
import {decryptFinancialSecret} from './financeSecrets.js';
import {asaasAdapter} from './asaasAdapter.js';
import {financeAudit} from './financePayables.js';
import {moneyCents} from '../../../shared/finance.js';
import {asaasPaymentStatus,cancelledPayment,needsPaymentInstructions} from './asaasPaymentState.js';
import {missingBoletoCustomerFields,missingPixCustomerFields} from './chargeCustomerValidation.js';

export async function requestCharge(saleId,b,user){return transaction(async db=>{
 const sale=(await db.query('SELECT * FROM commercial_sales WHERE id=$1 FOR UPDATE',[saleId])).rows[0];
 if(b.automatic===true||b.commercial===true)assertCommercialChargeAccess(user,sale);else check(hasPermission(user,'finance.charges.issue'),'Sem autorização financeira para emitir cobranças.',403);
 check(sale?.status==='confirmed','Confirme a venda antes de emitir cobranças.',409);
 const slot=(await installments(db,saleId)).find(x=>x.installment===b.installment);
 check(slot&&Number(slot.remaining)>0&&slot.due,'Selecione uma parcela pendente com vencimento.');
 check(['BOLETO','PIX'].includes(b.method),'Forma bancária inválida.');
 check(b.method==='BOLETO'?slot.method==='bank_slip':slot.method==='pix','A cobrança deve respeitar a modalidade da parcela.',409);
 const integration=(await db.query(`SELECT i.*,a.active FROM finance_integrations i JOIN finance_accounts a ON a.id=i.account_id WHERE i.id=$1`,[b.integration_id])).rows[0];
 check(integration?.active&&integration.enabled&&integration.tested_at&&integration.provider==='asaas','Configure e teste a integração Asaas.');
 check(integration.environment==='production'&&integration.production_authorized,'Use apenas uma integração de produção homologada para vendas reais.',403);
 check(b.method==='PIX'?integration.pix_enabled:integration.boleto_enabled,'Habilite esta forma de cobrança nas preferências da integração.',403);
 check(b.confirmed===true,'Confirme a emissão da cobrança.');
 const current=(await db.query("SELECT id FROM finance_charges WHERE sale_id=$1 AND installment=$2 AND status<>'cancelled'",[saleId,b.installment])).rows[0];
 if(current)return current;
 if(b.replaces_charge_id){const replacement=(await db.query('SELECT id FROM finance_charges WHERE replaces_charge_id=$1',[b.replaces_charge_id])).rows[0];if(replacement)return replacement;}
 if(b.automatic===true){const cancelled=(await db.query("SELECT id FROM finance_charges WHERE sale_id=$1 AND installment=$2 AND status='cancelled' ORDER BY created_at DESC LIMIT 1",[saleId,b.installment])).rows[0];if(cancelled)return cancelled;}
 const anonymous=b.method==='PIX'&&!sale.customer_id;
 if(anonymous){check(sale.origin==='pdv'&&b.pix_window===true,'Pix sem identificação disponível apenas para vendas imediatas no PDV.',409);const pref=(await db.query('SELECT anonymous_pix_enabled,anonymous_pix_key FROM finance_asaas_preferences WHERE integration_id=$1',[integration.id])).rows[0];check(pref?.anonymous_pix_enabled&&pref.anonymous_pix_key,'Configure o Pix automático sem identificação na Asaas antes de finalizar.',409);}
 const result=(await db.query(`INSERT INTO finance_charges(sale_id,installment,account_id,integration_id,method,amount,due_on,actor,pix_expires_at,replaces_charge_id,anonymous_pix)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,CASE WHEN $9::boolean THEN now()+interval '5 minutes' ELSE NULL END,$10,$11) RETURNING id`,[saleId,b.installment,integration.account_id,integration.id,b.method,slot.remaining,slot.due,user.id,b.method==='PIX'&&b.pix_window===true,b.replaces_charge_id||null,anonymous])).rows[0];
 await financeAudit(db,saleId,'charge_requested',user,null,{...result,installment:b.installment});return result;
})}

export async function cancelCharge(id,user,reason=''){return transaction(async db=>{
 const row=(await db.query('SELECT * FROM finance_charges WHERE id=$1 FOR UPDATE',[id])).rows[0];check(row,'Cobrança não encontrada.',404);
 check(!['CONFIRMED','RECEIVED','RECEIVED_IN_CASH','REFUNDED','PARTIALLY_REFUNDED','REFUND_IN_PROGRESS'].includes(row.external_status)&&!['received','confirmed'].includes(row.status),'A cobrança possui pagamento. Confira o recebimento.',409);
 if(row.status==='cancelled')return row;
 const status=!row.attempted_at&&!row.external_id?'cancelled':'cancel_pending';
 await db.query('UPDATE finance_charges SET status=$2,next_attempt=now(),updated_at=now() WHERE id=$1',[id,status]);
 await financeAudit(db,row.sale_id,'charge_cancellation_requested',user,row,{status,reason});return {status};
})}

export async function cancelConfirmedCharge(id,user,body){
 check(body.confirmed===true&&typeof body.reason==='string'&&body.reason.trim().length>0&&body.reason.length<=2000,'Confirme o cancelamento e informe o motivo.');
 await cancelCharge(id,user,body.reason.trim());
 await processCharge(id);
 const row=(await query('SELECT status,failure FROM finance_charges WHERE id=$1',[id])).rows[0];
 check(row?.status==='cancelled',['received','confirmed'].includes(row?.status)?'Pagamento identificado. Solicite conferência financeira.':row?.failure||'Cancelamento ainda não confirmado pela instituição. Consulte novamente; a venda permanece ativa.',409);
 return row;
}

// A session advisory lock serializes each bank connection across workers and restarts.
export async function processCharge(chargeId=null){
 const client=await pool.connect();let locked=null;
 try{
  const integration=(await client.query(`SELECT DISTINCT i.* FROM finance_integrations i JOIN finance_charges c ON c.integration_id=i.id
   WHERE i.enabled AND i.provider='asaas' AND i.environment='production' AND i.production_authorized AND (i.boleto_enabled OR i.pix_enabled)
   AND c.next_attempt<=now() AND (c.status IN ('queued','uncertain','failed','issued','cancel_pending','processing','confirmed','cancelled') OR c.anonymous_pix AND c.status='received' OR c.manual_resolution IS NOT NULL AND c.status='review') AND ($1::uuid IS NULL OR c.id=$1) LIMIT 1`,[chargeId])).rows[0];
  if(!integration)return;
  if(!(await client.query('SELECT pg_try_advisory_lock(hashtext($1)) locked',['finance:'+integration.id])).rows[0].locked)return;
  locked=integration.id;
  const c=(await client.query(`SELECT *,due_on::text FROM finance_charges WHERE integration_id=$1 AND next_attempt<=now()
   AND (status IN ('queued','uncertain','failed','issued','cancel_pending','processing','confirmed','cancelled') OR anonymous_pix AND status='received' OR manual_resolution IS NOT NULL AND status='review') AND ($2::uuid IS NULL OR id=$2) ORDER BY next_attempt LIMIT 1`,[integration.id,chargeId])).rows[0];
  if(!c)return;
  const api=asaasAdapter({...decryptFinancialSecret(integration.credentials),environment:integration.environment});
  let payment;
  const pixExpired=Boolean(c.pix_expires_at)&&new Date(c.pix_expires_at).getTime()<=Date.now();
  try{
   if(c.manual_resolution&&c.status!=='cancel_pending'){await reconcileManualResolution(client,c,api);return;}
   if(c.anonymous_pix){await processAnonymousPix(client,c,integration,api,settleCharge);return;}
   if(c.external_id)payment=await api.get(c.external_id);
   else{
    const found=await api.find(c.id);check(!found.hasMore&&found.data.length<=1,'Mais de uma cobrança localizada para a referência.',409);
    payment=found.data[0];
    if(!payment&&c.attempted_at){
     await client.query("UPDATE finance_charges SET status='uncertain',failure='Emissão anterior sem confirmação. Conferência bancária necessária.',next_attempt=now()+CASE WHEN pix_expires_at IS NOT NULL THEN interval '5 seconds' ELSE interval '15 minutes' END WHERE id=$1",[c.id]);return;
    }
    if(!payment&&pixExpired){await client.query("UPDATE finance_charges SET status='cancelled',pix_expired_at=now(),payment_data='{}'::jsonb,next_attempt=now()+interval '1 year' WHERE id=$1",[c.id]);return;}
    if(!payment){
     const sale=(await client.query('SELECT * FROM commercial_sales WHERE id=$1',[c.sale_id])).rows[0];
     check(sale.status==='confirmed','Venda encerrada.');
     check(c.method==='PIX'?integration.pix_enabled:integration.boleto_enabled,'Forma de cobrança desabilitada.');
     const current=(await installments(client,c.sale_id)).find(s=>s.installment===c.installment);
     check(current&&moneyCents(current.remaining)===moneyCents(c.amount),'O saldo da parcela mudou.');
     let customer=sale.customer_snapshot||{};
     if(sale.customer_id){const currentCustomer=(await client.query('SELECT * FROM customers WHERE id=$1 AND is_active=true',[sale.customer_id])).rows[0];
      check(currentCustomer,'O cliente da venda está inativo ou indisponível. Confira o cadastro.',409);
      customer={...customer,id:currentCustomer.id,name:currentCustomer.name,tax_id:currentCustomer.tax_id,phone:currentCustomer.phone,whatsapp:currentCustomer.whatsapp,email:currentCustomer.email,address:{zip_code:currentCustomer.zip_code,street:currentCustomer.address,number:currentCustomer.address_number,complement:currentCustomer.complement,neighborhood:currentCustomer.neighborhood,city:currentCustomer.city,state:currentCustomer.state}};}
     const tax=String(customer.tax_id||'').replace(/\D/g,'');
     const missing=c.method==='BOLETO'?missingBoletoCustomerFields(customer):missingPixCustomerFields(customer);
     check(!missing.length,'Complete o cadastro do cliente para cobrança: '+missing.join(', ')+'.');
     const preferences=(await client.query('SELECT interest,fine,discount,notifications_enabled FROM finance_asaas_preferences WHERE integration_id=$1',[integration.id])).rows[0]||{};
     const link=(await client.query('SELECT external_id FROM finance_asaas_customer_links WHERE integration_id=$1 AND customer_id=$2',[integration.id,sale.customer_id])).rows[0];
     let remote=link?await api.customer(link.external_id):null;
     if(remote)check(String(remote.cpfCnpj||'').replace(/\D/g,'')===tax,'CPF/CNPJ diverge do cliente vinculado à Asaas.',409);
     if(!remote){const matches=await api.customers(tax);check(!matches.hasMore&&matches.data.length<=1,'Confira os cadastros do cliente na instituição.');remote=matches.data[0];}
     const contactPhone=String(customer.phone||'').replace(/\D/g,'');
     const contactWhatsApp=String(customer.whatsapp||'').replace(/\D/g,'');
     if(!remote)remote=await api.createCustomer({name:customer.name||sale.customer_name_snapshot,cpfCnpj:tax,email:customer.email||undefined,phone:contactPhone.length===10?contactPhone:undefined,mobilePhone:contactWhatsApp.length===11?contactWhatsApp:contactPhone.length===11?contactPhone:undefined,postalCode:customer.address?.zip_code?.replace(/\D/g,''),address:customer.address?.street,addressNumber:customer.address?.number,complement:customer.address?.complement||undefined,province:customer.address?.neighborhood,externalReference:sale.customer_id||sale.id,notificationDisabled:preferences.notifications_enabled!==true});
     check(remote?.id,'A Asaas não confirmou o cliente.',502);
     check(!remote.name||remote.name.trim().toLocaleLowerCase('pt-BR')===customer.name.trim().toLocaleLowerCase('pt-BR'),'Nome do cliente diverge do cadastro Asaas. Confira antes de emitir.',409);
     if(!remote.postalCode&&customer.address?.zip_code)remote=await api.updateCustomer(remote.id,{postalCode:customer.address.zip_code.replace(/\D/g,''),address:customer.address.street,addressNumber:customer.address.number,province:customer.address.neighborhood});
     await client.query(`INSERT INTO finance_asaas_customer_links(integration_id,customer_id,external_id) VALUES($1,$2,$3)
      ON CONFLICT(integration_id,customer_id) DO UPDATE SET updated_at=now() WHERE finance_asaas_customer_links.external_id=EXCLUDED.external_id`,[integration.id,sale.customer_id,remote.id]);
     check(preferences.notifications_enabled===true||remote.notificationDisabled===true,'As notificações deste cliente estão ativas na Asaas. Confira o cadastro antes de emitir.');
     const marked=await client.query("UPDATE finance_charges SET status='processing',attempted_at=now() WHERE id=$1 AND status IN ('queued','failed') AND attempted_at IS NULL RETURNING id",[c.id]);
     if(!marked.rowCount)return;
     payment=await api.create({customer:remote.id,billingType:c.method,value:Number(c.amount),dueDate:String(c.due_on).slice(0,10),externalReference:c.id,description:'Venda '+sale.sale_number,postalService:false,...(preferences.interest?{interest:preferences.interest}:{}),...(preferences.fine?{fine:preferences.fine}:{}),...(preferences.discount?{discount:preferences.discount}:{})});
    }
   }
   check(payment.externalReference===c.id&&moneyCents(payment.value)===moneyCents(c.amount),'Cobrança retornada diverge da solicitação.',409);
   const counterSlot=c.pix_expires_at?(await installments(client,c.sale_id)).find(slot=>slot.installment===c.installment):null;
   const counterPaid=counterSlot&&Number(counterSlot.remaining)<=0;
   if((pixExpired||counterPaid)&&!cancelledPayment(payment)&&!['CONFIRMED','RECEIVED','REFUNDED','PARTIALLY_REFUNDED'].includes(payment.status)&&c.status!=='cancelled'){c.status='cancel_pending';await client.query("UPDATE finance_charges SET status='cancel_pending',updated_at=now() WHERE id=$1",[c.id]);}
   if(c.status==='cancel_pending'&&!cancelledPayment(payment)&&!['CONFIRMED','RECEIVED','REFUNDED','PARTIALLY_REFUNDED'].includes(payment.status)){
    const result=await api.cancel(payment.id);check(result?.deleted===true,'Cancelamento ainda não confirmado.');
    const paymentId=payment.id;payment=await api.get(paymentId);check(payment?.id===paymentId&&cancelledPayment(payment),'A Asaas ainda não confirmou a exclusão. Consulte novamente.',502);
   }
   const remoteStatus=asaasPaymentStatus(payment);
   const status=cancelledPayment(payment)?'cancelled':['RECEIVED','CONFIRMED'].includes(payment.status)?payment.status.toLowerCase():c.status==='cancelled'&&c.external_status!=='RESTORE_PENDING'?'cancelled':'issued';
   await client.query(`UPDATE finance_charges SET external_id=$2,external_status=$3,status=CASE WHEN status='cancel_pending' AND $4='issued' THEN status ELSE $4 END,payment_data=$5,failure=NULL,updated_at=now(),next_attempt=CASE WHEN $4='cancelled' THEN now()+interval '1 year' ELSE now()+interval '15 minutes' END WHERE id=$1`,[c.id,payment.id,status==='cancelled'?'DELETED':remoteStatus,status,status==='cancelled'?{}:{invoiceUrl:payment.invoiceUrl,bankSlipUrl:payment.bankSlipUrl,value:payment.value,netValue:payment.netValue,paymentDate:payment.paymentDate,creditDate:payment.creditDate,interest:payment.interest,fine:payment.fine,pix:payment.pix}]);
   if(c.pix_expires_at){await client.query("UPDATE finance_charges SET pix_expired_at=CASE WHEN status='cancelled' AND pix_expires_at<=now() THEN COALESCE(pix_expired_at,now()) ELSE pix_expired_at END,next_attempt=CASE WHEN status IN ('issued','confirmed','cancel_pending','uncertain') THEN now()+interval '5 seconds' ELSE next_attempt END WHERE id=$1",[c.id]);}
   if(status==='received'&&(integration.auto_receipts_enabled||c.method==='PIX'))await settleCharge(c,payment);
   if(c.method==='BOLETO'&&status==='issued'&&needsPaymentInstructions(payment)){
    try{const instructions=await boletoInstructions(api,payment);if(instructions)await client.query('UPDATE finance_charges SET payment_data=payment_data || $2::jsonb WHERE id=$1',[c.id,JSON.stringify(instructions)]);}
    catch{await client.query("UPDATE finance_charges SET failure='Cobrança emitida; linha digitável temporariamente indisponível.' WHERE id=$1",[c.id]);}
   }
   if(c.method==='PIX'&&status==='issued'&&needsPaymentInstructions(payment)){
    try{const pix=await api.pix(payment.id);await client.query("UPDATE finance_charges SET payment_data=payment_data || $2::jsonb WHERE id=$1",[c.id,JSON.stringify({pix:{payload:pix.payload,encodedImage:pix.encodedImage,expirationDate:pix.expirationDate}})])}
    catch{await client.query("UPDATE finance_charges SET failure='Situação atualizada; QR Code Pix temporariamente indisponível.' WHERE id=$1",[c.id])}
   }
  }catch(e){
   if(c.manual_resolution){
    await client.query("UPDATE finance_charges SET failure='Conferência manual preservada; consulta bancária posterior indisponível. Conferência administrativa necessária.',next_attempt=now()+interval '15 minutes' WHERE id=$1",[c.id]);return;
   }
   await client.query(`UPDATE finance_charges SET status=CASE WHEN status IN ('cancel_pending','cancelled') THEN status WHEN attempted_at IS NOT NULL THEN 'uncertain' ELSE 'failed' END,failure=$2,next_attempt=now()+CASE WHEN pix_expires_at IS NOT NULL THEN interval '5 seconds' ELSE interval '15 minutes' END,updated_at=now() WHERE id=$1`,[c.id,e.status?e.message:'Falha na comunicação com a instituição.']);
  }
 }finally{if(locked)await client.query('SELECT pg_advisory_unlock(hashtext($1))',['finance:'+locked]);client.release()}
}
let running=false,pixRunning=false;
export async function pollCounterPix(){
 const pending=(await query("SELECT id FROM finance_charges WHERE pix_expires_at IS NOT NULL AND next_attempt<=now() AND status IN ('queued','issued','confirmed','uncertain','processing','failed','cancel_pending') ORDER BY next_attempt LIMIT 10")).rows;
 for(const charge of pending)await processCharge(charge.id);
}
async function settleCharge(c,payment){return transaction(async db=>{
 await db.query('SELECT id FROM commercial_sales WHERE id=$1 FOR UPDATE',[c.sale_id]);
 if((await db.query('SELECT 1 FROM sale_receipts WHERE id=$1',[c.id])).rowCount)return;
 const slot=(await installments(db,c.sale_id)).find(x=>x.installment===c.installment);
 const date=String(payment.paymentDate||payment.confirmedDate||payment.clientPaymentDate||'').slice(0,10);
 // A manual receipt or an amount change requires review instead of a second receipt.
 const manual=(await db.query(`SELECT 1 FROM sale_allocations a JOIN sale_receipts r ON r.id=a.receipt_id WHERE r.sale_id=$1 AND a.installment=$2 AND r.reversed_at IS NULL LIMIT 1`,[c.sale_id,c.installment])).rowCount;
 if(manual||!slot||moneyCents(slot.remaining)!==moneyCents(c.amount)||!/^\d{4}-\d{2}-\d{2}$/.test(date)){
  await db.query("UPDATE finance_charges SET status='review',failure='Pagamento confirmado pela instituição; conferir recebimentos existentes antes de baixar.' WHERE id=$1",[c.id]);return;
 }
 await receive(c.sale_id,{key:c.id,amount:c.amount,date,method:c.method==='PIX'?'Pix':'Boleto',note:'Recebimento bancário confirmado · '+payment.id,installment:c.installment,reviewed:true},c.actor,db);
 await financeAudit(db,c.sale_id,'bank_receipt_registered',{id:c.actor},null,{charge:c.id,gross:payment.value,net:payment.netValue,fee:Number(payment.value)-Number(payment.netValue),externalId:payment.id});
})}
export function startFinanceWorker(){
 const timer=setInterval(async()=>{if(running)return;running=true;try{await processCharge()}catch{console.error('Processamento financeiro temporariamente indisponível.')}finally{running=false}},30000);timer.unref();const pixTimer=setInterval(async()=>{if(pixRunning)return;pixRunning=true;try{await pollCounterPix()}catch{console.error('Consulta Pix de balcão temporariamente indisponível.')}finally{pixRunning=false}},5000);pixTimer.unref();return {stop(){clearInterval(timer);clearInterval(pixTimer)}};
}
