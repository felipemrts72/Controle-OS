import { Router } from 'express';
import { index, show, store, update, updateActive } from '../controllers/customerController.js';
import { authenticate, requirePermission, requireAnyPermission } from '../middlewares/authMiddleware.js';
import { lookupBrazilianZip } from '../services/cepLookup.js';

export const customerRoutes = Router();

customerRoutes.use(authenticate);
customerRoutes.get('/cep/:zip',requireAnyPermission('commercial.customers.create','commercial.customers.edit'),async(req,res)=>{const result=await lookupBrazilianZip(req.params.zip);res.status(result.status).json(result.body)});
customerRoutes.get('/', requirePermission('commercial.customers.view'), index);
customerRoutes.post('/', requirePermission('commercial.customers.create'), store);
customerRoutes.get('/:id', requirePermission('commercial.customers.view'), show);
customerRoutes.put('/:id', requirePermission('commercial.customers.edit'), update);
customerRoutes.patch('/:id/active', requirePermission('commercial.customers.edit'), updateActive);
