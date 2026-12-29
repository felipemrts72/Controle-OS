import {activePixKeys} from '../services/anonymousAsaasPix.js';
import express from 'express';
import { randomBytes } from 'node:crypto';
import { query, transaction } from '../database/pool.js';
import { requirePermission } from '../middlewares/authMiddleware.js';
import { check, uuid } from '../services/saleHub.js';
import { encryptFinancialSecret, decryptFinancialSecret } from '../services/financeSecrets.js';
import { asaasAdapter } from '../services/asaasAdapter.js';
import { financeAudit } from '../services/financePayables.js';
import { asaasPaymentStatus, cancelledPayment, needsPaymentInstructions } from '../services/asaasPaymentState.js';

export const asaasSetupRoutes = express.Router();
const run = fn => (req,res,next) => Promise.resolve().then(()=>fn(req)).then(value=>res.json(value)).catch(next);
asaasSetupRoutes.use(requirePermission('finance.integrations.manage'));
const events=['PAYMENT_CREATED','PAYMENT_UPDATED','PAYMENT_CONFIRMED','PAYMENT_RECEIVED','PAYMENT_OVERDUE','PAYMENT_DELETED','PAYMENT_RESTORED','PAYMENT_REFUNDED','PAYMENT_PARTIALLY_REFUNDED'];
const base=()=>{const value=process.env.FINANCE_PUBLIC_BASE_URL||'';check(/^https:\/\/[^/]+(?:\/.*)?$/i.test(value),'Configure FINANCE_PUBLIC_BASE_URL com a origem HTTPS pública antes de criar o webhook.',409);return value.replace(/\/$/,'')};
const url=id=>base()+'/api/finance-webhooks/asaas/'+id;
const token=()=>randomBytes(32).toString('hex');
async function connection(id){check(uuid(id),'Integração inválida.');const row=(await query("SELECT * FROM finance_integrations WHERE id=$1 AND provider='asaas'",[id])).rows[0];check(row,'Integração Asaas não encontrada.',404);return row}
const adapter=row=>asaasAdapter({...decryptFinancialSecret(row.credentials),environment:row.environment});
const onlySandbox=row=>check(row.environment==='sandbox','Esta ação está disponível somente no Sandbox.',403);
function taxId(){const digits=Array.from(randomBytes(9),n=>String(n%10)).join('');let n=digits;for(let length=9;length<11;length++){const sum=n.split('').reduce((a,d,i)=>a+Number(d)*(length+1-i),0);n+=String((sum*10)%11%10)}return n}

asaasSetupRoutes.get('/:id/pix-keys',run(async req=>{const row=await connection(req.params.id);return (await activePixKeys(adapter(row))).map(key=>({key:key.key,type:key.type,status:key.status}));}));
asaasSetupRoutes.put('/:id/anonymous-pix',run(async req=>{
 const row=await connection(req.params.id),b=req.body||{};check(typeof b.enabled==='boolean','Informe a ativação do Pix sem identificação.');
 if(b.enabled){check(row.tested_at,'Teste a integração antes de habilitar.');check(b.confirmed===true,'Confirme a habilitação e as permissões PIX_CREDIT:WRITE, PIX_ADDRESS_KEY:READ e PAYMENT:READ.');const keys=await activePixKeys(adapter(row));check(keys.some(x=>x.key===b.key),'Selecione uma chave Pix ativa desta conta e ambiente.');}
 await query('INSERT INTO finance_asaas_preferences(integration_id,anonymous_pix_enabled,anonymous_pix_key) VALUES($1,$2,$3) ON CONFLICT(integration_id) DO UPDATE SET anonymous_pix_enabled=EXCLUDED.anonymous_pix_enabled,anonymous_pix_key=EXCLUDED.anonymous_pix_key,updated_at=now()',[row.id,b.enabled,b.enabled?b.key:null]);
 await financeAudit({query},row.id,'anonymous_pix_configured',req.user,null,{enabled:b.enabled,environment:row.environment});return {message:b.enabled?'Configuração salva. Homologação bancária do QR Code ainda deve ser realizada no ambiente correspondente.':'Pix sem identificação desativado.'};
}));
asaasSetupRoutes.get('/:id/status',run(async req=>{
 const row=await connection(req.params.id);const hook=(await query('SELECT remote_id,url,email,configured_at,authenticated_at,validated_at,last_synced_at FROM finance_asaas_webhooks WHERE integration_id=$1',[row.id])).rows[0];
 const eventsState=(await query('SELECT max(received_at) last_received,max(processed_at) last_processed,count(*) FILTER(WHERE processed_at IS NULL)::int pending FROM finance_bank_events WHERE integration_id=$1',[row.id])).rows[0];
 const tests=(await query("SELECT method,count(*)::int total,count(*) FILTER(WHERE status IN ('RECEIVED','CONFIRMED'))::int received,count(*) FILTER(WHERE status NOT IN ('RECEIVED','CONFIRMED','DELETED','REFUNDED'))::int pending FROM finance_asaas_sandbox_charges WHERE integration_id=$1 GROUP BY method",[row.id])).rows;
 const homologation=(await query(`SELECT
 EXISTS(SELECT 1 FROM finance_integrations i JOIN finance_asaas_webhooks w ON w.integration_id=i.id WHERE i.account_id=$1 AND i.environment='sandbox' AND w.validated_at IS NOT NULL) webhook_validated,
 ARRAY(SELECT DISTINCT c.method FROM finance_asaas_sandbox_charges c JOIN finance_integrations i ON i.id=c.integration_id WHERE i.account_id=$1 AND i.environment='sandbox' AND c.status IN ('RECEIVED','CONFIRMED')) received_methods`,[row.account_id])).rows[0];
 const prefs=(await query('SELECT * FROM finance_asaas_preferences WHERE integration_id=$1',[row.id])).rows[0]||null;
 return {integration:{id:row.id,environment:row.environment,connection_status:row.connection_status,tested_at:row.tested_at,last_test_at:row.last_test_at,enabled:row.enabled},webhook:hook,events:eventsState,tests,prefs,homologation,webhookUrl:process.env.FINANCE_PUBLIC_BASE_URL?url(row.id):null,requiredEvents:events};
}));
asaasSetupRoutes.post('/:id/webhook-token',run(async req=>{
 const row=await connection(req.params.id);const secret=decryptFinancialSecret(row.credentials);const value=token();
 check(value!==secret.apiKey,'Token inválido.');
 const email=String(req.body.email||'').trim();check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Informe o e-mail para alertas antes de gerar o token.');const webhookUrl=url(row.id);
 await transaction(async db=>{await db.query('UPDATE finance_integrations SET credentials=$2,enabled=false,production_authorized=false WHERE id=$1',[row.id,encryptFinancialSecret({...secret,webhookToken:value})]);await db.query(`INSERT INTO finance_asaas_webhooks(integration_id,url,email) VALUES($1,$2,$3) ON CONFLICT(integration_id) DO UPDATE SET remote_id=NULL,url=EXCLUDED.url,email=EXCLUDED.email,configured_at=NULL,authenticated_at=NULL,validated_at=NULL,updated_at=now()`,[row.id,webhookUrl,email]);await financeAudit(db,row.id,'webhook_token_rotated',req.user,null,{environment:row.environment})});
 return {token:value,message:'Copie o token agora. Ele não será exibido novamente.'};
}));
asaasSetupRoutes.post('/:id/webhook',run(async req=>{
 const row=await connection(req.params.id);check(row.tested_at,'Teste a conexão antes de criar o webhook.',409);
 const webhookUrl=url(row.id);const email=String(req.body.email||'').trim();check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&email.length<=254,'Informe um e-mail válido para alertas.');
 const api=adapter(row);const existing=await api.webhooks();check(Array.isArray(existing.data),'Não foi possível conferir os webhooks existentes.',502);
 const match=existing.data.find(item=>item.url===webhookUrl);check(!match,'Já existe um webhook para esta URL na Asaas. Confira-o antes de criar outro; ele pode pertencer a outra configuração.',409);
 const secret=decryptFinancialSecret(row.credentials);const authToken=secret.webhookToken||token();
 const created=await api.createWebhook({name:'OliMen Gestão',url:webhookUrl,email,enabled:true,interrupted:false,authToken,events,sendType:'SEQUENTIALLY',apiVersion:3});
 check(created?.id,'A Asaas não confirmou a criação do webhook.',502);
 await transaction(async db=>{await db.query('UPDATE finance_integrations SET credentials=$2 WHERE id=$1',[row.id,encryptFinancialSecret({...secret,webhookToken:authToken})]);await db.query(`INSERT INTO finance_asaas_webhooks(integration_id,remote_id,url,email,configured_at,last_synced_at) VALUES($1,$2,$3,$4,now(),now()) ON CONFLICT(integration_id) DO UPDATE SET remote_id=EXCLUDED.remote_id,url=EXCLUDED.url,email=EXCLUDED.email,configured_at=now(),last_synced_at=now(),authenticated_at=NULL,validated_at=NULL`,[row.id,created.id,webhookUrl,email]);await financeAudit(db,row.id,'webhook_created',req.user,null,{remoteId:created.id,environment:row.environment})});
 return {message:'Webhook cadastrado. Aguarde um evento autenticado para validá-lo.'};
}));
asaasSetupRoutes.post('/:id/webhook-sync',run(async req=>{
 const row=await connection(req.params.id);const local=(await query('SELECT * FROM finance_asaas_webhooks WHERE integration_id=$1',[row.id])).rows[0];check(local?.remote_id,'Crie o webhook por esta tela antes de sincronizar.',409);
 const api=adapter(row);const remote=await api.webhook(local.remote_id);check(remote?.url===local.url,'A URL do webhook na Asaas não corresponde à configuração.',409);
 const currentEvents=Array.isArray(remote.events)?remote.events:null;check(currentEvents,'Não foi possível conferir os eventos atuais do webhook.',502);
 const missing=['PAYMENT_DELETED','PAYMENT_RESTORED'].filter(event=>!currentEvents.includes(event));
 if(missing.length){const updated=await api.updateWebhook(local.remote_id,{events:[...currentEvents,...missing]});check(updated?.id===local.remote_id,'A Asaas não confirmou a atualização dos eventos.',502)}
 await query('UPDATE finance_asaas_webhooks SET last_synced_at=now() WHERE integration_id=$1',[row.id]);return {enabled:remote.enabled,interrupted:remote.interrupted,message:missing.length?'Eventos de exclusão e restauração adicionados ao webhook do OliMen.':'Situação consultada na Asaas.'};
}));
asaasSetupRoutes.post('/:id/webhook-manual-check',run(async req=>{
 const row=await connection(req.params.id);const local=(await query('SELECT * FROM finance_asaas_webhooks WHERE integration_id=$1',[row.id])).rows[0];check(local,'Gere e copie o token antes de conferir o webhook manual.',409);
 const listed=await adapter(row).webhooks();const remote=listed.data?.find(item=>item.url===local.url);check(remote,'Ainda não encontramos a URL cadastrada na Asaas.',404);
 check(remote.enabled===true&&remote.interrupted!==true,'O webhook está desabilitado ou interrompido na Asaas.',409);
 await query('UPDATE finance_asaas_webhooks SET remote_id=$2,configured_at=now(),last_synced_at=now() WHERE integration_id=$1',[row.id,remote.id]);return {message:'Cadastro encontrado na Asaas. Aguarde um evento autenticado para validá-lo.'};
}));
asaasSetupRoutes.get('/:id/sandbox',run(async req=>{const row=await connection(req.params.id);onlySandbox(row);return {customers:(await query('SELECT id,name,created_at FROM finance_asaas_sandbox_customers WHERE integration_id=$1 ORDER BY created_at DESC',[row.id])).rows,charges:(await query('SELECT c.id,c.customer_id,c.method,c.status,c.value,c.due_on,c.payment_data,c.created_at,c.updated_at FROM finance_asaas_sandbox_charges c WHERE c.integration_id=$1 ORDER BY c.created_at DESC',[row.id])).rows}}));
asaasSetupRoutes.post('/:id/sandbox/customers',run(async req=>{
 const row=await connection(req.params.id);onlySandbox(row);check(row.tested_at,'Teste a conexão primeiro.',409);
 const name='TESTE OliMen '+randomBytes(4).toString('hex');const remote=await adapter(row).createCustomer({name,cpfCnpj:taxId(),notificationDisabled:true});check(remote?.id,'A Asaas não confirmou o cliente fictício.',502);
 const created=(await query('INSERT INTO finance_asaas_sandbox_customers(integration_id,external_id,name) VALUES($1,$2,$3) RETURNING id,name',[row.id,remote.id,name])).rows[0];return {customer:created,message:'Cliente fictício criado somente no Sandbox.'};
}));
asaasSetupRoutes.post('/:id/sandbox/charges',run(async req=>{
 const row=await connection(req.params.id);onlySandbox(row);check(row.tested_at,'Teste a conexão primeiro.',409);
 const customer=(await query('SELECT * FROM finance_asaas_sandbox_customers WHERE id=$1 AND integration_id=$2',[req.body.customer_id,row.id])).rows[0];check(customer,'Selecione um cliente fictício.');
 const method=req.body.method;check(['PIX','BOLETO'].includes(method),'Escolha Pix ou boleto.');
 const value=Number(req.body.value);check(Number.isFinite(value)&&value>=5&&value<=100,'Use um valor de teste entre R$ 5,00 e R$ 100,00.');
 const due=new Date(Date.now()+3*86400000).toISOString().slice(0,10);const remote=await adapter(row).create({customer:customer.external_id,billingType:method,value,dueDate:due,description:'TESTE OliMen Gestão',postalService:false});check(remote?.id,'A Asaas não confirmou a cobrança de teste.',502);
 const created=(await query('INSERT INTO finance_asaas_sandbox_charges(integration_id,customer_id,external_id,method,status,value,due_on,payment_data) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',[row.id,customer.id,remote.id,method,remote.status||'PENDING',value,due,{invoiceUrl:remote.invoiceUrl,bankSlipUrl:remote.bankSlipUrl}])).rows[0];return {id:created.id,message:'Cobrança TESTE criada no Sandbox.'};
}));
asaasSetupRoutes.post('/:id/sandbox/charges/:charge/refresh',run(async req=>{
 const row=await connection(req.params.id);onlySandbox(row);const charge=(await query('SELECT * FROM finance_asaas_sandbox_charges WHERE id=$1 AND integration_id=$2',[req.params.charge,row.id])).rows[0];check(charge,'Cobrança de teste não encontrada.',404);
 const api=adapter(row);const payment=await api.get(charge.external_id);check(payment?.id===charge.external_id,'A consulta não confirmou a cobrança esperada.',502);
 const status=asaasPaymentStatus(payment),payable=needsPaymentInstructions(payment);
 const details=payable?{invoiceUrl:payment.invoiceUrl,bankSlipUrl:payment.bankSlipUrl}:{};
 await query('UPDATE finance_asaas_sandbox_charges SET status=$2,payment_data=$3,updated_at=now() WHERE id=$1',[charge.id,status,details]);
 if(payable){try{const extra=charge.method==='PIX'?await api.pix(charge.external_id):await api.identificationField(charge.external_id);if(charge.method==='PIX')details.pix={payload:extra.payload,encodedImage:extra.encodedImage,expirationDate:extra.expirationDate};else details.identificationField=extra.identificationField;await query('UPDATE finance_asaas_sandbox_charges SET payment_data=$2,updated_at=now() WHERE id=$1',[charge.id,details])}catch{return {status,details,message:'Situação atualizada na Asaas. Os dados para pagamento estão temporariamente indisponíveis.'}}}
 return {status,details,message:'Situação TESTE consultada na Asaas.'};
}));
asaasSetupRoutes.post('/:id/sandbox/charges/:charge/cancel',run(async req=>{
 const row=await connection(req.params.id);onlySandbox(row);const charge=(await query('SELECT * FROM finance_asaas_sandbox_charges WHERE id=$1 AND integration_id=$2',[req.params.charge,row.id])).rows[0];check(charge,'Cobrança de teste não encontrada.',404);check(!['RECEIVED','CONFIRMED'].includes(charge.status),'Cobrança já paga.');
 const api=adapter(row);const before=await api.get(charge.external_id);check(before?.id===charge.external_id,'A consulta não confirmou a cobrança esperada.',502);if(!cancelledPayment(before)){const remote=await api.cancel(charge.external_id);check(remote?.deleted===true,'A Asaas não confirmou o cancelamento.',502)}const confirmed=await api.get(charge.external_id);check(confirmed?.id===charge.external_id&&cancelledPayment(confirmed),'A Asaas ainda não confirmou a exclusão. Consulte novamente a cobrança.',502);await query("UPDATE finance_asaas_sandbox_charges SET status='DELETED',payment_data='{}'::jsonb,updated_at=now() WHERE id=$1",[charge.id]);return {message:'Cancelamento confirmado na Asaas.'};
}));
asaasSetupRoutes.put('/:id/preferences',run(async req=>{
 const row=await connection(req.params.id);const b=req.body||{};const accountIds=[b.default_boleto_account_id,b.default_pix_account_id].filter(Boolean);for(const id of accountIds)check((await query('SELECT 1 FROM finance_accounts WHERE id=$1 AND active AND institution=$2',[id,'asaas'])).rowCount,'Conta padrão Asaas inválida.');
 const due=b.due_days==null||b.due_days===''?null:Number(b.due_days);check(due===null||Number.isInteger(due)&&due>=0&&due<=365,'Dias de vencimento inválidos.');
 const percent=(value,label)=>{if(value==null||value==='')return null;const n=Number(value);check(Number.isFinite(n)&&n>0&&n<=100&&Math.round(n*100)===n*100,label+' deve estar entre 0,01% e 100%.');return {value:n}};
 const interest=percent(b.interest_value,'Juros'),fine=percent(b.fine_value,'Multa'),discountValue=percent(b.discount_value,'Desconto');const discount=discountValue?{...discountValue,dueDateLimitDays:Number(b.discount_days),type:'PERCENTAGE'}:null;
 check(!discount||Number.isInteger(discount.dueDateLimitDays)&&discount.dueDateLimitDays>=0&&discount.dueDateLimitDays<=365,'Dias limite do desconto inválidos.');
 const result=(await query(`INSERT INTO finance_asaas_preferences(integration_id,default_boleto_account_id,default_pix_account_id,notifications_enabled,due_days,interest,fine,discount) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(integration_id) DO UPDATE SET default_boleto_account_id=EXCLUDED.default_boleto_account_id,default_pix_account_id=EXCLUDED.default_pix_account_id,notifications_enabled=EXCLUDED.notifications_enabled,due_days=EXCLUDED.due_days,interest=EXCLUDED.interest,fine=EXCLUDED.fine,discount=EXCLUDED.discount,updated_at=now() RETURNING *`,[row.id,b.default_boleto_account_id||null,b.default_pix_account_id||null,b.notifications_enabled===true,due,interest,fine,discount])).rows[0];return {preferences:result,message:'Preferências salvas para as próximas cobranças.'};
}));
