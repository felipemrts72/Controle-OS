import PDFDocument from 'pdfkit';
import { query } from '../../database/pool.js';
import { formatCurrencyBR, formatDateBR, formatDateTimeBR, safeText } from './pdfDocument.js';
import { deliveryModes } from '../../../../shared/saleDelivery.js';

export async function saleCommercialPdf(saleId,database={query}) {
  const sale=(await database.query(`SELECT s.*,q.company_snapshot FROM commercial_sales s JOIN commercial_quotes q ON q.id=s.commercial_quote_id WHERE s.id=$1`,[saleId])).rows[0];
  if(!sale)return null;
  const items=(await database.query('SELECT * FROM commercial_sale_items WHERE commercial_sale_id=$1 ORDER BY line_order',[saleId])).rows;
  const schedule=(await database.query('SELECT i.*,c.status charge_status,c.payment_data charge_data FROM sale_installments i LEFT JOIN finance_charges c ON c.sale_id=i.sale_id AND c.installment=i.installment AND c.status<>\'cancelled\' WHERE i.sale_id=$1 ORDER BY i.number,i.installment',[saleId])).rows;
  const received=(await database.query('SELECT COALESCE(sum(amount),0) amount FROM sale_receipts WHERE sale_id=$1 AND reversed_at IS NULL',[saleId])).rows[0].amount;
  const company=sale.company_snapshot||{},customer=sale.customer_snapshot||{},address=customer.address||{};
  const methods=sale.payment_methods_snapshot||[];
  const accountIds=[...new Set(methods.flatMap(m=>(m.installments||[]).map(i=>i.bank_account_id||m.bank_account_id)).filter(Boolean))];
  const accounts=accountIds.length?(await database.query('SELECT id,name FROM finance_accounts WHERE id::text=ANY($1::text[])',[accountIds])).rows:[];
  const paymentNames={cash:'Dinheiro',pix:'Pix',bank_slip:'Boleto',debit_card:'Cartão de débito',credit_card:'Cartão de crédito'};
  const pdf=new PDFDocument({size:'A4',margin:42,bufferPages:true});const chunks=[];pdf.on('data',chunk=>chunks.push(chunk));
  const done=new Promise((resolve,reject)=>{pdf.on('end',()=>resolve(Buffer.concat(chunks)));pdf.on('error',reject)});
  const blue='#1f3a5f',muted='#64748b',line='#cbd5e1';
  const heading=(title)=>{if(pdf.y>710)pdf.addPage();pdf.moveDown(.5).fillColor(blue).font('Helvetica-Bold').fontSize(12).text(title).moveDown(.4)};
  const row=(label,value)=>{if(pdf.y>745)pdf.addPage();pdf.fillColor(muted).font('Helvetica').fontSize(9).text(label,{continued:true}).fillColor('#1f2937').text('  '+safeText(value));};
  pdf.fillColor(blue).font('Helvetica-Bold').fontSize(20).text(safeText(company.nome_fantasia||company.razao_social,'OliMen'));
  pdf.fillColor(muted).font('Helvetica').fontSize(9).text([company.razao_social,company.cnpj,company.telefone].filter(Boolean).join(' · '));
  pdf.text([company.endereco,company.numero,company.bairro,company.cidade,company.estado,company.cep].filter(Boolean).join(', '));
  pdf.moveDown(.7).strokeColor(line).moveTo(42,pdf.y).lineTo(553,pdf.y).stroke();pdf.moveDown(.7);
  pdf.fillColor(blue).font('Helvetica-Bold').fontSize(16).text('COMPROVANTE COMERCIAL DE VENDA');
  pdf.fillColor(muted).font('Helvetica').fontSize(9).text('Documento comercial não fiscal · Venda nº '+sale.sale_number+' · '+formatDateTimeBR(sale.approved_at,'America/Cuiaba'));
  heading('Cliente');row('Nome:',customer.name||sale.customer_name_snapshot);if(customer.tax_id)row('CPF/CNPJ:',customer.tax_id);
  if(customer.id)row('Endereço:',[address.street,address.number,address.complement,address.neighborhood,address.city,address.state,address.zip_code].filter(Boolean).join(', '));
  heading('Produtos');
  for(const item of items){if(pdf.y>730)pdf.addPage();pdf.fillColor('#1f2937').font('Helvetica-Bold').fontSize(10).text(safeText(item.product_name_snapshot));pdf.font('Helvetica').fontSize(9).text('Qtd. '+item.quantity+(item.measurement_unit_snapshot?' '+item.measurement_unit_snapshot:'')+'  ·  Unitário '+formatCurrencyBR(item.unit_price)+'  ·  Desconto '+formatCurrencyBR(item.discount_amount)+'  ·  Subtotal '+formatCurrencyBR(item.subtotal));pdf.moveDown(.35)}
  pdf.moveDown(.3).strokeColor(line).moveTo(42,pdf.y).lineTo(553,pdf.y).stroke();pdf.moveDown(.4);
  row('Total:',formatCurrencyBR(sale.total));row('Recebido registrado:',formatCurrencyBR(received));row('Situação do recebimento:',Number(received)>=Number(sale.total)?'Recebido integralmente':Number(received)>0?'Parcialmente recebido':'Pendente');
  heading('Condições de pagamento');for(const entry of schedule)row('Parcela '+(entry.number||1)+':',(paymentNames[entry.method]||entry.method||'A definir')+' · '+formatCurrencyBR(entry.amount)+' · Vencimento '+formatDateBR(entry.due));
  for(const account of accounts)row('Instituição financeira:',account.name);
  const delivery=sale.delivery;
  if(delivery){heading('Entrega');row('Modalidade:',deliveryModes[delivery.mode]||delivery.mode||'A definir');if(delivery.recipient)row('Destinatário:',delivery.recipient);if(delivery.carrier)row('Transportadora:',delivery.carrier);if(delivery.address||delivery.city)row('Destino:',[delivery.address,delivery.city,delivery.state,delivery.zip].filter(Boolean).join(', '));if(delivery.contact)row('Contato:',delivery.contact);if(delivery.volume_quantity)row('Volumes:',delivery.volume_quantity);if(delivery.gross_weight_kg)row('Peso bruto (kg):',delivery.gross_weight_kg);if(delivery.notes||delivery.transport_notes)row('Instruções:',[delivery.notes,delivery.transport_notes].filter(Boolean).join(' · '));}
  if(sale.notes)row('Observações:',sale.notes);
  const boletos=schedule.filter(entry=>entry.method==='bank_slip');
  if(boletos.length){heading('Obrigações por boleto');for(const entry of boletos){row('Parcela '+(entry.number||1)+':',formatCurrencyBR(entry.amount)+' · '+formatDateBR(entry.due)+' · '+(entry.charge_status==='issued'?'Emitida':entry.charge_status||'Emissão pendente'));if(entry.charge_data?.interest?.value)row('Juros contratados:',String(entry.charge_data.interest.value)+'% após vencimento');if(entry.charge_data?.fine?.value)row('Multa contratada:',String(entry.charge_data.fine.value)+'% após vencimento');}
    row('Total em boletos:',formatCurrencyBR(boletos.reduce((sum,item)=>sum+Number(item.amount),0)));
    pdf.moveDown(.7).fillColor('#1f2937').font('Helvetica').fontSize(10).text('Declaro estar de acordo com os produtos, valores e condições comerciais descritos neste documento, reconhecendo a obrigação de pagamento das parcelas relacionadas, nas respectivas datas de vencimento.');
    if(pdf.y>690)pdf.addPage();pdf.moveDown(2).strokeColor(line).moveTo(42,pdf.y).lineTo(370,pdf.y).stroke();pdf.moveDown(.4);row('Assinatura:','Cliente ou representante autorizado');row('Nome do signatário:','____________________________');row('CPF do signatário:','____________________________');row('Data:','____/____/________');
  }
  pdf.moveDown(1).fillColor(muted).fontSize(8).text('Este comprovante comercial não substitui o documento fiscal obrigatório. A entrega ou retirada depende de registro próprio.');
  pdf.end();return done;
}
