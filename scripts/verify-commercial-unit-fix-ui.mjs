import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {preview} from 'vite';
const {chromium,webkit}=await import('file:///C:/Users/Win%2010/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const permissions=['commercial.quotes.view','commercial.quotes.create','commercial.quotes.edit','commercial.sales.create','commercial.sales.view','commercial.catalog.view','commercial.catalog.edit','commercial.catalog.create','commercial.catalog.publish','commercial.customers.create'];
const seller={id:'11111111-1111-4111-8111-111111111111',name:'Vendedor visual',role:'viewer',role_slug:'vendedor',permissions};
const cp={id:'22222222-2222-4222-8222-222222222222',commercial_product_id:'22222222-2222-4222-8222-222222222222',name:'Produto comercial pendente',code:'C-1',unit:null,unit_is_valid:false,reference_price:'20.00',origin_type:'commercial'};
const units=[{code:'UN',name:'Unidade',aliases:[],is_active:true,is_fractional:false,commercial_precision:0,industrial_precision:6},{code:'KG',name:'Quilograma',aliases:[],is_active:true,is_fractional:true,commercial_precision:2,industrial_precision:6}];
const server=await preview({preview:{host:'127.0.0.1',port:0}}),base='http://127.0.0.1:'+server.httpServer.address().port,results=[];
async function setup(browser,user){
 const context=await browser.newContext({viewport:{width:1280,height:900}}),page=await context.newPage();const errors=[];let writes=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/**',async route=>{const request=route.request(),path=new URL(request.url()).pathname.replace('/api','');let body=[];if(!['GET','HEAD'].includes(request.method())&&path!=='/auth/login')writes.push({path,...request.postDataJSON()});
  if(path==='/auth/login')body={token:'visual-only',user};
  else if(path==='/auth/me')body={user};
  else if(path==='/measurement-units')body=units;
  else if(path==='/commercial/quotes')body={items:[],pagination:{page:1,total:0,total_pages:1}};
  else if(path==='/commercial/sales')body={items:[],pagination:{page:1,total:0,total_pages:1}};
  else if(path==='/commercial/quotes/products'||path==='/commercial/sales/pdv/products')body=[cp];
  else if(path.endsWith('/unit')&&request.method()==='PATCH'){writes.push(request.postDataJSON());body={measurement_unit_code:request.postDataJSON().measurement_unit_code};}
  else if(path==='/commercial/catalog/products/'+cp.id)body={...cp,commercial_name:cp.name,measurement_unit_code:'UN',operational_measurement_unit_code:'KG',operational_product_id:'33333333-3333-4333-8333-333333333333',operational_product_name:'Operacional separado',versions:[],is_active:true};
  return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
 });
 return {context,page,errors,writes};
}
async function login(page){await page.goto(base+'/entrar');await page.getByLabel('Usuário',{exact:true}).fill('visual');await page.getByLabel('Senha',{exact:true}).fill('visual');await page.getByRole('button',{name:'Entrar',exact:true}).click();}
try{
 for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']]){
  const browser=await engine.launch(name==='chromium'?{channel:'msedge',headless:true}:{headless:true});
  try{
   const {context,page,errors,writes}=await setup(browser,seller);await login(page);const dialog=page.getByRole('dialog',{name:'Nova venda',exact:true});await dialog.waitFor();
   assert.equal(await dialog.getByLabel('Buscar por nome ou código').evaluate(e=>e===document.activeElement),true);
   await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});await page.reload();assert.equal(await dialog.count(),0);results.push({engine:name,scenario:'login vendedor, foco, Esc vazio e não reabertura',passed:true});
   await page.getByRole('button',{name:'+ Nova venda',exact:true}).click();await dialog.getByRole('button',{name:'+ Item manual',exact:true}).click();await dialog.getByLabel('Descrição',{exact:true}).fill('Rascunho preservado');
   page.once('dialog',d=>d.dismiss());await page.keyboard.press('Escape');assert.equal(await dialog.getByLabel('Descrição',{exact:true}).inputValue(),'Rascunho preservado');
   await dialog.getByRole('button',{name:'Novo cliente',exact:true}).click();await page.locator('.pdv-customer-editor').waitFor();await page.keyboard.press('Escape');await page.locator('.pdv-customer-editor').waitFor({state:'detached'});assert.equal(await dialog.count(),1);
   page.once('dialog',d=>d.accept());await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});results.push({engine:name,scenario:'Esc protege rascunho, fecha modal interno primeiro e confirma descarte',passed:true});
   await page.getByRole('button',{name:'+ Nova venda',exact:true}).click();await dialog.getByRole('button',{name:'+ Item manual',exact:true}).click();await dialog.getByLabel('Descrição',{exact:true}).fill('Manual preservado');await dialog.getByLabel('Preço',{exact:true}).fill('900');await dialog.getByLabel('Buscar por nome ou código').fill('pendente');await dialog.getByRole('button',{name:/C-1.*Produto comercial pendente/}).click();const unitDialog=page.getByRole('dialog',{name:'Regularizar unidade comercial'});await unitDialog.waitFor();assert.equal(await unitDialog.getByLabel('Unidade comercial',{exact:true}).inputValue(),'UN');await unitDialog.getByLabel('Unidade comercial',{exact:true}).selectOption('KG');await unitDialog.getByRole('button',{name:'Salvar e continuar'}).click();await unitDialog.waitFor({state:'detached'});await dialog.getByLabel('Qtd. (KG)',{exact:true}).waitFor();assert.equal(writes.at(-1).measurement_unit_code,'KG');assert.equal(await dialog.getByLabel('Descrição',{exact:true}).inputValue(),'Manual preservado');assert.match(await dialog.getByLabel('Preço',{exact:true}).first().inputValue(),/9,00$/);results.push({engine:name,scenario:'regularização contextual PDV sem abandonar venda',passed:true});
   page.once('dialog',d=>d.accept());await dialog.getByRole('button',{name:'Fechar',exact:true}).click();await page.goto(base+'/comercial/orcamentos/novo');await page.getByPlaceholder('Digite código ou nome comercial').fill('pendente');await page.getByRole('option',{name:/C-1.*Produto comercial pendente/}).click();await unitDialog.waitFor();await unitDialog.getByRole('button',{name:'Salvar e continuar'}).click();await unitDialog.waitFor({state:'detached'});await page.getByLabel('Qtd. (UN)',{exact:true}).waitFor();results.push({engine:name,scenario:'regularização contextual orçamento preserva formulário',passed:true});
   await page.goto(base+'/comercial/catalogo/'+cp.id);const selector=page.getByLabel('Unidade comercial',{exact:true});await selector.waitFor();assert.equal(await selector.isEnabled(),true);await selector.selectOption('KG');await page.getByRole('button',{name:'Salvar ficha comercial',exact:true}).click();await page.getByText('Alterações salvas.',{exact:true}).waitFor();assert.ok(writes.some(w=>w.path==='/commercial/catalog/products/'+cp.id&&w.measurement_unit_code==='KG'));assert.ok(!writes.some(w=>w.path==='/commercial/catalog'));results.push({engine:name,scenario:'seletor comercial editável no catálogo vinculado pelo vendedor',passed:true});
   assert.deepEqual(errors,[]);await context.close();
   for(const [user,scenario,url] of [[{...seller,role_slug:'admin',is_super_admin:true},'administrador não abre PDV','/entrar'],[{...seller,permissions:permissions.filter(p=>p!=='commercial.sales.create')},'vendedor sem permissão não abre PDV','/entrar'],[seller,'URL direta preservada','/comercial/orcamentos/novo']]){
    const t=await setup(browser,user);await t.page.goto(base+url);if(url!=='/entrar')await t.page.waitForURL('**/entrar');await t.page.getByLabel('Usuário',{exact:true}).fill('visual');await t.page.getByLabel('Senha',{exact:true}).fill('visual');await t.page.getByRole('button',{name:'Entrar',exact:true}).click();await t.page.waitForURL('**/comercial/orcamentos'+(url.endsWith('/novo')?'/novo':''));assert.equal(await t.page.getByRole('dialog',{name:'Nova venda',exact:true}).count(),0);assert.deepEqual(t.errors,[]);results.push({engine:name,scenario,passed:true});await t.context.close();
   }
  }finally{await browser.close()}
 }
 await fs.mkdir('reports/commercial-unit-fix-2026-12-16',{recursive:true});await fs.writeFile('reports/commercial-unit-fix-2026-12-16/ui-tests.json',JSON.stringify(results,null,2)+'\n');console.log('PASS: '+results.length+' verificações direcionadas Chromium/WebKit, APIs simuladas.');
}finally{await new Promise(r=>server.httpServer.close(r))}
