import {hasPermission} from '../services/permissionService.js';
import { Router } from 'express';
import { authenticate } from '../middlewares/authMiddleware.js';
import { transaction } from '../database/pool.js';
import {
  account,
  category,
  change,
  currentOccurrence,
  ensure,
  eventData,
  found,
  insertSeries,
  period,
  savePrefs,
  validId,
} from '../services/calendarService.js';
import { holidaysForYear } from '../services/holidayService.js';
import {
  addDays,
  businessDate,
  daysBetween,
  nominalDates,
  weekday,
  validDate,
} from '../../../shared/calendar.js';

import { personalSummary, summaryLabels } from '../services/calendarSummary.js';

export const calendarRoutes = Router();
calendarRoutes.use(authenticate);
function route(method, path, fn) {
  calendarRoutes[method](path, (req, res, next) =>
    transaction(async (db) => {
      const uid = req.user.id;
      await db.query("SELECT set_config('olimen.finance_access',$1,true)",[hasPermission(req.user,'finance.view')?'true':'false']);
      const prefs = await account(db, uid);
      if (method !== 'get' && !path.startsWith('/notifications'))
        await db.query('SELECT 1 FROM calendar_accounts WHERE owner_id=$1 FOR UPDATE', [uid]);
      if (req.params.id) ensure(validId(req.params.id), 'Identificador inválido.');
      return fn(db, uid, req, prefs);
    })
      .then((value) => res.json(value ?? { ok: true }))
      .catch(next),
  );
}
route('get', '/settings', async (db, u, req, preferences) => ({
  preferences,
  categories: (
    await db.query(
      'SELECT id,name,color,icon,archived FROM calendar_categories WHERE owner_id=$1 ORDER BY archived,name',
      [u],
    )
  ).rows,
}));
route('patch', '/settings', (db, u, r) => savePrefs(db, u, r.body));
route('post', '/categories', (db, u, r) => category(db, u, null, r.body));
route('put', '/categories/:id', (db, u, r) => category(db, u, r.params.id, r.body));
// Read-only projection of the draft. Only the selected rule and dates are sent.
calendarRoutes.post('/repetition-preview', (req, res, next) =>
  transaction(async (db) => {
    const { date, rule, seriesId, original, scope } = req.body;
    let start = date,
      lower = date,
      end = '2199-12-31',
      draft = rule;
    const exceptions = new Map();
    if (seriesId) {
      const { series, item } = await currentOccurrence(db, req.user.id, seriesId, original);
      ensure(validDate(date), 'Confira a data do registro.');
      if ((scope === 'one' && series.payload.rule) || scope === 'all') {
        start =
          scope === 'one' ? series.payload.date : addDays(series.payload.date, daysBetween(item.date, date));
        lower = scope === 'one' ? original : addDays(original, daysBetween(item.date, date));
      }
      if (scope === 'one' && series.payload.rule) draft = series.payload.rule;
      if (scope === 'future' && draft?.count && draft.count === series.payload.rule?.count) {
        let prior = 0;
        for (const _ of nominalDates(
          series.payload.date,
          series.payload.date,
          addDays(original, -1),
          series.payload.rule,
        ))
          prior++;
        draft = { ...draft, count: Math.max(1, draft.count - prior) };
      }
      if (series.split_before) end = addDays(series.split_before, -1);
      const rows = (
        await db.query(
          'SELECT original::text, payload, cancelled FROM calendar_exceptions WHERE owner_id=$1 AND series_id=$2 AND original >= $3',
          [req.user.id, seriesId, lower],
        )
      ).rows;
      for (const row of rows) exceptions.set(row.original, row);
      if (scope === 'one' && series.payload.rule && date !== item.date) exceptions.set(original, { payload: { date } });
    }
    await eventData(db, req.user.id, { title: 'Prévia', date: start, rule: draft });
    ensure(draft, 'Escolha uma repetição.');
    const adjusted = ['before', 'after'].includes(draft.business);
    const rules = adjusted ? (await db.query('SELECT * FROM holiday_rules WHERE active')).rows : [];
    const years = new Map();
    const holidays = {
      has(day) {
        const year = Number(day.slice(0, 4));
        if (!years.has(year)) years.set(year, new Set(holidaysForYear(rules, year).map((h) => h.date)));
        return years.get(year).has(day);
      },
    };
    const result = [];
    for (const day of nominalDates(start, lower, [end, draft.until || end].sort()[0], draft)) {
      const exception = exceptions.get(day);
      if (exception?.cancelled) continue;
      const effective = exception?.payload?.date || businessDate(day, draft.business, holidays);
      const reason =
        effective === day
          ? ''
          : exception?.payload
            ? 'alteração individual'
            : (effective < day ? 'antecipado' : 'adiado') +
              (weekday(day) === 6
                ? ' por cair no sábado'
                : weekday(day) === 0
                  ? ' por cair no domingo'
                  : ' por cair em feriado');
      result.push({ original: day, date: effective, reason });
      if (result.length === 6) break;
    }
    return result;
  })
    .then((data) => res.json(data))
    .catch(next),
);
route('get', '/summary', (db, u, r, p) => {
  const { filter = '', page = '0' } = r.query;
  ensure((!filter || summaryLabels.includes(filter)) && /^\d{1,6}$/.test(page), 'Filtro inválido.');
  return personalSummary(db, u, p, filter, Number(page) * 25);
});
route('get', '/events', (db, u, r) => {
  const { from, to } = r.query;
  ensure(
    validDate(from) && validDate(to) && daysBetween(from, to) >= 0 && daysBetween(from, to) <= 93,
    'Intervalo de consulta inválido.',
  );
  return period(db, u, from, to);
});
route('get', '/events/:id', (db, u, r) =>
  currentOccurrence(db, u, r.params.id, r.query.original).then((x) => x.item),
);
route('post', '/events', async (db, u, r) => insertSeries(db, u, await eventData(db, u, r.body)));
for (const [method, action] of [
  ['put', 'edit'],
  ['delete', 'delete'],
  ['patch', 'complete'],
]) {
  route(method, '/events/:id', (db, u, r) =>
    change(db, u, r.params.id, r.query.original, r.query.scope || 'one', action, r.body),
  );
}
route('get', '/notifications', async (db, u, r, prefs) => {
  const { filter = 'Todas', search = '', page = '0' } = r.query;
  ensure(
    ['Todas', 'Lidas', 'Não lidas', 'Arquivadas'].includes(filter) &&
      typeof search === 'string' &&
      search.length <= 240 &&
      /^\d{1,6}$/.test(page),
    'Filtro inválido.',
  );
  const rows = (
    await db.query(
      `SELECT n.*,n.original::text,c.name AS category_name,$6::text AS zone FROM calendar_notifications n LEFT JOIN calendar_categories c ON c.owner_id=n.owner_id AND c.id=nullif(n.snapshot->>'category','')::uuid WHERE n.owner_id=$1 AND (NOT (n.snapshot ? 'financePayableId') OR current_setting('olimen.finance_access',true)='true') AND n.archived=$2
    AND ($3='Todas' OR $3='Arquivadas' OR (read_at IS NULL)=($3='Não lidas'))
    AND strpos(lower(snapshot->>'title'),lower($4))>0 ORDER BY scheduled DESC,n.id LIMIT 21 OFFSET $5`,
      [u, filter === 'Arquivadas', filter, search, +page * 20, prefs.zone],
    )
  ).rows;
  return { items: rows.slice(0, 20), more: rows.length > 20 };
});
route('post', '/notifications/pulse', async (db, u, r, p) => {
  const count = (
    await db.query(
      "SELECT count(*)::int AS n FROM calendar_notifications WHERE owner_id=$1 AND (NOT (snapshot ? 'financePayableId') OR current_setting('olimen.finance_access',true)='true') AND NOT archived AND read_at IS NULL",
      [u],
    )
  ).rows[0].n;
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: p.zone,
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date());
  const quiet =
    p.quietStart &&
    (p.quietEnd > p.quietStart
      ? time >= p.quietStart && time < p.quietEnd
      : time >= p.quietStart || time < p.quietEnd);
  let items = [];
  if (p.toasts && (!r.body.login || p.onLogin) && !quiet) {
    items = (
      await db.query(
        `WITH pending AS (SELECT id FROM calendar_notifications WHERE owner_id=$1 AND NOT archived
      AND ((presented_at IS NULL AND read_at IS NULL AND snooze_until IS NULL) OR snooze_until<=now())
      ORDER BY scheduled DESC LIMIT 100 FOR UPDATE SKIP LOCKED)
      UPDATE calendar_notifications n SET presented_at=now(),snooze_until=NULL FROM pending
      WHERE n.id=pending.id RETURNING n.*,n.original::text`,
        [u],
      )
    ).rows;
  }
  return { count, items, sound: p.sound };
});
route('post', '/notifications/read', async (db, u) => {
  await db.query('UPDATE calendar_notifications SET read_at=now() WHERE owner_id=$1 AND read_at IS NULL', [
    u,
  ]);
});
route('patch', '/notifications/:id', async (db, u, r) => {
  const { action, until } = r.body;
  const n = found(
    (
      await db.query("SELECT *,original::text FROM calendar_notifications WHERE owner_id=$1 AND id=$2 AND (NOT (snapshot ? 'financePayableId') OR current_setting('olimen.finance_access',true)='true')", [
        u,
        r.params.id,
      ])
    ).rows[0],
  );
  if (action === 'snooze' || action === 'complete') {
    const { item } = await currentOccurrence(db, u, n.series_id, n.original);
    ensure(!item.completedAt, 'A tarefa já foi concluída.');
    if (action === 'complete')
      await change(db, u, n.series_id, n.original, 'one', 'complete', { done: true });
  }
  const args = [u, n.id];
  let set;
  if (action === 'snooze') {
    ensure(Number.isFinite(Date.parse(until)) && Date.parse(until) > Date.now(), 'Escolha uma data futura.');
    set = 'snooze_until=$3,presented_at=now()';
    args.push(until);
  } else if (action === 'archive') set = 'archived=true,snooze_until=NULL';
  else {
    ensure(['read', 'complete'].includes(action), 'Ação inválida.');
    set = 'read_at=now()';
  }
  await db.query('UPDATE calendar_notifications SET ' + set + ' WHERE owner_id=$1 AND id=$2', args);
});
