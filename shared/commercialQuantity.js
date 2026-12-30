import {canonicalUnitCode} from './unitCode.js';
const indivisible = new Set(['UN','UND','PC','PÇ','PÇS','CJ','JG','KIT','PAR','PEÇA','PEÇAS']);
let configuredUnits=new Map();
export function configureCommercialUnits(units){configuredUnits=new Map(units.map(unit=>[unit.code,unit]));}

export function commercialQuantityScale(unit) {
  if(typeof unit==='string'&&configuredUnits.has(unit))return commercialQuantityScale(configuredUnits.get(unit));
  if(unit && typeof unit==='object') {
    if(unit.is_fractional===false)return 0;
    const precision=Number(unit.commercial_precision);
    if(Number.isInteger(precision)&&precision>=0&&precision<=6)return precision;
    throw new Error('Configuração comercial da unidade inválida.');
  }
  const code=String(canonicalUnitCode(unit)||'UN').trim().toUpperCase();
  if(code==='KG')return 2;
  return indivisible.has(code)||!code ? 0 : 3;
}

export function normalizeCommercialQuantity(value,unit) {
  const scale=commercialQuantityScale(unit);
  const label=typeof unit==='object'?unit.code:unit||'UN';
  const text=String(value??'').trim().replace(',','.');
  const pattern=scale===0?/^\d+$/ : new RegExp(`^\\d+(?:\\.\\d{1,${scale}})?$`);
  if(!pattern.test(text)||Number(text)<=0)throw new Error(scale===0?`A quantidade em ${label} deve ser um inteiro positivo.`:`A quantidade em ${label} aceita até ${scale} casas decimais.`);
  return text;
}

export function formatCommercialQuantity(value,unit) {
  const number=Number(String(value??'').replace(',','.'));
  if(!Number.isFinite(number))return '';
  const scale=commercialQuantityScale(unit);
  return number.toLocaleString('pt-BR',{minimumFractionDigits:scale===2?2:0,maximumFractionDigits:scale});
}

export function commercialQuantityStep(unit) {
  const scale=commercialQuantityScale(unit);
  return scale===0?'1':(1/10**scale).toFixed(scale);
}
