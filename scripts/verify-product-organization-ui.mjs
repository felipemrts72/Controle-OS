import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { preview } from 'vite';
const {chromium,webkit}=await import(process.env.PLAYWRIGHT_MODULE||'file:///C:/Users/Win%2010/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const user={id:'visual-admin',name:'Administrador visual',username:'admin',is_super_admin:true,permissions:['products.view','products.edit','products.create','products.organization.manage','products.merge.manage','measurement_units.manage','commercial.quotes.create','commercial.quotes.view','commercial.sales.create']};
const units=[{code:'UN',name:'Unidade',is_active:true,commercial_precision:0,industrial_precision:6,is_fractional:false},{code:'KG',name:'Quilograma',is_active:true,commercial_precision:2,industrial_precision:6,is_fractional:true}];
const customer={id:'33333333-3333-4333-8333-333333333333',name:'Cliente visual',tax_id:'52998224725',zip_code:'78530000',address:'Rua de teste',address_number:'1',neighborhood:'Centro',city:'Peixoto de Azevedo',state:'MT',phone:'66999999999'};
let products=[{id:'11111111-1111-4111-8111-111111111111',name:'Eixo de teste visual',internal_code:'123',measurement_unit_code:'UN',type:'manufactured',sector_id:'sector',unit_weight_kg:'1.25',is_active:true,review_status:'pending_review',commercial_links:[],known_reference_count:0}];
const server=await preview({preview:{host:'127.0.0.1',port:0}}),base='http://127.0.0.1:'+server.httpServer.address().port;
await fs.mkdir('tmp/organization-visual',{recursive:true});const results=[];
try{
 for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']]){
  const browser=await engine.launch(name==='chromium'?{channel:'msedge',headless:true}:{headless:true});
  try{for(const [device,viewport] of [['desktop',{width:1366,height:900}],['ipad',{width:768,height:1024}],['ipad-landscape',{width:1024,height:768}],['iphone',{width:390,height:844}]]){
   const context=await browser.newContext({viewport,isMobile:device!=='desktop'}),page=await context.newPage(),errors=[];let duplicateReview=null;
   const comparison=()=>[products[0],{...products[0],id:'44444444-4444-4444-8444-444444444444',internal_code:'124',measurement_unit_code:'KG'}];
   page.on('pageerror',e=>errors.push(e.message));
   await page.addInitScript(user=>{localStorage.setItem('token','mock-only-no-real-token');localStorage.setItem('user',JSON.stringify(user))},user);
   await page.route('**/api/**',async route=>{const request=route.request(),url=new URL(request.url()),path=url.pathname.replace('/api','');let data=[];
    if(path==='/auth/me')data={user};
    else if(path==='/measurement-units')data=units;
    else if(path==='/products/types')data=[{code:'manufactured',name:'Fabricado',is_active:true}];
    else if(path==='/sectors')data=[{id:'sector',name:'Usinagem',is_active:true}];
    else if(path==='/products/organization')data=products;
    else if(path==='/products/organization/context')data={commercial:[],history:[]};
    else if(path==='/products/organization/duplicates')data=[{key:'mock-group',ids:comparison().map(p=>p.id),products:comparison(),category:'coincident',reason:'Conferir unidades e especificações.',review:duplicateReview}];
    else if(path==='/products/organization/duplicates/review'){duplicateReview=request.postDataJSON();data=duplicateReview;}
    else if(path==='/products/organization/merge-preview')data={primary_id:request.postDataJSON().primary_id,products:comparison(),references:[],blockers:['Unidades incompatíveis.'],can_execute:false,preserved:'Históricos e quantidades permanecem intactos.'};
    else if(path==='/commercial/sales/pdv/customers')data=[customer];
    else if(path.startsWith('/commercial/sales/pdv/customers/'))data=customer;
    else if(path==='/commercial/sales/pdv'&&request.method()==='POST'){await new Promise(resolve=>setTimeout(resolve,150));const boleto=request.postDataJSON().payment_methods[0].method_type==='bank_slip';data={id:'22222222-2222-4222-8222-222222222222',sale_number:999,total:'15.00',customer_name_snapshot:boleto?customer.name:'Consumidor padrão',charges:boleto?[{id:'mock-charge',number:1,method:'BOLETO',amount:'15.00',due_on:'2026-12-30',status:'issued',payment_data:{bankSlipUrl:'https://www.asaas.com/mock-visual-only',identificationField:'1'.repeat(47)}}]:[]};}
    else if(path==='/products/organization/preview'){const body=request.postDataJSON();data={items:products.filter(p=>body.ids.includes(p.id)).map(p=>({id:p.id,name:p.name,before:p,after:body.changes})),changes:body.changes};}
    else if(path==='/products/organization/apply'){const body=request.postDataJSON();products=products.map(p=>body.ids.includes(p.id)?{...p,...body.changes}:p);data={updated:body.ids.length};}
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
   });
   for(const [path,title] of [['/organizacao-cadastral','Organização cadastral'],['/configuracoes/unidades','Unidades de medida'],['/organizacao-cadastral/vinculos','Revisão de vínculos comerciais'],['/organizacao-cadastral/duplicidades','Revisão de duplicidades']]){
    await page.goto(base+path);await page.getByRole('heading',{name:title,exact:true}).waitFor();
    if(path.endsWith('/duplicidades')){await page.getByRole('button',{name:'Eixo de teste visual / Eixo de teste visual',exact:true}).click();await page.getByLabel('Candidato a principal',{exact:true}).first().check();await page.getByRole('button',{name:'Prévia de mesclagem',exact:true}).click();await page.getByRole('heading',{name:'Mesclagem bloqueada',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Executar mesclagem',exact:true}).count(),0);}
    for(const theme of ['light','dark']){await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);const size=await page.evaluate(()=>({viewport:innerWidth,width:document.documentElement.scrollWidth}));assert.ok(size.width<=size.viewport,JSON.stringify({name,device,path,...size}));await page.screenshot({path:`tmp/organization-visual/${name}-${device}-${theme}-${path.split('/').pop()}.png`});results.push({engine:name,device,theme,path,overflow:false});}
    if(path.endsWith('/duplicidades')){await page.getByRole('button',{name:'Produtos distintos',exact:true}).click();await page.getByRole('heading',{name:'Comparar produtos',exact:true}).waitFor({state:'hidden'});await page.locator('.page select').first().selectOption('distinct');assert.equal(await page.getByRole('button',{name:'Eixo de teste visual / Eixo de teste visual',exact:true}).count(),1);}
   }
   if(device==='desktop'){
    await page.goto(base+'/comercial/orcamentos/novo');await page.getByRole('button',{name:'Item manual',exact:true}).click();await assert.equal(await page.getByLabel('Unidade',{exact:true}).evaluate(node=>node.tagName),'SELECT');assert.equal(await page.getByLabel('Unidade',{exact:true}).inputValue(),'UN');await page.getByLabel('Unidade',{exact:true}).focus();await page.getByLabel('Unidade',{exact:true}).pressSequentially('Quilo',{delay:50});assert.equal(await page.getByLabel('Unidade',{exact:true}).inputValue(),'KG');await page.getByLabel('Unidade',{exact:true}).selectOption('UN');await page.getByLabel('Preço unit.',{exact:true}).fill('2400000');assert.match(await page.getByLabel('Preço unit.',{exact:true}).inputValue(),/24\.000,00/);
   }
   await page.goto(base+'/organizacao-cadastral');await page.getByRole('button',{name:'+ Nova venda',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Nova venda'});
   await dialog.getByRole('button',{name:'+ Item manual',exact:true}).click();assert.equal(await dialog.getByLabel('Unidade',{exact:true}).inputValue(),'UN');
   await dialog.getByLabel('Descrição',{exact:true}).fill('Peça de teste visual');await dialog.getByLabel('Preço',{exact:true}).fill('1500');await dialog.getByRole('button',{name:'Adicionar forma de pagamento',exact:true}).click();
   const feedback=await page.evaluate(async()=>{const button=document.querySelector('.pdv-finish'),start=performance.now();button.click();await new Promise(requestAnimationFrame);return {ms:performance.now()-start,busy:button.disabled}});assert.ok(feedback.busy);assert.ok(feedback.ms<300,JSON.stringify(feedback));
   await dialog.getByRole('heading',{name:'Venda nº 999',exact:true}).waitFor();assert.equal(await dialog.getByRole('button',{name:'Imprimir comprovante',exact:true}).count(),1);
   for(const theme of ['light','dark']){await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);await page.screenshot({path:`tmp/organization-visual/${name}-${device}-${theme}-sale-complete.png`});results.push({engine:name,device,theme,path:'pdv-completion',feedback_ms:feedback.ms});}
   await dialog.getByRole('button',{name:'Iniciar nova venda',exact:true}).click();await dialog.getByRole('button',{name:'+ Item manual',exact:true}).click();await dialog.getByLabel('Descrição',{exact:true}).fill('Item visual boleto');await dialog.getByLabel('Preço',{exact:true}).fill('1500');await dialog.getByLabel('Pesquisar cliente',{exact:true}).fill('Cliente visual');await dialog.getByRole('button',{name:customer.name,exact:true}).click();await dialog.getByRole('button',{name:'Adicionar forma de pagamento',exact:true}).click();await dialog.locator('.pdv-payment select').first().selectOption('bank_slip');await dialog.getByRole('button',{name:'Finalizar venda',exact:true}).click();await dialog.getByRole('button',{name:'Copiar linha digitável',exact:true}).waitFor();
   for(const theme of ['light','dark']){await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);const size=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth}));assert.ok(size.width<=size.viewport);await page.screenshot({path:`tmp/organization-visual/${name}-${device}-${theme}-boleto-complete.png`});results.push({engine:name,device,theme,path:'boleto-completion-mock'});}
   assert.deepEqual(errors,[]);await context.close();
  }}finally{await browser.close()}
 }
 await fs.writeFile('tmp/organization-visual/results.json',JSON.stringify(results,null,2));console.log(`PASS: ${results.length} verificações de layout/tema; seletores e moeda do orçamento em Chromium/WebKit; todas as APIs simuladas.`);
}finally{await new Promise(resolve=>server.httpServer.close(resolve))}
