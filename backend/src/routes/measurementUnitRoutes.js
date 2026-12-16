import { Router } from 'express';
import { authenticate, requireAnyPermission, requirePermission } from '../middlewares/authMiddleware.js';
import { listMeasurementUnits, saveMeasurementUnit,measurementUnitAudit } from '../services/measurementUnitService.js';

export const measurementUnitRoutes = Router();
measurementUnitRoutes.use(authenticate);
measurementUnitRoutes.get('/audit',requirePermission('measurement_units.manage'),async(req,res,next)=>{try{res.json(await measurementUnitAudit());}catch(error){next(error)}});
measurementUnitRoutes.get('/', requireAnyPermission(
  'products.view', 'products.create', 'products.edit',
  'purchases.view', 'purchases.create_request', 'purchases.create_direct',
  'purchase_quotes.create', 'purchase_items.import', 'supplier_catalog.view', 'supplier_catalog.manage',
  'purchase_imports.create_product',
  'measurement_units.manage',
  'products.organization.manage',
  'commercial.sales.create', 'commercial.quotes.create', 'commercial.quotes.edit', 'commercial.catalog.view',
), async (req, res, next) => {
  try { res.json(await listMeasurementUnits(req.query)); } catch (error) { next(error); }
});
measurementUnitRoutes.post('/', requirePermission('measurement_units.manage'), async (req,res,next) => {
  try { res.status(201).json(await saveMeasurementUnit(req.body,req.user.id)); } catch(error) { next(error); }
});
measurementUnitRoutes.put('/:code', requirePermission('measurement_units.manage'), async (req,res,next) => {
  try { res.json(await saveMeasurementUnit(req.body,req.user.id,req.params.code)); } catch(error) { next(error); }
});
