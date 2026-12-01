import { useState } from 'react';
import { appearance, playback, minutes } from '../../shared/tvPontoDefaults.js';
import { dayNames, builtInIds } from '../../shared/tvPonto.js';
export const Check = ({ label, value, set }) => (
  <label className="ponto-check">
    <input type="checkbox" checked={!!value} onChange={(e) => set(e.target.checked)} />
    {label}
  </label>
);
export function NumberField({ label, value, min, max, set }) {
  return (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        required
        value={value}
        onChange={(e) => set(e.target.value === '' ? '' : +e.target.value)}
      />
    </label>
  );
}
export function Appearance({ value: a, patch, alternate, toggle }) {
  return (
    <>
      <div className="ponto-fields">
        <label>
          Mensagem principal
          <input
            maxLength={100}
            required
            value={a.headline}
            onChange={(e) => patch({ headline: e.target.value })}
          />
        </label>
        <label>
          Mensagem complementar
          <input
            value={a.subtitle}
            maxLength={160}
            placeholder="Usar a mensagem do período"
            onChange={(e) => patch({ subtitle: e.target.value })}
          />
        </label>
      </div>
      <div className="ponto-options">
        {[
          ['company', 'Empresa'],
          ['period', 'Nome do período'],
          ['clock', 'Relógio'],
        ].map(([k, l]) => (
          <Check key={k} label={l} value={a[k]} set={(v) => patch({ [k]: v })} />
        ))}
        <Check label="Alternar cores" value={alternate} set={toggle} />
      </div>
      <div className="ponto-fields">
        {[
          ['bg', 'Fundo principal'],
          ['fg', 'Texto principal'],
          ['altBg', 'Fundo alternativo'],
          ['altFg', 'Texto alternativo'],
        ].map(([k, l]) => (
          <label key={k}>
            {l}
            <span className="ponto-swatch" style={{ background: a[k] }}>
              <input
                type="color"
                aria-label={l}
                value={a[k]}
                onChange={(e) => patch({ [k]: e.target.value })}
              />
            </span>
          </label>
        ))}
      </div>
      <div className="ponto-fields">
        {[
          ['seconds', 'Tempo por cor (s)', 2, 60],
          ['messageSize', 'Mensagem (%)', 40, 150],
          ['clockSize', 'Relógio (%)', 40, 150],
        ].map(([k, l, min, max]) => (
          <NumberField key={k} label={l} min={min} max={max} value={a[k]} set={(v) => patch({ [k]: v })} />
        ))}
        <label>
          Fonte
          <select value={a.font} onChange={(e) => patch({ font: e.target.value })}>
            {['inherit', 'Arial', 'Verdana', 'Georgia', 'monospace'].map((f) => (
              <option key={f} value={f}>
                {f === 'inherit' ? 'Fonte do sistema' : f}
              </option>
            ))}
          </select>
        </label>
        <label>
          Peso
          <select value={a.weight} onChange={(e) => patch({ weight: +e.target.value })}>
            {[400, 600, 700, 900].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
    </>
  );
}
export function SoundOptions({ value: v, patch, sounds }) {
  const [unit, units] = useState(1);
  return (
    <>
      <div className="ponto-fields">
        <label>
          Som selecionado
          <select value={v.soundId} onChange={(e) => patch({ soundId: e.target.value })}>
            <option value="original">Sinal eletrônico original</option>
            {sounds.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Volume · {v.volume}%
          <input
            type="range"
            min="0"
            max="100"
            value={v.volume}
            onChange={(e) => patch({ volume: +e.target.value })}
          />
        </label>
        <label>
          Reprodução
          <select value={v.mode} onChange={(e) => patch({ mode: e.target.value })}>
            <option value="once">Uma única vez</option>
            <option value="interval">Repetir em intervalos</option>
            <option value="continuous">Contínua</option>
          </select>
        </label>
        <label>
          Duração
          <select
            value={v.limit === 0 ? 'full' : 'limit'}
            onChange={(e) => patch({ limit: e.target.value === 'full' ? 0 : 3 })}
          >
            <option value="full">Arquivo completo</option>
            <option value="limit">Limitar a segundos</option>
          </select>
        </label>
        {v.limit !== 0 && (
          <NumberField
            label="Limite por reprodução (s)"
            min={1}
            max={600}
            value={v.limit}
            set={(n) => patch({ limit: n })}
          />
        )}
        {v.mode === 'interval' && (
          <>
            <label>
              Unidade do intervalo
              <select value={unit} onChange={(e) => units(+e.target.value)}>
                <option value={1}>Segundos</option>
                <option value={60}>Minutos</option>
              </select>
            </label>
            <label>
              Tempo entre inícios
              <input
                type="number"
                step="any"
                min={1 / unit}
                max={3600 / unit}
                value={Number((v.interval / unit).toFixed(4))}
                onChange={(e) => patch({ interval: Math.round(+e.target.value * unit) })}
              />
            </label>
          </>
        )}
      </div>
      {v.mode === 'continuous' && <p>Use a repetição contínua com cuidado no ambiente industrial.</p>}
    </>
  );
}
export function Schedule({ s, patch, sounds }) {
  const update = (id, changes) =>
    patch({ periods: s.periods.map((p) => (p.id === id ? { ...p, ...changes } : p)) });
  return (
    <>
      <div className="ponto-options">
        <Check label="Sinalização ativa" value={s.enabled} set={(v) => patch({ enabled: v })} />
        <Check label="Exibir em feriados por padrão" value={s.holidays} set={(v) => patch({ holidays: v })} />
      </div>
      {s.periods.map((p) => {
        const set = (v) => update(p.id, v),
          o = p.override || {},
          custom = (v) => set({ override: { ...o, ...v } }),
          valid = p.start <= p.soundStart && p.soundStart < p.soundEnd && p.soundEnd <= p.end;
        return (
          <details key={p.id}>
            <summary>
              <strong>{p.name}</strong>
              <span>
                {p.start} – {p.end}
              </span>
              <small>
                {p.enabled ? p.days.map((d) => dayNames[d]).join(' · ') : 'Desativado'} · Som às{' '}
                {p.soundStart}
              </small>
            </summary>
            <div className="ponto-edit">
              <div className="ponto-fields">
                <label>
                  Nome
                  <input value={p.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />
                </label>
                {[
                  ['start', 'Início visual'],
                  ['end', 'Término visual'],
                  ['soundStart', 'Início sonoro'],
                  ['soundEnd', 'Término sonoro'],
                ].map(([k, l]) => (
                  <label key={k}>
                    {l}
                    <input type="time" required value={p[k]} onChange={(e) => set({ [k]: e.target.value })} />
                  </label>
                ))}
              </div>
              {valid ? (
                <small>
                  Visual · {minutes(p.end) - minutes(p.start)} min　 Antecedência ·{' '}
                  {minutes(p.soundStart) - minutes(p.start)} min　 Som ·{' '}
                  {minutes(p.soundEnd) - minutes(p.soundStart)} min
                </small>
              ) : (
                <p role="alert">Mantenha o início e o término sonoros dentro da janela visual.</p>
              )}
              <div className="ponto-days">
                {dayNames.map((l, i) => (
                  <button
                    key={l}
                    type="button"
                    aria-pressed={p.days.includes(i)}
                    onClick={() =>
                      set({
                        days: p.days.includes(i) ? p.days.filter((d) => d !== i) : [...p.days, i].sort(),
                      })
                    }
                  >
                    {l}
                  </button>
                ))}
              </div>
              <div className="ponto-options">
                {[
                  ['enabled', 'Aviso ativo'],
                  ['visual', 'Exibir imagem'],
                  ['audible', 'Reproduzir som'],
                ].map(([k, l]) => (
                  <Check key={k} label={l} value={p[k]} set={(v) => set({ [k]: v })} />
                ))}
                <label>
                  Feriados{' '}
                  <select
                    value={String(p.holidays)}
                    onChange={(e) =>
                      set({ holidays: e.target.value === 'null' ? null : e.target.value === 'true' })
                    }
                  >
                    <option value="null">Seguir padrão</option>
                    <option value="true">Exibir</option>
                    <option value="false">Desativar</option>
                  </select>
                </label>
              </div>
              <Check
                label="Utilizar configurações gerais"
                value={!p.individual}
                set={(v) => set({ individual: !v })}
              />
              {p.individual && (
                <>
                  <Appearance
                    value={{ ...appearance, ...s.appearance, ...o.appearance }}
                    alternate={o.alternate ?? s.alternate}
                    toggle={(v) => custom({ alternate: v })}
                    patch={(v) => custom({ appearance: { ...o.appearance, ...v } })}
                  />
                  <SoundOptions value={{ ...playback, ...s, ...o }} patch={custom} sounds={sounds} />
                </>
              )}
              {!builtInIds.includes(p.id) && (
                <button
                  type="button"
                  onClick={() => patch({ periods: s.periods.filter((q) => q.id !== p.id) })}
                >
                  Remover horário
                </button>
              )}
            </div>
          </details>
        );
      })}
      <button
        type="button"
        onClick={() =>
          patch({
            periods: [
              ...s.periods,
              {
                id: crypto.randomUUID(),
                name: 'Novo aviso',
                message: 'Registre seu ponto.',
                days: [1, 2, 3, 4, 5],
                start: '15:00',
                end: '15:10',
                soundStart: '15:05',
                soundEnd: '15:10',
                enabled: false,
                visual: true,
                audible: true,
                individual: false,
                holidays: null,
              },
            ],
          })
        }
      >
        Adicionar horário
      </button>
    </>
  );
}
