import {resolveBankManually} from '../services/manualBankResolution.js';
import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { query, transaction } from '../database/pool.js';
import { requirePermission } from '../middlewares/authMiddleware.js';
import { check, uuid } from '../services/saleHub.js';
import { encryptFinancialSecret, decryptFinancialSecret } from '../services/financeSecrets.js';
import { asaasAdapter } from '../services/asaasAdapter.js';
import { financeAudit } from '../services/financePayables.js';
import { requestCharge, cancelConfirmedCharge, processCharge } from '../services/financeCharges.js';
import { staticPix } from '../services/financePix.js';
import { asaasSetupRoutes } from './financeAsaasRoutes.js';
import { asaasCredentialForSave } from '../services/financeAsaasCredentials.js';
import { asaasPaymentStatus, cancelledPayment } from '../services/asaasPaymentState.js';

export const financeBankRoutes=express.Router();
financeBankRoutes.use('/asaas',asaasSetupRoutes);
const run=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req)).then(x=>res.json(x)).catch(next);
const manage=requirePermission('finance.integrations.manage');
const read=requirePermission('finance.receivables.view');
const commercial=requirePermission('commercial.sales.finance');
financeBankRoutes.get('/integrations',manage,run(async()=>({
  encryptionConfigured:/^[a-f0-9]{64}$/i.test(process.env.FINANCE_ENCRYPTION_KEY||''),
  items:(await query(`SELECT i.id,i.account_id,a.name account,i.provider,i.environment,i.enabled,i.production_authorized,i.connection_status,i.tested_at,i.last_test_at,i.boleto_enabled,i.pix_enabled,i.auto_receipts_enabled FROM finance_integrations i JOIN finance_accounts a ON a.id=i.account_id ORDER BY a.name`)).rows,
})));
financeBankRoutes.post('/integrations',manage,run(req=>transaction(async db=>{
  const b=req.body;
  check(uuid(b.account_id)&&['asaas','sicredi','sicoob'].includes(b.provider)&&['sandbox','production'].includes(b.environment),'Revise a conta e o ambiente.');
  check((await db.query("SELECT 1 FROM finance_accounts WHERE id=$1 AND active AND institution='asaas'",[b.account_id])).rowCount,'Selecione uma conta Asaas ativa.');
  check(b.provider==='asaas','Esta instituição depende de habilitação e documentação técnica da conta. Utilize Pix estático enquanto a conexão não estiver homologada.',409);
  const previous=(await db.query("SELECT credentials FROM finance_integrations WHERE account_id=$1 AND provider='asaas' AND environment=$2",[b.account_id,b.environment])).rows[0];
  const previousToken=previous?.credentials?decryptFinancialSecret(previous.credentials).webhookToken:null;
  const secret=encryptFinancialSecret(asaasCredentialForSave(b,previousToken));
  const result=(await db.query(`INSERT INTO finance_integrations(account_id,provider,environment,credentials,actor) VALUES($1,$2,$3,$4,$5)
    ON CONFLICT(account_id,provider,environment) DO UPDATE SET credentials=EXCLUDED.credentials,enabled=false,production_authorized=false,tested_at=NULL,connection_status='Configuração alterada; testar conexão',updated_at=now() RETURNING id`,[b.account_id,b.provider,b.environment,secret,req.user.id])).rows[0];
  await financeAudit(db,result.id,'integration_configured',req.user,null,{provider:b.provider,environment:b.environment});return {id:result.id,message:'Chave da API cadastrada. Teste a conexão na próxima etapa.'};
})));
financeBankRoutes.post('/integrations/:id/test',manage,run(async req=>{
  const row=(await query('SELECT * FROM finance_integrations WHERE id=$1',[req.params.id])).rows[0];check(row?.provider==='asaas','Integração indisponível.',404);
  try{await asaasAdapter({...decryptFinancialSecret(row.credentials),environment:row.environment}).test();}
  catch(error){await query("UPDATE finance_integrations SET tested_at=NULL,last_test_at=now(),connection_status=$2,enabled=false,production_authorized=false,updated_at=now() WHERE id=$1",[row.id,error.status===401?'Chave inválida, expirada ou de outro ambiente':error.status===403?'Acesso não autorizado ou IP não liberado':'Instituição temporariamente indisponível']);throw error}
  await query("UPDATE finance_integrations SET tested_at=now(),last_test_at=now(),connection_status='Conexão verificada',updated_at=now() WHERE id=$1 AND credentials=$2",[row.id,row.credentials]);
  return {message:'Conexão verificada. Nenhuma cobrança foi emitida.'};
}));
financeBankRoutes.post('/integrations/:id/activation',manage,run(req=>transaction(async db=>{
  const row=(await db.query('SELECT * FROM finance_integrations WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];check(row,'Integração indisponível.',404);
  check(!req.body.enabled||row.tested_at,'Teste a conexão antes de ativar.');
  check(!req.body.enabled||row.environment!=='production'||req.body.authorizeProduction===true,'Confirme expressamente a autorização de cobranças reais.');
  if(req.body.enabled){
    check((req.user.role_slug||req.user.role)==='admin','Somente um administrador pode ativar a integração.',403);
    const hook=(await db.query('SELECT validated_at FROM finance_asaas_webhooks WHERE integration_id=$1',[row.id])).rows[0];check(hook?.validated_at,'Valide o recebimento do webhook antes de ativar.',409);
    if(row.environment==='production'){
      const sandbox=(await db.query("SELECT i.id,w.validated_at FROM finance_integrations i LEFT JOIN finance_asaas_webhooks w ON w.integration_id=i.id WHERE i.account_id=$1 AND i.provider='asaas' AND i.environment='sandbox'",[row.account_id])).rows[0];
      check(sandbox?.validated_at,'Homologue o webhook no Sandbox antes de ativar a produção.',409);
      const methods=(await db.query('SELECT DISTINCT method FROM finance_asaas_sandbox_charges WHERE integration_id=$1',[sandbox.id])).rows.map(x=>x.method);
      check(methods.includes('PIX')&&methods.includes('BOLETO'),'Teste boleto e Pix no Sandbox antes de ativar a produção.',409);
    }
  }
  await db.query('UPDATE finance_integrations SET enabled=$2,production_authorized=$3,boleto_enabled=$4,pix_enabled=$5,auto_receipts_enabled=$6,updated_at=now() WHERE id=$1',[row.id,req.body.enabled===true,req.body.enabled===true&&row.environment==='production',req.body.enabled===true&&req.body.boleto===true,req.body.enabled===true&&req.body.pix===true,req.body.enabled===true&&req.body.autoReceipts===true]);
  await financeAudit(db,row.id,'integration_activation',req.user,null,{enabled:req.body.enabled===true,environment:row.environment});return {saved:true};
})));
financeBankRoutes.get('/charge-options',read,commercial,run(async()=>(await query("SELECT i.id,a.name,i.environment,i.boleto_enabled,i.pix_enabled,a.default_boleto,a.default_pix,p.default_boleto_account_id,p.default_pix_account_id,a.id account_id FROM finance_integrations i JOIN finance_accounts a ON a.id=i.account_id LEFT JOIN finance_asaas_preferences p ON p.integration_id=i.id WHERE i.provider='asaas' AND i.environment='production' AND i.enabled AND i.production_authorized AND i.tested_at IS NOT NULL AND a.active")).rows));
financeBankRoutes.get('/charges',read,commercial,run(async req=>{
 const values=[],where=[],add=value=>{values.push(value);return '$'+values.length};
 if(req.query.sale_id)where.push('c.sale_id='+add(req.query.sale_id)+'::uuid');
 if(req.query.search){const p=add('%'+String(req.query.search).slice(0,180)+'%');where.push('(s.customer_name_snapshot ILIKE '+p+' OR s.sale_number::text ILIKE '+p+" OR s.customer_snapshot->>'tax_id' ILIKE "+p+')')}
 if(req.query.status)where.push('c.status='+add(req.query.status));
 if(req.query.method)where.push('c.method='+add(req.query.method));
 if(req.query.institution)where.push('a.name ILIKE '+add('%'+req.query.institution+'%'));
 for(const [key,op] of [['from','>='],['to','<=']])if(req.query[key]){check(/^\d{4}-\d{2}-\d{2}$/.test(req.query[key]),'Período inválido.');where.push('c.due_on'+op+add(req.query[key])+'::date')}
 const offset=add((Math.max(1,Math.min(100000,parseInt(req.query.page)||1))-1)*30);
 return (await query(`SELECT c.*,s.sale_number,s.customer_name_snapshot,s.status sale_status,(SELECT COALESCE(sum(r.amount),0) FROM sale_receipts r WHERE r.sale_id=s.id AND r.reversed_at IS NULL) sale_received,a.name account,i.number installment_number,
 (SELECT count(*) FROM sale_installments n WHERE n.sale_id=c.sale_id) installment_count
 FROM finance_charges c JOIN commercial_sales s ON s.id=c.sale_id JOIN finance_accounts a ON a.id=c.account_id
 LEFT JOIN sale_installments i ON i.sale_id=c.sale_id AND i.installment=c.installment
 WHERE ${where.join(' AND ')||'true'} ORDER BY c.created_at DESC,c.id LIMIT 30 OFFSET ${offset}`,values)).rows;
}));
financeBankRoutes.get('/charges/:id',read,commercial,run(async req=>{
 check(uuid(req.params.id),'Cobrança inválida.');
 const charge=(await query(`SELECT c.*,s.sale_number,s.customer_name_snapshot,s.status sale_status,a.name account,
 (SELECT COALESCE(sum(r.amount),0) FROM sale_receipts r WHERE r.sale_id=s.id AND r.reversed_at IS NULL) sale_received
 FROM finance_charges c JOIN commercial_sales s ON s.id=c.sale_id JOIN finance_accounts a ON a.id=c.account_id WHERE c.id=$1`,[req.params.id])).rows[0];check(charge,'Cobrança não encontrada.',404);return charge;
}));
financeBankRoutes.post('/sales/:id/charges',requirePermission('finance.charges.issue'),commercial,run(req=>requestCharge(req.params.id,req.body,req.user)));
financeBankRoutes.post('/charges/:id/resolve-manual',requirePermission('finance.charges.resolve_manual'),run(req=>resolveBankManually(req.params.id,req.body,req.user)));
financeBankRoutes.post('/charges/:id/cancel',requirePermission('finance.charges.cancel'),commercial,run(req=>cancelConfirmedCharge(req.params.id,req.user,req.body)));
financeBankRoutes.post('/charges/:id/refresh',read,commercial,run(async req=>{await query('UPDATE finance_charges SET next_attempt=now() WHERE id=$1',[req.params.id]);await processCharge(req.params.id);return {queued:true}}));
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
  let remotePayment=null;
  if(row.environment==='sandbox'&&typeof b.payment?.id==='string'&&['PAYMENT_DELETED','PAYMENT_RESTORED'].includes(b.event)){
    try{remotePayment=await asaasAdapter({...decryptFinancialSecret(row.credentials),environment:row.environment}).get(b.payment.id)}catch{remotePayment=null}
    check(remotePayment?.id===b.payment.id,'Não foi possível confirmar o estado atual da cobrança na Asaas. O evento poderá ser reenviado.',503);
  }
  await transaction(async db=>{
    const inserted=await db.query('INSERT INTO finance_bank_events(integration_id,event_id,payload) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING event_id',[row.id,b.id,encryptFinancialSecret(b)]);
    if(inserted.rowCount){
      await db.query('UPDATE finance_asaas_webhooks SET authenticated_at=now(),validated_at=now() WHERE integration_id=$1',[row.id]);
      if(typeof b.payment?.id==='string'){
        const payment=remotePayment?.id===b.payment.id?remotePayment:b.payment;
        const incoming=asaasPaymentStatus(payment);
        const verified=remotePayment?.id===b.payment.id;
        const reconciliationEvent=['PAYMENT_DELETED','PAYMENT_RESTORED'].includes(b.event);
        const updated=await db.query(`UPDATE finance_asaas_sandbox_charges SET status=$3,payment_data=CASE WHEN $3='DELETED' THEN '{}'::jsonb ELSE payment_data END,updated_at=now() WHERE integration_id=$1 AND external_id=$2 AND (NOT $5::boolean OR $4::boolean) AND ($4::boolean OR status<>'DELETED') RETURNING id`,[row.id,b.payment.id,incoming,verified,reconciliationEvent]);
        if(updated.rowCount)await db.query('UPDATE finance_asaas_webhooks SET validated_at=now() WHERE integration_id=$1',[row.id]);
      }
      const linked=typeof b.payment?.id==='string'&&(await db.query('SELECT 1 FROM finance_charges WHERE integration_id=$1 AND (external_id=$2 OR id::text=$3 OR pix_qr_code_id=$4 OR sale_id::text||\':\'||id::text=$3) LIMIT 1',[row.id,b.payment.id,String(b.payment.externalReference||''),String(b.payment.pixQrCodeId||'')])).rowCount>0;
      const sandboxLinked=typeof b.payment?.id==='string'&&(await db.query('SELECT 1 FROM finance_asaas_sandbox_charges WHERE integration_id=$1 AND external_id=$2 LIMIT 1',[row.id,b.payment.id])).rowCount>0;
      await db.query('UPDATE finance_bank_events SET processed_at=now(),disposition=$3 WHERE integration_id=$1 AND event_id=$2',[row.id,b.id,linked?'sale_charge':sandboxLinked?'sandbox_charge':typeof b.payment?.id==='string'?'external_unlinked':'ignored_no_payment']);
    }
    if(inserted.rowCount && typeof b.payment?.id==='string'){
      const affected=(await db.query(`UPDATE finance_charges SET status='review',external_id=COALESCE(external_id,$2),external_status=$5,
        failure='Evento bancário posterior à conferência manual. Conferência administrativa necessária; nenhum recebimento ou devolução foi gerado.',next_attempt=now(),updated_at=now()
        WHERE manual_resolution IS NOT NULL AND integration_id=$1 AND (external_id=$2 OR id::text=$3 OR pix_qr_code_id=$4 OR sale_id::text||':'||id::text=$3) RETURNING id,sale_id,actor,manual_resolution`,
        [row.id,b.payment.id,String(b.payment.externalReference||''),String(b.payment.pixQrCodeId||''),asaasPaymentStatus(b.payment)])).rows;
      for(const charge of affected)await financeAudit(db,charge.sale_id,'bank_event_after_manual_resolution',{id:charge.actor},null,{charge_id:charge.id,source:'bank_webhook',event_id:b.id,event:b.event,status:b.payment.status,resolution:charge.manual_resolution});
    }
    if(typeof b.payment?.id==='string')await db.query("UPDATE finance_charges SET next_attempt=now(),payment_data=CASE WHEN $4='PAYMENT_UPDATED' THEN payment_data-'identificationField'-'barCode'-'nossoNumero' ELSE payment_data END,external_status=CASE WHEN $4='PAYMENT_RESTORED' AND status='cancelled' THEN 'RESTORE_PENDING' ELSE external_status END WHERE integration_id=$1 AND (external_id=$2 OR id::text=$3 OR pix_qr_code_id=$5)",[row.id,b.payment.id,String(b.payment.externalReference||''),b.event,String(b.payment.pixQrCodeId||'')]);
  });
  return {received:true};
}));
