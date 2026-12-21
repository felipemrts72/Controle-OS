import {creditCardSummary} from '../shared/creditCard.js';
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {paymentSchedule} from '../shared/paymentSchedule.js';
import {changePaymentType,commercialToday} from '../shared/commercialPayments.js';
import {pool} from '../backend/src/database/pool.js';
import {prepareSellerPayments} from './helpers/unitGovernance.js';
import {createCommercialQuote,updateCommercialQuote,duplicateCommercialQuote,changeCommercialQuoteStatus,createDirectSale} from '../backend/src/services/commercialQuoteService.js';
import {buildQuotePreview} from '../backend/src/services/commercialQuoteDocumentService.js';
after(()=>pool.end());
for(const interval of [15,30,45,60])test(`cheque: quatro parcelas a cada ${interval} dias`,()=>{
 const plan=paymentSchedule({method_type:'check',installment_count:4,first_due_date:'2027-02-19',installment_interval_days:interval,installments:[]},13000000);
 assert.deepEqual(plan.installments.map(p=>p.amount),['32500.00','32500.00','32500.00','32500.00']);
 assert.equal((Date.parse(plan.installments[3].due_date)-Date.parse('2027-02-19'))/86400000,interval*3);
});
for(const type of ['pix','check','credit_card','cash','debit_card'])test(`${type}: array vazio gera cronograma padrão`,()=>assert.equal(paymentSchedule({...changePaymentType({},type),installments:[]},10000).count,1));
test('cartão em três parcelas e distribuição de centavos',()=>{
 const plan=paymentSchedule({method_type:'credit_card',installment_count:3,installments:[],payment_date:commercialToday()},10000);
 assert.deepEqual(plan.installments.map(p=>p.amount),['100.00']);assert.match(creditCardSummary('100.00',3),/1x.*33,34.*2x.*33,33/);
});
test('edição individual e compatibilidade com quantidade ausente',()=>{
 const installments=[{amount:'50.00',due_date:'2027-02-19'},{amount:'50.00',due_date:'2027-04-22'}];
 assert.deepEqual(paymentSchedule({method_type:'check',installments},10000).installments.map(p=>p.due_date),installments.map(p=>p.due_date));
 assert.equal(paymentSchedule({method_type:'check',installments},10000).count,2);
});
for(const [payment,cents,field,pattern] of [
 [{method_type:'credit_card',installment_count:0},10000,'installment_count',/Condição 2 — Cartão de crédito/],
 [{method_type:'check',installment_count:2,installment_interval_days:0},10000,'installment_interval_days',/intervalo/],
 [{method_type:'check',installments:[{amount:'100.00',due_date:''}]},10000,'installments.0.due_date',/vencimento da parcela 1/],
 [{method_type:'check',installments:[{amount:'99.99',due_date:'2027-02-19'}]},10000,'installments',/R\$\s*0,01/]
])test(`erro específico: ${field}`,()=>assert.throws(()=>paymentSchedule(payment,cents,1),error=>error.field==='payment_methods.1.'+field&&pattern.test(error.message)));
test('orçamentos reais reproduzidos com dados fictícios: salvar, editar, duplicar, PDF, converter e PDV',async()=>{
 const client=await pool.connect(),originalConnect=pool.connect.bind(pool),originalQuery=pool.query.bind(pool);await client.query('BEGIN');
 const execute=(sql,args)=>['BEGIN','COMMIT','ROLLBACK'].includes(String(sql).trim().toUpperCase())?Promise.resolve({rows:[],rowCount:0}):client.query(sql,args);
 pool.connect=async()=>({query:execute,release(){}});pool.query=execute;
 try{
  await prepareSellerPayments(client);const actor=(await client.query('SELECT id FROM users WHERE is_active LIMIT 1')).rows[0].id;
  const user={id:actor,permissions:['commercial.quotes.create','commercial.quotes.edit','commercial.quotes.approve','commercial.quotes.view','commercial.sales.create']};
  const fictitiousCustomer=(await client.query("INSERT INTO customers(name,normalized_name,person_type) VALUES('Cliente fictício identificado','cliente ficticio identificado','individual') RETURNING id")).rows[0].id;
  const base=total=>({customer_id:fictitiousCustomer,quote_date:commercialToday(),customer_name:'Cliente fictício hotfix',delivery:{mode:'retirada'},items:[{name:'Item fictício '+randomUUID(),unit:'UN',quantity:'1',unit_price:total,discount_amount:'0',save_product:false}]});
  const cases=[
   [{method_type:'pix',amount:'100.00',installments:[]}],
   [{method_type:'check',amount:'100.00',installments:[],first_due_date:'2027-02-19'}],
   [{method_type:'check',amount:'100.00',installment_count:4,installment_interval_days:15,first_due_date:'2027-02-19',installments:[]}],
   [{method_type:'credit_card',amount:'100.00',installment_count:1,installments:[]}],
   [{method_type:'credit_card',amount:'100.00',installment_count:3,installments:[]}]
  ];
  for(const payment_methods of cases){
   const quote=await createCommercialQuote({...base('100.00'),payment_methods},user);
   assert.equal(Number(quote.total),100);
   const sale=await createDirectSale({...base('100.00'),request_id:randomUUID(),payment_methods},user);
   const ledger=(await client.query('SELECT received,balance FROM sale_hub WHERE id=$1',[sale.id])).rows[0];
   assert.equal(Number(ledger.received),payment_methods[0].method_type==='check'?0:100);
   assert.equal((await client.query('SELECT count(*)::int n FROM finance_charges WHERE sale_id=$1',[sale.id])).rows[0].n,0);
  }
  const payment_methods=[{method_type:'pix',amount:'100000.00',payment_date:'2026-12-18',installments:[]},...['2027-02-19','2027-03-19','2027-04-19','2027-05-19'].map(first_due_date=>({method_type:'check',amount:'32500.00',first_due_date,installments:[]}))];
  const input={...base('230000.00'),payment_methods};
  const quote=await createCommercialQuote(input,user);assert.equal(Number(quote.total),230000);
  assert.equal((await client.query('SELECT count(*)::int n FROM commercial_sales WHERE commercial_quote_id=$1',[quote.id])).rows[0].n,0);
  const updated=await updateCommercialQuote(quote.id,{...input,expected_updated_at:quote.updated_at,payment_methods:quote.payment_methods.map(method=>({...method,installment_count:undefined}))},user);
  assert.deepEqual(updated.payment_methods.slice(1).map(m=>new Date(m.installments[0].due_date).toISOString().slice(0,10)),payment_methods.slice(1).map(m=>m.first_due_date));
  const duplicated=await duplicateCommercialQuote(quote.id,user);assert.equal(Number(duplicated.total),230000);assert.equal(duplicated.payment_methods.length,5);
  const preview=await buildQuotePreview(duplicated,client);assert.equal(preview.pdf.subarray(0,5).toString(),'%PDF-');
  const result=await changeCommercialQuoteStatus(duplicated.id,'approved',user,{confirmed:true,manufacture:false,deliveryReviewed:true,delivery:{mode:'retirada'},expected_updated_at:duplicated.updated_at});
  assert.equal((await client.query('SELECT count(*)::int n FROM sale_installments WHERE sale_id=$1',[result.sale.id])).rows[0].n,5);
  assert.equal((await client.query('SELECT count(*)::int n FROM finance_charges WHERE sale_id=$1',[result.sale.id])).rows[0].n,0);
 }finally{pool.connect=originalConnect;pool.query=originalQuery;await client.query('ROLLBACK');client.release()}
});
