import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import jwt from 'jsonwebtoken';
import { createServer } from 'vite';
import { app } from '../backend/src/app.js';
import { pool } from '../backend/src/database/pool.js';
import { buildAuthUser } from '../backend/src/services/permissionService.js';

const { chromium, webkit }=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
let vite,server;const output=[];await fs.mkdir('tmp/pdv-smoke',{recursive:true});
try{
  const admin=(await pool.query("SELECT u.*,r.slug role_slug FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug='admin' AND u.is_active AND u.approval_status='approved' LIMIT 1")).rows[0];
  assert.ok(admin,'Administrador local necessário para teste visual.');
  const user=await buildAuthUser(admin),token=jwt.sign({id:user.id},process.env.JWT_SECRET||'dev-secret',{expiresIn:'10m'});
  if(!process.env.PDV_UI_BASE){vite=await createServer({server:{middlewareMode:true},define:{'import.meta.env.VITE_API_URL':JSON.stringify('/api')}});app.use(vite.middlewares);
  server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve))}
  const origin=process.env.PDV_UI_BASE||'http://127.0.0.1:'+server.address().port;
  for(const [engine,name,viewport,isMobile] of [[chromium,'edge-desktop',{width:1440,height:900},false],[chromium,'edge-ipad',{width:768,height:1024},true],[chromium,'edge-ipad-landscape',{width:1024,height:768},true],[chromium,'edge-iphone',{width:390,height:844},true],[webkit,'webkit-ipad',{width:768,height:1024},true],[webkit,'webkit-ipad-landscape',{width:1024,height:768},true],[webkit,'webkit-iphone',{width:390,height:844},true]]){
    const browser=await engine.launch(name.startsWith('edge')?{channel:'msedge',headless:true}:{headless:true});
    try{const context=await browser.newContext({viewport,isMobile,deviceScaleFactor:1});const page=await context.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message));
      await page.addInitScript(({token,user})=>{localStorage.setItem('token',token);localStorage.setItem('user',JSON.stringify(user));localStorage.setItem('controle-os-theme','light')},{token,user});
      await page.goto(origin+'/comercial/vendas');await page.getByRole('button',{name:'+ Nova venda'}).click();await page.getByRole('dialog',{name:'Nova venda'}).waitFor();
      const dimensions=await page.evaluate(()=>({viewport:innerWidth,content:document.documentElement.scrollWidth}));assert.ok(dimensions.content<=dimensions.viewport,JSON.stringify(dimensions));
      await page.getByRole('button',{name:'Novo cliente'}).click();const editor=page.locator('.pdv-customer-editor');await editor.getByLabel('Tipo de pessoa').selectOption('individual');await editor.getByLabel('Nome completo ou razão social').fill('Cliente Visual Teste');assert.equal(await editor.getByLabel('Nome fantasia').inputValue(),'Cliente Visual Teste');
      await editor.getByLabel('Nome fantasia').fill('Fantasia Visual');await editor.getByLabel('Nome completo ou razão social').fill('Nome Atualizado');assert.equal(await editor.getByLabel('Nome fantasia').inputValue(),'Fantasia Visual');
      await page.route('**/api/commercial/sales/pdv/cep/*',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({found:true,address:'',neighborhood:'',city:'Peixoto de Azevedo',state:'MT'})}));
      await editor.getByLabel('CEP').fill('78530000');await editor.getByRole('button',{name:'Buscar CEP'}).click();await page.waitForFunction(()=>document.querySelector('.pdv-customer-editor [name="city"]')?.value==='Peixoto de Azevedo');
      await editor.getByLabel('Logradouro').fill('Rua informada manualmente');await editor.getByRole('button',{name:'Buscar CEP'}).click();assert.equal(await editor.getByLabel('Logradouro').inputValue(),'Rua informada manualmente');
      await page.screenshot({path:'tmp/pdv-smoke/'+name+'-customer.png'});await page.evaluate(()=>{document.documentElement.dataset.theme='dark'});const darkDimensions=await page.evaluate(()=>({viewport:innerWidth,content:document.documentElement.scrollWidth}));assert.ok(darkDimensions.content<=darkDimensions.viewport,JSON.stringify(darkDimensions));await page.screenshot({path:'tmp/pdv-smoke/'+name+'-dark.png'});
      let saveAttempts=0;await page.route('**/api/commercial/sales/pdv/customers',route=>{if(route.request().method()!=='POST')return route.continue();saveAttempts++;return route.fulfill({status:saveAttempts===1?503:201,contentType:'application/json',body:JSON.stringify(saveAttempts===1?{message:'Servidor temporariamente indisponível.'}:{id:'00000000-0000-4000-8000-000000000001',name:'Nome Atualizado'})})});
      await editor.getByRole('button',{name:'Salvar cliente e voltar à venda'}).click();await editor.getByRole('alert').getByText('Servidor temporariamente indisponível.').waitFor();assert.equal(await editor.getByLabel('Nome completo ou razão social').inputValue(),'Nome Atualizado');assert.equal(await editor.getByLabel('Logradouro').inputValue(),'Rua informada manualmente');
      await editor.getByRole('button',{name:'Salvar cliente e voltar à venda'}).click();await editor.waitFor({state:'detached'});await page.getByText('Selecionado:',{exact:false}).waitFor();await page.screenshot({path:'tmp/pdv-smoke/'+name+'.png'});
      await page.goto(origin+'/comercial/orcamentos/novo');await page.getByRole('button',{name:'Cadastrar cliente'}).click();const quoteEditor=page.locator('.pdv-customer-editor');await quoteEditor.getByLabel('Nome completo ou razão social').fill('Cliente Orcamento Teste');await quoteEditor.getByLabel('Nome completo ou razão social').press('Enter');assert.equal(await page.evaluate(()=>document.activeElement?.name),'trade_name');
      await page.route('**/api/commercial/customers',route=>route.request().method()==='POST'?route.fulfill({status:201,contentType:'application/json',body:JSON.stringify({id:'00000000-0000-4000-8000-000000000002',name:'Cliente Orcamento Teste'})}):route.continue());await quoteEditor.getByRole('button',{name:'Salvar cliente e voltar à venda'}).click();await quoteEditor.waitFor({state:'detached'});assert.equal(await page.getByRole('combobox').first().inputValue(),'Cliente Orcamento Teste');
      assert.deepEqual(errors,[]);output.push({name,dimensions,darkDimensions,editor:'passed',quoteEditor:'passed',errors});await context.close();}
    finally{await browser.close()}
  }
  console.log(JSON.stringify(output));
}finally{if(server)await new Promise(resolve=>server.close(resolve));if(vite)await vite.close();await pool.end()}
