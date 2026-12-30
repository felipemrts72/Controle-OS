import {DEFAULT_SALE_DECLARATION} from '../../../../shared/saleReceipt.js';
import {saleFinancialSummary,receiptCents,receiptParagraph,receiptSection,receiptTotal} from './saleReceiptLayout.js';
import {creditCardDocumentSummary} from '../../../../shared/creditCard.js';
import { query } from '../../database/pool.js';
import {createPdfDocument,addKeyValueGrid,addTable,ensurePageSpace,finalizePdf,formatCurrencyBR,formatDateBR,formatDateTimeBR} from './pdfDocument.js';
import {formatCommercialQuantity} from '../../../../shared/commercialQuantity.js';
import {deliveryModes} from '../../../../shared/saleDelivery.js';
const paymentNames={cash:'Dinheiro',pix:'Pix convencional',bank_slip:'Boleto',debit_card:'Cartão de débito',credit_card:'Cartão de crédito',bank_transfer:'Transferência bancária',check:'Cheque',other:'Outra condição'};
export function salePaymentDisplayRows(schedule,methods){
 const rows=[],used=new Set(),byId=new Map(schedule.map(slot=>[slot.installment,slot]));
 for(const method of methods){
  const slots=(method.installments||[]).map(piece=>byId.get(piece.id)).filter(Boolean);
  if(method.method_type==='credit_card'&&slots.length){
   const amount=slots.reduce((sum,slot)=>sum+Number(slot.amount),0),received=slots.reduce((sum,slot)=>sum+Number(slot.received_amount||0),0);
   rows.push({method:'Cartão de crédito — '+creditCardDocumentSummary(method.amount,method.installment_count),amount,date:'-',status:received>=amount?'Recebido':received>0?'Parcialmente recebido':'Pendente'});slots.forEach(slot=>used.add(slot.installment));continue;
  }
  if(slots.length&&slots.every(slot=>Number(slot.received_amount)>=Number(slot.amount))){
   const types=new Set(slots.map(slot=>slot.method));
   if(types.size===1){rows.push({method:method.method_type==='credit_card'?'Cartão de crédito — '+creditCardDocumentSummary(method.amount,method.installment_count):method.is_dynamic_pix?'Pix dinâmico':paymentNames[slots[0].method]||method.description||slots[0].method,amount:slots.reduce((sum,slot)=>sum+Number(slot.amount),0),date:'-',status:'Recebido'});slots.forEach(slot=>used.add(slot.installment))}
  }
 }
 for(const slot of schedule){if(used.has(slot.installment))continue;
  const condition=methods.find(method=>(method.installments||[]).some(piece=>piece.id===slot.installment)),count=condition?.installments?.length;
  const received=Number(slot.received_amount||0),paid=received>=Number(slot.amount);
  rows.push({method:(condition?.method_type==='credit_card'?'Cartão de crédito — '+creditCardDocumentSummary(condition.amount,condition.installment_count):condition?.is_dynamic_pix?'Pix dinâmico':paymentNames[slot.method]||slot.description||'Não informado')+(!paid&&count>1&&condition?.method_type!=='credit_card'?' · '+slot.number+'/'+count:''),amount:slot.amount,date:paid||condition?.method_type==='credit_card'?'-':formatDateBR(slot.due),status:paid?'Recebido':received>0?'Parcialmente recebido':'Pendente'});
 }
 return rows;
}
export async function saleCommercialPdf(saleId,database={query}){
 const sale=(await database.query('SELECT s.*,q.company_snapshot,q.company_logo_snapshot FROM commercial_sales s JOIN commercial_quotes q ON q.id=s.commercial_quote_id WHERE s.id=$1',[saleId])).rows[0];if(!sale)return null;
 const declaration=(await database.query('SELECT sale_receipt_declaration FROM company_settings WHERE singleton_key=TRUE LIMIT 1')).rows[0]?.sale_receipt_declaration??DEFAULT_SALE_DECLARATION;
 const items=(await database.query('SELECT * FROM commercial_sale_items WHERE commercial_sale_id=$1 ORDER BY line_order',[saleId])).rows;
 const schedule=(await database.query(`SELECT i.*,c.status charge_status,c.payment_data charge_data,COALESCE(a.received_amount,0) received_amount FROM sale_installments i
 LEFT JOIN finance_charges c ON c.sale_id=i.sale_id AND c.installment=i.installment AND c.status<>'cancelled'
 LEFT JOIN LATERAL(SELECT sum(a.amount) received_amount FROM sale_allocations a JOIN sale_receipts r ON r.id=a.receipt_id WHERE r.sale_id=i.sale_id AND a.installment=i.installment AND r.reversed_at IS NULL)a ON true
 WHERE i.sale_id=$1 ORDER BY i.number,i.installment`,[saleId])).rows;
 const received=(await database.query('SELECT COALESCE(sum(amount),0) amount FROM sale_receipts WHERE sale_id=$1 AND reversed_at IS NULL',[saleId])).rows[0].amount;
 const codes=[...new Set(items.map(item=>item.measurement_unit_snapshot).filter(Boolean))];
 const units=codes.length?(await database.query('SELECT code,commercial_precision,is_fractional FROM measurement_units WHERE code=ANY($1::text[])',[codes])).rows:[];
 const unitMap=new Map(units.map(unit=>[unit.code,unit]));
 const company={...(sale.company_snapshot||{}),logo:sale.company_logo_snapshot||null},customer=sale.customer_snapshot||{},address=customer.address||{},methods=sale.payment_methods_snapshot||[];
 const accountIds=[...new Set(methods.flatMap(m=>(m.installments||[]).map(i=>i.bank_account_id||m.bank_account_id)).filter(Boolean))];
 const accounts=accountIds.length?(await database.query('SELECT id,name FROM finance_accounts WHERE id::text=ANY($1::text[])',[accountIds])).rows:[];
 const totals=saleFinancialSummary(sale,items),receivedCents=receiptCents(received),balanceCents=totals.total>receivedCents?totals.total-receivedCents:0n;
 const context=createPdfDocument({title:'Comprovante comercial de venda',subtitle:'Venda nº '+sale.sale_number+' · '+formatDateTimeBR(sale.approved_at,'America/Cuiaba'),company,timeZone:'America/Cuiaba'});
 context.contentTop=context.doc.y;
 receiptSection(context,'Cliente');addKeyValueGrid(context,[{label:'Cliente',value:customer.name||sale.customer_name_snapshot},{label:'CPF/CNPJ',value:customer.tax_id||'Não informado'}]);
 const destination=[address.street,address.number,address.complement,address.neighborhood,address.city,address.state,address.zip_code].filter(Boolean).join(', ');if(destination)receiptParagraph(context,destination,{fontSize:8});
 receiptSection(context,'Produtos');
 addTable(context,{columns:[{key:'product_code_snapshot',label:'Código',width:.09},{key:'description',label:'Produto / descrição',width:.28},{key:'quantityText',label:'Qtd.',width:.07,align:'right'},{key:'measurement_unit_snapshot',label:'Un.',width:.09},{key:'unit_price',label:'Unitário',width:.15,align:'right',format:formatCurrencyBR},{key:'discount_amount',label:'Desconto',width:.14,align:'right',format:formatCurrencyBR},{key:'subtotal',label:'Subtotal',width:.18,align:'right',format:formatCurrencyBR}],rows:items.map(item=>({...item,quantityText:formatCommercialQuantity(item.quantity,unitMap.get(item.measurement_unit_snapshot)||item.measurement_unit_snapshot),description:[item.product_name_snapshot,item.description_snapshot!==item.product_name_snapshot?item.description_snapshot:null].filter(Boolean).join('\n')}))});
 const summaryCount=4+Number(totals.itemDiscount>0n)+Number(totals.general>0n)+Number(totals.itemDiscount>0n&&totals.general>0n)+Number(totals.freight>0n)+Number(totals.extra>0n);
 receiptSection(context,'Resumo financeiro',summaryCount*16);
 receiptTotal(context,'Subtotal dos produtos',totals.gross);
 if(totals.itemDiscount>0n)receiptTotal(context,'Descontos por item',totals.itemDiscount);
 if(totals.general>0n)receiptTotal(context,'Desconto geral da venda',totals.general);
 if(totals.itemDiscount>0n&&totals.general>0n)receiptTotal(context,'Desconto total (itens + geral) — informativo',totals.discountTotal);
 if(totals.extra>0n)receiptTotal(context,'Acréscimos',totals.extra);
 if(totals.freight>0n)receiptTotal(context,'Frete',totals.freight);
 receiptTotal(context,'Total final da venda',totals.total,true);
 receiptTotal(context,'Valor recebido',receivedCents);
 receiptTotal(context,'Saldo pendente',balanceCents);
 receiptSection(context,'Condições de pagamento');
 addTable(context,{columns:[{key:'method',label:'Forma de pagamento',width:.36},{key:'amount',label:'Valor',width:.22,align:'right',format:formatCurrencyBR},{key:'date',label:'Data prevista',width:.19},{key:'status',label:'Situação',width:.23}],rows:salePaymentDisplayRows(schedule,methods)});
 if(accounts.length)receiptParagraph(context,'Instituição financeira: '+accounts.map(account=>account.name).join(' · '),{fontSize:8});
 for(const slot of schedule.filter(slot=>slot.method==='bank_slip')){const details=[];if(slot.charge_data?.interest?.value)details.push('Juros contratados: '+slot.charge_data.interest.value+'% após vencimento');if(slot.charge_data?.fine?.value)details.push('Multa contratada: '+slot.charge_data.fine.value+'% após vencimento');if(details.length)receiptParagraph(context,'Boleto '+(slot.number||'')+' · '+details.join(' · '),{fontSize:8})}
 if(sale.delivery){const d=sale.delivery;receiptSection(context,'Entrega / retirada',30);receiptParagraph(context,[deliveryModes[d.mode]||d.mode||'A definir',d.recipient&&'Retirada por: '+d.recipient,d.carrier&&'Transportadora: '+d.carrier,[d.address,d.city,d.state,d.zip].filter(Boolean).join(', '),d.contact&&'Contato: '+d.contact,d.volume_quantity&&'Volumes: '+d.volume_quantity,d.gross_weight_kg&&'Peso bruto: '+d.gross_weight_kg+' kg'].filter(Boolean).join(' · '),{fontSize:8});for(const note of [d.notes,d.transport_notes].filter(Boolean))receiptParagraph(context,note,{fontSize:8});}
 if(sale.notes){receiptSection(context,'Observações');receiptParagraph(context,sale.notes)}
 receiptParagraph(context,declaration,{fontSize:9,reserveEnd:72});
 ensurePageSpace(context,72);const {doc,margins}=context;doc.y+=23;const y=doc.y;doc.strokeColor('#94a3b8').moveTo(margins.left,y).lineTo(doc.page.width-margins.right,y).stroke();doc.y=y+6;receiptParagraph(context,'Assinatura do cliente ou representante autorizado',{fontSize:8});receiptParagraph(context,'Nome / CPF: ___________________________________     Data: ____/____/________',{fontSize:8});
 receiptParagraph(context,'Este comprovante comercial não substitui o documento fiscal obrigatório. A entrega ou retirada depende de registro próprio.',{fontSize:8,color:'#64748b'});
 return finalizePdf(context);
}
