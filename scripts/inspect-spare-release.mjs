import 'dotenv/config';
import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import pg from 'pg';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
try{
const html=await(await fetch('https://os.torneadorauniversal.com.br/')).text();
const asset=html.match(/\/assets\/index-[^"']+\.js/)?.[0];
const js=asset?await(await fetch('https://os.torneadorauniversal.com.br'+asset)).text():'';
const local=await fs.readFile('../product-references-release/dist/index.html','utf8');
const sales=(await pool.query(`SELECT cs.sale_number,jsonb_array_length(cs.payment_methods_snapshot) conditions,
 (SELECT jsonb_agg(jsonb_build_object('condition',payment.ordinality,'type',payment.value->>'method_type','numbers',(SELECT jsonb_agg(piece.value->>'installment_number') FROM jsonb_array_elements(payment.value->'installments') piece(value)))) FROM jsonb_array_elements(cs.payment_methods_snapshot) WITH ORDINALITY payment(value,ordinality)) numbering,
 (SELECT count(*) FROM finance_charges c WHERE c.sale_id=cs.id) charges
 FROM commercial_sales cs WHERE cs.sale_number=847`)).rows;
const result={checked_at:new Date().toISOString(),asset,previous_local_asset:local.match(/\/assets\/index-[^"']+\.js/)?.[0],has_refresh_button:js.includes('Atualizar lista'),has_issued_page:js.includes('finance-issued-page'),sale847:sales,read_only:true};
await fs.mkdir('reports/spare-parts-pdv',{recursive:true});await fs.writeFile('reports/spare-parts-pdv/before.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{await pool.end()}
