import QRCode from 'qrcode';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import {build} from 'esbuild';
const {chromium,webkit}=await import('file:///C:/Users/Win%2010/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
await fs.mkdir('tmp/visual-polish',{recursive:true});
await fs.writeFile('tmp/visual-polish/pix.jsx',`import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {CounterPixDialog} from '../../src/components/CounterPixDialog.jsx';import '../../src/styles/variables.css';import '../../src/styles/global.css';import '../../src/components/DirectSaleModal.css';document.documentElement.dataset.theme=localStorage.getItem('controle-os-theme')||'light';function App(){const [charges,set]=useState([]);window.setPixCharges=set;return <CounterPixDialog charges={charges} onClose={()=>{}} onRegenerate={async()=>{window.regenerations=(window.regenerations||0)+1}}/>}createRoot(document.getElementById('root')).render(<App/>);`);
await build({entryPoints:['tmp/visual-polish/pix.jsx'],outdir:'tmp/visual-polish/harness',bundle:true,format:'esm',jsx:'automatic',logLevel:'silent'});
const app=express();app.use('/__visual-assets',express.static('tmp/visual-polish/harness'));app.get('/__visual-pix',(_req,res)=>res.send('<html><head><meta name="viewport" content="width=device-width, initial-scale=1"/><link rel="stylesheet" href="/__visual-assets/pix.css"/></head><body><div id="root"></div><script type="module" src="/__visual-assets/pix.js"></script></body></html>'));app.use(express.static('dist'));app.get('*',(_req,res)=>res.sendFile(path.resolve('dist/index.html')));const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));const base='http://127.0.0.1:'+server.address().port;
const id='11111111-1111-4111-8111-111111111111',saleId='22222222-2222-4222-8222-222222222222';
const user={id,username:'admin',name:'Administrador simulado',role:'admin',role_slug:'admin',is_super_admin:true,permissions:['*']};
const employee={id,full_name:'Funcionário fictício',cpf:'52998224725',profile_completed:true,employment_status:'ativo',registration_type:'complete',current_salary:'2000',meal_allowance:'200',pending_fields:[],job_title:'Operador',sector_name:'Produção'};
const sale={id:saleId,sale_number:999,commercial_number:999,customer_name_snapshot:'Cliente fictício',origin:'pdv',status:'confirmed',total:'1500.00',received:'1000.00',balance:'500.00',financial:'Parcialmente recebido',tracked:true,approved_at:'2026-12-18T15:00:00Z',shipping:'Sem registro',tasks:0,done:0};
const pixImage=(await QRCode.toDataURL('PIX-FICTICIO-SEM-ENVIO',{width:260,margin:1})).split(',')[1];
const results=[];
try{
 for(const [engine,engineName] of [[chromium,'chromium'],[webkit,'webkit']]){
 const browser=await engine.launch(engineName==='chromium'?{channel:'msedge',headless:true}:{headless:true});
 try{for(const width of [1440,1024,768,390])for(const theme of ['light','dark']){
  const context=await browser.newContext({viewport:{width,height:1000},isMobile:width<1024}),page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
  await page.addInitScript(({user,theme})=>{localStorage.setItem('token','mock-only');localStorage.setItem('user',JSON.stringify(user));localStorage.setItem('controle-os-theme',theme);Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copiedPix=text}},configurable:true})},{user,theme});
  await page.route('**/api/**',route=>{const url=new URL(route.request().url()),p=url.pathname.replace('/api','');let body=[];
   if(p==='/auth/me')body={user};
   else if(p==='/employees/'+id)body=employee;
   else if(p==='/employees/'+id+'/advances')body={history:[]};
   else if(p.startsWith('/vacations/employees/'))body={periods:[]};
   else if(p==='/measurement-units')body=[{code:'UN',name:'Unidade',aliases:[],is_active:true,is_fractional:false,commercial_precision:0}];
   else if(p==='/commercial/sales/hub')body={rows:[sale],stats:{count:1,active_count:1,total:'1500',received:'1000',balance:'500'}};
   else if(p==='/commercial/sales/'+saleId+'/header')body=sale;
   else if(p==='/commercial/sales/'+saleId+'/overview')body={customer_snapshot:{},items:[]};
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
  });
  const screenshot=async name=>page.screenshot({path:'tmp/visual-polish/'+engineName+'-'+width+'-'+theme+'-'+name+'.png'});
  const noOverflow=async()=>{const dimensions=await page.evaluate(()=>({width:innerWidth,content:document.documentElement.scrollWidth}));assert.ok(dimensions.content<=dimensions.width,JSON.stringify({engineName,width,theme,dimensions}))};
  await page.goto(base+'/funcionarios/'+id);const tabs=page.getByRole('tablist',{name:'Ficha cadastral'});await tabs.waitFor();await page.getByRole('tab',{name:'Auditoria',exact:true}).click();await page.waitForTimeout(220);
  assert.ok(await tabs.evaluate(el=>el.scrollHeight<=el.clientHeight+1));assert.equal(await page.getByRole('tab',{name:'Auditoria',exact:true}).getAttribute('aria-selected'),'true');await noOverflow();await screenshot('abas');
  await page.goto(base+'/comercial/vendas');await page.locator('.sh-status--confirmed').waitFor();assert.ok(await page.locator('.sh-status--pending').count()>0);await noOverflow();await screenshot('vendas');
  await page.getByRole('button',{name:'+ Nova venda',exact:true}).click();const pdv=page.getByRole('dialog',{name:'Nova venda',exact:true});await pdv.getByRole('button',{name:'+ Item manual'}).click();await pdv.getByLabel('Descrição',{exact:true}).fill('Produto fictício');await pdv.getByLabel('Preço',{exact:true}).fill('150000');await pdv.getByRole('button',{name:'Adicionar forma de pagamento'}).click();const payment=pdv.locator('.pdv-payment').first();await payment.getByLabel('Forma',{exact:true}).selectOption('check');await payment.getByLabel('Parcelas',{exact:true}).fill('3');await pdv.getByRole('button',{name:'Adicionar forma de pagamento'}).click();await noOverflow();
  assert.ok(await pdv.evaluate(el=>el.scrollWidth<=el.clientWidth+1));await pdv.getByRole('button',{name:'Finalizar venda',exact:true}).scrollIntoViewIfNeeded();await screenshot('pdv');await page.keyboard.press('Escape');await pdv.waitFor({state:'detached'});
  await page.goto(base+'/comercial/vendas/'+saleId);const actions=page.locator('.sh-action-menu summary');await actions.waitFor();assert.ok((await actions.getAttribute('class')).includes('button_primary'));await actions.click();await page.getByRole('button',{name:'Cancelar venda',exact:true}).waitFor();await noOverflow();await screenshot('acoes');
  await page.goto(base+'/__visual-pix');await page.waitForFunction(()=>typeof window.setPixCharges==='function');
  const charge={id:'mock-pix',installment:'pix',method:'PIX',amount:'1500.00',status:'issued',pix_expires_at:new Date(Date.now()+299000).toISOString(),payment_data:{pix:{payload:'PIX-INTEGRAL-FICTICIO-SEM-ENVIO',encodedImage:pixImage}}};
  await page.evaluate(c=>window.setPixCharges([c]),charge);await page.getByAltText('QR Code Pix da venda').waitFor();assert.equal(await page.locator('textarea').count(),0);await page.getByRole('button',{name:'Copiar código Pix',exact:true}).click();await page.getByText('Código integral copiado.',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.copiedPix),charge.payment_data.pix.payload);await noOverflow();await screenshot('pix-pendente');
  await page.evaluate(c=>window.setPixCharges([{...c,pix_expires_at:new Date(Date.now()-1000).toISOString(),status:'cancel_pending'}]),charge);await page.getByText(/Conferindo pagamento e cancelamento/).waitFor();assert.equal(await page.getByRole('button',{name:'Gerar novo Pix'}).count(),0);assert.equal(await page.getByAltText('QR Code Pix da venda').count(),0);await screenshot('pix-conferencia');
  await page.evaluate(c=>window.setPixCharges([{...c,pix_expires_at:new Date(Date.now()-1000).toISOString(),status:'cancelled'}]),charge);await page.getByRole('button',{name:'Gerar novo Pix',exact:true}).waitFor();await screenshot('pix-expirado');
  await page.evaluate(c=>window.setPixCharges([{...c,status:'failed',failure:'Falha fictícia de comunicação. Nenhum cancelamento confirmado.'}]),charge);await page.getByText(/Falha fictícia de comunicação/).waitFor();assert.equal(await page.getByAltText('QR Code Pix da venda').count(),0);await screenshot('pix-falha');
  await page.evaluate(c=>window.setPixCharges([{...c,status:'received'}]),charge);await page.getByText('Pagamento recebido e confirmado pela instituição.',{exact:true}).waitFor();assert.equal(await page.getByAltText('QR Code Pix da venda').count(),0);await screenshot('pix-recebido');assert.deepEqual(errors,[]);
  results.push({engine:engineName,width,theme,passed:true});await context.close();console.log('PASS '+engineName+' '+width+' '+theme);
 }}finally{await browser.close()}
 }
 await fs.mkdir('reports/visual-polish',{recursive:true});await fs.writeFile('reports/visual-polish/ui.json',JSON.stringify(results,null,2)+'\n');
}finally{server.closeAllConnections();await new Promise(r=>server.close(r))}
