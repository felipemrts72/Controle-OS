import { useEffect, useRef,useState } from 'react';
import {canonicalUnitCode} from '../../../shared/unitCode.js';
import { api } from '../../services/api.js';
import { configureCommercialUnits } from '../../../shared/commercialQuantity.js';

let pendingUnits=null;
let loadedAt=0;
export function invalidateMeasurementUnits(){pendingUnits=null;loadedAt=0;}
export function loadMeasurementUnits(){
  if(!pendingUnits||Date.now()-loadedAt>30000){
    loadedAt=Date.now();
    pendingUnits=api.get('/measurement-units').then(response=>{configureCommercialUnits(response.data);return response.data}).catch(error=>{invalidateMeasurementUnits();throw error});
  }
  return pendingUnits;
}

export function MeasurementUnitSelect({ value='', onChange, required=true, disabled=false, label='Unidade' }) {
  value=canonicalUnitCode(value);
  const [units,setUnits]=useState([]);
  const typing=useRef({text:'',time:0});
  function searchByKeyboard(event){
    if(event.ctrlKey||event.metaKey||event.altKey||event.key.length!==1)return;
    const now=Date.now(),previous=now-typing.current.time<1500?typing.current.text:'';
    if(event.key===' '&&!previous)return;
    const text=previous+event.key;typing.current={text,time:now};
    const normalize=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');
    const query=normalize(text);
    const unit=units.find(u=>normalize(u.code).startsWith(query)||normalize(u.name).includes(query)||(u.aliases||[]).some(a=>normalize(a).startsWith(query)));
    if(unit){event.preventDefault();onChange?.({target:{value:unit.code},currentTarget:{value:unit.code}});}
  }
  useEffect(()=>{let active=true;loadMeasurementUnits().then(data=>{if(active)setUnits(data)}).catch(()=>{if(active)setUnits([])});return()=>{active=false}},[]);
  const isLegacy=Boolean(value)&&!units.some(unit=>unit.code===value);
  return <label className="field"><span className="field__label">{label}</span><select onKeyDown={searchByKeyboard} title="Com o seletor em foco, digite o código ou nome da unidade" aria-label={label} data-keyboard-field className="field__input" value={value} onBlur={()=>{typing.current={text:'',time:0}}} onChange={event=>{typing.current={text:'',time:0};onChange?.(event)}} required={required} disabled={disabled}><option value="">Selecione</option>{isLegacy&&<option value={value}>{value} — unidade legada</option>}{units.map(unit=><option value={unit.code} key={unit.code}>{unit.code} — {unit.name}</option>)}</select>{isLegacy&&<small>Valor histórico preservado. Selecione uma unidade padronizada para salvar.</small>}</label>;
}
