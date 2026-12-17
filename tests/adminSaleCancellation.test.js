import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pool} from '../backend/src/database/pool.js';
import {prepareSellerPayments} from './helpers/unitGovernance.js';
import {createDirectSale} from '../backend/src/services/commercialQuoteService.js';
import {reviewContext,reviseSale} from '../backend/src/services/saleRevisions.js';
after(()=>pool.end());
test('administrador de perfil cancela venda sem depender do nome admin; usuário sem permissão é bloqueado',async()=>{
 const connect=pool.connect.bind(pool),query=pool.query.bind(pool),db=await connect();await db.query('BEGIN');
 try{
  await prepareSellerPayments(db);
  const grants=(await db.query("SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id JOIN roles r ON r.id=rp.role_id WHERE r.slug='admin'")).rows.map(r=>r.code);assert.ok(grants.includes('commercial.sales.cancel'));
  const actor=(await db.query('SELECT id FROM users WHERE is_active LIMIT 1')).rows[0].id,admin={id:actor,username:'administrador-de-perfil',role_slug:'admin',is_super_admin:false,permissions:grants};
  pool.connect=async()=>({query:(sql,args)=>['BEGIN','COMMIT','ROLLBACK'].includes(String(sql).trim())?Promise.resolve({rows:[]}):db.query(sql,args),release(){}});pool.query=(...args)=>db.query(...args);
  const sale=await createDirectSale({request_id:randomUUID(),items:[{name:'Venda cancelamento isolado',unit:'UN',quantity:'1',unit_price:'10.00',save_product:false}],payment_methods:[{method_type:'cash',amount:'10.00',payment_date:'2026-12-17'}],delivery:{mode:'retirada'}},admin);
  const context=await reviewContext(sale.id,admin);assert.equal(context.blockers.length,0);
  await assert.rejects(reviseSale(sale.id,'cancel',{token:context.token,confirmed:true,reason:'Teste isolado'}, {id:actor,permissions:['commercial.sales.view']}),e=>e.status===403);
  const result=await reviseSale(sale.id,'cancel',{token:context.token,confirmed:true,reason:'Teste isolado'},admin);assert.equal(result.status,'cancelled');
  assert.equal((await db.query('SELECT count(*)::int n FROM commercial_sales WHERE id=$1',[sale.id])).rows[0].n,1);
  assert.equal((await db.query('SELECT count(*)::int n FROM commercial_quote_items WHERE commercial_quote_id=$1',[sale.commercial_quote_id])).rows[0].n,1);
 }finally{pool.connect=connect;pool.query=query;await db.query('ROLLBACK');db.release()}
});
