import { listReceivables, receivablesStats } from '../backend/src/services/financeReceivables.js';
import { reviewContext, reviseSale } from '../backend/src/services/saleRevisions.js';
import { cancelConfirmedCharge } from '../backend/src/services/financeCharges.js';
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pool} from '../backend/src/database/pool.js';
import {prepareSellerPayments} from './helpers/unitGovernance.js';
import {encryptFinancialSecret} from '../backend/src/services/financeSecrets.js';
import {createCustomer} from '../backend/src/services/customerService.js';
import {createDirectSale,createCommercialQuote,changeCommercialQuoteStatus} from '../backend/src/services/commercialQuoteService.js';
import {automaticSaleCharges} from '../backend/src/services/automaticSaleCharges.js';
import {processCharge,requestCharge} from '../backend/src/services/financeCharges.js';
import {regenerateCommercialPix} from '../backend/src/services/commercialPixService.js';
import {chooseCommercialBank} from '../backend/src/services/commercialBankService.js';
import {paymentFields,commercialToday} from '../shared/commercialPayments.js';
after(()=>pool.end());
test('modalidades possuem campos próprios e instituição precisa ser padrão explícito',()=>{
 for(const type of ['cash','pix','debit_card'])assert.deepEqual(paymentFields(type),{paymentDate:true,installments:false,dueDate:false,dynamicPix:false});
 assert.equal(paymentFields('credit_card').installments,true);assert.equal(paymentFields('credit_card').dueDate,false);assert.equal(paymentFields('bank_slip').dueDate,true);assert.equal(paymentFields('pix_dynamic').paymentDate,false);
 const options=[{account_id:'a',pix_enabled:true,boleto_enabled:true,default_pix_account_id:'a',default_boleto_account_id:'a'},{account_id:'b',pix_enabled:true,boleto_enabled:true}];
 assert.equal(chooseCommercialBank(options,'PIX').account_id,'a');assert.throws(()=>chooseCommercialBank([{account_id:'x',pix_enabled:true}],'PIX'),/padrão/);assert.throws(()=>chooseCommercialBank(options,'PIX','b',{permissions:['commercial.sales.charges.issue']}),e=>e.status===403);
});
test('vendedor emite cobranças próprias, expira/regenera Pix e confirma pagamento sem duplicar nem alterar boletos',async()=>{
 const connect=pool.connect.bind(pool),originalQuery=pool.query.bind(pool),transport=globalThis.fetch,client=await connect();await client.query('BEGIN');
 try{
  await prepareSellerPayments(client);
  const actor=(await client.query('SELECT id FROM users WHERE is_active LIMIT 1')).rows[0].id;
  const user={id:actor,role_slug:'vendedor',permissions:['commercial.sales.create','commercial.sales.charges.issue','commercial.quotes.create','commercial.quotes.approve']};
  const account=(await client.query("INSERT INTO finance_accounts(name,institution,beneficiary,tax_id) VALUES($1,'asaas','Teste isolado','52998224725') RETURNING id",['Conta mock '+randomUUID()])).rows[0];
  const integration=(await client.query("INSERT INTO finance_integrations(account_id,provider,environment,enabled,production_authorized,tested_at,boleto_enabled,pix_enabled,auto_receipts_enabled,credentials,actor) VALUES($1,'asaas','production',true,true,now(),true,true,true,$2,$3) RETURNING id",[account.id,encryptFinancialSecret({apiKey:'mock-not-real'}),actor])).rows[0];
  await client.query('INSERT INTO finance_asaas_preferences(integration_id) VALUES($1)',[integration.id]);
  const options=[{account_id:account.id,integration_id:integration.id,name:'Conta mock',institution:'asaas',boleto_enabled:true,pix_enabled:true,default_boleto_account_id:account.id,default_pix_account_id:account.id}];
  const execute=(sql,args)=>sql.includes('SELECT i.id integration_id,a.id account_id')?Promise.resolve({rows:options}):['BEGIN','COMMIT','ROLLBACK'].includes(String(sql).trim().toUpperCase())?Promise.resolve({rows:[]}):client.query(sql,args);
  pool.connect=async()=>({query:execute,release(){}});pool.query=execute;
  const digits=Array.from({length:9},()=>Math.floor(Math.random()*10));for(let n=9;n<11;n++){const sum=digits.reduce((t,d,i)=>t+d*(n+1-i),0),v=sum*10%11;digits.push(v===10?0:v)}
  const customer=await createCustomer({name:'Cliente mock '+randomUUID(),person_type:'individual',tax_id:digits.join(''),phone:'66999999999',zip_code:'78530000',address:'Rua mock',address_number:'1',neighborhood:'Centro',city:'Peixoto de Azevedo',state:'MT'},actor);
  const payments=new Map(),calls=[];let race=false,failureId=null;
  globalThis.fetch=async(url,config)=>{
   if(failureId&&String(url).includes(failureId))throw new Error('Mock bank offline');
   calls.push({method:config.method,path:new URL(url).pathname});const path=new URL(url).pathname,body=config.body?JSON.parse(config.body):null;
   let result;
   if(path.endsWith('/customers'))result={hasMore:false,data:[{id:'cus-mock',name:customer.name,cpfCnpj:customer.tax_id,postalCode:'78530000',notificationDisabled:true}]};
   else if(path.endsWith('/customers/cus-mock'))result={id:'cus-mock',name:customer.name,cpfCnpj:customer.tax_id,postalCode:'78530000',notificationDisabled:true};
   else if(path.endsWith('/payments')&&config.method==='POST'){result={...body,id:'pay_'+payments.size,status:'PENDING',invoiceUrl:'https://example.invalid/invoice',deleted:false};payments.set(result.id,result)}
   else if(path.endsWith('/payments'))result={hasMore:false,data:[...payments.values()].filter(p=>p.externalReference===new URL(url).searchParams.get('externalReference'))};
   else if(path.endsWith('/pixQrCode'))result={payload:'mock-pix',encodedImage:'mock-image',expirationDate:'2099-01-01'};
   else if(path.endsWith('/identificationField'))result={identificationField:'1'.repeat(47)};
   else {const id=path.split('/').at(-1),payment=payments.get(id);assert.ok(payment,'Nenhuma chamada a cobrança real é permitida.');if(config.method==='DELETE'){if(race){payment.status='RECEIVED';payment.paymentDate=commercialToday();result={deleted:false};race=false}else{payment.deleted=true;result={deleted:true}}}else result=payment;}
   return {ok:true,json:async()=>result};
  };
  const input=method=>({request_id:randomUUID(),customer_id:customer.id,items:[{name:'Produto mock',unit:'UN',quantity:'1',unit_price:'20.00',discount_amount:'0',save_product:false}],delivery:{mode:'retirada'},payment_methods:[{method_type:method,amount:'20.00',installment_count:1,first_due_date:commercialToday(),payment_date:commercialToday()}]});
  await assert.rejects(createDirectSale(input('bank_slip'),{id:actor,permissions:['commercial.sales.create']}),e=>e.status===403);
  for(const method of ['bank_slip','pix_dynamic']){
   const body=input(method),sale=await createDirectSale(body,user),again=await createDirectSale(body,user);assert.equal(sale.id,again.id);
   const charges=await automaticSaleCharges(sale.id,user),repeated=await automaticSaleCharges(sale.id,user);assert.equal(charges[0].status,'issued');assert.equal(repeated[0].id,charges[0].id);assert.equal((await client.query('SELECT count(*)::int n FROM finance_charges WHERE sale_id=$1',[sale.id])).rows[0].n,1);
   await assert.rejects(requestCharge(sale.id,{installment:charges[0].installment,integration_id:integration.id,method:charges[0].method,automatic:true,confirmed:true},{...user,id:randomUUID()}),e=>e.status===403);
   if(method==='bank_slip'){await requestCharge(sale.id,{installment:charges[0].installment,integration_id:integration.id,method:'BOLETO',automatic:true,confirmed:true,amount:'999.00',due_on:'2099-01-01'},user);const preserved=(await client.query('SELECT amount,due_on::text FROM finance_charges WHERE id=$1',[charges[0].id])).rows[0];assert.equal(Number(preserved.amount),20);assert.equal(preserved.due_on,commercialToday());assert.equal(charges[0].pix_expires_at,null);assert.ok(!user.permissions.includes('finance.charges.cancel'));assert.ok(!user.permissions.includes('finance.charges.edit'));continue;}
   assert.ok(Math.abs(new Date(charges[0].pix_expires_at).getTime()-Date.now()-300000)<10000);
   const id=charges[0].id;await client.query("UPDATE finance_charges SET pix_expires_at=now()-interval '1 second',next_attempt=now() WHERE id=$1",[id]);await processCharge(id);
   assert.equal((await client.query('SELECT status FROM finance_charges WHERE id=$1',[id])).rows[0].status,'cancelled');
   await regenerateCommercialPix(sale.id,id,user);await regenerateCommercialPix(sale.id,id,user);assert.equal((await client.query('SELECT count(*)::int n FROM finance_charges WHERE sale_id=$1',[sale.id])).rows[0].n,2);assert.equal((await client.query("SELECT count(*)::int n FROM finance_charges WHERE sale_id=$1 AND status<>'cancelled'",[sale.id])).rows[0].n,1);
   const fresh=(await client.query("SELECT * FROM finance_charges WHERE sale_id=$1 AND status='issued'",[sale.id])).rows[0];payments.get(fresh.external_id).status='RECEIVED';payments.get(fresh.external_id).paymentDate=commercialToday();await client.query('UPDATE finance_charges SET next_attempt=now() WHERE id=$1',[fresh.id]);await processCharge(fresh.id);await processCharge(fresh.id);
   assert.equal((await client.query('SELECT count(*)::int n FROM sale_receipts WHERE sale_id=$1',[sale.id])).rows[0].n,1);await assert.rejects(regenerateCommercialPix(sale.id,fresh.id,user),e=>e.status===409);
  }
  const manager={...user,permissions:[...user.permissions,'commercial.sales.cancel','commercial.sales.finance','commercial.sales.terms','finance.charges.cancel']};
  const cancelInput=id=>reviewContext(id,manager).then(ctx=>({token:ctx.token,reason:'Teste isolado de cancelamento',confirmed:true,cancelCharges:true}));
  const partial=await createDirectSale({...input('bank_slip'),payment_methods:[{method_type:'bank_slip',amount:'20.00',installment_count:2,first_due_date:commercialToday()}]},user);
  const partialCharges=(await automaticSaleCharges(partial.id,user)).sort((a,b)=>a.id.localeCompare(b.id));
  failureId=(await client.query('SELECT external_id FROM finance_charges WHERE id=$1',[partialCharges[1].id])).rows[0].external_id;
  await assert.rejects(reviseSale(partial.id,'cancel',await cancelInput(partial.id),manager),e=>e.status===409);
  assert.equal((await client.query('SELECT status FROM commercial_sales WHERE id=$1',[partial.id])).rows[0].status,'confirmed');
  assert.equal((await client.query('SELECT status FROM finance_charges WHERE id=$1',[partialCharges[0].id])).rows[0].status,'cancelled');
  failureId=null;await reviseSale(partial.id,'cancel',await cancelInput(partial.id),manager);
  assert.equal((await client.query('SELECT status FROM commercial_sales WHERE id=$1',[partial.id])).rows[0].status,'cancelled');
  for(const future of [false,true]){
    const changing=await createDirectSale(input('bank_slip'),user),[charge]=await automaticSaleCharges(changing.id,user);
    await cancelConfirmedCharge(charge.id,manager,{confirmed:true,reason:'Cliente alterou o pagamento'});
    assert.equal((await client.query('SELECT status FROM commercial_sales WHERE id=$1',[changing.id])).rows[0].status,'confirmed');
    assert.equal(Number((await client.query('SELECT balance FROM sale_hub WHERE id=$1',[changing.id])).rows[0].balance),20);
    const ctx=await reviewContext(changing.id,manager);
    await reviseSale(changing.id,'terms',{token:ctx.token,confirmImmediate:true,lines:[{method:'cash',amount:'20.00',due:future?'2099-01-01':commercialToday()}]},manager);
    assert.equal(Number((await client.query('SELECT received FROM sale_hub WHERE id=$1',[changing.id])).rows[0].received),future?0:20);
  }
  const cashQuote=await createCommercialQuote({...input('cash'),quote_date:commercialToday()},user);
  assert.equal((await client.query('SELECT count(*)::int n FROM commercial_sales WHERE commercial_quote_id=$1',[cashQuote.id])).rows[0].n,0);
  const cashConverted=await changeCommercialQuoteStatus(cashQuote.id,'approved',user,{confirmed:true,manufacture:false,deliveryReviewed:true,delivery:{mode:'retirada'},expected_updated_at:cashQuote.updated_at});
  assert.equal(Number((await client.query('SELECT received FROM sale_hub WHERE id=$1',[cashConverted.sale.id])).rows[0].received),20);
  const cash=await createDirectSale(input('cash'),user);assert.equal((await client.query('SELECT count(*)::int n FROM sale_receipts WHERE sale_id=$1',[cash.id])).rows[0].n,1);assert.ok(cash.payment_methods_snapshot[0].payment_date);
  const paidCtx=await reviewContext(cash.id,manager);
  await reviseSale(cash.id,'cancel',{token:paidCtx.token,reason:'Regularização autorizada: preservar crédito',confirmed:true,keepCredit:true},manager);
  assert.equal((await client.query('SELECT count(*)::int n FROM sale_receipts WHERE sale_id=$1 AND reversed_at IS NULL',[cash.id])).rows[0].n,1);
  const ledgerRows=await listReceivables({search:customer.name,status:'all'});
  for(const row of ledgerRows)assert.equal(Number(row.amount)-Number(row.received),Number(row.balance));
  assert.ok(ledgerRows.some(row=>row.sale_id===cash.id&&row.status==='Cancelada'));
  assert.ok(!(await listReceivables({search:customer.name})).some(row=>row.sale_id===cash.id));
  const stats=await receivablesStats({search:customer.name});
  const pendingRows=await listReceivables({search:customer.name});
  assert.equal(Number(stats['Total a receber']),pendingRows.reduce((sum,row)=>sum+Number(row.balance),0));
  const concurrent=await createDirectSale(input('pix_dynamic'),user),[c]=await automaticSaleCharges(concurrent.id,user);await client.query("UPDATE finance_charges SET pix_expires_at=now()-interval '1 second',next_attempt=now() WHERE id=$1",[c.id]);race=true;await processCharge(c.id);assert.equal((await client.query('SELECT status FROM finance_charges WHERE id=$1',[c.id])).rows[0].status,'cancel_pending');await client.query('UPDATE finance_charges SET next_attempt=now() WHERE id=$1',[c.id]);await processCharge(c.id);assert.equal((await client.query('SELECT status FROM finance_charges WHERE id=$1',[c.id])).rows[0].status,'received');assert.equal((await client.query('SELECT count(*)::int n FROM sale_receipts WHERE sale_id=$1',[concurrent.id])).rows[0].n,1);
  const quote=await createCommercialQuote({...input('pix_dynamic'),quote_date:commercialToday()},user);assert.equal(quote.payment_methods[0].is_dynamic_pix,true);assert.equal((await client.query('SELECT count(*)::int n FROM finance_charges c JOIN commercial_sales s ON s.id=c.sale_id WHERE s.commercial_quote_id=$1',[quote.id])).rows[0].n,0);
  const converted=await changeCommercialQuoteStatus(quote.id,'approved',user,{confirmed:true,manufacture:false,deliveryReviewed:true,delivery:{mode:'retirada'},expected_updated_at:quote.updated_at});const issued=await automaticSaleCharges(converted.sale.id,user);assert.equal(issued[0].status,'issued');assert.ok(calls.some(c=>c.method==='DELETE'));assert.ok(!calls.some(c=>c.path.includes('refund')));
 }finally{pool.connect=connect;pool.query=originalQuery;globalThis.fetch=transport;await client.query('ROLLBACK');client.release()}
});
