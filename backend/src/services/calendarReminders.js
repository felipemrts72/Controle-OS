import { query, transaction } from '../database/pool.js';
import { addDays, defaultPrefs, localDay } from '../../../shared/calendar.js';
import { period } from './calendarService.js';

// The cursor and all deliveries commit together. Other API instances skip locked accounts.
export async function processNext(db, now = new Date()) {
  const row = (
    await db.query(
      `SELECT owner_id,preferences,processed_until FROM calendar_accounts
    WHERE processed_until <= $1::timestamptz - interval '30 seconds' AND EXISTS
    (SELECT 1 FROM calendar_series s WHERE s.owner_id=calendar_accounts.owner_id)
    ORDER BY processed_until LIMIT 1 FOR UPDATE SKIP LOCKED`,
      [now],
    )
  ).rows[0];
  if (!row) return false;
  const prefs = { ...defaultPrefs, zone: process.env.APP_TIME_ZONE || defaultPrefs.zone, ...row.preferences };
  const until = new Date(Math.min(now.getTime(), row.processed_until.getTime() + 86400000));
  const start = localDay(prefs.zone, row.processed_until);
  const end = localDay(prefs.zone, until);
  const items = await period(db, row.owner_id, addDays(start, -1), addDays(end, 31));
  const deliveries = [];
  for (const i of items) {
    if (i.completedAt) continue;
    const time = i.time || i.reminderTime || prefs.allDayTime;
    for (const minutes of i.reminders)
      deliveries.push({
        id: i.seriesId,
        original: i.original,
        reason: 'reminder:' + minutes,
        local: addDays(i.date, !i.time ? -Math.floor(minutes / 1440) : 0) + ' ' + time,
        minutes: !i.time ? minutes % 1440 : minutes,
        snapshot: i,
      });
    if ((prefs.summary && i.type === 'Compromisso') || i.type === 'Tarefa')
      deliveries.push({
        id: i.seriesId,
        original: i.original,
        reason: 'today',
        local: i.date + ' 00:00',
        minutes: 0,
        snapshot: i,
      });
    if (prefs.overdue && i.type === 'Tarefa')
      deliveries.push({
        id: i.seriesId,
        original: i.original,
        reason: 'overdue',
        local: addDays(i.date, 1) + ' ' + prefs.allDayTime,
        minutes: 0,
        snapshot: i,
      });
  }
  if (deliveries.length)
    await db.query(
      `WITH due AS (
    SELECT r.*, (r.local AT TIME ZONE $3) - make_interval(mins=>r.minutes) AS at FROM
    jsonb_to_recordset($2::jsonb) r(id uuid,original date,reason text,local timestamp,minutes integer,snapshot jsonb))
    , eligible AS (SELECT d.*,CASE WHEN d.reason='today' AND (s.created_at AT TIME ZONE $3)::date=(d.snapshot->>'date')::date
      THEN greatest(d.at,s.created_at) ELSE d.at END AS fire_at,s.created_at FROM due d JOIN calendar_series s ON s.id=d.id AND s.owner_id=$1)
    INSERT INTO calendar_notifications(owner_id,series_id,original,reason,scheduled,snapshot)
    SELECT $1,id,original,reason,fire_at,snapshot FROM eligible
    WHERE fire_at>=$4 AND fire_at<=$5 AND fire_at>=created_at ON CONFLICT DO NOTHING`,
      [row.owner_id, JSON.stringify(deliveries), prefs.zone, row.processed_until, until],
    );
  await db.query('UPDATE calendar_accounts SET processed_until=$2 WHERE owner_id=$1', [row.owner_id, until]);
  return true;
}
export function startCalendarWorker() {
  let running = false,
    failed = false,
    lastHeartbeat = 0;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      for (let n = 0; n < 100; n++) if (!(await transaction((db) => processNext(db)))) break;
      if (Date.now() - lastHeartbeat >= 60000) {
        await query(
          'INSERT INTO calendar_worker_status(singleton,last_success) VALUES(true,now()) ON CONFLICT(singleton) DO UPDATE SET last_success=excluded.last_success',
        );
        lastHeartbeat = Date.now();
      }
      failed = false;
    } catch (e) {
      if (!failed) console.error('Processamento de lembretes indisponível.', e.code || 'calendar_worker');
      failed = true;
    } finally {
      running = false;
    }
  };
  tick();
  return setInterval(tick, 15000).unref();
}
