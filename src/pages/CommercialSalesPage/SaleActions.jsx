import {ManualBankResolution} from '../../components/ManualBankResolution.jsx';
import { useEffect, useState } from 'react';
import { api, apiErrorMessage } from '../../services/api.js';
import { localDay } from '../../../shared/calendar.js';
import { PAYMENT_TYPES } from '../CommercialQuotesPage/quoteUi.js';
import { allowed, date, money } from './SalesPage.jsx';
import { asaasStatusLabel } from '../../../shared/asaasStatus.js';
import { downloadAuthenticatedFile, viewAuthenticatedPdf, printAuthenticatedPdf } from '../../utils/downloadAuthenticatedFile.js';
const forms = ['Pix', 'Transferência bancária', 'Dinheiro', 'Cartão', 'Boleto', 'Cheque', 'Outra'];
export async function download(url, name) {
  return downloadAuthenticatedFile(url,name);
}
export async function upload(path, file, financial, receipt, replace=false) {
  if (!file || file.size > 10 * 1024 * 1024) throw new Error('Escolha um PDF, JPG ou PNG de até 10 MB.');
  await api.post(path + '/documents', file, {
    headers: {
      'Content-Type': file.type,
      'x-name': encodeURIComponent(file.name),
      'x-replace-proof':replace?'1':'0',
      'x-financial': financial ? '1' : '0',
      ...(receipt ? { 'x-receipt': receipt } : {}),
    },
  });
}
const fileTypes = '.pdf,.jpg,.jpeg,.png';
function SaleChargePanel({saleId,schedule,refresh}) {
  const [charges,setCharges]=useState([]),[options,setOptions]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[version,reload]=useState(0);
  useEffect(()=>{if(!allowed('finance.receivables.view'))return;let active=true;Promise.all([api.get('/finance/charges',{params:{sale_id:saleId}}),api.get('/finance/charge-options')]).then(([c,o])=>{if(active){setCharges(c.data);setOptions(o.data)}}).catch(e=>active&&setError(apiErrorMessage(e)));return()=>{active=false}},[saleId,version]);
  if(!allowed('finance.receivables.view'))return null;
  async function perform(fn){setBusy(true);setError('');try{await fn();reload(v=>v+1)}catch(e){setError(apiErrorMessage(e))}finally{setBusy(false)}}
  return <section><h3>Cobranças bancárias</h3>{error&&<p role="alert">{error}</p>}{schedule.filter(s=>s.method==='bank_slip'||s.method==='pix'&&s.bank_account_id).map(slot=>{const charge=charges.find(c=>c.installment===slot.installment&&c.status!=='cancelled');const history=charges.filter(c=>c.installment===slot.installment&&c.manual_resolution&&c.status==='cancelled');const method=slot.method==='bank_slip'?'BOLETO':'PIX';const eligible=options.filter(o=>method==='BOLETO'?o.boleto_enabled:o.pix_enabled);const preferred=eligible.find(o=>o.account_id===slot.bank_account_id)||eligible.find(o=>method==='BOLETO'?o.default_boleto:o.default_pix)||eligible[0];return <div className="sh-line" key={slot.installment}><div><strong>{slot.description} · {method==='BOLETO'?'Boleto':'Pix dinâmico'}</strong><small>{charge?asaasStatusLabel(charge.status==='cancelled'?'cancelled':charge.external_status||charge.status):'Sem cobrança emitida'}</small>{charge?.failure&&<small role="alert">{charge.failure}</small>}</div><div className="sh-actions">{history.map(c=><ManualBankResolution key={c.id} charge={c}/>)}{charge&&<ManualBankResolution charge={charge} saved={()=>{reload(v=>v+1);refresh()}}/>}{charge?.payment_data?.bankSlipUrl&&<a className="button" href={charge.payment_data.bankSlipUrl} target="_blank" rel="noreferrer">Visualizar boleto</a>}{charge?.payment_data?.pix?.payload&&<button className="button" onClick={()=>navigator.clipboard.writeText(charge.payment_data.pix.payload)}>Copiar Pix</button>}{charge&&<button className="button" disabled={busy} onClick={()=>perform(()=>api.post('/finance/charges/'+charge.id+'/refresh'))}>Consultar situação</button>}{charge&&!['cancelled','received','confirmed'].includes(charge.status)&&allowed('finance.charges.cancel')&&<button className="button sh-critical" disabled={busy} onClick={()=>{const reason=window.prompt('Motivo do cancelamento da cobrança:');if(reason?.trim()&&window.confirm('Cancelar cobrança na instituição e preservar a venda?'))perform(()=>api.post('/finance/charges/'+charge.id+'/cancel',{confirmed:true,reason}))}}>Cancelar cobrança</button>}{charge?.payment_data?.identificationField&&<button className="button" onClick={()=>navigator.clipboard.writeText(charge.payment_data.identificationField)}>Copiar linha digitável</button>}{!charge&&Number(slot.remaining)>0&&allowed('finance.charges.issue')&&<button className="button button_primary" disabled={busy||!preferred} onClick={()=>perform(()=>api.post('/finance/sales/'+saleId+'/charges',{installment:slot.installment,integration_id:preferred.id,method,confirmed:true}))}>Emitir cobrança</button>}</div></div>})}</section>;
}
export function Finance({ h, data, path, refresh, opened, setOpen,start }) {
  const [draft, set] = useState(() => ({
      amount: '',
      date: localDay('America/Cuiaba'),
      method: 'Pix',
      installment: '',
      note: '',
      reviewed: false,
      distribute: false,
      key: crypto.randomUUID(),
    })),
    [file, pick] = useState(null),
    [stored, saveId] = useState(null),
    [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [correction, correct] = useState(null),
    [reason, why] = useState(''),[reverseType,setReverseType]=useState('');
  const patch = (v) => set((d) => ({ ...d, ...v }));
  const available = data.schedule.filter((x) => Number(x.remaining) > 0);
  async function run(fn) {
    if (busy) return;
    wait(true);
    fail('');
    try {
      await fn();
    } catch (e) {
      fail(e.response?.data?.message || e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <div className="sh-summary">
        {[
          ['Total', money(h.total)],
          ['Recebido registrado', money(h.received)],
          ['Saldo', money(h.balance)],
          ['Próximo vencimento', date(h.next_due)],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      {!h.tracked && (
        <p>
          Venda anterior ao controle de recebimentos. Confira os registros anteriores antes de iniciar o
          acompanhamento.
        </p>
      )}
      <div className="sh-bar"><h3>Condições de pagamento</h3>{allowed('terms')&&h.status==='confirmed'&&<button onClick={()=>start('terms')}>Editar condições de pagamento</button>}</div>
      {data.schedule.map((s) => (
        <div className="sh-line" key={s.installment}>
          <div>
            <strong>
              {s.description}
              {s.method==='credit_card'?' — '+(s.installment_count||1)+'x':s.number ? ' · Parcela ' + s.number : ''}
            </strong>
            <small>
              {PAYMENT_TYPES.find(([k]) => k === s.method)?.[1]}{' '}
              {s.percentage ? Number(s.percentage) + '%' : ''} {s.notes}
            </small>
          </div>
          <span>{s.method==='credit_card'?'Data do pagamento':'Vencimento'} {date(s.due)}</span>
          <strong>{money(s.amount)}</strong>
        </div>
      ))}
      <SaleChargePanel saleId={h.id} schedule={data.schedule} refresh={refresh}/>
      <div className="sh-bar">
        <h3>Recebimentos</h3>
        {!opened &&
          allowed('receive') &&
          h.status === 'confirmed' &&
          (!h.tracked || Number(h.balance) > 0) && (
            <button onClick={() => setOpen(true)}>Registrar recebimento</button>
          )}
      </div>
      {opened && allowed('receive') && (
        <form
          className="sh-form"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              let receipt = stored;
              if (!receipt) {
                receipt = (await api.post(path + '/receipts', draft)).data.id;
                saveId(receipt);
              }
              if (file) await upload(path, file, true, receipt);
              setOpen(false);
              refresh();
            });
          }}
        >
          <fieldset disabled={!!stored || busy}>
            <div className="sh-fields">
              <label>
                Valor recebido (R$)
                <input
                    autoFocus
                    required
                  type="number"
                  min=".01"
                  step=".01"
                  value={draft.amount}
                  onChange={(e) => patch({ amount: e.target.value })}
                />
              </label>
              <label>
                Data do recebimento
                <input
                  required
                  type="date"
                  max={localDay('America/Cuiaba')}
                  value={draft.date}
                  onChange={(e) => patch({ date: e.target.value })}
                />
              </label>
              <label>
                Forma de pagamento
                <select value={draft.method} onChange={(e) => patch({ method: e.target.value })}>
                  {forms.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label>
                Parcela
                <select value={draft.installment} onChange={(e) => patch({ installment: e.target.value })}>
                  <option value="">
                    {available.length > 1 ? 'Distribuir por vencimento' : 'Parcela disponível'}
                  </option>
                  {available.map((s) => (
                    <option key={s.installment} value={s.installment}>
                      {s.description} {s.number} · {money(s.remaining)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {!draft.installment && available.length > 1 && (
              <label className="sh-check">
                <input
                  required
                  type="checkbox"
                  checked={draft.distribute}
                  onChange={(e) => patch({ distribute: e.target.checked })}
                />
                Confirmo a distribuição por ordem de vencimento.
              </label>
            )}
            {!h.tracked && (
              <label className="sh-check">
                <input
                  type="checkbox"
                  required
                  checked={draft.reviewed}
                  onChange={(e) => patch({ reviewed: e.target.checked })}
                />
                Conferi os registros anteriores e vou lançar os recebimentos conhecidos.
              </label>
            )}
            <label>
              Observação
              <textarea
                maxLength={2000}
                value={draft.note}
                onChange={(e) => patch({ note: e.target.value })}
              />
            </label>
          </fieldset>
          {allowed('attach') && (
            <label>
              Comprovante opcional
              <input type="file" accept={fileTypes} onChange={(e) => pick(e.target.files[0])} />
            </label>
          )}
          {stored && <p>Recebimento registrado. O comprovante pode ser anexado agora ou em Documentos.</p>}
          <div className="sh-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                if (stored) refresh();
              }}
            >
              Fechar
            </button>
            <button className="button_primary" disabled={busy}>
              {stored ? 'Concluir anexo' : 'Confirmar recebimento'}
            </button>
          </div>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {!data.receipts.length && <p className="sh-empty">Nenhum recebimento registrado.</p>}
      {data.receipts.map((r) => (
        <div className="sh-record" key={r.id}>
          <div className="sh-line">
            <div>
              <strong>
                {money(r.amount)} · {r.method}
              </strong>
              <small>
                {date(r.received_on)} · {r.actor} · {r.allocation}
              </small>
            </div>
            {!r.reversed_at&&allowed('correct')&&h.status==='confirmed'&&<button onClick={()=>start('receipt',r.id)}>Editar recebimento</button>}
            {r.reversed_at ? (
              <span>{r.reversal_type==='refund'?'Devolução registrada':'Estornado'}</span>
            ) : (
              allowed('reverse') && (
                <button
                  onClick={() => {
                    correct(r.id);
                    why('');setReverseType('');
                  }}
                >
                  Estornar
                </button>
              )
            )}
          </div>
          {r.note && <p>{r.note}</p>}
          {r.reversed_at && (
            <small>
              {date(r.reversed_at)} · {r.reversed_by} · {r.reason}
            </small>
          )}
          {correction === r.id && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  await api.post(path + '/receipts/' + r.id + '/reverse', { reason,type:reverseType });
                  correct(null);
                  refresh();
                });
              }}
            >
              <label>
                Motivo do estorno
                <select required value={reverseType} onChange={e=>{setReverseType(e.target.value);why(e.target.selectedOptions[0].text)}}><option value="">Selecione</option>{[['error','Erro de lançamento'],['duplicate','Recebimento duplicado'],['amount','Valor incorreto'],['refund','Devolução efetivamente realizada'],['other','Outro motivo']].map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label><label>Justificativa<input required maxLength={2000} value={reason} onChange={(e) => why(e.target.value)} />
              </label>
              <button type="button" onClick={() => correct(null)}>
                Cancelar
              </button>{' '}
              <button disabled={busy}>Confirmar estorno</button>
            </form>
          )}
        </div>
      ))}
    </>
  );
}
export function SaleReceiptActions({path,saleNumber,quick=false}) {
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function act(fn){setBusy(true);setError('');try{await fn()}catch(e){setError(apiErrorMessage(e))}finally{setBusy(false)}}
 const buttons=<><button type="button" disabled={busy} onClick={()=>act(()=>viewAuthenticatedPdf(path+'/commercial-pdf'))}>Visualizar comprovante</button><button type="button" disabled={busy} onClick={()=>act(()=>download(path+'/commercial-pdf','Venda-'+saleNumber+'.pdf'))}>Baixar PDF</button><button type="button" disabled={busy} onClick={()=>act(()=>printAuthenticatedPdf(path+'/commercial-pdf'))}>Imprimir comprovante</button>{busy&&<span role="status">Preparando comprovante…</span>}{error&&<p role="alert">{error}</p>}</>;
 return quick?<details className="sh-action-menu sh-receipt-menu"><summary className="button">Comprovante da venda</summary><div>{buttons}</div></details>:<div className="sh-line"><strong>Comprovante comercial não fiscal · Venda #{saleNumber}</strong>{buttons}</div>;
}

export function Documents({ path, h, data, refresh }) {
  const [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [financial, setFinancial] = useState(false);
  async function act(fn) {
    fail('');
    wait(true);
    try {
      await fn();
    } catch (e) {
      fail(e.response?.data?.message || e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <SaleReceiptActions path={path} saleNumber={h.sale_number}/>
      {h.origin!=='pdv'&&allowed('commercial.quotes.view') && allowed('finance') && (h.status==='confirmed'||h.archived_document) && (
        <div className="sh-line">
          <strong>Orçamento #{h.commercial_number}</strong>
          <button
            onClick={() =>
              act(() =>
                download(
                  h.status==='confirmed'?'/commercial/quotes/' + h.commercial_quote_id + '/pdf':path+'/archived-pdf',
                  'Orçamento ' + h.commercial_number + '.pdf',
                ),
              )
            }
          >
            Baixar PDF
          </button>
        </div>
      )}
      {allowed('attach') && (
        <form
          className="sh-form"
          onSubmit={(e) => {
            e.preventDefault();
            const file = e.currentTarget.elements.file.files[0];
            act(async () => {
              await upload(path, file, financial);
              refresh();
            });
          }}
        >
          <h3>Anexar documento</h3>
          <label>
            PDF, JPG ou PNG · Até 10 MB
            <input required type="file" name="file" accept={fileTypes} />
          </label>
          {allowed('finance') && (
            <label className="sh-check">
              <input type="checkbox" checked={financial} onChange={(e) => setFinancial(e.target.checked)} />
              Comprovante financeiro · acesso restrito
            </label>
          )}
          <button disabled={busy}>Anexar arquivo</button>
        </form>
      )}
      {data.map((d) => (
        <div className="sh-line" key={d.id}>
          <div>
            <strong>{d.name}</strong>
            <small>
              {date(d.created_at)} · {d.superseded_by?'Comprovante anterior':d.financial ? 'Financeiro' : 'Documento da venda'}
            </small>
          </div>
          <button
            onClick={() =>
              act(() => download(d.label ? '/labels/' + d.id + '/pdf' : path + '/documents/' + d.id, d.name))
            }
          >
            Baixar
          </button>
        </div>
      ))}
      {!data.length && <p className="sh-empty">Nenhum anexo disponível para esta venda.</p>}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
function ChangeDetails({path}){const [data,set]=useState(null);return <details onToggle={async e=>{if(e.currentTarget.open&&!data)try{set((await api.get(path)).data)}catch{set({erro:'Não foi possível carregar a revisão.'})}}}><summary>Conferir alterações</summary>{data&&<div className="sh-change"><small>Antes</small><pre>{JSON.stringify(data.before_data,null,2)}</pre><small>Depois</small><pre>{JSON.stringify(data.after_data,null,2)}</pre>{data.erro}</div>}</details>}
export function History({ path, data, page, setPage, refresh }) {
  const [body, set] = useState(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false);
  return (
    <>
      {allowed('edit') && (
        <form
          className="sh-form"
          onSubmit={async (e) => {
            e.preventDefault();
            wait(true);
            try {
              await api.post(path + '/notes', { body });
              set('');
              setPage(1);
              refresh();
            } catch (x) {
              fail(apiErrorMessage(x));
            } finally {
              wait(false);
            }
          }}
        >
          <label>
            Observação interna
            <textarea required maxLength={3000} value={body} onChange={(e) => set(e.target.value)} />
          </label>
          <button disabled={busy}>Adicionar observação</button>
          {error && <p role="alert">{error}</p>}
        </form>
      )}
      <ol className="sh-timeline">
        {data.slice(0, 50).map((x, i) => (
          <li key={i}>
            <small>
              {new Date(x.stamp).toLocaleString('pt-BR', { timeZone: 'America/Cuiaba' })} ·{' '}
              {x.actor || 'Responsável não informado'}
            </small>
            <strong>{x.title}</strong>
            {x.detail && <p>{x.detail}</p>}{x.change_id&&<ChangeDetails path={path+'/changes/'+x.change_id}/>}
          </li>
        ))}
      </ol>
      {(page > 1 || data.length > 50) && (
        <footer>
          <button disabled={page === 1} onClick={() => setPage(page - 1)}>
            Anterior
          </button>{' '}
          <button disabled={data.length <= 50} onClick={() => setPage(page + 1)}>
            Próxima
          </button>
        </footer>
      )}
    </>
  );
}
