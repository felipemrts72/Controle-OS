import test from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../backend/src/database/pool.js';
import { requestCharge,processCharge } from '../backend/src/services/financeCharges.js';
import { encryptFinancialSecret } from '../backend/src/services/financeSecrets.js';

test('automatic retry preserves cancelled charges and explicit issuance stays separate',async()=>{
 const connect=pool.connect.bind(pool),queries=[];
 pool.connect=async()=>({release(){},async query(sql,args){queries.push(sql);if(['BEGIN','COMMIT','ROLLBACK'].includes(sql))return {rows:[]};if(sql.startsWith('SELECT * FROM commercial_sales'))return {rows:[{status:'confirmed'}]};if(sql.includes('i.due::text'))return {rows:[{installment:'slot',remaining:'10.00',due:'2026-12-30',method:'bank_slip'}]};if(sql.includes('SELECT i.*,a.active'))return {rows:[{active:true,enabled:true,tested_at:new Date(),provider:'asaas',environment:'production',production_authorized:true,boleto_enabled:true,account_id:'mock-account'}]};if(sql.includes("status<>'cancelled'"))return {rows:[]};if(sql.includes("status='cancelled'"))return {rows:[{id:'cancelled-existing'}]};if(sql.startsWith('INSERT INTO finance_charges'))return {rows:[{id:'new-explicit'}]};if(sql.startsWith('INSERT INTO finance_audit'))return {rows:[]};throw Error('Unexpected query in mock: '+sql)}});
 try{
  const body={installment:'slot',integration_id:'mock',method:'BOLETO',confirmed:true};
  assert.equal((await requestCharge('sale', {...body,automatic:true},{id:'actor',permissions:['finance.charges.issue']})).id,'cancelled-existing');
  assert.ok(!queries.some(sql=>sql.startsWith('INSERT INTO finance_charges')));
  assert.equal((await requestCharge('sale',body,{id:'actor',permissions:['finance.charges.issue']})).id,'new-explicit');
 }finally{pool.connect=connect}
});

async function recoveryScenario({found=false,received=false}){
 const connect=pool.connect.bind(pool),transport=globalThis.fetch,key=process.env.FINANCE_ENCRYPTION_KEY,calls=[],updates=[];
 process.env.FINANCE_ENCRYPTION_KEY='0'.repeat(64);
 const integration={id:'integration',environment:'production',credentials:encryptFinancialSecret({apiKey:'mock-only'}),boleto_enabled:true,pix_enabled:true,auto_receipts_enabled:false};
 const charge={id:'charge-ref',integration_id:'integration',sale_id:'sale',amount:'10.00',method:received?'PIX':'BOLETO',status:'uncertain',attempted_at:new Date(),external_id:received?'pay-existing':null};
 const payment={id:'pay-existing',externalReference:'charge-ref',value:10,status:received?'RECEIVED':'PENDING',deleted:false};
 pool.connect=async()=>({release(){},async query(sql,args){if(sql.includes('SELECT DISTINCT i.*'))return {rows:[integration]};if(sql.includes('pg_try_advisory_lock'))return {rows:[{locked:true}]};if(sql.startsWith('SELECT *,due_on'))return {rows:[charge]};if(sql.startsWith('UPDATE finance_charges')){updates.push({sql,args});return {rows:[]}}if(sql.includes('pg_advisory_unlock'))return {rows:[]};throw Error('Unexpected query in mock: '+sql)}});
 globalThis.fetch=async(url,options)=>{calls.push({url,method:options.method});assert.equal(options.method,'GET');return {ok:true,json:async()=>url.includes('identificationField')?{identificationField:'1'.repeat(47)}:url.includes('externalReference=')?{hasMore:false,data:found?[payment]:[]}:payment}};
 try{await processCharge('charge-ref');return {calls,updates}}finally{pool.connect=connect;globalThis.fetch=transport;if(key===undefined)delete process.env.FINANCE_ENCRYPTION_KEY;else process.env.FINANCE_ENCRYPTION_KEY=key}
}
test('uncertain emission consults the provider and never repeats a POST',async()=>{
 const missing=await recoveryScenario({});assert.equal(missing.calls.length,1);assert.ok(missing.updates.some(u=>u.sql.includes("status='uncertain'")));
 const recovered=await recoveryScenario({found:true});assert.ok(recovered.updates.some(u=>u.args?.[1]==='pay-existing'&&u.args?.[3]==='issued'));assert.ok(recovered.calls.every(c=>c.method==='GET'));
});
test('received Pix is persisted without requesting a new QR code',async()=>{
 const result=await recoveryScenario({received:true});assert.ok(result.updates.some(u=>u.args?.[3]==='received'));assert.ok(!result.calls.some(c=>c.url.includes('pixQrCode')));
});
