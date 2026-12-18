import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {preview} from 'vite';
const {chromium,webkit}=await import('file:///C:/Users/Win%2010/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const server=await preview({preview:{host:'127.0.0.1',port:0}}),base='http://127.0.0.1:'+server.httpServer.address().port;
const user={id:'11111111-1111-4111-8111-111111111111',name:'Administrador simulado',role_slug:'admin',permissions:['finance.view','finance.receivables.view','finance.charges.issue','finance.charges.cancel','commercial.sales.view','commercial.sales.finance','commercial.sales.receive']};
const row={sale_id:'22222222-2222-4222-8222-222222222222',sale_number:999,customer_name_snapshot:'Cliente simulado',installment:'internal-uuid-hidden',number:1,installment_count:3,method:'bank_slip',institution:'Asaas',due:'2026-12-22',amount:'320.00',received:'0.00',balance:'320.00',status:'Pendente',sale_status:'confirmed',charge_id:'mock-charge',charge_status:'issued',charge_external_status:'PENDING'};
await fs.mkdir('tmp/finance-finalization-ui',{recursive:true});
try{
 for(const [engine,name,viewport] of [[chromium,'desktop',{width:1440,height:900}],[webkit,'ipad',{width:768,height:1024}],[webkit,'iphone',{width:390,height:844}]]){
  const browser=await engine.launch(name==='desktop'?{channel:'msedge',headless:true}:{headless:true});
  try{const context=await browser.newContext({viewport,isMobile:name!=='desktop'}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.addInitScript(user=>{localStorage.setItem('token','mock-only');localStorage.setItem('user',JSON.stringify(user))},user);
   await page.route('**/api/**',route=>{const p=new URL(route.request().url()).pathname;let body=[];
    if(p.endsWith('/auth/me'))body={user};
    else if(p.endsWith('/finance/receivables'))body=[row];
    else if(p.endsWith('/finance/receivables-summary'))body={'Total a receber':'320.00','Valores vencidos':'0.00','Vencendo hoje':'0.00','Próximos sete dias':'320.00','Recebidos no período':'0.00'};
    else if(p.endsWith('/finance/options'))body={suppliers:[],categories:[],accounts:[]};
    else if(p.endsWith('/finance/charges'))body=[{id:'mock-charge',sale_id:row.sale_id,sale_number:999,customer_name_snapshot:row.customer_name_snapshot,installment:'internal-uuid-hidden',installment_number:1,installment_count:3,method:'BOLETO',amount:'320.00',due_on:'2026-12-22',status:'issued',external_status:'PENDING',account:'Asaas',payment_data:{}}];
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
   });
   for(const theme of ['light','dark']){
    await page.addInitScript(theme=>localStorage.setItem('controle-os-theme',theme),theme);
    for(const section of ['receber','cobrancas']){
     await page.goto(base+'/financeiro/'+section);await page.getByText('Cliente simulado',{exact:false}).waitFor({timeout:10000}).catch(async error=>{console.log(JSON.stringify({url:page.url(),text:(await page.locator('body').innerText()).slice(-2000),errors}));throw error});
     assert.equal(await page.getByText('internal-uuid-hidden',{exact:true}).count(),0);
     assert.ok(await page.getByText('22/12/2026',{exact:false}).count()>0);
     assert.ok(await page.getByRole('link',{name:'Abrir venda',exact:true}).count()>0);
     const dimensions=await page.evaluate(()=>({width:innerWidth,content:document.documentElement.scrollWidth}));assert.ok(dimensions.content<=dimensions.width,JSON.stringify({name,section,dimensions}));
     await page.screenshot({path:'tmp/finance-finalization-ui/'+name+'-'+theme+'-'+section+'.png',fullPage:true});
    }
   }
   assert.deepEqual(errors,[]);console.log('PASS '+name+' claro/escuro, receber/cobranças');await context.close();
  }finally{await browser.close()}
 }
}finally{await new Promise(resolve=>server.httpServer.close(resolve))}
