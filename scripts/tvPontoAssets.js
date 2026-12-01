import { wave } from './tvPontoWave.js';
// TV browsers request only the selected duration. Both dev and production use ordinary same-origin WAV URLs.
export function tvPontoAssets() {
  const clips = new Map([['ativar', () => wave(0.35, 0, 0.35, true)]]);
  for (let seconds = 1; seconds <= 15; seconds++) clips.set(String(seconds), () => wave(seconds, 100));
  return {
    name: 'tv-ponto-audio',
    configureServer(server) {
      server.middlewares.use('/tv-audio', (req, res, next) => {
        const key = req.url?.match(/^\/(ativar|\d+)\.wav$/)?.[1];
        if (!clips.has(key)) return next();
        clips
          .get(key)()
          .arrayBuffer()
          .then((buf) => {
            res.setHeader('Content-Type', 'audio/wav');
            res.end(Buffer.from(buf));
          })
          .catch(next);
      });
    },
    async generateBundle() {
      for (const [id, create] of clips)
        this.emitFile({
          type: 'asset',
          fileName: 'tv-audio/' + id + '.wav',
          source: Buffer.from(await create().arrayBuffer()),
        });
    },
  };
}
