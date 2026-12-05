import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { generateSoldItemLabels } from '../backend/src/services/labelWorkflowService.js';
export async function checkDelivery({ db, sell, req, actor, token, restricted, base, transaction }) {
  async function shipping(path, body, code = 200, auth = token) {
    const res = await fetch(base + '/api/shipping/fulfillment' + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + auth, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    const data = await res.json();
    assert.equal(res.status, code, JSON.stringify(data));
    return data;
  }
  const queue = () => shipping('?stage=all'),
    move = (id, kind, qty, code = 200, extra = {}) =>
      shipping('/' + id, { kind, key: randomUUID(), quantity: qty, ...extra }, code);
  const pickup = { mode: 'retirada', recipient: 'Pessoa QA' };
  const first = await sell('Retirada presencial QA', true, [], pickup, '2');
  let line = (await queue()).find((l) => l.sale_id === first.id);
  assert.ok(line.manufacturing_pending);
  assert.equal(line.customer, 'Retirada presencial QA');
  const forced=await fetch(base+'/api/shipping/sale/'+line.order_number+'/confirm-all',{method:'POST',headers:{Authorization:'Bearer '+token}});
  assert.equal(forced.status,409);
  await move(line.item_id, 'ready', 2, 409);
  const sold = (await db.query('SELECT id FROM sold_items WHERE commercial_sale_item_id=$1', [line.item_id]))
    .rows[0].id;
  await db.query(
    "UPDATE internal_tasks SET status='ready',completed_quantity=quantity WHERE sold_item_id=$1",
    [sold],
  );
  await db.query("UPDATE shipment_volumes SET label_status='released_for_label' WHERE sold_item_id=$1", [
    sold,
  ]);
  const label = () =>
    transaction((c) =>
      generateSoldItemLabels(c, { soldItemId: sold, invoiceNumber: 'TESTE', userId: actor.id }),
    );
  await assert.rejects(label(), /modalidade/);
  await move(line.item_id, 'ready', 2);
  await move(line.item_id, 'pickup', 1, 400);
  const key = randomUUID();
  await move(line.item_id, 'pickup', 1, 200, { recipient: 'Maria QA', key });
  await move(line.item_id, 'pickup', 1, 200, { recipient: 'Maria QA', key });
  assert.equal((await req(first.id + '/header')).shipping, 'Retirada parcial');
  await move(line.item_id, 'pickup', 2, 409, { recipient: 'Maria QA' });
  await move(line.item_id, 'pickup', 1, 200, { recipient: 'João QA' });
  assert.equal((await req(first.id + '/header')).shipping, 'Retirado');
  const info = await req(first.id + '/delivery');
  assert.equal(info.history.length, 3);
  await req(
    first.id + '/delivery',
    'PUT',
    { previous: info.delivery, delivery: { mode: 'transportadora' } },
    token,
    409,
  );
  const revision = await req(first.id + '/revision');
  assert.ok(revision.blockers.some((x) => x.includes('retiradas')));
  for (const mode of ['a_definir', 'retirada', 'frota_propria', 'transportadora']) {
    const sale = await sell('Modalidade fictícia ' + mode, false, [], { mode });
    const row = (await queue()).find((l) => l.sale_id === sale.id);
    assert.equal(row.mode, mode);
    assert.equal(row.order_number, null);
    if (mode === 'retirada') {
      await move(row.item_id, 'ready', 1);
      await move(row.item_id, 'pickup', 1, 200, { recipient: 'João QA' });
      continue;
    }
    await move(row.item_id, 'pickup', 1, 409);
    const before = (await req(sale.id + '/delivery')).delivery;
    await req(sale.id + '/delivery', 'PUT', { previous: before, delivery: pickup }, restricted, 403);
    const after = { mode: 'frota_propria', address: 'Rua QA', city: 'Cuiabá', state: 'MT' };
    await req(sale.id + '/delivery', 'PUT', { previous: before, delivery: after });
    await move(row.item_id, 'dispatch', 1);
    assert.equal((await req(sale.id + '/header')).shipping, 'Expedido');
  }
  const freight = await sell('Envio fabricado QA', true, [], { mode: 'a_definir' });
  line = (await queue()).find((l) => l.sale_id === freight.id);
  const item = (await db.query('SELECT id FROM sold_items WHERE commercial_sale_item_id=$1', [line.item_id]))
    .rows[0].id;
  await db.query("UPDATE shipment_volumes SET label_status='released_for_label' WHERE sold_item_id=$1", [
    item,
  ]);
  const print = () =>
    transaction((c) =>
      generateSoldItemLabels(c, { soldItemId: item, invoiceNumber: 'NF-QA', userId: actor.id }),
    );
  await assert.rejects(print(), /modalidade/);
  const route = { mode: 'transportadora', city: 'Cidade QA', state: 'MT' };
  await req(freight.id + '/delivery', 'PUT', { previous: { mode: 'a_definir' }, delivery: route });
  await assert.rejects(print(), /destino/);
  await req(freight.id + '/delivery', 'PUT', { previous: route, delivery: { ...route, address: 'Rua QA' } });
  assert.ok((await print()).generated > 0);
  const oldSale = await sell('', true, [], { mode: 'a_definir' });
  await db.query('UPDATE commercial_sales SET delivery=NULL WHERE id=$1', [oldSale.id]);
  await db.query("UPDATE internal_orders SET delivery_type='transportadora' WHERE commercial_sale_id=$1", [
    oldSale.id,
  ]);
  const oldRow = (await queue()).find((l) => l.sale_id === oldSale.id);
  assert.equal(oldRow.mode, 'a_definir');
  await req(oldSale.id + '/delivery', 'PUT', {
    previous: { mode: 'a_definir' },
    delivery: { mode: 'retirada', customer: 'Retirada identificada QA' },
  });
  assert.equal((await req(oldSale.id + '/header')).customer_name_snapshot, 'Retirada identificada QA');
  assert.equal((await queue()).find((l) => l.sale_id === oldSale.id).customer, 'Retirada identificada QA');
  await shipping('', undefined, 403, restricted);
  console.log(
    'PASS modalidades, coleta parcial e total, envio com e sem fabricação, destino, etiquetas, concorrência lógica, histórico, proteção operacional e autorização.',
  );
}
