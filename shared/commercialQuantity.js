const indivisible = new Set(['UN','UND','PC','PÇ','PÇS','CJ','CONJ','JG','KIT','PAR','PEÇA','PEÇAS']);

export function commercialQuantityScale(unit) {
  const code=String(unit||'UN').trim().toUpperCase();
  if(code==='KG')return 2;
  return indivisible.has(code)||!code ? 0 : 3;
}

export function normalizeCommercialQuantity(value,unit) {
  const scale=commercialQuantityScale(unit);
  const text=String(value??'').trim().replace(',','.');
  const pattern=scale===0?/^\d+$/ : new RegExp(`^\\d+(?:\\.\\d{1,${scale}})?$`);
  if(!pattern.test(text)||Number(text)<=0)throw new Error(scale===0?`A quantidade em ${unit||'UN'} deve ser um inteiro positivo.`:`A quantidade em ${unit||'UN'} aceita até ${scale} casas decimais.`);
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
  return scale===0?'1':scale===2?'0.01':'0.001';
}
