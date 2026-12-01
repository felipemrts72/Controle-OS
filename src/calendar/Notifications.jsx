import { useEffect, useRef, useState } from 'react';
import { Bell, CalendarClock, CheckCheck, X } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { api, apiErrorMessage } from '../services/api.js';
import './notifications.css';

const reason = (n) =>
  n.reason === 'today'
    ? 'Na agenda de hoje'
    : n.reason === 'overdue'
      ? 'Tarefa atrasada'
      : Number(n.reason.split(':')[1]) === 0
        ? 'No horário agendado'
        : n.reason.split(':')[1] + ' minutos antes';
function SnoozeOptions({ save }) {
  const [custom, when] = useState('');
  return (
    <div className="inbox-actions">
      {[
        [15, '15 min'],
        [30, '30 min'],
        [60, '1 hora'],
        [120, '2 horas'],
        [1440, 'Amanhã'],
      ].map(([minutes, label]) => (
        <button key={minutes} onClick={() => save(new Date(Date.now() + minutes * 60000).toISOString())}>
          {label}
        </button>
      ))}
      <label>
        Data e hora neste dispositivo
        <input type="datetime-local" value={custom} onChange={(e) => when(e.target.value)} />
      </label>
      <button
        disabled={!(new Date(custom) > new Date())}
        onClick={() => save(new Date(custom).toISOString())}
      >
        Adiar
      </button>
    </div>
  );
}
function useInbox(full, refresh) {
  const [filter, setFilter] = useState('Todas'),
    [search, find] = useState(''),
    [page, setPage] = useState(0),
    [data, set] = useState(null),
    [err, error] = useState('');
  useEffect(() => {
    let live = true;
    const t = setTimeout(
      () => {
        api
          .get('/calendar/notifications', { params: { filter, search, page } })
          .then((r) => {
            if (live) {
              set(r.data);
              error('');
            }
          })
          .catch((e) => {
            if (live) error(apiErrorMessage(e));
          });
      },
      search ? 250 : 0,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [filter, search, page, refresh]);
  return { filter, setFilter, search, find, page, setPage, data, err, error };
}
function Inbox({ full = false, close, pulseVersion = 0 }) {
  const [version, reload] = useState(0),
    [snooze, later] = useState(null);
  const { filter, setFilter, search, find, page, setPage, data, err, error } = useInbox(
    full,
    version + pulseVersion,
  );
  const navigate = useNavigate();
  const changed = () => {
    reload((n) => n + 1);
    window.dispatchEvent(new Event('calendar-inbox'));
  };
  async function action(n, act, until) {
    try {
      await api.patch('/calendar/notifications/' + n.id, { action: act, until });
      later(null);
      changed();
    } catch (e) {
      error(e.response?.status === 404 ? 'O registro já não está disponível.' : apiErrorMessage(e));
    }
  }
  async function open(n) {
    await action(n, 'read');
    close?.();
    navigate('/calendario?id=' + n.series_id + '&original=' + n.original);
  }
  return (
    <section className={'cal-inbox ' + (full ? 'full' : 'popover')} aria-label="Central de notificações">
      <header>
        <h2>Notificações</h2>
        <button
          aria-label="Marcar todas como lidas"
          title="Marcar todas como lidas"
          onClick={async () => {
            try {
              await api.post('/calendar/notifications/read');
              changed();
            } catch (e) {
              error(apiErrorMessage(e));
            }
          }}
        >
          <CheckCheck size={19} />
        </button>
        {close && (
          <button onClick={close} aria-label="Fechar notificações">
            <X size={17} />
          </button>
        )}
      </header>
      {full && (
        <div className="inbox-filters">
          <input
            placeholder="Buscar notificações"
            aria-label="Buscar notificações"
            value={search}
            onChange={(e) => {
              find(e.target.value);
              setPage(0);
            }}
          />
          <select
            aria-label="Filtrar notificações"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(0);
            }}
          >
            {['Todas', 'Não lidas', 'Lidas', 'Arquivadas'].map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </div>
      )}
      {err && <p role="alert">{err}</p>}
      {!data ? (
        <p role="status">Carregando lembretes…</p>
      ) : !data.items.length ? (
        <div className="inbox-empty">
          <Bell size={24} />
          <p>Nenhuma notificação por aqui.</p>
        </div>
      ) : (
        data.items.slice(0, full ? 20 : 5).map((n) => (
          <article key={n.id} className={!n.read_at ? 'unread' : ''}>
            <button className="inbox-title" onClick={() => open(n)}>
              {n.snapshot.title}
            </button>
            <p>
              {reason(n)} · {n.snapshot.priority}
              {n.category_name ? ' · ' + n.category_name : ''}
            </p>
            <small>
              {new Date(n.scheduled).toLocaleString('pt-BR', {
                timeZone: n.zone,
                dateStyle: 'short',
                timeStyle: 'short',
              })}
            </small>
            {!n.archived && (
              <div className="inbox-actions">
                {!n.read_at && <button onClick={() => action(n, 'read')}>Marcar lida</button>}
                <button onClick={() => later(snooze === n.id ? null : n.id)}>Lembrar mais tarde</button>
                {n.snapshot.type === 'Tarefa' && (
                  <button onClick={() => action(n, 'complete')}>Concluir tarefa</button>
                )}
                <button onClick={() => action(n, 'archive')}>Arquivar</button>
              </div>
            )}
            {snooze === n.id && <SnoozeOptions save={(until) => action(n, 'snooze', until)} />}
          </article>
        ))
      )}
      {full ? (
        <footer>
          <button disabled={!page} onClick={() => setPage(page - 1)}>
            Anterior
          </button>
          <button disabled={!data?.more} onClick={() => setPage(page + 1)}>
            Próxima
          </button>
        </footer>
      ) : (
        <Link to="/notificacoes" onClick={close}>
          Ver todas as notificações
        </Link>
      )}
    </section>
  );
}
export function NotificationsPage() {
  return <Inbox full />;
}
export function CalendarBell() {
  const [count, setCount] = useState(0),
    [show, setShow] = useState(false),
    [toast, present] = useState(null),
    [version, refresh] = useState(0);
  const ref = useRef(null),
    button = useRef(null),
    navigate = useNavigate();
  useEffect(() => {
    let live = true,
      pending = false,
      login = true;
    async function tick() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const { data } = await api.post('/calendar/notifications/pulse', { login });
        login = false;
        if (live) {
          setCount(data.count);
          refresh((n) => n + 1);
          if (data.items.length) {
            present({ item: data.items[0], count: data.items.length });
            if (data.sound) {
              try {
                const ctx = new AudioContext();
                const o = ctx.createOscillator(),
                  g = ctx.createGain();
                g.gain.value = 0.035;
                o.connect(g);
                g.connect(ctx.destination);
                o.start();
                o.stop(ctx.currentTime + 0.13);
                o.onended = () => ctx.close();
              } catch {
                /* Audio requires user interaction in some browsers. */
              }
            }
          }
        }
      } catch {
        /* The ERP remains available while the calendar API recovers. */
      } finally {
        pending = false;
      }
    }
    const initial = setTimeout(tick, 0);
    const timer = setInterval(tick, 60000);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('calendar-inbox', tick);
    return () => {
      live = false;
      clearTimeout(initial);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('calendar-inbox', tick);
    };
  }, []);
  useEffect(() => {
    if (!show) return;
    const outside = (e) => {
      if (!ref.current?.contains(e.target)) setShow(false);
    };
    const escape = (e) => {
      if (e.key === 'Escape') {
        setShow(false);
        button.current?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [show]);
  async function toastAction(action, until) {
    try {
      await api.patch('/calendar/notifications/' + toast.item.id, {
        action,
        until,
      });
      present(null);
      window.dispatchEvent(new Event('calendar-inbox'));
    } catch (e) {
      present({ ...toast, error: apiErrorMessage(e) });
    }
  }
  return (
    <div className="calendar-bell" ref={ref}>
      <button
        ref={button}
        type="button"
        className="header__button"
        aria-expanded={show}
        aria-label={'Notificações, ' + count + ' não lidas'}
        onClick={() => setShow(!show)}
      >
        <Bell size={18} />
        {count > 0 && <i>{count > 99 ? '99+' : count}</i>}
      </button>
      {show && (
        <Inbox
          pulseVersion={version}
          close={() => {
            setShow(false);
            button.current?.focus();
          }}
        />
      )}
      {toast && (
        <aside className="calendar-toast" role="status">
          <CalendarClock size={21} />
          <div>
            <small>Calendário pessoal</small>
            <strong>
              {toast.count > 1 ? toast.count + ' lembretes na sua agenda' : toast.item.snapshot.title}
            </strong>
            <p>{toast.count === 1 ? reason(toast.item) : 'Consulte os detalhes na central.'}</p>
            <button
              onClick={() => {
                navigate(
                  toast.count > 1
                    ? '/notificacoes'
                    : '/calendario?id=' + toast.item.series_id + '&original=' + toast.item.original,
                );
                present(null);
              }}
            >
              Ver {toast.count > 1 ? 'notificações' : 'registro'}
            </button>
            {toast.count === 1 && (
              <>
                <button
                  onClick={() => {
                    present({ ...toast, snoozing: !toast.snoozing });
                  }}
                >
                  Lembrar mais tarde
                </button>
                {toast.item.snapshot.type === 'Tarefa' && (
                  <button onClick={() => toastAction('complete')}>Concluir</button>
                )}
              </>
            )}
            {toast.snoozing && <SnoozeOptions save={(until) => toastAction('snooze', until)} />}
            {toast.error && <p role="alert">{toast.error}</p>}
          </div>
          <button aria-label="Fechar aviso" onClick={() => present(null)}>
            <X size={15} />
          </button>
        </aside>
      )}
    </div>
  );
}
