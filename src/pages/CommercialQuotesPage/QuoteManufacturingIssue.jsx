import { SaleCompletionDocuments } from '../../components/SaleCompletionDocuments.jsx';
import { PdvCustomerEditor } from '../../components/PdvCustomerEditor.jsx';
import {DeliveryFields} from '../CommercialSalesPage/DeliveryFields.jsx';
import { InternalDeliveryDate } from './InternalDeliveryDate.jsx';
import { useEffect, useRef, useState } from 'react';
import './QuoteManufacturing.css';
import { Link } from 'react-router-dom';
import { api, getStoredUser } from '../../services/api.js';
import { canAccessPermission } from '../../utils/permissions.js';
import { ConfirmModal } from '../../components/ConfirmModal/ConfirmModal.jsx';

export function QuoteManufacturingIssue({ quoteId, onClose, onIssued, consultOnly = false, onEdit, converting = false }) {
  const [review,setReview]=useState(null),[error,setError]=useState(''),[manufacture,setManufacture]=useState(false),[busy,setBusy]=useState(false);
  const [useCredit,setUseCredit]=useState(false);
  const [delivery,setDelivery]=useState({mode:'a_definir'}),[reviewed,setReviewed]=useState(false);
  const pending=useRef(false);
  const [promisedDate,setPromisedDate]=useState('');
  const [conversionResult,setConversionResult]=useState(null);
  const [customerEditor,setCustomerEditor]=useState(null),[requireBoleto,setRequireBoleto]=useState(false),[conversionCustomerId,setConversionCustomerId]=useState('');
  const canProduce=canAccessPermission(getStoredUser(),'orders.create');
  useEffect(()=>{api.get(`/commercial/quotes/${quoteId}/manufacturing`).then(r=>{
    setReview(r.data);setDelivery(r.data.delivery||{mode:"a_definir"});setPromisedDate(r.data.promised_date?.slice(0,10) || '');setManufacture(converting ? r.data.manufacturing_enabled : true);
  }).catch(e=>setError(e.response?.data?.message || 'Não foi possível carregar a conferência.'));},[quoteId,converting]);
  async function confirm(customerOverride) {
    if(pending.current)return;pending.current=true;setBusy(true);setError('');
    const body={customer_id:typeof customerOverride==='string'?customerOverride:conversionCustomerId||undefined,delivery,deliveryReviewed:true,creditToken:useCredit?review.creditToken:undefined,promised_date:promisedDate,manufacture,confirmed:true,expected_updated_at:review.updated_at};
    try {
      if(converting){const response=await api.patch(`/commercial/quotes/${quoteId}/status`,{...body,status:'approved'});setConversionResult(response.data);await onIssued?.();}
      else {await api.post(`/commercial/quotes/${quoteId}/manufacturing/issue`,body);await onIssued?.();onClose();}
    } catch(e){if(e.response?.data?.code==='CHARGE_CUSTOMER_INCOMPLETE'){setRequireBoleto(e.response.data.details?.require_boleto===true);setCustomerEditor(e.response.data.details?.customer_id||'');}setError(e.response?.data?.message || 'Falha ao confirmar. Confira o planejamento e tente novamente.');}
    finally{pending.current=false;setBusy(false);}
  }
  const finished=review?.production_order_id;
  const blocked=manufacture && (!promisedDate || !canProduce || !review?.demands.length || review?.errors.length>0);
  return <><ConfirmModal open title={consultOnly?'Fabricação vinculada':converting?'Converter em venda':'Gerar ordem de produção'} onCancel={()=>{if(!busy)onClose();}} cancelLabel={finished || consultOnly?'Fechar':'Cancelar'} contentClassName="quote-manufacturing-confirm">
    {conversionResult&&<div>{conversionResult.sale?<SaleCompletionDocuments sale={conversionResult.sale} initialCharges={conversionResult.charges||[]}/>:<p role="status">Venda confirmada.</p>}<button className="button button_primary" onClick={onClose}>Concluir</button></div>}
    {error && <p role="alert" style={{whiteSpace:'pre-line',color:'#a32020'}}>{error}</p>}
    {!review && !error && <p>Carregando conferência…</p>}
    {review && <>
      {finished && <Link className="button" to={`/os/${review.production_order_id}`}>Abrir ordem de produção</Link>}
      {!conversionResult&&!finished && !consultOnly && <>
        <p>{converting?'A confirmação aprova este orçamento e cria a venda.':'A produção será vinculada à venda existente.'} A emissão do PDF é independente desta confirmação.</p>
        {review.creditRequired && (review.creditToken ? <label><input type="checkbox" checked={useCredit} onChange={e=>setUseCredit(e.target.checked)}/> Aproveitar {Number(review.creditAmount).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})} já recebidos e distribuir nas novas parcelas por vencimento</label> : <p>Esta conversão requer acesso financeiro e permissão de renegociação para conferir o crédito.</p>)}
        {converting&&<section><h3>Entrega e retirada</h3><DeliveryFields customer={review.customer_snapshot} value={delivery} onChange={v=>{setDelivery(v);setReviewed(false)}}/></section>}
        <InternalDeliveryDate pickup={delivery.mode==='retirada'} value={promisedDate} onChange={setPromisedDate} required={manufacture} disabled={busy} />
        {manufacture && !promisedDate && <p role="alert">Informe a data prevista de entrega para gerar produção.</p>}
        <label><input type="checkbox" checked={manufacture} disabled={busy || !converting} onChange={e=>setManufacture(e.target.checked)} /> Gerar ordem de produção</label>
        {converting && !manufacture && <p>A venda será confirmada sem fabricação. Você poderá gerar a ordem posteriormente.</p>}
        {manufacture && !canProduce && <p role="alert">Sem permissão para gerar ordens de produção. Solicite a permissão ou converta explicitamente sem fabricação.</p>}
        {onEdit && <button type="button" className="button" disabled={busy} onClick={onEdit}>Revisar planejamento de fabricação</button>}
        {manufacture && !review.demands.length && <p role="alert">Nenhuma demanda selecionada. Habilite a fabricação e selecione os componentes no planejamento.</p>}
        {manufacture && review.errors.map((message,i)=><p role="alert" key={i}>{message}</p>)}
      </>}
      {(manufacture || consultOnly) && [...new Set(review.demands.map(d=>d.sector_name))].map(sector=><section key={sector}><h3>{sector}</h3>{review.demands.filter(d=>d.sector_name===sector).map(d=><p key={`${d.item_id}:${d.node_key}`}><strong>{d.parent_key ? [d.root_name,...d.path.slice(1),d.name].join(' → ') : d.root_name}</strong><br/>Necessário: {Number(d.required_quantity).toLocaleString('pt-BR',{maximumFractionDigits:6})} {d.unit_code} · Fabricar: {Number(d.quantity).toLocaleString('pt-BR',{maximumFractionDigits:6})} {d.unit_code}<br/>{d.status==='ready'?'Concluído':d.is_released===true?'Liberado para fabricação':d.is_released===false || d.dependencies?.length?'Aguardando componentes':'Liberado para fabricação'}{d.note && <><br/>{d.note}</>}</p>)}</section>)}
      {!conversionResult&&!finished && !consultOnly && <button type="button" className="button button_primary" disabled={busy || blocked || (review.creditRequired && !useCredit)} onClick={confirm}>{busy?'Confirmando…':converting?'Confirmar conversão em venda':'Confirmar e gerar ordem de produção'}</button>}
    </>}
  </ConfirmModal>{customerEditor!==null&&<PdvCustomerEditor customerId={customerEditor||null} requireIdentity requireBoleto={requireBoleto} apiBase="/commercial" cepPath="/commercial/customers/cep" searchPath="/commercial/quotes/customers" onSaved={customer=>{setConversionCustomerId(customer.id);setCustomerEditor(null);setError('');confirm(customer.id)}} onClose={()=>setCustomerEditor(null)}/>}</>;
}
