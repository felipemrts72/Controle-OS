import test,{after} from 'node:test';
after(()=>pool.end());
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pool} from '../backend/src/database/pool.js';
import {createDirectSale,createCommercialQuote,getCommercialQuote,searchCommercialQuoteProducts} from '../backend/src/services/commercialQuoteService.js';
import {prepareUnitGovernance} from './helpers/unitGovernance.js';
import {includeSpareParts} from '../shared/spareParts.js';
test('peças persistem em orçamento e PDV; previsão interna acompanha todas as modalidades sem estoque ou fabricação',async()=>{
 const client=await pool.connect(),connect=pool.connect,query=pool.query;
 await client.query('BEGIN');
 pool.query=(...args)=>client.query(...args);
 pool.connect=async()=>({query:(sql,args)=>['BEGIN','COMMIT','ROLLBACK'].includes(String(sql).trim().toUpperCase())?Promise.resolve({rows:[],rowCount:0}):client.query(sql,args),release(){}});
 try{
  await prepareUnitGovernance(client);
  const actor=(await client.query('SELECT id FROM users WHERE is_active LIMIT 1')).rows[0];
  const user={id:actor.id,is_super_admin:true};
  const ids=[randomUUID(),randomUUID()];
  for(const [index,id] of ids.entries())await client.query("INSERT INTO commercial_products(id,name,commercial_code,measurement_unit_code,is_active,created_by,updated_by) VALUES($1,$2,$3,'UN',TRUE,$4,$4)",[id,'Peça fictícia '+id,'SP-'+index+'-'+id,actor.id]);
  const choices=(await searchCommercialQuoteProducts('Peça fictícia',user)).filter(row=>ids.includes(row.commercial_product_id)).map(row=>({...row,quantity:'2',reference_price:'10.00'}));
  assert.equal(choices.length,2);
  const items=includeSpareParts([{name:'Manual existente',unit:'UN',quantity:'1',unit_price:'5',discount_amount:0,save_product:false}],choices);
  const quote=await createCommercialQuote({items,quote_date:'2026-12-29'},user);
  assert.equal(quote.items.length,3);assert.equal(Number(quote.total),45);
  assert.equal(Number((await getCommercialQuote(quote.id,client)).items[1].quantity),2);
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Cuiaba'}).format(new Date());
  for(const mode of ['retirada','transportadora','frota_propria','a_definir']){
   const sale=await createDirectSale({request_id:randomUUID(),items,promised_date:'2027-02-10',delivery:{mode},payment_methods:[{method_type:'cash',amount:'45.00',payment_date:today}]},user);
   const saved=(await client.query('SELECT promised_date::text FROM commercial_quotes WHERE id=$1',[sale.commercial_quote_id])).rows[0];
   const hub=(await client.query('SELECT promised_date::text FROM sale_hub WHERE id=$1',[sale.id])).rows[0];
   assert.equal(saved.promised_date,'2027-02-10');assert.equal(hub.promised_date,'2027-02-10');
   assert.equal((await client.query('SELECT count(*)::int n FROM internal_orders WHERE commercial_sale_id=$1',[sale.id])).rows[0].n,0);
   assert.equal((await client.query('SELECT count(*)::int n FROM finance_charges WHERE sale_id=$1',[sale.id])).rows[0].n,0);
   assert.equal(sale.payment_methods_snapshot.length,1);
  }
 }finally{pool.connect=connect;pool.query=query;await client.query('ROLLBACK');client.release()}
});
