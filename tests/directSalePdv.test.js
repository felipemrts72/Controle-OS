import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { localDay, addDays } from '../shared/calendar.js';
import { prepareUnitGovernance } from './helpers/unitGovernance.js';
import { pool } from '../backend/src/database/pool.js';
import { createDirectSale,createCommercialQuote,changeCommercialQuoteStatus,searchCommercialQuoteProducts } from '../backend/src/services/commercialQuoteService.js';
import { createCustomer } from '../backend/src/services/customerService.js';
import { missingBoletoCustomerFields, missingPixCustomerFields } from '../backend/src/services/chargeCustomerValidation.js';
import { saleCommercialPdf } from '../backend/src/services/pdf/saleCommercialPdfService.js';
after(async()=>pool.end());

test('item manual salvo preserva KG no cadastro comercial sem criar produto operacional',async()=>{
 const client=await pool.connect(),realConnect=pool.connect.bind(pool),realQuery=pool.query.bind(pool);await client.query('BEGIN');
 pool.connect=async()=>({query:(sql,args)=>['BEGIN','COMMIT','ROLLBACK'].includes(String(sql).trim().toUpperCase())?Promise.resolve({rows:[],rowCount:0}):client.query(sql,args),release(){}});pool.query=(...args)=>client.query(...args);
 try{
  await prepareUnitGovernance(client);const actor=(await client.query('SELECT id FROM users WHERE is_active LIMIT 1')).rows[0],user={id:actor.id,permissions:['commercial.quotes.create']};
  const name='Material avulso rollback '+randomUUID(),before=(await client.query('SELECT count(*)::int n FROM products')).rows[0].n;
  const quote=await createCommercialQuote({quote_date:'2026-12-15',items:[{name,unit:'KG',quantity:'1.25',unit_price:'16.00',discount_amount:'0',save_product:true}],delivery:{mode:'retirada'}},user);
  const id=quote.items[0].commercial_product_id,commercial=(await client.query('SELECT measurement_unit_code,operational_product_id FROM commercial_products WHERE id=$1',[id])).rows[0];
  assert.equal(commercial.measurement_unit_code,'KG');assert.equal(commercial.operational_product_id,null);
  assert.equal((await searchCommercialQuoteProducts(name,user))[0].unit,'KG');
  assert.equal((await client.query('SELECT count(*)::int n FROM products')).rows[0].n,before);
 }finally{pool.connect=realConnect;pool.query=realQuery;await client.query('ROLLBACK');client.release()}
});

test('conversão por boleto exige complementação antes da venda e preserva o orçamento original',async()=>{
 const client=await pool.connect(),realConnect=pool.connect.bind(pool),realQuery=pool.query.bind(pool);
 await client.query('BEGIN');
 pool.connect=async()=>({query:(sql,args)=>['BEGIN','COMMIT','ROLLBACK'].includes(String(sql).trim().toUpperCase())?Promise.resolve({rows:[],rowCount:0}):client.query(sql,args),release(){}});
 pool.query=(...args)=>client.query(...args);
 try{
  await prepareUnitGovernance(client);
  const actor=(await client.query('SELECT id FROM users WHERE is_active LIMIT 1')).rows[0];
  const user={id:actor.id,permissions:['commercial.quotes.create','commercial.quotes.approve','commercial.sales.charges.issue']};
  const quote=await createCommercialQuote({quote_date:'2026-12-15',delivery:{mode:'retirada'},items:[{name:'Item de conversão rollback',unit:'UN',quantity:'1',unit_price:'10.00',discount_amount:'0',save_product:false}],payment_methods:[{method_type:'bank_slip',amount:'10.00',installment_count:1,first_due_date:'2026-12-30'}]},user);
  const options={confirmed:true,manufacture:false,deliveryReviewed:true,delivery:{mode:'retirada'},expected_updated_at:quote.updated_at};
  await assert.rejects(()=>changeCommercialQuoteStatus(quote.id,'approved',user,options),error=>error.code==='CHARGE_CUSTOMER_INCOMPLETE');
  assert.equal((await client.query('SELECT count(*)::int n FROM commercial_sales WHERE commercial_quote_id=$1',[quote.id])).rows[0].n,0);
  const digits=Array.from({length:9},()=>Math.floor(Math.random()*10));for(let n=9;n<11;n++){const sum=digits.reduce((total,d,i)=>total+d*(n+1-i),0);const v=(sum*10)%11;digits.push(v===10?0:v);}
  const customer=await createCustomer({name:'Cliente isolado '+randomUUID(),person_type:'individual',tax_id:digits.join(''),phone:'66999999999',zip_code:'78530000',address:'Rua de teste isolado',address_number:'1',neighborhood:'Centro',city:'Peixoto de Azevedo',state:'MT'},actor.id);
  const result=await changeCommercialQuoteStatus(quote.id,'approved',user,{...options,customer_id:customer.id});
  assert.ok(result.sale?.id);
  const sale=(await client.query('SELECT customer_id,customer_snapshot FROM commercial_sales WHERE id=$1',[result.sale.id])).rows[0];
  assert.equal(sale.customer_id,customer.id);assert.equal(sale.customer_snapshot.tax_id,customer.tax_id);
  const original=(await client.query('SELECT customer_id FROM commercial_quotes WHERE id=$1',[quote.id])).rows[0];assert.equal(original.customer_id,null);
  assert.equal((await client.query('SELECT count(*)::int n FROM finance_charges WHERE sale_id=$1',[result.sale.id])).rows[0].n,0);
 }finally{pool.connect=realConnect;pool.query=realQuery;await client.query('ROLLBACK');client.release()}
});

test('consumidor padrão não atende boleto nem Pix dinâmico',()=>{
  assert.ok(missingBoletoCustomerFields({name:'Consumidor padrão'}).includes('cliente identificado'));
  assert.ok(missingPixCustomerFields({name:'Consumidor padrão'}).includes('CPF ou CNPJ válido'));
});

test('boleto exige contato alternativo e endereço; Pix dinâmico exige identidade',()=>{
  const customer={id:randomUUID(),name:'Cliente Teste',tax_id:'52998224725',phone:'65999999999',address:{zip_code:'78530000',street:'Rua Teste',number:'S/N',neighborhood:'Centro',city:'Peixoto de Azevedo',state:'MT'}};
  assert.deepEqual(missingBoletoCustomerFields(customer),[]);
  assert.deepEqual(missingPixCustomerFields(customer),[]);
  assert.ok(missingBoletoCustomerFields({...customer,phone:null,whatsapp:null,email:null}).includes('telefone, WhatsApp ou e-mail válido'));
  assert.deepEqual(missingBoletoCustomerFields({...customer,phone:null,whatsapp:'65999999999',email:null}),[]);
  assert.deepEqual(missingBoletoCustomerFields({...customer,phone:null,email:'teste@example.com'}),[]);
});

test('PDV usa orçamento interno individual e repete a mesma venda pela chave de requisição',async()=>{
  const client=await pool.connect();const realConnect=pool.connect.bind(pool);
  await client.query('BEGIN');
  pool.connect=async()=>({query:(...args)=>{const command=String(args[0]).trim().toUpperCase();return ['BEGIN','COMMIT','ROLLBACK'].includes(command)?Promise.resolve({rows:[],rowCount:0}):client.query(...args)},release(){}});
  try{
    await prepareUnitGovernance(client);
    const userId=(await client.query('SELECT id FROM users WHERE is_active=true ORDER BY id LIMIT 1')).rows[0]?.id;
    assert.ok(userId,'É necessário um usuário local para o teste.');
    const user={id:userId,username:'synthetic-pdv',permissions:['commercial.sales.create']};
    const request_id=randomUUID();
    const input={request_id,customer_name:'Consumidor padrão',items:[{name:'Peça de teste isolado',quantity:'2',unit_price:'10.00',discount_amount:'0',save_product:false}],payment_methods:[{method_type:'cash',amount:'20.00',installment_count:1,first_due_date:'2026-12-10'}],delivery:{mode:'retirada'}};
    const sale=await createDirectSale(input,user);
    await assert.rejects(createDirectSale({...input,request_id:randomUUID(),items:[{...input.items[0],quantity:'1.001'}]},user),error=>error.status===400&&/inteiro positivo/.test(error.message));
    await assert.rejects(createDirectSale({...input,request_id:randomUUID(),items:[{...input.items[0],unit:'KG',quantity:'1.234'}]},user),error=>error.status===400&&/2 casas/.test(error.message));
    const weighted=await createDirectSale({...input,request_id:randomUUID(),items:[{...input.items[0],unit:'KG',quantity:'1.25',unit_price:'16.00',unit_weight_kg:null}],delivery:{mode:'transportadora',estimated_weight_kg:1.25,weight_missing_items:0},payment_methods:[{method_type:'cash',amount:'20.00',installment_count:1,first_due_date:'2026-12-10'}]},user);
    assert.equal(weighted.delivery.estimated_weight_kg,1.25);
    const unitWeighted=await createDirectSale({...input,request_id:randomUUID(),items:[{...input.items[0],unit_weight_kg:'1.250'}],delivery:{mode:'transportadora',estimated_weight_kg:2.5,weight_missing_items:0}},user);
    const weightSnapshot=(await client.query('SELECT unit_weight_kg_snapshot,operational_product_id FROM commercial_sale_items WHERE commercial_sale_id=$1',[unitWeighted.id])).rows[0];
    assert.equal(Number(weightSnapshot.unit_weight_kg_snapshot),1.25);assert.equal(weightSnapshot.operational_product_id,null);
    for(const method_type of ['cash','pix','debit_card','credit_card','bank_transfer','other']){
      const today=localDay('America/Cuiaba'),request_id=randomUUID();
      const immediateInput={...input,request_id,payment_methods:[{method_type,amount:'20.00',installment_count:method_type==='credit_card'?2:1,first_due_date:today}]};
      const received=await createDirectSale(immediateInput,user);
      const ledger=(await client.query('SELECT received,balance FROM sale_hub WHERE id=$1',[received.id])).rows[0];
      assert.equal(Number(ledger.received),20,method_type);assert.equal(Number(ledger.balance),0);
      assert.equal((await createDirectSale(immediateInput,user)).id,received.id);
      assert.equal(Number((await client.query('SELECT sum(amount) total FROM sale_receipts WHERE sale_id=$1',[received.id])).rows[0].total),20);
      const countBefore=(await client.query('SELECT count(*)::int n FROM sale_receipts WHERE sale_id=$1',[received.id])).rows[0].n;
      await saleCommercialPdf(received.id,client);
      assert.equal((await client.query('SELECT count(*)::int n FROM sale_receipts WHERE sale_id=$1',[received.id])).rows[0].n,countBefore);
      const future=await createDirectSale({...immediateInput,request_id:randomUUID(),payment_methods:[{method_type,amount:'20.00',first_due_date:addDays(today,4)}]},user);
      assert.equal(Number((await client.query('SELECT received FROM sale_hub WHERE id=$1',[future.id])).rows[0].received),0);
    }
    const repeated=await createDirectSale(input,user);
    assert.equal(repeated.id,sale.id);
    assert.equal(sale.origin,'pdv');
    const quote=(await client.query('SELECT internal_pdv,pdv_request_id FROM commercial_quotes WHERE id=$1',[sale.commercial_quote_id])).rows[0];
    assert.equal(quote.internal_pdv,true);
    assert.equal(quote.pdv_request_id,request_id);
    const manual=(await client.query('SELECT item_type,operational_product_id,commercial_product_id FROM commercial_sale_items WHERE commercial_sale_id=$1',[sale.id])).rows[0];
    assert.equal(manual.item_type,'manual');assert.equal(manual.operational_product_id,null);assert.equal(manual.commercial_product_id,null);
    assert.equal((await client.query('SELECT count(*)::int n FROM commercial_sales WHERE commercial_quote_id=$1',[sale.commercial_quote_id])).rows[0].n,1);
    const pdf=await saleCommercialPdf(sale.id,client);
    assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
    for(const method of ['pix','debit_card','credit_card']){
      const next=await createDirectSale({...input,request_id:randomUUID(),payment_methods:[{method_type:method,amount:'20.00',installment_count:1,first_due_date:'2026-12-10'}]},user);
      assert.equal(next.origin,'pdv');
      assert.equal(next.payment_methods_snapshot[0].method_type,method);
    }
    const mixed=await createDirectSale({...input,request_id:randomUUID(),payment_methods:[{method_type:'cash',amount:'5.00',first_due_date:'2026-12-10'},{method_type:'pix',amount:'15.00',first_due_date:'2026-12-10'}]},user);
    assert.equal(mixed.payment_methods_snapshot.length,2);
    const scheduled=await createDirectSale({...input,request_id:randomUUID(),payment_methods:[{method_type:'credit_card',amount:'20.00',installment_count:2,first_due_date:'2026-12-10',installments:[{amount:'8.00',due_date:'2026-12-11'},{amount:'12.00',due_date:'2027-01-15'}]}]},user);
    assert.deepEqual(scheduled.payment_methods_snapshot[0].installments.map(piece=>[piece.amount,piece.due_date.slice(0,10)]),[['8.00','2026-12-11'],['12.00','2027-01-15']]);
    await assert.rejects(createDirectSale({...input,request_id:randomUUID(),payment_methods:[{method_type:'credit_card',amount:'20.00',installment_count:2,first_due_date:'2026-12-10',installments:[{amount:'8.00'},{amount:'11.00'}]}]},user),error=>error.status===400&&/soma das parcelas/.test(error.message));
    await assert.rejects(createDirectSale({...input,request_id:randomUUID(),payment_methods:[{method_type:'bank_slip',amount:'20.00',first_due_date:'2026-12-10'}]},user),error=>error.status===403);
    await assert.rejects(createDirectSale({...input,request_id:randomUUID(),payment_methods:[{method_type:'bank_slip',amount:'20.00',first_due_date:'2026-12-10'}]}, {...user,permissions:[...user.permissions,'finance.charges.issue']}),error=>error.status===400&&/cliente identificado/.test(error.message));
  }finally{pool.connect=realConnect;await client.query('ROLLBACK');client.release();}
});
