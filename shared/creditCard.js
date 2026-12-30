export function creditCardSummary(amount,count=1){
 const n=Number(count);return Number.isInteger(n)&&n>=1&&n<=120?n+'x':'';
}
export const creditCardDocumentSummary=creditCardSummary;
