import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import sharp from 'sharp';
import {saleCommercialPdf,salePaymentDisplayRows} from '../backend/src/services/pdf/saleCommercialPdfService.js';
import {formatCommercialQuantity} from '../shared/commercialQuantity.js';
const methods=[{method_type:'pix',installments:[{id:'pix'}]},{method_type:'check',installments:[{id:'check1'},{id:'check2'}]}];
const slots=[{installment:'pix',number:1,method:'pix',amount:'1000.00',due:'2026-12-18',received_amount:'1000.00'},{installment:'check1',number:1,method:'check',amount:'500.00',due:'2027-01-18',received_amount:'0.00'},{installment:'check2',number:2,method:'check',amount:'500.00',due:'2027-02-18',received_amount:'0.00'}];
test('pagamentos exibem apenas recebimentos registrados e numeram as parcelas por condição',()=>{
 const rows=salePaymentDisplayRows(slots,methods);assert.deepEqual(rows.map(row=>[row.method,row.status,row.date]),[['Pix convencional','Recebido','-'],['Cheque · 1/2','Pendente','18/01/2027'],['Cheque · 2/2','Pendente','18/02/2027']]);
 assert.equal(salePaymentDisplayRows([{...slots[0],received_amount:0}],methods)[0].status,'Pendente');
 assert.equal(salePaymentDisplayRows([slots[0]],[{...methods[0],is_dynamic_pix:true}])[0].method,'Pix dinâmico');
});
test('quantidades mantêm os valores armazenados e respeitam a precisão comercial',()=>{
 for(const [value,unit,expected] of [['5.000','UN','5'],['10.000','UN','10'],['2.500','KG','2,50'],['15.750','KG','15,75'],['1.234','M','1,234']])assert.equal(formatCommercialQuantity(value,unit),expected);
 assert.equal(formatCommercialQuantity('1.2345',{code:'M',commercial_precision:4,is_fractional:true}),'1,2345');
});
for(const [name,received,count] of [['imediato',2000,3],['misto',1000,4],['futuro',0,4],['multipaginas',1000,95]])test('comprovante A4 '+name+' somente leitura',async()=>{
 const logo=await sharp(Buffer.from('<svg width="180" height="60"><rect width="180" height="60" fill="#1f3a5f"/><text x="14" y="40" fill="white" font-size="28">OliMen</text></svg>')).png().toBuffer();
 const sale={id:'fixture',sale_number:999,approved_at:'2026-12-18T15:00:00Z',total:'2000.00',company_snapshot:{nome_fantasia:'OliMen - Empresa fictícia',razao_social:'Empresa de homologação visual',cnpj:'12345678000195',telefone:'65999999999',endereco:'Rua de teste',numero:'100',cidade:'Cuiabá',estado:'MT'},company_logo_snapshot:logo,customer_name_snapshot:'Cliente fictício',customer_snapshot:{name:'Cliente fictício',tax_id:'52998224725',address:{street:'Rua fictícia',number:'12',city:'Cuiabá',state:'MT'}},payment_methods_snapshot:methods,delivery:{mode:'retirada',recipient:'Cliente fictício',notes:'Retirada mediante identificação.'},notes:'Documento fictício para verificação visual. Nenhuma cobrança foi emitida.'};
 const schedule=received===2000?[{...slots[0],amount:'2000.00',received_amount:'2000.00'}]:slots.map(slot=>({...slot,received_amount:received===0?'0.00':slot.received_amount}));
 const items=Array.from({length:count},(_,i)=>({product_code_snapshot:'P'+String(i+1).padStart(3,'0'),product_name_snapshot:'Produto de teste '+(i+1),description_snapshot:i%3===0?'Descrição complementar do produto, com informação suficiente para verificar quebra de linhas.':null,quantity:i%2?'2.500':'5.000',measurement_unit_snapshot:i%2?'KG':'UN',unit_price:'100.00',discount_amount:'0.00',subtotal:'500.00'}));
 const database={async query(sql){assert.match(sql.trim(),/^SELECT/i);if(sql.includes('q.company_snapshot'))return {rows:[sale]};if(sql.includes('FROM commercial_sale_items'))return {rows:items};if(sql.includes('FROM sale_installments'))return {rows:schedule};if(sql.includes('FROM sale_receipts'))return {rows:[{amount:received}]};if(sql.includes('FROM measurement_units'))return {rows:[{code:'UN',commercial_precision:0,is_fractional:false},{code:'KG',commercial_precision:2,is_fractional:true}]};throw Error(sql)}};
 const started=performance.now(),pdf=await saleCommercialPdf(sale.id,database);const elapsed=performance.now()-started;assert.equal(pdf.subarray(0,5).toString(),'%PDF-');await fs.mkdir('tmp/pdfs',{recursive:true});const file='tmp/pdfs/venda-'+name+'.pdf';await fs.writeFile(file,pdf);
 const {getDocument}=await import('file:///C:/Users/Win%2010/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/pdfjs-dist/legacy/build/pdf.mjs');const document=await getDocument({data:new Uint8Array(pdf),useSystemFonts:true,disableFontFace:true}).promise;let text='';for(let page=1;page<=document.numPages;page++){text+=(await(await document.getPage(page)).getTextContent()).items.map(item=>item.str).join(' ')+'\n'}await document.destroy();assert.match(text,/Comprovante comercial de venda/);assert.match(text,/2,50/);assert.doesNotMatch(text,/5\.000/);assert.match(text,/documento fiscal obrigatório/);if(received<2000)assert.match(text,/Assinatura do cliente/);if(count>50)assert.ok((pdf.toString('latin1').match(/\/Type \/Page\b/g)||[]).length>2);console.log(name+': '+Math.round(elapsed)+' ms');
});
