import { performance } from 'node:perf_hooks';
import { pool } from '../backend/src/database/pool.js';
import { saleCommercialPdf } from '../backend/src/services/pdf/saleCommercialPdfService.js';
const timings=[];
const database={async query(sql,args){const start=performance.now();try{return await pool.query(sql,args)}finally{timings.push({query:sql.split(' FROM ')[1]?.split(' ')[0]||'query',ms:Math.round((performance.now()-start)*100)/100})}}};
try{
 const sales=(await pool.query('SELECT id,origin FROM commercial_sales ORDER BY approved_at DESC LIMIT 3')).rows;
 for(const sale of sales){timings.length=0;const cpu=process.cpuUsage(),memory=process.memoryUsage().rss,start=performance.now();const pdf=await saleCommercialPdf(sale.id,database);console.log(JSON.stringify({origin:sale.origin,total_ms:performance.now()-start,bytes:pdf?.length,cpu:process.cpuUsage(cpu),rss_delta:process.memoryUsage().rss-memory,queries:[...timings]}));}
}finally{await pool.end()}
