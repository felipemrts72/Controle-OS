import {useEffect,useRef,useState} from 'react';
import {api,apiErrorMessage} from '../services/api.js';
import {MeasurementUnitSelect} from './MeasurementUnitSelect/MeasurementUnitSelect.jsx';
export function CommercialUnitDialog({product,onSaved,onClose}){
 const [unit,setUnit]=useState('UN'),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const dialog=useRef(null);useEffect(()=>{dialog.current?.querySelector('select')?.focus()},[]);
 async function save(event){event.preventDefault();if(busy)return;setBusy(true);setError('');try{const result=await api.patch('/commercial/catalog/products/'+(product.commercial_product_id||product.id)+'/unit',{measurement_unit_code:unit});onSaved({...product,unit:result.data.measurement_unit_code,measurement_unit_code:result.data.measurement_unit_code,unit_is_valid:true})}catch(error){setError(apiErrorMessage(error))}finally{setBusy(false)}}
 return <div className="pdv-backdrop" style={{zIndex:2100}} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(!busy)onClose()}}}><section ref={dialog} className="panel" style={{width:'min(420px,94vw)',margin:'auto'}} role="dialog" aria-modal="true" aria-label="Regularizar unidade comercial"><h2>Unidade comercial</h2><p>{product.name}</p><form onSubmit={save}><MeasurementUnitSelect value={unit} onChange={e=>setUnit(e.target.value)} label="Unidade comercial"/>{error&&<p role="alert">{error}</p>}<div style={{display:'flex',gap:8,marginTop:12}}><button className="button button_primary" disabled={busy}>Salvar e continuar</button><button className="button" type="button" disabled={busy} onClick={onClose}>Cancelar</button></div></form></section></div>;
}
