import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../services/api.js';
import './ProductReferences.css';

const types=[['variant','Variante do equipamento'],['spare_part','Peça de reposição'],['accessory','Acessório'],['component','Componente']];

export function ReferencePicker({value='',label='Produto de referência',onChange,disabled=false,filter=false,exclude=[]}) {
  const container=useRef(null);
  const id=useId(); const [query,setQuery]=useState(''); const [options,setOptions]=useState([]);
  const [open,setOpen]=useState(false); const [loading,setLoading]=useState(false); const [error,setError]=useState('');
  useEffect(()=>{if(!open)return;let live=true; const controller=new AbortController();
    const timer=setTimeout(async()=>{setLoading(true);setError('');try {const {data}=await api.get('/products/reference-options',{params:{q:query},signal:controller.signal});if(live)setOptions(data);}catch(e){if(live&&!controller.signal.aborted)setError('Não foi possível carregar as referências.');}finally{if(live)setLoading(false);}},180);
    return()=>{live=false;clearTimeout(timer);controller.abort();};
  },[query,open]);
  useEffect(()=>{if(!open)return;const outside=event=>{if(!container.current?.contains(event.target))setOpen(false);};document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);},[open]);
  function choose(item){onChange(item.id,item.name);setOpen(false);setQuery('');}
  return <div className="reference-picker" ref={container} onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))setOpen(false);}}><label className="field" htmlFor={id}><span className="field__label">{label}</span><input id={id} className="field__input" disabled={disabled} role="combobox" aria-expanded={open} aria-controls={id+'-options'} autoComplete="off" placeholder={value || 'Pesquisar nome ou código'} value={query} onFocus={()=>setOpen(true)} onChange={e=>{setQuery(e.target.value);setOpen(true);}} onKeyDown={e=>{if(e.key==='Escape')setOpen(false);if(e.key==='ArrowDown'){e.preventDefault();document.getElementById(id+'-options')?.querySelector('button')?.focus();}}}/></label>
    {open&&!disabled&&<div id={id+'-options'} className="reference-picker__options" onMouseDown={event=>event.preventDefault()} role="listbox" aria-label={label} onKeyDown={e=>{if(e.key==='Escape'){setOpen(false);document.getElementById(id)?.focus();}if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const buttons=[...e.currentTarget.querySelectorAll('button')];const index=buttons.indexOf(document.activeElement);buttons[(index+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus();}}}>
      {filter&&<><button type="button" role="option" aria-selected={!value} onClick={()=>choose({id:'',name:'Todos os produtos de referência'})}>Todos os produtos de referência</button><button type="button" role="option" aria-selected={value==='Produtos sem referência'} onClick={()=>choose({id:'none',name:'Produtos sem referência'})}>Produtos sem referência</button></>}
      {loading&&<p role="status">Carregando referências...</p>}{error&&<p role="alert">{error}</p>}
      {!loading&&!error&&options.filter(item=>!exclude.includes(item.id)).map(item=><button type="button" role="option" aria-selected={value===item.name} key={item.id} onClick={()=>choose(item)}>{item.name}<small>{[item.internal_code,item.commercial_number,item.commercial_code].filter(Boolean).join(' · ')}</small></button>)}
      {!loading&&!error&&!options.length&&<p>Nenhuma referência encontrada. Marque um equipamento como referência na ficha do produto.</p>}
      <button type="button" onClick={()=>setOpen(false)}>Fechar seleção</button>
    </div>}
  </div>;
}

export function ProductReferences({value,onChange,unit,disabled=false,commercial=false}) {
  const links=value.reference_links||[];
  function change(index,field,content){onChange({...value,reference_links:links.map((link,i)=>i===index?{...link,[field]:content}:link)});}
  return <section className="product-references"><h2>Produtos de referência</h2>
    <label><input type="checkbox" checked={value.is_reference||false} disabled={disabled} onChange={e=>onChange({...value,is_reference:e.target.checked})}/> Utilizar como produto de referência</label>
    <p>{commercial?'Somente os relacionamentos confirmados e salvos nesta ficha são usados no Catálogo, orçamento e PDV. Referências do Estoque podem ser carregadas para revisão antes de salvar.':'Classificação operacional. As referências precisam ser confirmadas e salvas na ficha comercial para uso em orçamentos e vendas.'} Não altera a fabricação ou o estoque.</p>
    <div className="product-references__links">{links.map((link,index)=><div className="product-references__row" key={index}>
      <ReferencePicker label="Produto de referência" value={link.reference_name||''} disabled={disabled} exclude={links.filter((_,i)=>i!==index).map(item=>item.reference_id)} onChange={(id,name)=>onChange({...value,reference_links:links.map((item,i)=>i===index?{...item,reference_id:id,reference_name:name}:item)})}/>
      <label className="field"><span className="field__label">Tipo de relacionamento</span><select className="field__input" value={link.relationship_type} disabled={disabled} onChange={e=>change(index,'relationship_type',e.target.value)}>{types.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
      <label className="field"><span className="field__label">Quantidade padrão ({unit||'unidade não definida'})</span><input className="field__input" inputMode="decimal" value={String(link.default_quantity??1).replace('.',',')} required disabled={disabled} onChange={e=>change(index,'default_quantity',e.target.value)}/></label>
      <label className="field"><span className="field__label">Observação opcional</span><input className="field__input" maxLength={2000} value={link.notes||''} disabled={disabled} onChange={e=>change(index,'notes',e.target.value)}/></label>
      <button className="button" type="button" disabled={disabled} onClick={()=>onChange({...value,reference_links:links.filter((_,i)=>i!==index)})}>Remover vínculo</button>
    </div>)}</div>
    {!links.length&&<p>Sem vínculos. O produto pode ser salvo sem referência.</p>}
    <button type="button" className="button" disabled={disabled||links.length>=200} onClick={()=>onChange({...value,reference_links:[...links,{reference_id:'',reference_name:'',relationship_type:'spare_part',default_quantity:1,notes:''}]})}>Adicionar referência</button>
  </section>;
}
