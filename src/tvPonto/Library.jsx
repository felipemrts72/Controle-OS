import { useRef, useState } from 'react';
import { api, apiErrorMessage } from '../services/api.js';
export function Library({ sounds, refresh, s, patch }) {
  const [file, choose] = useState(null),
    [name, setName] = useState(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [playing, listen] = useState(''),
    [renamed, rename] = useState(null);
  const input = useRef(null);
  async function run(fn) {
    wait(true);
    fail('');
    try {
      await fn();
      await refresh();
    } catch (e) {
      fail(apiErrorMessage(e));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <div className="ponto-fields">
        <label>
          Arquivo MP3, WAV ou OGG · até 10 MB
          <input
            ref={input}
            type="file"
            accept=".mp3,.wav,.ogg,audio/mpeg,audio/wav,audio/ogg"
            onChange={(e) => {
              const f = e.target.files[0];
              choose(f);
              setName(f?.name.replace(/\.[^.]+$/, '') || '');
            }}
          />
        </label>
        <label>
          Nome na biblioteca
          <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
        </label>
      </div>
      <button
        type="button"
        disabled={busy || !file || !name.trim()}
        onClick={() =>
          run(async () => {
            if (file.size > 10485760) throw Error('O limite é 10 MB por arquivo.');
            await api.post('/tv-ponto/sounds', file, {
              params: { name, filename: file.name },
              headers: { 'Content-Type': 'application/octet-stream' },
            });
            choose(null);
            setName('');
            input.current.value = '';
          })
        }
      >
        {busy ? 'Aguarde…' : 'Enviar áudio'}
      </button>
      {error && <p role="alert">{error}</p>}
      {[{ id: 'original', name: 'Sinal eletrônico original', url: '/tv-audio/3.wav' }, ...sounds].map((x) => (
        <article className="ponto-library-item" key={x.id}>
          <strong>{x.name}</strong>
          <small>
            {x.id === 'original'
              ? 'Som do sistema · WAV · 3 s'
              : x.filename +
                ' · ' +
                x.format.toUpperCase() +
                ' · ' +
                x.duration.toFixed(1) +
                ' s · ' +
                Math.ceil(x.size / 1024) +
                ' KB · ' +
                new Date(x.created_at).toLocaleDateString('pt-BR')}
          </small>
          <div className="ponto-options">
            <button type="button" onClick={() => listen(playing === x.id ? '' : x.id)}>
              {playing === x.id ? 'Parar' : 'Ouvir'}
            </button>
            <button type="button" disabled={s.soundId === x.id} onClick={() => patch({ soundId: x.id })}>
              {s.soundId === x.id ? 'Padrão selecionado' : 'Selecionar como padrão'}
            </button>
            <select
              aria-label={'Usar ' + x.name + ' em um aviso'}
              value=""
              onChange={(e) =>
                patch({
                  periods: s.periods.map((p) =>
                    p.id === e.target.value
                      ? { ...p, individual: true, override: { ...p.override, soundId: x.id } }
                      : p,
                  ),
                })
              }
            >
              <option value="">Utilizar em um aviso…</option>
              {s.periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {x.id !== 'original' && (
              <>
                <button type="button" onClick={() => rename({ id: x.id, name: x.name })}>
                  Renomear
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (s.soundId === x.id || s.periods.some((p) => p.override?.soundId === x.id)) {
                      fail('Substitua este som na programação e salve antes de removê-lo.');
                      return;
                    }
                    if (window.confirm('Remover ' + x.name + ' da biblioteca?'))
                      run(() => api.delete('/tv-ponto/sounds/' + x.id));
                  }}
                >
                  Remover
                </button>
              </>
            )}
          </div>
          {renamed?.id === x.id && (
            <label>
              Novo nome
              <input
                maxLength={100}
                value={renamed.name}
                onChange={(e) => rename({ ...renamed, name: e.target.value })}
              />
              <button
                type="button"
                disabled={!renamed.name.trim() || busy}
                onClick={() =>
                  run(async () => {
                    await api.patch('/tv-ponto/sounds/' + x.id, { name: renamed.name });
                    rename(null);
                  })
                }
              >
                Salvar nome
              </button>
            </label>
          )}
          {playing === x.id && (
            <audio
              controls
              autoPlay
              src={x.url}
              onError={() => fail('Este áudio não pôde ser reproduzido neste navegador.')}
            />
          )}
        </article>
      ))}
    </>
  );
}
