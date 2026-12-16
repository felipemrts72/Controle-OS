import { useEffect,useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api.js';
export function ProductOrganizationHistoryPage(){
 const [rows,setRows]=useState([]),[message,setMessage]=useState('');
 useEffect(()=>{api.get('/products/organization/context').then(r=>setRows(r.data.history)).catch(e=>setMessage(e.response?.data?.message||'Falha ao carregar histórico.'))},[]);
 return <section className="page"><h1 className="page__title">Histórico de organização cadastral</h1><Link to="/organizacao-cadastral">Organização cadastral</Link>{message&&<p role="alert">{message}</p>}<div className="panel">{rows.map(r=><details key={r.id}><summary>{new Date(r.created_at).toLocaleString('pt-BR')} · {r.user_name||'Usuário'} · {r.action}</summary><p>Registro: {r.entity_id}</p><h3>Valores anteriores</h3><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(r.previous_value,null,2)}</pre><h3>Valores novos</h3><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(r.new_value,null,2)}</pre></details>)}{!rows.length&&!message&&<p>Nenhuma alteração encontrada. São exibidos os 250 eventos mais recentes.</p>}</div></section>;
}
