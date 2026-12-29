import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import jwt from 'jsonwebtoken';
import { pool } from '../backend/src/database/pool.js';

const origin=process.env.REFERENCE_PUBLIC_ORIGIN||'https://os.torneadorauniversal.com.br';
try {
  const actor=(await pool.query("SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug='admin' AND u.is_active AND u.approval_status='approved' LIMIT 1")).rows[0];assert.ok(actor);
  const token=jwt.sign({id:actor.id},process.env.JWT_SECRET||'dev-secret',{expiresIn:'5m'});
  const checks=[];
  async function get(base,path,authenticated=true){const response=await fetch(base+'/api'+path,{headers:authenticated?{Authorization:'Bearer '+token}:{},redirect:'error',signal:AbortSignal.timeout(20000)});assert.equal(response.status,200,path);checks.push({base,path,status:response.status});return response.json();}
  for(const base of ['http://127.0.0.1:3333','http://127.0.0.1:4173',origin]){
    assert.equal((await get(base,'/health',false)).status,'ok');
    assert.ok(Array.isArray(await get(base,'/products/reference-options?q=H6')));
    const catalog=await get(base,'/commercial/catalog?reference=none&search=&sort=code_desc&limit=1');
    assert.ok(Array.isArray(catalog.items));assert.ok(catalog.pagination);
    if(catalog.items[0]){const product=await get(base,'/commercial/catalog/products/'+catalog.items[0].commercial_product_id);assert.equal(typeof product.is_reference,'boolean');assert.ok(Array.isArray(product.reference_links));}
  }
  const denied=await fetch(origin+'/api/products/reference-options',{redirect:'error',signal:AbortSignal.timeout(15000)});assert.equal(denied.status,401);
  const html=await(await fetch(origin+'/',{signal:AbortSignal.timeout(15000)})).text(),local=await fs.readFile('dist/index.html','utf8');
  const asset=html.match(/\/assets\/index-[^"']+\.js/)?.[0];assert.ok(asset);assert.equal(asset,local.match(/\/assets\/index-[^"']+\.js/)?.[0]);
  const assetResponse=await fetch(origin+asset,{signal:AbortSignal.timeout(15000)});assert.equal(assetResponse.status,200);
  const migration=(await pool.query("SELECT filename FROM schema_migrations WHERE filename='20261229_product_references.sql'")).rows[0];assert.ok(migration);
  const summary={checked_at:new Date().toISOString(),origin,asset,checks,anonymous_access_blocked:true,migration:migration.filename,read_only:true};
  await fs.mkdir('reports/product-references-2026-12-29',{recursive:true});await fs.writeFile('reports/product-references-2026-12-29/public-verification.json',JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary));
}finally{await pool.end();}
