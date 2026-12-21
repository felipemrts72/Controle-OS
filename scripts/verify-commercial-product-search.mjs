import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import {pool} from '../backend/src/database/pool.js';
import {app} from '../backend/src/app.js';
import {buildAuthUser} from '../backend/src/services/permissionService.js';
const {chromium}=await import('file:///C:/Users/Win%2010/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const codes=['6','7','15','33'];let server,browser;const report={queries:[],selection:[]};
const targetSql=`SELECT cp.id,cp.commercial_number,cp.commercial_code,cp.name,cp.is_active,cp.measurement_unit_code,cp.operational_product_id,p.is_active operational_active,c.reference_price FROM commercial_products cp LEFT JOIN products p ON p.id=cp.operational_product_id LEFT JOIN product_catalogs c ON c.commercial_product_id=cp.id WHERE cp.commercial_code=ANY($1::text[]) ORDER BY cp.commercial_number`;
try{
 const before=(await pool.query(targetSql,[codes])).rows;assert.equal(before.length,4);
 const admin=(await pool.query("SELECT u.*,r.slug role_slug FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug='admin' AND u.is_active AND u.approval_status='approved' LIMIT 1")).rows[0];
 const user=await buildAuthUser(admin),token=jwt.sign({id:user.id},process.env.JWT_SECRET,{expiresIn:'10m'}),headers={Authorization:'Bearer '+token};
 if(!process.env.PRODUCT_SEARCH_BASE){app.use(express.static('dist'));app.get('*',(_req,res)=>res.sendFile(path.resolve('dist/index.html')));server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve))}
 const base=process.env.PRODUCT_SEARCH_BASE||'http://127.0.0.1:'+server.address().port;
 for(const term of ['moinho','H-5','Moinho Universal H-5',...codes]){
  const expected=(await pool.query(`SELECT id FROM commercial_products WHERE is_active AND (name ILIKE $1 OR COALESCE(commercial_code,'') ILIKE $1 OR commercial_number::text ILIKE $1 OR COALESCE(commercial_description,'') ILIKE $1)`,['%'+term+'%'])).rows.map(row=>row.id).sort();let previous;
  for(const endpoint of ['/commercial/quotes/products','/commercial/sales/pdv/products']){
   const response=await fetch(base+'/api'+endpoint+'?q='+encodeURIComponent(term),{headers});assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);const rows=await response.json();assert.deepEqual(rows.map(row=>row.commercial_product_id).sort(),expected);if(previous)assert.deepEqual(rows,previous);previous=rows;
   for(const target of before.filter(row=>expected.includes(row.id))){const row=rows.find(row=>row.commercial_product_id===target.id);assert.equal(row.name,target.name);assert.equal(row.code,target.commercial_code);assert.equal(row.unit,target.measurement_unit_code);assert.equal(row.reference_price,target.reference_price)}
  }
  report.queries.push({term,count:expected.length,codes:before.filter(row=>expected.includes(row.id)).map(row=>row.commercial_code)});console.log('PASS API '+term+': '+expected.length+' produtos, fontes idênticas');
 }
 browser=await chromium.launch({channel:'msedge',headless:true});
 for(const module of ['quote','pdv'])for(const target of before){
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(({user,token})=>{localStorage.setItem('user',JSON.stringify(user));localStorage.setItem('token',token)},{user,token});
  await page.route('**/api/**',route=>route.request().method()==='GET'?route.continue():route.abort());
  if(module==='quote'){
   await page.goto(base+'/comercial/orcamentos/novo');await page.getByPlaceholder('Digite código ou nome comercial').fill(target.commercial_code);await page.locator('.commercial-quote-form__results [role=option]').first().click();
   assert.match(await page.locator('.commercial-quote-form__item-title').innerText(),new RegExp(target.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
   assert.ok(await page.getByLabel('Qtd. ('+target.measurement_unit_code+')',{exact:true}).count()>0);
   assert.equal((await page.getByLabel('Preço unit.',{exact:true}).inputValue()).replace(/\D/g,''),String(Math.round(Number(target.reference_price)*100)));
  }else{
   await page.goto(base+'/comercial/vendas');await page.getByRole('button',{name:'+ Nova venda',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Nova venda',exact:true});await dialog.getByPlaceholder('Digite e pressione Enter para incluir o primeiro resultado').fill(target.commercial_code);await dialog.locator('.pdv-results button').first().click();
   assert.equal(await dialog.locator('.pdv-item-name strong').innerText(),target.name);assert.ok(await dialog.getByLabel('Qtd. ('+target.measurement_unit_code+')',{exact:true}).count()>0);assert.equal((await dialog.getByLabel('Preço',{exact:true}).inputValue()).replace(/\D/g,''),String(Math.round(Number(target.reference_price)*100)));
  }
  assert.deepEqual(errors,[]);report.selection.push({module,code:target.commercial_code,selected:true});console.log('PASS UI '+module+' código '+target.commercial_code);await context.close();
 }
 assert.deepEqual((await pool.query(targetSql,[codes])).rows,before);report.realProductsUnchanged=true;
 await fs.mkdir('reports/commercial-product-search',{recursive:true});await fs.writeFile('reports/commercial-product-search/verification.json',JSON.stringify(report,null,2)+'\n');
}finally{if(browser)await browser.close();if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}await pool.end()}
