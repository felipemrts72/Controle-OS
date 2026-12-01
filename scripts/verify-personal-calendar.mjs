import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { localDay, addDays } from '../shared/calendar.js';

const adminUrl = new URL(process.env.CALENDAR_QA_DATABASE_URL);
assert.ok(['127.0.0.1', 'localhost'].includes(adminUrl.hostname));
const name = 'qa_calendar_' + randomUUID().replaceAll('-', '');
const admin = new pg.Client({ connectionString: adminUrl.href });
await admin.connect();
await admin.query('CREATE DATABASE ' + name);
adminUrl.pathname = '/' + name;
process.env.DATABASE_URL = adminUrl.href;
process.env.JWT_SECRET = randomUUID();
const { pool, transaction } = await import('../backend/src/database/pool.js');
const { calendarRoutes } = await import('../backend/src/routes/calendarRoutes.js');
const { processNext } = await import('../backend/src/services/calendarReminders.js');
const { errorMiddleware } = await import('../backend/src/middlewares/errorMiddleware.js');
let server, browser;
try {
  await pool.query(
    (await fs.readFile('database/schema.sql', 'utf8')).split('CREATE TABLE IF NOT EXISTS sectors')[0],
  );
  await pool.query(await fs.readFile('database/migrations/20261130_personal_calendar.sql', 'utf8'));
  await pool.query(await fs.readFile('database/migrations/20261023_holiday_rules.sql', 'utf8'));
  const users = (
    await pool.query(
      "INSERT INTO users(name,username,password_hash,role) VALUES('Teste pessoal','qa','fake','viewer'),('Administrador fictício','admin','fake','admin') RETURNING *",
    )
  ).rows;
  const tokens = users.map((u) => jwt.sign({ id: u.id }, process.env.JWT_SECRET));
  const app = express();
  app.use(express.json());
  app.use('/api/calendar', calendarRoutes);
  app.use(errorMiddleware);
  app.get('/api/auth/me', (r, res) => res.json({ user: users[0] }));
  app.get('/qa', (r, res) =>
    res
      .type('html')
      .send(
        '<script>localStorage.setItem("token",' +
          JSON.stringify(tokens[0]) +
          ');localStorage.setItem("user",' +
          JSON.stringify(JSON.stringify(users[0])) +
          ');location.replace("/calendario")</script>',
      ),
  );
  const buildDir = process.env.CALENDAR_QA_BUILD || 'dist';
  app.use(express.static(buildDir));
  app.get('*', (r, res) => res.sendFile(path.resolve(buildDir, 'index.html')));
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  async function req(endpoint, method = 'GET', body, user = 0, status = 200) {
    const response = await fetch(origin + '/api/calendar' + endpoint, {
      method,
      headers: { Authorization: 'Bearer ' + (tokens[user] || ''), 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, status, method + ' ' + endpoint + ' ' + JSON.stringify(data));
    return data;
  }
  const { categories } = await req('/settings');
  assert.equal(categories.length, 10);
  const preview = (date, rule, user = 0, status = 200) =>
    req('/repetition-preview', 'POST', { date, rule }, user, status);
  const monthly = { unit: 'month', interval: 1, business: 'before' };
  const sample = await preview('2026-12-16', monthly);
  assert.equal(sample.length, 6);
  assert.deepEqual(sample[1], {
    original: '2027-01-16',
    date: '2027-01-15',
    reason: 'antecipado por cair no sábado',
  });
  assert.equal(
    (await preview('2026-12-25', { unit: 'day', interval: 1, count: 1, business: 'after' }))[0].date,
    '2026-12-28',
  );
  assert.deepEqual(
    (await preview('2028-02-01', { unit: 'month', interval: 1, monthdays: [5, 20, -1], count: 3 })).map(
      (d) => d.date,
    ),
    ['2028-02-05', '2028-02-20', '2028-02-29'],
  );
  await preview('2026-12-16', { unit: 'week', interval: 0 }, 0, 400);
  await preview('2026-12-16', monthly, 3, 401);
  await req('/settings', 'GET', null, 3, 401);
  await req('/settings', 'PATCH', { zone: 'America/Cuiaba', view: 'Agenda' });
  assert.equal((await req('/settings')).preferences.view, 'Agenda');
  assert.equal((await req('/settings', 'GET', null, 1)).preferences.view, 'Mensal');
  await req('/events', 'POST', { title: 'Inválido', date: '2030-02-30' }, 0, 400);
  await req('/events', 'POST', { title: 'Inválido', date: '2030-02-05', category: categories[0].id }, 1, 400);
  const event = {
    title: 'Conferir estoque',
    date: '2030-03-04',
    type: 'Tarefa',
    time: '09:00',
    rule: { unit: 'week', interval: 1, weekdays: [1, 3, 5] },
    reminders: [15, 0],
    category: categories[0].id,
  };
  const { id } = await req('/events', 'POST', event);
  const target = '/events/' + id + '?original=2030-03-04';
  await req(target, 'GET', null, 1, 404);
  await req(target, 'DELETE', null, 1, 404);
  await req(target, 'PATCH', { done: true });
  assert.ok((await req(target)).completedAt);
  await req(target, 'PATCH', { done: false });
  assert.equal((await req(target)).completedAt, null);
  await req('/events/' + id + '?original=2030-03-06', 'PUT', { ...event, date: '2030-03-07', rule: null });
  await pool.query("UPDATE calendar_accounts SET processed_until='2030-03-04T03:59:00Z'");
  await pool.query("UPDATE calendar_series SET created_at='2030-03-01T00:00:00Z'");
  const tick = () => transaction((db) => processNext(db, new Date('2030-03-04T13:01:00Z')));
  await Promise.all([tick(), tick(), tick()]);
  const inbox = await req('/notifications');
  assert.deepEqual(inbox.items.map((n) => n.reason).sort(), ['reminder:0', 'reminder:15', 'today']);
  await pool.query("UPDATE calendar_accounts SET processed_until='2030-03-04T03:59:00Z'");
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      "import {transaction,pool} from './backend/src/database/pool.js';import {processNext} from './backend/src/services/calendarReminders.js';await transaction(db=>processNext(db,new Date('2030-03-04T13:01:00Z')));await pool.end();",
    ],
    { env: process.env },
  );
  await tick();
  assert.equal((await req('/notifications')).items.length, 3);
  const currentTime = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Cuiaba',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date());
  await req('/settings', 'PATCH', {
    quietStart: currentTime,
    quietEnd: currentTime === '23:59' ? '23:58' : '23:59',
  });
  assert.equal((await req('/notifications/pulse', 'POST', {})).items.length, 0);
  await req('/settings', 'PATCH', { quietStart: '', quietEnd: '' });
  const pulses = await Promise.all([
    req('/notifications/pulse', 'POST', {}),
    req('/notifications/pulse', 'POST', {}),
  ]);
  assert.equal(
    pulses.reduce((s, p) => s + p.items.length, 0),
    3,
  );
  const note = '/notifications/' + inbox.items[0].id;
  await req(note, 'PATCH', { action: 'read' }, 1, 404);
  await req(note, 'PATCH', { action: 'read' });
  assert.equal((await req(target)).completedAt, null);
  await req(note, 'PATCH', { action: 'snooze', until: new Date(Date.now() + 60000).toISOString() });
  await pool.query("UPDATE calendar_notifications SET snooze_until=now()-interval '1 minute' WHERE id=$1", [
    inbox.items[0].id,
  ]);
  assert.equal((await req('/notifications/pulse', 'POST', {})).items.length, 1);
  await req(note, 'PATCH', { action: 'complete' });
  assert.ok((await req(target)).completedAt);
  await req('/events/' + id + '?original=2030-03-08&scope=future', 'PUT', {
    ...event,
    title: 'Rotina revisada',
    date: '2030-03-08',
  });
  const results = await req('/events?from=2030-03-01&to=2030-03-15');
  assert.ok(results.find((i) => i.original === '2030-03-04').completedAt);
  assert.equal(results.find((i) => i.original === '2030-03-06').date, '2030-03-07');
  assert.equal(results.filter((i) => i.date === '2030-03-08').length, 1);
  const replacement = results.find((i) => i.date === '2030-03-08');
  await req('/events/' + replacement.seriesId + '?original=2030-03-08', 'PATCH', { done: true });
  await req('/events/' + replacement.seriesId + '?original=2030-03-08&scope=all', 'PUT', {
    ...replacement,
    date: '2030-03-09',
    endDate: '2030-03-09',
    rule: { unit: 'week', interval: 1 },
  });
  const shifted = await req('/events?from=2030-03-08&to=2030-03-16');
  assert.ok(shifted.find((i) => i.original === '2030-03-08').completedAt);
  assert.ok(!shifted.some((i) => i.date === '2030-03-09' && !i.completedAt));
  await req(target + '&scope=all', 'DELETE');
  assert.equal((await req('/notifications')).items.length, 3);
  await req('/events', 'POST', { title: 'Pendência antiga', type: 'Tarefa', date: '2020-01-01' });
  assert.ok((await req('/summary?filter=Atrasadas')).items.some((i) => i.title === 'Pendência antiga'));
  assert.equal((await req('/summary?filter=Atrasadas', 'GET', null, 1)).counts.Atrasadas, 0);
  console.log(
    'PASS API: isolamento, preferências, séries, exceções, conclusão, retomada do cursor, concorrência, leitura e adiamento.',
  );
  if (process.env.PLAYWRIGHT_MODULE) {
    const { chromium, webkit } = await import(process.env.PLAYWRIGHT_MODULE);
    browser = process.env.CALENDAR_QA_WEBKIT
      ? await webkit.launch({ headless: true })
      : await chromium.launch({ channel: 'msedge', headless: true });
    const today = localDay('America/Cuiaba');
    const meeting = await req('/events', 'POST', {
      title: 'Reunião de planejamento',
      date: today,
      time: '10:00',
      endTime: '11:30',
      category: categories[1].id,
    });
    await req('/events', 'POST', {
      title: 'Revisar proposta',
      date: today,
      type: 'Tarefa',
      priority: 'Alta',
    });
    await req('/events', 'POST', { title: 'Visita técnica', date: addDays(today, 1), time: '14:00' });
    const dir = process.env.CALENDAR_QA_IMAGES;
    await fs.mkdir(dir, { recursive: true });
    for (const width of [1440, 768, 390]) {
      const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 1000 } });
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(origin + '/qa');
      await page.getByRole('button', { name: 'Novo evento', exact: true }).waitFor();
      for (const theme of ['light', 'dark']) {
        await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
        const shot = async (label) => {
          assert.ok(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            label + ' overflow ' + width,
          );
          await page.screenshot({ path: path.join(dir, width + '-' + theme + '-' + label + '.png') });
        };
        await pool.query(
          `INSERT INTO calendar_notifications(owner_id,series_id,original,reason,scheduled,snapshot)
          SELECT owner_id,id,starts,'reminder:5',starts::timestamptz,payload FROM calendar_series WHERE id=$1
          ON CONFLICT(owner_id,series_id,original,reason,scheduled) DO UPDATE SET presented_at=NULL,read_at=NULL`,
          [meeting.id],
        );
        await page.evaluate(() => window.dispatchEvent(new Event('calendar-inbox')));
        await page.locator('.calendar-toast').waitFor();
        await shot('toast');
        await page.getByRole('button', { name: 'Fechar aviso' }).click();
        for (const view of ['Mensal', 'Semanal', 'Diária', 'Agenda']) {
          await page.getByRole('button', { name: view, exact: true }).click();
          await page.locator('.cal-main[aria-busy="false"]').waitFor();
          await shot(view);
        }
        await page.getByRole('button', { name: 'Novo evento', exact: true }).click();
        await shot('rapido');
        await page.getByText('Mais detalhes', { exact: true }).click();
        await page.locator('.cal-rule select').first().selectOption('custom');
        const dialog = page.locator('dialog[open]');
        const title = 'Repetição de teste ' + width + ' ' + theme;
        await dialog.getByPlaceholder('Nome do compromisso').fill(title);
        await dialog.getByLabel('Unidade').selectOption('month');
        await dialog.getByRole('button', { name: 'Último dia do mês', exact: true }).click();
        await dialog.locator('.cal-preview li').nth(5).waitFor();
        const before = await dialog.locator('.cal-preview ol').innerText();
        await dialog.getByText('Lembretes', { exact: true }).first().click();
        await dialog.getByLabel('Adicionar lembrete').selectOption('2880');
        await dialog.getByText('Aparência', { exact: true }).click();
        await dialog.getByRole('button', { name: 'Verde', exact: true }).click();
        await dialog.locator('.cal-editor-body').evaluate((el) => (el.scrollTop = 0));
        await shot('recorrencia');
        assert.equal(await dialog.getByLabel('Aplicar alteração a').count(), 0);
        await dialog.getByRole('button', { name: 'Salvar', exact: true }).click();
        await dialog.waitFor({ state: 'hidden' });
        await page.locator('.cal-main').getByRole('button', { name: new RegExp(title) }).first().click();
        await page.getByRole('button', { name: 'Editar', exact: true }).click();
        await dialog.getByLabel('Aplicar alteração a').selectOption('all');
        await dialog.locator('.cal-preview li').nth(5).waitFor();
        assert.equal(await dialog.locator('.cal-preview ol').innerText(), before);
        await dialog.getByText('Mais detalhes', { exact: true }).click();
        await shot('edicao');
        await dialog.getByText('Aparência', { exact: true }).click();
        assert.equal(
          await dialog.getByRole('button', { name: 'Verde', exact: true }).getAttribute('aria-pressed'),
          'true',
        );
        await dialog.getByRole('button', { name: 'Utilizar cor da categoria' }).click();
        await dialog.locator('summary').filter({ hasText: 'Lembretes' }).click();
        await dialog.getByRole('button', { name: /Remover lembrete: 2 dias antes/ }).waitFor();
        const footer = await dialog.locator('footer').boundingBox();
        assert.ok(footer.y >= 0 && footer.y + footer.height <= page.viewportSize().height + 1);
        await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click();
        await page.getByRole('button', { name: 'Configurações do calendário' }).click();
        await shot('preferencias');
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: /Notificações, / }).click();
        await page.locator('.cal-inbox article').first().waitFor();
        await shot('central');
        await page.getByRole('button', { name: 'Fechar notificações' }).click();
      }
      await page.getByPlaceholder('Buscar na agenda').fill('registro inexistente fictício');
      await page.getByText('Nenhum registro neste período.').waitFor();
      await page.getByPlaceholder('Buscar na agenda').fill('');
      await page.getByRole('button', { name: 'Novo evento', exact: true }).click();
      await page.getByPlaceholder('Nome do compromisso').fill('Teste de conexão');
      await page.route('**/api/calendar/events', (route) => route.abort());
      await page.getByRole('button', { name: 'Salvar', exact: true }).click();
      await page.locator('dialog [role=alert]').waitFor();
      await page.screenshot({ path: path.join(dir, width + '-falha.png') });
      await page.unroute('**/api/calendar/events');
      await page.getByRole('button', { name: 'Salvar', exact: true }).click();
      await page.locator('dialog').waitFor({ state: 'hidden' });
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log(
      'PASS UI: quatro modos, formulário, recorrência, preferências e central em seis combinações de tema e largura.',
    );
  }
} finally {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
  await pool.end();
  await admin.query('DROP DATABASE ' + name);
  await admin.end();
}
