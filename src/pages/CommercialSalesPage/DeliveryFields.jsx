import { useEffect, useState } from 'react';
import { api, apiErrorMessage } from '../../services/api.js';
import { deliveryModes, addressSuggestion, customerDelivery } from '../../../shared/saleDelivery.js';
import './Delivery.css';
export function DeliveryFields({ value, onChange, customer, identify = false, showLogistics = true, simple = false }) {
  const d = customerDelivery(value, customer),
    ship = ['transportadora', 'frota_propria'].includes(d.mode);
  const patch = (v) => onChange({ ...d, ...v });
  const suggested = addressSuggestion(customer);
  const different = d.different_address === true;
  const field = (key, title) => (
    <label key={key}>
      {title}
      <input
        maxLength={key === 'state' ? 2 : 250}
        value={d[key] || ''}
        onChange={(e) => patch({ [key]: e.target.value })}
      />
    </label>
  );
  return (
    <div className="delivery-fields">
      <label>
        Modalidade de entrega
        <select value={d.mode} onChange={(e) => patch({ mode: e.target.value })}>
          {Object.entries(deliveryModes).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {identify && field('customer', 'Nome do cliente para a entrega')}
      {ship && (
        <>
          <label><input type="checkbox" checked={different} onChange={e=>patch(e.target.checked?{different_address:true}:{...suggested,different_address:false})}/> Endereço de entrega diferente do endereço do cliente</label>
          {!different && <p>{[suggested.address,suggested.city,suggested.state,suggested.zip].filter(Boolean).join(' · ') || 'Cliente sem endereço cadastrado. O orçamento pode ser emitido normalmente.'}</p>}
          {different && <>{field('address', 'Endereço de entrega')}{field('city', 'Cidade')}{field('state', 'UF')}{field('zip', 'CEP')}</>}
          {!simple && d.mode === 'transportadora' && field('carrier', 'Transportadora')}
          {!simple && field('contact', 'Contato do destinatário')}
          {showLogistics&&<><label>Peso estimado informado (kg)<input type="text" inputMode="decimal" value={d.estimated_weight_kg??''} onChange={e=>patch({estimated_weight_kg:e.target.value})}/></label><label>Peso bruto (kg)<input type="text" inputMode="decimal" value={d.gross_weight_kg??''} onChange={e=>patch({gross_weight_kg:e.target.value})}/></label><label>Volumes estimados<input type="number" min="1" step="1" value={d.volume_quantity??''} onChange={e=>patch({volume_quantity:e.target.value})}/></label></>}
        </>
      )}
      {d.mode === 'retirada' && field('recipient', 'Pessoa prevista para retirada')}
      {d.mode === 'a_definir' && <p>A expedição ficará pendente até a definição da entrega.</p>}
      <label>
        Observações da entrega
        <textarea maxLength={2000} value={d.notes || ''} onChange={(e) => patch({ notes: e.target.value })} />
      </label>
    </div>
  );
}
export function SaleDelivery({ path, editable, onClose }) {
  const [info, set] = useState(null),
    [draft, edit] = useState(null),
    [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [saved, notify] = useState(''),
    [acknowledge, ack] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    api
      .get(path + '/delivery', { signal: c.signal })
      .then((r) => {
        set(r.data);
        edit(r.data.delivery);
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(apiErrorMessage(e));
      });
    return () => c.abort();
  }, [path]);
  async function save() {
    wait(true);
    fail('');
    try {
      const r = await api.put(path + '/delivery', { delivery: draft, previous: info.delivery, acknowledge });
      set({ ...info, delivery: r.data });
      edit(r.data);
      notify('Entrega atualizada.');
    } catch (e) {
      fail(apiErrorMessage(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="panel delivery-panel">
      <h3>Entrega e retirada</h3>
      {!info && !error && <p>Carregando entrega…</p>}
      {info && (
        <>
          {editable && info.status === 'confirmed' ? (
            <>
              <DeliveryFields
                value={draft}
                onChange={(v) => {
                  edit(v);
                  notify('');
                }}
                customer={info.customer_snapshot}
                identify={
                  !info.customer_name_snapshot || info.customer_name_snapshot === 'Cliente não identificado'
                }
              />
              {info.legacyPrepared && (
                <label>
                  <input type="checkbox" checked={acknowledge} onChange={(e) => ack(e.target.checked)} />{' '}
                  Confirmo a modalidade e o destino dos volumes preparados anteriormente:{' '}
                  {info.legacyPrepared}.
                </label>
              )}
              <button type="button" className="button button_primary" disabled={busy} onClick={save}>
                Salvar entrega
              </button>
            </>
          ) : (
            <p>{deliveryModes[info.delivery.mode]}</p>
          )}
          {info.history.map((x) => (
            <p key={x.id}>
              <strong>{{ pickup: 'Retirada', ready: 'Preparação', dispatch: 'Envio' }[x.kind]}</strong> ·{' '}
              {x.product} · {Number(x.quantity)} · {new Date(x.occurred_at).toLocaleString('pt-BR')} ·{' '}
              {x.actor_name}
              {x.recipient && ' · ' + x.recipient}
              {x.notes && ' · ' + x.notes}
            </p>
          ))}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {saved && <p role="status">{saved}</p>}
      {onClose && (
        <button className="button" onClick={onClose}>
          Fechar
        </button>
      )}
    </section>
  );
}
