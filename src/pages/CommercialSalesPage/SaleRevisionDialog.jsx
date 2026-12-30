import {ManualBankResolution} from '../../components/ManualBankResolution.jsx';
import {creditCardSummary} from '../../../shared/creditCard.js';
import { useEffect, useRef, useState } from 'react';
import { api, apiErrorMessage } from '../../services/api.js';
import { allowed, money, date } from './SalesPage.jsx';
import { upload } from './SaleActions.jsx';
import { PAYMENT_TYPES } from '../CommercialQuotesPage/quoteUi.js';
import { localDay, shiftMonth } from '../../../shared/calendar.js';
export const titles = {
  cancel: 'Cancelar venda',
  revert: 'Reverter para orçamento',
  terms: 'Editar condições de pagamento',
  receipt: 'Editar recebimento',
  date: 'Alterar previsão de entrega',
  info: 'Editar venda',
};
const day = () => localDay('America/Cuiaba');
const methods = ['Pix', 'Transferência bancária', 'Dinheiro', 'Cartão', 'Boleto', 'Cheque', 'Outra'];
function Conditions({ lines, setLines, left, full }) {
  const [count, setCount] = useState(3),
    [first, setFirst] = useState(day()),
    [entry, setEntry] = useState('0');
  const line = (amount, due, n) => ({
    amount,
    description: n === 0 ? 'Entrada' : 'Parcela ' + n,
    due,
    method: 'pix',
    notes: '',
  });
  const onlyCards=lines.length>0&&lines.every(x=>x.method==='credit_card');
  const distributed = lines.reduce((sum, x) => sum + Math.round(Number(x.amount || 0) * 100), 0);
  const patch = (i, v) => setLines(lines.map((x, j) => (i === j ? { ...x, ...v } : x)));
  const rest = Math.round(left * 100) - Math.round(Number(entry) * 100);
  function split() {
    const rows = [];
    if (Number(entry) > 0) rows.push(line(Number(entry).toFixed(2), first, 0));
    if (rest > 0)
      for (let i = 0; i < count; i++)
        rows.push(
          line(
            ((Math.floor(rest / count) + (i < rest % count ? 1 : 0)) / 100).toFixed(2),
            shiftMonth(first, i + (Number(entry) > 0 ? 1 : 0)),
            i + 1,
          ),
        );
    setLines(rows);
  }
  return (
    <>
      <p>
        As parcelas já recebidas ficam preservadas. Distribua o saldo de <strong>{money(left)}</strong>.
      </p>
      {!onlyCards&&<>
      <div className="sh-fields">
        <label>
          Entrada (R$)
          <input
            type="number"
            min="0"
            max={left}
            step=".01"
            value={entry}
            onChange={(e) => setEntry(e.target.value)}
          />
        </label>
        <label>
          Quantidade de parcelas
          <input
            type="number"
            min="1"
            max="120"
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
          />
        </label>
        <label>
          Primeiro vencimento
          <input type="date" value={first} onChange={(e) => setFirst(e.target.value)} />
        </label>
      </div>
      <div className="sh-actions">
        <button
          type="button"
          disabled={
            !first || !Number.isInteger(count) || count < 1 || count > 120 || rest < 0 || Number(entry) < 0
          }
          onClick={split}
        >
          Dividir saldo
        </button>
        <button type="button" onClick={() => setLines([])}>
          Saldo à vista
        </button>
      </div>
      </>}
      {lines.map((x, i) => (
        <fieldset key={i}>
          <legend>{x.method==='credit_card'?'Cartão de crédito':x.description || 'Parcela ' + (i + 1)}</legend>
          <div className="sh-fields">
            <label>
              Descrição
              <input
                value={x.description}
                maxLength={160}
                onChange={(e) => patch(i, { description: e.target.value })}
              />
            </label>
            <label>
              Valor (R$)
              <input
                required
                type="number"
                min=".01"
                step=".01"
                value={x.amount}
                onChange={(e) => patch(i, { amount: e.target.value })}
              />
            </label>
            {x.method!=='credit_card'&&            <label>
              Percentual do total
              <input
                type="number"
                min="0"
                max="100"
                step="any"
                value={Number(((Number(x.amount || 0) * 100) / full || 0).toFixed(4))}
                onChange={(e) => patch(i, { amount: ((full * Number(e.target.value)) / 100).toFixed(2) })}
              />
            </label>
}
            <label>
              {x.method==='bank_slip'?'Vencimento':'Data do pagamento'}
              <input disabled={x.method==='pix_dynamic'} type="date" value={x.due || ''} onChange={(e) => patch(i, { due: e.target.value })} />
            </label>
            <label>
              Forma
              <select value={x.method} onChange={(e) => patch(i, { method: e.target.value,installment_count:1 })}>
                {PAYMENT_TYPES.map(([v, n]) => (
                  <option key={v} value={v}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            {x.method==='credit_card'&&<><label>Parcelas<input type="text" inputMode="numeric" pattern="[0-9]*" required value={x.installment_count??1} onChange={e=>patch(i,{installment_count:e.target.value})}/></label><p role="status">Cartão de crédito — {creditCardSummary(x.amount,x.installment_count||1)}</p></>}
            <label>
              Observação
              <input value={x.notes} onChange={(e) => patch(i, { notes: e.target.value })} />
            </label>
          </div>
          <button type="button" onClick={() => setLines(lines.filter((_, j) => j !== i))}>
            Remover parcela
          </button>
        </fieldset>
      ))}
      {!lines.length && (
        <p>{left > 0 ? 'Saldo integral à vista na data de hoje.' : 'Venda integralmente recebida.'}</p>
      )}
      {left > 0 && (
        <button
          type="button"
          onClick={() =>
            setLines([
              ...lines,
              line(Math.max(0, left - distributed / 100).toFixed(2), first, lines.length + 1),
            ])
          }
        >
          Adicionar parcela
        </button>
      )}
      <p>
        Distribuído {money(lines.length ? distributed / 100 : left)} · Diferença{' '}
        {money(lines.length ? left - distributed / 100 : 0)}
      </p>
    </>
  );
}
export function SaleRevisionDialog({ h, path, action, receipt, close, saved }) {
  const ref = useRef(null),
    pending = useRef(false),
    [ctx, context] = useState(null),
    [users, setUsers] = useState([]),
    [v, set] = useState({ reason: '', target: '' }),
    [lines, setLines] = useState([]),
    [file, pick] = useState(null),
    [recorded, mark] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState('');
  const critical = ['cancel', 'revert'].includes(action);
  const patch = (o) => set((p) => ({ ...p, ...o }));
  useEffect(() => {
    ref.current.showModal();
    const c = new AbortController();
    Promise.all([
      api.get(path + '/revision', { signal: c.signal }),
      action === 'info' ? api.get(path + '/responsibles', { signal: c.signal }) : null,
    ])
      .then(([{ data }, people]) => {
        context(data);
        setUsers(people?.data || []);
        const r = data.receipts?.find((x) => x.id === receipt);
        patch({
          ...data,
          date: action === 'receipt' ? r?.received_on : (data.date || '').slice(0, 10),
          receipt,
          amount: r?.amount,
          method: r?.method,
          note: r?.note || '',
          reason: '',
          target: '',
        });
        setLines(
          (data.schedule || [])
            .filter((x) => Number(x.remaining) > 0)
            .map((x) => ({
              amount: x.remaining,
              description: x.description,
              method: x.method || 'cash',installment_count:x.installment_count??1,
              due: x.due,
              notes: x.notes || '',
            })),
        );
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(apiErrorMessage(e));
      });
    return () => c.abort();
  }, [path, action, receipt]);
  const cancelCharges = action === 'cancel' && allowed('finance.charges.cancel') && ctx?.charges?.length > 0;
  const blockers = (ctx?.blockers || []).filter(message => !cancelCharges || !message.startsWith('Cancele as cobranças pendentes;'));
  async function submit(e) {
    e.preventDefault();
    if (pending.current) return;
    pending.current = true;
    wait(true);
    fail('');
    try {
      if (!recorded) {
        const {
          token,
          date,
          contact,
          reference,
          delivery,
          notes,
          responsible,
          receipt,
          amount,
          method,
          note,
          target,
          keepCredit,
          closeOrder,
        } = v;
        await api.post(path + '/revision/' + action, {
          token,
          date,
          contact,
          reference,
          delivery,
          notes,
          responsible,
          receipt,
          amount,
          method,
          note,
          target,
          keepCredit,
          closeOrder,
          confirmed: critical,
          cancelCharges,
          confirmImmediate: v.confirmImmediate === true,
          lines,
          reason: [v.suggestion, v.reason].filter(Boolean).join(' · '),
        });
        mark(true);
      }
      if (file) await upload(path, file, true, receipt, true);
      saved(action);
    } catch (e) {
      fail(apiErrorMessage(e));
    } finally {
      pending.current = false;
      wait(false);
    }
  }
  const input = (key, label, type = 'text', props = {}) => (
    <label>
      {label}
      <input type={type} value={v[key] ?? ''} onChange={(e) => patch({ [key]: e.target.value })} {...props} />
    </label>
  );
  return (
    <dialog
      className="sh-dialog"
      ref={ref}
      aria-label={titles[action]}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        <header>
          <small>
            Venda #{h.sale_number} · {h.customer_name_snapshot}
          </small>
          <h2>{titles[action]}</h2>
        </header>
        <div className="sh-dialog-body">
          {!ctx && !error && <p>Consultando a venda…</p>}
          {ctx && (
            <>
              {allowed('finance') && (critical || action === 'terms') && (
                <div className="sh-summary">
                  {[
                    ['Total', money(h.total)],
                    ['Recebido registrado', h.tracked ? money(ctx.total) : 'Sem histórico'],
                    ['Saldo', money(h.balance)],
                  ].map(([k, val]) => (
                    <div key={k}>
                      <small>{k}</small>
                      <strong>{val}</strong>
                    </div>
                  ))}
                </div>
              )}
              {critical && (
                <>
                  <p>
                    {action === 'cancel'
                      ? 'A negociação será encerrada. O orçamento, os documentos e os lançamentos financeiros permanecerão disponíveis.'
                      : 'A conversão será arquivada. O orçamento #' +
                        h.commercial_number +
                        ' voltará à edição com seus produtos e planejamento.'}
                  </p>
                  <p>
                    {h.production || 'Produção com acesso restrito'} ·{' '}
                    {h.shipping || 'Expedição com acesso restrito'}
                  </p>
                  {ctx.tasks.length > 0 && (
                    <details>
                      <summary>{ctx.tasks.length} tarefas da ordem</summary>
                      {ctx.tasks.map((t) => (
                        <p key={t.id}>
                          {t.task_name} · {Number(t.completed_quantity)} de {Number(t.quantity)} produzidos ·{' '}
                          {t.status === 'ready'
                            ? 'Concluída'
                            : t.is_released
                              ? 'Liberada'
                              : 'Aguardando componentes'}
                        </p>
                      ))}
                    </details>
                  )}
                  {action==='cancel'&&ctx.charges.map(c=><ManualBankResolution key={c.id} charge={{...c,sale_number:h.sale_number,customer_name_snapshot:h.customer_name_snapshot}} saved={async()=>{const {data}=await api.get(path+'/revision');context(data);patch({token:data.token});}}/>)}
                  {cancelCharges&&<p role="status">Esta venda possui {ctx.charges.length} cobrança(s) bancária(s). Ao confirmar, as cobranças serão canceladas e conferidas na instituição antes do cancelamento da venda.</p>}
                  {blockers.map((x) => (
                    <p role="alert" key={x}>
                      {x}
                    </p>
                  ))}
                  {ctx.orderActive && !blockers.length && (
                    <label className="sh-check">
                      <input
                        required
                        type="checkbox"
                        onChange={(e) => patch({ closeOrder: e.target.checked })}
                      />
                      Confirmo retirar as demandas não iniciadas da programação.
                    </label>
                  )}
                  {Number(ctx.total) > 0 && (
                    <label className="sh-check">
                      <input
                        required
                        type="checkbox"
                        onChange={(e) => patch({ keepCredit: e.target.checked })}
                      />
                      {action === 'revert'
                        ? 'Preservar o crédito para conferência na próxima aprovação.'
                        : 'Manter os recebimentos no histórico financeiro da venda cancelada.'}
                    </label>
                  )}
                  <label>
                    Motivo
                    <select
                      required
                      aria-label="Motivo"
                      value={v.suggestion || ''}
                      onChange={(e) => patch({ suggestion: e.target.value })}
                    >
                      <option value="">Selecione</option>
                      {[
                        'Desistência do cliente',
                        'Erro no lançamento',
                        'Venda duplicada',
                        'Negociação cancelada',
                        'Alteração do pedido',
                        'Outro motivo',
                      ].map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                  </label>
                  {input('reason', 'Complemento', 'text', { required: v.suggestion === 'Outro motivo' })}
                </>
              )}
              {action === 'info' && (
                <>
                  <div className="sh-fields">
                    {input('contact', 'Telefone de contato')}
                    {input('reference', 'Pedido do cliente')}
                    <label>
                      Responsável comercial
                      <select
                        value={v.responsible || ''}
                        onChange={(e) => patch({ responsible: e.target.value })}
                      >
                        <option value="">Não informado</option>
                        {users.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {input('notes', 'Observações comerciais')}
                  {input('delivery', 'Informações de entrega')}
                  <p>Para alterar produtos, preços ou quantidades, use Reverter para orçamento.</p>
                </>
              )}
              {action === 'date' &&
                input('date', 'Previsão de entrega', 'date', { required: ctx.orderActive })}
              {action === 'terms' && (<><p>Ao confirmar, pagamentos manuais com data de hoje serão registrados como recebidos. Datas futuras, boletos e Pix integrado continuam pendentes.</p><label className="sh-check"><input type="checkbox" required checked={v.confirmImmediate===true} onChange={e=>patch({confirmImmediate:e.target.checked})}/>Confirmo as condições e os pagamentos efetivamente realizados hoje.</label><Conditions
                  {...{ lines, setLines }}
                  left={Number(h.total) - Number(ctx.total)}
                  full={Number(h.total)}
                /></>
              )}
              {action === 'receipt' && (
                <>
                  <div className="sh-fields">
                    {input('amount', 'Valor recebido (R$)', 'number', {
                      required: true,
                      min: '.01',
                      step: '.01',
                    })}
                    {input('date', 'Data do recebimento', 'date', { required: true, max: day() })}
                    <label>
                      Forma de pagamento
                      <select value={v.method} onChange={(e) => patch({ method: e.target.value })}>
                        {methods.map((n) => (
                          <option key={n}>{n}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Distribuição nas parcelas
                      <select
                        value={v.target}
                        onChange={(e) => patch({ target: e.target.value })}
                        required={
                          Number(v.amount) !== Number(ctx.receipts.find((x) => x.id === receipt)?.amount)
                        }
                      >
                        <option value="">Manter distribuição</option>
                        <option value="auto">Redistribuir por vencimento</option>
                        {ctx.schedule.map((x) => (
                          <option key={x.installment} value={x.installment}>
                            {x.description} · {x.number || 1} · {date(x.due)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {input('note', 'Observação')}
                  {input('reason', 'Motivo da correção', 'text', {
                    required: Number(v.amount) !== Number(ctx.receipts.find((x) => x.id === receipt)?.amount),
                  })}
                  {allowed('attach') && (
                    <label>
                      Substituir comprovante
                      <input
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png"
                        onChange={(e) => pick(e.target.files[0])}
                      />
                    </label>
                  )}
                  {recorded && <p>Correção salva. Conclua o envio do comprovante.</p>}
                </>
              )}
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
        <footer>
          <button type="button" disabled={busy} onClick={close}>
            Cancelar
          </button>
          <button
            className={critical ? 'sh-danger' : 'button_primary'}
            disabled={!ctx || busy || (critical && blockers.length > 0)}
          >
            {busy
              ? (cancelCharges ? 'Consultando e confirmando cancelamento bancário…' : 'Salvando…')
              : critical
                ? (cancelCharges ? 'Cancelar cobranças e venda' : 'Confirmar ' + (action === 'cancel' ? 'cancelamento' : 'reversão'))
                : 'Salvar'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
