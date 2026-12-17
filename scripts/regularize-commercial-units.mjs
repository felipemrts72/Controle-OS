import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {pool} from '../backend/src/database/pool.js';
import {regularizeCommercialUnits} from '../backend/src/services/commercialUnitRegularization.js';
const apply=process.argv.includes('--apply');let client;
try{
 if(apply){const manifest=JSON.parse(await fs.readFile(process.argv[process.argv.indexOf('--apply')+1],'utf8'));if(!manifest.verified_toc||Date.now()-Date.parse(manifest.created_at)>86400000)throw Error('Backup recente e verificado obrigatório.');const hash=createHash('sha256');for await(const chunk of createReadStream(manifest.file))hash.update(chunk);if(hash.digest('hex')!==manifest.sha256)throw Error('Hash do backup divergente.');}
 client=await pool.connect();await client.query('BEGIN');await client.query("SELECT pg_advisory_xact_lock(hashtext('commercial_unit_regularization'))");
 const actor=(await client.query("SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug='admin' AND u.is_active AND u.approval_status='approved' ORDER BY u.id LIMIT 1")).rows[0];if(!actor)throw Error('Administrador de auditoria não encontrado.');
 const summary=await regularizeCommercialUnits(client,actor.id,{apply});
 if(apply)await client.query('COMMIT');else await client.query('ROLLBACK');
 const report={executed_at:new Date().toISOString(),apply,...summary};console.log(JSON.stringify(report));
 if(apply){await fs.mkdir('reports/commercial-unit-fix-2026-12-16',{recursive:true});await fs.writeFile('reports/commercial-unit-fix-2026-12-16/regularization.json',JSON.stringify(report,null,2)+'\n');}
}catch(error){if(client)await client.query('ROLLBACK');throw error}finally{client?.release();await pool.end()}
