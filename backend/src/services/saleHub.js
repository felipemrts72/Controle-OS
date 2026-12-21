import { query, transaction } from '../database/pool.js';
import { httpError } from '../utils/httpError.js';
import { hasPermission } from './permissionService.js';
import { validDate, localDay } from '../../../shared/calendar.js';
export const can = (u, key) => hasPermission(u, key.includes('.') ? key : 'commercial.sales.' + key);
export const check = (condition, message, status = 400) => {
  if (!condition) throw httpError(status, message);
};
export const uuid = (id) => typeof id === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
const today = () => localDay('America/Cuiaba');
function columns(user) {
  const fields = [
    'id',
    'sale_number',
    'commercial_quote_id',
    'origin',
    'commercial_number',
    'customer_name_snapshot',
    'approved_at',
    'status',
    'responsible',
    'promised_date::text',
  ];
  if (can(user, 'finance'))
    fields.push(
      'total',
      'tracked',
      'CASE WHEN tracked THEN received END received',
      'CASE WHEN tracked THEN balance END balance',
      'financial',
      'overdue',
      'CASE WHEN tracked THEN next_due::text END next_due',
    );
  if (can(user, 'orders.view'))
    fields.push('order_id', 'order_number', 'production', 'tasks', 'done', 'blocked', 'released');
  if (can(user, 'shipping.view')) fields.push('shipping', 'volumes', 'shipped', 'prepared');
  return fields.join(',');
}
export async function salesList(q, user) {
  const args = [],
    where = [],
    param = (v) => {
      args.push(v);
      return '$' + args.length;
    };
  if (q.search) {
    const p = param('%' + String(q.search).trim().slice(0, 180) + '%');
    where.push(
      `(sale_number::text ILIKE ${p} OR commercial_number::text ILIKE ${p} OR customer_name_snapshot ILIKE ${p} OR EXISTS(SELECT 1 FROM commercial_sale_items x WHERE x.commercial_sale_id=h.id AND (x.product_name_snapshot ILIKE ${p} OR x.product_code_snapshot ILIKE ${p})))`,
    );
  }
  for (const [key, col] of [
    ['from', "(approved_at AT TIME ZONE 'America/Cuiaba')::date"],
    ['to', "(approved_at AT TIME ZONE 'America/Cuiaba')::date"],
    ['deliveryFrom', 'promised_date'],
    ['deliveryTo', 'promised_date'],
  ]) {
    if (q[key]) {
      check(validDate(q[key]), 'Período inválido.');
      where.push(col + (/to$/i.test(key) ? '<=' : '>=') + param(q[key]) + '::date');
    }
  }
  for (const [key, perm] of [
    ['production', 'orders.view'],
    ['shipping', 'shipping.view'],
    ['financial', 'finance'],
    ['status', null],
  ]) {
    if (q[key]) {
      check(!perm || can(user, perm), 'Sem acesso a esse filtro.', 403);
      where.push(key === 'financial' && q[key] === 'Em atraso' ? 'overdue' : key + '=' + param(q[key]));
    }
  }
  if (q.responsible)
    where.push('responsible ILIKE ' + param('%' + String(q.responsible).slice(0, 120) + '%'));
  if (q.origin) {
    check(['pdv', 'quote'].includes(q.origin), 'Origem inválida.');
    where.push('origin=' + param(q.origin));
  }
  const late =
    "promised_date<(now() AT TIME ZONE 'America/Cuiaba')::date AND shipping NOT IN ('Expedido','Retirado') AND status='confirmed'";
  const quick = { late, received: 'received>0 AND tracked', balance: 'balance>0 AND tracked' };
  if (q.quick) {
    check(
      Object.hasOwn(quick, q.quick) && can(user, q.quick === 'late' ? 'shipping.view' : 'finance'),
      'Filtro indisponível.',
      403,
    );
    where.push(quick[q.quick]);
  }
  const order = {
    date: 'approved_at DESC',
    old: 'approved_at ASC',
    value: 'total DESC',
    valueAsc: 'total ASC',
    delivery: 'promised_date ASC NULLS LAST',
    deliveryDesc: 'promised_date DESC NULLS LAST',
  }[q.sort || 'date'];
  check(
    typeof order === 'string' && (!order.startsWith('total') || can(user, 'finance')),
    'Ordenação inválida.',
  );
  const page = Number(q.page || 1);
  check(Number.isInteger(page) && page >= 1 && page <= 100000, 'Página inválida.');
  const sums = ['count(*)::int count', "count(*) FILTER(WHERE status='confirmed')::int active_count"];
  if (can(user, 'finance'))
    sums.push(
      "sum(total) FILTER(WHERE status='confirmed') total",
      'sum(received) FILTER(WHERE tracked) received',
      "sum(balance) FILTER(WHERE tracked AND status='confirmed') balance",
      'count(*) FILTER(WHERE NOT tracked)::int unknown',
    );
  if (can(user, 'orders.view')) sums.push("count(*) FILTER(WHERE status='confirmed' AND production='Em fabricação')::int making");
  if (can(user, 'shipping.view'))
    sums.push(
      "count(*) FILTER(WHERE status='confirmed' AND shipping='Aguardando expedição')::int waiting",
      "count(*) FILTER(WHERE status='confirmed' AND " + late + ')::int late',
    );
  return (
    await query(
      `WITH filtered AS MATERIALIZED(SELECT * FROM (SELECT hub.*,s.origin FROM sale_hub hub JOIN commercial_sales s ON s.id=hub.id) h ${where.length ? 'WHERE ' + where.join(' AND ') : ''}), page AS (SELECT ${columns(user)} FROM filtered ORDER BY ${order},id LIMIT 25 OFFSET ${param((page - 1) * 25)}) SELECT (SELECT row_to_json(s) FROM (SELECT ${sums} FROM filtered)s) stats,COALESCE((SELECT json_agg(page) FROM page),'[]') rows`,
      args,
    )
  ).rows[0];
}
export async function header(id, user) {
  check(uuid(id), 'Venda inválida.');
  const row = (await query('SELECT ' + columns(user) + ",(SELECT closed_snapshot->>'document' FROM commercial_sales WHERE id=h.id) archived_document, EXISTS(SELECT 1 FROM commercial_sales prior WHERE prior.commercial_quote_id=h.commercial_quote_id AND prior.status='reverted' AND prior.created_at<h.approved_at) revised FROM (SELECT hub.*,s.origin FROM sale_hub hub JOIN commercial_sales s ON s.id=hub.id) h WHERE h.id=$1", [id])).rows[0];
  check(row, 'Venda não encontrada.', 404);
  return row;
}
export async function installments(db, id) {
  return (
    await db.query(
      `SELECT i.*,i.due::text due,i.amount-COALESCE((SELECT sum(a.amount) FROM sale_allocations a JOIN sale_receipts r ON r.id=a.receipt_id WHERE r.sale_id=i.sale_id AND r.reversed_at IS NULL AND a.installment=i.installment),0) remaining,
       (SELECT piece.value->>'bank_account_id' FROM commercial_sales s CROSS JOIN LATERAL jsonb_array_elements(s.payment_methods_snapshot) AS payment(value) CROSS JOIN LATERAL jsonb_array_elements(payment.value->'installments') AS piece(value) WHERE s.id=i.sale_id AND piece.value->>'id'=i.installment LIMIT 1) bank_account_id,
       (SELECT (payment.value->>'installment_count')::int FROM commercial_sales s CROSS JOIN LATERAL jsonb_array_elements(s.payment_methods_snapshot) payment(value) CROSS JOIN LATERAL jsonb_array_elements(payment.value->'installments') piece(value) WHERE s.id=i.sale_id AND piece.value->>'id'=i.installment LIMIT 1) installment_count
       FROM sale_installments i WHERE sale_id=$1 ORDER BY i.due NULLS LAST,i.number,i.installment`,
      [id],
    )
  ).rows;
}
export const methods = ['Pix', 'Transferência bancária', 'Dinheiro', 'Cartão', 'Boleto', 'Cheque', 'Outra'];
const cents = (value) => Math.round(Number(value) * 100);
export async function receive(id, b, actor, existingDb = null) {
  check(
    uuid(b.key) && /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(String(b.amount)) && cents(b.amount) > 0,
    'Informe um valor positivo com até duas casas decimais.',
  );
  check(
    validDate(b.date) && b.date <= today() && methods.includes(b.method),
    'Confira a data e a forma de pagamento.',
  );
  check(typeof b.note === 'string' && b.note.length <= 2000, 'Observação inválida.');
  const payload = {
    amount: cents(b.amount),
    date: b.date,
    method: b.method,
    note: b.note,
    installment: b.installment || '',
    distribute: b.distribute === true,
    reviewed: b.reviewed === true,
  };
  const execute = async (db) => {
    const s = (await db.query('SELECT id,status FROM commercial_sales WHERE id=$1 FOR UPDATE', [id])).rows[0];
    check(s, 'Venda não encontrada.', 404);
    const old = (
      await db.query(
        'SELECT id,request=$2::jsonb same,actor=$3 owner FROM sale_receipts WHERE id=$1 AND sale_id=$4',
        [b.key, payload, actor, id],
      )
    ).rows[0];
    if (old) {
      check(old.same && old.owner, 'Identificador já utilizado em outro recebimento.', 409);
      return { id: old.id };
    }
    check(s.status === 'confirmed', 'Venda cancelada.');
    const h = (await db.query('SELECT balance,tracked FROM sale_hub WHERE id=$1', [id])).rows[0];
    check(h.tracked || payload.reviewed, 'Confira o histórico anterior antes do primeiro registro.');
    check(payload.amount <= cents(h.balance), 'Valor superior ao saldo pendente.');
    const schedule = await installments(db, id);
    const slots = payload.installment
      ? schedule.filter((x) => x.installment === payload.installment)
      : schedule;
    check(
      slots.length && (payload.installment || slots.length === 1 || payload.distribute),
      'Escolha a parcela ou confirme a distribuição por vencimento.',
    );
    check(
      slots.reduce((n, x) => n + Math.max(0, cents(x.remaining)), 0) >= payload.amount,
      'Valor superior ao saldo das parcelas selecionadas.',
    );
    await db.query(
      'INSERT INTO sale_receipts(id,sale_id,amount,received_on,method,note,actor,request) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [b.key, id, b.amount, b.date, b.method, b.note, actor, payload],
    );
    let left = payload.amount;
    for (const x of slots) {
      const n = Math.min(left, cents(x.remaining));
      if (n > 0) {
        await db.query('INSERT INTO sale_allocations VALUES($1,$2,$3)', [
          b.key,
          x.installment,
          (n / 100).toFixed(2),
        ]);
        left -= n;
      }
      if (!left) break;
    }
    return { id: b.key };
  };
  return existingDb ? execute(existingDb) : transaction(execute);
}
export async function reverse(id, key, reason, actor,type='other') {
  check(
    uuid(key) && typeof reason === 'string' && reason.trim() && reason.length <= 2000,
    'Informe o motivo do estorno.',
  );
  check(['error','duplicate','amount','refund','other'].includes(type),'Tipo de estorno inválido.');
  return transaction(async (db) => {
    await db.query('SELECT id FROM commercial_sales WHERE id=$1 FOR UPDATE', [id]);
    const result = await db.query(
      'UPDATE sale_receipts SET reversed_at=now(),reversed_by=$3,reason=$4,reversal_type=$5 WHERE sale_id=$1 AND id=$2 AND reversed_at IS NULL RETURNING id',
      [id, key, actor, reason.trim(),type],
    );
    check(result.rowCount, 'Recebimento indisponível ou já estornado.', 409);
    return result.rows[0];
  });
}
