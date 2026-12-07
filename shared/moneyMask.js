export function progressiveMoney(text){const digits=String(text||'').replace(/\D/g,'').slice(0,14);return digits?(Number(digits)/100).toFixed(2):''}
export function moneyFromPaste(text){
  const clean=String(text).replace(/[^\d,.-]/g,'');
  if(!clean)return '';
  if(clean.includes(','))return (Number(clean.replace(/\./g,'').replace(',','.'))||0).toFixed(2);
  if(clean.includes('.'))return (Number(clean)||0).toFixed(2);
  return progressiveMoney(clean);
}
