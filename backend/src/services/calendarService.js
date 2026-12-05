import {getUserPermissions} from './permissionService.js';
import { httpError } from '../utils/httpError.js';
import { holidaysForYear } from './holidayService.js';
import {
  addDays,
  daysBetween,
  defaultPrefs,
  nominalDates,
  occurrences,
  validDate,
  validTime,
} from '../../../shared/calendar.js';

const uuid = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
export const validId = (id) => typeof id === 'string' && uuid.test(id);
export const ensure = (ok, message) => {
  if (!ok) throw httpError(400, message);
};
export const found = (value) => {
  if (!value) throw httpError(404, 'Registro indisponível.');
  return value;
};
const integer = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const choices = (v, values) => values.includes(v);
const color = (v) => /^#[a-f0-9]{6}$/i.test(v);
const offsets = (list) =>
  Array.isArray(list) &&
  list.length <= 16 &&
  list.every((n) => integer(n, 0, 43200)) &&
  new Set(list).size === list.length;
const defaults = () => ({ ...defaultPrefs, zone: process.env.APP_TIME_ZONE || defaultPrefs.zone });
export async function account(db, uid) {
  let row = (await db.query('SELECT preferences FROM calendar_accounts WHERE owner_id=$1', [uid])).rows[0];
  if (!row) {
    const created = await db.query(
      'INSERT INTO calendar_accounts(owner_id) VALUES($1) ON CONFLICT DO NOTHING RETURNING owner_id',
      [uid],
    );
    if (created.rowCount) {
      const names = [
        'Financeiro',
        'Administrativo',
        'Comercial',
        'Produção',
        'Compras',
        'Recursos Humanos',
        'Documentação',
        'Reuniões',
        'Pessoal',
        'Outros',
      ];
      const colors = [
        '#168876',
        '#4a72b8',
        '#ad612f',
        '#7e62a5',
        '#986d23',
        '#bc627d',
        '#557784',
        '#4d69c4',
        '#7e5898',
        '#607385',
      ];
      await db.query(
        'INSERT INTO calendar_categories(owner_id,name,color) SELECT $1,* FROM unnest($2::text[],$3::text[])',
        [uid, names, colors],
      );
    }
    row = (await db.query('SELECT preferences FROM calendar_accounts WHERE owner_id=$1', [uid])).rows[0];
  }
  return { ...defaults(), ...row.preferences };
}
async function checkCategory(db, uid, id) {
  if (!id) return;
  ensure(
    validId(id) &&
      (await db.query('SELECT 1 FROM calendar_categories WHERE owner_id=$1 AND id=$2', [uid, id])).rowCount,
    'Categoria inválida.',
  );
}
export async function savePrefs(db, uid, input) {
  await db.query('SELECT 1 FROM calendar_accounts WHERE owner_id=$1 FOR UPDATE', [uid]);
  const old = await account(db, uid);
  const p = { ...old, ...Object.fromEntries(Object.entries(input).filter(([k]) => k in defaultPrefs)) };
  ensure(
    choices(p.view, ['Mensal', 'Semanal', 'Diária', 'Agenda']) && integer(p.firstDay, 0, 6),
    'Visualização inválida.',
  );
  ensure(
    validTime(p.workStart) && validTime(p.workEnd) && p.workEnd > p.workStart && validTime(p.allDayTime),
    'Confira o intervalo de horários.',
  );
  ensure(
    (!p.quietStart && !p.quietEnd) ||
      (validTime(p.quietStart) && validTime(p.quietEnd) && p.quietStart !== p.quietEnd),
    'Confira o horário silencioso.',
  );
  try {
    new Intl.DateTimeFormat('pt-BR', { timeZone: p.zone }).format();
  } catch {
    ensure(false, 'Fuso horário inválido.');
  }
  ensure(
    typeof p.zone === 'string' && integer(p.duration, 1, 1440) && offsets(p.reminders),
    'Duração ou lembretes inválidos.',
  );
  ensure(
    ['toasts', 'onLogin', 'summary', 'overdue', 'sound'].every((k) => typeof p[k] === 'boolean'),
    'Preferência inválida.',
  );
  await checkCategory(db, uid, p.category);
  await db.query('UPDATE calendar_accounts SET preferences=$2 WHERE owner_id=$1', [uid, p]);
  return p;
}
export async function category(db, uid, id, b) {
  ensure(
    typeof b.name === 'string' && b.name.trim() && b.name.trim().length <= 80 && color(b.color),
    'Informe um nome e uma cor válida.',
  );
  ensure(!b.icon || (typeof b.icon === 'string' && b.icon.length <= 32), 'Ícone inválido.');
  const args = [uid, b.name.trim(), b.color, b.icon || '', b.archived === true];
  const sql = id
    ? 'UPDATE calendar_categories SET name=$2,color=$3,icon=$4,archived=$5 WHERE owner_id=$1 AND id=$6'
    : 'INSERT INTO calendar_categories(owner_id,name,color,icon,archived) VALUES($1,$2,$3,$4,$5)';
  return found((await db.query(sql + ' RETURNING *', id ? [...args, id] : args)).rows[0]);
}
export async function eventData(db, uid, b) {
  ensure(
    typeof b.title === 'string' && b.title.trim().length > 0 && b.title.trim().length <= 240,
    'Informe um título de até 240 caracteres.',
  );
  ensure(
    validDate(b.date) &&
      (!b.endDate || validDate(b.endDate)) &&
      daysBetween(b.date, b.endDate || b.date) >= 0 &&
      daysBetween(b.date, b.endDate || b.date) <= 366,
    'Confira as datas do registro (máximo de 366 dias).',
  );
  ensure(!b.time || validTime(b.time), 'Horário inicial inválido.');
  ensure(
    !b.endTime || (b.time && validTime(b.endTime) && ((b.endDate || b.date) > b.date || b.endTime > b.time)),
    'O término deve ser posterior ao início.',
  );
  ensure(
    choices(b.type || 'Compromisso', ['Compromisso', 'Tarefa']) &&
      choices(b.priority || 'Normal', ['Baixa', 'Normal', 'Alta', 'Urgente']),
    'Tipo ou prioridade inválidos.',
  );
  ensure(
    !b.description || (typeof b.description === 'string' && b.description.length <= 12000),
    'Descrição muito longa.',
  );
  ensure(!b.color || color(b.color), 'Cor inválida.');
  ensure(
    offsets(b.reminders || []) && (!b.reminderTime || validTime(b.reminderTime)),
    'Confira os lembretes.',
  );
  await checkCategory(db, uid, b.category);
  const r = b.rule;
  if (r) {
    ensure(
      choices(r.unit, ['day', 'week', 'month', 'year']) && integer(r.interval, 1, 999),
      'Intervalo de repetição inválido.',
    );
    for (const [key, min, max] of [
      ['weekdays', 0, 6],
      ['monthdays', -1, 31],
    ])
      ensure(
        !r[key] ||
          (Array.isArray(r[key]) &&
            r[key].length <= max - min + 1 &&
            r[key].every((n) => integer(n, min, max) && (key !== 'monthdays' || n !== 0))),
        'Dias de repetição inválidos.',
      );
    ensure(
      !r.ordinal || ([-1, 1, 2, 3, 4, 5].includes(r.ordinal) && integer(r.weekday, 0, 6)),
      'Posição no mês inválida.',
    );
    ensure(
      (!r.until || (validDate(r.until) && r.until >= b.date)) &&
        (r.count == null || integer(r.count, 1, 100000)) &&
        !(r.until && r.count),
      'Término da série inválido.',
    );
    ensure(
      (!r.business || ['keep', 'before', 'after'].includes(r.business)) &&
        (!r.missing || ['last', 'skip'].includes(r.missing)),
      'Ajuste de data inválido.',
    );
  }
  return {
    title: b.title.trim(),
    date: b.date,
    endDate: b.endDate || b.date,
    time: b.time || '',
    endTime: (b.time && b.endTime) || '',
    type: b.type || 'Compromisso',
    priority: b.priority || 'Normal',
    description: b.description || '',
    color: b.color || '',
    category: b.category || '',
    reminders: b.reminders || [],
    reminderTime: b.reminderTime || '',
    rule: r || null,
  };
}
export async function insertSeries(db, uid, p, splitBefore = null) {
  await db.query(
    'UPDATE calendar_accounts SET processed_until=now() WHERE owner_id=$1 AND NOT EXISTS(SELECT 1 FROM calendar_series WHERE owner_id=$1)',
    [uid],
  );
  return (
    await db.query(
      'INSERT INTO calendar_series(owner_id,starts,stops,payload,span_days,split_before) VALUES($1,$2,least($3::date,$6::date-1),$4,$5,$6) RETURNING id',
      [
        uid,
        p.date,
        p.rule ? p.rule.until || null : p.date,
        p,
        daysBetween(p.date, p.endDate || p.date),
        splitBefore,
      ],
    )
  ).rows[0];
}
export async function period(db, uid, from, to, id = null) {
  const lo = addDays(from, -397),
    hi = addDays(to, 31);
  const exceptions = (
    await db.query(
      `SELECT *,original::text,effective_date::text FROM calendar_exceptions WHERE owner_id=$1
    AND ($4::uuid IS NULL OR series_id=$4) AND (original BETWEEN $2 AND $3 OR effective_date BETWEEN $2 AND $3)`,
      [uid, lo, hi, id],
    )
  ).rows;
  const series = (
    await db.query(
      `SELECT id,payload,stops::text FROM calendar_series WHERE owner_id=$1 AND ($4::uuid IS NULL OR id=$4)
    AND ((starts<=$3 AND (stops IS NULL OR stops+span_days>=$2::date+366)) OR id=ANY($5::uuid[]))`,
      [uid, lo, hi, id, exceptions.map((e) => e.series_id)],
    )
  ).rows;
  const holidays = new Set();
  if (series.some((s) => ['before', 'after'].includes(s.payload.rule?.business))) {
    const rules = (await db.query('SELECT * FROM holiday_rules WHERE active')).rows;
    for (let year = +lo.slice(0, 4); year <= +hi.slice(0, 4); year++)
      for (const h of holidaysForYear(rules, year)) holidays.add(h.date);
  }
  const financeAllowed = !series.some(s=>s.payload.financePayableId) || (await getUserPermissions(uid)).includes('finance.view');
  return series.filter(s=>!s.payload.financePayableId||financeAllowed)
    .flatMap((s) =>
      occurrences(
        s,
        from,
        to,
        exceptions.filter((e) => e.series_id === s.id),
        holidays,
      ),
    )
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}
export async function currentOccurrence(db, uid, id, original) {
  ensure(validId(id) && validDate(original), 'Ocorrência inválida.');
  const series = found(
    (
      await db.query(
        'SELECT payload,stops::text,split_before::text FROM calendar_series WHERE owner_id=$1 AND id=$2 FOR UPDATE',
        [uid, id],
      )
    ).rows[0],
  );
  if(series.payload.financePayableId)ensure((await getUserPermissions(uid)).includes('finance.view'),'Acesso financeiro não autorizado.');
  const exception = (
    await db.query(
      'SELECT payload,cancelled,completed_at FROM calendar_exceptions WHERE owner_id=$1 AND series_id=$2 AND original=$3',
      [uid, id, original],
    )
  ).rows[0];
  if (exception?.cancelled) found(null);
  const item = exception?.payload
    ? {
        ...exception.payload,
        seriesId: id,
        original,
        rule: series.payload.rule,
        completedAt: exception.completed_at,
      }
    : found(
        (await period(db, uid, addDays(original, -31), addDays(original, 31), id)).find(
          (i) => i.original === original,
        ),
      );
  return { series, item };
}
async function protectCompleted(db, uid, oldId, newId, cutoff, series, replacement) {
  const { rows } = await db.query(
    'SELECT original::text FROM calendar_exceptions WHERE owner_id=$1 AND series_id=$2 AND original>=$3 AND completed_at IS NOT NULL ORDER BY original',
    [uid, oldId, cutoff],
  );
  if (!rows.length) return;
  const completed = new Set(rows.map((row) => row.original));
  const next = nominalDates(
    replacement.date,
    replacement.date,
    replacement.rule?.until || '2199-12-31',
    replacement.rule,
  );
  const suppressed = [];
  for (const oldDate of nominalDates(
    series.payload.date,
    cutoff,
    rows.at(-1).original,
    series.payload.rule,
  )) {
    const entry = next.next();
    if (entry.done) break;
    if (completed.has(oldDate) && (newId !== oldId || oldDate !== entry.value)) suppressed.push(entry.value);
  }
  if (suppressed.length)
    await db.query(
      `INSERT INTO calendar_exceptions(owner_id,series_id,original,effective_date,cancelled)
    SELECT $1,$2,day,day,true FROM unnest($3::date[]) day ON CONFLICT DO NOTHING`,
      [uid, newId, suppressed],
    );
}
export async function change(db, uid, id, original, scope, action, b) {
  const { series, item } = await currentOccurrence(db, uid, id, original);
  ensure(!series.payload.financePayableId,'Atualize ou quite esta obrigação em Financeiro → Contas a pagar.');
  ensure(['one', 'future', 'all'].includes(scope), 'Selecione o alcance da alteração.');
  if (action === 'edit' && !series.payload.rule && b.rule) scope = 'all';
  if (action === 'complete') scope = 'one';
  const args = [uid, id, original];
  if (action === 'complete')
    ensure(item.type === 'Tarefa' && typeof b.done === 'boolean', 'Conclusão inválida.');
  if (scope === 'one' || action === 'complete') {
    const p = action === 'edit' ? await eventData(db, uid, { ...b, rule: null }) : item;
    const done = action === 'complete' ? (b.done ? item.completedAt || new Date() : null) : item.completedAt;
    await db.query(
      `INSERT INTO calendar_exceptions(owner_id,series_id,original,effective_date,payload,cancelled,completed_at)
      VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(owner_id,series_id,original) DO UPDATE SET
      effective_date=excluded.effective_date,payload=excluded.payload,cancelled=excluded.cancelled,completed_at=excluded.completed_at`,
      [...args, p.date, p, action === 'delete', done],
    );
  } else {
    const cutoff = scope === 'all' ? series.payload.date : original;
    let p;
    if (action === 'edit') {
      ensure(validDate(b.date) && (!b.endDate || validDate(b.endDate)), 'Data inválida.');
      const start = scope === 'all' ? addDays(series.payload.date, daysBetween(item.date, b.date)) : b.date;
      p = await eventData(db, uid, {
        ...b,
        date: start,
        endDate: addDays(start, daysBetween(b.date, b.endDate || b.date)),
      });
    }
    if (scope === 'all' && p) {
      await protectCompleted(db, uid, id, id, cutoff, series, p);
      await db.query(
        'UPDATE calendar_series SET starts=$3,stops=least($4::date,split_before-1),payload=$5,span_days=$6 WHERE owner_id=$1 AND id=$2',
        [uid, id, p.date, p.rule ? p.rule.until || null : p.date, p, daysBetween(p.date, p.endDate)],
      );
    } else {
      await db.query(
        'UPDATE calendar_series SET stops=$3::date-1,split_before=$3 WHERE owner_id=$1 AND id=$2',
        [uid, id, cutoff],
      );
      if (!p)
        await db.query(
          'DELETE FROM calendar_exceptions WHERE owner_id=$1 AND series_id=$2 AND original>=$3 AND completed_at IS NULL',
          [uid, id, cutoff],
        );
      if (p) {
        if (p.rule?.count && p.rule.count === series.payload.rule?.count) {
          let prior = 0;
          for (const day of nominalDates(
            series.payload.date,
            series.payload.date,
            addDays(cutoff, -1),
            series.payload.rule,
          ))
            prior++;
          p.rule = { ...p.rule, count: Math.max(1, p.rule.count - prior) };
        }
        const replacement = await insertSeries(db, uid, p, series.split_before);
        await db.query(
          'UPDATE calendar_exceptions SET series_id=$4 WHERE owner_id=$1 AND series_id=$2 AND original>=$3 AND completed_at IS NULL',
          [uid, id, cutoff, replacement.id],
        );
        await protectCompleted(db, uid, id, replacement.id, cutoff, series, p);
        await db.query(
          `UPDATE calendar_notifications n SET series_id=$4,snooze_until=NULL,presented_at=coalesce(presented_at,now())
          WHERE owner_id=$1 AND series_id=$2 AND original>=$3 AND NOT EXISTS(SELECT 1 FROM calendar_exceptions e
          WHERE e.owner_id=n.owner_id AND e.series_id=n.series_id AND e.original=n.original AND completed_at IS NOT NULL)`,
          [uid, id, cutoff, replacement.id],
        );
      }
    }
  }
  await db.query(
    `UPDATE calendar_notifications SET snooze_until=NULL,presented_at=COALESCE(presented_at,now()) WHERE owner_id=$1 AND series_id=$2 AND
    (CASE $4::text WHEN 'one' THEN original=$3 WHEN 'future' THEN original>=$3 ELSE true END)`,
    [...args, scope],
  );
}
