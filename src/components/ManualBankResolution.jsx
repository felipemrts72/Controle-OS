import {createPortal} from 'react-dom';
import {useEffect,useRef,useState} from 'react';
import {api,apiErrorMessage,getStoredUser} from '../services/api.js';
import {canAccessPermission} from '../utils/permissions.js';
import {asaasStatusLabel} from '../../shared/asaasStatus.js';
import {canResolveBankManually,manualResolutionDecisions,manualResolutionConfirmation,chargeStatusLabel} from '../../shared/bankManualResolution.js';
import './ManualBankResolution.css';

export function ManualBankResolution({charge,saved}){
 const [open,setOpen]=useState(false),[notice,setNotice]=useState('');
 if(charge.manual_resolution&&charge.status==='cancelled')return <p role="status">{chargeStatusLabel(charge)} · {manualResolutionDecisions[charge.manual_resolution.decision]} · {new Date(charge.manual_resolution.at).toLocaleString('pt-BR')}</p>;
 if(!canAccessPermission(getStoredUser(),'finance.charges.resolve_manual')||!canResolveBankManually(charge))return null;
 return <><button type="button" className="button" onClick={()=>{setNotice('');setOpen(true)}}>Resolver conferência bancária</button>{notice&&<p role="status">{notice}</p>}{open&&<ResolutionDialog charge={charge} close={()=>setOpen(false)} saved={async result=>{setOpen(false);setNotice(result.kept_pending?'Pendência mantida para conferência posterior.':'Conferência manual concluída. A venda permanece no estado atual.');await saved?.(result)}}/>}</>;
}
function ResolutionDialog({charge,close,saved}){
 const ref=useRef(null),pending=useRef(false);
 const [decision,setDecision]=useState('keep_pending'),[confirmed,setConfirmed]=useState(false),[notes,setNotes]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{ref.current.showModal();},[]);
 async function submit(e){e.preventDefault();e.stopPropagation();if(pending.current)return;pending.current=true;setBusy(true);setError('');try{const {data}=await api.post('/finance/charges/'+charge.id+'/resolve-manual',{decision,confirmed,notes});await saved(data)}catch(e){setError(apiErrorMessage(e))}finally{pending.current=false;setBusy(false)}}
 const facts=[['Venda',charge.sale_number],['Cliente',charge.customer_name_snapshot||'Sem cliente identificado'],['Valor',Number(charge.amount).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})],['Instituição financeira',charge.account||'Asaas'],['Modalidade',charge.method==='PIX'?'Pix':'Boleto'],['Situação atual',asaasStatusLabel(charge.external_status||charge.status)],['Motivo da pendência bancária',charge.failure||'Emissão ou situação bancária sem confirmação automática.']];
 return createPortal(<dialog ref={ref} className="bank-resolution-dialog" aria-labelledby={'bank-resolution-'+charge.id} onCancel={e=>{e.preventDefault();if(!busy)close()}}><form onSubmit={submit}>
  <h2 id={'bank-resolution-'+charge.id}>Resolver conferência bancária</h2>
  <dl>{facts.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||'Não informado'}</dd></div>)}</dl>
  <p>Esta é uma declaração administrativa. Nenhum recebimento, cobrança, cancelamento bancário ou devolução será realizado. A venda deverá ser cancelada separadamente, pelo fluxo existente.</p>
  <fieldset><legend>Decisão administrativa</legend>{Object.entries(manualResolutionDecisions).map(([value,label])=><label className="bank-resolution-check" key={value}><input type="radio" name="bank-decision" value={value} checked={decision===value} disabled={busy} onChange={()=>{setDecision(value);setConfirmed(false)}}/><span>{label}</span></label>)}</fieldset>
  {decision!=='keep_pending'&&<label className="bank-resolution-check"><input type="checkbox" required checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/><span>{manualResolutionConfirmation}</span></label>}
  <label>Observações (opcional)<textarea maxLength={2000} value={notes} disabled={busy} onChange={e=>setNotes(e.target.value)}/></label>
  {error&&<p role="alert">{error}</p>}
  <footer><button type="button" className="button" disabled={busy} onClick={close}>Voltar</button><button className="button button_primary" disabled={busy||decision!=='keep_pending'&&!confirmed}>{busy?'Salvando…':'Confirmar decisão'}</button></footer>
 </form></dialog>,document.body);
}
