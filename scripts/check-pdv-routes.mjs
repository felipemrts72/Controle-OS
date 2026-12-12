import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { app } from '../backend/src/app.js';
import { pool } from '../backend/src/database/pool.js';
import { buildAuthUser } from '../backend/src/services/permissionService.js';

let server;
try {
  const admin=(await pool.query("SELECT u.*,r.slug role_slug FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug='admin' AND u.is_active AND u.approval_status='approved' LIMIT 1")).rows[0];
  assert.ok(admin,'Administrador autorizado necessário para verificar rotas.');
  const user=await buildAuthUser(admin);
  const token=jwt.sign({id:user.id},process.env.JWT_SECRET,{expiresIn:'2m'});
  if(!process.env.PDV_CHECK_BASE){server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve))}
  const base=process.env.PDV_CHECK_BASE||`http://127.0.0.1:${server.address().port}`;
  const cases=[
    ['GET','/api/commercial/sales/pdv/products?q=semprodutoavaliacao',null,200],
    ['GET','/api/commercial/sales/pdv/customers?q=semclienteavaliacao',null,200],
    ['GET','/api/commercial/sales/pdv/banks',null,200],
    ['GET','/api/commercial/sales/pdv/carriers?q=semtransportadoraavaliacao',null,200],
    ['GET','/api/commercial/catalog/operational-products?q=semprodutoavaliacao',null,200],
    ['GET','/api/products?paginated=true&active=inactive&tree_use=with',null,200],
    ['GET','/api/commercial/sales/pdv/cep/123',null,400],
    ['GET','/api/commercial/customers/cep/123',null,400],
    ['POST','/api/commercial/sales/pdv/customers',{},400],
    ['POST','/api/commercial/sales/pdv/carriers',{},400],
    ['POST','/api/commercial/sales/pdv',{},400],
    ['POST','/api/commercial/customers',{},400],
  ];
  for(const [method,path,body,expected] of cases){const response=await fetch(base+path,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});assert.equal(response.status,expected,`${method} ${path}: ${response.status}`);console.log(`${method} ${path.split('?')[0]} ${response.status}`)}
  if(process.env.PDV_CHECK_ZIP){const response=await fetch(base+`/api/commercial/sales/pdv/cep/${process.env.PDV_CHECK_ZIP}`,{headers:{Authorization:`Bearer ${token}`}});const data=await response.json();console.log(`GET CEP real ${response.status} found=${data.found===true}`);assert.equal(response.status,200);assert.equal(data.found,true)}
  const unauthenticated=await fetch(base+'/api/commercial/sales/pdv/banks');assert.equal(unauthenticated.status,401);console.log('GET PDV sem autenticação 401');
} finally {if(server)await new Promise(resolve=>server.close(resolve));await pool.end()}
