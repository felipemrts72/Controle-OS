export function creditCardSummary(amount,count=1){
 const cents=Math.round(Number(amount)*100),n=Number(count);if(!Number.isSafeInteger(cents)||cents<=0||!Number.isInteger(n)||n<1||n>120)return '';
 const base=Math.floor(cents/n),remainder=cents%n,money=value=>(value/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 return remainder?`${remainder}x de ${money(base+1)}${n>remainder?' + '+(n-remainder)+'x de '+money(base):''}`:`${n}x de ${money(base)}`;
}

export function creditCardDocumentSummary(amount,count=1){const n=Number(count);return Number.isInteger(n)&&n>0&&n<=120?n+'x':'1x';}
