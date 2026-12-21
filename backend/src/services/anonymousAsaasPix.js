import {check,installments} from './saleHub.js';
import {moneyCents} from '../../../shared/finance.js';
export async function activePixKeys(api){let keys=[],offset=0;for(let page=0;page<100;page++){const response=await api.pixKeys(offset);check(Array.isArray(response.data),'Não foi possível confirmar as chaves Pix.');keys.push(...response.data.filter(x=>x.status==='ACTIVE'));if(!response.hasMore)return keys;check(response.data.length>0,'Paginação das chaves Pix não confirmada.');offset+=response.data.length}throw Error('Listagem de chaves Pix excedeu o limite de segurança.');}
export function verifyStaticPayment(payment,c){check(payment?.pixQrCodeId===c.pix_qr_code_id&&payment.billingType==='PIX'&&moneyCents(payment.value)===moneyCents(c.amount),'Pagamento Pix divergente. Solicite conciliação financeira.',409);}
export async function processAnonymousPix(db,c,integration,api,settle){
 const preferences=(await db.query('SELECT anonymous_pix_enabled,anonymous_pix_key FROM finance_asaas_preferences WHERE integration_id=$1',[integration.id])).rows[0];
 const sale=(await db.query('SELECT * FROM commercial_sales WHERE id=$1',[c.sale_id])).rows[0];
 check(sale,'Venda indisponível.');
 let payment=null;
 if(!c.pix_qr_code_id){
  if(c.attempted_at){
   // Without the returned QR ID there is no documented endpoint to recover an unpaid QR by reference.
   await db.query("UPDATE finance_charges SET status=CASE WHEN status='cancel_pending' THEN status ELSE 'uncertain' END,failure='QR Code sem identificação confirmada. Regeneração bloqueada; solicite conciliação na Asaas.',next_attempt=now()+interval '15 minutes' WHERE id=$1",[c.id]);return;
  }
  if(c.status==='cancel_pending'||new Date(c.pix_expires_at)<=new Date()){
   await db.query("UPDATE finance_charges SET status='cancelled',pix_expired_at=CASE WHEN pix_expires_at<=now() THEN now() ELSE NULL END,next_attempt=now()+interval '1 year' WHERE id=$1",[c.id]);return;
  }
  check(sale.status==='confirmed'&&preferences?.anonymous_pix_enabled&&preferences.anonymous_pix_key,'Configure e habilite o Pix automático sem identificação na integração Asaas.',409);
  const keys=await activePixKeys(api);check(keys.some(x=>x.key===preferences.anonymous_pix_key),'A chave Pix selecionada não está ativa na Asaas.',409);
  const slot=(await installments(db,c.sale_id)).find(x=>x.installment===c.installment);check(slot&&moneyCents(slot.remaining)===moneyCents(c.amount),'O saldo da condição mudou.',409);
  const marked=await db.query("UPDATE finance_charges SET status='processing',attempted_at=now() WHERE id=$1 AND attempted_at IS NULL AND status IN ('queued','failed') RETURNING id",[c.id]);if(!marked.rowCount)return;
  const qr=await api.createStaticPix({addressKey:preferences.anonymous_pix_key,description:'Venda '+sale.sale_number,value:Number(c.amount),format:'ALL',expirationSeconds:300,allowsMultiplePayments:false,externalReference:c.sale_id+':'+c.id});
  // Persist identity before validating presentation fields so a malformed response can still be invalidated safely.
  check(typeof qr.id==='string'&&qr.id.length>0,'A Asaas não confirmou o identificador do QR Code.',502);
  c.pix_qr_code_id=qr.id;
  await db.query('UPDATE finance_charges SET pix_qr_code_id=$2,updated_at=now() WHERE id=$1',[c.id,qr.id]);
  check(qr.externalReference===c.sale_id+':'+c.id&&qr.allowsMultiplePayments===false&&qr.payload&&qr.encodedImage&&qr.expirationDate,'A Asaas não confirmou as condições do QR Code. Solicite consulta e invalidação.',502);
  await db.query("UPDATE finance_charges SET status='issued',external_status='AWAITING_PAYMENT',payment_data=$2,failure=NULL,next_attempt=now()+interval '5 seconds',updated_at=now() WHERE id=$1",[c.id,{value:Number(c.amount),pix:{payload:qr.payload,encodedImage:qr.encodedImage,expirationDate:qr.expirationDate}}]);
  return;
 }
 async function findPayment(){
  const found=await api.staticPixPayments(c.pix_qr_code_id);check(!found.hasMore&&Array.isArray(found.data)&&found.data.length<=1,'Mais de um pagamento para o QR Code. Solicite conciliação.',409);
  if(!found.data.length)return null;const remote=await api.get(found.data[0].id);verifyStaticPayment(remote,c);return remote;
 }
 payment=await findPayment();
 const currentSlot=(await installments(db,c.sale_id)).find(x=>x.installment===c.installment);
 const closing=!currentSlot||Number(currentSlot.remaining)<=0||c.status==='cancel_pending'||new Date(c.pix_expires_at)<=new Date()||sale.status!=='confirmed';
 if(closing&&!c.pix_invalidated_at){
  // A successful HTTP response alone is insufficient: the documented body must confirm ID and deletion.
  const removed=await api.deleteStaticPix(c.pix_qr_code_id);check(removed.id===c.pix_qr_code_id&&removed.deleted===true,'A Asaas ainda não confirmou a invalidação do QR Code.',409);
  await db.query('UPDATE finance_charges SET pix_invalidated_at=now() WHERE id=$1',[c.id]);c.pix_invalidated_at=new Date();
  payment=await findPayment();
 }
 if(payment){
  if(['REFUNDED','PARTIALLY_REFUNDED','REFUND_IN_PROGRESS'].includes(payment.status)||sale.status!=='confirmed'){
   await db.query("UPDATE finance_charges SET status='review',external_id=$2,external_status=$3,failure='Movimentação bancária identificada. Solicite conferência financeira; nenhum valor foi apagado ou devolvido automaticamente.',updated_at=now() WHERE id=$1",[c.id,payment.id,payment.status]);return;
  }
  const status=['RECEIVED','CONFIRMED'].includes(payment.status)?payment.status.toLowerCase():'issued';
  await db.query("UPDATE finance_charges SET external_id=$2,external_status=$3,status=$4,failure=NULL,next_attempt=now()+CASE WHEN $4='received' THEN interval '1 year' ELSE interval '5 seconds' END,updated_at=now() WHERE id=$1",[c.id,payment.id,payment.status,status]);
  if(status==='received')await settle(c,payment);
  return;
 }
 if(closing&&c.pix_invalidated_at)await db.query("UPDATE finance_charges SET status='cancelled',external_status='QR_INVALIDATED',payment_data='{}',pix_expired_at=CASE WHEN pix_expires_at<=now() THEN COALESCE(pix_expired_at,now()) ELSE pix_expired_at END,failure=NULL,next_attempt=now()+interval '1 year',updated_at=now() WHERE id=$1",[c.id]);
 else await db.query("UPDATE finance_charges SET next_attempt=now()+interval '5 seconds' WHERE id=$1",[c.id]);
}
