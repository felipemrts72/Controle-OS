import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Settings2, Search, SlidersHorizontal } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, apiErrorMessage } from '../services/api.js';
import { addDays, daysBetween, describeRule, localDay, shiftMonth } from '../../shared/calendar.js';
import { Dialog, EventForm, Scope } from './CalendarForms.jsx';
import { CalendarSettings } from './CalendarSettings.jsx';
import { clock, format, itemKey, List, Month, sequence, startWeek, Timeline } from './CalendarViews.jsx';
import './calendar.css';

export default function CalendarPage() {
  const [prefs, setPrefs] = useState(null),
    [categories, cats] = useState([]),
    [view, setView] = useState('Mensal'),
    [day, select] = useState(''),
    [items, setItems] = useState([]),
    [loading, load] = useState(true),
    [err, error] = useState(''),
    [version, reload] = useState(0),
    [settings, configure] = useState(false);
  const [search, find] = useState(''),
    [priority, prioritize] = useState(''),
    [status, filterStatus] = useState(''),
    [chosen, choose] = useState([]),
    [side, sidebar] = useState(true),
    [mobileFilters, filters] = useState(false);
  const [edit, form] = useState(null),
    [detail, open] = useState(null),
    [remove, deleting] = useState(false),
    [scope, setScope] = useState('one'),
    [detailError, detailFail] = useState('');
  const [summary, setSummary] = useState(null),
    [group, setGroup] = useState(''),
    [page, setPage] = useState(0);
  const [params] = useSearchParams();
  const [settingsAttempt, retrySettings] = useState(0);
  const today = prefs ? localDay(prefs.zone) : '';
  useEffect(() => {
    let live = true;
    api
      .get('/calendar/settings')
      .then(({ data }) => {
        if (live) {
          setPrefs(data.preferences);
          setView(data.preferences.view);
          select(localDay(data.preferences.zone));
          cats(data.categories);
        }
      })
      .catch((e) => {
        if (live) error(apiErrorMessage(e));
      });
    return () => {
      live = false;
    };
  }, [settingsAttempt]);
  useEffect(() => {
    if (!prefs || !params.get('id')) return;
    let live = true;
    api
      .get('/calendar/events/' + params.get('id'), { params: { original: params.get('original') } })
      .then(({ data }) => {
        if (live) {
          select(data.date);
          open(data);
        }
      })
      .catch(() => {
        if (live) error('Este registro já não está disponível.');
      });
    return () => {
      live = false;
    };
  }, [params, Boolean(prefs)]);
  const from = !day
    ? ''
    : view === 'Mensal'
      ? startWeek(day.slice(0, 7) + '-01', prefs.firstDay)
      : view === 'Semanal'
        ? startWeek(day, prefs.firstDay)
        : day;
  const to = from ? addDays(from, { Mensal: 41, Semanal: 6, Diária: 0, Agenda: 29 }[view]) : '';
  useEffect(() => {
    if (!from) return;
    let live = true;
    load(true);
    setItems([]);
    api
      .get('/calendar/events', { params: { from, to } })
      .then(({ data }) => {
        if (live) setItems(data);
      })
      .catch((e) => {
        if (live) error(apiErrorMessage(e));
      })
      .finally(() => {
        if (live) load(false);
      });
    return () => {
      live = false;
    };
  }, [from, to, version]);
  useEffect(() => {
    if (!today) return;
    let live = true;
    setSummary(null);
    api
      .get('/calendar/summary', { params: { filter: group, page } })
      .then((r) => {
        if (live) setSummary(r.data);
      })
      .catch((e) => {
        if (live) error(apiErrorMessage(e));
      });
    return () => {
      live = false;
    };
  }, [today, group, page, version, prefs?.zone]);
  const refresh = () => reload((n) => n + 1);
  const showDetail = (i) => {
    open(i);
    deleting(false);
    setScope('one');
    detailFail('');
  };
  async function toggle(i) {
    try {
      await api.patch(
        '/calendar/events/' + i.seriesId,
        { done: !i.completedAt },
        { params: { original: i.original } },
      );
      open(null);
      refresh();
    } catch (e) {
      error(apiErrorMessage(e));
    }
  }
  async function changeView(v) {
    setView(v);
    try {
      const { data } = await api.patch('/calendar/settings', { view: v });
      setPrefs((p) => ({ ...p, view: data.view }));
    } catch (e) {
      error(apiErrorMessage(e));
    }
  }
  function create(d, time = '', until = '') {
    const end = time ? Number(time.slice(0, 2)) * 60 + Number(time.slice(-2)) + prefs.duration : 0;
    form({
      type: 'Compromisso',
      title: '',
      date: d,
      endDate: addDays(d, until ? Number(until <= time) : Math.floor(end / 1440)),
      time,
      endTime: until || (time ? clock(end) : ''),
      category: prefs.category,
      priority: 'Normal',
      reminders: prefs.reminders,
      reminderTime: prefs.allDayTime,
      rule: null,
    });
  }
  function move(key, d, time) {
    const i = items.find((x) => itemKey(x) === key);
    if (!i) return;
    const duration =
      i.endTime && i.time
        ? daysBetween(i.date, i.endDate) * 1440 +
          Number(i.endTime.slice(0, 2)) * 60 +
          Number(i.endTime.slice(-2)) -
          Number(i.time.slice(0, 2)) * 60 -
          Number(i.time.slice(-2))
        : prefs.duration;
    const end = time ? Number(time.slice(0, 2)) * 60 + Number(time.slice(-2)) + duration : 0;
    form({
      ...i,
      date: d,
      endDate: addDays(d, time ? Math.floor(end / 1440) : daysBetween(i.date, i.endDate)),
      time: time || i.time,
      endTime: time ? clock(end) : i.endTime,
    });
  }
  const addCategory = (c) =>
    cats((list) => [...list.filter((x) => x.id !== c.id), c].sort((a, b) => a.name.localeCompare(b.name)));
  if (!prefs || !day)
    return (
      <section className="cal-ui">
        <h1>Calendário</h1>
        {err ? (
          <p role="alert">
            {err} <button onClick={() => retrySettings((n) => n + 1)}>Tentar novamente</button>
          </p>
        ) : (
          <p role="status">Carregando calendário…</p>
        )}
      </section>
    );
  const summaries = {
    'Compromissos de hoje': (i) => i.type === 'Compromisso' && i.date <= today && i.endDate >= today,
    'Tarefas pendentes': (i) => i.type === 'Tarefa' && !i.completedAt,
    Atrasadas: (i) => i.type === 'Tarefa' && !i.completedAt && i.date < today,
    'Próximos compromissos': (i) => i.type === 'Compromisso' && i.date >= today,
    'Concluídas hoje': (i) => i.completedAt && localDay(prefs.zone, new Date(i.completedAt)) === today,
  };
  const visible = items.filter(
    (i) =>
      (!search || (i.title + ' ' + i.description).toLocaleLowerCase().includes(search.toLocaleLowerCase())) &&
      (!priority || i.priority === priority) &&
      (!chosen.length || chosen.includes(i.category)) &&
      (!status ||
        (summaries[status]
          ? summaries[status](i)
          : status === 'Concluídas'
            ? i.completedAt
            : !i.completedAt)),
  );
  const props = {
    items: visible,
    open: showDetail,
    toggle,
    categories,
    move,
    resize: (item, d, m) => form({ ...item, endDate: d, endTime: clock(m) }),
  };
  function step(n) {
    select(
      view === 'Mensal'
        ? shiftMonth(day, n)
        : addDays(day, n * (view === 'Semanal' ? 7 : view === 'Agenda' ? 30 : 1)),
    );
  }
  return (
    <section className="cal-ui cal-page">
      <div className="cal-heading">
        <div>
          <span className="cal-eyebrow">
            {format(today, { weekday: 'long', day: 'numeric', month: 'long' })}
          </span>
          <h1>Calendário</h1>
        </div>
        <div className="cal-tools">
          <button aria-label="Configurações do calendário" onClick={() => configure(true)}>
            <Settings2 size={19} />
          </button>
          <button className="cal-primary" onClick={() => create(day)}>
            <Plus size={18} /> Novo evento
          </button>
        </div>
      </div>
      {err && (
        <p role="alert">
          {err}{' '}
          <button
            onClick={() => {
              error('');
              refresh();
            }}
          >
            Tentar novamente
          </button>
        </p>
      )}
      <div className="cal-toolbar">
        <div className="cal-tools">
          <button aria-label="Período anterior" onClick={() => step(-1)}>
            <ChevronLeft />
          </button>
          <button onClick={() => select(today)}>Hoje</button>
          <button aria-label="Próximo período" onClick={() => step(1)}>
            <ChevronRight />
          </button>
        </div>
        <label className="cal-date-label">
          {format(
            day,
            view === 'Diária' ? { day: 'numeric', month: 'long' } : { month: 'long', year: 'numeric' },
          )}
          <input
            aria-label="Ir para data"
            type="date"
            value={day}
            onChange={(e) => e.target.value && select(e.target.value)}
          />
        </label>
        <div className="cal-switch">
          {['Mensal', 'Semanal', 'Diária', 'Agenda'].map((v) => (
            <button key={v} aria-pressed={v === view} onClick={() => changeView(v)}>
              {v}
            </button>
          ))}
        </div>
      </div>
      <div className="cal-work">
        <div className="cal-controls">
          <label className="cal-search">
            <Search size={17} />
            <input
              placeholder="Buscar na agenda"
              aria-label="Buscar no período"
              value={search}
              onChange={(e) => find(e.target.value)}
            />
          </label>
          <button
            aria-expanded={mobileFilters}
            onClick={() => {
              filters(!mobileFilters);
              sidebar(!side);
            }}
          >
            <SlidersHorizontal size={16} /> Filtros
          </button>
        </div>
        <div className={'cal-layout ' + (side ? '' : 'collapsed')}>
          <aside className={'cal-aside ' + (mobileFilters ? 'mobile-open' : '')}>
            <Month mini day={day} today={today} first={prefs.firstDay} items={[]} select={select} />
            <h3>Categorias</h3>
            {categories
              .filter((c) => !c.archived || chosen.includes(c.id))
              .map((c) => (
                <label className="cal-cat" key={c.id}>
                  <input
                    type="checkbox"
                    checked={chosen.includes(c.id)}
                    onChange={() =>
                      choose(chosen.includes(c.id) ? chosen.filter((id) => id !== c.id) : [...chosen, c.id])
                    }
                  />
                  <i style={{ background: c.color }} />
                  {c.icon} {c.name}
                </label>
              ))}
            <label>
              Prioridade
              <select value={priority} onChange={(e) => prioritize(e.target.value)}>
                <option value="">Todas</option>
                {['Baixa', 'Normal', 'Alta', 'Urgente'].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              Situação
              <select value={status} onChange={(e) => filterStatus(e.target.value)}>
                <option value="">Todas</option>
                {['Em aberto', 'Concluídas', ...Object.keys(summaries)].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            {Boolean(summary?.upcoming.length) && (
              <section className="cal-upcoming">
                <h3>A seguir</h3>
                {summary.upcoming.map((i) => (
                  <button key={itemKey(i)} onClick={() => showDetail(i)}>
                    <small>
                      {format(i.date, { day: 'numeric', month: 'short' })} · {i.time || 'Dia inteiro'}
                    </small>
                    <strong>{i.title}</strong>
                  </button>
                ))}
              </section>
            )}
          </aside>
          <div className="cal-main" aria-busy={loading}>
            {loading ? (
              <div className="cal-empty" role="status">
                Carregando registros…
              </div>
            ) : view === 'Mensal' ? (
              <>
                <Month
                  {...props}
                  first={prefs.firstDay}
                  day={day}
                  today={today}
                  select={select}
                  create={create}
                />
                <div className="cal-selected">
                  <h3>{format(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
                  <List
                    {...props}
                    items={visible.filter((i) => i.date <= day && i.endDate >= day)}
                    day={today}
                    empty="Seu dia está livre."
                  />
                  <button onClick={() => create(day)}>
                    <Plus size={15} /> Adicionar neste dia
                  </button>
                </div>
              </>
            ) : view === 'Agenda' ? (
              <List {...props} day={today} />
            ) : (
              <Timeline
                {...props}
                prefs={prefs}
                dates={sequence(from, view === 'Semanal' ? 7 : 1)}
                create={create}
              />
            )}
          </div>
        </div>
      </div>
      <section className="cal-summary">
        <h3>Resumo pessoal</h3>
        <div className="cal-chips">
          {Object.keys(summaries).map((k) => (
            <button
              key={k}
              aria-pressed={group === k}
              onClick={() => {
                setGroup(group === k ? '' : k);
                setPage(0);
              }}
            >
              <b>{summary?.counts[k] ?? '…'}</b> {k}
            </button>
          ))}
        </div>
        {group && summary && (
          <>
            <List {...props} items={summary.items} day={today} />
            <div className="cal-tools">
              {page > 0 && <button onClick={() => setPage(page - 1)}>Anterior</button>}
              {summary.more && <button onClick={() => setPage(page + 1)}>Próxima</button>}
            </div>
          </>
        )}
      </section>
      {settings && (
        <CalendarSettings
          prefs={prefs}
          categories={categories}
          onCategory={addCategory}
          close={() => configure(false)}
          saved={(p) => {
            setPrefs(p);
            setView(p.view);
            configure(false);
            refresh();
          }}
        />
      )}
      {edit && (
        <EventForm
          initial={edit}
          prefs={prefs}
          categories={categories}
          onCategory={addCategory}
          close={() => form(null)}
          saved={() => {
            form(null);
            refresh();
          }}
        />
      )}
      {detail && (
        <Dialog title={detail.title} close={() => open(null)}>
          <div className="cal-detail">
            <p>
              {detail.type} · {detail.priority}
              {detail.completedAt ? ' · Concluída' : ''}
            </p>
            <h3>{format(detail.date, { dateStyle: 'full' })}</h3>
            <p>
              {detail.time || 'Dia inteiro'} {detail.endTime && '– ' + detail.endTime}
              {detail.endDate !== detail.date
                ? ' · até ' + format(detail.endDate, { dateStyle: 'short' })
                : ''}
            </p>
            <p>{categories.find((c) => c.id === detail.category)?.name}</p>
            {detail.description && !detail.financePayableId && <p>{detail.description}</p>}
            {detail.financePayableId && <div><p>{[detail.finance?.beneficiary,detail.finance?.invoice&&'NF '+detail.finance.invoice,detail.finance?.installment&&'Parcela '+detail.finance.installment,detail.finance?.method,detail.finance?.amount&&'Valor R$ '+detail.finance.amount].filter(Boolean).join(' · ')}</p><div className="cal-chips">{[['pixKey','Copiar chave Pix'],['pixCopyPaste','Copiar Pix Copia e Cola'],['barcode','Copiar linha digitável']].filter(([key])=>detail.finance?.[key]).map(([key,label])=><button key={key} onClick={()=>navigator.clipboard.writeText(detail.finance[key])}>{label}</button>)}<Link to={'/financeiro/pagar?conta='+detail.financePayableId}>Abrir obrigação financeira</Link></div></div>}
            {detail.rule && <p>{describeRule(detail.rule)}</p>}
            {detailError && <p role="alert">{detailError}</p>}
            {remove ? (
              <>
                <p>Excluir este registro?</p>
                {detail.rule && <Scope value={scope} onChange={setScope} />}
                <footer>
                  <button onClick={() => deleting(false)}>Voltar</button>
                  <button
                    onClick={async () => {
                      try {
                        await api.delete('/calendar/events/' + detail.seriesId, {
                          params: { original: detail.original, scope: detail.rule ? scope : 'one' },
                        });
                        open(null);
                        refresh();
                      } catch (e) {
                        detailFail(apiErrorMessage(e));
                      }
                    }}
                  >
                    Confirmar exclusão
                  </button>
                </footer>
              </>
            ) : (
              detail.financePayableId ? <div className="cal-chips"><Link to={'/financeiro/pagar?conta='+detail.financePayableId}>Abrir obrigação financeira</Link></div> : <div className="cal-chips">
                <button
                  className="cal-primary"
                  onClick={() => {
                    form(detail);
                    open(null);
                  }}
                >
                  Editar
                </button>
                {detail.type === 'Tarefa' && (
                  <button onClick={() => toggle(detail)}>
                    {detail.completedAt ? 'Reabrir' : 'Concluir'}
                  </button>
                )}
                <button
                  onClick={() => {
                    form({ ...detail, seriesId: null, original: null });
                    open(null);
                  }}
                >
                  Duplicar
                </button>
                <button onClick={() => deleting(true)}>Excluir</button>
              </div>
            )}
          </div>
        </Dialog>
      )}
    </section>
  );
}
