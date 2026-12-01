import express from 'express';
import { query, transaction } from '../database/pool.js';
import { requirePermission } from '../middlewares/authMiddleware.js';
import { httpError } from '../utils/httpError.js';
import { allowedMedia, decodeSound, soundFields, soundUrl } from '../services/tvPontoSound.js';
const uuid = (id) => typeof id === 'string' && /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id);
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
export function mediaRoute(router) {
  router.get(
    '/media/:id',
    wrap(async (req, res) => {
      const { id } = req.params;
      if (!uuid(id) || !allowedMedia(id, req.query)) throw httpError(403, 'Acesso ao áudio expirado.');
      const { rows } = await query('SELECT octet_length(playable) AS size FROM tv_ponto_sounds WHERE id=$1', [
        id,
      ]);
      if (!rows.length) throw httpError(404, 'Som removido.');
      const size = rows[0].size;
      let start = 0,
        end = size - 1;
      if (req.headers.range) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
        if (!m || (!m[1] && !m[2]))
          return res
            .status(416)
            .set('Content-Range', 'bytes */' + size)
            .end();
        start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
        end = m[1] && m[2] ? Math.min(end, Number(m[2])) : end;
        if (start > end)
          return res
            .status(416)
            .set('Content-Range', 'bytes */' + size)
            .end();
        res.status(206).set('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
      }
      res.set({
        'Content-Type': 'audio/wav',
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      });
      const bytes = await query(
        'SELECT substring(playable FROM $2 FOR $3) AS data FROM tv_ponto_sounds WHERE id=$1',
        [id, start + 1, end - start + 1],
      );
      if (!bytes.rowCount) throw httpError(404, 'Som removido.');
      res.send(bytes.rows[0].data);
    }),
  );
}
export const usedIds = (s) => [
  ...new Set(
    [s.soundId, ...s.periods.map((p) => p.override?.soundId)].filter((id) => id && id !== 'original'),
  ),
];
export function libraryRoutes(router) {
  const admin = requirePermission('company_settings.edit');
  router.get(
    '/sounds',
    admin,
    wrap(async (_req, res) =>
      res.json(
        (await query('SELECT ' + soundFields + ' FROM tv_ponto_sounds ORDER BY name')).rows.map((x) => ({
          ...x,
          url: soundUrl(x.id),
        })),
      ),
    ),
  );
  router.post(
    '/sounds',
    admin,
    express.raw({ type: 'application/octet-stream', limit: '10mb' }),
    wrap(async (req, res) => {
      const { filename, name } = req.query;
      if (
        typeof filename !== 'string' ||
        !filename.trim() ||
        filename.length > 180 ||
        typeof name !== 'string' ||
        !name.trim() ||
        name.length > 100
      )
        throw httpError(400, 'Nome ou arquivo inválido.');
      const { format, duration, playable } = await decodeSound(req.body);
      const { rows } = await query(
        'INSERT INTO tv_ponto_sounds(name,filename,format,duration,size,original,playable) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING ' +
          soundFields,
        [name.trim(), filename, format, duration, req.body.length, req.body, playable],
      );
      res.status(201).json({ ...rows[0], url: soundUrl(rows[0].id) });
    }),
  );
  router.patch(
    '/sounds/:id',
    admin,
    wrap(async (req, res) => {
      const { name } = req.body;
      if (!uuid(req.params.id) || typeof name !== 'string' || !name.trim() || name.length > 100)
        throw httpError(400, 'Nome inválido.');
      const r = await query('UPDATE tv_ponto_sounds SET name=$1 WHERE id=$2', [name.trim(), req.params.id]);
      if (!r.rowCount) throw httpError(404, 'Som não encontrado.');
      res.sendStatus(204);
    }),
  );
  router.delete(
    '/sounds/:id',
    admin,
    wrap(async (req, res) => {
      const { id } = req.params;
      if (!uuid(id)) throw httpError(400, 'O sinal original é permanente.');
      await transaction(async (db) => {
        const { rows } = await db.query('SELECT settings FROM tv_ponto_settings WHERE singleton FOR UPDATE');
        if (usedIds(rows[0].settings).includes(id))
          throw httpError(409, 'Selecione outro som e salve a programação antes de remover este arquivo.');
        await db.query('DELETE FROM tv_ponto_sounds WHERE id=$1', [id]);
      });
      res.sendStatus(204);
    }),
  );
}
