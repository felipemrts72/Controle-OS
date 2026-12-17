import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pool} from '../backend/src/database/pool.js';
import {regularizeCommercialUnits} from '../backend/src/services/commercialUnitRegularization.js';
import {createCommercialProduct,updateCommercialProduct,updateCommercialProductUnit} from '../backend/src/services/productCatalogService.js';
import {createCommercialQuote,updateCommercialQuote,changeCommercialQuoteStatus,searchCommercialQuoteProducts} from '../backend/src/services/commercialQuoteService.js';
import {buildQuotePreview} from '../backend/src/services/commercialQuoteDocumentService.js';
import {requirePermission} from '../backend/src/middlewares/authMiddleware.js';
after(()=>pool.end());
async function isolated(run){
 const connect=pool.connect.bind(pool),query=pool.query.bind(pool),client=await connect();await client.query('BEGIN');
 pool.query=(...args)=>client.query(...args);pool.connect=async()=>({query:(sql,args)=>['BEGIN','COMMIT','ROLLBACK'].includes(String(sql).trim().toUpperCase())?Promise.resolve({rows:[],rowCount:0}):client.query(sql,args),release(){}});
 try{const actor=(await client.query('SELECT id FROM users WHERE is_active LIMIT 1')).rows[0];const user={id:actor.id,role_slug:'vendedor',permissions:['commercial.catalog.create','commercial.catalog.edit','commercial.quotes.create','commercial.quotes.edit','commercial.quotes.approve','commercial.sales.create']};await run(client,user)}finally{pool.connect=connect;pool.query=query;await client.query('ROLLBACK');client.release()}
}
const product=async(client,name,unit='UN')=>(await client.query("INSERT INTO products(name,type,default_volume_quantity,default_total_weight_kg,is_active,measurement_unit_code) VALUES($1,'manufactured',1,1,TRUE,$2) RETURNING *",[name,unit])).rows[0];
const quoteInput=(id,quantity='1')=>({quote_date:'2026-12-16',delivery:{mode:'retirada'},items:[{commercial_product_id:id,quantity,unit_price:'20.00',discount_amount:'0'}],payment_methods:[]});
test('regularização comercial é auditada, idempotente e preserva unidades existentes e operacionais',()=>isolated(async(db,user)=>{
 const op=await product(db,'Operacional preservado '+randomUUID(),'JG');
 const missing=(await db.query('INSERT INTO commercial_products(name) VALUES($1) RETURNING *',['Sem unidade '+randomUUID()])).rows[0];
 const inherited=(await db.query('INSERT INTO commercial_products(name,operational_product_id) VALUES($1,$2) RETURNING *',['Jogo '+randomUUID(),op.id])).rows[0];
 const valid=(await db.query("INSERT INTO commercial_products(name,measurement_unit_code) VALUES($1,'KG') RETURNING *",['Quilo '+randomUUID()])).rows[0];
 const preview=await regularizeCommercialUnits(db,user.id);assert.ok(preview.missing_effective_regularized>0);
 assert.equal((await db.query('SELECT measurement_unit_code FROM commercial_products WHERE id=$1',[missing.id])).rows[0].measurement_unit_code,null);
 await regularizeCommercialUnits(db,user.id,{apply:true});
 const rows=(await db.query('SELECT id,measurement_unit_code FROM commercial_products WHERE id=ANY($1::uuid[])',[[missing.id,inherited.id,valid.id]])).rows;const map=new Map(rows.map(r=>[r.id,r.measurement_unit_code]));
 assert.equal(map.get(missing.id),'UN');assert.equal(map.get(inherited.id),'JG');assert.equal(map.get(valid.id),'KG');
 assert.equal((await db.query('SELECT measurement_unit_code FROM products WHERE id=$1',[op.id])).rows[0].measurement_unit_code,'JG');
 assert.equal((await db.query("SELECT count(*)::int n FROM audit_logs WHERE entity_id=$1 AND action='commercial_units_regularized'",[missing.id])).rows[0].n,1);
 assert.equal((await regularizeCommercialUnits(db,user.id,{apply:true})).materialized_commercial_units,0);
}));
test('vendedor edita unidade comercial vinculada sem permissão de estoque e unidade operacional permanece intacta',()=>isolated(async(db,user)=>{
 const op=await product(db,'Peça operacional '+randomUUID());
 const cp=await createCommercialProduct({name:'Ficha '+randomUUID(),operational_product_id:op.id,measurement_unit_code:'UN'},user);
 await updateCommercialProductUnit(cp.commercial_product_id,'KG',user);
 const saved=await updateCommercialProduct(cp.commercial_product_id,{measurement_unit_code:'JG'},user);assert.equal(saved.measurement_unit_code,'JG');assert.equal(saved.operational_measurement_unit_code,'UN');
 assert.equal((await db.query('SELECT measurement_unit_code FROM products WHERE id=$1',[op.id])).rows[0].measurement_unit_code,'UN');
 await assert.rejects(updateCommercialProductUnit(cp.commercial_product_id,'KG',{id:user.id,permissions:[]}),e=>e.status===403);
 let denied;requirePermission('commercial.catalog.edit')({user:{permissions:[]}},null,e=>{denied=e});assert.equal(denied.status,403);
 await assert.rejects(updateCommercialProductUnit(cp.commercial_product_id,'ARBITRARIA',user),e=>e.status===400);
}));
test('pesquisa compartilhada retorna somente comerciais ativos e utiliza unidade comercial para quantidades',()=>isolated(async(db,user)=>{
 const prefix='Pesquisa_'+randomUUID(),op=await product(db,prefix+' somente operacional');
 const cp=await createCommercialProduct({name:prefix+' comercial',operational_product_id:op.id,measurement_unit_code:'KG',reference_price:'20.00'},user);
 const inactive=await createCommercialProduct({name:prefix+' inativo',measurement_unit_code:'UN',is_active:false},user);
 const results=await searchCommercialQuoteProducts(prefix,user);assert.deepEqual(results.map(p=>p.id),[cp.commercial_product_id]);assert.equal(results[0].unit,'KG');assert.equal(results[0].origin_type,'commercial');assert.ok(!results.some(p=>p.id===op.id||p.id===inactive.commercial_product_id));
 const quote=await createCommercialQuote(quoteInput(cp.commercial_product_id,'1.25'),user);assert.equal(quote.items[0].measurement_unit_snapshot,'KG');
 await assert.rejects(createCommercialQuote(quoteInput(cp.commercial_product_id,'1.234'),user),e=>e.status===400&&/2 casas/.test(e.message));
 await updateCommercialProductUnit(cp.commercial_product_id,'UN',user);await assert.rejects(createCommercialQuote(quoteInput(cp.commercial_product_id,'1.25'),user),e=>e.status===400&&/inteiro/.test(e.message));
}));
test('orçamento regularizado aceita produtos, manual, edição de preço/desconto, PDF e conversão sem cobrança externa',()=>isolated(async(db,user)=>{
 const cp=(await db.query('INSERT INTO commercial_products(name) VALUES($1) RETURNING *',['Orçamento regularizado '+randomUUID()])).rows[0];
 await regularizeCommercialUnits(db,user.id,{apply:true});
 const input=quoteInput(cp.id);input.items.push({name:'Manual sem salvar',unit:'UN',quantity:'1',unit_price:'5.00',discount_amount:'0',save_product:false});
 const created=await createCommercialQuote(input,user);assert.equal(created.items[0].measurement_unit_snapshot,'UN');
 const edited=await updateCommercialQuote(created.id,{...input,expected_updated_at:created.updated_at,items:[{...input.items[0],id:created.items[0].id,quantity:'2',unit_price:'25.00',discount_amount:'1.00'},{...input.items[1],id:created.items[1].id}]},user);
 assert.equal(Number(edited.total),53);const preview=await buildQuotePreview(edited,db);assert.equal(preview.pdf.subarray(0,5).toString(),'%PDF-');
 const sale=await changeCommercialQuoteStatus(edited.id,'approved',user,{confirmed:true,manufacture:false,deliveryReviewed:true,delivery:{mode:'retirada'},expected_updated_at:edited.updated_at});assert.ok(sale.sale.id);
 assert.equal((await db.query('SELECT count(*)::int n FROM finance_charges WHERE sale_id=$1',[sale.sale.id])).rows[0].n,0);
}));
