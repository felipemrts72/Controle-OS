import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, SlidersHorizontal, ChevronRight, ArrowDownUp } from 'lucide-react';
import { api, getStoredUser, apiErrorMessage } from '../../services/api.js';
import { canAccessPermission } from '../../utils/permissions.js';
import { formatMoney } from '../CommercialQuotesPage/quoteUi.js';
import { addDays, weekday, localDay } from '../../../shared/calendar.js';
import './CommercialSales.css';
export const allowed = (p) =>
  canAccessPermission(getStoredUser(), p.includes('.') ? p : 'commercial.sales.' + p);
export const money = (v) => (v == null ? '—' : formatMoney(v));
export const date = (v) =>
  v
    ? String(v).length === 10
      ? v.split('-').reverse().join('/')
      : new Date(v).toLocaleDateString('pt-BR', { timeZone: 'America/Cuiaba' })
    : '—';
export function useSaleData(path, version = 0) {
  const [state, set] = useState({});
  useEffect(() => {
    const c = new AbortController();
    const t = setTimeout(
      () =>
        api
          .get(path, { signal: c.signal })
          .then(({ data }) => {
            if (!c.signal.aborted) set({ path, version, data });
          })
          .catch((e) => {
            if (!c.signal.aborted) set({ path, version, error: apiErrorMessage(e) });
          }),
      120,
    );
    return () => {
      clearTimeout(t);
      c.abort();
    };
  }, [path, version]);
  return state.path === path && state.version === version ? state : {};
}
export function PeriodProgress({ row }) {
  return row.tasks > 0 ? (
    <div className="sh-progress">
      <span>
        {row.done} de {row.tasks} tarefas
      </span>
      <progress value={row.done} max={row.tasks} />
    </div>
  ) : (
    row.production || '—'
  );
}
function range(choice) {
  const now = localDay('America/Cuiaba'),
    first = now.slice(0, 7) + '-01',
    startWeek = addDays(now, -((weekday(now) + 6) % 7));
  const prev = addDays(first, -1);
  const nextMonth = addDays(first, 32).slice(0, 7) + '-01';
  return (
    {
      Hoje: [now, now],
      'Esta semana': [startWeek, addDays(startWeek, 6)],
      'Este mês': [first, addDays(nextMonth, -1)],
      'Mês anterior': [prev.slice(0, 7) + '-01', prev],
      'Este ano': [now.slice(0, 4) + '-01-01', now.slice(0, 4) + '-12-31'],
    }[choice] || ['', '']
  );
}
export function SalesPage() {
  const [q, set] = useState({ page: 1, sort: 'date', status: 'confirmed' }),
    [period, periodSet] = useState('Todo o período'),
    [filters, show] = useState(false),
    [version, retry] = useState(0);
  const update = (patch) => set((old) => ({ ...old, page: 1, ...patch }));
  const { data, error } = useSaleData('/commercial/sales/hub?' + new URLSearchParams(q), version);
  const finance = allowed('finance'),
    prod = allowed('orders.view'),
    ship = allowed('shipping.view');
  const metrics = [
    ['Vendas confirmadas', 'active_count', {status:'confirmed'}],
    ...(finance
      ? [
          ['Valor total vendido', 'total', {}],
          ['Recebido registrado', 'received', { quick: 'received' }],
          ['Saldo a receber', 'balance', { quick: 'balance' }],
        ]
      : []),
    ...(prod ? [['Em fabricação', 'making', { production: 'Em fabricação' }]] : []),
    ...(ship
      ? [
          ['Aguardando expedição', 'waiting', { shipping: 'Aguardando expedição' }],
          ['Entrega atrasada', 'late', { quick: 'late' }],
        ]
      : []),
  ];
  const options = (key, label, list) => (
    <label>
      {label}
      <select value={q[key] || ''} onChange={(e) => update({ [key]: e.target.value })}>
        <option value="">Todas</option>
        {list.map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </label>
  );
  const field = (key, label, type) => (
    <label>
      {label}
      <input type={type} value={q[key] || ''} onChange={(e) => update({ [key]: e.target.value })} />
    </label>
  );
  return (
    <section className="page sh">
      <header className="sh-title">
        <div>
          <small>Comercial</small>
          <h1>Vendas</h1>
        </div>
        <label className="sh-period">
          Período da venda
          <select
            value={period}
            onChange={(e) => {
              const v = e.target.value;
              periodSet(v);
              const [from, to] = range(v);
              update({ from, to });
            }}
          >
            {[
              'Todo o período',
              'Hoje',
              'Esta semana',
              'Este mês',
              'Mês anterior',
              'Este ano',
              'Personalizado',
            ].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      </header>
      <div className="sh-metrics">
        {metrics.map(([name, key, filter]) => (
          <button
            key={key}
            type="button"
            aria-pressed={
              Object.keys(filter).length > 0 && Object.entries(filter).every(([k, v]) => q[k] === v)
            }
            onClick={() => {
              const keys = Object.keys(filter);
              if (keys.length) {
                const k = keys[0];
                update({ [k]: q[k] === filter[k] ? '' : filter[k] });
              } else update({ quick: '', production: '', shipping: '' });
            }}
          >
            <span>{name}</span>
            <strong>
              {!data
                ? '—'
                : ['total', 'balance', 'received'].includes(key)
                  ? money(data.stats[key])
                  : data.stats[key]}
            </strong>
          </button>
        ))}
      </div>
      {data?.stats.unknown > 0 && (
        <small>
          {data.stats.unknown} venda(s) sem histórico financeiro anterior. Recebido e saldo somam somente
          vendas com controle conhecido.
        </small>
      )}
      <section className="sh-panel">
        <div className="sh-tools">
          <label className="sh-search">
            <Search size={17} />
            <input
              aria-label="Pesquisar vendas"
              placeholder="Venda, orçamento, cliente ou produto"
              value={q.search || ''}
              onChange={(e) => update({ search: e.target.value })}
            />
          </label>
          <button aria-expanded={filters} onClick={() => show(!filters)}>
            <SlidersHorizontal size={16} />
            Filtros
          </button>
          <label className="sh-sort">
            <ArrowDownUp size={16} />
            <select
              aria-label="Ordenar vendas"
              value={q.sort}
              onChange={(e) => update({ sort: e.target.value })}
            >
              {[
                ['date', 'Mais recentes'],
                ['old', 'Mais antigas'],
                ['delivery', 'Entrega mais próxima'],
                ['deliveryDesc', 'Entrega mais distante'],
                ...(finance
                  ? [
                      ['value', 'Maior valor'],
                      ['valueAsc', 'Menor valor'],
                    ]
                  : []),
              ].map(([v, n]) => (
                <option key={v} value={v}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>
        {(filters || period === 'Personalizado') && (
          <div className="sh-fields">
            {period === 'Personalizado' && (
              <>
                {field('from', 'Venda de', 'date')}
                {field('to', 'Venda até', 'date')}
              </>
            )}
            {filters && (
              <>
                {field('deliveryFrom', 'Entrega de', 'date')}
                {field('deliveryTo', 'Entrega até', 'date')}
                {field('responsible', 'Responsável comercial', 'search')}
                {options('origin','Origem',[['pdv','Venda direta / PDV'],['quote','Conversão de orçamento']])}
                {options('status', 'Comercial', [
                  ['confirmed', 'Confirmada'],
                  ['cancelled', 'Cancelada'],['reverted','Conversão revertida'],
                ])}
                {[
                  [
                    finance,
                    'financial',
                    'Financeiro',
                    [
                      'A receber',
                      'Parcialmente recebido',
                      'Recebido integralmente',
                      'Em atraso',
                      'Sem histórico financeiro',
                    ],
                  ],
                  [
                    prod,
                    'production',
                    'Produção',
                    [
                      'Aguardando geração',
                      'Sem fabricação',
                      'Em fabricação',
                      'Fabricação concluída',
                      'Ordem excluída',
                    ],
                  ],
                  [
                    ship,
                    'shipping',
                    'Expedição',
                    [
                      'Sem registro',
                      'Aguardando fabricação',
                      'Aguardando expedição',
                      'A definir','Aguardando preparação','Aguardando retirada','Retirada parcial','Retirado','Parcialmente expedido',
                      'Expedido',
                    ],
                  ],
                ].map(
                  ([ok, key, label, values]) =>
                    ok && (
                      <div key={key}>
                        {options(
                          key,
                          label,
                          values.map((v) => [v, v]),
                        )}
                      </div>
                    ),
                )}
              </>
            )}
          </div>
        )}
        {Object.entries(q).some(
          ([k, v]) => v && !(k === 'status' && v === 'confirmed') && !['page', 'sort'].includes(k),
        ) && (
          <button
            className="sh-clear"
            onClick={() => {
              set({ page: 1, sort: q.sort, status: 'confirmed' });
              periodSet('Todo o período');
            }}
          >
            Limpar filtros
          </button>
        )}
        {error ? (
          <p role="alert">
            {error} <button onClick={() => retry(version + 1)}>Tentar novamente</button>
          </p>
        ) : !data ? (
          <div className="sh-loading" role="status">
            Carregando vendas…
          </div>
        ) : !data.rows.length ? (
          <p className="sh-empty">Nenhuma venda corresponde aos filtros selecionados.</p>
        ) : (
          <div className="sh-list">
            {data.rows.map((row) => (
              <article key={row.id}>
                <div>
                  <small>
                    Venda #{row.sale_number} · {date(row.approved_at)}
                  </small>
                  <div className="sh-sale-statuses"><span className={'sh-status sh-status--'+(row.status==='confirmed'?'confirmed':row.status==='cancelled'?'danger':'pending')}>{{confirmed:'Confirmada',cancelled:'Cancelada',reverted:'Conversão revertida'}[row.status]||row.status}</span>{finance&&<span className={'sh-status sh-status--'+(row.overdue?'danger':row.financial==='Recebido integralmente'?'received':'pending')}>{row.overdue?'Em atraso · ':''}{row.financial}</span>}</div>
                  <strong>{row.customer_name_snapshot}</strong>
                  <small>{row.origin==='pdv'?'Venda direta / PDV':'Orçamento #'+row.commercial_number}</small>
                </div>
                <div>
                  <small>Previsão de entrega</small>
                  {date(row.promised_date)}
                  {ship && <small>{row.shipping}</small>}
                </div>
                {finance && (
                  <div>
                    <small>Valor da venda</small>
                    <strong>{money(row.total)}</strong>
                    <small>
                      {row.financial}
                      {row.overdue ? ' · Em atraso' : ''}
                    </small>
                  </div>
                )}
                {prod && (
                  <div>
                    <small>Produção</small>
                    <PeriodProgress row={row} />
                  </div>
                )}
                <Link aria-label={'Abrir venda ' + row.sale_number} to={'/comercial/vendas/' + row.id}>
                  Abrir venda <ChevronRight size={15} />
                </Link>
              </article>
            ))}
          </div>
        )}
        {data && (
          <footer className="sh-pager">
            <span>
              {data.stats.count} venda(s) · Página {q.page} de {Math.max(1, Math.ceil(data.stats.count / 25))}
            </span>
            <button disabled={q.page === 1} onClick={() => update({ page: q.page - 1 })}>
              Anterior
            </button>
            <button disabled={q.page * 25 >= data.stats.count} onClick={() => update({ page: q.page + 1 })}>
              Próxima
            </button>
          </footer>
        )}
      </section>
    </section>
  );
}
