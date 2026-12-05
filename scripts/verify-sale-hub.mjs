import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomUUID, randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import dotenv from 'dotenv';
import jwt from 'jsonwebtoken';
import express from 'express';
const privateFixture = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-sales-files-'));
process.env.VACATION_DOCUMENT_DIR = privateFixture;
const source = new URL(dotenv.parse(fs.readFileSync('.env')).DATABASE_URL);
assert.ok(['localhost', '127.0.0.1'].includes(source.hostname));
const databaseName = `qa_sales_hub_${randomBytes(5).toString('hex')}`;
const adminUrl = new URL(source);
adminUrl.hostname = '127.0.0.1';
adminUrl.pathname = '/postgres';
const testUrl = new URL(adminUrl);
testUrl.pathname = `/${databaseName}`;
const admin = new pg.Client({ connectionString: adminUrl.toString() });
let db, appPool, server, browser;
const node = (parent, name, extra = {}) => ({
  key: randomUUID(),
  parent_key: parent,
  new_product: { name, type: 'manufactured' },
  quantity: '1',
  unit_code: 'UN',
  ...extra,
});
try {
  await admin.connect();
  await admin.query(`CREATE DATABASE ${databaseName}`);
  db = new pg.Pool({ connectionString: testUrl.toString() });
  const schema = execFileSync(
    (process.env.PG_BIN || 'C:/Program Files/PostgreSQL/18/bin') + '/pg_dump.exe',
    [
      '-h',
      '127.0.0.1',
      '-p',
      source.port || '5432',
      '-U',
      decodeURIComponent(source.username),
      '-d',
      decodeURIComponent(source.pathname.slice(1)),
      '--schema-only',
      '--no-owner',
      '--no-privileges',
    ],
    {
      env: { ...process.env, PGPASSWORD: decodeURIComponent(source.password) },
      encoding: 'utf8',
      maxBuffer: 32e6,
    },
  ).replace(/^\\.*$/gm, '');
  await db.query(schema);
  await db.query('SET search_path TO public');
  await db.query(
    "INSERT INTO product_types(code,name,is_active) VALUES('manufactured','Fabricado',true),('resale','Peça comprada',true),('material_prima','Matéria-prima',true)",
  );
  await db.query(
    "INSERT INTO measurement_units(code,name,symbol,is_active) VALUES('UN','Unidade','un',true),('KG','Quilograma','kg',true)",
  );
  const user = (
    await db.query(
      "INSERT INTO users(name,username,password_hash,role) VALUES('Administrador fictício','admin','unused','admin') RETURNING *",
    )
  ).rows[0];
  const viewer = (
    await db.query(
      "INSERT INTO users(name,username,password_hash,role) VALUES('Sem permissão','qa_viewer','unused','viewer') RETURNING *",
    )
  ).rows[0];
  const sectorA = (
    await db.query("INSERT INTO sectors(name,slug) VALUES('Usinagem QA','usinagem') RETURNING id")
  ).rows[0].id;
  const sectorB = (await db.query("INSERT INTO sectors(name,slug) VALUES('Compras','compras') RETURNING id"))
    .rows[0].id;
  process.env.DATABASE_URL = testUrl.toString();
  process.env.JWT_SECRET = randomBytes(24).toString('hex');
  if(!(await db.query("SELECT to_regclass('finance_payables') v")).rows[0].v)await db.query(fs.readFileSync('database/migrations/20261206_finance_v1.sql','utf8'));
  const { pool, transaction } = await import('../backend/src/database/pool.js');
  appPool = pool;
  const { buildAuthUser } = await import('../backend/src/services/permissionService.js');
  const actor = await buildAuthUser(user);
  const { saveProductTree } = await import('../backend/src/services/productTreeService.js');
  const { manufacturingTemplate } = await import('../backend/src/services/quoteManufacturingService.js');
  const { createCommercialQuote, changeCommercialQuoteStatus, searchCommercialQuoteProducts } = await import(
    '../backend/src/services/commercialQuoteService.js'
  );

  const planRoot = node(null, 'Equipamento de teste', { sector_id: sectorA }),
    part = node(planRoot.key, 'Componente de teste', { sector_id: sectorB });
  const product = await saveProductTree(
    null,
    { request_id: randomUUID(), version: 0, nodes: [planRoot, part] },
    actor,
  );
  await db.query('UPDATE products SET default_volume_quantity=2,default_total_weight_kg=10 WHERE id=$1', [
    product.product_id,
  ]);
  const commercial=(await db.query('INSERT INTO commercial_products(name,commercial_code,operational_product_id) VALUES($1,$2,$3) RETURNING id',['Equipamento comercial QA','QA-001',product.product_id])).rows[0];
  const catalog=(await db.query('INSERT INTO product_catalogs(commercial_product_id,reference_price) VALUES($1,50000) RETURNING id',[commercial.id])).rows[0];
  const version=(await db.query("INSERT INTO product_catalog_versions(product_catalog_id,version_number,status,commercial_title,published_at) VALUES($1,1,'published','Equipamento comercial QA',now()) RETURNING id",[catalog.id])).rows[0];
  await db.query('UPDATE product_catalogs SET active_version_id=$2 WHERE id=$1',[catalog.id,version.id]);
  const commercialResults=await searchCommercialQuoteProducts('Equipamento',actor);
  assert.ok(commercialResults.length>0&&commercialResults.every(x=>x.origin_type==='commercial'&&x.commercial_product_id));
  assert.ok(!commercialResults.some(x=>x.product_id));
  const plan = await transaction((c) => manufacturingTemplate(c, { product_id: product.product_id }));
  async function sell(name, manufacture, payments = [], delivery={mode:"transportadora",city:"Teste",state:"MT",address:"Rua QA"},quantity="1") {
    const q = await createCommercialQuote(
      {
        customer_name: name,
        quote_date: '2026-12-01',
        manufacturing_enabled: manufacture,
        promised_date: manufacture ? '2031-05-12' : null,
        items: [
          { commercial_product_id: commercial.id, quantity, unit_price: '50000', manufacturing_plan: plan },
        ],
        payment_methods: payments,
      },
      actor,
    );
    return (
      await changeCommercialQuoteStatus(q.id, 'approved', actor, {
        manufacture,
        confirmed: true,deliveryReviewed:true,delivery,
        expected_updated_at: q.updated_at,
      })
    ).sale;
  }
  if(!(await db.query("SELECT to_regclass('sale_changes') v")).rows[0].v && (await db.query("SELECT to_regclass('sale_hub') v")).rows[0].v)await db.query(fs.readFileSync('database/migrations/20261204_sale_revisions.sql','utf8'));
  if(!(await db.query("SELECT to_regclass('sale_fulfillments') v")).rows[0].v)await db.query(fs.readFileSync('database/migrations/20261205_delivery_pickup.sql','utf8'));
  const old = await sell('Oficina Aurora QA', false, [
    { method_type: 'cash', calculation_type: 'percentage', percentage: '100', installment_count: 1 },
  ]);
  await db.query("UPDATE commercial_sales SET payment_methods_snapshot='[]' WHERE id=$1", [old.id]);
  if (!(await db.query("SELECT to_regclass('sale_hub') v")).rows[0].v)
    await db.query(fs.readFileSync('database/migrations/20261203_sale_management.sql', 'utf8'));
  else await db.query('INSERT INTO sale_ledger_start VALUES(true,now())');
  if(!(await db.query("SELECT to_regclass('sale_changes') v")).rows[0].v)await db.query(fs.readFileSync('database/migrations/20261204_sale_revisions.sql','utf8'));
  const sale = await sell('Metalúrgica Horizonte QA', true, [
    {
      method_type: 'pix',
      calculation_type: 'percentage',
      percentage: '100',
      installment_count: 2,
      first_due_date: '2025-11-01',
    },
  ]);
  const { commercialSaleRoutes } = await import('../backend/src/routes/commercialSaleRoutes.js');
  const { errorMiddleware } = await import('../backend/src/middlewares/errorMiddleware.js');
  const app = express();
  app.use(express.json());
  app.use('/api/finance',(await import('../backend/src/routes/financeRoutes.js')).financeRoutes);
  app.use('/api/finance-webhooks',(await import('../backend/src/routes/financeBankRoutes.js')).financeWebhookRoutes);
  app.use('/api/commercial/sales', commercialSaleRoutes);
  app.use('/api/shipping',(await import('../backend/src/routes/shippingRoutes.js')).shippingRoutes);
  app.use('/api/calendar', (await import('../backend/src/routes/calendarRoutes.js')).calendarRoutes);
  app.use(
    '/api/commercial/quotes',
    (await import('../backend/src/routes/commercialQuoteRoutes.js')).commercialQuoteRoutes,
  );
  app.post('/api/auth/login', (_req, res) => res.json({ user: actor, token }));
  app.use(errorMiddleware);
  const token = jwt.sign({ id: user.id }, process.env.JWT_SECRET);
  const role = (await db.query("INSERT INTO roles(name,slug) VALUES('Leitura QA','leitura-qa') RETURNING id"))
    .rows[0];
  const perm = (
    await db.query(
      "INSERT INTO permissions(code,name,group_name) VALUES('commercial.sales.view','Vendas','Comercial') RETURNING id",
    )
  ).rows[0];
  await db.query('INSERT INTO role_permissions(role_id,permission_id) VALUES($1,$2)', [role.id, perm.id]);
  await db.query('UPDATE users SET role_id=$2 WHERE id=$1', [viewer.id, role.id]);
  const restricted = jwt.sign({ id: viewer.id }, process.env.JWT_SECRET);
  app.get('/api/auth/me', (req, res) => res.json({ user: actor }));
  const build = process.env.SALES_QA_BUILD || 'tmp/sales-hub-build';
  app.use(express.static(build));
  app.get('*', (req, res) => res.sendFile('index.html', { root: build }));
  server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  async function req(path, method = 'GET', body, auth = token, status = 200, headers = {}) {
    const r = await fetch(base + '/api/commercial/sales/' + path, {
      method,
      headers: { Authorization: 'Bearer ' + auth, 'Content-Type': 'application/json', ...headers },
      body: Buffer.isBuffer(body) ? body : body && JSON.stringify(body),
    });
    const v = r.headers.get('content-type')?.includes('application/json') ? await r.json() : await r.text();
    assert.equal(r.status, status, method + ' ' + path + ' ' + JSON.stringify(v).slice(0, 450));
    return v;
  }
  const orig = await req(old.id + '/header');
  assert.equal(orig.tracked, false);
  assert.equal(orig.balance, null);
  assert.equal((await req(old.id + '/finance')).schedule[0].description, 'À vista');
  assert.equal((await req('hub?search=Horizonte')).rows.length, 1);
  assert.equal((await req('hub?search=Equipamento')).rows.length, 2);
  assert.equal((await req('hub?financial=Em%20atraso')).rows.length, 1);
  const id = sale.id,
    head = () => req(id + '/header');
  assert.equal((await head()).tasks, 2);
  assert.equal((await req(id + '/purchases')).length, 1);
  assert.equal((await req(id + '/production')).tasks.filter((t) => t.dependencies).length, 1);
  assert.equal((await req(id + '/shipping')).volumes.length, 2);
  const shipping = (await req(id + '/shipping')).volumes;
  await db.query("UPDATE shipment_volumes SET label_status='shipped',shipped_at=now() WHERE id=$1", [
    shipping[0].id,
  ]);
  assert.equal((await head()).shipping, 'Parcialmente expedido');
  const firstTask = (await req(id + '/production')).tasks.find((t) => !t.dependencies);
  await db.query(
    "UPDATE internal_tasks SET status='ready',completed_quantity=quantity,completed_at=now() WHERE id=$1",
    [firstTask.id],
  );
  assert.equal((await head()).done, 1);
  assert.equal((await head()).financial, 'A receber');
  const receipt = {
    key: randomUUID(),
    amount: '15000',
    date: '2026-01-01',
    method: 'Pix',
    note: 'Parcial',
    distribute: true,
  };
  const post = (p, status) => req(id + '/receipts', 'POST', p, token, status);
  await Promise.all([post(receipt), post(receipt)]);
  assert.equal(Number((await head()).received), 15000);
  await post({ ...receipt, amount: '1000' }, 409);
  await post({ ...receipt, key: randomUUID(), amount: '60000' }, 400);
  await post({ ...receipt, key: randomUUID(), amount: '-1' }, 400);
  const second = { ...receipt, key: randomUUID(), amount: '10000' };
  await post(second);
  assert.equal(Number((await head()).balance), 25000);
  assert.equal((await head()).overdue, true);
  await req(id + '/receipts/' + second.key + '/reverse', 'POST', { reason: 'Correção fictícia' });
  assert.equal(Number((await head()).balance), 35000);
  await post({ ...receipt, key: randomUUID(), amount: '35000' });
  assert.equal((await head()).financial, 'Recebido integralmente');
  const pdf = Buffer.from('%PDF-1.4 QA %%EOF'),
    headers = { 'Content-Type': 'application/pdf', 'x-name': 'recibo.pdf', 'x-receipt': receipt.key };
  const doc = await req(id + '/documents', 'POST', pdf, token, 200, headers);
  await req(id + '/documents', 'POST', Buffer.from('inválido'), token, 400, headers);
  assert.equal(await req(id + '/documents/' + doc.id), pdf.toString());
  await req(id + '/notes', 'POST', { body: 'Observação interna QA' });
  assert.ok((await req(id + '/history')).some((e) => e.title === 'Recebimento estornado'));
  const hidden = await req(id + '/header', 'GET', null, restricted);
  assert.equal(hidden.total, undefined);
  assert.equal(hidden.tasks, undefined);
  await req(id + '/finance', 'GET', null, restricted, 403);
  await req(id + '/production', 'GET', null, restricted, 403);
  await req(id + '/documents/' + doc.id, 'GET', null, restricted, 404);
  assert.deepEqual(await req(id + '/documents', 'GET', null, restricted), []);
  assert.equal((await req('hub', 'GET', null, restricted)).stats.total, undefined);
  console.log(
    'PASS migração, vendas antigas, parcelas, filtros, recebimentos concorrentes, saldo, vencimentos, estorno, documentos, permissões, compras, produção e volumes.',
  );
  await (await import('./check-sale-revisions.mjs')).checkRevisions({db,sell,req,actor,token,restricted,product,plan,activeId:id});
  await (await import('./check-sale-delivery.mjs')).checkDelivery({db,sell,req,actor,token,restricted,base,transaction});
  await (await import('./check-finance-v1.mjs')).checkFinance({db,actor,transaction,req,token,restricted,base});
  if (process.env.PLAYWRIGHT_MODULE) {
    const { chromium, webkit } = await import(process.env.PLAYWRIGHT_MODULE);
    browser = process.env.SALES_WEBKIT ? await webkit.launch() : await chromium.launch({ channel: 'msedge' });
    const out = process.env.SALES_IMAGES;
    fs.mkdirSync(out, { recursive: true });
    for (const width of [1440, 1024, 768, 390]) {
      const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : width === 1024 ? 768 : 960 } });
      await page.addInitScript(
        ({ token, actor }) => {
          localStorage.setItem('token', token);
          localStorage.setItem('user', JSON.stringify(actor));
        },
        { token, actor },
      );
      const pulse = page.waitForResponse(
        (r) => r.url().includes('/calendar/notifications/pulse') && r.status() === 200,
      );
      await page.goto(base + '/');
      await pulse;
      await page.waitForURL('**/comercial/orcamentos');
      for (const theme of ['light', 'dark']) {
        await page.goto(base + '/comercial/vendas');
        await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
        await page.getByRole('link', { name: 'Abrir venda ' + sale.sale_number, exact: true }).waitFor();
        const shot = async (label) => {
          assert.ok(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
            label + ' overflow ' + width,
          );
          await page.screenshot({ path: out + '/' + width + '-' + theme + '-' + label + '.png' });
        };
        await shot('central');
        await page.goto(base+'/financeiro/pagar');await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.getByRole('heading',{name:'Contas a pagar'}).waitFor();await shot('financeiro-pagar');await page.getByRole('button',{name:'Nova conta a pagar'}).click();await shot('financeiro-formulario');
        await page.goto(base+'/financeiro/configuracoes');await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.getByRole('heading',{name:'Preferências financeiras'}).waitFor();await shot('financeiro-configuracoes');
        await page.goto(base+'/expedicao');await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
        await page.getByRole('button',{name:'Aguardando retirada',exact:true}).click();await page.getByText('Nenhum produto nesta situação.').waitFor();await page.getByRole('button',{name:'Todas',exact:true}).click();await page.locator('.delivery-queue article').first().waitFor();await page.locator('.delivery-queue').scrollIntoViewIfNeeded();await shot('entregas');
        await page.goto(base+'/comercial/vendas');await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
        await page.getByRole('link', { name: 'Abrir venda ' + sale.sale_number, exact: true }).click();
        for (const [name, test] of [
          ['Visão geral', 'Produtos vendidos'],
          ['Financeiro', 'Condições de pagamento'],
          ['Produção', 'Tarefas por setor'],
          ['Compras', 'As demandas exibem'],
          ['Expedição', 'Abrir expedição'],
          ['Documentos', 'recibo.pdf'],
          ['Histórico', 'Observação interna QA'],
        ]) {
          await page.getByLabel('Seções da venda').getByRole('button', { name, exact: true }).click();
          await page.locator('.sh-content').getByText(test, { exact: false }).first().waitFor();
          if(name==='Expedição')await page.getByLabel('Modalidade de entrega').waitFor();
          await shot(name.replace(' ', '-'));
        }
        await page.goto(base + '/comercial/vendas/' + old.id);
        await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
        await page.getByRole('button', { name: 'Registrar recebimento', exact: true }).click();
        await page.getByLabel('Valor recebido (R$)').fill('50.00');
        await shot('formulario');
        await page.getByRole('button',{name:'Editar condições de pagamento',exact:true}).click();
        const dialog=page.getByRole('dialog');
        await dialog.getByRole('button',{name:'Dividir saldo'}).click();
        await shot('renegociacao');
        await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();
        await page.locator('.sh-action-menu summary').click();
        await page.getByRole('button',{name:'Reverter para orçamento',exact:true}).click();
        await dialog.getByLabel('Motivo',{exact:true}).selectOption('Alteração do pedido');
        await shot('reversao');
        await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();
      }
      await page.close();
    }
    const guest = await browser.newPage();
    await guest.goto(base + '/comercial/vendas/' + id + '?aba=history');
    await guest.waitForURL('**/entrar');
    await guest.getByLabel('Usuário').fill('admin');
    await guest.getByLabel('Senha').fill('QA');
    await guest.getByRole('button', { name: 'Entrar' }).click();
    await guest.waitForURL('**/comercial/vendas/' + id + '?aba=history');
    await guest.close();
    console.log('PASS início em Orçamentos, sete abas e responsividade nos dois temas.');
  }
} finally {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
  await appPool?.end();
  await db?.end();
  await admin.query('DROP DATABASE IF EXISTS ' + databaseName);
  await admin.end();
  fs.rmSync(privateFixture, { recursive: true, force: true });
}
