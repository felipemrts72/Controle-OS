import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pool} from '../backend/src/database/pool.js';
import {searchCommercialQuoteProducts,createCommercialQuote,createDirectSale} from '../backend/src/services/commercialQuoteService.js';
import {prepareUnitGovernance} from './helpers/unitGovernance.js';
after(()=>pool.end());
test('pesquisa comercial ignora situação operacional, retorna todos os resultados e reflete gravações imediatamente',async()=>{
 const client=await pool.connect(),connect=pool.connect.bind(pool),query=pool.query.bind(pool);await client.query('BEGIN');
 const execute=(sql,args)=>['BEGIN','COMMIT','ROLLBACK'].includes(String(sql).trim().toUpperCase())?Promise.resolve({rows:[],rowCount:0}):client.query(sql,args);
 pool.connect=async()=>({query:execute,release(){}});pool.query=execute;
 try{
  await prepareUnitGovernance(client);
  const token='QA-P0-'+randomUUID(),actor=(await client.query('SELECT id FROM users WHERE is_active LIMIT 1')).rows[0].id;
  const user={id:actor,permissions:['commercial.quotes.create','commercial.quotes.edit','commercial.sales.create']};
  const op=(await client.query("INSERT INTO products(name,type,default_volume_quantity,default_total_weight_kg,is_active,measurement_unit_code,internal_code) VALUES($1,'manufactured',1,1,false,'KG',$2) RETURNING id",['Nome operacional que não deve aparecer',token+'-OP'])).rows[0];
  const linked=(await client.query("INSERT INTO commercial_products(name,commercial_code,measurement_unit_code,operational_product_id) VALUES($1,$2,'UN',$3) RETURNING *",[token+' Moinho Universal H-5',token+'-COMM',op.id])).rows[0];
  await client.query('INSERT INTO product_catalogs(commercial_product_id,reference_price) VALUES($1,123.45)',[linked.id]);
  await client.query('INSERT INTO product_catalogs(product_id,reference_price) VALUES($1,999.99)',[op.id]);
  await client.query("INSERT INTO commercial_products(name,commercial_code,measurement_unit_code) SELECT $1||' Variante '||n::text,$1||'-'||n::text,'UN' FROM generate_series(1,65) n",[token]);
  const inactive=(await client.query("INSERT INTO commercial_products(name,commercial_code,measurement_unit_code,is_active) VALUES($1,$2,'UN',false) RETURNING id",[token+' Inativo',token+'-INACTIVE'])).rows[0];
  const all=await searchCommercialQuoteProducts(token,user);assert.equal(all.length,66);assert.ok(!all.some(row=>row.commercial_product_id===inactive.id));
  const choice=(await searchCommercialQuoteProducts(token+'-COMM',user))[0];assert.equal(choice.commercial_product_id,linked.id);assert.equal(choice.name,linked.name);assert.equal(choice.code,linked.commercial_code);assert.equal(choice.unit,'UN');assert.equal(Number(choice.reference_price),123.45);assert.equal(choice.catalog_version_number,null);
  const noCatalog=all.find(row=>row.commercial_product_id!==linked.id);assert.equal(noCatalog.reference_price,null);assert.equal(noCatalog.product_catalog_id,null);
  const edited=token+' Renomeado H-5';await client.query('UPDATE commercial_products SET name=$2 WHERE id=$1',[linked.id,edited]);await client.query('UPDATE product_catalogs SET reference_price=150.00 WHERE commercial_product_id=$1',[linked.id]);
  const fresh=(await searchCommercialQuoteProducts(edited,user))[0];assert.equal(fresh.name,edited);assert.equal(Number(fresh.reference_price),150);
  const customer=(await client.query("INSERT INTO customers(name,normalized_name,person_type) VALUES('Cliente de teste','cliente de teste','individual') RETURNING id")).rows[0];
  for(const product of [linked,{id:noCatalog.commercial_product_id}]){
   const input={customer_id:customer.id,quote_date:'2026-12-18',items:[{commercial_product_id:product.id,quantity:'1',unit_price:product.id===linked.id?'150.00':'100.00',discount_amount:'0'}],delivery:{mode:'retirada'}};
   const quote=await createCommercialQuote(input,user);assert.equal(quote.items[0].commercial_product_id,product.id);
   const sale=await createDirectSale({...input,request_id:randomUUID(),payment_methods:[{method_type:'cash',amount:input.items[0].unit_price,payment_date:'2099-01-01'}]},user);assert.ok(sale.id);
   assert.equal((await client.query('SELECT count(*)::int n FROM internal_orders WHERE commercial_sale_id=$1',[sale.id])).rows[0].n,0);
  }
  assert.equal((await client.query('SELECT is_active FROM products WHERE id=$1',[op.id])).rows[0].is_active,false);
 }finally{pool.connect=connect;pool.query=query;await client.query('ROLLBACK');client.release()}
});
