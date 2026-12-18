import {useEffect,useState} from 'react';
import {CheckCircle2,Clock3,Copy,AlertCircle} from 'lucide-react';
import './CounterPixDialog.css';
const money=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
export function CounterPixDialog({charges,onClose,onRegenerate,busy}){
 const [now,setNow]=useState(Date.now()),[offset,setOffset]=useState(0),[error,setError]=useState(''),[copied,setCopied]=useState(null);
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer)},[]);
 useEffect(()=>{const server=charges.find(c=>c.server_now)?.server_now;if(server)setOffset(new Date(server).getTime()-Date.now())},[charges]);
 const latest=[...new Map(charges.filter(c=>c.method==='PIX').map(c=>[c.installment||c.id,c])).values()];
 return <div className="pdv-backdrop counter-pix-backdrop" onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose()}}}><section className="counter-pix" role="dialog" aria-modal="true" aria-label="Pagamento por Pix"><header className="counter-pix__head"><span>PIX DINÂMICO</span><h2>Pagamento por Pix</h2><p>Confira o valor e a situação do pagamento.</p></header>{latest.map(charge=>{
 const remaining=charge.pix_expires_at?Math.max(0,Math.ceil((new Date(charge.pix_expires_at).getTime()-now-offset)/1000)):0;
 const received=charge.status==='received',locked=['confirmed','review'].includes(charge.status),expired=Boolean(charge.pix_expires_at)&&remaining===0;
 const pix=charge.payment_data?.pix;
 return <article className="counter-pix__charge" key={charge.id||charge.installment}><small>{received?'Valor recebido':'Valor da cobrança'}</small><strong className="counter-pix__amount">{money(charge.amount??charge.payment_data?.value)}</strong>{received?<div className="counter-pix__state counter-pix__state_success" role="status"><CheckCircle2 size={48}/><p>Pagamento recebido e confirmado pela instituição.</p></div>:locked?<div className="counter-pix__state" role="status"><Clock3 size={32}/><p>Pagamento localizado. Aguarde a confirmação ou conferência financeira.</p></div>:<><p className="counter-pix__timer" role="timer" aria-live="off">{expired?'Prazo encerrado':charge.pix_expires_at?'Validade: '+String(Math.floor(remaining/60)).padStart(2,'0')+':'+String(remaining%60).padStart(2,'0'):'Preparando cobrança...'}</p>{!expired&&charge.status==='issued'&&<><progress className="counter-pix__progress" max={300} value={Math.min(remaining,300)} aria-label="Tempo restante do Pix"/><p className="counter-pix__waiting" role="status"><Clock3 size={17}/>Aguardando pagamento</p></>}
 {!expired&&charge.status==='issued'&&pix?.encodedImage&&<div className="counter-pix__qr"><img width="260" height="260" alt="QR Code Pix da venda" src={'data:image/png;base64,'+pix.encodedImage}/></div>}
 {!expired&&charge.status==='issued'&&pix?.payload&&<><button className="button button_primary counter-pix__copy" onClick={async()=>{try{await navigator.clipboard.writeText(pix.payload);setCopied(charge.id);setError('')}catch{setError('Não foi possível copiar o código Pix. Tente novamente.')}}}><Copy size={18}/>{copied===charge.id?'Código Pix copiado':'Copiar código Pix'}</button>{copied===charge.id&&<p className="counter-pix__copied" role="status"><CheckCircle2 size={16}/>Código integral copiado.</p>}</>}
 {expired&&<div className="counter-pix__state" role="status"><AlertCircle size={30}/><p>{charge.status==='cancelled'?'Pix expirado e cancelado. A venda foi preservada.':'Conferindo pagamento e cancelamento na instituição. Aguarde antes de gerar outro Pix.'}</p></div>}
 {expired&&charge.status==='cancelled'&&<button className="button button_primary counter-pix__copy" disabled={busy} onClick={async()=>{setError('');try{await onRegenerate(charge.id)}catch(e){setError(e.message)}}}>Gerar novo Pix</button>}
 {!expired&&charge.status==='cancelled'&&<p role="status">Cobrança cancelada. A venda foi preservada.</p>}
 {!expired&&['failed','uncertain','processing','queued','cancel_pending'].includes(charge.status)&&<p role="status">{charge.status==='cancel_pending'?'Aguardando confirmação do cancelamento bancário.':'Cobrança em processamento ou conferência. Aguarde a situação da instituição.'}</p>}
 </>}{charge.failure&&<p className="counter-pix__failure" role="status">{charge.failure}</p>}</article>;
 })}{error&&<p className="counter-pix__failure" role="alert">{error}</p>}<footer><button className="button" onClick={onClose}>Fechar Pix</button></footer></section></div>;
}
