import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import jwt from 'jsonwebtoken';
import { pool } from '../backend/src/database/pool.js';
import { buildAuthUser } from '../backend/src/services/permissionService.js';
const { chromium } = await import('file:///C:/Users/Win%2010/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
let browser;
try {
  assert.equal(process.env.DOCUMENT_BENCH_PUBLIC, 'approved', 'Medição pública exige autorização.');
  const admin=(await pool.query("SELECT u.*,r.slug role_slug FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug='admin' AND u.is_active AND u.approval_status='approved' LIMIT 1")).rows[0];
  const user=await buildAuthUser(admin),token=jwt.sign({id:user.id},process.env.JWT_SECRET||'dev-secret',{expiresIn:'5m'});
  const quotes=(await pool.query('SELECT id FROM commercial_quotes WHERE internal_pdv=FALSE ORDER BY updated_at DESC LIMIT 3')).rows;
  browser=await chromium.launch({channel:'msedge',headless:true});
  const context=await browser.newContext({acceptDownloads:true}),page=await context.newPage(),results=[];
  // Read-only browser session: no accidental commercial or financial writes.
  await page.route('**/api/**',route=>['GET','HEAD','OPTIONS'].includes(route.request().method())?route.continue():route.abort());
  await page.addInitScript(({token,user})=>{
    localStorage.setItem('token',token);localStorage.setItem('user',JSON.stringify(user));
    window.documentMetrics={};
    document.addEventListener('click',e=>{
      const button=e.target.closest('button');if(!button||!(/Baixar PDF|Imprimir/.test(button.textContent)))return;
      window.documentMetrics={start:performance.now()};
      const observer=new MutationObserver(()=>{if(button.disabled){window.documentMetrics.feedback_ms=performance.now()-window.documentMetrics.start;observer.disconnect()}});
      observer.observe(button,{attributes:true,attributeFilter:['disabled']});
    },true);
    new MutationObserver(()=>{
      for(const frame of document.querySelectorAll('iframe[title="Impressão do documento comercial"]')){
        if(frame.dataset.measured)continue;frame.dataset.measured='true';
        frame.addEventListener('load',()=>{
          window.documentMetrics.iframe_loaded_ms=performance.now()-window.documentMetrics.start;
          // Capture readiness to open the dialog without sending anything to a printer.
          frame.contentWindow.print=()=>{window.documentMetrics.print_ready_ms=performance.now()-window.documentMetrics.start};
        });
      }
    }).observe(document,{childList:true,subtree:true});
  },{token,user});
  for(let index=0;index<quotes.length;index++){
    await page.goto('https://os.torneadorauniversal.com.br/comercial/orcamentos/'+quotes[index].id);
    const button=page.getByRole('button',{name:'Baixar PDF',exact:true});await button.waitFor();
    const started=performance.now(),downloadEvent=page.waitForEvent('download',{timeout:60000});await button.click();
    const download=await downloadEvent,download_ms=performance.now()-started;await download.cancel();
    const downloadMetrics=await page.evaluate(()=>window.documentMetrics);
    await page.getByRole('button',{name:'Imprimir',exact:true}).click();
    await page.waitForFunction(()=>window.documentMetrics.print_ready_ms>0,{},{timeout:60000});
    const printMetrics=await page.evaluate(()=>window.documentMetrics);
    results.push({sample:index+1,download_start_ms:Math.round(download_ms),download_feedback_ms:downloadMetrics.feedback_ms,print_feedback_ms:printMetrics.feedback_ms,print_iframe_loaded_ms:printMetrics.iframe_loaded_ms,print_ready_ms:printMetrics.print_ready_ms});
  }
  await fs.writeFile('reports/product-organization-2026-12-15/browser-performance.json',JSON.stringify({checked_at:new Date().toISOString(),engine:'Chromium Edge headless',dialog_intercepted:true,results},null,2)+'\n');
  console.log(JSON.stringify(results));
}finally{await browser?.close();await pool.end()}
