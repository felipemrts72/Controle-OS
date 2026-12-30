import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import jwt from 'jsonwebtoken';
import {execFileSync} from 'node:child_process';
import {pool} from '../backend/src/database/pool.js';
const {webkit}=await import('file:///C:/Users/Win%2010/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const origin='https://os.torneadorauniversal.com.br',reference='d7e64a7c-2177-4b4c-b7d2-08dbc1ee7b21',checks=[];
try{
 const actor=(await pool.query("SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug='admin' AND u.is_active AND u.approval_status='approved' LIMIT 1")).rows[0],token=jwt.sign({id:actor.id},process.env.JWT_SECRET,{expiresIn:'5m'});
 async function request(base,path,body,expected=200){const response=await fetch(base+'/api'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)});assert.equal(response.status,expected,path);checks.push({base,path,method:body?'POST':'GET',status:response.status});return response.json()}
 const ids=rows=>rows.map(row=>row.commercial_product_id).sort();let actual;
 for(const base of ['http://127.0.0.1:3333','http://127.0.0.1:4173',origin]){
  assert.equal((await request(base,'/health')).status,'ok');
  const catalog=await request(base,'/commercial/catalog?reference='+reference+'&limit=100'),quote=await request(base,'/commercial/quotes/products?reference='+reference),pdv=await request(base,'/commercial/sales/pdv/products?reference='+reference),related=await request(base,'/commercial/sales/pdv/products?reference='+reference+'&related_only=true');
  assert.deepEqual(ids(catalog.items),ids(quote));assert.deepEqual(ids(quote),ids(pdv));assert.ok(related.length>0);assert.ok(!related.some(row=>['80','58'].includes(row.code)));
  for(const code of ['154','104','70','79','81'])assert.ok(related.some(row=>row.code===code),'Peça confirmada '+code);
  const row=related.find(row=>row.code==='79'),selection={reference_id:reference,items:[{commercial_product_id:row.commercial_product_id,quantity:'2',reference_selection_token:row.reference_selection_token}]};
  for(const path of ['/commercial/quotes/products/validate','/commercial/sales/pdv/products/validate']){const result=await request(base,path,selection);assert.equal(result.items[0].commercial_product_id,row.commercial_product_id);assert.equal(result.items[0].reference_price,row.reference_price);await request(base,path,{...selection,items:[{...selection.items[0],reference_selection_token:'stale'}]},409);}
  const stock=await request(base,'/products?paginated=true&reference='+reference+'&limit=100');
  assert.ok(stock.items.some(row=>row.id==='162af0a3-7b3c-4f9b-bf45-88b92efea6a5'));assert.ok(stock.items.some(row=>row.id==='7bf63d1b-2932-4449-bc70-de0730e7b605'));
  actual=related;
 }
 const diagnosis=JSON.parse(await fs.readFile('reports/reference-p0/diagnosis.json','utf8'));
 for(const code of ['80','58']){const cp=diagnosis.products.find(row=>String(row.commercial_number)===code),card=await request(origin,'/commercial/catalog/products/'+cp.id);assert.equal(card.reference_links.length,0);assert.equal(card.operational_product_id,cp.operational_product_id);}
 const local=await fs.readFile('dist/index.html','utf8'),html=await(await fetch(origin+'/')).text(),asset=html.match(/\/assets\/index-[^"']+\.js/)?.[0];assert.equal(asset,local.match(/\/assets\/index-[^"']+\.js/)?.[0]);assert.ok(Buffer.from(await(await fetch(origin+asset)).arrayBuffer()).equals(await fs.readFile('dist'+asset)));
 const browser=await webkit.launch(),ui=[],blocked=[];let validationPosts=0;
 try{const context=await browser.newContext({viewport:{width:768,height:1024},isMobile:true,hasTouch:true}),page=await context.newPage();
 await page.addInitScript(token=>localStorage.setItem('token',token),token);
 await page.route('**/api/**',route=>{const req=route.request(),path=new URL(req.url()).pathname;if(req.method()==='POST'&&['/api/commercial/quotes/products/validate','/api/commercial/sales/pdv/products/validate'].includes(path)){validationPosts++;return route.continue()}if(!['GET','HEAD','OPTIONS'].includes(req.method())){blocked.push(path);return route.abort()}return route.continue()});
 for(const target of ['quote','pdv']){
  await page.goto(origin+(target==='quote'?'/comercial/orcamentos/novo':'/comercial/vendas'));if(target==='pdv')await page.getByRole('button',{name:'+ Nova venda',exact:true}).click();
  const parent=target==='pdv'?page.getByRole('dialog',{name:'Nova venda',exact:true}):page.locator('.commercial-quote-form');
  await parent.getByRole('button',{name:'Peças de reposição',exact:true}).click();const modal=page.getByRole('dialog',{name:'Peças de reposição',exact:true});await modal.getByRole('combobox',{name:'Produto de referência',exact:true}).fill('H3,5');
  const [response]=await Promise.all([page.waitForResponse(res=>res.url().includes('/products?')&&res.url().includes('related_only=true')&&res.status()===200),modal.locator('.reference-picker__options button[role=option]').first().tap()]);assert.equal(new URL(response.url()).searchParams.get('reference'),reference);
  await modal.locator('.spare-row').first().waitFor();const labels=await modal.locator('.spare-name strong').allTextContents();assert.ok(!labels.some(label=>/^(80|58) —/.test(label)));
  await modal.getByRole('button',{name:'Selecionar todas as peças de reposição',exact:true}).click();const selected=await modal.locator('input[type=checkbox]:checked').count(),expected=actual.filter(row=>row.relationship_type==='spare_part').length;assert.equal(selected,expected);
  await Promise.all([page.waitForResponse(res=>res.url().includes('/products/validate')&&res.status()===200),modal.getByRole('button',{name:'Adicionar produtos selecionados',exact:true}).click()]);await modal.waitFor({state:'detached'});assert.equal(await page.locator(target==='pdv'?'.pdv-item':'.commercial-quote-form__item').count(),expected);ui.push({target,reference,excluded:['80','58'],selected_spares:selected,server_revalidated:true,local_draft_only:true});
 }
 assert.equal(validationPosts,2);assert.ok(blocked.every(path=>path==='/api/calendar/notifications/pulse'),JSON.stringify(blocked));await context.close();
 }finally{await browser.close()}
 const report={checked_at:new Date().toISOString(),commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),asset,bundle_bytes_identical:true,checks,related_codes:actual.map(row=>row.code),ui,bank_operations:0,persisted_sales:0,blocked_automatic_requests:blocked};await fs.writeFile('reports/commercial-p0/public.json',JSON.stringify(report,null,2));console.log(JSON.stringify({commit:report.commit,asset,checks:checks.length,related_codes:report.related_codes,ui,bank_operations:0,persisted_sales:0}));
}finally{await pool.end()}
