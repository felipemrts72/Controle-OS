import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { preview } from 'vite';
const {chromium,webkit}=await import(process.env.PLAYWRIGHT_MODULE||'file:///C:/Users/Win%2010/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const user={id:'reference-visual',username:'admin',name:'Administrador fictício',is_super_admin:true,permissions:[]};
const refs=[{id:'11111111-1111-4111-8111-111111111111',name:'Moinho fictício H-6',internal_code:'H-6'},{id:'22222222-2222-4222-8222-222222222222',name:'Moinho fictício H-3.5',internal_code:'H-3.5'}];
const productId='33333333-3333-4333-8333-333333333333';
const units=[{code:'UN',name:'Unidade',is_active:true,is_fractional:false,commercial_precision:0,industrial_precision:6}];
const server=await preview({preview:{host:'127.0.0.1',port:0}}),base='http://127.0.0.1:'+server.httpServer.address().port;
const directory='tmp/product-references-visual';await fs.mkdir(directory,{recursive:true});const results=[];
async function layout(page,entry){const size=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth}));assert.ok(size.width<=size.viewport,JSON.stringify({...entry,...size}));results.push({...entry,overflow:false});if(await page.locator('.product-references').count())await page.locator('.product-references').screenshot({path:directory+'/'+Object.values(entry).join('-')+'-references.png'});await page.screenshot({path:directory+'/'+Object.values(entry).join('-')+'.png',fullPage:true});}
try {
  for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']]){
    const browser=await engine.launch(name==='chromium'?{channel:'msedge',headless:true}:{headless:true});
    try {for(const [device,viewport] of [['desktop',{width:1366,height:900}],['ipad',{width:768,height:1024}],['iphone',{width:390,height:844}]]){
      const context=await browser.newContext({viewport,isMobile:device!=='desktop'}),page=await context.newPage(),errors=[];
      let saved={commercial_product_id:productId,product_name:'Lateral superior fictícia',commercial_name:'Lateral superior fictícia',commercial_number:999,measurement_unit_code:'UN',is_active:true,is_reference:false,reference_revision:0,reference_links:[],versions:[],catalog_configured:false};
      let filterQuery;let operationalPayload;
      page.on('pageerror',error=>errors.push(error.message));
      await page.addInitScript(user=>{localStorage.setItem('token','mock-only');localStorage.setItem('user',JSON.stringify(user));},user);
      await page.route('**/api/**',async route=>{const req=route.request(),url=new URL(req.url()),path=url.pathname.replace('/api','');let data=[];
        if(path==='/auth/me')data={user};
        else if(path==='/measurement-units')data=units;
        else if(path==='/products/types')data=[{code:'manufactured',name:'Fabricado',is_active:true}];
        else if(path==='/products/tree/sectors'||path==='/sectors'||path==='/commercial/catalog/manufacturing-sectors')data=[{id:'sector',name:'Solda',is_active:true}];
        else if(path==='/products/reference-options'){const q=(url.searchParams.get('q')||'').replace(/[^a-z0-9]/gi,'').toLowerCase();data=refs.filter(ref=>(ref.name+ref.internal_code).replace(/[^a-z0-9]/gi,'').toLowerCase().includes(q));}
        else if(path==='/commercial/catalog'){filterQuery=Object.fromEntries(url.searchParams);data={items:[],pagination:{total_pages:1}};}
        else if(path==='/commercial/catalog/products/'+productId){if(req.method()==='PUT')saved={...saved,...req.postDataJSON(),reference_revision:productId+':1'};data=saved;}
        else if(path==='/products/tree'&&req.method()==='POST'){operationalPayload=req.postDataJSON();data={...operationalPayload,product_id:productId,version:1};}
        else if(path==='/products/'+productId)data={id:productId,name:'Produto operacional fictício',type:'manufactured',sector_id:'sector',measurement_unit_code:'UN',default_volume_quantity:1,default_total_weight_kg:1,is_active:true,...saved};
        else if(path==='/products/'+productId+'/tree')data={product_id:productId,version:1,nodes:[{key:productId,parent_key:null,product_id:productId,name:'Produto operacional fictício',unit_code:'UN',quantity:'1'}]};
        await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
      });
      for(const theme of ['light','dark']){
        await page.goto(base+'/comercial/catalogo');await page.getByRole('heading',{name:'Produtos comerciais / Catálogo',exact:true}).waitFor();
        await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
        const picker=page.getByRole('combobox',{name:'Produto de referência',exact:true});await picker.fill('H6');
        await page.getByRole('option',{name:/Moinho fictício H-6/}).click();await page.getByPlaceholder('Nome ou código comercial').fill('lateral superior');await Promise.all([page.waitForResponse(response=>response.url().includes('/api/commercial/catalog?')&&response.url().includes('reference=')),page.getByRole('button',{name:'Buscar',exact:true}).click()]);assert.equal(filterQuery.reference,refs[0].id);assert.equal(filterQuery.search,'lateral superior');
        await picker.focus();await page.getByRole('option',{name:'Produtos sem referência',exact:true}).click();await Promise.all([page.waitForResponse(response=>response.url().includes('reference=none')),page.getByRole('button',{name:'Buscar',exact:true}).click()]);assert.equal(filterQuery.reference,'none');
        await layout(page,{engine:name,device,theme,page:'catalog'});
        await page.goto(base+'/comercial/catalogo/'+productId);await page.getByRole('heading',{name:'Produtos de referência',exact:true}).waitFor();
        await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
        if(!saved.reference_links.length){
          await page.getByLabel('Utilizar como produto de referência',{exact:true}).check();
          for(const [index,query,quantity] of [[0,'H6','2'],[1,'H3,5','4']]){
            await page.getByRole('button',{name:'Adicionar referência',exact:true}).click();
            await page.getByRole('combobox',{name:'Produto de referência',exact:true}).nth(index).fill(query);
            await page.getByRole('option',{name:index===0?/Moinho fictício H-6/:/Moinho fictício H-3.5/}).click();
            await page.getByLabel('Quantidade padrão (UN)',{exact:true}).nth(index).fill(quantity);
          }
          await page.getByRole('button',{name:'Salvar ficha comercial',exact:true}).click();
          await page.getByText('Alterações salvas.',{exact:true}).waitFor();assert.equal(saved.reference_links.length,2);assert.equal(saved.is_reference,true);
          // Save again without reload: the shared revision must have been refreshed.
          await page.getByRole('button',{name:'Salvar ficha comercial',exact:true}).click();
          await page.reload();await page.getByRole('heading',{name:'Produtos de referência',exact:true}).waitFor();
          assert.equal(await page.getByLabel('Quantidade padrão (UN)',{exact:true}).nth(0).inputValue(),'2');
          await page.getByRole('button',{name:'Remover vínculo',exact:true}).nth(1).click();
          await page.getByRole('button',{name:'Salvar ficha comercial',exact:true}).click();await page.getByText('Alterações salvas.',{exact:true}).waitFor();assert.equal(saved.reference_links.length,1);
        }
        await layout(page,{engine:name,device,theme,page:'commercial-form'});
        await page.goto(base+'/produtos/'+productId);await page.getByText('Dados completos do cadastro',{exact:true}).click();await page.getByRole('heading',{name:'Produtos de referência',exact:true}).waitFor();await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
        assert.equal(await page.getByLabel('Quantidade padrão (UN)',{exact:true}).inputValue(),'2');await layout(page,{engine:name,device,theme,page:'operational-form'});
        await page.goto(base+'/produtos/novo');await page.getByRole('heading',{name:'Produtos de referência',exact:true}).waitFor();await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
        await page.getByLabel('Nome do produto principal',{exact:true}).fill('Equipamento novo fictício');await page.getByLabel(/^Tipo do produto principal/).selectOption('manufactured');await page.getByLabel(/^Unidade do produto principal/).selectOption('UN');
        await page.getByLabel('Utilizar como produto de referência',{exact:true}).check();await layout(page,{engine:name,device,theme,page:'operational-create'});
        await page.getByRole('button',{name:'Salvar árvore do produto',exact:true}).click();await page.waitForURL('**/produtos/'+productId);await page.getByText('Dados completos do cadastro',{exact:true}).waitFor();assert.equal(operationalPayload.product_references.is_reference,true);
      }
      assert.deepEqual(errors,[]);await context.close();
    }}finally{await browser.close();}
  }
  await fs.writeFile(directory+'/report.json',JSON.stringify(results,null,2));console.log(JSON.stringify({passed:results.length,engines:['chromium','webkit'],devices:['desktop','ipad','iphone'],themes:['light','dark'],mocked_only:true}));
}finally{await new Promise(resolve=>server.httpServer.close(resolve));}
