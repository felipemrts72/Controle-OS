import { useEffect,useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api.js';
export function ProductMergeHistoryPage(){
 const [rows,setRows]=useState([]),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const reload=()=>api.get('/products/organization/merges').then(r=>setRows(r.data));
 useEffect(()=>{reload().catch(e=>setMessage(e.response?.data?.message||'Falha ao carregar mesclagens.'))},[]);
 async function recover(row){if(!window.confirm('Recuperar a situação anterior dos secundários desta mesclagem?'))return;setBusy(true);try{await api.post('/products/organization/merge/'+row.id+'/recover');await reload();setMessage('Mesclagem recuperada.')}catch(e){setMessage(e.response?.data?.message||'Recuperação bloqueada.')}finally{setBusy(false)}}
 return <section className="page"><h1 className="page__title">Mesclagens e recuperação</h1><Link to="/organizacao-cadastral/duplicidades">Revisão de duplicidades</Link><p>A recuperação restaura a situação anterior dos secundários se eles não tiverem sido alterados após a mesclagem.</p>{message&&<p role="status">{message}</p>}<div className="panel">{rows.map(r=><article key={r.id}><h2>{r.primary_name}</h2><p>{new Date(r.created_at).toLocaleString('pt-BR')} · {r.performed_by_name} · {r.secondary_product_ids.length} secundário(s)</p><p>Registro: {r.id}</p>{r.recovered_at?<p>Recuperada em {new Date(r.recovered_at).toLocaleString('pt-BR')}</p>:<button className="button" disabled={busy} onClick={()=>recover(r)}>Recuperar mesclagem</button>}</article>)}{!rows.length&&<p>Nenhuma mesclagem registrada.</p>}</div></section>;
}
