import { query, transaction } from '../database/pool.js';
import { createInternalOrder, normalizeDeliveryPayload, searchCustomers, upsertCustomerForOrder } from '../services/orderService.js';
import { logAudit } from '../services/auditService.js';
import { refreshInternalOrderStatus } from '../services/statusService.js';
import { copyProductRouteToSoldItemTasks } from '../services/manufacturingRouteService.js';
import { httpError } from '../utils/httpError.js';

async function assertSoldItemEditable(client, soldItemId) {
  const progress = await client.query(
    `SELECT
      (SELECT COUNT(*)::int FROM internal_tasks WHERE sold_item_id = $1 AND status = 'ready') AS ready_tasks,
      (SELECT COUNT(*)::int FROM shipment_volumes WHERE sold_item_id = $1 AND label_status IN ('label_generated', 'ready_without_label', 'shipped')) AS advanced_volumes
     `,
    [soldItemId],
  );
  if (progress.rows[0].ready_tasks > 0 || progress.rows[0].advanced_volumes > 0) {
    throw httpError(400, 'Este item já possui produção, etiquetas ou expedições registradas. A quantidade não pode ser alterada sem cancelar o andamento existente.', {
      code: 'SOLD_ITEM_HAS_PROGRESS',
    });
  }
}

async function createSoldItemRecords(client, orderId, item) {
  if (!item.product_id) throw httpError(400, 'Informe o produto do item.', { code: 'PRODUCT_REQUIRED', field: 'product_id' });
  if (Number(item.quantity) < 1) throw httpError(400, 'A quantidade deve ser maior que zero.', { code: 'INVALID_QUANTITY', field: 'quantity' });

  const productResult = await client.query('SELECT * FROM products WHERE id = $1 AND is_active = TRUE', [item.product_id]);
  const product = productResult.rows[0];
  if (!product) throw httpError(404, 'Produto não encontrado ou inativo.', { code: 'PRODUCT_NOT_FOUND', field: 'product_id' });
  if (product.type === 'material_prima' && !item.is_spare_part) {
    throw httpError(400, 'Matéria-prima só pode ser lançada na ordem de produção como peça de reposição.', {
      code: 'MATERIAL_REQUIRES_SPARE_PART',
      field: 'is_spare_part',
    });
  }

  const soldItemResult = await client.query(
    `INSERT INTO sold_items (internal_order_id, product_id, product_name_snapshot, quantity, is_spare_part)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [orderId, product.id, product.name, item.quantity || 1, item.is_spare_part === true],
  );
  const soldItem = soldItemResult.rows[0];
  let hasProductionTasks = await copyProductRouteToSoldItemTasks(client, {
    productId: product.id,
    soldItemId: soldItem.id,
    soldQuantity: item.quantity || 1,
  });

  if (!hasProductionTasks && (product.type === 'manufactured' || item.is_spare_part === true)) {
    const components = await client.query('SELECT * FROM product_components WHERE product_id = $1', [product.id]);
    if (components.rows.length) {
      for (const component of components.rows) {
        await client.query(
          `INSERT INTO internal_tasks (sold_item_id, sector_id, task_name, quantity)
           VALUES ($1, $2, $3, $4)`,
          [soldItem.id, component.sector_id, component.component_name, component.quantity || 1],
        );
      }
      hasProductionTasks = true;
    } else {
      if (!product.sector_id) throw httpError(400, 'Produto sem setor responsável.', { code: 'PRODUCT_WITHOUT_SECTOR' });
      await client.query(
        `INSERT INTO internal_tasks (sold_item_id, sector_id, task_name, quantity)
         VALUES ($1, $2, $3, $4)`,
        [soldItem.id, product.sector_id, product.name, item.quantity || 1],
      );
      hasProductionTasks = true;
    }
  }

  const itemQuantity = Number(item.quantity || 1);
  const volumesPerUnit = Number(product.default_volume_quantity);
  const totalVolumes = itemQuantity * volumesPerUnit;
  const perVolumeWeight = Number(product.default_total_weight_kg) / volumesPerUnit;
  const labelStatus = hasProductionTasks ? 'waiting_tasks' : 'released_for_label';
  for (let index = 1; index <= totalVolumes; index += 1) {
    await client.query(
      `INSERT INTO shipment_volumes (sold_item_id, volume_number, total_volumes, weight_kg, description, label_status)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [soldItem.id, index, totalVolumes, perVolumeWeight, item.description || product.name, labelStatus],
    );
  }
  return soldItem;
}

export async function listInternalOrders(_req, res, next) {
  try {
    const result = await query(
      `SELECT io.*,
        COALESCE(task_counts.ready, 0) AS ready_tasks,
        COALESCE(task_counts.total, 0) AS total_tasks,
        COALESCE(volume_counts.ready, 0) AS ready_volumes,
        COALESCE(volume_counts.total, 0) AS total_volumes
       FROM internal_orders io
       LEFT JOIN (
         SELECT si.internal_order_id, COUNT(it.id)::int AS total, COUNT(*) FILTER (WHERE it.status = 'ready')::int AS ready
         FROM sold_items si LEFT JOIN internal_tasks it ON it.sold_item_id = si.id
         GROUP BY si.internal_order_id
       ) task_counts ON task_counts.internal_order_id = io.id
       LEFT JOIN (
         SELECT si.internal_order_id, COUNT(sv.id)::int AS total,
          COUNT(*) FILTER (WHERE sv.label_status IN ('label_generated', 'ready_without_label', 'shipped'))::int AS ready
         FROM sold_items si LEFT JOIN shipment_volumes sv ON sv.sold_item_id = si.id
         GROUP BY si.internal_order_id
       ) volume_counts ON volume_counts.internal_order_id = io.id
       WHERE COALESCE(io.status, 'pending') NOT IN ('deleted', 'shipped')
       ORDER BY io.promised_date ASC`,
    );
    res.json(result.rows);
  } catch (error) { next(error); }
}

export async function createOrder(req, res, next) {
  try {
    const order = await createInternalOrder(req.body, req.user.id);
    res.status(201).json(order);
  } catch (error) { next(error); }
}

export async function listCustomers(req, res, next) {
  try {
    res.json(await searchCustomers(req.query.q || ''));
  } catch (error) { next(error); }
}

export async function getInternalOrder(req, res, next) {
  try {
    const order = await query(
      `SELECT io.*,
        CASE WHEN io.commercial_sale_id IS NULL THEN io.delivery_type ELSE coalesce((SELECT delivery->>'mode' FROM commercial_sales WHERE id=io.commercial_sale_id),'a_definir') END AS effective_delivery_type,
        created_user.name AS created_by_name,
        deleted_user.name AS deleted_by_name
       FROM internal_orders io
       LEFT JOIN users created_user ON created_user.id = io.created_by
       LEFT JOIN users deleted_user ON deleted_user.id = io.deleted_by
       WHERE io.id = $1`,
      [req.params.id],
    );
    if (!order.rows[0]) throw httpError(404, 'Ordem de produção não encontrada.');
    const items = await query(
      `SELECT si.*,
        p.type AS product_type,
        p.default_volume_quantity,
        p.default_total_weight_kg,
        COALESCE(volume_totals.total_volumes, 0)::int AS total_volumes,
        COALESCE(volume_totals.total_weight_kg, 0)::numeric AS total_weight_kg
       FROM sold_items si
       LEFT JOIN products p ON p.id = si.product_id
       LEFT JOIN (
         SELECT sold_item_id,
          COUNT(*) AS total_volumes,
          SUM(weight_kg) AS total_weight_kg
         FROM shipment_volumes
         GROUP BY sold_item_id
       ) volume_totals ON volume_totals.sold_item_id = si.id
       WHERE si.internal_order_id = $1 ORDER BY si.created_at`,
      [req.params.id],
    );
    const itemIds = items.rows.map((item) => item.id);
    const tasks = itemIds.length ? await query(
      `SELECT it.*,
        s.name AS sector_name,
        COALESCE(waiting.waiting_dependencies, '[]'::json) AS waiting_dependencies
       FROM internal_tasks it
       LEFT JOIN sectors s ON s.id = it.sector_id
       LEFT JOIN LATERAL (
         SELECT json_agg(json_build_object('id', dependency.id, 'name', dependency.task_name, 'status', dependency.status) ORDER BY dependency.created_at) AS waiting_dependencies
         FROM internal_task_dependencies itd
         JOIN internal_tasks dependency ON dependency.id = itd.depends_on_task_id
         WHERE itd.task_id = it.id
           AND dependency.status <> 'ready'
       ) waiting ON TRUE
       WHERE it.sold_item_id = ANY($1) ORDER BY it.created_at`,
      [itemIds],
    ) : { rows: [] };
    const volumes = itemIds.length ? await query(
      `SELECT sv.*,
        shipped_user.name AS shipped_by_name,
        shipped_user.role AS shipped_by_role,
        EXISTS (
          SELECT 1
          FROM audit_logs al
          WHERE al.entity_type = 'shipment_volume'
            AND al.entity_id = sv.id
            AND al.action = 'ready_without_label'
        ) AS was_ready_without_label
       FROM shipment_volumes sv
       LEFT JOIN users shipped_user ON shipped_user.id = sv.shipped_by
       WHERE sv.sold_item_id = ANY($1)
       ORDER BY sv.sold_item_id, sv.volume_number`,
      [itemIds],
    ) : { rows: [] };
    res.json({ ...order.rows[0], items: items.rows, tasks: tasks.rows, volumes: volumes.rows });
  } catch (error) { next(error); }
}

export async function updateInternalOrder(req, res, next) {
  try {
    const result = await transaction(async (client) => {
      const current = await client.query('SELECT * FROM internal_orders WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!current.rows[0]) throw httpError(404, 'Ordem de produção não encontrada.');
      const duplicate = await client.query('SELECT id FROM internal_orders WHERE sale_number = $1 AND id <> $2', [req.body.sale_number, req.params.id]);
      if (duplicate.rows[0]) {
        throw httpError(409, 'Já existe uma ordem de produção cadastrada com este número de venda. Verifique o número informado ou utilize outro número.', {
          code: 'SALE_NUMBER_ALREADY_EXISTS',
          field: 'sale_number',
        });
      }
      const existing=current.rows[0];
      if(existing.commercial_sale_id && ['delivery_type','carrier_name','destination_city','destination_uf'].some(k=>req.body[k]!==undefined && (req.body[k]||'')!==(existing[k]||'')))throw httpError(409,'Altere os dados de entrega pela Central de Vendas.');
      const delivery = existing.commercial_sale_id ? existing : normalizeDeliveryPayload(req.body);
      const customer = await upsertCustomerForOrder(client, { ...req.body, ...delivery });
      const order = await client.query(
        `UPDATE internal_orders
         SET sale_number = $1,
          customer_id = $2,
          customer_name = $3,
          customer_phone = $4,
          promised_date = $5,
          delivery_type = $6,
          carrier_name = $7,
          destination_city = $8,
          destination_uf = $9,
          updated_at = NOW()
         WHERE id = $10 RETURNING *`,
        [
          req.body.sale_number,
          customer?.id || null,
          req.body.customer_name,
          req.body.customer_phone,
          req.body.promised_date,
          delivery.delivery_type,
          delivery.carrier_name,
          delivery.destination_city,
          delivery.destination_uf,
          req.params.id,
        ],
      );
      if (Array.isArray(req.body.items)) {
        const currentItems = await client.query('SELECT * FROM sold_items WHERE internal_order_id = $1', [req.params.id]);
        const nextIds = new Set(req.body.items.filter((item) => item.id).map((item) => item.id));

        for (const currentItem of currentItems.rows) {
          if (!nextIds.has(currentItem.id)) {
            await assertSoldItemEditable(client, currentItem.id);
            await client.query('DELETE FROM sold_items WHERE id = $1', [currentItem.id]);
          }
        }

        for (const item of req.body.items) {
          if (!item.id) {
            await createSoldItemRecords(client, req.params.id, item);
            continue;
          }
          const previous = currentItems.rows.find((currentItem) => currentItem.id === item.id);
          if (!previous) throw httpError(404, 'Item da ordem de produção não encontrado.', { code: 'SOLD_ITEM_NOT_FOUND' });
          const changedOperationalData = Number(previous.quantity) !== Number(item.quantity) || previous.product_id !== item.product_id;
          if (changedOperationalData) {
            await assertSoldItemEditable(client, item.id);
            await client.query('DELETE FROM sold_items WHERE id = $1', [item.id]);
            await createSoldItemRecords(client, req.params.id, item);
          } else if (previous.is_spare_part !== (item.is_spare_part === true)) {
            await assertSoldItemEditable(client, item.id);
            await client.query('UPDATE sold_items SET is_spare_part = $1, updated_at = NOW() WHERE id = $2', [item.is_spare_part === true, item.id]);
          }
        }
      }
      for (const volume of req.body.volumes || []) {
        if (volume.id) {
          await client.query(
            `UPDATE shipment_volumes SET volume_number = $1, total_volumes = $2, weight_kg = $3, description = $4, updated_at = NOW()
             WHERE id = $5 AND label_status IN ('waiting_tasks', 'released_for_label')`,
            [volume.volume_number, volume.total_volumes, volume.weight_kg, volume.description, volume.id],
          );
        } else if (volume.sold_item_id) {
          await client.query(
            `INSERT INTO shipment_volumes (sold_item_id, volume_number, total_volumes, weight_kg, description, label_status)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [volume.sold_item_id, volume.volume_number, volume.total_volumes, volume.weight_kg, volume.description, volume.label_status || 'waiting_tasks'],
          );
        }
      }
      const keptIds = (req.body.volumes || []).filter((volume) => volume.id).map((volume) => volume.id);
      if (keptIds.length) {
        await client.query(
          `DELETE FROM shipment_volumes
           WHERE sold_item_id IN (SELECT id FROM sold_items WHERE internal_order_id = $1)
             AND label_status IN ('waiting_tasks', 'released_for_label')
             AND NOT (id = ANY($2))`,
          [req.params.id, keptIds],
        );
      }
      await refreshInternalOrderStatus(client, req.params.id);
      await logAudit(client, {
        entityType: 'internal_order',
        entityId: req.params.id,
        action: 'update',
        previousValue: current.rows[0],
        newValue: req.body,
        userId: req.user.id,
      });
      return order.rows[0];
    });
    res.json(result);
  } catch (error) { next(error); }
}

export async function deleteInternalOrder(req, res, next) {
  try {
    await transaction(async (client) => {
      const current = await client.query('SELECT * FROM internal_orders WHERE id = $1', [req.params.id]);
      if (!current.rows[0]) throw httpError(404, 'Ordem de produção não encontrada.');
      if (current.rows[0].status === 'deleted') return;

      const updated = await client.query(
        `UPDATE internal_orders
         SET status = 'deleted', deleted_by = $1, deleted_at = NOW(), updated_at = NOW()
         WHERE id = $2
         RETURNING *`,
        [req.user.id, req.params.id],
      );

      await logAudit(client, {
        entityType: 'internal_order',
        entityId: req.params.id,
        action: 'soft_delete',
        previousValue: current.rows[0],
        newValue: updated.rows[0],
        userId: req.user.id,
      });
    });
    res.status(204).send();
  } catch (error) { next(error); }
}

export async function listInternalOrderHistory(req, res, next) {
  try {
    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 30, 1), 100);
    const offset = (page - 1) * limit;
    const status = req.query.status || 'todos';
    const filters = [];
    const params = [];
    const addFilter=(sql,value)=>{params.push(value);filters.push(sql.replaceAll('?',`$${params.length}`));};
    const commercial=String(req.query.commercial_link||'');
    if(commercial==='with')filters.push('(io.commercial_sale_id IS NOT NULL OR io.commercial_quote_id IS NOT NULL)');
    else if(commercial==='without')filters.push('(io.commercial_sale_id IS NULL AND io.commercial_quote_id IS NULL)');
    else if(commercial)throw httpError(400,'Filtro de vínculo inválido.');
    for(const [key,operator] of [['from','>='],['until','<=']])if(req.query[key]){
      const date=String(req.query[key]);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw httpError(400,'Período inválido.');
      addFilter(`io.created_at::date ${operator} ?::date`,date);
    }
    if(req.query.product)addFilter('EXISTS(SELECT 1 FROM sold_items si LEFT JOIN products p ON p.id=si.product_id WHERE si.internal_order_id=io.id AND (si.product_name_snapshot ILIKE ? OR p.internal_code ILIKE ?))','%'+String(req.query.product).slice(0,160)+'%');
    if(req.query.sector)addFilter('EXISTS(SELECT 1 FROM sold_items si JOIN internal_tasks t ON t.sold_item_id=si.id JOIN sectors sc ON sc.id=t.sector_id WHERE si.internal_order_id=io.id AND sc.name ILIKE ?)','%'+String(req.query.sector).slice(0,100)+'%');

    if (status === 'excluidas') {
      filters.push("io.status = 'deleted'");
    } else if (status === 'finalizadas') {
      filters.push("io.status = 'shipped'");
    } else if (status === 'andamento') {
      filters.push("COALESCE(io.status, 'pending') NOT IN ('shipped', 'deleted')");
    } else if(['pending','in_progress','ready_for_label','partially_shipped','shipped','deleted'].includes(status)) {
      addFilter('io.status=?',status);
    } else if(status!=='todos') {
      throw httpError(400,'Status inválido.');
    }

    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const countResult = await query(`SELECT COUNT(*)::int AS total FROM internal_orders io ${where}`, params);
    const total = countResult.rows[0]?.total || 0;

    const result = await query(
      `SELECT io.*,
        created_user.name AS created_by_name,
        deleted_user.name AS deleted_by_name,
        COALESCE(task_counts.ready, 0)::int AS ready_tasks,
        COALESCE(task_counts.total, 0)::int AS total_tasks,
        COALESCE(volume_counts.shipped, 0)::int AS shipped_volumes,
        COALESCE(volume_counts.total, 0)::int AS total_volumes,
        volume_counts.last_shipped_at
       FROM internal_orders io
       LEFT JOIN users created_user ON created_user.id = io.created_by
       LEFT JOIN users deleted_user ON deleted_user.id = io.deleted_by
       LEFT JOIN (
         SELECT si.internal_order_id, COUNT(it.id)::int AS total, COUNT(*) FILTER (WHERE it.status = 'ready')::int AS ready
         FROM sold_items si LEFT JOIN internal_tasks it ON it.sold_item_id = si.id
         GROUP BY si.internal_order_id
       ) task_counts ON task_counts.internal_order_id = io.id
       LEFT JOIN (
         SELECT si.internal_order_id,
          COUNT(sv.id)::int AS total,
          COUNT(*) FILTER (WHERE sv.label_status = 'shipped')::int AS shipped,
          MAX(sv.shipped_at) AS last_shipped_at
         FROM sold_items si LEFT JOIN shipment_volumes sv ON sv.sold_item_id = si.id
         GROUP BY si.internal_order_id
       ) volume_counts ON volume_counts.internal_order_id = io.id
       ${where}
       ORDER BY COALESCE(io.deleted_at, volume_counts.last_shipped_at, io.updated_at, io.created_at) DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    );

    res.json({
      items: result.rows,
      page,
      limit,
      total,
      totalPages: Math.max(Math.ceil(total / limit), 1),
    });
  } catch (error) { next(error); }
}
