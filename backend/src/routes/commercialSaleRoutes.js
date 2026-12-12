import { mountHub } from './saleManagement.js';
import { Router } from 'express';
import { index, show } from '../controllers/commercialSaleController.js';
import { authenticate, requirePermission } from '../middlewares/authMiddleware.js';
import { createDirectSale, searchCommercialQuoteCustomers, searchCommercialQuoteProducts } from '../services/commercialQuoteService.js';
import { automaticSaleCharges } from '../services/automaticSaleCharges.js';
import { query } from '../database/pool.js';
import { createCustomer, getCustomer, updateCustomer } from '../services/customerService.js';
import { saleCommercialPdf } from '../services/pdf/saleCommercialPdfService.js';
import { lookupBrazilianZip } from '../services/cepLookup.js';

export const commercialSaleRoutes = Router();
commercialSaleRoutes.use(authenticate);
commercialSaleRoutes.get('/pdv/customers', requirePermission('commercial.sales.create'), async (req,res,next) => { try { res.json(await searchCommercialQuoteCustomers({q:req.query.q})); } catch(error) { next(error); } });
commercialSaleRoutes.get('/pdv/customers/:id', requirePermission('commercial.sales.create'), async (req,res,next) => { try { res.json(await getCustomer(req.params.id)); } catch(error) { next(error); } });
commercialSaleRoutes.post('/pdv/customers', requirePermission('commercial.sales.create'), async (req,res,next) => { try { res.status(201).json(await createCustomer(req.body,req.user.id)); } catch(error) { next(error); } });
commercialSaleRoutes.put('/pdv/customers/:id', requirePermission('commercial.sales.create'), async (req,res,next) => { try { res.json(await updateCustomer(req.params.id,req.body,req.user.id)); } catch(error) { next(error); } });
commercialSaleRoutes.get('/pdv/cep/:zip', requirePermission('commercial.sales.create'), async (req,res) => { const result=await lookupBrazilianZip(req.params.zip);res.status(result.status).json(result.body); });
commercialSaleRoutes.get('/pdv/products', requirePermission('commercial.sales.create'), async (req,res,next) => { try { res.json(await searchCommercialQuoteProducts(req.query.q,req.user)); } catch(error) { next(error); } });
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
commercialSaleRoutes.get('/pdv/banks', requirePermission('commercial.sales.create'), async (_req,res,next) => { try { res.json((await query(`SELECT i.id,a.id account_id,a.name,i.boleto_enabled,i.pix_enabled,a.default_boleto,a.default_pix FROM finance_integrations i JOIN finance_accounts a ON a.id=i.account_id WHERE i.provider='asaas' AND i.environment='production' AND i.enabled AND i.production_authorized AND i.tested_at IS NOT NULL AND a.active ORDER BY a.name`)).rows); } catch(error) { next(error); } });
commercialSaleRoutes.post('/pdv', requirePermission('commercial.sales.create'), async (req,res,next) => { try { const sale=await createDirectSale(req.body,req.user);let charges;try{charges=await automaticSaleCharges(sale.id,req.user)}catch(error){charges=[{status:'failed',failure:'Venda criada, mas a emissão não foi confirmada: '+error.message}]}res.status(201).json({...sale,charges}); } catch(error) { next(error); } });
commercialSaleRoutes.get('/pdv/:id/commercial-pdf',requirePermission('commercial.sales.create'),async(req,res,next)=>{try{const own=(await query("SELECT 1 FROM commercial_sales WHERE id=$1 AND approved_by=$2 AND origin='pdv'",[req.params.id,req.user.id])).rowCount;if(!own)return res.status(404).json({message:'Venda não encontrada.'});const pdf=await saleCommercialPdf(req.params.id);res.type('application/pdf').set('Cache-Control','private, no-store').send(pdf)}catch(error){next(error)}});
commercialSaleRoutes.use(requirePermission('commercial.sales.view'));
mountHub(commercialSaleRoutes);
commercialSaleRoutes.get('/', index);
commercialSaleRoutes.get('/:id', show);
