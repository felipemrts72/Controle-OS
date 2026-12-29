import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import jwt from 'jsonwebtoken';
import {app} from '../backend/src/app.js';
import {pool} from '../backend/src/database/pool.js';
const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));
const base='http://127.0.0.1:'+server.address().port;
try{
 const actor=(await pool.query("SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug='admin' AND u.is_active AND u.approval_status='approved' LIMIT 1")).rows[0];
 const token=jwt.sign({id:actor.id},process.env.JWT_SECRET,{expiresIn:'5m'}),checks=[];
 const get=async path=>{const res=await fetch(base+'/api'+path,{headers:{Authorization:'Bearer '+token}});assert.equal(res.status,200,path);checks.push({path,status:res.status});return res.json()};
 const refs=await get('/products/reference-options');
 for(const reference of refs.slice(0,3)){
  const related=await get('/commercial/quotes/products?reference='+reference.id+'&related_only=true');
  assert.ok(related.every(row=>row.commercial_product_id&&row.relationship_type&&row.default_quantity));
  await get('/commercial/sales/pdv/products?reference='+reference.id+'&related_only=true');
  await get('/products?paginated=true&reference='+reference.id);
 }
 const sale=(await pool.query('SELECT id FROM commercial_sales WHERE sale_number=847')).rows[0];
 if(sale){const summary=await get('/commercial/sales/completed/'+sale.id+'/summary');assert.equal(summary.payment_methods_snapshot.length,3);assert.ok(Array.isArray(summary.allocations));await get('/commercial/sales/completed/'+sale.id+'/charges')}
 await get('/finance/charges?page=1');
 await fs.writeFile('reports/spare-parts-pdv/backend.json',JSON.stringify({checks,read_only:true},null,2));console.log('PASS backend real: '+checks.length+' GETs; sem workers ou operações bancárias.');
}finally{await new Promise(resolve=>server.close(resolve));await pool.end()}
