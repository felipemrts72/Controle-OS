import { Router } from 'express';
import { index, show, store, update, updateActive } from '../controllers/customerController.js';
import { authenticate, requirePermission, requireAnyPermission } from '../middlewares/authMiddleware.js';

export const customerRoutes = Router();

customerRoutes.use(authenticate);
customerRoutes.get('/cep/:zip',requireAnyPermission('commercial.customers.create','commercial.customers.edit'),async(req,res)=>{const zip=String(req.params.zip).replace(/\D/g,'');if(!/^\d{8}$/.test(zip))return res.status(400).json({message:'Informe um CEP com oito dígitos.'});try{const response=await fetch('https://viacep.com.br/ws/'+zip+'/json/',{signal:AbortSignal.timeout(5000)});if(!response.ok)throw Error('CEP indisponível');const data=await response.json();return res.json(data.erro?{found:false}:{found:true,address:data.logradouro||'',neighborhood:data.bairro||'',city:data.localidade||'',state:data.uf||''});}catch{return res.status(503).json({message:'Consulta de CEP indisponível. Preencha o endereço manualmente.'})}});
customerRoutes.get('/', requirePermission('commercial.customers.view'), index);
customerRoutes.post('/', requirePermission('commercial.customers.create'), store);
customerRoutes.get('/:id', requirePermission('commercial.customers.view'), show);
customerRoutes.put('/:id', requirePermission('commercial.customers.edit'), update);
customerRoutes.patch('/:id/active', requirePermission('commercial.customers.edit'), updateActive);
