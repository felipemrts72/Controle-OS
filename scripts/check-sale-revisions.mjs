import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  getCommercialQuote,
  updateCommercialQuote,
  emitCommercialQuote,
  changeCommercialQuoteStatus,
} from '../backend/src/services/commercialQuoteService.js';
import { credit } from '../backend/src/services/saleRevisions.js';

export async function checkRevisions({ db, sell, req, actor, token, restricted, product, plan, activeId }) {
  const ctx = (id) => req(id + '/revision'),
    change = async (id, op, body, status = 200) =>
      req(id + '/revision/' + op, 'POST', { token: (await ctx(id)).token, ...body }, token, status);
  const closure = { confirmed: true, reason: 'Revisão de quantidades', closeOrder: true, keepCredit: true };
  await change(activeId, 'revert', closure, 409);
  await req(activeId + '/revision/cancel', 'POST', closure, restricted, 403);
  await db.query("UPDATE commercial_quote_commercial_counters SET last_value=399 WHERE counter_key='global'");
  const sale = await sell('Cliente revisão QA', true),
    id = sale.id;
  const header = () => req(id + '/header');
  const h = await header();
  assert.equal(Number(h.commercial_number), 400);
  const quote = h.commercial_quote_id;
  const receipt = {
    key: randomUUID(),
    amount: '10000',
    date: '2026-01-01',
    method: 'Pix',
    note: 'Entrada',
    distribute: true,
  };
  await req(id + '/receipts', 'POST', receipt);
  await change(id, 'receipt', {
    receipt: receipt.key,
    amount: '20000',
    date: receipt.date,
    method: 'Dinheiro',
    note: 'Corrigido',
    target: 'auto',
    reason: 'Valor conferido',
  });
  assert.equal(Number((await header()).balance), 30000);
  const conditions = {
    lines: [1, 2, 3].map((i) => ({
      description: 'Parcela ' + i,
      amount: '10000',
      method: 'pix',
      due: '2031-0' + i + '-12',
    })),
  };
  await change(id, 'terms', conditions);
  const terms = (await req(id + '/finance')).schedule;
  assert.equal(terms.length, 4);
  assert.equal(terms.filter((x) => Number(x.remaining) === 0).length, 1);
  await change(id, 'terms', { lines: [{ amount: 1, method: 'cash' }] }, 400);
  await change(id, 'receipt', {
    receipt: receipt.key,
    amount: '10000',
    date: receipt.date,
    method: 'Pix',
    note: 'Entrada',
    target: 'auto',
    reason: 'Valor final conferido',
  });
  await change(id, 'terms', { lines: [] });
  assert.equal(Number((await header()).received), 10000);
  await change(id, 'date', { date: '2031-06-10' });
  assert.equal((await header()).promised_date, '2031-06-10');
  await change(id, 'info', {
    contact: '9999999',
    reference: 'QA400',
    delivery: 'Retirada',
    notes: 'Revisado',
    responsible: actor.id,
  });
  await change(id,'cancel',{...closure,reason:''},400);
  const taskIds=(await ctx(id)).tasks.map(t=>t.id);
  assert.ok(taskIds.length>=2);
  for(const taskId of taskIds){
    await db.query("UPDATE internal_tasks SET status='ready',completed_quantity=quantity WHERE id=$1",[taskId]);
    await change(id,'revert',closure,409);
  }
  await db.query("UPDATE internal_tasks SET status='pending',completed_quantity=0 WHERE id=ANY($1::uuid[])",[taskIds]);
  const oldToken = (await ctx(id)).token;
  await change(id, 'revert', { ...closure, closeOrder: false }, 400);
  await change(id, 'revert', closure);
  await req(id + '/revision/revert', 'POST', { ...closure, token: oldToken }, token, 409);
  assert.equal((await header()).status, 'reverted');
  assert.equal(
    (await db.query('SELECT status FROM internal_orders WHERE commercial_sale_id=$1', [id])).rows[0].status,
    'deleted',
  );
  await assert.rejects(db.query("UPDATE internal_tasks SET status='ready' WHERE id=$1",[taskIds[0]]),/arquivada/);
  let q = await getCommercialQuote(quote);
  assert.equal(q.status, 'draft');
  assert.equal(q.sale, null);
  assert.equal(Number(q.commercial_number), 400);
  assert.equal(q.promised_date, '2031-06-10');
  assert.equal(q.items[0].manufacturing_plan.nodes.length, plan.nodes.length);
  const commercialProductId=(await db.query('SELECT id FROM commercial_products WHERE operational_product_id=$1 LIMIT 1',[product.product_id])).rows[0].id;
  const body = (value) => ({
    customer_id: q.customer_id,
    quote_date: '2026-12-01',
    promised_date: '2031-06-11',
    manufacturing_enabled: true,
    items: [
      {
        commercial_product_id: commercialProductId,
        quantity: '2',
        unit_price: value,
        manufacturing_plan: { ...plan, save_tree: false },
      },
    ],
    payment_methods: [],
  });
  q = await updateCommercialQuote(quote, body('4000'), actor);
  const approve = async (extra) =>
    changeCommercialQuoteStatus(quote, 'approved', actor, {
      confirmed: true,deliveryReviewed:true,
      manufacture: true,
      expected_updated_at: (await getCommercialQuote(quote)).updated_at,
      ...extra,
    });
  const approval = { creditToken: (await credit(db, quote)).token };
  await assert.rejects(approve(approval), /supera/);
  assert.equal((await getCommercialQuote(quote)).status, 'draft');
  q = await updateCommercialQuote(quote, body('22500'), actor);
  const emitted = await emitCommercialQuote(quote, actor);
  assert.ok(emitted.document.sha256);
  assert.equal((await getCommercialQuote(quote)).sale, null);
  await assert.rejects(approve({}), /confirme/);
  const revised = (await approve(approval)).sale;
  assert.notEqual(revised.id, id);
  const next = await req(revised.id + '/header');
  assert.equal(Number(next.received), 10000);
  assert.equal(Number(next.balance), 35000);
  assert.equal(
    (
      await db.query(
        "SELECT count(*) n FROM commercial_sales WHERE commercial_quote_id=$1 AND status='confirmed'",
        [quote],
      )
    ).rows[0].n,
    '1',
  );
  assert.equal(
    (
      await db.query(
        "SELECT count(*) n FROM internal_orders WHERE commercial_quote_id=$1 AND status<>'deleted'",
        [quote],
      )
    ).rows[0].n,
    '1',
  );
  assert.equal(
    (await db.query('SELECT count(*) n FROM sale_receipts WHERE id=$1', [receipt.key])).rows[0].n,
    '1',
  );
  assert.ok((await req(id + '/history')).some((x) => x.title === 'Conversão revertida'));
  const token2 = (await ctx(revised.id)).token;
  const results = await Promise.allSettled(
    [1, 2].map(() => req(revised.id + '/revision/cancel', 'POST', { ...closure, token: token2 })),
  );
  assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(Number((await req(revised.id + '/header')).received), 10000);
  assert.equal(
    (await req('hub?status=cancelled')).rows.some((x) => x.id === revised.id),
    true,
  );
  console.log(
    'PASS orçamento #400, múltiplos salvamentos, PDF, nova aprovação com fabricação, crédito 10.000 / saldo 35.000, renegociação, correções, rollback e cancelamentos concorrentes.',
  );
}
