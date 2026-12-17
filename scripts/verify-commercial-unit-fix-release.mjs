import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import jwt from 'jsonwebtoken';
import {pool} from '../backend/src/database/pool.js';
try{
 const origin='https://os.torneadorauniversal.com.br';
 const actor=(await pool.query("SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug='admin' AND u.is_active AND u.approval_status='approved' LIMIT 1")).rows[0];
 const token=jwt.sign({id:actor.id},process.env.JWT_SECRET||'dev-secret',{expiresIn:'5m'});
 async function get(path){const response=await fetch(origin+'/api'+path,{redirect:'error',headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(20000)});assert.equal(response.status,200,path);return response.json()}
 assert.equal((await get('/health')).status,'ok');
 const counts=(await pool.query("SELECT count(*)::int total,count(*) FILTER(WHERE cp.measurement_unit_code IS NULL OR btrim(cp.measurement_unit_code)='')::int missing,count(*) FILTER(WHERE mu.code IS NULL OR NOT mu.is_active)::int invalid FROM commercial_products cp LEFT JOIN measurement_units mu ON mu.code=cp.measurement_unit_code")).rows[0];assert.equal(counts.missing,0);assert.equal(counts.invalid,0);
 const sample=(await pool.query("SELECT cp.id,cp.name FROM commercial_products cp JOIN audit_logs a ON a.entity_id=cp.id AND a.entity_type='commercial_product' AND a.action='commercial_units_regularized' LEFT JOIN products p ON p.id=cp.operational_product_id WHERE cp.is_active AND (p.id IS NULL OR p.is_active) AND a.previous_value->>'effective_unit' IS NULL ORDER BY cp.commercial_number LIMIT 1")).rows[0];assert.ok(sample);
 const query='?q='+encodeURIComponent(sample.name),quote=await get('/commercial/quotes/products'+query),pdv=await get('/commercial/sales/pdv/products'+query);
 assert.deepEqual(quote.map(p=>p.id),pdv.map(p=>p.id));assert.ok(quote.some(p=>p.id===sample.id&&p.unit==='UN'&&p.unit_is_valid));assert.ok(quote.every(p=>p.commercial_product_id&&p.product_id===null));
 const catalog=await get('/commercial/catalog/products/'+sample.id);assert.equal(catalog.measurement_unit_code,'UN');
 const before=(await pool.query("SELECT count(*)::int total FROM audit_logs WHERE action='commercial_units_regularized'")).rows[0].total;
 const applied=JSON.parse(await fs.readFile('reports/commercial-unit-fix-2026-12-16/regularization.json','utf8'));assert.ok(before>=applied.materialized_commercial_units);
 const html=await(await fetch(origin+'/',{redirect:'error',signal:AbortSignal.timeout(15000)})).text(),local=await fs.readFile('dist/index.html','utf8'),asset=html.match(/\/assets\/index-[^"']+\.js/)?.[0];assert.ok(asset);assert.equal(asset,local.match(/\/assets\/index-[^"']+\.js/)?.[0]);
 const result={verified_at:new Date().toISOString(),origin,asset,...counts,regularization_audit_rows:before,shared_catalog_search_verified:true,previously_missing_commercial_product_searchable:true};
 await fs.writeFile('reports/commercial-unit-fix-2026-12-16/release-verification.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}finally{await pool.end()}
