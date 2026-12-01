import ffmpeg from 'ffmpeg-static';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import express from 'express';
import { activeWindow, settingsError } from '../shared/tvPonto.js';
const dbUrl = new URL(process.env.TV_QA_DATABASE_URL || dotenv.parse(await readFile('.env')).DATABASE_URL);
assert.ok(['localhost', '127.0.0.1'].includes(dbUrl.hostname));
const dbName = 'qa_ponto_' + randomUUID().replaceAll('-', '');
dbUrl.pathname = '/postgres';
const admin = new pg.Client({ connectionString: dbUrl.href });
await admin.connect();
await admin.query('CREATE DATABASE ' + dbName);
dbUrl.pathname = '/' + dbName;
process.env.DATABASE_URL = dbUrl.href;
process.env.JWT_SECRET = randomUUID();
const { pool } = await import('../backend/src/database/pool.js');
let server, browser;
try {
  await pool.query(
    (await readFile('database/schema.sql', 'utf8')).split('CREATE TABLE IF NOT EXISTS sectors')[0],
  );
  await pool.query(
    "CREATE TABLE holiday_rules(active boolean,month int,day int,movable_rule text);CREATE TABLE company_settings(nome_fantasia text,razao_social text,singleton_key boolean);INSERT INTO company_settings VALUES('OliMen Gestão',NULL,true)",
  );
  await pool.query(await readFile('database/migrations/20261201_tv_ponto.sql', 'utf8'));
  await pool.query(await readFile('database/migrations/20261202_tv_ponto_custom.sql', 'utf8'));
  const { rows: users } = await pool.query(
    "INSERT INTO users(name,username,password_hash,role) VALUES('Gestor fictício','admin','fake','admin'),('TV fictícia','testetv','fake','viewer') RETURNING id,name,username,role",
  );
  const tokens = users.map((u) => jwt.sign({ id: u.id }, process.env.JWT_SECRET));
  const { projection, tvPontoRoutes } = await import('../backend/src/routes/tvPontoRoutes.js');
  const { errorMiddleware } = await import('../backend/src/middlewares/errorMiddleware.js');
  const app = express(),
    buildDir = path.resolve(process.env.TV_QA_BUILD || 'tmp/tv-ponto-v2-build');
  let simulate;
  app.use(express.json());
  app.use('/api/tv-ponto/display', (_req, res, next) => {
    if (simulate) {
      const send = res.json.bind(res);
      res.json = (data) => {
        const result = simulate(data);
        return result ? send(result) : res.status(503).send('Conexão indisponível');
      };
    }
    next();
  });
  app.use('/api/tv-ponto', tvPontoRoutes);
  app.use(errorMiddleware);
  app.get('/api/auth/me', (r, res) => res.json({ user: { ...users[0], is_super_admin: true } }));
  let refreshes = 0;
  app.get('/api/tv', (r, res) => {
    refreshes++;
    res.json(
      ['Usinagem', 'Montagem'].map((sector, i) => ({
        task_id: i,
        task_name: 'Demanda fictícia',
        quantity: 1,
        sector_name: sector,
        sector_slug: sector,
      })),
    );
  });
  app.get('/qa', (r, res) =>
    res
      .type('html')
      .send(
        '<script>localStorage.setItem("token",' +
          JSON.stringify(tokens[0]) +
          ');localStorage.setItem("user",' +
          JSON.stringify(JSON.stringify({ ...users[0], is_super_admin: true })) +
          ');location.replace("/tv")</script>',
      ),
  );
  const { wave } = await import('./tvPontoWave.js');
  app.get('/qa-empty', (r, res) => res.type('html').send('<body></body>'));
  app.get('/qa-tone.wav', async (r, res) =>
    res.type('audio/wav').send(Buffer.from(await wave(1, 25).arrayBuffer())),
  );
  app.use(express.static(buildDir));
  app.get('*', (r, res) => res.sendFile(path.join(buildDir, 'index.html')));
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  async function request(route, user = 0, body) {
    return fetch(base + '/api/tv-ponto/' + route, {
      method: body ? 'PUT' : 'GET',
      headers: { Authorization: 'Bearer ' + tokens[user], 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
  }
  let { settings, revision } = await (await request('settings')).json();
  assert.equal(settingsError(settings), '');
  assert.deepEqual(
    settings.periods.map((p) => [p.start, p.soundStart, p.soundEnd, p.end]),
    [
      ['07:25', '07:30', '07:35', '07:35'],
      ['10:55', '11:00', '11:05', '11:05'],
      ['12:55', '13:00', '13:05', '13:05'],
      ['17:35', '17:40', '17:45', '17:45'],
    ],
  );
  const raw = Buffer.from(await wave(3, 90).arrayBuffer());
  async function upload(data, filename, user = 0) {
    return fetch(base + '/api/tv-ponto/sounds?filename=' + filename + '&name=Som-' + filename, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + tokens[user], 'Content-Type': 'application/octet-stream' },
      body: data,
    });
  }
  assert.equal((await upload(Buffer.from('invalido'), 'bad.mp3')).status, 400);
  assert.equal((await upload(raw, 'privado.wav', 1)).status, 403);
  const uploaded = [];
  for (const format of ['wav', 'ogg', 'mp3']) {
    const bytes =
      format === 'wav'
        ? raw
        : execFileSync(ffmpeg, ['-v', 'error', '-i', 'pipe:0', '-f', format, 'pipe:1'], { input: raw });
    const response = await upload(bytes, 'teste.' + format);
    const sound = await response.json();
    assert.equal(response.status, 201, JSON.stringify(sound));
    assert.equal(sound.format, format);
    assert.ok(sound.duration > 2.8);
    assert.equal((await fetch(base + sound.url, { headers: { Range: 'bytes=0-43' } })).status, 206);
    assert.equal((await fetch(base + sound.url.split('?')[0])).status, 403);
    uploaded.push(sound);
  }
  assert.equal(settings.testDuration, 30);
  assert.equal(settings.interval, 60);
  assert.equal(settings.duration, 3);
  assert.equal((await request('settings', 1)).status, 403);
  assert.equal((await request('settings', 1, { revision, settings })).status, 403);
  assert.equal((await request('display', 1)).status, 200);
  const monday = '2026-11-30';
  const windows = await projection(pool, settings, 'America/Cuiaba', new Date(monday + 'T10:00:00Z'));
  for (const p of settings.periods) {
    const begin = Date.parse(monday + 'T' + p.start + ':00-04:00'),
      end = Date.parse(monday + 'T' + p.end + ':00-04:00');
    assert.equal(activeWindow(windows, begin - 1), undefined);
    assert.equal(activeWindow(windows, begin).id, p.id);
    assert.equal(activeWindow(windows, begin).soundStart - begin, 300000);
    assert.equal(activeWindow(windows, begin).soundEnd - end, 0);
    assert.equal(activeWindow(windows, end - 1).id, p.id);
    assert.equal(activeWindow(windows, end), undefined);
  }
  assert.equal(activeWindow(windows, Date.parse('2026-12-05T07:25:00-04:00')), undefined);
  const saturday = structuredClone(settings);
  saturday.periods[0].days = [6];
  const satWindows = await projection(pool, saturday, 'America/Cuiaba', new Date(monday + 'T10:00:00Z'));
  assert.equal(activeWindow(satWindows, Date.parse('2026-12-05T07:25:00-04:00')).id, 'entry');
  await pool.query('INSERT INTO holiday_rules VALUES(true,11,30,NULL)');
  assert.equal(
    activeWindow(
      await projection(pool, settings, 'America/Cuiaba', new Date(monday + 'T10:00:00Z')),
      windows[0].start,
    ),
    undefined,
  );
  const invalid = structuredClone(settings);
  invalid.periods[1].start = '07:21';
  assert.equal((await request('settings', 0, { revision, settings: invalid })).status, 400);
  settings = { ...settings, holidays: true, interval: 5 };
  const updated = await (await request('settings', 0, { revision, settings })).json();
  assert.equal(updated.revision, revision + 1);
  assert.equal((await request('settings', 0, { revision, settings })).status, 409);
  console.log('PASS banco e API: permissões, conflitos, horários, feriados, virada de intervalo e sábado.');
  if (process.env.PLAYWRIGHT_MODULE) {
    const { chromium, webkit } = await import(process.env.PLAYWRIGHT_MODULE);
    const isWebkit = Boolean(process.env.TV_QA_WEBKIT);
    browser = isWebkit
      ? await webkit.launch()
      : await chromium.launch({
          channel: 'msedge',
          args: ['--autoplay-policy=document-user-activation-required', '--mute-audio'],
        });
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    page.setDefaultTimeout(9000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript((forceMedia) => {
      if (forceMedia) {
        Object.defineProperty(window, 'AudioContext', { value: undefined });
        Object.defineProperty(window, 'webkitAudioContext', { value: undefined });
      }
      // Tap the actual master-bus output; retain the original speaker connection.
      window.signalLevels = [];
      window.mediaRuns = [];
      window.bufferRuns = [];
      if (window.AudioBufferSourceNode) {
        const start = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function (...args) {
          window.bufferRuns.push({ time: performance.now(), length: args[2] });
          return start.apply(this, args);
        };
      }
      const mediaPlay = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        const entry = { duration: 0, time: 0 };
        window.mediaRuns.push(entry);
        const update = () => {
          entry.time = this.currentTime;
          entry.duration = this.duration;
        };
        this.addEventListener('timeupdate', update);
        this.addEventListener(
          'ended',
          () => {
            update();
            this.removeEventListener('timeupdate', update);
          },
          { once: true },
        );
        const playing = mediaPlay.call(this);
        playing?.catch((e) => {
          entry.failure = e.name;
          entry.code = this.error?.code;
          entry.network = this.networkState;
        });
        return playing;
      };
      if (!window.AudioNode) return;
      const meters = [];
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (destination, ...rest) {
        if (destination === this.context.destination) {
          const analyser = this.context.createAnalyser();
          analyser.fftSize = 256;
          connect.call(this, analyser);
          meters.push(analyser);
        }
        return connect.call(this, destination, ...rest);
      };
      setInterval(() => {
        const data = new Uint8Array(256);
        let peak = 0;
        for (const meter of meters) {
          meter.getByteTimeDomainData(data);
          for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128);
        }
        window.signalLevels.push(peak);
      }, 30);
    }, Boolean(process.env.TV_QA_MEDIA));
    let anchor = Date.now(),
      epoch = Date.parse(monday + 'T07:32:00-04:00'),
      fail = false;
    function setTime(t) {
      epoch = t;
      anchor = Date.now();
    }
    simulate = (data) => (fail ? null : { ...data, serverTime: epoch + Date.now() - anchor, windows });
    const output = path.join(
      os.tmpdir(),
      'olimen-ponto-' + (isWebkit ? 'webkit' : process.env.TV_QA_MEDIA ? 'media' : 'edge'),
    );
    await mkdir(output, { recursive: true });
    await page.goto(base + '/qa');
    const overlay = page.locator('.ponto-screen');
    await overlay.waitFor();
    await page.getByRole('heading', { name: 'BATA O SEU PONTO' }).waitFor();
    assert.match(await page.locator('.ponto-clock').innerText(), /^07:32:/);
    const color = () => overlay.evaluate((el) => getComputedStyle(el).backgroundColor);
    const first = await color();
    await page.waitForFunction(
      (c) => getComputedStyle(document.querySelector('.ponto-screen')).backgroundColor !== c,
      first,
    );
    const before = await page.locator('.ponto-message').boundingBox();
    await page.screenshot({ path: path.join(output, '1920.png') });
    assert.deepEqual(await page.locator('.ponto-message').boundingBox(), before);
    if (!isWebkit && !process.env.TV_QA_MEDIA) {
      await page.getByRole('button', { name: 'Abrir controles da sinalização' }).evaluate((b) => b.click());
      await page.getByText('Áudio bloqueado pelo navegador', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Fechar controles' }).evaluate((b) => b.click());
    }
    await page.keyboard.press('F8');
    assert.equal(await page.getByText('Encerrar teste', { exact: true }).count(), 0);
    await page.reload();
    await overlay.waitFor();
    assert.match(await page.locator('.ponto-clock').innerText(), /^07:32:/);
    setTime(windows[0].end - 1000);
    await page.evaluate(() => dispatchEvent(new Event('online')));
    await overlay.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Controles de sinalização desta TV' }).click();

    const activate = page.getByRole('button', { name: 'Ativar áudio', exact: true });
    if (await activate.count()) await activate.click();
    const capability = await page.evaluate(() => ({
      graph: !!(window.AudioContext || window.webkitAudioContext),
      wav: new Audio().canPlayType('audio/wav'),
    }));
    let supported = Boolean(capability.graph || capability.wav);
    if (isWebkit && !capability.graph) {
      const probe = await browser.newPage();
      await probe.goto(base + '/qa-empty');
      await probe.setContent('<button>Testar</button><audio src="' + base + '/qa-tone.wav"></audio>');
      await probe.evaluate(() => {
        const a = document.querySelector('audio');
        document.querySelector('button').onclick = () =>
          a.play().catch((e) => (document.body.dataset.failure = e.name));
      });
      await probe.getByText('Testar').click();
      await probe.waitForTimeout(1400);
      const result = await probe.evaluate(() => {
        const a = document.querySelector('audio');
        return { time: a.currentTime, code: a.error?.code, reason: document.body.dataset.failure };
      });
      console.log('Verificação independente do decodificador WAV', result);
      supported = result.time > 0;
      await probe.close();
    }
    console.log(
      'Capacidade sonora',
      capability,
      await page.evaluate(() => window.mediaRuns),
      await page.locator('.ponto-controls [role=status]').innerText(),
    );
    if (supported) await page.getByText('Áudio disponível', { exact: true }).waitFor();
    else
      assert.ok(
        ['Falha na reprodução', 'Áudio bloqueado pelo navegador'].includes(
          await page.locator('.ponto-controls [role=status]').innerText(),
        ),
      );
    await page.evaluate(() => (window.signalLevels = []));
    await page.getByRole('button', { name: 'Testar áudio', exact: true }).click();
    await page.waitForTimeout(3400);
    function peaks(samples) {
      let groups = 0,
        quiet = 10;
      for (const v of samples) {
        if (v > 0.02) {
          if (quiet >= 3) groups++;
          quiet = 0;
        } else quiet++;
      }
      return groups;
    }
    const levels = await page.evaluate(() => window.signalLevels);
    if (capability.graph) assert.equal(peaks(levels), 3);
    else if (supported) assert.ok(await page.evaluate(() => window.mediaRuns.some((r) => r.time > 2.5)));
    const loud = Math.max(0, ...levels);
    await page.getByRole('button', { name: 'Fechar controles' }).click();
    await page.keyboard.press('F8');
    await overlay.waitFor();
    await page.keyboard.press('Escape');
    await overlay.waitFor({ state: 'hidden' });
    assert.ok(page.url().endsWith('/tv'));
    await page.getByRole('button', { name: 'Controles de sinalização desta TV' }).click();
    await page.getByLabel('Aviso para teste').selectOption('exit');
    await page.getByRole('button', { name: 'Testar sinalização', exact: true }).click();
    await overlay.waitFor();
    await page.getByText('Encerramento da jornada', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Encerrar teste', exact: true }).click();
    await page.setViewportSize({ width: 1280, height: 720 });
    setTime(windows[1].soundStart - 2000);
    await page.evaluate(() => {
      window.signalLevels = [];
      dispatchEvent(new Event('online'));
    });
    await overlay.waitFor();
    await page.screenshot({ path: path.join(output, '1280.png') });
    const box = await overlay.boundingBox();
    assert.equal(box.width, 1280);
    assert.equal(box.height, 720);
    await page.waitForTimeout(650);
    if (capability.graph) assert.equal(Math.max(0, ...(await page.evaluate(() => window.signalLevels))), 0);
    await page.waitForTimeout(9300);
    if (capability.graph) assert.equal(peaks(await page.evaluate(() => window.signalLevels)), 6);
    assert.ok(refreshes >= 2);
    assert.ok(await page.locator('.sector-tv-page__card').count());
    fail = true;
    await page.evaluate(() => dispatchEvent(new Event('online')));
    await page.waitForTimeout(250);
    assert.ok(await overlay.isVisible());
    fail = false;
    settings = { ...settings, volume: 18, alternate: false };
    await request('settings', 0, { revision: updated.revision, settings });
    await page.evaluate(() => dispatchEvent(new Event('online')));
    await page.waitForFunction(
      () => !document.querySelector('.ponto-screen')?.classList.contains('ponto-alternate'),
    );
    await page.evaluate(() => (window.signalLevels = []));
    await page.waitForTimeout(5300);
    const soft = Math.max(0, ...(await page.evaluate(() => window.signalLevels)));
    if (capability.graph) assert.ok(soft > 0 && soft < loud * 0.6, 'Volume medido ' + soft + ' / ' + loud);
    if (capability.graph) {
      async function chooseMode(mode) {
        const data = await (await request('settings')).json();
        const period = data.settings.periods[1];
        period.individual = true;
        period.override = {
          soundId: uploaded[2].id,
          mode,
          limit: 1,
          interval: 2,
          appearance: { headline: 'ALMOÇO DE TESTE', bg: '#233955' },
        };
        const response = await request('settings', 0, { revision: data.revision, settings: data.settings });
        assert.equal(response.status, 200);
        await page.evaluate(() => {
          window.signalLevels = [];
          window.bufferRuns = [];
          dispatchEvent(new Event('online'));
        });
        await page.waitForFunction(() => window.bufferRuns.length >= 1);
      }
      await chooseMode('once');
      await page.getByText('ALMOÇO DE TESTE', { exact: true }).waitFor();
      await page.waitForTimeout(2600);
      assert.equal(await page.evaluate(() => window.bufferRuns.length), 1);
      assert.ok(Math.max(...(await page.evaluate(() => window.signalLevels))) > 0.02);
      assert.equal(await page.evaluate(() => window.bufferRuns[0].length), 1);
      const blockedDelete = await fetch(base + '/api/tv-ponto/sounds/' + uploaded[2].id, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer ' + tokens[0] },
      });
      assert.equal(blockedDelete.status, 409);
      await chooseMode('interval');
      await page.waitForFunction(() => window.bufferRuns.length >= 2);
      let delta = await page.evaluate(() => window.bufferRuns[1].time - window.bufferRuns[0].time);
      assert.ok(delta >= 1800 && delta < 2750);
      await chooseMode('continuous');
      await page.waitForFunction(() => window.bufferRuns.length >= 2);
      delta = await page.evaluate(() => window.bufferRuns[1].time - window.bufferRuns[0].time);
      assert.ok(delta >= 900 && delta < 1750);
      const saved = await (await request('settings')).json();
      saved.settings.periods[1].override.soundId = uploaded[1].id;
      await request('settings', 0, { revision: saved.revision, settings: saved.settings });
      await page.route('**/media/' + uploaded[1].id + '?**', (route) =>
        route.fulfill({ status: 404, body: '' }),
      );
      await page.evaluate(() => {
        window.signalLevels = [];
        dispatchEvent(new Event('online'));
      });
      await page.waitForTimeout(1600);
      assert.ok(Math.max(...(await page.evaluate(() => window.signalLevels))) > 0.02);
      setTime(windows[1].soundEnd + 100);
      await page.evaluate(() => dispatchEvent(new Event('online')));
      await overlay.waitFor({ state: 'hidden' });
      await page.waitForTimeout(400);
      await page.evaluate(() => (window.signalLevels = []));
      await page.waitForTimeout(500);
      assert.equal(Math.max(...(await page.evaluate(() => window.signalLevels))), 0);
      console.log(
        'PASS áudio enviado, fallback, duração limitada, reprodução única, intervalos, contínua e encerramento.',
      );
    }
    await page.goto(base + '/configuracoes/ponto-tvs');
    await page.getByRole('heading', { name: 'Sinalização de ponto nas TVs' }).waitFor();
    await page.getByText('Horários programados').waitFor();
    await page.screenshot({ path: path.join(output, 'admin.png') });
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.getByRole('button', { name: 'Aparência', exact: true }).click();
      await page.getByLabel('Mensagem principal').fill('REGISTRE O PONTO');
      assert.equal(await page.locator('.ponto-preview h1').innerText(), 'REGISTRE O PONTO');
      await page.screenshot({ path: path.join(output, 'aparencia-' + width + '.png') });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.getByRole('button', { name: 'Áudio', exact: true }).click();
    await page.locator('input[type=range]').fill('48');
    await page.getByRole('button', { name: 'Salvar programação' }).click();
    await page.getByText('Programação salva.').waitFor();
    assert.equal((await (await request('settings')).json()).settings.volume, 48);
    if (capability.graph) {
      setTime(windows[0].end + 1000);
      await page.goto(base + '/tv');
      await page.getByRole('button', { name: 'Controles de sinalização desta TV' }).click();
      await page.getByRole('button', { name: 'Testar sinalização', exact: true }).click();
      await overlay.waitFor();
      const began = Date.now();
      await page.evaluate(() => (window.signalLevels = []));
      await page.waitForTimeout(8500);
      assert.equal(Math.max(...(await page.evaluate(() => window.signalLevels))), 0);
      await page.keyboard.press('F8');
      await page.waitForTimeout(4200);
      assert.ok(Math.max(...(await page.evaluate(() => window.signalLevels))) > 0.02);
      await overlay.waitFor({ state: 'hidden', timeout: 33000 });
      assert.ok(Date.now() - began >= 28500);
      assert.ok(await page.locator('.sector-tv-page__card').count());
    }
    assert.deepEqual(errors, []);
    console.log(
      'PASS UI: horários, TV e administração. Áudio',
      capability.graph
        ? 'medido: ' + loud + ' / ' + soft
        : supported
          ? 'WAV reproduzido'
          : 'indisponível no motor de teste',
    );
  }
} finally {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
  await pool.end();
  await admin.query('DROP DATABASE ' + dbName);
  await admin.end();
}
