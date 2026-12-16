import { useEffect,useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api.js';
export function UnitNormalizationPage(){
 const [rows,setRows]=useState([]),[message,setMessage]=useState('');
 useEffect(()=>{api.get('/products/organization/units').then(r=>setRows(r.data)).catch(e=>setMessage(e.response?.data?.message||'Falha ao consultar unidades.'))},[]);
 return <section className="page"><h1 className="page__title">Revisão de unidades existentes</h1><Link to="/organizacao-cadastral">Regularizar produtos</Link><p>Equivalências textuais são sugestões de normalização. Documentos históricos preservam suas unidades e quantidades. Valores ausentes e desconhecidos precisam de revisão individual.</p>{message&&<p role="alert">{message}</p>}<div className="panel" style={{overflowX:'auto'}}><table><thead><tr><th>Origem</th><th>Unidade encontrada</th><th>Quantidade de registros</th><th>Correspondência</th><th>Situação</th></tr></thead><tbody>{rows.map((r,i)=><tr key={i}><td>{r.table_name} · {r.column_name}</td><td>{r.original||'Não informada'}</td><td>{r.count}</td><td>{r.canonical||'Revisão necessária'}</td><td>{{missing:'Sem unidade',pending_review:'Pendente',canonical:'Padronizada',equivalent:'Equivalência textual'}[r.status]}{r.historical?' · Histórico preservado':''}</td></tr>)}</tbody></table></div></section>;
}
