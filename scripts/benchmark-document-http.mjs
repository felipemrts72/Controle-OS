import { performance } from 'node:perf_hooks';
import jwt from 'jsonwebtoken';
import { app } from '../backend/src/app.js';
import { pool } from '../backend/src/database/pool.js';
let server;
try{
 const user=(await pool.query("SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug='admin' AND u.is_active AND u.approval_status='approved' LIMIT 1")).rows[0];
 if(!user)throw Error('Administrador necessário para consulta de documentos.');
 const token=jwt.sign({id:user.id},process.env.JWT_SECRET||'dev-secret',{expiresIn:'5m'});
 server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));
 const sales=(await pool.query('SELECT id,origin FROM commercial_sales ORDER BY approved_at DESC LIMIT 3')).rows;
 const quotes=(await pool.query("SELECT id FROM commercial_quotes WHERE internal_pdv=FALSE ORDER BY updated_at DESC LIMIT 3")).rows;
 const documents=[...sales.map(s=>({kind:s.origin,path:'/api/commercial/sales/'+s.id+'/commercial-pdf'})),...quotes.map(q=>({kind:'quote',path:'/api/commercial/quotes/'+q.id+'/pdf'}))];
 const bases=['http://127.0.0.1:'+server.address().port,'http://127.0.0.1:4173'];
 // Public session use requires the explicit operator approval documented in this task.
 if(process.env.DOCUMENT_BENCH_PUBLIC==='approved')bases.push('https://os.torneadorauniversal.com.br');
 for(const document of documents)for(const base of bases){
 const start=performance.now();let received=0,headersMs=null;try{const r=await fetch(base+document.path,{redirect:'error',headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(60000)});headersMs=performance.now()-start;console.log(JSON.stringify({phase:'headers',base,kind:document.kind,status:r.status,headers_ms:headersMs,content_length:r.headers.get('content-length'),content_encoding:r.headers.get('content-encoding')}));const reader=r.body.getReader();while(true){const {done,value}=await reader.read();if(done)break;received+=value.byteLength;}console.log(JSON.stringify({phase:'complete',base,kind:document.kind,status:r.status,headers_ms:headersMs,total_ms:performance.now()-start,bytes:received}));}catch(e){console.log(JSON.stringify({base,error:e.name,headers_ms:headersMs,received_bytes:received,ms:performance.now()-start}));}
 }
}finally{if(server)await new Promise(r=>server.close(r));await pool.end()}
