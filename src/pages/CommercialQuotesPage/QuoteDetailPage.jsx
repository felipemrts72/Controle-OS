import {creditCardSummary} from '../../../shared/creditCard.js';
import { QuoteManufacturingPlanner } from './QuoteManufacturingPlanner.jsx';
import { QuoteManufacturingIssue } from './QuoteManufacturingIssue.jsx';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Copy, Download, Eye, Pencil, Printer, Send, XCircle } from 'lucide-react';
import { ConfirmModal } from '../../components/ConfirmModal/ConfirmModal.jsx';
import { DataTable } from '../../components/DataTable/DataTable.jsx';
import { useToast } from '../../components/ToastProvider/ToastProvider.jsx';
import { api, getStoredUser } from '../../services/api.js';
import { canAccessPermission } from '../../utils/permissions.js';
import { formatDate, formatMoney, PAYMENT_TYPES, quoteCommercialLabel, QUOTE_STATUS } from './quoteUi.js';
import { downloadAuthenticatedFile, printAuthenticatedPdf, viewAuthenticatedPdf } from '../../utils/downloadAuthenticatedFile.js';
import './CommercialQuotes.css';

const historyLabels = { sale_reverted:'Conversão revertida', sale_cancelled:'Venda cancelada', manufacturing_task_names_corrected: 'Nomes das demandas corrigidos', manufacturing_plan_edited: 'Planejamento de fabricação revisado', issued_with_manufacturing: 'Ordem de produção gerada', issued_without_manufacturing: 'Conversão sem fabricação', created: 'Orçamento criado', edited: 'Orçamento editado', emitted: 'PDF emitido', sent: 'PDF emitido', reopened: 'Reaberto', approved: 'Aprovado comercialmente', rejected: 'Recusado', cancelled: 'Cancelado', duplicated: 'Duplicado de outro orçamento' };

export function QuoteDetailPage({ legacy = false }) {
  const { id } = useParams();
  const [searchParams,setSearchParams]=useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const user = getStoredUser();
  const canCreate = canAccessPermission(user, 'commercial.quotes.create');
  const canEdit = canAccessPermission(user, 'commercial.quotes.edit');
  const canApprove = canAccessPermission(user, 'commercial.quotes.approve');
  const canCancel = canAccessPermission(user, 'commercial.quotes.cancel');
  const [quote, setQuote] = useState(null);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState(null);
  const [saving, setSaving] = useState(false);
  const [pdfAction, setPdfAction] = useState('');
  const [manufacturingAction,setManufacturingAction]=useState(null);
  const [nameCorrection,setNameCorrection]=useState(null);
  const [planningItems,setPlanningItems]=useState(null);
  const [planningEnabled,setPlanningEnabled]=useState(false);
  const [planningDate,setPlanningDate]=useState(''),[orderUpdatedAt,setOrderUpdatedAt]=useState(null),[confirmedChanges,setConfirmedChanges]=useState(false);

  const load = useCallback(async () => {
    try { setLoading(true); setQuote((await api.get(legacy ? `/commercial/quotes/legacy/${id}` : `/commercial/quotes/${id}`)).data); }
    catch (requestError) { toast.error(requestError.response?.data?.message || 'Não foi possível carregar o orçamento.'); }
    finally { setLoading(false); }
  }, [id, legacy, toast]);
  useEffect(() => { load(); }, [load]);
  useEffect(()=>{if(quote && searchParams.get('converter')==='1' && !quote.sale && ['draft','sent'].includes(quote.status) && canApprove) {
    setManufacturingAction('convert');setSearchParams({}, {replace:true});
  }},[quote,searchParams,canApprove,setSearchParams]);

  useEffect(()=>{if(quote?.status==='approved' && canEdit && searchParams.get('planejamento')==='1' && (!quote.sale?.production_order_id || canAccessPermission(user,'orders.edit'))){setSearchParams({}, {replace:true});openPlanning();}},[quote,searchParams]);
  async function changeStatus() {
    if (!action?.status) return;
    try {
      setSaving(true);
      await api.patch(`/commercial/quotes/${id}/status`, { status: action.status });
      toast.success(action.success);
      setAction(null);
      await load();
    } catch (requestError) { toast.error(requestError.response?.data?.message || 'Não foi possível alterar o status.'); }
    finally { setSaving(false); }
  }

  async function duplicate() {
    try {
      setSaving(true);
      const response = await api.post(legacy ? `/commercial/quotes/legacy/${id}/duplicate` : `/commercial/quotes/${id}/duplicate`);
      toast.success(`${quoteCommercialLabel(response.data)} criado.`);
      navigate(`/comercial/orcamentos/${response.data.id}`);
    } catch (requestError) { toast.error(requestError.response?.data?.message || 'Não foi possível duplicar o orçamento.'); }
    finally { setSaving(false); }
  }

  async function emitPdf() {
    try {
      setPdfAction('emit');
      const response = await api.post(`/commercial/quotes/${id}/emit`);
      setQuote(response.data.quote);
      toast.success(`PDF v${response.data.document.document_version} emitido e preservado no histórico.`);
      await viewAuthenticatedPdf(`/commercial/quotes/${id}/pdf`);
    } catch (requestError) {
      toast.error(requestError.response?.data?.message || requestError.message || 'Não foi possível emitir o PDF.');
    } finally { setPdfAction(''); }
  }

  async function handlePdf(kind) {
    try {
      setPdfAction(kind);
      const path = legacy ? `/commercial/quotes/legacy/${id}/pdf` : `/commercial/quotes/${id}/pdf`;
      const suffix = legacy ? '-Historico-Reconstruido' : '';
      if (kind === 'download') await downloadAuthenticatedFile(`${path}?download=1`, `Orcamento-${quote.commercial_number ?? 'Sem-Numero-Comercial'}${suffix}.pdf`);
      else if (kind === 'print') await printAuthenticatedPdf(path);
      else await viewAuthenticatedPdf(path);
    } catch (requestError) {
      toast.error(requestError.response?.data?.message || requestError.message || 'Não foi possível abrir o PDF.');
    } finally { setPdfAction(''); }
  }

  async function openNameCorrection() {
    try {setNameCorrection((await api.get('/commercial/quotes/'+id+'/manufacturing')).data);}
    catch(e){toast.error(e.response?.data?.message || 'Não foi possível conferir a ordem.');}
  }
  async function correctNames() {
    if(saving)return;
    try {
      setSaving(true);
      const {data}=await api.post('/commercial/quotes/'+id+'/manufacturing/correct-names',{confirmed:true,expected_updated_at:nameCorrection.updated_at,expected_order_updated_at:nameCorrection.order_updated_at});
      toast.success(data.corrected ? data.corrected+' nome(s) corrigido(s). Tarefas e progresso preservados.' : 'As demandas com vínculo confirmado já usam somente o nome do nó.');
      setNameCorrection(null);await load();
    } catch(e){toast.error(e.response?.data?.message || 'Não foi possível corrigir os nomes.');}
    finally{setSaving(false);}
  }
  async function openPlanning() {
    try {
      const items=await Promise.all(quote.items.map(async item=>({
        id:item.id,name:item.product_name_snapshot,unit:item.measurement_unit_snapshot,quantity:item.quantity,
        manufacturing_plan:{...(item.manufacturing_plan || (await api.post('/commercial/quotes/manufacturing/template',{
          product_id:item.product_id,commercial_product_id:item.commercial_product_id,name:item.product_name_snapshot,unit:item.measurement_unit_snapshot
        })).data),save_tree:false}
      })));
      const review=(await api.get('/commercial/quotes/'+id+'/manufacturing')).data;
      setPlanningDate(review.promised_date?.slice(0,10) || '');setOrderUpdatedAt(review.order_updated_at);setConfirmedChanges(false);
      setPlanningEnabled(quote.manufacturing_enabled);setPlanningItems(items);setManufacturingAction(null);
    } catch(e){toast.error(e.response?.data?.message || 'Não foi possível abrir o planejamento.');}
  }
  async function savePlanning() {
    if(saving)return;
    const items=structuredClone(planningItems);
    for(const item of items) if(item.manufacturing_plan.save_tree && item.manufacturing_plan.version>0) {
      if(!window.confirm('Substituir a composição definitiva de '+item.name+' pela estrutura por unidade deste planejamento?'))return;
      item.manufacturing_plan.confirm_replace=true;
    }
    try {
      setSaving(true);
      const {data}=await api.put('/commercial/quotes/'+id+'/manufacturing',{
        expected_updated_at:quote.updated_at,expected_order_updated_at:orderUpdatedAt,confirm_production_changes:confirmedChanges,promised_date:planningDate,manufacturing_enabled:planningEnabled,items
      });
      toast.success(data.trees_saved?'Planejamento salvo e árvore atualizada no estoque.':'Planejamento salvo. Valores comerciais preservados.');
      setPlanningItems(null);await load();
    } catch(e){toast.error(e.response?.data?.message || 'Não foi possível salvar o planejamento.');}
    finally{setSaving(false);}
  }
  if(planningItems) return <QuoteManufacturingPlanner items={planningItems} setItems={setPlanningItems} promisedDate={planningDate} setPromisedDate={setPlanningDate} linkedOrder={Boolean(quote.sale?.production_order_id)} confirmedChanges={confirmedChanges} setConfirmedChanges={setConfirmedChanges} enabled={planningEnabled} setEnabled={setPlanningEnabled} onClose={()=>setPlanningItems(null)} onSave={savePlanning} saving={saving} approved />;
  if (loading) return <section className="page"><div className="panel">Carregando orçamento...</div></section>;
  if (!quote) return <section className="page"><div className="panel">Orçamento não encontrado.</div></section>;
  const status = legacy ? { label: 'ERP antigo', tone: 'muted' } : QUOTE_STATUS[quote.status] || { label: quote.status, tone: 'neutral' };
  const customerAddress = quote.customer_snapshot?.address || {};
  const itemsColumns = [
    { key: 'order', label: '#', render: (row) => row.line_order },
    { key: 'item', label: 'Item', render: (row) => <div className="commercial-quotes__identity"><strong>{row.product_name_snapshot}</strong><span>{[row.product_code_snapshot, row.measurement_unit_snapshot, row.item_type === 'manual' ? 'Item manual' : 'Produto cadastrado'].filter(Boolean).join(' · ')}</span>{row.description_snapshot && <span>{row.description_snapshot}</span>}{row.sop_minimum_price_snapshot != null && <span className={row.is_outside_sop ? 'commercial-quotes__outside-sop' : 'commercial-quotes__inside-sop'}>{row.is_outside_sop ? 'Fora da SOP registrada' : 'Dentro da SOP registrada'} · referência {formatMoney(row.reference_price_snapshot)} · mínimo {formatMoney(row.sop_minimum_price_snapshot)}</span>}</div> },
    { key: 'quantity', label: 'Qtd.', render: (row) => Number(row.quantity).toLocaleString('pt-BR', { maximumFractionDigits: 3 }) },
    { key: 'unit_price', label: 'Unitário', render: (row) => formatMoney(row.unit_price) },
    { key: 'discount', label: 'Desconto / un.', render: (row) => formatMoney(row.unit_discount_amount ?? (Number(row.quantity) > 0 ? Number(row.discount_amount) / Number(row.quantity) : 0)) },
    { key: 'subtotal', label: 'Subtotal', render: (row) => <strong>{formatMoney(row.subtotal)}</strong> },
  ];

  return (
    <section className="page commercial-quote-detail">
      <header className="page__header">
        <div><div className="commercial-quote-detail__title-line"><h1 className="page__title">{quoteCommercialLabel(quote)}</h1><span className={`commercial-quotes__status commercial-quotes__status_${status.tone}`}>{status.label}</span></div>{legacy ? <p className="commercial-quotes__subtitle">Origem: ERP Universal · Número original no ERP: #{quote.source_legacy_number}</p> : <p className="commercial-quotes__subtitle">Responsável: {quote.responsible_name || '-'} · Identificador técnico: {quote.quote_number}</p>}</div>
        <div className="page__actions commercial-quote-detail__header-actions"><Link className="button" to="/comercial/orcamentos"><ArrowLeft size={18} /> Voltar</Link>{!legacy && canEdit && ['draft', 'sent'].includes(quote.status) && <Link className="button" to={`/comercial/orcamentos/${id}/editar`}><Pencil size={17} /> Editar</Link>}{canCreate && <button className="button" type="button" disabled={saving} onClick={duplicate}><Copy size={17} /> {legacy ? 'Duplicar para novo orçamento' : 'Duplicar'}</button>}</div>
      </header>

      <div className="commercial-quote-detail__actions">
        {!legacy && quote.sale?.production_order_id && canEdit && canAccessPermission(user,'orders.edit') && <button className="button" disabled={saving} onClick={openNameCorrection}>Corrigir nomes das demandas</button>}
        {!legacy && canEdit && quote.status==='approved' && (!quote.sale?.production_order_id || canAccessPermission(user,'orders.edit')) && <button className="button" type="button" disabled={saving} onClick={openPlanning}>Revisar planejamento de fabricação</button>}
        {!legacy && quote.status==='approved' && quote.sale?.status!=='cancelled' && canApprove && canAccessPermission(user,'orders.create') && !quote.sale?.production_order_id && <button className="button button_primary" onClick={()=>setManufacturingAction('issue')}>Gerar ordem de produção</button>}
        {!legacy && quote.sale?.production_order_id && <button className="button" onClick={()=>setManufacturingAction('consult')}>Consultar fabricação vinculada</button>}
        {!legacy && canEdit && ['draft', 'sent'].includes(quote.status) && <button className="button commercial-quote-detail__pdf-primary" type="button" disabled={Boolean(pdfAction)} onClick={emitPdf}><Send size={17} /> {pdfAction === 'emit' ? 'Emitindo...' : quote.documents?.length ? 'Emitir nova versão' : 'Emitir orçamento'}</button>}
        <button aria-label={legacy ? 'Visualizar PDF histórico reconstruído' : 'Visualizar PDF atual'} className={`button ${legacy ? 'button_primary ' : ''}commercial-quote-detail__pdf-secondary`} type="button" disabled={Boolean(pdfAction)} onClick={() => handlePdf('view')}><Eye size={17} /> Visualizar PDF</button>
        <button className="button commercial-quote-detail__pdf-secondary" type="button" disabled={Boolean(pdfAction)} onClick={() => handlePdf('download')}><Download size={17} /> {pdfAction==='download'?'Baixando...':'Baixar PDF'}</button>
        <button className="button commercial-quote-detail__pdf-secondary" type="button" disabled={Boolean(pdfAction)} onClick={() => handlePdf('print')}><Printer size={17} /> {pdfAction==='print'?'Preparando impressão...':'Imprimir'}</button>
        {!legacy && canApprove && !quote.sale && ['draft','sent'].includes(quote.status) && <button className="button button_primary commercial-quote-detail__convert" type="button" onClick={()=>setManufacturingAction('convert')}><CheckCircle2 size={17} /> Converter em venda</button>}
        {!legacy && canEdit && quote.status === 'sent' && <button className="button button_danger commercial-quote-detail__status-action" type="button" onClick={() => setAction({ status: 'rejected', title: 'Recusar orçamento', message: 'O orçamento será preservado como recusado e não poderá ser editado.', success: 'Orçamento recusado.' })}><XCircle size={17} /> Recusar</button>}
        {!legacy && canCancel && ['draft', 'sent'].includes(quote.status) && <button className="button button_danger commercial-quote-detail__status-action" type="button" onClick={() => setAction({ status: 'cancelled', title: 'Cancelar orçamento', message: 'O orçamento será preservado no histórico como cancelado.', success: 'Orçamento cancelado.' })}><XCircle size={17} /> Cancelar</button>}
      </div>
      {legacy && <div className="panel commercial-quote-detail__legacy-notice"><strong>Histórico somente leitura</strong><span>Este registro não pode ser editado ou aprovado. O PDF disponível é reconstruído dos snapshots importados e não é um original do ERP.</span></div>}
      {!legacy && quote.sale && <div className="panel commercial-quote-detail__sale"><div><strong>Venda #{quote.sale.sale_number}</strong><span>{quote.sale.production_item_count} de {quote.sale.item_count} item(ns) enviado(s) à Produção{quote.sale.pending_item_count > 0 ? ` · ${quote.sale.pending_item_count} pendente(s)` : ''}</span></div><Link className="button button_primary" to={`/comercial/vendas/${quote.sale.id}`}>Abrir Venda</Link></div>}

      <div className="commercial-quote-detail__grid">
        <section className="panel commercial-quote-detail__section"><h2>Cliente no momento do orçamento</h2><dl><div><dt>Nome/razão social</dt><dd>{quote.customer_snapshot?.name || quote.customer_name_snapshot || 'Cliente não identificado'}</dd></div><div><dt>Nome fantasia</dt><dd>{quote.customer_snapshot?.trade_name || '-'}</dd></div><div><dt>CPF/CNPJ</dt><dd>{quote.customer_snapshot?.tax_id || '-'}</dd></div><div><dt>Contato</dt><dd>{quote.customer_snapshot?.phone || quote.customer_snapshot?.whatsapp || quote.customer_snapshot?.email || '-'}</dd></div><div><dt>Endereço</dt><dd>{[customerAddress.street, customerAddress.number, customerAddress.complement, customerAddress.neighborhood, customerAddress.city, customerAddress.state, customerAddress.zip_code].filter(Boolean).join(', ') || '-'}</dd></div></dl>{quote.customer_id && <Link className="button" to={`/comercial/clientes/${quote.customer_id}`}>Abrir cadastro atual do cliente</Link>}</section>
        <section className="panel commercial-quote-detail__section"><h2>Condições</h2><p>Data prevista de entrega — uso interno: {formatDate(quote.promised_date)}</p><dl><div><dt>Data</dt><dd>{formatDate(quote.quote_date)}</dd></div><div><dt>Validade</dt><dd>{formatDate(quote.valid_until)}</dd></div><div><dt>Criado por</dt><dd>{quote.created_by_name || '-'}</dd></div><div><dt>Última atualização</dt><dd>{quote.updated_at ? new Date(quote.updated_at).toLocaleString('pt-BR') : '-'}</dd></div></dl></section>
      </div>

      <section className="panel commercial-quote-detail__section"><h2>Itens</h2><div className="commercial-quote-detail__items-table"><DataTable columns={itemsColumns} rows={quote.items} emptyText="Nenhum item." /></div><div className="commercial-quote-detail__items-mobile">{quote.items.map((item) => <article key={item.id}><div><strong>{item.product_name_snapshot}</strong><span>{[item.product_code_snapshot, item.item_type === 'manual' ? 'Manual' : null].filter(Boolean).join(' · ')}</span></div>{item.description_snapshot && <p>{item.description_snapshot}</p>}<dl><div><dt>Qtd.</dt><dd>{Number(item.quantity).toLocaleString('pt-BR', { maximumFractionDigits: 3 })}</dd></div><div><dt>Unitário</dt><dd>{formatMoney(item.unit_price)}</dd></div><div><dt>Desconto / un.</dt><dd>{formatMoney(item.unit_discount_amount ?? (Number(item.quantity) > 0 ? Number(item.discount_amount) / Number(item.quantity) : 0))}</dd></div><div><dt>Total</dt><dd><strong>{formatMoney(item.subtotal)}</strong></dd></div></dl>{item.sop_minimum_price_snapshot != null && <small className={item.is_outside_sop ? 'commercial-quotes__outside-sop' : 'commercial-quotes__inside-sop'}>{item.is_outside_sop ? 'Fora da SOP' : 'Dentro da SOP'} · ref. {formatMoney(item.reference_price_snapshot)} · mín. {formatMoney(item.sop_minimum_price_snapshot)}</small>}</article>)}</div></section>

      <div className="commercial-quote-detail__grid">
        <section className="panel commercial-quote-detail__section"><h2>Pagamento</h2>{quote.payment_methods.length === 0 ? <p>À vista, pelo valor integral.</p> : quote.payment_methods.map((method) => <article className="commercial-quote-detail__payment" key={method.id}><strong>{method.description}</strong><span>{PAYMENT_TYPES.find(([value]) => value === method.method_type)?.[1] || method.method_type} · {formatMoney(method.amount)} · {method.installment_count}x</span>{method.calculation_type === 'percentage' && <span>{Number(method.percentage).toLocaleString('pt-BR')}% do total</span>}{method.method_type==='credit_card'?<p>Cartão de crédito — {creditCardSummary(method.amount,method.installment_count)} · Data do pagamento: {formatDate(method.payment_date||method.first_due_date)}</p>:<ul>{method.installments.map((installment) => <li key={installment.id}>{installment.installment_number}ª — {formatDate(installment.due_date)} — {formatMoney(installment.amount)}</li>)}</ul>}</article>)}</section>
        <section className="panel commercial-quote-detail__totals"><div><span>Bruto</span><strong>{formatMoney(quote.items_gross_total)}</strong></div><div><span>Descontos dos itens</span><strong>- {formatMoney(quote.items_discount_total)}</strong></div><div><span>Subtotal</span><strong>{formatMoney(quote.subtotal)}</strong></div><div><span>Desconto geral</span><strong>- {formatMoney(quote.discount_amount)}</strong></div><div><span>Frete</span><strong>{formatMoney(quote.freight_amount)}</strong></div><div className="commercial-quote-detail__total"><span>Total</span><strong>{formatMoney(quote.total)}</strong></div></section>
      </div>

      {(quote.notes || quote.internal_notes) && <section className="panel commercial-quote-detail__section"><h2>Observações</h2>{quote.notes && <><h3>Comerciais</h3><p className="commercial-quote-detail__preline">{quote.notes}</p></>}{quote.internal_notes && <><h3>Internas</h3><p className="commercial-quote-detail__preline">{quote.internal_notes}</p></>}</section>}
      {!legacy && quote.documents?.[0] && <p className="commercial-quote-detail__document-meta">PDF oficial v{quote.documents[0].document_version} · SHA-256 {quote.documents[0].sha256}</p>}
      {legacy && quote.documents?.find((document) => document.provenance_classification === 'RECONSTRUCTED') && <p className="commercial-quote-detail__document-meta">PDF histórico reconstruído · SHA-256 {quote.documents.find((document) => document.provenance_classification === 'RECONSTRUCTED').sha256}</p>}
      {legacy && <section className="panel commercial-quote-detail__section"><h2>Rastreabilidade</h2><dl><div><dt>Origem</dt><dd>ERP Universal</dd></div><div><dt>Número original</dt><dd>#{quote.source_legacy_number}</dd></div>{quote.aliases?.length > 1 && <div><dt>Duplicados integrais descartados</dt><dd>{quote.aliases.filter((item) => !item.is_primary).map((item) => `ERP #${item.source_legacy_number}`).join(', ')}</dd></div>}<div><dt>Total</dt><dd>Reconstruído das linhas pela fórmula ERP_UNIVERSAL_V1</dd></div></dl></section>}
      {!legacy && <section className="panel commercial-quote-detail__section"><h2>Histórico</h2><ol className="commercial-quote-detail__history">{quote.history.map((event) => <li key={event.id}><div><strong>{historyLabels[event.action] || event.action}</strong><span>{event.user_name || 'Sistema'}</span></div>{event.details?.reason&&<p>{event.details.reason}</p>}{event.details?.sale_id&&canAccessPermission(user,'commercial.sales.view')&&<Link to={'/comercial/vendas/'+event.details.sale_id}>Venda #{event.details.sale_number}</Link>}<time>{new Date(event.created_at).toLocaleString('pt-BR')}</time></li>)}</ol></section>}

      <ConfirmModal open={Boolean(nameCorrection)} title="Corrigir nomes das demandas" onCancel={()=>{if(!saving)setNameCorrection(null);}} actions={<button className="button button_primary" disabled={saving} onClick={correctNames}>Confirmar correção dos nomes</button>}><p>Corrigir as descrições para usar somente o nome do nó, em todos os níveis com vínculo confirmado à árvore. IDs, quantidades, setores, datas, dependências e progresso serão preservados. A correção será registrada no histórico.</p></ConfirmModal>
      {manufacturingAction && <QuoteManufacturingIssue converting={manufacturingAction==='convert'} onEdit={canEdit ? (['draft','sent'].includes(quote.status) ? ()=>navigate('/comercial/orcamentos/'+id+'/editar') : openPlanning) : undefined} quoteId={id} consultOnly={manufacturingAction==='consult'} onClose={()=>setManufacturingAction(null)} onIssued={load} />}
      <ConfirmModal open={Boolean(action)} title={action?.title || ''} onCancel={() => setAction(null)} actions={<button className={`button ${action?.status === 'sent' || action?.status === 'approved' ? 'button_primary' : 'button_danger'}`} type="button" disabled={saving} onClick={changeStatus}>{saving ? 'Salvando...' : 'Confirmar'}</button>}><p>{action?.message}</p></ConfirmModal>
    </section>
  );
}
