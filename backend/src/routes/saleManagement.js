import { automaticSaleCharges } from '../services/automaticSaleCharges.js';
import {saleDelivery,updateDelivery} from '../services/saleDelivery.js';
import {reviewContext,reviseSale} from '../services/saleRevisions.js';
import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const privateRoot = path.resolve(
  process.env.VACATION_DOCUMENT_DIR || fileURLToPath(new URL('../../../uploads/vacations', import.meta.url)),
  'commercial-sales',
);
const documentPath = (id) => path.join(privateRoot, id + '.bin');
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
import { query,transaction } from '../database/pool.js';
import { requirePermission } from '../middlewares/authMiddleware.js';
import { verifyVacationFile } from '../services/vacationDocumentService.js';
import { can, check, uuid, header, salesList, installments, receive, reverse } from '../services/saleHub.js';
import { saleCommercialPdf } from '../services/pdf/saleCommercialPdfService.js';
const rows = async (sql, id) => (await query(sql, [id])).rows;
const json = (fn) => (req, res, next) =>
  Promise.resolve()
    .then(() => fn(req))
    .then((data) => res.json(data))
    .catch(next);
const salesPerm = (key) => requirePermission('commercial.sales.' + key);
export function mountHub(r) {
  r.get('/:id/commercial-pdf',async(req,res,next)=>{try{check(uuid(req.params.id),'Venda inválida.');const pdf=await saleCommercialPdf(req.params.id);check(pdf,'Venda não encontrada.',404);res.setHeader('Content-Type','application/pdf');res.setHeader('Content-Disposition',`inline; filename="Venda-${req.params.id}.pdf"`);res.setHeader('Cache-Control','private, no-store');res.send(pdf)}catch(error){next(error)}});
  r.get('/:id/delivery',json(req=>saleDelivery(req.params.id)));
  r.put('/:id/delivery',salesPerm('edit'),json(req=>updateDelivery(req.params.id,req.body,req.user)));
  r.get(
    '/hub',
    json((req) => salesList(req.query, req.user)),
  );
  r.get('/:id/revision',json(req=>reviewContext(req.params.id,req.user)));
  r.get('/:id/responsibles',salesPerm('edit'),json(async()=> (await query('SELECT id,name FROM users WHERE is_active ORDER BY name')).rows));
  r.post('/:id/revision/:operation',json(async req=>{const result=await reviseSale(req.params.id,req.params.operation,req.body,req.user);return req.params.operation==='terms'?{...result,charges:await automaticSaleCharges(req.params.id,req.user)}:result}));
  r.param('id', (req, res, next, id) => {
    try {
      check(uuid(id), 'Venda inválida.');
      next();
    } catch (e) {
      next(e);
    }
  });
  r.get(
    '/:id/header',
    json((req) => header(req.params.id, req.user)),
  );
  r.get(
    '/:id/overview',
    json(async (req) => {
      const id = req.params.id,
        money = can(req.user, 'finance');
      const [s] = await rows(
        'SELECT customer_snapshot,notes,customer_reference,delivery_notes' +
          (money ? ',subtotal,discount_amount,freight_amount' : '') +
          ' FROM commercial_sales WHERE id=$1',
        id,
      );
      check(s, 'Venda não encontrada.', 404);
      const items = await rows(
        'SELECT product_code_snapshot,product_name_snapshot,quantity,measurement_unit_snapshot' +
          (money ? ',unit_price,unit_discount_amount,subtotal' : '') +
          ' FROM commercial_sale_items WHERE commercial_sale_id=$1 ORDER BY line_order',
        id,
      );
      return { ...s, items };
    }),
  );
  r.get(
    '/:id/finance',
    salesPerm('finance'),
    json(async (req) => ({
      schedule: await installments({ query }, req.params.id),
      receipts: await rows(
        `SELECT r.id,r.amount,r.received_on::text,r.method,r.note,r.reason,r.reversal_type,r.created_at,r.reversed_at,u.name actor,v.name reversed_by, (SELECT string_agg(i.description||COALESCE(' · '||i.number,'' )||' ('||a.amount||')',', ') FROM sale_allocations a JOIN sale_installments i ON i.sale_id=r.sale_id AND i.installment=a.installment WHERE a.receipt_id=r.id) allocation FROM sale_receipts r LEFT JOIN users u ON u.id=r.actor LEFT JOIN users v ON v.id=r.reversed_by WHERE r.sale_id=$1 ORDER BY received_on DESC,r.created_at DESC`,
        req.params.id,
      ),
    })),
  );
  r.post(
    '/:id/receipts',
    salesPerm('finance'),
    salesPerm('receive'),
    json((req) => receive(req.params.id, req.body, req.user.id)),
  );
  r.post(
    '/:id/receipts/:receipt/reverse',
    salesPerm('finance'),
    salesPerm('reverse'),
    json((req) => reverse(req.params.id, req.params.receipt, req.body.reason, req.user.id,req.body.type)),
  );
  const tasks = (id, purchases) =>
    rows(
      `SELECT t.id,t.task_name,t.quantity,t.completed_quantity,t.measurement_unit_code,t.status,t.is_released,t.manufacturing_notes,t.manufacturing_node_key,si.commercial_sale_item_id item_id,sc.name sector,o.promised_date::text promised_date,
 (SELECT string_agg(dep.task_name,', ' ORDER BY dep.task_name) FROM internal_task_dependencies d JOIN internal_tasks dep ON dep.id=d.depends_on_task_id WHERE d.task_id=t.id) dependencies
 FROM internal_orders o JOIN sold_items si ON si.internal_order_id=o.id JOIN internal_tasks t ON t.sold_item_id=si.id JOIN sectors sc ON sc.id=t.sector_id WHERE o.commercial_sale_id=$1 ${purchases ? "AND (sc.slug='compras' OR lower(trim(sc.name))='compras')" : ''} ORDER BY sc.name,si.id,t.created_at,t.id`,
      id,
    );
  r.get(
    '/:id/production',
    requirePermission('orders.view'),
    json(async (req) => ({
      tasks: await tasks(req.params.id, false),
      plans: await rows(
        `SELECT i.id,i.product_name_snapshot name,COALESCE(a->'manufacturing_plan',q.manufacturing_plan) plan FROM commercial_sale_items i JOIN commercial_sales s ON s.id=i.commercial_sale_id LEFT JOIN LATERAL jsonb_array_elements(s.closed_snapshot->'items') a ON a->>'id'=i.id::text LEFT JOIN commercial_quote_items q ON q.id=i.commercial_quote_item_id WHERE i.commercial_sale_id=$1 ORDER BY i.line_order`,
        req.params.id,
      ),
      order: (
        await rows('SELECT created_at,status FROM internal_orders WHERE commercial_sale_id=$1', req.params.id)
      )[0],
    })),
  );
  r.get(
    '/:id/purchases',
    requirePermission('orders.view'),
    json((req) => tasks(req.params.id, true)),
  );
  r.get(
    '/:id/shipping',
    requirePermission('shipping.view'),
    json(async (req) => ({
      order: (
        await rows(
          "SELECT id,sale_number,carrier_name,coalesce((SELECT delivery->>'mode' FROM commercial_sales WHERE id=$1),'a_definir') delivery_type,destination_city,destination_uf,invoice_number FROM internal_orders WHERE commercial_sale_id=$1",
          req.params.id,
        )
      )[0],
      volumes: await rows(
        `SELECT v.id,v.volume_number,v.total_volumes,v.description,v.label_status,v.shipped_at,v.shipment_code,i.product_name_snapshot FROM shipment_volumes v JOIN sold_items i ON i.id=v.sold_item_id JOIN internal_orders o ON o.id=i.internal_order_id WHERE o.commercial_sale_id=$1 ORDER BY i.id,v.volume_number`,
        req.params.id,
      ),
    })),
  );
  r.get(
    '/:id/documents',
    json(async (req) => {
      const files = (
        await query(
          'SELECT id,name,mime,created_at,financial,receipt_id,superseded_by FROM sale_documents WHERE sale_id=$1 AND (NOT financial OR $2) ORDER BY created_at DESC',
          [req.params.id, can(req.user, 'finance')],
        )
      ).rows;
      if (
        can(req.user, 'shipping.view') &&
        (can(req.user, 'labels.print') || can(req.user, 'labels.reprint'))
      ) {
        const labels = await rows(
          "SELECT v.id,'Etiqueta '||v.shipment_code||'.pdf' name,true label,v.created_at FROM shipment_volumes v JOIN sold_items i ON i.id=v.sold_item_id JOIN internal_orders o ON o.id=i.internal_order_id WHERE o.commercial_sale_id=$1 AND v.shipment_code IS NOT NULL",
          req.params.id,
        );
        files.push(...labels);
      }
      return files;
    }),
  );
  r.post(
    '/:id/documents',
    salesPerm('attach'),
    express.raw({ type: ['application/pdf', 'image/jpeg', 'image/png'], limit: '10mb' }),
    json(async (req) => {
      const name = decodeURIComponent(req.header('x-name') || ''),
        receipt = req.header('x-receipt') || null,
        financial = !!receipt || req.header('x-financial') === '1';
      check(!financial || can(req.user, 'finance'), 'Sem acesso a comprovantes.', 403);
      const file = verifyVacationFile(req.body, req.header('content-type'), name);
      if (receipt)
        check(
          uuid(receipt) &&
            (await query('SELECT 1 FROM sale_receipts WHERE id=$1 AND sale_id=$2', [receipt, req.params.id]))
              .rowCount,
          'Recebimento inválido.',
        );
      const id = randomUUID();
      await fs.mkdir(privateRoot, { recursive: true, mode: 0o700 });
      await fs.writeFile(documentPath(id), req.body, { flag: 'wx', mode: 0o600 });
      try {
        return await transaction(async db=>{
          const lockedSale=(await db.query('SELECT status FROM commercial_sales WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
          if(receipt)check((await db.query('SELECT 1 FROM sale_receipts WHERE id=$1 AND sale_id=$2',[receipt,req.params.id])).rowCount,'O recebimento mudou de venda.',409);
          const inserted=(
          await db.query(
            'INSERT INTO sale_documents(id,sale_id,receipt_id,financial,name,mime,sha256,actor) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
            [
              id,
              req.params.id,
              receipt,
              financial,
              file.originalName,
              file.mime,
              digest(req.body),
              req.user.id,
            ],
          )
        ).rows[0];if(req.header('x-replace-proof')==='1'){check(receipt&&can(req.user,'correct'),'Sem permissão para substituir o comprovante.',403);check(lockedSale?.status==='confirmed'&&(await db.query('SELECT id FROM sale_receipts WHERE id=$1 AND reversed_at IS NULL FOR UPDATE',[receipt])).rowCount,'Para substituir o comprovante, o recebimento e a venda devem estar ativos.',409);await db.query('UPDATE sale_documents SET superseded_by=$1 WHERE receipt_id=$2 AND id<>$1 AND superseded_by IS NULL',[id,receipt]);}return inserted;});
      } catch (e) {
        await fs.unlink(documentPath(id)).catch(() => {});
        throw e;
      }
    }),
  );
  r.get('/:id/archived-pdf',salesPerm('finance'),requirePermission('commercial.quotes.view'),async(req,res,next)=>{try{const [d]=await rows("SELECT d.pdf_data FROM commercial_sales s JOIN commercial_quote_documents d ON d.id=(s.closed_snapshot->>'document')::uuid AND d.commercial_quote_id=s.commercial_quote_id WHERE s.id=$1",req.params.id);check(d,'PDF arquivado indisponível.',404);res.type('application/pdf').send(d.pdf_data)}catch(e){next(e)}});
  r.get('/:id/documents/:doc', async (req, res, next) => {
    try {
      check(uuid(req.params.doc), 'Documento inválido.');
      const {
        rows: [d],
      } = await query(
        'SELECT id,name,mime,sha256 FROM sale_documents WHERE sale_id=$1 AND id=$2 AND (NOT financial OR $3)',
        [req.params.id, req.params.doc, can(req.user, 'finance')],
      );
      check(d, 'Documento indisponível.', 404);
      const content = await fs.readFile(documentPath(d.id));
      check(digest(content) === d.sha256, 'Integridade do documento comprometida.', 409);
      res
        .set({
          'Cache-Control': 'private,no-store',
          'Content-Type': d.mime,
          'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(d.name),
        })
        .send(content);
    } catch (e) {
      next(e);
    }
  });
  r.post(
    '/:id/notes',
    salesPerm('edit'),
    json(async (req) => {
      const body = req.body.body;
      check(typeof body === 'string' && body.trim() && body.length <= 3000, 'Informe até 3.000 caracteres.');
      return (
        await query('INSERT INTO sale_notes(sale_id,body,actor) VALUES($1,$2,$3) RETURNING id', [
          req.params.id,
          body.trim(),
          req.user.id,
        ])
      ).rows[0];
    }),
  );
  r.get('/:id/changes/:change',json(async req=>{check(uuid(req.params.change),'Revisão inválida.');const {rows:[v]}=await query('SELECT before_data,after_data FROM sale_changes WHERE sale_id=$1 AND id=$2 AND (NOT financial OR $3)',[req.params.id,req.params.change,can(req.user,'finance')]);check(v,'Revisão indisponível.',404);return v}));
  r.get(
    '/:id/history',
    json(async (req) => {
      const events = ["SELECT created_at stamp,kind title,concat_ws(' · ',nullif(reason,''),CASE WHEN kind='Recebimento corrigido' THEN 'R$ '||(before_data->>'amount')||' → R$ '||(after_data->>'amount') WHEN kind='Previsão de entrega alterada' THEN COALESCE(before_data->>'date','Sem previsão')||' → '||COALESCE(after_data->>'date','Sem previsão') END) detail,actor FROM sale_changes WHERE sale_id=$1 AND (NOT financial OR $2)",
        "SELECT s.approved_at stamp,'Venda confirmada' title,NULL::text detail,s.approved_by actor FROM commercial_sales s WHERE s.id=$1",
        "SELECT q.created_at,'Orçamento criado',q.quote_number,q.created_by FROM commercial_quotes q JOIN commercial_sales s ON s.commercial_quote_id=q.id WHERE s.id=$1",
        "SELECT created_at,'Observação interna',body,actor FROM sale_notes WHERE sale_id=$1",
        "SELECT created_at,'Documento anexado',name,actor FROM sale_documents WHERE sale_id=$1 AND (NOT financial OR $2)",
      ];
      if (can(req.user, 'finance'))
        events.push(
          "SELECT created_at,'Recebimento registrado',method||' · R$ '||amount,actor FROM sale_receipts WHERE sale_id=$1",
          "SELECT reversed_at,CASE WHEN reversal_type='refund' THEN 'Devolução registrada' ELSE 'Recebimento estornado' END,reason||' · R$ '||amount,reversed_by FROM sale_receipts WHERE sale_id=$1 AND reversed_at IS NOT NULL",
        );
      if (can(req.user, 'orders.view'))
        events.push(
          "SELECT created_at,'Ordem de produção gerada',sale_number,created_by FROM internal_orders WHERE commercial_sale_id=$1",
          "SELECT t.completed_at,'Tarefa concluída',t.task_name,t.completed_by FROM internal_tasks t JOIN sold_items i ON i.id=t.sold_item_id JOIN internal_orders o ON o.id=i.internal_order_id WHERE o.commercial_sale_id=$1 AND t.completed_at IS NOT NULL",
          "SELECT a.created_at,'Previsão de entrega alterada',left(a.new_value->>'promised_date',10),a.user_id FROM audit_logs a JOIN internal_orders o ON o.id=a.entity_id WHERE o.commercial_sale_id=$1 AND a.new_value ? 'promised_date' AND a.previous_value ? 'promised_date' AND a.new_value->>'promised_date' IS DISTINCT FROM a.previous_value->>'promised_date'",
        );
      if (can(req.user, 'shipping.view'))
        events.push(
          "SELECT v.shipped_at,'Volume expedido',i.product_name_snapshot,v.shipped_by FROM shipment_volumes v JOIN sold_items i ON i.id=v.sold_item_id JOIN internal_orders o ON o.id=i.internal_order_id WHERE o.commercial_sale_id=$1 AND v.shipped_at IS NOT NULL",
        );
      const page = Number(req.query.page || 1);
      check(Number.isInteger(page) && page > 0 && page < 100000, 'Página inválida.');
      return (
        await query(
          "SELECT e.stamp,e.title,e.detail,u.name actor,(SELECT id FROM sale_changes c WHERE c.sale_id=$1 AND c.created_at=e.stamp AND c.kind=e.title AND (NOT c.financial OR $2) ORDER BY id LIMIT 1) change_id FROM (" +
            events.join(' UNION ALL ') +
            ') e LEFT JOIN users u ON u.id=e.actor ORDER BY e.stamp DESC,e.title,e.detail LIMIT 51 OFFSET $3',
          [req.params.id, can(req.user, 'finance'), (page - 1) * 50],
        )
      ).rows;
    }),
  );
}
