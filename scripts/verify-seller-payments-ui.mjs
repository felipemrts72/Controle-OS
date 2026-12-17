import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {preview} from 'vite';
const {chromium,webkit}=await import('file:///C:/Users/Win%2010/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const user={id:'11111111-1111-4111-8111-111111111111',name:'Vendedor simulado',role_slug:'vendedor',permissions:['commercial.sales.create','commercial.sales.view','commercial.sales.charges.issue','commercial.quotes.create','commercial.quotes.edit','commercial.quotes.view','commercial.customers.create']};
const customer={id:'22222222-2222-4222-8222-222222222222',name:'Cliente simulado',tax_id:'52998224725',phone:'66999999999',zip_code:'78530000',address:'Rua teste',address_number:'1',neighborhood:'Centro',city:'Peixoto de Azevedo',state:'MT'};
const bank={integration_id:'bank',id:'account',account_id:'account',name:'Asaas',institution:'asaas',environment:'production',boleto_enabled:true,pix_enabled:true,default_boleto_account_id:'account',default_pix_account_id:'account'};
const server=await preview({preview:{host:'127.0.0.1',port:0}}),base='http://127.0.0.1:'+server.httpServer.address().port,results=[];
try{
 for(const [engine,name,viewport] of [[chromium,'chromium-desktop',{width:1366,height:900}],[webkit,'webkit-iphone',{width:390,height:844}]]){
  const browser=await engine.launch(name.startsWith('chromium')?{channel:'msedge',headless:true}:{headless:true});
  try{
   const context=await browser.newContext({viewport,isMobile:name.includes('iphone')}),page=await context.newPage(),errors=[];let attempts=[],regenerations=0;
   let charge={id:'33333333-3333-4333-8333-333333333333',installment:'slot',method:'PIX',amount:'20.00',status:'issued',pix_expires_at:new Date(Date.now()+300000).toISOString(),payment_data:{pix:{payload:'mock-copy-only',encodedImage:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN1sAAAAASUVORK5CYII='}}};
   await page.addInitScript(user=>{localStorage.setItem('token','mock-only');localStorage.setItem('user',JSON.stringify(user))},user);page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/api/**',route=>{const request=route.request(),path=new URL(request.url()).pathname.replace('/api','');let body=[];
    if(path==='/commercial/sales/hub')body={rows:[],stats:{count:0,active_count:0,unknown:0}};
    else if(path==='/auth/me')body={user};
    else if(path==='/commercial/sales')body={items:[],pagination:{page:1,total:0,total_pages:1}};
    else if(path==='/commercial/sales/pdv/banks'||path==='/commercial/quotes/bank-options')body=[bank];
    else if(path==='/measurement-units')body=[{code:'UN',name:'Unidade',aliases:[],is_active:true,commercial_precision:0,industrial_precision:6,is_fractional:false}];
    else if(path==='/commercial/sales/pdv/customers')body=[customer];
    else if(path.startsWith('/commercial/sales/pdv/customers/'))body=customer;
    else if(path==='/commercial/sales/pdv'&&request.method()==='POST'){attempts.push(request.postDataJSON());if(attempts.length===1)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Falha simulada. Os dados foram preservados.'})});body={id:'44444444-4444-4444-8444-444444444444',sale_number:123,total:'20.00',customer_name_snapshot:customer.name,charges:[charge]};}
    else if(path.endsWith('/charges'))body=[charge];
    else if(path.endsWith('/regenerate')){regenerations++;charge={...charge,id:'55555555-5555-4555-8555-555555555555',status:'issued',pix_expires_at:new Date(Date.now()+300000).toISOString(),pix_expired_at:null};body={charges:[charge]};}
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
   });
   await page.goto(base+'/comercial/vendas');await page.getByRole('button',{name:'+ Nova venda',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Nova venda',exact:true});await dialog.getByRole('button',{name:'+ Item manual'}).click();await dialog.getByLabel('Descrição',{exact:true}).fill('Produto preservado');await dialog.getByLabel('Preço',{exact:true}).fill('2000');await dialog.getByLabel('Pesquisar cliente',{exact:true}).fill('Cliente');await dialog.getByRole('button',{name:customer.name,exact:true}).click();await dialog.getByRole('button',{name:'Adicionar forma de pagamento'}).click();
   const row=dialog.locator('.pdv-payment').first();
   for(const type of ['cash','pix','pix_dynamic','debit_card','credit_card','bank_slip']){
    await row.locator('select').first().selectOption(type);
    assert.equal(await row.getByLabel('Data do pagamento',{exact:true}).count(),['cash','pix','debit_card','credit_card'].includes(type)?1:0);
    assert.equal(await row.getByLabel('Parcelas',{exact:true}).count(),['credit_card','bank_slip'].includes(type)?1:0);
    assert.equal(await row.getByLabel('Primeiro vencimento',{exact:true}).count(),type==='bank_slip'?1:0);
    assert.equal(await row.getByLabel('Instituição financeira',{exact:true}).count(),0);
    if(type==='bank_slip'){await row.getByLabel('Parcelas',{exact:true}).fill('2');assert.equal(await row.getByLabel(/Parcela \d · Vencimento/).count(),2);}
    const dimensions=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth}));assert.ok(dimensions.width<=dimensions.viewport);
    results.push({engine:name,scenario:'campos '+type,passed:true});
   }
   await row.getByLabel('Forma',{exact:true}).selectOption('cash');await dialog.getByRole('button',{name:'Adicionar forma de pagamento'}).click();await row.getByLabel('Valor',{exact:true}).fill('1000');const second=dialog.locator('.pdv-payment').nth(1);await second.getByLabel('Valor',{exact:true}).fill('1000');await dialog.getByText(/Restante a distribuir:.*0,00/).waitFor();await second.getByRole('button',{name:'Remover',exact:true}).click();results.push({engine:name,scenario:'pagamento misto com saldo',passed:true});
   await row.getByLabel('Forma',{exact:true}).selectOption('pix_dynamic');await dialog.getByRole('button',{name:'Finalizar venda',exact:true}).click();await dialog.getByRole('alert').filter({hasText:'Falha simulada. Os dados foram preservados.'}).waitFor();assert.equal(await dialog.getByLabel('Descrição',{exact:true}).inputValue(),'Produto preservado');await dialog.getByRole('button',{name:'Finalizar venda',exact:true}).click();assert.equal(attempts[0].request_id,attempts[1].request_id);const pix=page.getByRole('dialog',{name:'Pagamento por Pix',exact:true});await pix.waitFor();await pix.getByAltText('QR Code Pix da venda').waitFor();assert.match(await pix.getByRole('timer').textContent(),/Validade: 0[45]:/);results.push({engine:name,scenario:'falha preserva dados e Pix abre com prazo',passed:true});
   charge={...charge,status:'cancel_pending',pix_expires_at:new Date(Date.now()-1000).toISOString()};await pix.getByText(/Conferindo pagamento e cancelamento/).waitFor();assert.equal(await pix.getByAltText('QR Code Pix da venda').count(),0);assert.equal(await pix.getByRole('button',{name:'Gerar novo Pix'}).count(),0);
   charge={...charge,status:'cancelled',pix_expired_at:new Date().toISOString()};await pix.getByRole('button',{name:'Gerar novo Pix'}).click();await pix.getByAltText('QR Code Pix da venda').waitFor();assert.equal(regenerations,1);charge={...charge,status:'received'};await pix.getByText('Pagamento recebido e confirmado pela instituição.').waitFor();assert.equal(await pix.getByAltText('QR Code Pix da venda').count(),0);results.push({engine:name,scenario:'expiração, bloqueio, regeneração e confirmação Pix',passed:true});await pix.getByRole('button',{name:'Fechar Pix'}).click();
   await page.goto(base+'/comercial/orcamentos/novo');const quote=page.locator('.commercial-quote-form__payment').first();await quote.getByLabel('Forma',{exact:true}).selectOption('bank_slip');await quote.getByLabel('Primeiro vencimento',{exact:true}).waitFor();await quote.getByLabel('Forma',{exact:true}).selectOption('pix_dynamic');assert.equal(await quote.getByLabel('Primeiro vencimento',{exact:true}).count(),0);assert.equal(await quote.getByLabel('Parcelas',{exact:true}).count(),0);results.push({engine:name,scenario:'mesmos campos no orçamento',passed:true});assert.deepEqual(errors,[]);await context.close();
  }finally{await browser.close()}
 }
 await fs.mkdir('reports/seller-payments-2026-12-17',{recursive:true});await fs.writeFile('reports/seller-payments-2026-12-17/ui-tests.json',JSON.stringify(results,null,2)+'\n');console.log('PASS: '+results.length+' cenários direcionados, APIs e cobranças simuladas.');
}finally{await new Promise(r=>server.httpServer.close(r))}
