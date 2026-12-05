import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { query, transaction } from '../database/pool.js';
import { requirePermission } from '../middlewares/authMiddleware.js';
import { check, uuid } from '../services/saleHub.js';
import { encryptFinancialSecret, decryptFinancialSecret } from '../services/financeSecrets.js';
import { asaasAdapter } from '../services/asaasAdapter.js';
import { financeAudit } from '../services/financePayables.js';
import { requestCharge, cancelCharge } from '../services/financeCharges.js';
import { staticPix } from '../services/financePix.js';

export const financeBankRoutes=express.Router();
const run=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req)).then(x=>res.json(x)).catch(next);
const manage=requirePermission('finance.integrations.manage');
const read=requirePermission('finance.receivables.view');
const commercial=requirePermission('commercial.sales.finance');
financeBankRoutes.get('/integrations',manage,run(async()=>({
  encryptionConfigured:/^[a-f0-9]{64}$/i.test(process.env.FINANCE_ENCRYPTION_KEY||''),
  items:(await query(`SELECT i.id,i.account_id,a.name account,i.provider,i.environment,i.enabled,i.production_authorized,i.connection_status,i.tested_at FROM finance_integrations i JOIN finance_accounts a ON a.id=i.account_id ORDER BY a.name`)).rows,
})));
financeBankRoutes.post('/integrations',manage,run(req=>transaction(async db=>{
  const b=req.body;
  check(uuid(b.account_id)&&['asaas','sicredi','sicoob'].includes(b.provider)&&['sandbox','production'].includes(b.environment),'Revise a conta e o ambiente.');
  check((await db.query('SELECT 1 FROM finance_accounts WHERE id=$1 AND active',[b.account_id])).rowCount,'Conta indisponível.');
  check(b.provider==='asaas','Esta instituição depende de habilitação e documentação técnica da conta. Utilize Pix estático enquanto a conexão não estiver homologada.',409);
  check(typeof b.apiKey==='string'&&b.apiKey.length>=10&&b.apiKey.length<=1000,'Informe a chave da API.');
  check(typeof b.webhookToken==='string'&&b.webhookToken.length>=32&&b.webhookToken.length<=200,'Use um token de webhook com pelo menos 32 caracteres.');
  const secret=encryptFinancialSecret({apiKey:b.apiKey,webhookToken:b.webhookToken});
  const result=(await db.query(`INSERT INTO finance_integrations(account_id,provider,environment,credentials,actor) VALUES($1,$2,$3,$4,$5)
    ON CONFLICT(account_id,provider,environment) DO UPDATE SET credentials=EXCLUDED.credentials,enabled=false,production_authorized=false,tested_at=NULL,connection_status='Configuração alterada; testar conexão',updated_at=now() RETURNING id`,[b.account_id,b.provider,b.environment,secret,req.user.id])).rows[0];
  await financeAudit(db,result.id,'integration_configured',req.user,null,{provider:b.provider,environment:b.environment});return result;
})));
financeBankRoutes.post('/integrations/:id/test',manage,run(async req=>{
  const row=(await query('SELECT * FROM finance_integrations WHERE id=$1',[req.params.id])).rows[0];check(row?.provider==='asaas','Integração indisponível.',404);
  await asaasAdapter({...decryptFinancialSecret(row.credentials),environment:row.environment}).test();
  await query("UPDATE finance_integrations SET tested_at=now(),connection_status='Conexão verificada',updated_at=now() WHERE id=$1 AND credentials=$2",[row.id,row.credentials]);
  return {message:'Conexão verificada. Nenhuma cobrança foi emitida.'};
}));
financeBankRoutes.post('/integrations/:id/activation',manage,run(req=>transaction(async db=>{
  const row=(await db.query('SELECT * FROM finance_integrations WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];check(row,'Integração indisponível.',404);
  check(!req.body.enabled||row.tested_at,'Teste a conexão antes de ativar.');
  check(!req.body.enabled||row.environment!=='production'||req.body.authorizeProduction===true,'Confirme expressamente a autorização de cobranças reais.');
  await db.query('UPDATE finance_integrations SET enabled=$2,production_authorized=$3,updated_at=now() WHERE id=$1',[row.id,req.body.enabled===true,req.body.enabled===true&&row.environment==='production']);
  await financeAudit(db,row.id,'integration_activation',req.user,null,{enabled:req.body.enabled===true,environment:row.environment});return {saved:true};
})));
financeBankRoutes.get('/charge-options',read,commercial,run(async()=>(await query("SELECT i.id,a.name,i.environment FROM finance_integrations i JOIN finance_accounts a ON a.id=i.account_id WHERE i.provider='asaas' AND i.enabled AND i.tested_at IS NOT NULL AND a.active AND (i.environment='sandbox' OR i.production_authorized)")).rows));
financeBankRoutes.get('/charges',read,commercial,run(async req=>(await query(`SELECT c.*,s.sale_number,s.customer_name_snapshot,a.name account FROM finance_charges c JOIN commercial_sales s ON s.id=c.sale_id JOIN finance_accounts a ON a.id=c.account_id WHERE ($1::uuid IS NULL OR c.sale_id=$1) ORDER BY c.created_at DESC LIMIT 30 OFFSET $2`,[req.query.sale_id||null,(Math.max(1,parseInt(req.query.page)||1)-1)*30])).rows));
financeBankRoutes.post('/sales/:id/charges',requirePermission('finance.charges.issue'),commercial,run(req=>requestCharge(req.params.id,req.body,req.user)));
financeBankRoutes.post('/charges/:id/cancel',requirePermission('finance.charges.cancel'),commercial,run(req=>cancelCharge(req.params.id,req.user)));
financeBankRoutes.post('/charges/:id/refresh',read,commercial,run(async req=>{await query('UPDATE finance_charges SET next_attempt=now() WHERE id=$1',[req.params.id]);return {queued:true}}));
financeBankRoutes.post('/static-pix',read,commercial,run(async req=>{
  const account=(await query('SELECT * FROM finance_accounts WHERE id=$1 AND active',[req.body.account_id])).rows[0];check(account,'Conta indisponível.',404);
  return staticPix(account,req.body.amount,req.body.reference||'***');
}));

// This endpoint authenticates with the bank token, never with public IDs alone.
export const financeWebhookRoutes=express.Router();
financeWebhookRoutes.post('/asaas/:id',run(async req=>{
  check(uuid(req.params.id),'Webhook inválido.',401);
  const row=(await query("SELECT * FROM finance_integrations WHERE id=$1 AND provider='asaas'",[req.params.id])).rows[0];check(row?.credentials,'Webhook não autorizado.',401);
  const expected=Buffer.from(decryptFinancialSecret(row.credentials).webhookToken||''),actual=Buffer.from(req.get('asaas-access-token')||'');
  check(expected.length>=32&&expected.length===actual.length&&timingSafeEqual(expected,actual),'Webhook não autorizado.',401);
  const b=req.body;check(typeof b?.id==='string'&&b.id.length<=200&&typeof b.event==='string'&&b.event.length<=100,'Evento inválido.');
  await transaction(async db=>{
    await db.query('INSERT INTO finance_bank_events(integration_id,event_id,payload) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[row.id,b.id,encryptFinancialSecret(b)]);
    if(typeof b.payment?.id==='string')await db.query('UPDATE finance_charges SET next_attempt=now() WHERE integration_id=$1 AND (external_id=$2 OR id::text=$3)',[row.id,b.payment.id,String(b.payment.externalReference||'')]);
  });
  return {received:true};
}));
