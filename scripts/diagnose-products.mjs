// Diagnóstico somente de leitura. Nunca altera cadastros, saldos ou ordens.
import { pool } from '../backend/src/database/pool.js';
import { mkdir,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const normalize=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\bPCA\b/g,'PECA').replace(/\bCJ\b/g,'CONJUNTO').replace(/[^A-Z0-9]+/g,' ').trim().replace(/\s+/g,' ');
const bigrams=value=>new Set([...Array(Math.max(0,value.length-1))].map((_,index)=>value.slice(index,index+2)));
const similarity=(a,b)=>{const x=bigrams(a),y=bigrams(b);if(!x.size||!y.size)return 0;return 2*[...x].filter(value=>y.has(value)).length/(x.size+y.size)};
const csv=value=>'"'+String(value??'').replaceAll('"','""')+'"';
const output=resolve(process.argv[2]||'reports/product-review-2026-12-11');
try{
  const products=(await pool.query(`SELECT p.id,p.internal_code,p.name,p.type,p.measurement_unit_code,p.is_active,p.review_status,
    (SELECT count(*)::int FROM commercial_products c WHERE c.operational_product_id=p.id) commercial_links,
    ((SELECT count(*)::int FROM product_components c WHERE c.product_id=p.id OR c.material_product_id=p.id)+(SELECT count(*)::int FROM product_tree_nodes n WHERE n.product_id=p.id OR n.tree_id=p.id)) tree_uses,
    (SELECT count(*)::int FROM sold_items s WHERE s.product_id=p.id) production_uses,
    (SELECT count(*)::int FROM commercial_quote_items q WHERE q.product_id=p.id OR EXISTS(SELECT 1 FROM commercial_products c WHERE c.id=q.commercial_product_id AND c.operational_product_id=p.id)) quote_uses,
    (SELECT count(*)::int FROM commercial_sale_items s WHERE s.operational_product_id=p.id OR EXISTS(SELECT 1 FROM commercial_products c WHERE c.id=s.commercial_product_id AND c.operational_product_id=p.id)) sale_uses,
    (SELECT count(*)::int FROM purchase_request_items r WHERE r.product_id=p.id) purchase_uses
    FROM products p ORDER BY p.name,p.id`)).rows;
  const groups=new Map();
  for(const product of products){const key=normalize(product.name);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(product)}
  const exactDuplicates=[...groups.entries()].filter(([,items])=>items.length>1).flatMap(([key,items])=>{
    const sameName=new Set(items.map(item=>item.name)).size===1;
    const sameUnit=new Set(items.map(item=>item.measurement_unit_code||'')).size===1;
    const confidence=sameName&&sameUnit?'Alta':sameUnit?'Média':'Baixa';
    const suggested=[...items].sort((a,b)=>(b.commercial_links+b.tree_uses+b.production_uses+b.sale_uses+b.quote_uses+b.purchase_uses)-(a.commercial_links+a.tree_uses+a.production_uses+a.sale_uses+a.quote_uses+a.purchase_uses))[0];
    return items.map(item=>({group:key,confidence,reason:sameName&&sameUnit?'Nome e unidade idênticos':sameName?'Nome idêntico; unidade divergente':sameUnit?'Nome normalizado idêntico':'Nome normalizado idêntico; unidade divergente',suggested_id:suggested.id,suggestion_reason:'Maior número de vínculos e usos conhecidos; requer revisão humana',stock_balance:'não disponível',stock_movements:'não disponível',...item}));
  });
  const fuzzy=[];
  for(let left=0;left<products.length;left++)for(let right=left+1;right<products.length;right++){
    const a=products[left],b=products[right],ak=normalize(a.name),bk=normalize(b.name);
    if(ak===bk||ak.length<8||bk.length<8||ak.split(' ')[0]!==bk.split(' ')[0])continue;
    const score=similarity(ak,bk);if(score<.84)continue;
    const main=[a,b].sort((x,y)=>(y.commercial_links+y.tree_uses+y.production_uses+y.sale_uses+y.quote_uses+y.purchase_uses)-(x.commercial_links+x.tree_uses+x.production_uses+x.sale_uses+x.quote_uses+x.purchase_uses))[0];
    for(const item of [a,b])fuzzy.push({group:`SEMELHANÇA ${a.id.slice(0,8)} / ${b.id.slice(0,8)}`,confidence:'Baixa',reason:`Semelhança textual ${Math.round(score*100)}%; conferir dimensões, material e especificação`,suggested_id:main.id,suggestion_reason:'Maior número de vínculos conhecidos; requer revisão humana',stock_balance:'não disponível',stock_movements:'não disponível',...item});
  }
  const duplicates=[...exactDuplicates,...fuzzy];
  const statuses=(await pool.query('SELECT status,count(*)::int count FROM internal_orders GROUP BY status ORDER BY status')).rows;
  const orphanOrders=(await pool.query('SELECT count(*)::int count FROM internal_orders WHERE commercial_sale_id IS NULL AND commercial_quote_id IS NULL')).rows[0].count;
  const orderYears=(await pool.query("SELECT EXTRACT(YEAR FROM created_at)::int year_number,status,count(*)::int count FROM internal_orders GROUP BY 1,2 ORDER BY 1,2")).rows;
  const ordersWithoutItems=(await pool.query('SELECT count(*)::int count FROM internal_orders o WHERE NOT EXISTS(SELECT 1 FROM sold_items s WHERE s.internal_order_id=o.id)')).rows[0].count;
  const productReferenceTables=(await pool.query("SELECT table_name FROM information_schema.columns WHERE table_schema='public' AND column_name IN ('product_id','material_product_id','operational_product_id') GROUP BY table_name ORDER BY table_name")).rows.map(row=>row.table_name);
  const codeGroups=Object.groupBy(products.filter(p=>p.internal_code),p=>normalize(p.internal_code));
  const summary={date:'2026-12-11',total:products.length,active:products.filter(p=>p.is_active).length,inactive:products.filter(p=>!p.is_active).length,without_code:products.filter(p=>!p.internal_code).length,repeated_code_groups:Object.values(codeGroups).filter(items=>items.length>1).length,without_unit:products.filter(p=>!p.measurement_unit_code).length,not_approved:products.filter(p=>p.review_status!=='approved').length,without_identified_use:products.filter(p=>p.commercial_links+p.tree_uses+p.production_uses+p.quote_uses+p.sale_uses+p.purchase_uses===0).length,used_in_trees:products.filter(p=>p.tree_uses>0).length,used_in_production:products.filter(p=>p.production_uses>0).length,used_in_quotes:products.filter(p=>p.quote_uses>0).length,used_in_sales:products.filter(p=>p.sale_uses>0).length,used_in_purchases:products.filter(p=>p.purchase_uses>0).length,duplicate_groups:[...groups.values()].filter(items=>items.length>1).length,duplicate_records:exactDuplicates.length,fuzzy_pairs:fuzzy.length/2,commercial_without_operational:(await pool.query('SELECT count(*)::int count FROM commercial_products WHERE operational_product_id IS NULL')).rows[0].count,operational_with_multiple_commercial:products.filter(p=>p.commercial_links>1).length,orders_by_status:statuses,orders_by_year:orderYears,orders_without_items:ordersWithoutItems,orders_without_commercial_link:orphanOrders,product_reference_tables:productReferenceTables,stock_balance_note:'Nenhuma tabela de saldo ou movimentação foi identificada pelos nomes stock, inventory ou movement; não inferir saldo zero.'};
  await mkdir(output,{recursive:true});
  const columns=['group','confidence','reason','id','internal_code','name','measurement_unit_code','type','is_active','review_status','stock_balance','stock_movements','commercial_links','tree_uses','production_uses','quote_uses','sale_uses','purchase_uses','suggested_id','suggestion_reason'];
  await writeFile(resolve(output,'possible-duplicates.csv'),[columns.map(csv).join(','),...duplicates.map(row=>columns.map(column=>csv(row[column])).join(','))].join('\r\n'),'utf8');
  await writeFile(resolve(output,'summary.json'),JSON.stringify(summary,null,2),'utf8');
  console.log(JSON.stringify(summary));
}finally{await pool.end()}
