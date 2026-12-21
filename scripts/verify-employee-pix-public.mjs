import assert from 'node:assert/strict';import fs from 'node:fs/promises';import jwt from 'jsonwebtoken';import {pool} from '../backend/src/database/pool.js';
const base='https://os.torneadorauniversal.com.br',result={};
try{const health=await fetch(base+'/api/health');assert.equal(health.status,200);result.backend=health.status;
 const html=await fetch(base+'/');assert.equal(html.status,200);const asset=(await html.text()).match(/src="([^"]*\/assets\/index-[^"]+\.js)"/)[1],local=(await fs.readFile('dist/index.html','utf8')).match(/src="([^"]*\/assets\/index-[^"]+\.js)"/)[1];assert.equal(asset,local);assert.equal((await fetch(base+asset)).status,200);result.frontend=html.status;result.asset=asset;result.sameBuild=true;
 const admin=(await pool.query("SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug='admin' AND u.is_active AND u.approval_status='approved' LIMIT 1")).rows[0];assert.ok(admin);const token=jwt.sign({id:admin.id},process.env.JWT_SECRET,{expiresIn:'2m'}),headers={Authorization:'Bearer '+token};
 const list=await fetch(base+'/api/employees?page=1&page_size=1&status=ativo&sort=full_name&direction=asc',{headers});assert.equal(list.status,200);result.employeeList=list.status;
 const indicators=await fetch(base+'/api/employees/indicators',{headers});assert.equal(indicators.status,200);const data=await indicators.json();assert.equal(data.scope.status,'ativo');assert.equal(data.scope.employment_status,'ativo');assert.ok(Array.isArray(data.rows));result.indicators=indicators.status;result.financialDefaultScope='ativos e não desligados';
 assert.equal((await fetch(base+'/api/employees/indicators')).status,401);result.unauthenticatedIndicators=401;
 const migration=(await pool.query('SELECT filename FROM schema_migrations WHERE filename=$1',['20261221_employee_insights_anonymous_pix.sql'])).rows[0];assert.ok(migration);result.migration=migration.filename;
 const enabled=(await pool.query('SELECT count(*)::int n FROM finance_asaas_preferences WHERE anonymous_pix_enabled')).rows[0].n;assert.equal(enabled,0);result.anonymousPixEnabled=enabled;
 await fs.writeFile('reports/employee-pix/public.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
}finally{await pool.end()}
