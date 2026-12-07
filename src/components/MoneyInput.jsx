import { forwardRef,useRef } from 'react';
import {progressiveMoney,moneyFromPaste} from '../../shared/moneyMask.js';

const format=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
export const moneyDisplay=value=>value===''||value==null?'':format.format(Number(value));
export const MoneyInput=forwardRef(function MoneyInput({value,onChange,...props},forwarded){
  const input=useRef(null);
  const current=String(value??'');
  function digitsChanged(text){onChange(progressiveMoney(text))}
  return <input {...props} ref={node=>{input.current=node;if(typeof forwarded==='function')forwarded(node);else if(forwarded)forwarded.current=node}} type="text" inputMode="numeric" autoComplete="off" value={moneyDisplay(current)}
    onChange={e=>digitsChanged(e.target.value)}
    onPaste={e=>{e.preventDefault();onChange(moneyFromPaste(e.clipboardData.getData('text')))}}
    onKeyDown={e=>{if(e.key==='Backspace'&&input.current?.selectionStart===input.current?.value.length){e.preventDefault();digitsChanged(current.replace(/\D/g,'').slice(0,-1))}}}/>;
});
