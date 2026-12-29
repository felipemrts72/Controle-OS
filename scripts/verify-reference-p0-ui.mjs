import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {preview} from 'vite';
const {chromium,webkit}=await import('file:///C:/Users/Win%2010/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const user={id:'fixture-p0',name:'Administrador fictício',is_super_admin:true,permissions:[]},reference='11111111-1111-4111-8111-111111111111';
const products=['spare_part','accessory','component','variant'].map((type,index)=>({id:'part-'+index,commercial_product_id:'part-'+index,name:'Produto fictício '+type,code:String(200+index),unit:'UN',unit_is_valid:true,reference_price:10,default_quantity:'2.000000',relationship_type:type,reference_selection_token:'token-'+index}));
const server=await preview({preview:{host:'127.0.0.1',port:0}}),base='http://127.0.0.1:'+server.httpServer.address().port,results=[];
try{for(const [engine,name] of [[chromium,'edge'],[webkit,'webkit']]){const browser=await engine.launch(name==='edge'?{channel:'msedge',headless:true}:{headless:true});try{
 for(const [device,viewport] of [['desktop',{width:1366,height:900}],['ipad',{width:768,height:1024}],['iphone',{width:390,height:844}]])for(const theme of ['light','dark']){
 const context=await browser.newContext({viewport,isMobile:device!=='desktop',hasTouch:device!=='desktop'}),page=await context.newPage(),errors=[];let stale=false,validations=[];
 page.on('pageerror',e=>errors.push(e.message));await page.addInitScript(({user,theme})=>{localStorage.setItem('token','mock-only');localStorage.setItem('user',JSON.stringify(user));localStorage.setItem('controle-os-theme',theme)},{user,theme});
 await page.route('**/api/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api','');let data=[],status=200;
 if(path==='/auth/me')data={user};else if(path==='/measurement-units')data=[{code:'UN',name:'Unidade',is_active:true,is_fractional:false,commercial_precision:0}];
 else if(path==='/products/reference-options')data=[{id:reference,name:'Equipamento fictício H-3.5'}];
 else if(path.endsWith('/products/validate')){const body=req.postDataJSON();validations.push({path,body});if(stale){status=409;data={message:'Relacionamento comercial alterado. Reabra o modal.'}}else data={items:body.items.map(item=>({...products.find(row=>row.commercial_product_id===item.commercial_product_id),quantity:item.quantity}))};}
 else if(path==='/commercial/quotes/products'||path==='/commercial/sales/pdv/products')data=products;
 else if(path==='/commercial/sales/hub')data={rows:[],stats:{count:0}};
 await route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
 });
 async function openParts(){await page.getByRole('button',{name:'Peças de reposição',exact:true}).click();const modal=page.getByRole('dialog',{name:'Peças de reposição',exact:true});await modal.getByRole('combobox',{name:'Produto de referência',exact:true}).focus();const option=modal.locator('.reference-picker__options button[role=option]').first();if(device==='desktop')await option.click();else await option.tap();await modal.getByLabel('Quantidade de Produto fictício spare_part',{exact:true}).waitFor();await modal.getByRole('button',{name:'Selecionar todas as peças de reposição',exact:true}).click();assert.equal(await modal.locator('input[type=checkbox]:checked').count(),1);assert.equal(await modal.locator('input[type=checkbox]').count(),3);return modal;}
 await page.goto(base+'/comercial/orcamentos/novo');let modal=await openParts();stale=true;await modal.getByRole('button',{name:'Adicionar produtos selecionados',exact:true}).click();await modal.getByRole('alert').waitFor();assert.equal(await page.locator('.commercial-quote-form__item').count(),0);stale=false;await modal.getByRole('button',{name:'Adicionar produtos selecionados',exact:true}).click();await modal.waitFor({state:'detached'});assert.equal(await page.locator('.commercial-quote-form__item').count(),1);
 await page.goto(base+'/comercial/vendas');await page.getByRole('button',{name:'+ Nova venda',exact:true}).click();modal=await openParts();await modal.getByLabel('Quantidade de Produto fictício spare_part',{exact:true}).fill('4');await modal.getByRole('button',{name:'Adicionar produtos selecionados',exact:true}).click();await modal.waitFor({state:'detached'});assert.equal(await page.locator('.pdv-item').count(),1);assert.equal(await page.locator('.pdv-item').first().getByLabel('Qtd. (UN)',{exact:true}).inputValue(),'4');
 assert.equal(validations.length,3);assert.ok(validations.every(entry=>entry.body.reference_id===reference&&entry.body.items.every(item=>item.commercial_product_id==='part-0'&&item.reference_selection_token==='token-0')));assert.deepEqual(errors,[]);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 results.push({engine:name,device,theme,bulk_spare_only:true,stale_blocked:true,quote:true,pdv:true});console.log('PASS',name,device,theme);await context.close();
 }
 }finally{await browser.close()}}
}finally{await new Promise(resolve=>server.httpServer.close(resolve));await fs.mkdir('reports/reference-p0',{recursive:true});await fs.writeFile('reports/reference-p0/ui.json',JSON.stringify(results,null,2));}
