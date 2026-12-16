import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import jwt from 'jsonwebtoken';
import { pool } from '../backend/src/database/pool.js';
const origin=process.argv.includes('--public')?'https://os.torneadorauniversal.com.br':'http://127.0.0.1:4173';
try{
 const actor=(await pool.query("SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug='admin' AND u.is_active AND u.approval_status='approved' LIMIT 1")).rows[0];assert.ok(actor);
 const token=jwt.sign({id:actor.id},process.env.JWT_SECRET||'dev-secret',{expiresIn:'5m'}),timings=[];
 async function get(path){const start=performance.now(),response=await fetch(origin+'/api'+path,{redirect:'error',headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(20000)});assert.equal(response.status,200,path);const data=await response.json();timings.push({path,ms:Math.round(performance.now()-start)});return data;}
 const health=await get('/health');assert.equal(health.status,'ok');
 const units=await get('/measurement-units');for(const code of ['UN','PC','CJ','JG','KIT','KG','T','G','M','M²','M³','L','BR','CH','SV','H'])assert.ok(units.some(u=>u.code===code),code);
 assert.ok(units.every(u=>u.commercial_precision!==undefined&&u.industrial_precision!==undefined));
 const products=await get('/products/organization'),context=await get('/products/organization/context'),duplicates=await get('/products/organization/duplicates');
 assert.ok(Array.isArray(products)&&Array.isArray(duplicates)&&Array.isArray(context.commercial));
 await get('/products/organization/units');await get('/measurement-units/audit');await get('/products/organization/merges');
 const orders=await get('/internal-orders/history?status=in_progress&limit=100');assert.ok(Array.isArray(orders.items));
 const anonymous=await fetch(origin+'/api/products/organization',{redirect:'error',signal:AbortSignal.timeout(15000)});assert.equal(anonymous.status,401);
 const html=await (await fetch(origin+'/',{redirect:'error',signal:AbortSignal.timeout(15000)})).text(),local=await fs.readFile('dist/index.html','utf8');
 const asset=html.match(/\/assets\/index-[^"']+\.js/)?.[0];assert.ok(asset);assert.equal(asset,local.match(/\/assets\/index-[^"']+\.js/)?.[0]);
 const migrations=(await pool.query("SELECT filename FROM schema_migrations WHERE filename LIKE '20261214_%' OR filename LIKE '20261215_%' ORDER BY filename")).rows.map(r=>r.filename);assert.equal(migrations.length,8);
 const summary={checked_at:new Date().toISOString(),origin,asset,units:units.length,products:products.length,active:products.filter(p=>p.is_active).length,inactive:products.filter(p=>!p.is_active).length,without_unit:products.filter(p=>!p.measurement_unit_code).length,without_code:products.filter(p=>!p.internal_code).length,without_weight:products.filter(p=>p.unit_weight_kg==null).length,without_identified_use:products.filter(p=>p.known_reference_count===0).length,commercial_without_link:context.commercial.filter(p=>!p.operational_product_id).length,multiple_commercial_links:products.filter(p=>(p.commercial_links||[]).length>1).length,duplicate_groups:duplicates.length,baseline_groups:duplicates.filter(g=>g.baseline_source).length,in_progress_orders:orders.total,migrations,timings,anonymous_access_blocked:true};
 await fs.mkdir('reports/product-organization-2026-12-15',{recursive:true});await fs.writeFile('reports/product-organization-2026-12-15/release-verification.json',JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary));
}finally{await pool.end()}
