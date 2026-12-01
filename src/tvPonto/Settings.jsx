import { useEffect, useState } from 'react';
import { api, apiErrorMessage } from '../services/api.js';
import { settingsError } from '../../shared/tvPonto.js';
import { appearance, playback, schedule, customizationError } from '../../shared/tvPontoDefaults.js';
import { Appearance, Schedule, SoundOptions, Check } from './Editors.jsx';
import { Library } from './Library.jsx';
import { Preview } from './Preview.jsx';
import './settings.css';
const tabs = ['Programação', 'Aparência', 'Áudio', 'Biblioteca de sons', 'Testes e pré-visualização'];
export default function PontoSettings() {
  const [s, set] = useState(null),
    [info, meta] = useState({}),
    [sounds, library] = useState([]),
    [tab, section] = useState(tabs[0]),
    [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [saved, success] = useState(false),
    [attempt, retry] = useState(0);
  async function refresh() {
    library((await api.get('/tv-ponto/sounds')).data);
  }
  useEffect(() => {
    let live = true;
    Promise.all([api.get('/tv-ponto/settings'), api.get('/tv-ponto/sounds')])
      .then(([a, b]) => {
        if (live) {
          set(a.data.settings);
          meta(a.data);
          library(b.data);
          fail('');
          success(false);
        }
      })
      .catch((e) => {
        if (live) fail(apiErrorMessage(e));
      });
    return () => {
      live = false;
    };
  }, [attempt]);
  const patch = (v) => {
    set((x) => ({ ...x, ...v }));
    success(false);
    fail('');
  };
  const invalid = s && (settingsError(s) || customizationError(s));
  function reset(label, v) {
    if (window.confirm('Restaurar ' + label + '? A alteração será aplicada ao salvar.')) patch(v);
  }
  async function save() {
    if (invalid) return;
    wait(true);
    try {
      const { data } = await api.put('/tv-ponto/settings', { settings: s, revision: info.revision });
      meta({ ...info, revision: data.revision });
      success(true);
      fail('');
    } catch (e) {
      fail(apiErrorMessage(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="ponto-admin">
      <h1>Sinalização de ponto nas TVs</h1>
      {error && (
        <p role="alert">
          {error} <button onClick={() => retry(attempt + 1)}>Recarregar programação</button>
        </p>
      )}
      {!s ? (
        !error && <p>Carregando programação…</p>
      ) : (
        <>
          <nav className="ponto-navigation" aria-label="Seções da sinalização">
            {tabs.map((t) => (
              <button key={t} aria-pressed={tab === t} onClick={() => section(t)}>
                {t}
              </button>
            ))}
          </nav>
          <fieldset disabled={busy}>
            <section>
              <h2>{tab === 'Programação' ? 'Horários programados' : tab}</h2>
              {tab === tabs[0] && (
                <>
                  <Schedule s={s} patch={patch} sounds={sounds} />
                  <button
                    onClick={() =>
                      reset('horários padrão', {
                        periods: s.periods.map((p) =>
                          schedule[p.id]
                            ? {
                                ...p,
                                start: schedule[p.id][0],
                                soundStart: schedule[p.id][1],
                                end: schedule[p.id][2],
                                soundEnd: schedule[p.id][2],
                              }
                            : p,
                        ),
                      })
                    }
                  >
                    Restaurar horários padrão
                  </button>
                </>
              )}
              {tab === tabs[1] && (
                <div className="ponto-design">
                  <div className="ponto-design-fields">
                    <Appearance
                      value={s.appearance}
                      patch={(v) => patch({ appearance: { ...s.appearance, ...v } })}
                      alternate={s.alternate}
                      toggle={(v) => patch({ alternate: v })}
                    />
                    <button
                      onClick={() =>
                        reset('aparência padrão', { appearance: { ...appearance }, alternate: true })
                      }
                    >
                      Restaurar aparência padrão
                    </button>
                  </div>
                  <Preview s={s} patch={patch} sounds={sounds} {...info} tools={false} global />
                </div>
              )}
              {tab === tabs[2] && (
                <>
                  <Check label="Reproduzir áudio" value={s.audio} set={(v) => patch({ audio: v })} />
                  <SoundOptions value={s} patch={patch} sounds={sounds} />
                  <div className="ponto-options">
                    <button onClick={() => reset('áudio padrão', { soundId: 'original' })}>
                      Restaurar som original
                    </button>
                    <button onClick={() => reset('reprodução padrão', { ...playback, soundId: s.soundId })}>
                      Restaurar reprodução padrão
                    </button>
                  </div>
                  <Preview s={s} patch={patch} sounds={sounds} {...info} tools={false} global />
                </>
              )}
              {tab === tabs[3] && <Library sounds={sounds} refresh={refresh} s={s} patch={patch} />}
              {tab === tabs[4] && <Preview s={s} patch={patch} sounds={sounds} {...info} />}
            </section>
            <footer>
              {invalid && <p role="alert">{invalid}</p>}
              {saved && <span role="status">Programação salva.</span>}
              <button className="ponto-save" disabled={busy || !!invalid} onClick={save}>
                {busy ? 'Salvando…' : 'Salvar programação'}
              </button>
            </footer>
          </fieldset>
        </>
      )}
    </section>
  );
}
