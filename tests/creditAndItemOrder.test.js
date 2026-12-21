import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {paymentSchedule} from '../shared/paymentSchedule.js';
import {creditCardSummary} from '../shared/creditCard.js';
import {moveItem} from '../shared/itemOrder.js';
import {commercialToday} from '../shared/commercialPayments.js';
import {pool} from '../backend/src/database/pool.js';
import {prepareSellerPayments} from './helpers/unitGovernance.js';
import {createCommercialQuote,updateCommercialQuote,getCommercialQuote,duplicateCommercialQuote,changeCommercialQuoteStatus,createDirectSale} from '../backend/src/services/commercialQuoteService.js';
import {reviewContext,reviseSale} from '../backend/src/services/saleRevisions.js';
import {buildQuotePreview} from '../backend/src/services/commercialQuoteDocumentService.js';
import {saleCommercialPdf} from '../backend/src/services/pdf/saleCommercialPdfService.js';
after(()=>pool.end());
async function pdfText(buffer){const {getDocument}=await import('file:///C:/Users/Win%2010/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/pdfjs-dist/legacy/build/pdf.mjs');const doc=await getDocument({data:new Uint8Array(buffer),useSystemFonts:true}).promise;let text='';for(let n=1;n<=doc.numPages;n++)text+=(await(await doc.getPage(n)).getTextContent()).items.map(x=>x.str).join(' ')+' ';await doc.destroy();return text}
function assertDocumentOrder(text,names){let previous=-1;for(const name of names){const current=text.indexOf(name,previous+1);assert.ok(current>previous,'Ordem no PDF: '+name);previous=current}}

for(const count of [1,6,8,12])test(`cartão ${count}x: um recebível total e resumo exato`,()=>{
 const schedule=paymentSchedule({method_type:'credit_card',installment_count:count,payment_date:'2099-01-01',installments:[{amount:'1.00',due_date:''}]},1200000);
 assert.equal(schedule.count,count);assert.equal(schedule.installments.length,1);assert.equal(schedule.installments[0].amount,'12000.00');assert.equal(schedule.installments[0].due_date,'2099-01-01');assert.ok(creditCardSummary('12000.00',count).startsWith(count+'x'));
});
test('limite 12 e centavos sem total incorreto',()=>{
 for(const count of [0,13,120])assert.throws(()=>paymentSchedule({method_type:'credit_card',installment_count:count},10000),/1 a 12/);
 assert.match(creditCardSummary('100.00',6),/4x.*16,67.*2x.*16,66/);
 for(const method_type of ['check','bank_slip']){const schedule=paymentSchedule({method_type,installment_count:2,first_due_date:'2027-01-01',installments:[{amount:'40.00',due_date:'2027-01-02'},{amount:'60.00',due_date:'2027-03-04'}]},10000);assert.deepEqual(schedule.installments.map(x=>x.due_date),['2027-01-02','2027-03-04'])}
});
test('setas movem as mesmas referências sem alterar conteúdo',()=>{
 const a={id:'a',quantity:'5',manufacturing_plan:{nodes:[{key:'root'}]}},b={id:'b',notes:'Preservar'};const original=[a,b],next=moveItem(original,1,-1);assert.equal(next[0],b);assert.equal(next[1],a);assert.deepEqual(original,[a,b]);assert.equal(moveItem(original,0,-1),original);assert.equal(moveItem(original,1,1),original);
});
test('ordem persistente, IDs e planejamento preservados; cartão recebido hoje e pendente agregado no futuro',async()=>{
 const client=await pool.connect(),connect=pool.connect.bind(pool),query=pool.query.bind(pool);await client.query('BEGIN');const execute=(sql,args)=>['BEGIN','COMMIT','ROLLBACK'].includes(String(sql).trim().toUpperCase())?Promise.resolve({rows:[],rowCount:0}):client.query(sql,args);pool.connect=async()=>({query:execute,release(){}});pool.query=execute;
 try{
  await prepareSellerPayments(client);const actor=(await client.query('SELECT id FROM users WHERE is_active LIMIT 1')).rows[0].id,user={id:actor,permissions:['commercial.quotes.create','commercial.quotes.edit','commercial.quotes.approve','commercial.sales.create','commercial.sales.revert','commercial.sales.finance','commercial.sales.terms']};
  const cp=(await client.query("INSERT INTO commercial_products(name,commercial_code,measurement_unit_code,commercial_number) VALUES($1,$2,'UN',$3) RETURNING id",['Produto registrado fictício','ORDER-'+randomUUID(),70000000+Math.floor(Math.random()*1000000)])).rows[0];
  const plan={enabled:false,version:0,product_id:null,nodes:[{key:randomUUID(),parent_key:null,product_id:null,new_product:{name:'Planejamento fictício',type:'manufactured'},quantity:'1',unit_code:'UN',sector_id:null,note:'Preservar nota',manufacture:false}]};
  const items=[{name:'Item manual Alpha',code:'A',unit:'UN',quantity:'2',unit_price:'50.00',discount_amount:'5.00',description:'Descrição Alpha',save_product:false,manufacturing_plan:plan},{commercial_product_id:cp.id,unit:'UN',quantity:'1',unit_price:'100.00',discount_amount:'0',description:'Descrição registrada'},{name:'Item manual Beta',unit:'KG',quantity:'1.25',unit_price:'8.00',discount_amount:'0',save_product:false}];
  const fictitiousCustomer=(await client.query("INSERT INTO customers(name,normalized_name,person_type) VALUES('Cliente fictício identificado','cliente ficticio identificado','individual') RETURNING id")).rows[0].id;
  const base={customer_id:fictitiousCustomer,quote_date:commercialToday(),delivery:{mode:'retirada'},items,payment_methods:[{method_type:'credit_card',amount:'200.00',installment_count:6,payment_date:commercialToday()}]};
  const quote=await createCommercialQuote(base,user),before=quote.items;
  const ordered=[before[2],before[0],before[1]].map(item=>({id:item.id,commercial_product_id:item.commercial_product_id,product_id:item.product_id,name:item.product_name_snapshot,code:item.product_code_snapshot,description:item.description_snapshot,unit:item.measurement_unit_snapshot,quantity:item.quantity,unit_price:item.unit_price,discount_amount:item.unit_discount_amount,save_product:false,manufacturing_plan:item.manufacturing_plan}));
  const updated=await updateCommercialQuote(quote.id,{...base,items:ordered,expected_updated_at:quote.updated_at},user);
  assert.deepEqual(updated.items.map(x=>x.id),ordered.map(x=>x.id));
  for(const item of updated.items){const old=before.find(x=>x.id===item.id);const {line_order:oldOrder,...a}=old,{line_order:newOrder,...b}=item;assert.deepEqual(b,a)}
  const reopened=await getCommercialQuote(quote.id);assert.deepEqual(reopened.items.map(x=>x.id),ordered.map(x=>x.id));
  const copied=await duplicateCommercialQuote(quote.id,user);assert.deepEqual(copied.items.map(x=>x.product_name_snapshot),updated.items.map(x=>x.product_name_snapshot));
  const preview=await buildQuotePreview(updated,client);assert.equal(preview.pdf.subarray(0,5).toString(),'%PDF-');assertDocumentOrder(await pdfText(preview.pdf),preview.data.items.map(x=>x.description||x.name));assert.match(await pdfText(preview.pdf),/2x de R\$ 33,34 \+ 4x de R\$ 33,33/);assert.deepEqual(preview.data.items.map(x=>x.name),updated.items.map(x=>x.commercial_product_name_snapshot||x.product_name_snapshot));
  const converted=await changeCommercialQuoteStatus(quote.id,'approved',user,{confirmed:true,manufacture:false,deliveryReviewed:true,delivery:{mode:'retirada'},expected_updated_at:updated.updated_at});
  const sold=(await client.query('SELECT * FROM commercial_sale_items WHERE commercial_sale_id=$1 ORDER BY line_order',[converted.sale.id])).rows;assert.deepEqual(sold.map(x=>x.commercial_quote_item_id),ordered.map(x=>x.id));
  assert.equal(Number((await client.query('SELECT received FROM sale_hub WHERE id=$1',[converted.sale.id])).rows[0].received),200);assert.equal((await client.query('SELECT count(*)::int n FROM sale_installments WHERE sale_id=$1',[converted.sale.id])).rows[0].n,1);
  const receiptPdf=await saleCommercialPdf(converted.sale.id,client);const fs=await import('node:fs/promises');await fs.mkdir('tmp/credit-item-order',{recursive:true});await fs.writeFile('tmp/credit-item-order/quote.pdf',preview.pdf);await fs.writeFile('tmp/credit-item-order/receipt.pdf',receiptPdf);assert.equal(receiptPdf.subarray(0,5).toString(),'%PDF-');assertDocumentOrder(await pdfText(receiptPdf),updated.items.map(x=>x.commercial_product_name_snapshot||x.product_name_snapshot));assert.match(await pdfText(receiptPdf),/2x de R\$ 33,34 \+ 4x de R\$ 33,33/);
  const ctx=await reviewContext(converted.sale.id,user);await reviseSale(converted.sale.id,'revert',{token:ctx.token,reason:'Teste isolado de vínculos',confirmed:true,keepCredit:true},user);
  const priorLinks=(await client.query('SELECT id,commercial_quote_item_id FROM commercial_sale_items WHERE commercial_sale_id=$1 ORDER BY line_order',[converted.sale.id])).rows;
  const revised=await getCommercialQuote(quote.id);const swapped=[ordered[1],ordered[2],ordered[0]];
  const again=await updateCommercialQuote(quote.id,{...base,items:swapped,expected_updated_at:revised.updated_at},user);assert.deepEqual(again.items.map(x=>x.id),swapped.map(x=>x.id));
  assert.deepEqual((await client.query('SELECT id,commercial_quote_item_id FROM commercial_sale_items WHERE commercial_sale_id=$1 ORDER BY line_order',[converted.sale.id])).rows,priorLinks);
  for(const payment_date of [commercialToday(),'2099-01-01']){
   const sale=await createDirectSale({...base,request_id:randomUUID(),items:[items[2],items[0],items[1]],payment_methods:[{method_type:'credit_card',amount:'150.00',installment_count:12,payment_date},{method_type:'cash',amount:'50.00',payment_date:commercialToday()}]},user);
   const ledger=(await client.query('SELECT received,balance FROM sale_hub WHERE id=$1',[sale.id])).rows[0];assert.equal(Number(ledger.received),payment_date===commercialToday()?200:50);assert.equal(Number(ledger.balance),payment_date===commercialToday()?0:150);
   const slots=(await client.query("SELECT * FROM sale_installments WHERE sale_id=$1 AND method='credit_card'",[sale.id])).rows;assert.equal(slots.length,1);assert.equal(Number(slots[0].amount),150);assert.equal(sale.payment_methods_snapshot[0].installment_count,12);
   assert.deepEqual((await client.query('SELECT product_name_snapshot FROM commercial_sale_items WHERE commercial_sale_id=$1 ORDER BY line_order',[sale.id])).rows.map(x=>x.product_name_snapshot),updated.items.map(x=>x.product_name_snapshot));
   if(payment_date!==commercialToday()){
    const context=await reviewContext(sale.id,user);assert.equal(context.schedule.find(x=>x.method==='credit_card').installment_count,12);
    await assert.rejects(reviseSale(sale.id,'terms',{token:context.token,confirmImmediate:true,lines:[{method:'credit_card',amount:'150.00',installment_count:13,due:'2099-01-01'}]},user),/1 a 12/);
    await reviseSale(sale.id,'terms',{token:context.token,confirmImmediate:true,lines:[{method:'credit_card',amount:'150.00',installment_count:8,due:'2099-01-01'}]},user);
    const revised=await reviewContext(sale.id,user);assert.equal(revised.schedule.find(x=>x.method==='credit_card').installment_count,8);assert.equal(Number((await client.query('SELECT received FROM sale_hub WHERE id=$1',[sale.id])).rows[0].received),50);
   }

  }
 }finally{pool.connect=connect;pool.query=query;await client.query('ROLLBACK');client.release()}
});
