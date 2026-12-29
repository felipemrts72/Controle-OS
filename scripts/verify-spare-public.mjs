import {configureCommercialUnits,normalizeCommercialQuantity} from '../shared/commercialQuantity.js';
import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import jwt from 'jsonwebtoken';
import {pool} from '../backend/src/database/pool.js';
const {webkit}=await import('file:///C:/Users/Win%2010/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const origin='https://os.torneadorauniversal.com.br',checks=[];
try{
 const actor=(await pool.query("SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug='admin' AND u.is_active AND u.approval_status='approved' LIMIT 1")).rows[0];
 const token=jwt.sign({id:actor.id},process.env.JWT_SECRET,{expiresIn:'5m'});
 const sale=(await pool.query('SELECT id FROM commercial_sales WHERE sale_number=847')).rows[0];
 const get=async(base,path)=>{const res=await fetch(base+'/api'+path,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(20000)});assert.equal(res.status,200,path);checks.push({base,path,status:res.status});return res.json()};
 for(const base of ['http://127.0.0.1:3333','http://127.0.0.1:4173',origin]){
  assert.equal((await get(base,'/health')).status,'ok');const refs=await get(base,'/products/reference-options');
  if(refs[0]){await get(base,'/commercial/sales/pdv/products?reference='+refs[0].id+'&related_only=true');await get(base,'/commercial/quotes/products?reference='+refs[0].id);await get(base,'/products?paginated=true&reference='+refs[0].id);}
  await get(base,'/finance/charges?page=1');if(sale){const summary=await get(base,'/commercial/sales/completed/'+sale.id+'/summary');assert.equal(summary.payment_methods_snapshot.length,3);assert.ok(Array.isArray(summary.allocations));}
 }
 const local=await fs.readFile('dist/index.html','utf8'),response=await fetch(origin+'/'),html=await response.text(),asset=html.match(/\/assets\/index-[^"']+\.js/)?.[0];assert.ok(asset);assert.equal(asset,local.match(/\/assets\/index-[^"']+\.js/)?.[0]);
 const remote=Buffer.from(await(await fetch(origin+asset)).arrayBuffer()),localAsset=await fs.readFile('dist'+asset);assert.ok(remote.equals(localAsset));
 configureCommercialUnits(await get(origin,'/measurement-units'));
 const browser=await webkit.launch();let listRequests=0;const blockedMutations=[];
 try{const context=await browser.newContext({viewport:{width:768,height:1024},isMobile:true,hasTouch:true});const page=await context.newPage();
  await page.addInitScript(token=>localStorage.setItem('token',token),token);
  await page.route('**/api/**',route=>{if(!['GET','HEAD','OPTIONS'].includes(route.request().method())){blockedMutations.push({method:route.request().method(),path:new URL(route.request().url()).pathname});return route.abort()}if(new URL(route.request().url()).pathname==='/api/finance/charges')listRequests++;return route.continue()});
  await page.goto(origin+'/financeiro/cobrancas');await page.getByRole('heading',{name:'Cobranças emitidas',exact:true}).waitFor();await page.getByRole('button',{name:'Atualizar lista',exact:true}).waitFor();await page.waitForTimeout(1000);const initial=listRequests;await page.waitForTimeout(6500);assert.equal(listRequests,initial);assert.ok(initial>0);
  await page.goto(origin+'/comercial/orcamentos/novo');await page.getByRole('button',{name:'Peças de reposição',exact:true}).waitFor();
  await page.getByRole('button',{name:'+ Nova venda',exact:true}).click();await page.getByLabel('Previsão de entrega ou retirada',{exact:true}).waitFor();await page.getByRole('dialog',{name:'Nova venda',exact:true}).getByRole('button',{name:'Peças de reposição',exact:true}).click();const modal=page.getByRole('dialog',{name:'Peças de reposição',exact:true});await modal.waitFor();await modal.getByRole('combobox',{name:'Produto de referência',exact:true}).focus();const [relatedResponse]=await Promise.all([page.waitForResponse(response=>response.url().includes('/commercial/sales/pdv/products?')&&response.url().includes('related_only=true')&&response.status()===200),modal.locator('.reference-picker__options button[role=option]').first().click()]);const related=(await relatedResponse.json()).filter(row=>['spare_part','component','accessory'].includes(row.relationship_type));await page.waitForTimeout(200);const quantities=await modal.locator('.spare-row input:not([type=checkbox])').evaluateAll(nodes=>nodes.map(node=>node.value));assert.equal(quantities.length,related.length);quantities.forEach((quantity,index)=>normalizeCommercialQuantity(quantity,related[index].unit));await modal.getByText('Carregando produtos relacionados…',{exact:true}).waitFor({state:'hidden'});
  await page.goto(origin+'/produtos');await page.getByRole('combobox',{name:'Produto de referência',exact:true}).waitFor();assert.ok(blockedMutations.every(item=>item.path==='/api/calendar/notifications/pulse'),JSON.stringify(blockedMutations));await context.close();
 }finally{await browser.close()}
 const report={checked_at:new Date().toISOString(),commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),origin,asset,bundle_bytes_identical:true,html_cache_control:response.headers.get('cache-control'),checks,public_webkit_routes:['/financeiro/cobrancas','/comercial/orcamentos/novo','PDV Nova venda','/produtos'],finance_list_requests:listRequests,periodic_reload:false,mutations:0,blocked_automatic_requests:blockedMutations};
 await fs.writeFile('reports/spare-parts-pdv/public.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await pool.end()}
