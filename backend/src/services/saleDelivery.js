import { query, transaction } from '../database/pool.js';
import { check, uuid } from './saleHub.js';
import { deliveryModes } from '../../../shared/saleDelivery.js';
export function deliveryData(value = { mode: 'a_definir' }) {
  check(value && Object.hasOwn(deliveryModes, value.mode), 'Confira a modalidade de entrega.');
  const data = { mode: value.mode, ...(typeof value.different_address==='boolean'?{different_address:value.different_address}:{}) };
  for (const field of [
    'customer',
    'recipient',
    'address',
    'city',
    'state',
    'zip',
    'carrier',
    'carrier_id',
    'contact',
    'notes',
    'transport_notes',
  ]) {
    const v = value[field];
    if (v == null || v === '') continue;
    check(
      typeof v === 'string' && v.length <= (field === 'notes' ? 2000 : 250),
      'Revise o campo ' + field + '.',
    );
    if (v.trim()) data[field] = v.trim();
  }
  for(const field of ['estimated_weight_kg','gross_weight_kg','volume_quantity','weight_missing_items']){
    const raw=value[field];if(raw===undefined||raw===null||raw==='')continue;
    const normalized=String(raw).replace(',','.');
    check(/^\d+(?:\.\d{1,3})?$/.test(normalized)&&Number(normalized)>=0,'Revise '+field+'.');
    if(field==='volume_quantity'||field==='weight_missing_items')check(Number.isInteger(Number(normalized)),'Informe uma quantidade inteira de volumes ou itens sem peso.');
    if(field==='volume_quantity')check(Number(normalized)>0,'Informe ao menos um volume.');
    data[field]=Number(normalized);
  }
  if (data.state) {
    data.state = data.state.toUpperCase();
    check(/^[A-Z]{2}$/.test(data.state), 'Informe a UF com duas letras.');
  }
  return data;
}
export async function saleDelivery(id) {
  const sale = (
    await query(
      'SELECT s.delivery,s.customer_name_snapshot,s.customer_snapshot,s.status FROM commercial_sales s WHERE s.id=$1',
      [id],
    )
  ).rows[0];
  check(sale, 'Venda não encontrada.', 404);
  const history = (
    await query(
      'SELECT f.*,i.product_name_snapshot product,u.name actor_name FROM sale_fulfillments f JOIN commercial_sale_items i ON i.id=f.item_id JOIN users u ON u.id=f.actor WHERE i.commercial_sale_id=$1 ORDER BY f.created_at DESC LIMIT 100',
      [id],
    )
  ).rows;
  const legacyPrepared =
    !sale.delivery &&
    (
      await query(
        `SELECT concat_ws(' · ',o.delivery_type,o.destination_city,o.destination_uf) context FROM internal_orders o JOIN sold_items i ON i.internal_order_id=o.id JOIN shipment_volumes v ON v.sold_item_id=i.id WHERE o.commercial_sale_id=$1 AND (v.shipment_code IS NOT NULL OR v.label_status IN ('shipped','ready_without_label','label_generated')) LIMIT 1`,
        [id],
      )
    ).rows[0]?.context;
  return { ...sale, legacyPrepared, delivery: sale.delivery || { mode: 'a_definir' }, history };
}
export function updateDelivery(id, body, user) {
  return transaction(async (db) => {
    const {
      rows: [s],
    } = await db.query('SELECT * FROM commercial_sales WHERE id=$1 FOR UPDATE', [id]);
    check(s?.status === 'confirmed', 'A venda precisa estar ativa.', 409);
    const prior = s.delivery || { mode: 'a_definir' };
    check(
      Object.keys({ ...prior, ...(body.previous || {}) }).every((k) => prior[k] === body.previous?.[k]),
      'A entrega mudou. Reabra a venda.',
      409,
    );
    const next = deliveryData(body.delivery);
    const orders = await db.query(
      "SELECT id,delivery_type,destination_city,destination_uf,customer_name FROM internal_orders WHERE commercial_sale_id=$1 AND status<>'deleted' FOR UPDATE",
      [id],
    );
    if (orders.rowCount) {
      const oid = orders.rows[0].id;
      await db.query('SELECT id FROM sold_items WHERE internal_order_id=$1 ORDER BY id FOR UPDATE', [oid]);
      await db.query(
        'SELECT v.id FROM shipment_volumes v JOIN sold_items i ON i.id=v.sold_item_id WHERE i.internal_order_id=$1 ORDER BY v.id FOR UPDATE OF v',
        [oid],
      );
    }
    const impact = await db.query(
      `SELECT EXISTS(SELECT 1 FROM sale_fulfillments f JOIN commercial_sale_items i ON i.id=f.item_id WHERE i.commercial_sale_id=$1) movement,
 EXISTS(SELECT 1 FROM shipment_volumes v JOIN sold_items si ON si.id=v.sold_item_id JOIN internal_orders o ON o.id=si.internal_order_id WHERE o.commercial_sale_id=$1 AND (v.shipment_code IS NOT NULL OR v.label_status IN ('shipped','label_generated','ready_without_label'))) prepared`,
      [id],
    );
    const old = orders.rows[0];
    const legacyConfirmation =
      !s.delivery &&
      old &&
      ['transportadora', 'frota_propria'].includes(next.mode) &&
      old.delivery_type === next.mode &&
      next.city === old.destination_city &&
      next.state === old.destination_uf &&
      body.acknowledge === true &&
      !next.customer;
    check(
      !impact.rows[0].movement && (!impact.rows[0].prepared || legacyConfirmation),
      'Há preparação, etiqueta, retirada ou expedição registrada. Para regularizar uma venda antiga com volumes preparados, confirme o tipo e o destino já registrados.',
      409,
    );
    const corrected =
      !s.customer_id && s.customer_name_snapshot === 'Cliente não identificado' ? next.customer : null;
    await db.query(
      `UPDATE commercial_sales SET delivery=$2,customer_name_snapshot=coalesce($3,customer_name_snapshot),customer_snapshot=CASE WHEN $3::text IS NULL THEN customer_snapshot ELSE coalesce(customer_snapshot,'{}'::jsonb)||jsonb_build_object('name',$3::text) END WHERE id=$1`,
      [id, next, corrected || null],
    );
    await db.query(
      `UPDATE commercial_quotes SET delivery=$2,updated_at=now(),customer_name_snapshot=CASE WHEN customer_id IS NULL THEN coalesce($3,customer_name_snapshot) ELSE customer_name_snapshot END,customer_snapshot=CASE WHEN customer_id IS NULL AND $3::text IS NOT NULL THEN coalesce(customer_snapshot,'{}'::jsonb)||jsonb_build_object('name',$3::text) ELSE customer_snapshot END WHERE id=$1`,
      [s.commercial_quote_id, next, corrected || null],
    );
    if (orders.rowCount)
      await db.query(
        `UPDATE internal_orders SET delivery_type=$2,destination_city=$3,destination_uf=$4,carrier_name=$5,customer_id=CASE WHEN customer_name='Cliente não identificado' AND $6::text IS NOT NULL THEN NULL ELSE customer_id END,customer_name=coalesce(nullif(customer_name,'Cliente não identificado'),$6,customer_name),updated_at=now() WHERE id=$1`,
        [
          orders.rows[0].id,
          next.mode,
          next.city || null,
          next.state || null,
          next.carrier || null,
          next.customer || null,
        ],
      );
    await db.query(
      "INSERT INTO sale_changes(sale_id,kind,reason,actor,before_data,after_data) VALUES($1,'Entrega atualizada','Conferência de entrega',$2,$3,$4)",
      [id, user.id, prior, next],
    );
    return next;
  });
}
const stage = `CASE WHEN picked+sent>=quantity OR (volumes>0 AND shipped=volumes) THEN 'done' WHEN mode='retirada' AND ready>picked THEN 'pickup' WHEN NOT manufacturing_pending AND mode IN ('transportadora','frota_propria') THEN 'send' ELSE 'prepare' END`;
export async function deliveryQueue(filter, page) {
  const offset = (Math.max(1, Math.min(100000, parseInt(page) || 1)) - 1) * 30;
  return (
    await query(
      `SELECT * FROM (SELECT l.*, ${stage} stage FROM sale_delivery_lines l) r WHERE $1='all' OR stage=$1 ORDER BY promised_date NULLS LAST,sale_number DESC,item_id LIMIT 31 OFFSET $2`,
      [filter || 'all', offset],
    )
  ).rows;
}
export function fulfill(item, b, user) {
  return transaction(async (db) => {
    check(uuid(item) && uuid(b.key), 'Registro inválido.');
    const {
      rows: [s],
    } = await db.query(
      'SELECT s.id,s.status FROM commercial_sales s JOIN commercial_sale_items i ON i.commercial_sale_id=s.id WHERE i.id=$1 FOR UPDATE OF s',
      [item],
    );
    check(s?.status === 'confirmed', 'Venda indisponível.', 409);
    const prior = (await db.query('SELECT * FROM sale_fulfillments WHERE id=$1', [b.key])).rows[0];
    if (prior) {
      check(
        prior.item_id === item &&
          prior.kind === b.kind &&
          prior.actor === user.id &&
          Number(prior.quantity) === Number(b.quantity),
        'Identificador já utilizado.',
        409,
      );
      return prior;
    }
    const l = (await db.query('SELECT * FROM sale_delivery_lines WHERE item_id=$1', [item])).rows[0];
    check(!l.manufacturing_pending, 'A fabricação deste produto ainda está pendente.', 409);
    const dispatch = b.kind === 'dispatch';
    check(
      dispatch
        ? ['transportadora', 'frota_propria'].includes(l.mode) && Number(l.volumes) === 0
        : l.mode === 'retirada' && ['ready', 'pickup'].includes(b.kind),
      'Ação incompatível com a modalidade ou com os volumes existentes.',
      409,
    );
    if (dispatch)
      check(
        l.delivery.address && l.delivery.city && l.delivery.state,
        'Complete o destino na venda antes do envio.',
      );
    check(
      /^\d+(\.\d{1,6})?$/.test(String(b.quantity)) && Number(b.quantity) > 0,
      'Informe uma quantidade positiva.',
    );
    const available =
      b.kind === 'ready'
        ? l.quantity - l.ready
        : b.kind === 'pickup'
          ? l.ready - l.picked
          : l.quantity - l.sent;
    check(
      Number(b.quantity) <= Number(available.toFixed(6)),
      'Quantidade superior ao saldo disponível.',
      409,
    );
    check(
      b.kind !== 'pickup' || (typeof b.recipient === 'string' && b.recipient.trim()),
      'Informe quem retirou.',
    );
    const when = new Date(b.date || Date.now());
    check(
      Number.isFinite(when.getTime()) && when <= new Date(Date.now() + 60000),
      'Informe uma data e hora válidas, até o momento atual.',
    );
    check((b.notes || '').length <= 2000 && (b.recipient || '').length <= 250, 'Texto muito longo.');
    return (
      await db.query(
        'INSERT INTO sale_fulfillments(id,item_id,kind,quantity,occurred_at,actor,recipient,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
        [b.key, item, b.kind, b.quantity, when, user.id, b.recipient?.trim() || null, b.notes || null],
      )
    ).rows[0];
  });
}
