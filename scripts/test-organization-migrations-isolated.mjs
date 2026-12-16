import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { pool } from '../backend/src/database/pool.js';
import { saveMeasurementUnit } from '../backend/src/services/measurementUnitService.js';
import { organizationContext,organizationDuplicates,reviewCommercialLink } from '../backend/src/services/productOrganizationService.js';
import { createProductFromImport } from '../backend/src/services/purchaseImportService.js';
const realConnect=pool.connect.bind(pool),realQuery=pool.query.bind(pool),client=await realConnect();
try{
 await client.query('BEGIN');const schema='test_migrations_'+randomUUID().replaceAll('-','');await client.query(`CREATE SCHEMA "${schema}";SET LOCAL search_path TO "${schema}";`);
 for(const table of ['users','roles','permissions','role_permissions','products','measurement_units','commercial_products','audit_logs','sold_items','product_components','commercial_sale_items','commercial_quote_items','product_images','product_catalogs','commercial_sales','internal_orders','sectors'])await client.query(`CREATE TABLE "${table}"(LIKE public."${table}" INCLUDING ALL)`);
 await client.query('CREATE SEQUENCE products_internal_code_seq START 900001');
 await client.query("INSERT INTO sectors SELECT * FROM public.sectors WHERE slug='expedicao'");
 await client.query('INSERT INTO users SELECT * FROM public.users LIMIT 1');
 await client.query('INSERT INTO measurement_units SELECT * FROM public.measurement_units');
 const actor=(await client.query('SELECT id FROM users LIMIT 1')).rows[0].id;
 const files=(await fs.readdir('database/migrations')).filter(f=>f.startsWith('20261214_')||f.startsWith('20261215_')).sort();
 for(const file of files){const sql=await fs.readFile('database/migrations/'+file,'utf8');await client.query(sql.replace(/^BEGIN;\s*/,'').replace(/COMMIT;\s*$/,''));}
 pool.query=(...args)=>client.query(...args);
 pool.connect=async()=>({query:(sql,args)=>['BEGIN','COMMIT','ROLLBACK'].includes(String(sql).trim())?Promise.resolve({rows:[],rowCount:0}):client.query(sql,args),release(){}});
 const unit={code:'UX',name:'Unidade isolada',commercial_precision:0,industrial_precision:6,is_fractional:false,is_active:true};
 const created=await saveMeasurementUnit(unit,actor);assert.equal(created.code,'UX');
 const edited=await saveMeasurementUnit({...unit,name:'Unidade revisada'},actor,'UX');assert.equal(edited.name,'Unidade revisada');
 assert.equal((await client.query('SELECT count(*)::int n FROM measurement_unit_change_audit')).rows[0].n,2);
 await assert.rejects(()=>saveMeasurementUnit({...unit,code:'INVALIDA',commercial_precision:2,is_fractional:false},actor),/inválidos/);
 assert.deepEqual(await organizationContext(),{commercial:[],history:[]});
 assert.deepEqual(await organizationDuplicates(),[]);
 const product=(await client.query("INSERT INTO products(name,type,measurement_unit_code,is_active) VALUES('Operacional isolado','manufactured','UN',TRUE) RETURNING id")).rows[0];
 const commercial=(await client.query("INSERT INTO commercial_products(name,commercial_number) VALUES('Comercial isolado',1) RETURNING id")).rows[0];
 await reviewCommercialLink(commercial.id,{decision:'reviewed',operational_product_id:product.id},{id:actor});
 assert.equal((await client.query('SELECT operational_product_id FROM commercial_products WHERE id=$1',[commercial.id])).rows[0].operational_product_id,product.id);
 await assert.rejects(()=>reviewCommercialLink(commercial.id,{decision:'no_operational_required'},{id:actor}),/já possui vínculo/);
 const incompatible=(await client.query("INSERT INTO products(name,type,measurement_unit_code,is_active) VALUES('Outro operacional isolado','manufactured','KG',TRUE) RETURNING id")).rows[0];
 await assert.rejects(()=>reviewCommercialLink(commercial.id,{decision:'reviewed',operational_product_id:incompatible.id},{id:actor}),/incompatíveis/);
 await assert.rejects(()=>createProductFromImport({name:'Compra isolada sem unidade'},{id:actor}),/Informe uma unidade/);
 const imported=await createProductFromImport({name:'Compra isolada',measurement_unit_code:'KG',confirm_duplicate:true},{id:actor});assert.equal(imported.measurement_unit_code,'KG');assert.equal(imported.internal_code,'900001');assert.equal(imported.review_status,'pending_review');
 console.log('PASS: '+files.length+' migrations, cadastro/edição de unidade, auditoria e rotas de leitura em esquema isolado; rollback integral.');
}finally{pool.connect=realConnect;pool.query=realQuery;await client.query('ROLLBACK');client.release();await pool.end()}
