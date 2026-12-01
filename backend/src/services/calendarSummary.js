import { addDays, localDay, iterateOccurrences } from '../../../shared/calendar.js';
import { holidaysForYear } from './holidayService.js';
import { period } from './calendarService.js';

export const summaryLabels = [
  'Compromissos de hoje',
  'Tarefas pendentes',
  'Atrasadas',
  'Próximos compromissos',
  'Concluídas hoje',
];
export async function personalSummary(db, uid, prefs, filter, offset = 0, now = new Date()) {
  const today = localDay(prefs.zone, now);
  const wallTime = new Intl.DateTimeFormat('en-GB', {
    timeZone: prefs.zone,
    hour: '2-digit',
    minute: '2-digit',
  }).format(now);
  const horizon = addDays(today, 30);
  const counts = Object.fromEntries(summaryLabels.map((key) => [key, 0]));
  const items = [];
  const upcoming = [];
  const compare = (a, b) =>
    (a.date + a.time + a.seriesId + a.original).localeCompare(b.date + b.time + b.seriesId + b.original);
  function add(key, item) {
    counts[key]++;
    if (key === summaryLabels[3] && upcoming.length < 3) upcoming.push(item);
    if (key !== filter) return;
    if (items.length === offset + 25 && compare(item, items.at(-1)) >= 0) return;
    let lo = 0,
      hi = items.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (compare(items[mid], item) < 0) lo = mid + 1;
      else hi = mid;
    }
    items.splice(lo, 0, item);
    if (items.length > offset + 25) items.pop();
  }
  const range = await period(db, uid, today, horizon);
  for (const i of range) {
    if (i.type !== 'Compromisso') continue;
    if (i.date <= today && i.endDate >= today) add(summaryLabels[0], i);
    if (i.date > today || (i.date === today && (!i.time || i.time >= wallTime))) add(summaryLabels[3], i);
  }
  const completed = (
    await db.query(
      `SELECT series_id,original::text,payload,completed_at FROM calendar_exceptions
    WHERE owner_id=$1 AND NOT cancelled AND completed_at>=($2::date::timestamp AT TIME ZONE $3)
    AND completed_at<(($2::date+1)::timestamp AT TIME ZONE $3) ORDER BY completed_at DESC`,
      [uid, today, prefs.zone],
    )
  ).rows;
  for (const e of completed)
    add(summaryLabels[4], {
      ...e.payload,
      seriesId: e.series_id,
      original: e.original,
      completedAt: e.completed_at,
    });
  // Fetch outstanding task definitions only. One-off tasks closed in the past do not enter the scan.
  const series = (
    await db.query(
      `SELECT s.id,s.payload,s.stops::text FROM calendar_series s WHERE s.owner_id=$1
    AND s.payload->>'type'='Tarefa' AND s.starts<=$2 AND (s.stops IS NULL OR s.stops>=s.starts)
    AND (s.payload->'rule'<>'null'::jsonb OR NOT EXISTS(SELECT 1 FROM calendar_exceptions e
    WHERE e.owner_id=s.owner_id AND e.series_id=s.id AND e.original=s.starts AND (e.cancelled OR e.completed_at IS NOT NULL)))`,
      [uid, addDays(horizon, 31)],
    )
  ).rows;
  const exceptions = (
    await db.query(
      `SELECT series_id,original::text,effective_date::text,payload,cancelled,completed_at
    FROM calendar_exceptions WHERE owner_id=$1 AND series_id=ANY($2::uuid[])`,
      [uid, series.map((s) => s.id)],
    )
  ).rows;
  const grouped = new Map();
  for (const e of exceptions) {
    if (!grouped.has(e.series_id)) grouped.set(e.series_id, []);
    grouped.get(e.series_id).push(e);
  }
  const rules = series.some((s) => ['before', 'after'].includes(s.payload.rule?.business))
    ? (await db.query('SELECT * FROM holiday_rules WHERE active')).rows
    : [];
  const holidays = new Set();
  if (rules.length) {
    const start = series.reduce(
      (earliest, s) => (s.payload.date < earliest ? s.payload.date : earliest),
      today,
    );
    for (let year = Number(start.slice(0, 4)) - 1; year <= Number(horizon.slice(0, 4)) + 1; year++)
      for (const h of holidaysForYear(rules, year)) holidays.add(h.date);
  }
  for (const s of series) {
    const ex = grouped.get(s.id) || [];
    const start = ex.reduce(
      (min, e) => (e.effective_date < min ? e.effective_date : min),
      addDays(s.payload.date, -31),
    );
    for (const i of iterateOccurrences(s, start, horizon, ex, holidays)) {
      if (i.completedAt || i.type !== 'Tarefa') continue;
      add(summaryLabels[1], i);
      if (i.date < today || (i.date === today && i.time && i.time < wallTime)) add(summaryLabels[2], i);
    }
  }
  return { counts, upcoming, items: items.slice(offset), more: counts[filter] > offset + 25 };
}
