import { useEffect, useId, useRef, useState } from 'react';
import { X, Repeat2 } from 'lucide-react';
import { api, apiErrorMessage } from '../services/api.js';
import { describeRule, weekdays, addDays } from '../../shared/calendar.js';

export function Dialog({ title, children, close }) {
  const ref = useRef(null),
    id = useId();
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      className="cal-dialog cal-ui"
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
export function ReminderInput({ value, onChange }) {
  const [custom, setCustom] = useState('');
  const list = [
    [0, 'No horário'],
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
            aria-label={'Remover lembrete de ' + n + ' minutos'}
            onClick={() => onChange(value.filter((x) => x !== n))}
          >
            {list.find((x) => x[0] === n)?.[1] || n + ' min'} ×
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
              {label}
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
function RuleInput({ rule, onChange }) {
  const [advanced, show] = useState(Boolean(rule)),
    [choice, choose] = useState(rule ? 'custom' : '');
  const update = (patch) => onChange({ ...rule, ...patch });
  return (
    <section className="cal-rule">
      <label>
        Repetição
        <select
          value={choice}
          onChange={(e) => {
            const v = e.target.value;
            choose(v);
            show(v === 'custom');
            onChange(
              !v ? null : v === 'custom' ? rule || { unit: 'week', interval: 1 } : ruleFor(presets[+v]),
            );
          }}
        >
          <option value="">Não repetir</option>
          {presets.map(([label], i) => (
            <option key={label} value={i}>
              {label}
            </option>
          ))}
          <option value="custom">Personalizado</option>
        </select>
      </label>
      {rule && (
        <>
          <button type="button" className="cal-rule-label" onClick={() => show(!advanced)}>
            <Repeat2 size={15} />
            {describeRule(rule)}
          </button>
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
                  onChange={(e) => onChange({ unit: e.target.value, interval: rule.interval })}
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
                      aria-pressed={Boolean(rule.weekdays?.includes(i))}
                      onClick={() => {
                        const days = rule.weekdays || [];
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
                    Posição
                    <select
                      value={rule.ordinal || 0}
                      onChange={(e) => update({ ordinal: +e.target.value, weekday: rule.weekday || 0 })}
                    >
                      {['Dias do mês', 'Primeira', 'Segunda', 'Terceira', 'Quarta', 'Última'].map((n, i) => (
                        <option key={n} value={i === 5 ? -1 : i}>
                          {n}
                        </option>
                      ))}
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
                    <label>
                      Dias (ex. 5, 20 ou -1 para último)
                      <input
                        defaultValue={rule.monthdays?.join(', ')}
                        onBlur={(e) =>
                          update({
                            monthdays: e.target.value.trim() ? e.target.value.split(',').map(Number) : [],
                          })
                        }
                      />
                    </label>
                  )}
                  <label>
                    Se o dia não existir
                    <select
                      value={rule.missing || 'skip'}
                      onChange={(e) => update({ missing: e.target.value })}
                    >
                      <option value="skip">Ignorar mês</option>
                      <option value="last">Último dia disponível</option>
                    </select>
                  </label>
                </>
              )}
              <label>
                Fim de semana ou feriado
                <select
                  value={rule.business || 'keep'}
                  onChange={(e) => update({ business: e.target.value })}
                >
                  <option value="keep">Manter data</option>
                  <option value="before">Antecipar para dia útil</option>
                  <option value="after">Postergar para dia útil</option>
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
                          ? addDays(new Date().toISOString().slice(0, 10), 365)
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
                    value={rule.count}
                    onChange={(e) => update({ count: +e.target.value })}
                  />
                </label>
              )}
            </div>
          )}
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
    [full, expand] = useState(Boolean(initial.seriesId)),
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
    <Dialog title={v.seriesId ? 'Editar registro' : 'Novo evento'} close={close}>
      <form onSubmit={submit}>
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
          {full && <label>Término{input('endDate', 'date', { min: v.date })}</label>}
          {full && v.time && <label>Horário de término{input('endTime', 'time')}</label>}
        </div>
        <label>
          Categoria
          <select
            value={v.category}
            onChange={(e) => (e.target.value === 'new' ? newCat(true) : patch({ category: e.target.value }))}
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
        <RuleInput
          rule={v.rule}
          onChange={(rule) => {
            patch({ rule });
            if (initial.seriesId && initial.rule && scope === 'one') setScope('future');
          }}
        />
        <ReminderInput value={v.reminders} onChange={(reminders) => patch({ reminders })} />
        {full && (
          <>
            <label>
              Descrição
              <textarea
                maxLength="12000"
                value={v.description || ''}
                onChange={(e) => patch({ description: e.target.value })}
              />
            </label>
            <div className="cal-fields">
              <label>
                Prioridade
                <select value={v.priority} onChange={(e) => patch({ priority: e.target.value })}>
                  {['Baixa', 'Normal', 'Alta', 'Urgente'].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <label>Cor personalizada{input('color', 'color')}</label>
              {!v.time && <label>Horário do lembrete{input('reminderTime', 'time')}</label>}
            </div>
          </>
        )}
        {initial.rule && initial.seriesId && <Scope value={scope} onChange={setScope} />}
        {err && <p role="alert">{err}</p>}
        <footer>
          <button type="button" aria-expanded={full} onClick={() => expand(!full)}>
            {full ? 'Menos detalhes' : 'Mais detalhes'}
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
