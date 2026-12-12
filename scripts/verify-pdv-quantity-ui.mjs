import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import jwt from 'jsonwebtoken';
import {createServer} from 'vite';
import {app} from '../backend/src/app.js';
import {pool} from '../backend/src/database/pool.js';
import {buildAuthUser} from '../backend/src/services/permissionService.js';
const {chromium,webkit}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
let vite,server;
try{
 const admin=(await pool.query("SELECT u.*,r.slug role_slug FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug='admin' AND u.is_active AND u.approval_status='approved' LIMIT 1")).rows[0];
 const user=await buildAuthUser(admin),token=jwt.sign({id:user.id},process.env.JWT_SECRET||'dev-secret',{expiresIn:'10m'});
 vite=await createServer({server:{middlewareMode:true},define:{'import.meta.env.VITE_API_URL':JSON.stringify('/api')}});app.use(vite.middlewares);
 server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));
 for(const [engine,name,viewport]of [[chromium,'desktop',{width:1440,height:900}],[webkit,'ipad',{width:768,height:1024}],[webkit,'iphone',{width:390,height:844}]]){
  const browser=await engine.launch(name==='desktop'?{channel:'msedge',headless:true}:{headless:true});
  try{const context=await browser.newContext({viewport});const page=await context.newPage();await page.addInitScript(({token,user})=>{localStorage.setItem('token',token);localStorage.setItem('user',JSON.stringify(user));sessionStorage.removeItem('olimen-pdv-draft')},{token,user});
   await page.route('**/api/commercial/sales/pdv/products**',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{id:'p1',commercial_product_id:'00000000-0000-4000-8000-000000000003',name:'Martelo',code:'MAR',measurement_unit_code:'UN',reference_price:'180.00',unit_weight_kg:'1.250'}])}));
   await page.goto('http://127.0.0.1:'+server.address().port+'/comercial/vendas');await page.getByRole('button',{name:'+ Nova venda'}).click();const dialog=page.getByRole('dialog',{name:'Nova venda'});await dialog.getByPlaceholder('Digite e pressione Enter para incluir o primeiro resultado').fill('martelo');await dialog.getByRole('button',{name:/MAR · Martelo/}).click();
   await dialog.getByRole('button',{name:'Aumentar quantidade'}).click();assert.equal(await dialog.getByLabel('Qtd. (UN)').inputValue(),'2');await dialog.getByRole('button',{name:'Adicionar forma de pagamento'}).click();assert.equal(await dialog.getByLabel('Valor').inputValue(),'R$ 360,00');
   await dialog.getByRole('button',{name:'+ Item manual'}).click();assert.equal(await dialog.getByLabel('Descrição').count(),1);assert.equal(await dialog.getByLabel('Qtd. (UN)').count(),2);
   await dialog.getByRole('button',{name:'Remover Martelo'}).click();await dialog.getByLabel('Descrição').fill('Produto avulso');await dialog.getByLabel('Unidade').selectOption('KG');await dialog.getByLabel('Qtd. (KG)').fill('1,25');await dialog.getByLabel('Preço').fill('R$ 100,00');
   await dialog.getByLabel('Modalidade de entrega').selectOption('transportadora');await dialog.getByRole('button',{name:'+ Nova transportadora'}).click();await dialog.getByText('Nova transportadora').waitFor();await dialog.getByLabel('Nome ou razão social *').fill('Transportadora Visual');await dialog.getByLabel('E-mail').fill('visual@example.com');
   await page.screenshot({path:`tmp/pdv-smoke/${name}-quantity.png`});
   await page.route('**/api/commercial/catalog/operational-products**',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{id:'00000000-0000-4000-8000-000000000004',name:'Produto Operacional Teste',internal_code:'OP-42',measurement_unit_code:'UN',type:'resale',is_active:true}])}));
   await page.goto('http://127.0.0.1:'+server.address().port+'/comercial/catalogo/novo');const operational=page.getByRole('combobox',{name:''}).filter({has:page.getByPlaceholder('Pesquise nome ou código interno')});
   await page.getByPlaceholder('Pesquise nome ou código interno').fill('OP-42');await page.getByRole('option',{name:/OP-42/}).waitFor();await page.getByPlaceholder('Pesquise nome ou código interno').press('Enter');await page.getByText('Vinculado:').waitFor();
   console.log(name+' passed');await context.close();
  }finally{await browser.close()}
 }
}finally{if(server)await new Promise(resolve=>server.close(resolve));if(vite)await vite.close();await pool.end()}
