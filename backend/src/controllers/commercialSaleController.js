import { getCommercialSale, listCommercialSales } from '../services/commercialSaleService.js';

import { can } from '../services/saleHub.js';

function authorized(row, user) {
  const result = { ...row };
  if (!can(user, 'finance')) {
    for (const key of [
      'total',
      'payment_methods_snapshot',
      'items_gross_total',
      'items_discount_total',
      'subtotal',
      'discount_amount',
      'freight_amount',
      'internal_notes',
    ])
      delete result[key];
    if (result.items)
      result.items = result.items.map(
        ({ unit_price, unit_discount_amount, discount_amount, subtotal, ...item }) => item,
      );
  }
  if (!can(user, 'orders.view')) {
    if (result.items)
      result.items = result.items.map(
        ({ sold_item_id, production_reason, production_status, production_item_status, ...item }) => item,
      );
    for (const key of [
      'tasks',
      'manufacturing_plans',
      'production_order_id',
      'production_order_status',
      'production_item_count',
    ])
      delete result[key];
  }
  return result;
}
export async function index(req, res, next) {
  try {
    res.json((await listCommercialSales(req.query)).map((row) => authorized(row, req.user)));
  } catch (error) {
    next(error);
  }
}

export async function show(req, res, next) {
  try {
    res.json(authorized(await getCommercialSale(req.params.id), req.user));
  } catch (error) {
    next(error);
  }
}
