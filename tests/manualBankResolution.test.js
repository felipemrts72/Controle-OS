import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import express from 'express';
import {pool} from '../backend/src/database/pool.js';
import {createDirectSale} from '../backend/src/services/commercialQuoteService.js';
import {reviewContext,reviseSale} from '../backend/src/services/saleRevisions.js';
import {resolveBankManually} from '../backend/src/services/manualBankResolution.js';
import {receive} from '../backend/src/services/saleHub.js';
import {cancelCharge} from '../backend/src/services/financeCharges.js';
import {reconcileManualResolution} from '../backend/src/services/reconcileManualResolution.js';
import {encryptFinancialSecret} from '../backend/src/services/financeSecrets.js';
import {canResolveBankManually} from '../shared/bankManualResolution.js';
import {financeWebhookRoutes} from '../backend/src/routes/financeBankRoutes.js';
after(()=>pool.end());
async function isolated(fn){
 const connect=pool.connect.bind(pool),query=pool.query.bind(pool),db=await connect();assert.match((await db.query('SELECT current_database() name')).rows[0].name,/^codex_/,'Exige banco isolado de homologação');await db.query('BEGIN');
 try{
  const exists=(await db.query("SELECT 1 FROM information_schema.columns WHERE table_name='finance_charges' AND column_name='manual_resolution'")).rowCount;
  if(!exists){const sql=await fs.readFile(new URL('../database/migrations/20261229_manual_bank_resolution.sql',import.meta.url),'utf8');await db.query(sql.replace(/^BEGIN;\s*/,'').replace(/COMMIT;\s*$/,''));}
  const cancellationSql=await fs.readFile(new URL('../database/migrations/20261229_z_manual_bank_resolution_cancellation.sql',import.meta.url),'utf8');await db.query(cancellationSql.replace(/^BEGIN;\s*/,'').replace(/COMMIT;\s*$/,''));
  const execute=(sql,args)=>['BEGIN','COMMIT','ROLLBACK'].includes(String(sql).trim())?Promise.resolve({rows:[],rowCount:0}):db.query(sql,args);
  pool.connect=async()=>({query:execute,release(){}});pool.query=execute;
  const actor=(await db.query('SELECT id FROM users WHERE is_active LIMIT 1')).rows[0].id,user={id:actor,username:'fixture-admin',permissions:['commercial.sales.create','commercial.sales.finance','commercial.sales.cancel','commercial.sales.terms','commercial.quotes.edit','finance.charges.resolve_manual']};
  const account=(await db.query("INSERT INTO finance_accounts(name,institution,beneficiary,tax_id) VALUES('Conta fictícia resolução manual','asaas','Teste','52998224725') RETURNING id")).rows[0];
  const hook='isolated-webhook-token-012345678901234567890';
  const integration=(await db.query("INSERT INTO finance_integrations(account_id,provider,environment,credentials,actor) VALUES($1,'asaas','production',$2,$3) RETURNING id",[account.id,encryptFinancialSecret({apiKey:'not-real',webhookToken:hook}),actor])).rows[0];
  const customer=(await db.query("INSERT INTO customers(name,normalized_name,is_active) VALUES('Cliente fictício conferência manual','cliente ficticio conferencia manual',true) RETURNING id")).rows[0];
  async function fixture(){const sale=await createDirectSale({request_id:randomUUID(),customer_id:customer.id,items:[{name:'Teste isolado resolução manual',unit:'UN',quantity:'1',unit_price:'1.00',save_product:false}],payment_methods:[{method_type:'check',amount:'1.00',first_due_date:'2026-12-29'}],delivery:{mode:'retirada'}},user);const ctx=await reviewContext(sale.id,user);const charge=(await db.query("INSERT INTO finance_charges(sale_id,installment,account_id,integration_id,method,amount,due_on,actor,status,attempted_at,failure) VALUES($1,$2,$3,$4,'PIX',1,'2026-12-29',$5,'uncertain',now(),'Emissão incerta fictícia') RETURNING *",[sale.id,ctx.schedule[0].installment,account.id,integration.id,actor])).rows[0];return {sale,charge};}
  await fn({db,user,fixture,integration,hook});
 }finally{pool.connect=connect;pool.query=query;await db.query('ROLLBACK');db.release()}
}
test('não localizada/cancelada externamente: auditoria, cancelamento e condições, sem baixas nem novas cobranças',()=>isolated(async({db,user,fixture})=>{
 for(const decision of ['not_found','cancelled_externally']){
  const {sale,charge}=await fixture();if(decision==='cancelled_externally')await db.query('UPDATE finance_charges SET external_id=$2 WHERE id=$1',[charge.id,'pay-external-fixture']);assert.ok((await reviewContext(sale.id,user)).blockers.length);
  await assert.rejects(resolveBankManually(charge.id,{decision,confirmed:false},user),e=>e.status===400);
  await assert.rejects(resolveBankManually(charge.id,{decision,confirmed:true},{id:user.id,permissions:[]}),e=>e.status===403);
  const result=await resolveBankManually(charge.id,{decision,confirmed:true,notes:'Conferido em teste fictício'},user);
  assert.equal(result.charge.status,'cancelled');assert.equal(result.charge.external_status,null);assert.equal(result.charge.manual_resolution.decision,decision);if(decision==='cancelled_externally')assert.equal(result.charge.external_id,'pay-external-fixture');
  const audit=(await db.query("SELECT * FROM finance_audit WHERE entity_id=$1 AND kind='bank_manual_resolution'",[sale.id])).rows[0];assert.equal(audit.actor,user.id);assert.equal(audit.before_data.status,'uncertain');assert.equal(audit.after_data.charge_id,charge.id);assert.equal(audit.after_data.resolution.notes,'Conferido em teste fictício');assert.ok(audit.created_at);
  let ctx=await reviewContext(sale.id,user);assert.equal(ctx.blockers.length,0);
  await reviseSale(sale.id,'terms',{token:ctx.token,confirmImmediate:true,reason:'Teste isolado',lines:[{method:'check',amount:'1.00',due:'2026-12-29'}]},user);
  ctx=await reviewContext(sale.id,user);await reviseSale(sale.id,'cancel',{token:ctx.token,confirmed:true,reason:'Teste isolado cancelamento'},user);
  assert.equal((await db.query('SELECT status FROM commercial_sales WHERE id=$1',[sale.id])).rows[0].status,'cancelled');
  assert.equal((await db.query('SELECT count(*)::int n FROM sale_receipts WHERE sale_id=$1',[sale.id])).rows[0].n,0);
  assert.equal((await db.query('SELECT count(*)::int n FROM finance_charges WHERE sale_id=$1',[sale.id])).rows[0].n,1);
 }
}));
test('manter pendência preserva a trava e registra decisão; estados bancários conhecidos são protegidos',()=>isolated(async({db,user,fixture})=>{
 const {sale,charge}=await fixture();const result=await resolveBankManually(charge.id,{decision:'keep_pending',notes:'Conferir amanhã'},user);assert.equal(result.kept_pending,true);assert.equal(result.charge.status,'uncertain');assert.ok((await reviewContext(sale.id,user)).blockers.length);
 for(const external_status of ['PENDING','OVERDUE','CONFIRMED','RECEIVED','REFUNDED','AWAITING_PAYMENT','UNKNOWN_BANK_STATUS']){await db.query('UPDATE finance_charges SET external_status=$2 WHERE id=$1',[charge.id,external_status]);await assert.rejects(resolveBankManually(charge.id,{decision:'not_found',confirmed:true},user),e=>e.status===409);}
 await db.query('UPDATE finance_charges SET external_status=NULL WHERE id=$1',[charge.id]);
 await db.query('INSERT INTO finance_bank_events(integration_id,event_id,payload) VALUES($1,$2,$3)',[charge.integration_id,randomUUID(),encryptFinancialSecret({payment:{id:'pay-real-fixture',externalReference:charge.id,status:'RECEIVED'}})]);
 await assert.rejects(resolveBankManually(charge.id,{decision:'not_found',confirmed:true},user),e=>e.status===409);
 assert.equal(canResolveBankManually({...charge,status:'issued'}),false);assert.equal(canResolveBankManually({...charge,status:'received'}),false);
}));
test('webhook posterior preserva evento e pagamento, idempotência e venda cancelada mesmo com substituta',()=>isolated(async({db,user,fixture,integration,hook})=>{
 const {sale,charge}=await fixture();await resolveBankManually(charge.id,{decision:'not_found',confirmed:true},user);
 const ctx=await reviewContext(sale.id,user);await reviseSale(sale.id,'cancel',{token:ctx.token,confirmed:true,reason:'Teste isolado'},user);
 await db.query("INSERT INTO finance_charges(sale_id,installment,account_id,integration_id,method,amount,due_on,actor,status) VALUES($1,$2,$3,$4,'PIX',1,'2026-12-29',$5,'issued')",[sale.id,charge.installment,charge.account_id,charge.integration_id,user.id]);
 const app=express();app.use(express.json());app.use(financeWebhookRoutes);app.use((err,req,res,next)=>res.status(err.status||500).json({message:err.message}));const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));
 const payment={id:'pay-fixture-'+randomUUID(),externalReference:charge.id,status:'RECEIVED',value:1,paymentDate:'2026-12-29'};
 const body={id:'evt-'+randomUUID(),event:'PAYMENT_RECEIVED',payment};
 try{for(let i=0;i<2;i++){const r=await fetch('http://127.0.0.1:'+server.address().port+'/asaas/'+integration.id,{method:'POST',headers:{'Content-Type':'application/json','asaas-access-token':hook},body:JSON.stringify(body)});assert.equal(r.status,200,await r.text());}}finally{await new Promise(r=>server.close(r));}
 let updated=(await db.query('SELECT * FROM finance_charges WHERE id=$1',[charge.id])).rows[0];assert.equal(updated.status,'review');assert.equal(updated.external_status,'RECEIVED');await assert.rejects(cancelCharge(charge.id,user,'Teste'),e=>e.status===409);assert.equal(updated.manual_resolution.decision,'not_found');
 assert.equal((await db.query("SELECT count(*)::int n FROM finance_audit WHERE entity_id=$1 AND kind='bank_event_after_manual_resolution'",[sale.id])).rows[0].n,1);
 await reconcileManualResolution(db,updated,{get:async id=>{assert.equal(id,payment.id);return payment}});
 assert.equal((await db.query('SELECT status FROM commercial_sales WHERE id=$1',[sale.id])).rows[0].status,'cancelled');assert.equal((await db.query('SELECT count(*)::int n FROM sale_receipts WHERE sale_id=$1',[sale.id])).rows[0].n,0);
}));

test('recebimentos existentes impedem resolução e cobrança ativa posterior usa cancelamento normal',()=>isolated(async({db,user,fixture})=>{
 const first=await fixture();await receive(first.sale.id,{key:randomUUID(),amount:'1.00',date:'2026-12-29',method:'Dinheiro',note:'Recebimento fictício isolado',installment:first.charge.installment,reviewed:true},user.id,db);
 await assert.rejects(resolveBankManually(first.charge.id,{decision:'not_found',confirmed:true},user),e=>e.status===409);
 const {sale,charge}=await fixture();const resolved=(await resolveBankManually(charge.id,{decision:'not_found',confirmed:true},user)).charge;
 await reconcileManualResolution(db,resolved,{find:async()=>({data:[],hasMore:false})});assert.equal((await db.query('SELECT status FROM finance_charges WHERE id=$1',[charge.id])).rows[0].status,'cancelled');
 await db.query("INSERT INTO finance_charges(sale_id,installment,account_id,integration_id,method,amount,due_on,actor,status) VALUES($1,$2,$3,$4,'PIX',1,'2026-12-29',$5,'issued')",[sale.id,charge.installment,charge.account_id,charge.integration_id,user.id]);
 await reconcileManualResolution(db,resolved,{find:async()=>({data:[{id:'pay-active-fixture',externalReference:charge.id,value:1,status:'PENDING'}],hasMore:false})});
 await assert.rejects(resolveBankManually(charge.id,{decision:'not_found',confirmed:true},user),e=>e.status===409);
 assert.equal((await cancelCharge(charge.id,user,'Cancelar cobrança ativa localizada posteriormente')).status,'cancel_pending');
}));
