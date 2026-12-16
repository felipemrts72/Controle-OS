import assert from 'node:assert/strict';
import {after,test} from 'node:test';
import {pool} from '../backend/src/database/pool.js';
import {ensureCommercialProductOperationalProduct} from '../backend/src/services/commercialProductOperationalService.js';
import {createCatalog} from '../backend/src/services/productCatalogService.js';
import {prepareUnitGovernance} from './helpers/unitGovernance.js';
after(()=>pool.end());

test('vínculo operacional exige escolha explícita e preserva cadastros históricos',async()=>{
 const client=await pool.connect();await client.query('BEGIN');
 try{
  await prepareUnitGovernance(client);
  const product=(await client.query("INSERT INTO products(name,type,default_volume_quantity,default_total_weight_kg,is_active,measurement_unit_code) VALUES('Produto rollback de vínculo','manufactured',1,1,TRUE,'UN') RETURNING *")).rows[0];
  const commercial=(await client.query('INSERT INTO commercial_products(name) VALUES($1) RETURNING *',[product.name])).rows[0];
  const count=(await client.query('SELECT count(*)::int n FROM products')).rows[0].n;
  await assert.rejects(()=>ensureCommercialProductOperationalProduct(client,commercial.id),/explicitamente/);
  assert.equal((await client.query('SELECT operational_product_id FROM commercial_products WHERE id=$1',[commercial.id])).rows[0].operational_product_id,null);
  const linked=await ensureCommercialProductOperationalProduct(client,commercial.id,{operationalProductId:product.id,catalogCreation:true});assert.equal(linked.product.id,product.id);
  const repeated=await ensureCommercialProductOperationalProduct(client,commercial.id);assert.equal(repeated.action,'preserve');assert.equal(repeated.product.id,product.id);
  assert.equal((await client.query('SELECT count(*)::int n FROM products')).rows[0].n,count);
 }finally{await client.query('ROLLBACK');client.release()}
});

test('Catálogo reutiliza produto escolhido sem criar cadastros operacionais implícitos',async()=>{
 const client=await pool.connect();await client.query('BEGIN');const connect=pool.connect.bind(pool),query=pool.query.bind(pool);
 pool.connect=async()=>({query:(sql,args)=>['BEGIN','COMMIT','ROLLBACK'].includes(String(sql).trim().toUpperCase())?Promise.resolve({rows:[],rowCount:0}):client.query(sql,args),release(){}});pool.query=(...args)=>client.query(...args);
 try{
  await prepareUnitGovernance(client);
  const user=(await client.query('SELECT id FROM users LIMIT 1')).rows[0];
  const product=(await client.query("INSERT INTO products(name,type,default_volume_quantity,default_total_weight_kg,is_active,measurement_unit_code) VALUES('Produto rollback de catálogo','manufactured',1,1,TRUE,'UN') RETURNING *")).rows[0];
  const commercial=(await client.query("INSERT INTO commercial_products(name) VALUES('Comercial rollback de catálogo') RETURNING *")).rows[0];
  const count=(await client.query('SELECT count(*)::int n FROM products')).rows[0].n;
  const catalog=await createCatalog({commercial_product_id:commercial.id,operational_product_id:product.id,version:{commercial_title:commercial.name,specifications:[],included_items:[]}},{id:user.id,permissions:['commercial.catalog.create']});
  assert.equal(catalog.operational_product_id,product.id);assert.equal((await client.query('SELECT count(*)::int n FROM products')).rows[0].n,count);
 }finally{pool.connect=connect;pool.query=query;await client.query('ROLLBACK');client.release()}
});
