import { useEffect, useState } from 'react';
import { api } from '../services/api.js';
import { invalidateMeasurementUnits } from '../components/MeasurementUnitSelect/MeasurementUnitSelect.jsx';

const blank = { code:'', name:'', description:'', commercial_precision:0, industrial_precision:6, is_fractional:false, is_active:true };

export function MeasurementUnitsPage() {
  const [units,setUnits]=useState([]);
  const [form,setForm]=useState(blank);
  const [editing,setEditing]=useState(false);
  const [search,setSearch]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [audit,setAudit]=useState([]);
  const reload=()=>Promise.all([api.get('/measurement-units?include_inactive=true'),api.get('/measurement-units/audit')]).then(([units,history])=>{setUnits(units.data);setAudit(history.data)});
  useEffect(()=>{reload().catch(e=>setMessage(e.response?.data?.message||'Não foi possível carregar as unidades.'))},[]);
  const change=(key,value)=>setForm(current=>({...current,[key]:value}));
  async function save(event) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      if(editing) await api.put(`/measurement-units/${encodeURIComponent(form.code)}`,form);
      else await api.post('/measurement-units',form);
      invalidateMeasurementUnits(); await reload(); setForm(blank); setEditing(false); setMessage('Unidade salva.');
    } catch(error) { setMessage(error.response?.data?.message||'Não foi possível salvar a unidade.'); }
    finally { setBusy(false); }
  }
  return <section className="page"><h1 className="page__title">Unidades de medida</h1>
    <div className="panel"><label className="field"><span className="field__label">Pesquisar por código ou nome</span><input className="field__input" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(190px,1fr))',gap:8,marginTop:16}}>{units.filter(u=>`${u.code} ${u.name}`.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR'))).map(u=><button className="button" type="button" key={u.code} onClick={()=>{setForm(u);setEditing(true);setMessage('')}} style={{textAlign:'left'}}>{u.code} · {u.name} · {u.is_active?'Ativa':'Inativa'}</button>)}</div>
    </div>
    <form className="panel" onSubmit={save} style={{marginTop:20}}><h2>{editing?'Editar unidade':'Nova unidade'}</h2><div className="form-grid">
      <label className="field"><span className="field__label">Código *</span><input className="field__input" value={form.code} onChange={e=>change('code',e.target.value.toUpperCase())} disabled={editing} required maxLength={20}/></label>
      <label className="field"><span className="field__label">Nome *</span><input className="field__input" value={form.name} onChange={e=>change('name',e.target.value)} required maxLength={80}/></label>
      <label className="field"><span className="field__label">Descrição</span><input className="field__input" value={form.description||''} onChange={e=>change('description',e.target.value)}/></label>
      <label className="field"><span className="field__label">Precisão comercial</span><input className="field__input" type="number" min="0" max="3" value={form.commercial_precision} onChange={e=>change('commercial_precision',Number(e.target.value))} disabled={!form.is_fractional}/></label>
      <label className="field"><span className="field__label">Precisão industrial</span><input className="field__input" type="number" min="0" max="6" value={form.industrial_precision} onChange={e=>change('industrial_precision',Number(e.target.value))}/></label>
      <label className="field"><span className="field__label">Classificação</span><select className="field__input" value={form.is_fractional?'fractional':'whole'} onChange={e=>setForm(c=>({...c,is_fractional:e.target.value==='fractional',commercial_precision:e.target.value==='fractional'?2:0}))}><option value="whole">Indivisível</option><option value="fractional">Fracionável</option></select></label>
      <label className="field"><span className="field__label">Situação</span><select className="field__input" value={form.is_active?'active':'inactive'} onChange={e=>change('is_active',e.target.value==='active')}><option value="active">Ativa</option><option value="inactive">Inativa</option></select></label>
    </div><div style={{display:'flex',gap:8,marginTop:16}}><button className="button button_primary" disabled={busy}>Salvar</button>{editing&&<button className="button" type="button" onClick={()=>{setForm(blank);setEditing(false)}}>Cancelar</button>}</div>{message&&<p role={message==='Unidade salva.'?'status':'alert'}>{message}</p>}</form>
  <details className="panel" style={{marginTop:20}}><summary>Histórico de alterações de unidades</summary>{audit.map(row=><article key={row.id}><p><strong>{row.unit_code}</strong> · {new Date(row.created_at).toLocaleString('pt-BR')} · {row.actor_name||'Administrador'}</p><p>Anterior: {row.before_value?`${row.before_value.name} · Comercial ${row.before_value.commercial_precision} · Industrial ${row.before_value.industrial_precision}`:'Novo cadastro'}</p><p>Atual: {row.after_value?.name} · Comercial {row.after_value?.commercial_precision} · Industrial {row.after_value?.industrial_precision} · {row.after_value?.is_active?'Ativa':'Inativa'}</p></article>)}{!audit.length&&<p>Nenhuma alteração registrada.</p>}</details></section>;
}
