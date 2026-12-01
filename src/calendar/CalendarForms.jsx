import { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { api, apiErrorMessage } from '../services/api.js';
import { describeRule, weekdays, addDays, validDate, weekday } from '../../shared/calendar.js';

export function Dialog({ title, children, close, editor = false }) {
  const ref = useRef(null),
    id = useId();
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      className={'cal-dialog cal-ui' + (editor ? ' cal-editor' : '')}
      aria-labelledby={id}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <h2 id={id}>{title}</h2>
        <button type="button" aria-label="Fechar" onClick={close}>
          <X size={18} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
const presets = [
  ['Diariamente', 'day', 1],
  ['Todos os dias úteis', 'week', 1, [1, 2, 3, 4, 5]],
  ['Semanalmente', 'week', 1],
  ['Quinzenalmente', 'week', 2],
  ['Mensalmente', 'month', 1],
  ['Bimestralmente', 'month', 2],
  ['Trimestralmente', 'month', 3],
  ['Semestralmente', 'month', 6],
  ['Anualmente', 'year', 1],
];
const ruleFor = ([, unit, interval, weekdays]) => ({ unit, interval, weekdays });
function reminderLabel(minutes, time, type) {
  if (!time) return minutes ? minutes + ' min antes' : 'No horário do registro';
  const [h, m] = time.split(':').map(Number);
  const total = h * 60 + m - minutes,
    days = -Math.floor(total / 1440);
  const clock = ((total % 1440) + 1440) % 1440;
  const day =
    days === 0
      ? type === 'Tarefa'
        ? 'No dia do prazo'
        : 'No dia do compromisso'
      : days === 1
        ? 'Um dia antes'
        : days + ' dias antes';
  return (
    day +
    ', às ' +
    String(Math.floor(clock / 60)).padStart(2, '0') +
    'h' +
    String(clock % 60).padStart(2, '0')
  );
}
export function ReminderInput({ value, onChange, time, type }) {
  const [custom, setCustom] = useState('');
  const list = [
    [0, 'No horário do registro'],
    [5, '5 min'],
    [15, '15 min'],
    [30, '30 min'],
    [60, '1 hora'],
    [120, '2 horas'],
    [1440, '1 dia'],
    [2880, '2 dias'],
    [4320, '3 dias'],
    [7200, '5 dias'],
    [10080, '1 semana'],
  ];
  return (
    <div className="cal-field">
      <span>Lembretes</span>
      <div className="cal-chips">
        {value.map((n) => (
          <button
            key={n}
            type="button"
            aria-label={'Remover lembrete: ' + reminderLabel(n, time, type)}
            onClick={() => onChange(value.filter((x) => x !== n))}
          >
            {reminderLabel(n, time, type)} ×
          </button>
        ))}
      </div>
      <select
        aria-label="Adicionar lembrete"
        value=""
        onChange={(e) =>
          e.target.value === 'custom' ? setCustom('15') : onChange([...value, +e.target.value])
        }
      >
        <option value="">Adicionar lembrete…</option>
        {list
          .filter(([n]) => !value.includes(n))
          .map(([n, label]) => (
            <option key={n} value={n}>
              {time ? reminderLabel(n, time, type) : label}
            </option>
          ))}
        <option value="custom">Personalizado</option>
      </select>
      {custom !== '' && (
        <label>
          Minutos de antecedência
          <input
            type="number"
            min="0"
            max="43200"
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
          />
          <button
            type="button"
            onClick={() => {
              if (Number.isInteger(+custom) && +custom >= 0 && +custom <= 43200) {
                onChange([...new Set([...value, +custom])]);
                setCustom('');
              }
            }}
          >
            Adicionar
          </button>
        </label>
      )}
    </div>
  );
}
function PreviewDates({ date, rule, seriesId, original, scope }) {
  const [state, set] = useState({});
  const body = JSON.stringify({ date, rule, seriesId, original, scope });
  useEffect(() => {
    if (!validDate(date) || !rule?.interval) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.post('/calendar/repetition-preview', JSON.parse(body), {
          signal: controller.signal,
        });
        if (!controller.signal.aborted) set({ body, data });
      } catch (e) {
        if (!controller.signal.aborted) set({ body, error: apiErrorMessage(e) });
      }
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [body, date, rule?.interval]);
  return (
    <div className="cal-preview" aria-live="polite">
      <strong>Próximas ocorrências</strong>
      {state.body !== body ? (
        <p>{validDate(date) && rule?.interval ? 'Calculando datas…' : 'Confira a data e o intervalo.'}</p>
      ) : state.error ? (
        <p>{state.error}</p>
      ) : state.data.length ? (
        <ol>
          {state.data.map((d) => (
            <li key={d.original}>
              <time dateTime={d.date}>{d.date.split('-').reverse().join('/')}</time>
              {d.reason && (
                <small>
                  {d.reason} · originalmente {d.original.split('-').reverse().join('/')}
                </small>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p>Nenhuma ocorrência no período configurado.</p>
      )}
    </div>
  );
}
function RuleInput({ rule, date, onChange }) {
  const [custom, setCustom] = useState(false);
  const base = validDate(date) ? new Date(date + 'T12:00:00Z') : null;
  const dayName = base?.toLocaleDateString('pt-BR', { weekday: 'long', timeZone: 'UTC' });
  const labels = [
    'Todos os dias',
    'Todos os dias úteis',
    base ? (weekday(date) % 6 ? 'Toda ' : 'Todo ') + dayName : 'Toda semana',
    'A cada duas semanas',
    base ? 'Todo mês, no dia ' + base.getUTCDate() : 'Todo mês',
    'A cada dois meses',
    'A cada três meses',
    'A cada seis meses',
    base
      ? 'Todo ano, em ' + base.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', timeZone: 'UTC' })
      : 'Todo ano',
  ];
  const index =
    rule && !rule.ordinal && !rule.monthdays?.length
      ? presets.findIndex(
          ([, unit, n, days]) =>
            rule.unit === unit &&
            rule.interval === n &&
            JSON.stringify([...(rule.weekdays || [])].sort()) === JSON.stringify(days || []),
        )
      : -1;
  const choice = !rule ? '' : custom || index < 0 ? 'custom' : String(index);
  const advanced = choice === 'custom';
  const update = (patch) => onChange({ ...rule, ...patch });
  return (
    <section className="cal-rule">
      <label>
        Frequência
        <select
          value={choice}
          onChange={(e) => {
            const v = e.target.value;
            setCustom(v === 'custom');
            onChange(
              !v
                ? null
                : v === 'custom'
                  ? rule || { unit: 'week', interval: 1 }
                  : {
                      ...ruleFor(presets[+v]),
                      business: rule?.business,
                      missing: rule?.missing,
                      count: rule?.count,
                      until: rule?.until,
                    },
            );
          }}
        >
          <option value="">Não repetir</option>
          {presets.map(([label], i) => (
            <option key={label} value={i}>
              {labels[i]}
            </option>
          ))}
          <option value="custom">Personalizar repetição</option>
        </select>
      </label>
      {rule && (
        <>
          <p className="cal-rule-label">{describeRule(rule)}</p>
          {advanced && (
            <div className="cal-fields">
              <label>
                A cada
                <input
                  type="number"
                  min="1"
                  max="999"
                  required
                  value={rule.interval}
                  onChange={(e) => update({ interval: +e.target.value })}
                />
              </label>
              <label>
                Unidade
                <select
                  value={rule.unit}
                  onChange={(e) =>
                    onChange({
                      ...rule,
                      unit: e.target.value,
                      weekdays: undefined,
                      monthdays: undefined,
                      ordinal: undefined,
                      weekday: undefined,
                    })
                  }
                >
                  {Object.entries({ day: 'Dias', week: 'Semanas', month: 'Meses', year: 'Anos' }).map(
                    ([v, n]) => (
                      <option key={v} value={v}>
                        {n}
                      </option>
                    ),
                  )}
                </select>
              </label>
              {rule.unit === 'week' && (
                <div className="cal-chips cal-wide">
                  {weekdays.map((name, i) => (
                    <button
                      type="button"
                      key={name}
                      aria-pressed={(rule.weekdays?.length
                        ? rule.weekdays
                        : base
                          ? [weekday(date)]
                          : []
                      ).includes(i)}
                      onClick={() => {
                        const days = rule.weekdays?.length ? rule.weekdays : base ? [weekday(date)] : [];
                        update({ weekdays: days.includes(i) ? days.filter((n) => n !== i) : [...days, i] });
                      }}
                    >
                      {name.slice(0, 3)}
                    </button>
                  ))}
                </div>
              )}
              {['month', 'year'].includes(rule.unit) && (
                <>
                  <label>
                    Quando repetir
                    <select
                      value={rule.ordinal || 0}
                      onChange={(e) =>
                        update({
                          ordinal: +e.target.value,
                          weekday: rule.weekday ?? (base ? weekday(date) : 0),
                        })
                      }
                    >
                      {['Dias do mês', 'Primeira', 'Segunda', 'Terceira', 'Quarta', 'Quinta', 'Última'].map(
                        (n, i) => (
                          <option key={n} value={i === 6 ? -1 : i}>
                            {n}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  {rule.ordinal ? (
                    <label>
                      Dia da semana
                      <select value={rule.weekday} onChange={(e) => update({ weekday: +e.target.value })}>
                        {weekdays.map((n, i) => (
                          <option key={i} value={i}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <fieldset className="cal-monthdays cal-wide">
                      <legend>Dias do mês</legend>
                      {[...Array.from({ length: 31 }, (_, i) => i + 1), -1].map((n) => {
                        const selected = rule.monthdays?.length
                          ? rule.monthdays
                          : base
                            ? [base.getUTCDate()]
                            : [];
                        return (
                          <button
                            key={n}
                            type="button"
                            aria-pressed={selected.includes(n)}
                            onClick={() =>
                              update({
                                monthdays: selected.includes(n)
                                  ? selected.filter((x) => x !== n)
                                  : [...selected, n],
                              })
                            }
                          >
                            {n === -1 ? 'Último dia do mês' : n}
                          </button>
                        );
                      })}
                    </fieldset>
                  )}
                </>
              )}
            </div>
          )}
          <div className="cal-fields">
            {['month', 'year'].includes(rule.unit) && !rule.ordinal && (
              <label>
                Se o dia não existir
                <select value={rule.missing || 'skip'} onChange={(e) => update({ missing: e.target.value })}>
                  <option value="skip">Ignorar mês</option>
                  <option value="last">Último dia disponível</option>
                </select>
              </label>
            )}
            <label>
              Finais de semana e feriados
              <select value={rule.business || 'keep'} onChange={(e) => update({ business: e.target.value })}>
                <option value="keep">Manter a data original</option>
                <option value="before">Antecipar para o dia útil anterior</option>
                <option value="after">Adiar para o próximo dia útil</option>
              </select>
            </label>
            <label>
              Encerramento
              <select
                value={rule.count ? 'count' : rule.until ? 'until' : 'never'}
                onChange={(e) =>
                  update({
                    count: e.target.value === 'count' ? 10 : null,
                    until:
                      e.target.value === 'until'
                        ? addDays(validDate(date) ? date : new Date().toISOString().slice(0, 10), 365)
                        : null,
                  })
                }
              >
                <option value="never">Nunca</option>
                <option value="until">Em uma data</option>
                <option value="count">Após N ocorrências</option>
              </select>
            </label>
            {rule.until && (
              <label>
                Até
                <input
                  type="date"
                  required
                  value={rule.until}
                  onChange={(e) => update({ until: e.target.value })}
                />
              </label>
            )}
            {rule.count != null && (
              <label>
                Ocorrências
                <input
                  type="number"
                  required
                  min="1"
                  max="100000"
                  value={rule.count}
                  onChange={(e) => update({ count: +e.target.value })}
                />
              </label>
            )}
          </div>
        </>
      )}
    </section>
  );
}
export function Scope({ value, onChange }) {
  return (
    <label>
      Aplicar alteração a
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="one">Somente esta ocorrência</option>
        <option value="future">Esta ocorrência e as futuras</option>
        <option value="all">Toda a série</option>
      </select>
    </label>
  );
}
export function CategoryEditor({ item = {}, saved, close }) {
  const [v, set] = useState({ name: '', color: '#4676b9', icon: '', archived: false, ...item }),
    [err, error] = useState(''),
    [busy, wait] = useState(false);
  return (
    <Dialog title={item.id ? 'Editar categoria' : 'Nova categoria'} close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          wait(true);
          try {
            const res = await api[item.id ? 'put' : 'post'](
              '/calendar/categories' + (item.id ? '/' + item.id : ''),
              v,
            );
            saved(res.data);
          } catch (x) {
            error(apiErrorMessage(x));
          } finally {
            wait(false);
          }
        }}
      >
        <label>
          Nome
          <input
            autoFocus
            required
            maxLength="80"
            value={v.name}
            onChange={(e) => set({ ...v, name: e.target.value })}
          />
        </label>
        <div className="cal-fields">
          <label>
            Cor
            <input type="color" value={v.color} onChange={(e) => set({ ...v, color: e.target.value })} />
          </label>
          <label>
            Ícone opcional
            <input maxLength="32" value={v.icon} onChange={(e) => set({ ...v, icon: e.target.value })} />
          </label>
        </div>
        {item.id && (
          <label>
            <input
              type="checkbox"
              checked={v.archived}
              onChange={(e) => set({ ...v, archived: e.target.checked })}
            />{' '}
            Arquivada
          </label>
        )}
        <p role="alert">{err}</p>
        <button disabled={busy} className="cal-primary">
          Salvar categoria
        </button>
      </form>
    </Dialog>
  );
}
export function EventForm({ initial, prefs, categories, onCategory, close, saved }) {
  const [v, set] = useState(initial),
    [scope, setScope] = useState('one'),
    [err, error] = useState(''),
    [busy, wait] = useState(false),
    [cat, newCat] = useState(false);
  const patch = (b) => set((x) => ({ ...x, ...b }));
  function input(key, type = 'text', extra = {}) {
    return (
      <input
        type={type}
        {...extra}
        value={v[key] || ''}
        onChange={(e) =>
          patch({
            [key]: e.target.value,
            ...(key === 'date' && (!v.endDate || v.endDate === v.date || v.endDate < e.target.value)
              ? { endDate: e.target.value }
              : {}),
          })
        }
      />
    );
  }
  async function submit(e) {
    e.preventDefault();
    wait(true);
    error('');
    try {
      if (v.seriesId)
        await api.put('/calendar/events/' + v.seriesId, v, { params: { original: v.original, scope } });
      else await api.post('/calendar/events', v);
      saved();
    } catch (x) {
      error(apiErrorMessage(x));
    } finally {
      wait(false);
    }
  }
  return (
    <Dialog editor title={v.seriesId ? 'Editar registro' : 'Novo evento'} close={close}>
      <form onSubmit={submit}>
        <div className="cal-editor-body">
          <section className="cal-editor-section">
            <h3>Informações gerais</h3>
            <div className="cal-switch">
              {['Compromisso', 'Tarefa'].map((n) => (
                <button key={n} type="button" aria-pressed={v.type === n} onClick={() => patch({ type: n })}>
                  {n}
                </button>
              ))}
            </div>
            <label>
              Título
              {input('title', 'text', {
                autoFocus: true,
                required: true,
                maxLength: 240,
                placeholder: v.type === 'Tarefa' ? 'O que precisa ser feito?' : 'Nome do compromisso',
              })}
            </label>
            <div className="cal-fields">
              <label>
                {v.type === 'Tarefa' ? 'Prazo' : 'Data'}
                {input('date', 'date', { required: true })}
              </label>
              <label className="cal-check">
                <input
                  type="checkbox"
                  checked={!v.time}
                  onChange={(e) => patch({ time: e.target.checked ? '' : prefs.workStart, endTime: '' })}
                />
                Dia inteiro
              </label>
              {v.time && <label>Início{input('time', 'time', { required: true })}</label>}
            </div>
            <label>
              Categoria
              <select
                value={v.category}
                onChange={(e) =>
                  e.target.value === 'new' ? newCat(true) : patch({ category: e.target.value })
                }
              >
                <option value="">Sem categoria</option>
                {categories
                  .filter((c) => !c.archived || c.id === v.category)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                <option value="new">＋ Criar categoria</option>
              </select>
            </label>
            <details className="cal-extra-fields">
              <summary>Mais detalhes</summary>
              <div className="cal-fields">
                <label>Data de término{input('endDate', 'date', { min: v.date })}</label>
                {v.time && <label>Horário de término{input('endTime', 'time')}</label>}
                <label>
                  Prioridade
                  <select value={v.priority} onChange={(e) => patch({ priority: e.target.value })}>
                    {['Baixa', 'Normal', 'Alta', 'Urgente'].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <label className="cal-wide">
                  Descrição
                  <textarea
                    maxLength={12000}
                    value={v.description || ''}
                    onChange={(e) => patch({ description: e.target.value })}
                  />
                </label>
              </div>
            </details>
          </section>
          <section className="cal-editor-section">
            <h3>Repetição</h3>
            {initial.rule && initial.seriesId && (
              <Scope
                value={scope}
                onChange={(s) => {
                  setScope(s);
                  if (s === 'one') patch({ rule: initial.rule });
                }}
              />
            )}
            <RuleInput
              date={v.date}
              rule={v.rule}
              onChange={(rule) => {
                patch({ rule });
                if (initial.seriesId && initial.rule && scope === 'one') setScope('future');
              }}
            />
            {v.rule && (
              <PreviewDates
                date={v.date}
                rule={v.rule}
                seriesId={v.seriesId}
                original={v.original}
                scope={scope}
              />
            )}
          </section>
          <details className="cal-editor-section">
            <summary>Lembretes{v.reminders.length ? ' (' + v.reminders.length + ')' : ''}</summary>
            {!v.time && (
              <label>
                Horário de referência dos lembretes
                <input
                  type="time"
                  required
                  value={v.reminderTime || prefs.allDayTime}
                  onChange={(e) => patch({ reminderTime: e.target.value })}
                />
              </label>
            )}
            <ReminderInput
              value={v.reminders}
              time={v.time || v.reminderTime || prefs.allDayTime}
              type={v.type}
              onChange={(reminders) => patch({ reminders })}
            />
          </details>
          <details className="cal-editor-section">
            <summary>Aparência</summary>
            <div className="cal-palette">
              <button type="button" aria-pressed={!v.color} onClick={() => patch({ color: '' })}>
                <i
                  style={{
                    background: categories.find((c) => c.id === v.category)?.color || 'var(--color-primary)',
                  }}
                />
                Utilizar cor da categoria
              </button>
              {Object.entries({
                Azul: '#3976ba',
                Verde: '#32806b',
                Violeta: '#835bbc',
                Terracota: '#b75b45',
                Dourado: '#a57c22',
                Rosa: '#b54c80',
              }).map(([name, color]) => (
                <button
                  type="button"
                  key={color}
                  title={name}
                  aria-label={name}
                  aria-pressed={v.color === color}
                  onClick={() => patch({ color })}
                >
                  <i style={{ background: color }} />
                </button>
              ))}
            </div>
            <label className="cal-custom-color">
              Cor personalizada
              <input
                type="color"
                value={v.color || categories.find((c) => c.id === v.category)?.color || '#3976ba'}
                onChange={(e) => patch({ color: e.target.value })}
              />
            </label>
          </details>
        </div>
        <footer>
          {err && <p role="alert">{err}</p>}
          <button type="button" onClick={close}>
            Cancelar
          </button>
          <button disabled={busy} className="cal-primary">
            {busy ? 'Salvando…' : 'Salvar'}
          </button>
        </footer>
      </form>
      {cat && (
        <CategoryEditor
          close={() => newCat(false)}
          saved={(c) => {
            onCategory(c);
            patch({ category: c.id });
            newCat(false);
          }}
        />
      )}
    </Dialog>
  );
}
