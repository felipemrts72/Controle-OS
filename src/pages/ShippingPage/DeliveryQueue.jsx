import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, apiErrorMessage } from '../../services/api.js';
import { deliveryModes } from '../../../shared/saleDelivery.js';
import '../CommercialSalesPage/Delivery.css';
const stages = {
  all: 'Todas',
  prepare: 'Aguardando preparação',
  pickup: 'Aguardando retirada',
  send: 'Aguardando envio',
  done: 'Entregues ou retiradas',
};
const actions = {
  ready: 'Marcar como pronto para retirada',
  pickup: 'Registrar retirada',
  dispatch: 'Registrar envio',
};
function localTime() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export function DeliveryQueue({ canConfirm }) {
  const [stage, filter] = useState('all'),
    [page, paginate] = useState(1),
    [rows, load] = useState(null),
    [error, fail] = useState(''),
    [draft, edit] = useState(null),
    [busy, wait] = useState(false),
    [rev, refresh] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    load(null);
    fail('');
    api
      .get('/shipping/fulfillment', { params: { stage, page }, signal: c.signal })
      .then((r) => load(r.data))
      .catch((e) => {
        if (!c.signal.aborted) fail(apiErrorMessage(e));
      });
    return () => c.abort();
  }, [stage, page, rev]);
  function start(l, kind, n) {
    fail('');
    edit({
      item: l.item_id,
      key: crypto.randomUUID(),
      kind,
      quantity: n,
      recipient: l.delivery?.recipient || '',
      notes: '',
      date: localTime(),
    });
  }
  async function save(e) {
    e.preventDefault();
    if (busy) return;
    wait(true);
    fail('');
    try {
      await api.post('/shipping/fulfillment/' + draft.item, {
        ...draft,
        date: new Date(draft.date).toISOString(),
      });
      edit(null);
      refresh((v) => v + 1);
    } catch (e) {
      fail(apiErrorMessage(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="panel delivery-panel delivery-queue">
      <h2>Entregas e retiradas</h2>
      <nav aria-label="Situação da entrega">
        {Object.entries(stages).map(([key, title]) => (
          <button
            className="button"
            key={key}
            aria-pressed={key === stage}
            onClick={() => {
              filter(key);
              paginate(1);
              edit(null);
            }}
          >
            {title}
          </button>
        ))}
      </nav>
      {error && <p role="alert">{error}</p>}
      {!rows && !error && <p>Carregando itens…</p>}
      {rows?.length === 0 && <p>Nenhum produto nesta situação.</p>}
      {rows?.slice(0, 30).map((l) => (
        <article key={l.item_id}>
          <strong>{l.product}</strong>
          <p>
            CV-{String(l.sale_number).padStart(6, '0')} · {l.customer} · {deliveryModes[l.mode]}
          </p>
          <p>
            {stages[l.stage]} · {Number(l.quantity)} {l.unit}
            {l.promised_date &&
              ' · Previsão ' + String(l.promised_date).slice(0, 10).split('-').reverse().join('/')}
          </p>
          {l.mode === 'retirada' && (
            <p>
              Preparado: {Number(l.ready)} · Retirado: {Number(l.picked)} · Pendente:{' '}
              {Number(l.quantity) - Number(l.picked)}
            </p>
          )}
          <div className="actions">
            {canConfirm &&
              !l.manufacturing_pending &&
              l.mode === 'retirada' &&
              Number(l.ready) < Number(l.quantity) && (
                <button className="button" onClick={() => start(l, 'ready', l.quantity - l.ready)}>
                  {actions.ready}
                </button>
              )}
            {canConfirm && l.mode === 'retirada' && Number(l.ready) > Number(l.picked) && (
              <button
                className="button button_primary"
                onClick={() => start(l, 'pickup', l.ready - l.picked)}
              >
                {actions.pickup}
              </button>
            )}
            {canConfirm && l.stage === 'send' && !Number(l.volumes) && (
              <button className="button" onClick={() => start(l, 'dispatch', l.quantity - l.sent)}>
                {actions.dispatch}
              </button>
            )}
            {l.stage === 'send' && Number(l.volumes) > 0 && (
              <a className="button" href={'?venda=' + encodeURIComponent(l.order_number)}>
                Conferir volumes
              </a>
            )}
            <Link to={'/comercial/vendas/' + l.sale_id + '?aba=shipping'}>Abrir venda</Link>
          </div>
          {draft?.item === l.item_id && (
            <form className="delivery-entry" onSubmit={save}>
              <h3>{actions[draft.kind]}</h3>
              <label>
                Quantidade
                <input
                  type="number"
                  min="0.000001"
                  step="any"
                  required
                  value={draft.quantity}
                  onChange={(e) => edit({ ...draft, quantity: e.target.value })}
                />
              </label>
              <label>
                Data e hora
                <input
                  type="datetime-local"
                  required
                  value={draft.date}
                  onChange={(e) => edit({ ...draft, date: e.target.value })}
                />
              </label>
              {draft.kind === 'pickup' && (
                <label>
                  Nome de quem retirou
                  <input
                    required
                    maxLength={250}
                    value={draft.recipient}
                    onChange={(e) => edit({ ...draft, recipient: e.target.value })}
                  />
                </label>
              )}
              <label>
                Observações
                <textarea
                  maxLength={2000}
                  value={draft.notes}
                  onChange={(e) => edit({ ...draft, notes: e.target.value })}
                />
              </label>
              {error && <p role="alert">{error}</p>}
              <div className="actions">
                <button className="button" type="button" disabled={busy} onClick={() => edit(null)}>
                  Cancelar
                </button>
                <button className="button button_primary" disabled={busy}>
                  Confirmar
                </button>
              </div>
            </form>
          )}
        </article>
      ))}
      {(page > 1 || rows?.length > 30) && (
        <footer>
          <button className="button" disabled={page === 1} onClick={() => paginate(page - 1)}>
            Anterior
          </button>
          <button className="button" disabled={!rows || rows.length < 31} onClick={() => paginate(page + 1)}>
            Próxima
          </button>
        </footer>
      )}
    </section>
  );
}
