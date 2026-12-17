import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import jwt from 'jsonwebtoken';
import {pool} from '../backend/src/database/pool.js';
try{
 const origin='https://os.torneadorauniversal.com.br',checks={};
 const actor=(await pool.query("SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug='admin' AND u.username<>'admin' AND u.is_active AND u.approval_status='approved' LIMIT 1")).rows[0];assert.ok(actor,'Administrador de perfil necessário.');
 const seller=(await pool.query("SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug='vendedor' AND u.is_active AND u.approval_status='approved' LIMIT 1")).rows[0];assert.ok(seller);
 async function read(path,userId,expected=200){const token=jwt.sign({id:userId},process.env.JWT_SECRET||'dev-secret',{expiresIn:'5m'});const r=await fetch(origin+'/api'+path,{redirect:'error',headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(20000)});assert.equal(r.status,expected,path);return r.json()}
 assert.equal((await read('/health',actor.id)).status,'ok');
 const admin=(await read('/auth/me',actor.id)).user,vendor=(await read('/auth/me',seller.id)).user;assert.ok(admin.permissions.includes('commercial.sales.cancel'));assert.ok(vendor.permissions.includes('commercial.sales.charges.issue'));assert.ok(!vendor.permissions.includes('finance.integrations.manage'));assert.ok(!vendor.permissions.includes('finance.accounts.manage'));checks.preexisting_financial_cancel_permission=vendor.permissions.includes('finance.charges.cancel');
 const banks=await read('/commercial/sales/pdv/banks',seller.id),quoteBanks=await read('/commercial/quotes/bank-options',seller.id);assert.ok(banks.length>0);assert.ok(banks.every(b=>b.environment==='production'));assert.deepEqual(banks.map(b=>b.account_id),quoteBanks.map(b=>b.account_id));assert.equal(new Set(banks.map(b=>b.integration_id)).size,banks.length);
 await read('/finance/integrations',seller.id,403);
 const actual=(await pool.query('SELECT id,status FROM commercial_sales WHERE sale_number=236')).rows[0];if(actual){await read('/commercial/sales/'+actual.id+'/revision',actor.id);checks.sale_236_status=actual.status;}
 assert.equal((await pool.query("SELECT count(*)::int n FROM schema_migrations WHERE filename='20261217_seller_payments_pix_counter.sql'")).rows[0].n,1);
 const html=await(await fetch(origin+'/',{redirect:'error'})).text(),local=await fs.readFile('dist/index.html','utf8'),asset=html.match(/\/assets\/index-[^"']+\.js/)?.[0];assert.ok(asset);assert.equal(asset,local.match(/\/assets\/index-[^"']+\.js/)?.[0]);
 const result={verified_at:new Date().toISOString(),origin,asset,admin_profile_cancel_permission:true,seller_commercial_issue_permission:true,seller_bank_administration_denied:true,production_bank_options:banks.length,same_bank_source_for_quotes:true,...checks};await fs.mkdir('reports/seller-payments-2026-12-17',{recursive:true});await fs.writeFile('reports/seller-payments-2026-12-17/release-verification.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}finally{await pool.end()}
