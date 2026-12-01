import { useEffect, useState } from 'react';
import { Plus, Trash2, Save } from 'lucide-react';
import { api, apiErrorMessage } from '../services/api.js';
import { builtInIds, dayNames, settingsError } from '../../shared/tvPonto.js';
import './settings.css';
export default function PontoSettings() {
  const [s, set] = useState(null),
    [revision, rev] = useState(0),
    [error, fail] = useState(''),
    [saved, success] = useState(false),
    [busy, wait] = useState(false),
    [attempt, retry] = useState(0);
  useEffect(() => {
    let alive = true;
    api
      .get('/tv-ponto/settings')
      .then(({ data }) => {
        if (alive) {
          set(data.settings);
          rev(data.revision);
          fail('');
        }
      })
      .catch((e) => {
        if (alive) fail(apiErrorMessage(e));
      });
    return () => {
      alive = false;
    };
  }, [attempt]);
  const patch = (v) => {
    set({ ...s, ...v });
    success(false);
  };
  const period = (id, v) => patch({ periods: s.periods.map((p) => (p.id === id ? { ...p, ...v } : p)) });
  async function save(e) {
    e.preventDefault();
    const invalid = settingsError(s);
    if (invalid) {
      fail(invalid);
      return;
    }
    wait(true);
    fail('');
    try {
      const { data } = await api.put('/tv-ponto/settings', { settings: s, revision });
      rev(data.revision);
      success(true);
    } catch (err) {
      fail(apiErrorMessage(err));
    } finally {
      wait(false);
    }
  }
  function check(k, label) {
    return (
      <label className="ponto-check">
        <input type="checkbox" checked={s[k]} onChange={(e) => patch({ [k]: e.target.checked })} />
        {label}
      </label>
    );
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
        <form onSubmit={save}>
          <fieldset disabled={busy}>
            <section>
              <h2>Exibição e som</h2>
              <div className="ponto-options">
                {check('enabled', 'Sinalização ativa')}
                {check('alternate', 'Alternar vermelho e branco')}
                {check('holidays', 'Exibir em feriados')}
                {check('audio', 'Reproduzir áudio')}
              </div>
              <div className="ponto-fields">
                {[
                  ['volume', 'Volume (%)', 0, 100],
                  ['duration', 'Duração do sinal (s)', 1, 15],
                  ['interval', 'Repetir som a cada (s)', 5, 3600],
                  ['testDuration', 'Duração do teste (s)', 5, 300],
                ].map(([k, label, min, max]) => (
                  <label key={k}>
                    {label}
                    <input
                      type="number"
                      required
                      min={min}
                      max={max}
                      value={s[k]}
                      onChange={(e) => patch({ [k]: e.target.value === '' ? '' : Number(e.target.value) })}
                    />
                  </label>
                ))}
              </div>
            </section>
            <section>
              <div className="ponto-row">
                <h2>Horários programados</h2>
                <button
                  type="button"
                  onClick={() =>
                    patch({
                      periods: [
                        ...s.periods,
                        {
                          id: globalThis.crypto?.randomUUID?.() || 'aviso-' + Date.now(),
                          name: 'Novo horário',
                          message: 'Registre seu ponto.',
                          start: '15:00',
                          end: '15:10',
                          days: [1, 2, 3, 4, 5],
                          enabled: false,
                        },
                      ],
                    })
                  }
                >
                  <Plus size={16} />
                  Adicionar horário
                </button>
              </div>
              {s.periods.map((p) => (
                <details key={p.id}>
                  <summary>
                    <strong>{p.name}</strong>
                    <span>
                      {p.start} — {p.end}
                    </span>
                    <small>{p.enabled ? p.days.map((d) => dayNames[d]).join(' · ') : 'Desativado'}</small>
                  </summary>
                  <div className="ponto-edit">
                    <div className="ponto-fields">
                      {[
                        ['name', 'Nome', 'text', 80],
                        ['start', 'Início', 'time'],
                        ['end', 'Término', 'time'],
                        ['message', 'Mensagem complementar', 'text', 160],
                      ].map(([k, label, type, max]) => (
                        <label key={k}>
                          {label}
                          <input
                            aria-label={label + ' de ' + p.name}
                            type={type}
                            maxLength={max}
                            value={p[k]}
                            onChange={(e) => period(p.id, { [k]: e.target.value })}
                          />
                        </label>
                      ))}
                    </div>
                    <div className="ponto-days">
                      {dayNames.map((d, i) => (
                        <button
                          type="button"
                          key={d}
                          aria-pressed={p.days.includes(i)}
                          onClick={() =>
                            period(p.id, {
                              days: p.days.includes(i)
                                ? p.days.filter((n) => n !== i)
                                : [...p.days, i].sort(),
                            })
                          }
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                    <div className="ponto-row">
                      <label className="ponto-check">
                        <input
                          type="checkbox"
                          checked={p.enabled}
                          onChange={(e) => period(p.id, { enabled: e.target.checked })}
                        />
                        Horário ativo
                      </label>
                      {!builtInIds.includes(p.id) && (
                        <button
                          type="button"
                          onClick={() => patch({ periods: s.periods.filter((q) => q.id !== p.id) })}
                        >
                          <Trash2 size={15} />
                          Remover
                        </button>
                      )}
                    </div>
                  </div>
                </details>
              ))}
            </section>
            <footer>
              {saved && <span role="status">Programação salva.</span>}
              <button className="ponto-save">
                <Save size={17} />
                {busy ? 'Salvando…' : 'Salvar programação'}
              </button>
            </footer>
          </fieldset>
        </form>
      )}
    </section>
  );
}
