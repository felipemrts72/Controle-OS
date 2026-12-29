import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {pathToFileURL} from 'node:url';
const {chromium,webkit}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const vite=await createServer({server:{host:'127.0.0.1',port:0},define:{'import.meta.env.VITE_API_URL':JSON.stringify('/api')}});await vite.listen();
const origin='http://127.0.0.1:'+vite.httpServer.address().port;await fs.mkdir('tmp/manual-bank-ui',{recursive:true});const report=[];
await fs.writeFile('tmp/manual-bank-ui/cancel.html','<html><head><meta name="viewport" content="width=device-width,initial-scale=1"/></head><body><div id="root"></div><script type="module" src="/tmp/manual-bank-ui/cancel.jsx"></script></body></html>');
await fs.writeFile('tmp/manual-bank-ui/cancel.jsx',`import React from 'react';import{createRoot}from'react-dom/client';import{SaleRevisionDialog}from'/src/pages/CommercialSalesPage/SaleRevisionDialog.jsx';import'/src/styles/variables.css';createRoot(document.getElementById('root')).render(<SaleRevisionDialog h={{id:'fixture',sale_number:'999999',customer_name_snapshot:'Cliente fictício',total:'1.00',balance:'1.00',tracked:true,status:'confirmed'}} path="/commercial/sales/fixture" action="cancel" close={()=>{}} saved={()=>{globalThis.cancelSaved=true}}/>);`);
try{
 for(const [engine,name,viewport,mobile] of [[chromium,'desktop',{width:1440,height:1000},false],[webkit,'ipad',{width:768,height:1024},true],[webkit,'iphone',{width:390,height:844},true]]){
  const browser=await engine.launch(engine===chromium?{channel:'msedge',headless:true}:{headless:true});
  try{const context=await browser.newContext({viewport,isMobile:mobile});const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
   const charge={id:'00000000-0000-4000-8000-000000000010',sale_id:'00000000-0000-4000-8000-000000000011',sale_number:'999999',customer_name_snapshot:'Cliente fictício de conferência',account:'Asaas fictício',method:'PIX',amount:'1.00',installment:'slot',status:'uncertain',attempted_at:new Date().toISOString(),failure:'Emissão fictícia sem confirmação.',payment_data:{}};let posts=0,limited=false;
   await page.addInitScript(()=>{localStorage.setItem('token','fixture-token');localStorage.setItem('user',JSON.stringify({id:'fixture',username:'fixture',role:'admin',permissions:['*'],is_super_admin:true}));});
   await page.route('**/api/**',async route=>{const url=new URL(route.request().url());let body=[];
    if(url.pathname==='/api/auth/me')body={user:limited?{id:'fixture',username:'fixture',role:'finance-limited',permissions:['finance.view','finance.receivables.view','commercial.sales.finance']}:{id:'fixture',username:'fixture',role:'admin',permissions:['*'],is_super_admin:true}};
    if(url.pathname==='/api/finance/charges')body=[charge];
    if(url.pathname.endsWith('/revision'))body={token:'fixture-token-'+posts,charges:charge.status==='cancelled'?[]:[charge],blockers:charge.status==='cancelled'?[]:['Cancele as cobranças pendentes; conferência necessária.'],total:'0.00',tasks:[],receipts:[],schedule:[],orderActive:false};
    if(url.pathname==='/api/finance/options')body={suppliers:[],categories:[],accounts:[]};
    if(url.pathname.endsWith('/resolve-manual')){posts++;const input=route.request().postDataJSON();assert.equal(input.confirmed,true);assert.equal(input.decision,'not_found');charge.status='cancelled';charge.manual_resolution={...input,at:new Date().toISOString(),actor:'fixture',source:'administrative_declaration'};body={charge,kept_pending:false};}
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
   });
   await page.goto(origin+'/financeiro/cobrancas');await page.getByRole('button',{name:'Resolver conferência bancária',exact:true}).click();
   const modal=page.getByRole('dialog',{name:'Resolver conferência bancária'});await modal.waitFor();await modal.getByRole('radio',{name:'Cobrança não localizada na instituição financeira',exact:true}).check();
   assert.equal(await modal.getByRole('button',{name:'Confirmar decisão'}).isDisabled(),true);
   await modal.getByRole('checkbox').check();await modal.getByLabel('Observações (opcional)').fill('Conferência fictícia em teste de interface.');
   const bounds=await modal.evaluate(e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,viewport:innerWidth,scroll:e.scrollWidth,width:e.clientWidth}});if(bounds.scroll>bounds.width+1)console.log(await modal.evaluate(e=>[...e.querySelectorAll('*')].map(n=>({tag:n.tagName,text:n.tagName==='LABEL'?n.textContent:null,cls:n.className,scroll:n.scrollWidth,client:n.clientWidth,w:n.getBoundingClientRect().width,left:n.getBoundingClientRect().left,right:n.getBoundingClientRect().right,min:getComputedStyle(n).minWidth})).filter(n=>n.right>e.getBoundingClientRect().right||n.scroll>n.client+1)));assert.ok(bounds.left>=0&&bounds.right<=bounds.viewport+1&&bounds.scroll<=bounds.width+1,JSON.stringify(bounds));
   await page.screenshot({path:'tmp/manual-bank-ui/'+name+'.png'});
   await modal.getByRole('button',{name:'Confirmar decisão'}).click();await page.getByText('Conferência manual concluída',{exact:false}).first().waitFor();assert.equal(posts,1);assert.deepEqual(errors,[]);
   charge.status='uncertain';delete charge.manual_resolution;posts=0;
   await page.goto(origin+'/tmp/manual-bank-ui/cancel.html');const cancellation=page.getByRole('dialog',{name:'Cancelar venda',exact:true});await cancellation.waitFor();
   await cancellation.getByLabel('Motivo',{exact:true}).selectOption('Erro no lançamento');await cancellation.getByLabel('Complemento',{exact:true}).fill('Observação de cancelamento preservada.');
   await cancellation.getByRole('button',{name:'Resolver conferência bancária',exact:true}).click();const nested=page.getByRole('dialog',{name:'Resolver conferência bancária',exact:true});await nested.getByRole('radio',{name:'Cobrança não localizada na instituição financeira',exact:true}).check();await nested.getByRole('checkbox').check();await nested.getByRole('button',{name:'Confirmar decisão'}).click();await nested.waitFor({state:'detached'});
   assert.equal(await cancellation.getByLabel('Complemento',{exact:true}).inputValue(),'Observação de cancelamento preservada.');assert.equal(await cancellation.getByRole('button',{name:'Confirmar cancelamento',exact:true}).isEnabled(),true);assert.equal(await page.evaluate(()=>globalThis.cancelSaved),undefined);assert.equal(posts,1);assert.deepEqual(errors,[]);
   limited=true;await page.goto(origin+'/financeiro/cobrancas');await page.getByRole('heading',{name:'Cobranças emitidas',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Resolver conferência bancária',exact:true}).count(),0);
   report.push({name,bounds,posts,errors,permission:'passed',cancellation:'passed',result:'passed'});await context.close();
  }finally{await browser.close()}
 }
 console.log(JSON.stringify(report));await fs.writeFile('tmp/manual-bank-ui/report.json',JSON.stringify(report,null,2));
}finally{await vite.close()}
