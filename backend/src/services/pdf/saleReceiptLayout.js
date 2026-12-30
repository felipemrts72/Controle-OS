import {httpError} from '../../utils/httpError.js';
export function receiptCents(value){
 const text=String(value??'0');if(!/^-?\d+(?:\.\d{1,2})?$/.test(text))throw httpError(409,'Valor comercial inválido no comprovante.');
 const negative=text.startsWith('-'),[whole,fraction='']=text.replace('-','').split('.');return (BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0')))*(negative?-1n:1n);
}
export function saleFinancialSummary(sale,items){
 const net=items.reduce((sum,i)=>sum+receiptCents(i.subtotal),0n),itemDiscount=items.reduce((sum,i)=>sum+receiptCents(i.discount_amount),0n);
 const gross=receiptCents(sale.items_gross_total),discounts=receiptCents(sale.items_discount_total),general=receiptCents(sale.discount_amount),freight=receiptCents(sale.freight_amount),extra=receiptCents(sale.surcharge_amount),total=receiptCents(sale.total);
 if(discounts!==itemDiscount||gross-discounts!==net||receiptCents(sale.subtotal)!==net||net-general+freight+extra!==total)throw httpError(409,'Os valores registrados da venda não fecham. Revise os dados comerciais antes de gerar o comprovante.');
 return {gross,itemDiscount:discounts,general,freight,extra,total,discountTotal:discounts+general};
}
// Split long text through the document context so every page keeps its header/footer.
export function receiptParagraph(context,text,{fontSize=9,spacingAfter=4,color='#1f2937',reserveEnd=0}={}){
 const {doc,margins}=context,width=doc.page.width-margins.left-margins.right;let remaining=String(text??'').trim();
 while(remaining){
  doc.font('Helvetica').fontSize(fontSize);const height=value=>doc.heightOfString(value,{width,lineGap:1}),available=doc.page.height-margins.bottom-doc.y;
  if(available<fontSize*2+4){context.addPage();continue;}
  if(height(remaining)+reserveEnd<=available){doc.fillColor(color).text(remaining,margins.left,doc.y,{width,lineGap:1});doc.y+=spacingAfter;break;}
  if(height(remaining)+reserveEnd<=doc.page.height-margins.bottom-(context.contentTop??margins.top)){context.addPage();continue;}
  let low=1,high=remaining.length;while(low<high){const mid=Math.ceil((low+high)/2);if(height(remaining.slice(0,mid))<=available-4)low=mid;else high=mid-1;}
  let cut=low;const boundary=Math.max(remaining.lastIndexOf(' ',cut),remaining.lastIndexOf('\n',cut));if(boundary>cut/2)cut=boundary;
  doc.fillColor(color).text(remaining.slice(0,cut),margins.left,doc.y,{width,lineGap:1});remaining=remaining.slice(cut).trimStart();if(remaining)context.addPage();
 }
}
export function receiptSection(context,title,nextHeight=40){
 const {doc,margins}=context;const needed=25+nextHeight;
 if(doc.y+needed>doc.page.height-margins.bottom)context.addPage();const y=doc.y,width=doc.page.width-margins.left-margins.right;
 doc.fillColor('#f1f5f9').rect(margins.left,y,width,19).fill();doc.fillColor('#1f3a5f').font('Helvetica-Bold').fontSize(9).text(title,margins.left+7,y+5,{width:width-14,lineBreak:false});doc.y=y+25;
}
export function receiptTotal(context,label,cents,bold=false){
 const {doc,margins}=context,width=doc.page.width-margins.left-margins.right;if(doc.y+20>doc.page.height-margins.bottom)context.addPage();const y=doc.y,value=(Number(cents)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 doc.font(bold?'Helvetica-Bold':'Helvetica').fontSize(bold?10:9).fillColor('#1f2937').text(label,margins.left,y,{width:width*.74,lineBreak:false}).text(value,margins.left+width*.74,y,{width:width*.26,align:'right',lineBreak:false});doc.y=y+(bold?20:15);
}
