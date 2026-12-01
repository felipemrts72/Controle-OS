import { Router } from 'express';
import { authenticate, requirePermission } from '../middlewares/authMiddleware.js';
import { mediaRoute, libraryRoutes, usedIds } from './tvPontoLibrary.js';
import { soundUrl } from '../services/tvPontoSound.js';
import { normalize, customizationError } from '../../../shared/tvPontoDefaults.js';
import { transaction, query } from '../database/pool.js';
import { httpError } from '../utils/httpError.js';
import { holidaysForYear } from '../services/holidayService.js';
import { builtInIds, settingsError } from '../../../shared/tvPonto.js';

export const tvPontoRoutes = Router();
mediaRoute(tvPontoRoutes);
tvPontoRoutes.use(authenticate, (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
libraryRoutes(tvPontoRoutes);
const handle = (fn) => (req, res, next) =>
  fn(req)
    .then((data) => res.json(data))
    .catch(next);
async function read() {
  const { rows } = await query('SELECT revision,settings FROM tv_ponto_settings WHERE singleton');
  if (!rows[0] || settingsError(rows[0].settings)) throw httpError(503, 'Programação de ponto indisponível.');
  return { ...rows[0], settings: normalize(rows[0].settings) };
}
tvPontoRoutes.get(
  '/settings',
  requirePermission('company_settings.edit'),
  handle(async () => ({
    ...(await read()),
    company:
      (
        await query(
          "SELECT coalesce(nullif(nome_fantasia,''),razao_social) AS name FROM company_settings WHERE singleton_key",
        )
      ).rows[0]?.name || 'OliMen Gestão',
    zone: process.env.APP_TIME_ZONE || 'America/Cuiaba',
  })),
);
tvPontoRoutes.put(
  '/settings',
  requirePermission('company_settings.edit'),
  handle(async (req) => {
    const { revision, settings } = req.body;
    const error = settingsError(settings) || customizationError(settings);
    if (error) throw httpError(400, error);
    if (!Number.isInteger(revision)) throw httpError(400, 'Versão inválida.');
    const { rows } = await transaction(async (db) => {
      await db.query('SELECT revision FROM tv_ponto_settings WHERE singleton FOR UPDATE');
      const ids = usedIds(settings);
      if (
        ids.length !==
        (await db.query('SELECT id FROM tv_ponto_sounds WHERE id=ANY($1::uuid[])', [ids])).rowCount
      )
        throw httpError(400, 'Som selecionado indisponível.');
      return db.query(
        'UPDATE tv_ponto_settings SET settings=$1,revision=revision+1 WHERE singleton AND revision=$2 RETURNING settings,revision',
        [settings, revision],
      );
    });
    if (!rows.length) throw httpError(409, 'Outra pessoa alterou a programação. Recarregue antes de salvar.');
    return { ...rows[0], settings: normalize(rows[0].settings) };
  }),
);
export async function projection(database, settings, zone, now = new Date()) {
  const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format(now);
  const year = Number(localDate.slice(0, 4));
  const skip = new Set();
  if (settings.enabled && settings.periods.some((p) => !(p.holidays ?? settings.holidays))) {
    const { rows } = await database.query('SELECT * FROM holiday_rules WHERE active');
    for (const y of [year, year + 1]) for (const h of holidaysForYear(rows, y)) skip.add(h.date);
  }
  const { rows } = await database.query(
    `WITH dates AS (SELECT $1::date+n AS day FROM generate_series(0,7)n)
    SELECT p.id,day::text,((day+p.start_time) AT TIME ZONE $2) AS start,((day+p.end_time) AT TIME ZONE $2) AS "end",((day+p.sound_start) AT TIME ZONE $2) AS sound_start,((day+p.sound_end) AT TIME ZONE $2) AS sound_end,p.holidays
    FROM dates CROSS JOIN jsonb_to_recordset($3::jsonb) p(id text,start_time time,end_time time,sound_start time,sound_end time,holidays boolean,days int[])
    WHERE extract(dow FROM day)::int=ANY(p.days) ORDER BY start`,
    [
      localDate,
      zone,
      JSON.stringify(
        settings.enabled
          ? settings.periods
              .filter((p) => p.enabled)
              .map((p) => ({
                id: p.id,
                start_time: p.start,
                end_time: p.end,
                sound_start: p.soundStart ?? p.start,
                sound_end: p.soundEnd ?? p.end,
                holidays: p.holidays ?? settings.holidays,
                days: p.days,
              }))
          : [],
      ),
    ],
  );
  return rows
    .filter((r) => r.holidays || !skip.has(r.day))
    .map((r) => ({
      id: r.id,
      start: r.start.getTime(),
      end: r.end.getTime(),
      soundStart: r.sound_start.getTime(),
      soundEnd: r.sound_end.getTime(),
    }));
}
tvPontoRoutes.get(
  '/display',
  requirePermission('tv.view'),
  handle(async (req) => {
    const { settings } = await read();
    const zone = process.env.APP_TIME_ZONE || 'America/Cuiaba';
    const windows = await projection({ query }, settings, zone);
    const { rows } = await query(
      'SELECT nome_fantasia,razao_social FROM company_settings WHERE singleton_key',
    );
    const { audio, volume, interval, duration, testDuration, alternate } = settings;
    return {
      serverTime: Date.now(),
      zone,
      windows,
      company: rows[0]?.nome_fantasia || rows[0]?.razao_social || 'OliMen Gestão',
      ...Object.fromEntries(['mode', 'limit', 'appearance', 'soundId', 'lead'].map((k) => [k, settings[k]])),
      sounds: Object.fromEntries(usedIds(settings).map((id) => [id, soundUrl(id)])),
      audio: req.query.version === '2' && audio,
      volume,
      interval,
      duration,
      testDuration,
      alternate,
      periods: settings.periods
        .filter((p) => builtInIds.includes(p.id) || (settings.enabled && p.enabled))
        .map(({ id, name, message, individual, override, visual, audible }) => ({
          id,
          name,
          message,
          individual,
          override,
          visual,
          audible,
        })),
    };
  }),
);
