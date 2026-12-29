import {assertCommercialChargeAccess} from '../services/commercialChargeAuthorization.js';
import {commercialSaleCharges,regenerateCommercialPix} from '../services/commercialPixService.js';
import {commercialBankOptions} from '../services/commercialBankService.js';
import { mountHub } from './saleManagement.js';
import { Router } from 'express';
import { index, show } from '../controllers/commercialSaleController.js';
import { authenticate, requirePermission,requireAnyPermission } from '../middlewares/authMiddleware.js';
import { hasPermission } from '../services/permissionService.js';
import { createDirectSale, searchCommercialQuoteCustomers, searchCommercialQuoteProducts,validateCommercialReferenceSelection } from '../services/commercialQuoteService.js';
import { automaticSaleCharges } from '../services/automaticSaleCharges.js';
import { query } from '../database/pool.js';
import { createCustomer, getCustomer, updateCustomer } from '../services/customerService.js';
import { saleCommercialPdf } from '../services/pdf/saleCommercialPdfService.js';
import { lookupBrazilianZip } from '../services/cepLookup.js';

export const commercialSaleRoutes = Router();
commercialSaleRoutes.use(authenticate);
const ownCompletion=async(req,res,next)=>{
 try{
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(req.params.id))return res.status(400).json({message:'Venda inválida.'});
  const found=(await query('SELECT 1 FROM commercial_sales WHERE id=$1 AND (approved_by=$2 OR $3::boolean)',[req.params.id,req.user.id,hasPermission(req.user,'commercial.sales.view')])).rowCount;
  if(!found)return res.status(404).json({message:'Venda não encontrada.'});next();
 }catch(error){next(error)}
};
commercialSaleRoutes.get('/completed/:id/summary',requireAnyPermission('commercial.sales.create','commercial.quotes.approve','commercial.sales.view'),ownCompletion,async(req,res,next)=>{try{res.set('Cache-Control','private, no-store').json((await query(`SELECT h.total,h.received,h.balance,h.financial,h.promised_date,cs.payment_methods_snapshot,
 (SELECT COALESCE(jsonb_agg(x),'[]'::jsonb) FROM (SELECT a.installment,sum(a.amount) received FROM sale_allocations a JOIN sale_receipts r ON r.id=a.receipt_id WHERE r.sale_id=cs.id AND r.reversed_at IS NULL GROUP BY a.installment) x) allocations FROM sale_hub h JOIN commercial_sales cs ON cs.id=h.id WHERE h.id=$1`,[req.params.id])).rows[0])}catch(error){next(error)}});
commercialSaleRoutes.get('/completed/:id/commercial-pdf',requireAnyPermission('commercial.sales.create','commercial.quotes.approve','commercial.sales.view'),ownCompletion,async(req,res,next)=>{try{const pdf=await saleCommercialPdf(req.params.id);if(!pdf)return res.status(404).json({message:'Venda não encontrada.'});res.type('application/pdf').set('Cache-Control','private, no-store').send(pdf)}catch(error){next(error)}});
commercialSaleRoutes.get('/completed/:id/charges',requireAnyPermission('commercial.sales.create','commercial.quotes.approve','commercial.sales.view'),ownCompletion,async(req,res,next)=>{try{res.set('Cache-Control','private, no-store').json(await commercialSaleCharges(req.params.id))}catch(error){next(error)}});
commercialSaleRoutes.post('/completed/:id/retry-charges',requireAnyPermission('commercial.sales.create','commercial.quotes.approve','commercial.sales.view'),requireAnyPermission('finance.charges.issue','commercial.sales.charges.issue'),ownCompletion,async(req,res,next)=>{try{const sale=(await query('SELECT id,approved_by FROM commercial_sales WHERE id=$1',[req.params.id])).rows[0];assertCommercialChargeAccess(req.user,sale);await query("UPDATE finance_charges SET next_attempt=now() WHERE sale_id=$1 AND status IN ('failed','uncertain','queued','processing')",[req.params.id]);res.json({charges:await automaticSaleCharges(req.params.id,req.user)})}catch(error){next(error)}});
commercialSaleRoutes.post('/completed/:id/pix/:chargeId/regenerate',requireAnyPermission('commercial.sales.charges.issue','finance.charges.issue'),ownCompletion,async(req,res,next)=>{try{res.json(await regenerateCommercialPix(req.params.id,req.params.chargeId,req.user))}catch(error){next(error)}});
commercialSaleRoutes.get('/pdv/customers', requirePermission('commercial.sales.create'), async (req,res,next) => { try { res.json(await searchCommercialQuoteCustomers({q:req.query.q})); } catch(error) { next(error); } });
commercialSaleRoutes.get('/pdv/customers/:id', requirePermission('commercial.sales.create'), async (req,res,next) => { try { res.json(await getCustomer(req.params.id)); } catch(error) { next(error); } });
commercialSaleRoutes.post('/pdv/customers', requirePermission('commercial.sales.create'), async (req,res,next) => { try { res.status(201).json(await createCustomer(req.body,req.user.id)); } catch(error) { next(error); } });
commercialSaleRoutes.put('/pdv/customers/:id', requirePermission('commercial.sales.create'), async (req,res,next) => { try { res.json(await updateCustomer(req.params.id,req.body,req.user.id)); } catch(error) { next(error); } });
commercialSaleRoutes.get('/pdv/cep/:zip', requirePermission('commercial.sales.create'), async (req,res) => { const result=await lookupBrazilianZip(req.params.zip);res.status(result.status).json(result.body); });
commercialSaleRoutes.post('/pdv/products/validate',requirePermission('commercial.sales.create'),async(req,res,next)=>{try{res.set('Cache-Control','private, no-store').json(await validateCommercialReferenceSelection(req.body,req.user))}catch(error){next(error)}});
commercialSaleRoutes.get('/pdv/products', requirePermission('commercial.sales.create'), async (req,res,next) => { try { res.set('Cache-Control','private, no-store').json(await searchCommercialQuoteProducts(req.query.q,req.user,req.query.reference,req.query.related_only==='true')); } catch(error) { next(error); } });
commercialSaleRoutes.get('/pdv/carriers',requirePermission('commercial.sales.create'),async(req,res,next)=>{try{const q=String(req.query.q||'').trim().slice(0,100);res.json((await query("SELECT id,name,trade_name,tax_id,phone,is_active FROM carriers WHERE is_active=true AND ($1='' OR name ILIKE '%'||$1||'%' OR COALESCE(trade_name,'') ILIKE '%'||$1||'%') ORDER BY CASE WHEN lower(name)=lower($1) THEN 0 ELSE 1 END,name LIMIT 30",[q])).rows)}catch(error){next(error)}});
commercialSaleRoutes.post('/pdv/carriers',requirePermission('commercial.sales.create'),async(req,res,next)=>{
  try{
    const name=String(req.body.name||'').trim();
    if(name.length<2||name.length>180)return res.status(400).json({message:'Informe o nome da transportadora.'});
    const field=(key,max)=>{const value=String(req.body[key]||'').trim();if(value.length>max)throw Object.assign(new Error(`Campo ${key} muito longo.`),{status:400});return value||null};
    const tradeName=field('trade_name',180),taxId=field('tax_id',18)?.replace(/\D/g,'')||null,phone=field('phone',20),whatsapp=field('whatsapp',20),email=field('email',180),notes=field('notes',2000);
    if(taxId&&!/^\d{11}$|^\d{14}$/.test(taxId))return res.status(400).json({message:'CPF/CNPJ da transportadora inválido.'});
    if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return res.status(400).json({message:'E-mail da transportadora inválido.'});
    const existing=(await query('SELECT id,name FROM carriers WHERE lower(btrim(name))=lower($1) LIMIT 1',[name])).rows[0];
    if(existing)return res.json(existing);
    const created=(await query('INSERT INTO carriers(name,trade_name,tax_id,phone,whatsapp,email,notes,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8) ON CONFLICT DO NOTHING RETURNING id,name',[name,tradeName,taxId,phone,whatsapp,email,notes,req.user.id])).rows[0];
    if(created)return res.status(201).json(created);
    const concurrent=(await query('SELECT id,name FROM carriers WHERE lower(btrim(name))=lower($1) LIMIT 1',[name])).rows[0];
    return concurrent?res.json(concurrent):res.status(409).json({message:'Já existe uma transportadora com esse CPF/CNPJ.'});
  }catch(error){next(error)}
});
commercialSaleRoutes.get('/pdv/banks', requirePermission('commercial.sales.create'), async (_req,res,next) => { try { res.json(await commercialBankOptions()); } catch(error) { next(error); } });
commercialSaleRoutes.post('/pdv', requirePermission('commercial.sales.create'), async (req,res,next) => { try { const sale=await createDirectSale(req.body,req.user);let charges;try{charges=await automaticSaleCharges(sale.id,req.user)}catch(error){charges=[{status:'failed',failure:'Venda criada, mas a emissão não foi confirmada: '+error.message}]}res.status(201).json({...sale,charges}); } catch(error) { next(error); } });
commercialSaleRoutes.get('/pdv/:id/commercial-pdf',requirePermission('commercial.sales.create'),async(req,res,next)=>{try{const own=(await query("SELECT 1 FROM commercial_sales WHERE id=$1 AND approved_by=$2 AND origin='pdv'",[req.params.id,req.user.id])).rowCount;if(!own)return res.status(404).json({message:'Venda não encontrada.'});const pdf=await saleCommercialPdf(req.params.id);res.type('application/pdf').set('Cache-Control','private, no-store').send(pdf)}catch(error){next(error)}});
commercialSaleRoutes.use(requirePermission('commercial.sales.view'));
mountHub(commercialSaleRoutes);
commercialSaleRoutes.get('/', index);
commercialSaleRoutes.get('/:id', show);
