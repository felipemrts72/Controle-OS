import {catalogReferenceCondition} from './productReferenceService.js';
import {createHash} from 'node:crypto';
import {requiresIdentifiedCustomer} from '../../../shared/commercialCustomerRequirement.js';
import { paymentSchedule, paymentNames } from '../../../shared/paymentSchedule.js';
import { recordImmediateSaleReceipts } from './immediateSaleReceipts.js';
import {commercialToday,paymentFields} from '../../../shared/commercialPayments.js';
import {canIssueCommercialCharges,assertCommercialChargeAccess} from './commercialChargeAuthorization.js';
import {commercialBankOptions,chooseCommercialBank,bindQuoteChargeBanks} from './commercialBankService.js';
import {deliveryData} from './saleDelivery.js';
import {customerDelivery} from '../../../shared/saleDelivery.js';
import {carryCredit} from './saleRevisions.js';
import { recoverPlanningUnits } from './quoteManufacturingUnitService.js';
import { productionDate } from '../utils/productionDate.js';
import { prepareQuoteManufacturing, issueQuoteManufacturing } from './quoteManufacturingService.js';
import { lockQuoteCatalogVersions } from './catalogVersionUsageService.js';
import { pool, transaction } from '../database/pool.js';
import { httpError } from '../utils/httpError.js';
import { hasPermission } from './permissionService.js';
import { listCustomers } from './customerService.js';
import { logAudit } from './auditService.js';
import { calculateSop } from './productCatalogService.js';
import { getCompanyPdfData } from './companySettingsService.js';
import { createOfficialQuoteDocument } from './commercialQuoteDocumentService.js';
import { UNIDENTIFIED_CUSTOMER } from './commercialQuoteDocumentDataService.js';
import { createSaleForApprovedQuote } from './commercialSaleService.js';
import { missingBoletoCustomerFields, missingPixCustomerFields } from './chargeCustomerValidation.js';
import { normalizeCommercialQuantity } from '../../../shared/commercialQuantity.js';
import { resolveMeasurementUnit } from './measurementUnitService.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const STATUS_VALUES = new Set(['draft', 'sent', 'approved', 'rejected', 'cancelled']);
const PAYMENT_TYPES = new Set(['cash', 'pix', 'bank_slip', 'bank_transfer', 'debit_card', 'credit_card', 'check', 'other']);
const STATUS_TRANSITIONS = {
  draft: new Set(['sent', 'approved', 'cancelled']),
  sent: new Set(['draft', 'approved', 'rejected', 'cancelled']),
  approved: new Set(),
  rejected: new Set(),
  cancelled: new Set(),
};

function assertUuid(value, field = 'id') {
  if (!UUID_PATTERN.test(String(value || ''))) {
    throw httpError(400, 'Identificador inválido.', { field });
  }
}

function cleanText(value, maxLength, field, required = false) {
  const text = value === undefined || value === null ? '' : String(value).trim().replace(/\s+/g, ' ');
  if (required && !text) throw httpError(400, `Informe ${field}.`, { field });
  if (maxLength && text.length > maxLength) {
    throw httpError(400, `O campo ${field} excede ${maxLength} caracteres.`, { field });
  }
  return text || null;
}

function decimalToUnits(value, scale, field, { positive = false } = {}) {
  if (value === undefined || value === null || value === '') value = 0;
  const normalized = String(value).trim().replace(',', '.');
  const match = normalized.match(new RegExp(`^(\\d{1,12})(?:\\.(\\d{1,${scale}}))?$`));
  if (!match) throw httpError(400, `Valor inválido em ${field}.`, { field });
  const units = BigInt(match[1]) * (10n ** BigInt(scale))
    + BigInt((match[2] || '').padEnd(scale, '0') || '0');
  if (positive && units <= 0n) throw httpError(400, `${field} deve ser maior que zero.`, { field });
  return units;
}

function unitsToDecimal(units, scale) {
  const factor = 10n ** BigInt(scale);
  const whole = units / factor;
  const fraction = (units % factor).toString().padStart(scale, '0');
  return `${whole}.${fraction}`;
}

function multiplyRounded(quantityThousandths, unitPriceCents) {
  return (quantityThousandths * unitPriceCents + 500n) / 1000n;
}

function percentageAmount(totalCents, percentageTenThousandths) {
  return (totalCents * percentageTenThousandths + 500000n) / 1000000n;
}

function parseDate(value, field, required = false) {
  if (!value) {
    if (required) throw httpError(400, `Informe ${field}.`, { field });
    return null;
  }
  const text = String(value).slice(0, 10);
  if (!DATE_PATTERN.test(text)) throw httpError(400, `Data inválida em ${field}.`, { field });
  const [year, month, day] = text.split('-').map(Number);
  if (year < 2000 || year > 9999) throw httpError(400, `Data inválida em ${field}.`, { field });
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw httpError(400, `Data inválida em ${field}.`, { field });
  }
  return text;
}

export function calculateQuoteTotals(items, discountValue = 0, freightValue = 0) {
  if (!Array.isArray(items) || items.length === 0) {
    throw httpError(400, 'Adicione pelo menos um item ao orçamento.', { field: 'items' });
  }
  const calculatedItems = items.map((item, index) => {
    const quantity = decimalToUnits(item.quantity, 3, `items.${index}.quantity`, { positive: true });
    const unitPrice = decimalToUnits(item.unit_price, 2, `items.${index}.unit_price`);
    const unitDiscountAmount = decimalToUnits(item.discount_amount, 2, `items.${index}.discount_amount`);
    if (unitDiscountAmount > unitPrice) {
      throw httpError(400, 'O desconto unitário do item não pode superar o preço unitário.', {
        field: `items.${index}.discount_amount`,
      });
    }
    const grossSubtotal = multiplyRounded(quantity, unitPrice);
    const discountAmount = multiplyRounded(quantity, unitDiscountAmount);
    return {
      ...item,
      quantity: unitsToDecimal(quantity, 3),
      unit_price: unitsToDecimal(unitPrice, 2),
      gross_subtotal: unitsToDecimal(grossSubtotal, 2),
      unit_discount_amount: unitsToDecimal(unitDiscountAmount, 2),
      discount_amount: unitsToDecimal(discountAmount, 2),
      subtotal: unitsToDecimal(grossSubtotal - discountAmount, 2),
      _grossCents: grossSubtotal,
      _discountCents: discountAmount,
    };
  });
  const grossCents = calculatedItems.reduce((sum, item) => sum + item._grossCents, 0n);
  const itemDiscountCents = calculatedItems.reduce((sum, item) => sum + item._discountCents, 0n);
  const subtotalCents = grossCents - itemDiscountCents;
  const discountCents = decimalToUnits(discountValue, 2, 'discount_amount');
  const freightCents = decimalToUnits(freightValue, 2, 'freight_amount');
  if (discountCents > subtotalCents) {
    throw httpError(400, 'O desconto geral não pode superar o subtotal.', { field: 'discount_amount' });
  }
  return {
    items: calculatedItems.map(({ _grossCents, _discountCents, ...item }) => item),
    totals: {
      items_gross_total: unitsToDecimal(grossCents, 2),
      items_discount_total: unitsToDecimal(itemDiscountCents, 2),
      subtotal: unitsToDecimal(subtotalCents, 2),
      discount_amount: unitsToDecimal(discountCents, 2),
      freight_amount: unitsToDecimal(freightCents, 2),
      total: unitsToDecimal(subtotalCents - discountCents + freightCents, 2),
    },
  };
}

function buildCustomerSnapshot(customer) {
  return {
    schema_version: 1,
    id: customer.id,
    name: customer.name,
    trade_name: customer.trade_name || null,
    person_type: customer.person_type || null,
    tax_id: customer.tax_id || null,
    phone: customer.phone || null,
    whatsapp: customer.whatsapp || null,
    email: customer.email || null,
    address: {
      zip_code: customer.zip_code || null,
      street: customer.address || null,
      number: customer.address_number || null,
      complement: customer.complement || null,
      neighborhood: customer.neighborhood || null,
      city: customer.city || customer.location || null,
      state: customer.state || customer.destination_uf || null,
    },
  };
}

function buildFreeTextCustomerSnapshot(name) {
  return {
    schema_version: 1,
    source: name ? 'free_text' : 'unidentified',
    id: null,
    name: name || UNIDENTIFIED_CUSTOMER,
    trade_name: null,
    person_type: null,
    tax_id: null,
    phone: null,
    whatsapp: null,
    email: null,
    address: { zip_code: null, street: null, number: null, complement: null, neighborhood: null, city: null, state: null },
  };
}

async function resolveCustomer(client, body) {
  if (body.customer_id) {
    const customer = await getActiveCustomer(client, body.customer_id);
    return { id: customer.id, name: customer.name, snapshot: buildCustomerSnapshot(customer) };
  }
  const name = cleanText(body.customer_name, 180, 'customer_name');
  return { id: null, name: name || UNIDENTIFIED_CUSTOMER, snapshot: buildFreeTextCustomerSnapshot(name) };
}

async function currentCompanyDocumentSnapshot(database) {
  const company = await getCompanyPdfData(database);
  const { logo, logo_url: _logoUrl, ...settings } = company;
  return { snapshot: { schema_version: 1, ...settings }, logo: logo || null };
}

async function getActiveCustomer(client, customerId) {
  assertUuid(customerId, 'customer_id');
  const result = await client.query('SELECT * FROM customers WHERE id = $1', [customerId]);
  const customer = result.rows[0];
  if (!customer) throw httpError(400, 'Cliente não encontrado.', { field: 'customer_id', code: 'CUSTOMER_NOT_FOUND' });
  if (customer.is_active === false) throw httpError(400, 'O cliente selecionado está inativo.', { field: 'customer_id', code: 'CUSTOMER_INACTIVE' });
  return customer;
}

async function buildItems(client, items, userId = null, existingQuoteId = null) {
  const calculated = calculateQuoteTotals(items, 0, 0).items.map((item) => ({
    ...item,
    // buildItems congela metadados e a SOP; o cálculo definitivo ocorre
    // depois. Preserve aqui o desconto informado por unidade.
    discount_amount: item.unit_discount_amount,
  }));
  const commercialProductIds = [...new Set(calculated.filter((item) => item.commercial_product_id).map((item) => String(item.commercial_product_id)))];
  commercialProductIds.forEach((id) => assertUuid(id, 'commercial_product_id'));
  const productIds = [...new Set(calculated.filter((item) => item.product_id && !item.commercial_product_id).map((item) => String(item.product_id)))];
  productIds.forEach((id) => assertUuid(id, 'product_id'));
  const commercialProductMap = new Map();
  const productMap = new Map();
  if (commercialProductIds.length) {
    const result = await client.query(
      `SELECT cp.id,cp.name,cp.commercial_number,cp.commercial_code,cp.commercial_description,cp.is_active,
        cp.measurement_unit_code measurement_unit_code,p.measurement_unit_code operational_unit_code,cp.operational_product_id,p.is_active operational_is_active,p.unit_weight_kg,
        catalog.id AS product_catalog_id,catalog.reference_price,catalog.sop_discount_type,catalog.sop_discount_value,
        catalog.active_version_id AS product_catalog_version_id
       FROM commercial_products cp
       LEFT JOIN products p ON p.id=cp.operational_product_id
       LEFT JOIN product_catalogs catalog ON catalog.commercial_product_id=cp.id
       WHERE cp.id=ANY($1::uuid[])`, [commercialProductIds],
    );
    result.rows.forEach((row) => commercialProductMap.set(String(row.id), row));
  }
  if (productIds.length) {
    const result = await client.query(
      `SELECT p.id, p.name, p.internal_code, p.measurement_unit_code, p.unit_weight_kg,p.is_active,
        catalog.id AS product_catalog_id,catalog.reference_price,catalog.commercial_description,
        catalog.sop_discount_type,catalog.sop_discount_value,catalog.active_version_id AS product_catalog_version_id
       FROM products p
       LEFT JOIN product_catalogs catalog ON catalog.product_id = p.id
       WHERE p.id = ANY($1::uuid[])`,
      [productIds],
    );
    result.rows.forEach((row) => productMap.set(row.id, row));
  }

  const resultItems = [];
  const previousItems=existingQuoteId?(await client.query('SELECT id,quantity,product_id,commercial_product_id,measurement_unit_snapshot,product_code_snapshot,commercial_product_code_snapshot FROM commercial_quote_items WHERE commercial_quote_id=$1',[existingQuoteId])).rows:[];
  const previousQuantity=new Map(previousItems.map(row=>[String(row.id),row]));
  for (let index = 0; index < calculated.length; index += 1) {
    const item = calculated[index];
    if(item.unit_weight_kg!==undefined&&item.unit_weight_kg!==null&&item.unit_weight_kg!==''){
      const weight=String(item.unit_weight_kg).replace(',','.');
      if(!/^\d{1,9}(?:\.\d{1,3})?$/.test(weight))throw httpError(400,'Peso unitário inválido.',{field:`items.${index}.unit_weight_kg`});
      item.unit_weight_kg=weight;
    }else item.unit_weight_kg=null;
    const linked=item.commercial_product_id?commercialProductMap.get(String(item.commercial_product_id)):item.product_id?productMap.get(String(item.product_id)):null;
    const unit=linked?.measurement_unit_code||item.unit||'UN';
    const oldItem=previousQuantity.get(String(item.id));
    const unchanged=oldItem&&Number(oldItem.quantity)===Number(item.quantity)&&String(oldItem.product_id||'')===String(item.product_id||'')&&String(oldItem.commercial_product_id||'')===String(item.commercial_product_id||'')&&(!item.unit||item.unit===oldItem.measurement_unit_snapshot)&&(!item.commercial_product_id||oldItem.measurement_unit_snapshot===unit);
    if(!unchanged){
      if(!item.commercial_product_id&&linked?.operational_product_id&&linked.operational_is_active===false)throw httpError(409,'Produto operacional inativo; revise o vínculo comercial.');
      if(linked && !linked.measurement_unit_code)throw httpError(409,'Regularize a unidade comercial do produto antes de uma nova operação.',{code:'COMMERCIAL_UNIT_REQUIRED',details:{commercial_product_id:item.commercial_product_id}});
      let configuredUnit;try{configuredUnit=await resolveMeasurementUnit(unit,client)}catch(error){if(item.commercial_product_id)throw httpError(409,'Regularize a unidade comercial do produto para continuar.',{code:'COMMERCIAL_UNIT_INVALID',details:{commercial_product_id:item.commercial_product_id}});throw error;}
      item.unit=configuredUnit.code;
      try{normalizeCommercialQuantity(items[index].quantity,configuredUnit)}catch(error){throw httpError(400,error.message,{field:`items.${index}.quantity`})}
    }
    const quantityUnits = decimalToUnits(item.quantity, 3, `items.${index}.quantity`, { positive: true });
    const subtotalCents = decimalToUnits(item.subtotal, 2, `items.${index}.subtotal`);
    const effectiveCents = (subtotalCents * 1000n + quantityUnits / 2n) / quantityUnits;
    const effectiveUnitPrice = unitsToDecimal(effectiveCents, 2);
    if (item.commercial_product_id) {
      const product = commercialProductMap.get(String(item.commercial_product_id));
      if (!product) throw httpError(400, 'Produto Comercial não encontrado.', { field: `items.${index}.commercial_product_id`, code: 'COMMERCIAL_PRODUCT_NOT_FOUND' });
      if (product.is_active === false && (!existingQuoteId || !item.id)) throw httpError(400, 'O Produto Comercial selecionado está inativo.', { field: `items.${index}.commercial_product_id`, code: 'COMMERCIAL_PRODUCT_INACTIVE' });
      if(item.manufacturing_plan?.enabled&&product.operational_unit_code&&product.operational_unit_code!==product.measurement_unit_code)throw httpError(409,'Unidades comercial e operacional diferentes. Defina uma conversão explícita antes de planejar fabricação.');
      const sop = calculateSop(product.reference_price, product.sop_discount_type, product.sop_discount_value);
      resultItems.push({
        ...item,
        item_type: 'product', product_id: null, commercial_product_id: product.id,
        product_code_snapshot: oldItem?.commercial_product_id===product.id ? oldItem.product_code_snapshot : String(product.commercial_number||product.commercial_code||'')||null,
        product_name_snapshot: product.name,
        commercial_product_code_snapshot: oldItem?.commercial_product_id===product.id ? oldItem.commercial_product_code_snapshot : String(product.commercial_number||product.commercial_code||'')||null,
        commercial_product_name_snapshot: product.name,
        measurement_unit_snapshot: product.measurement_unit_code || item.unit || 'UN',
        unit_weight_kg_snapshot: product.unit_weight_kg,
        description_snapshot: cleanText(item.description, null, `items.${index}.description`) || product.commercial_description || product.name,
        commercial_description_snapshot: product.commercial_description || null,
        product_catalog_id: product.product_catalog_id || null,
        product_catalog_version_id: product.product_catalog_version_id || null,
        reference_price_snapshot: product.reference_price || null,
        sop_discount_type_snapshot: product.sop_discount_type || null,
        sop_discount_value_snapshot: product.sop_discount_value || null,
        sop_minimum_price_snapshot: sop?.minimum_price || null,
        effective_unit_price: effectiveUnitPrice,
        is_outside_sop: sop ? effectiveCents < decimalToUnits(sop.minimum_price, 2, 'sop_minimum_price') : false,
        save_product_requested: false,
      });
      continue;
    }
    if (item.product_id) {
      if(!existingQuoteId || !item.id || !(await client.query('SELECT 1 FROM commercial_quote_items WHERE id=$1 AND commercial_quote_id=$2 AND product_id=$3',[item.id,existingQuoteId,item.product_id])).rowCount)throw httpError(400,'Inclua novos produtos somente pelo Catálogo Comercial.',{field:`items.${index}.product_id`});
      const product = productMap.get(String(item.product_id));
      if (!product) throw httpError(400, 'Produto não encontrado.', { field: `items.${index}.product_id`, code: 'PRODUCT_NOT_FOUND' });
      if (product.is_active === false) throw httpError(400, 'O Produto selecionado está inativo.', { field: `items.${index}.product_id`, code: 'PRODUCT_INACTIVE' });
      const sop = calculateSop(product.reference_price, product.sop_discount_type, product.sop_discount_value);
      const isOutsideSop = sop ? effectiveCents < decimalToUnits(sop.minimum_price, 2, 'sop_minimum_price') : false;
      resultItems.push({
        ...item,
        item_type: 'product',
        product_id: product.id,
        commercial_product_id: null,
        product_code_snapshot: oldItem?.product_id===product.id ? oldItem.product_code_snapshot : product.internal_code || null,
        product_name_snapshot: product.name,
        commercial_product_code_snapshot: null,
        commercial_product_name_snapshot: null,
        measurement_unit_snapshot: product.measurement_unit_code || item.unit || 'UN',
        unit_weight_kg_snapshot: product.unit_weight_kg,
        description_snapshot: cleanText(item.description, null, `items.${index}.description`)
          || product.commercial_description || product.name,
        commercial_description_snapshot: null,
        product_catalog_id: product.product_catalog_id || null,
        product_catalog_version_id: product.product_catalog_version_id || null,
        reference_price_snapshot: product.reference_price || null,
        sop_discount_type_snapshot: product.sop_discount_type || null,
        sop_discount_value_snapshot: product.sop_discount_value || null,
        sop_minimum_price_snapshot: sop?.minimum_price || null,
        effective_unit_price: effectiveUnitPrice,
        is_outside_sop: isOutsideSop,
        save_product_requested: false,
      });
      continue;
    }
    const manualName = cleanText(item.name, 220, `items.${index}.name`, true);
    if (item.save_product !== false) {
      const duplicate = (await client.query(
        `SELECT id,name,commercial_code FROM commercial_products
         WHERE lower(btrim(name))=lower(btrim($1)) ORDER BY is_active DESC,updated_at DESC LIMIT 1`, [manualName],
      )).rows[0];
      if (duplicate) throw httpError(409, 'Já existe um Produto Comercial com o mesmo nome. Selecione-o na busca ou desmarque “Salvar produto”.', {
        field: `items.${index}.name`, code: 'COMMERCIAL_PRODUCT_DUPLICATE', details: { duplicate },
      });
      const manualCode = cleanText(item.code, 80, `items.${index}.code`);
      const manualDescription = cleanText(item.description, null, `items.${index}.description`);
      const created = (await client.query(
        `INSERT INTO commercial_products(name,commercial_code,commercial_description,created_by,updated_by,measurement_unit_code)
         VALUES($1,$2,$3,$4,$4,$5) RETURNING *`, [manualName, manualCode, manualDescription, userId,item.unit],
      )).rows[0];
      const catalog = (await client.query(
        `INSERT INTO product_catalogs(commercial_product_id,reference_price,commercial_description,created_by,updated_by)
         VALUES($1,$2,$3,$4,$4) RETURNING *`, [created.id, item.unit_price, manualDescription, userId],
      )).rows[0];
      resultItems.push({
        ...item, item_type: 'product', product_id: null, commercial_product_id: created.id,
        product_code_snapshot: manualCode, product_name_snapshot: manualName,
        commercial_product_code_snapshot: manualCode, commercial_product_name_snapshot: manualName,
        measurement_unit_snapshot: cleanText(item.unit, 20, `items.${index}.unit`) || 'UN',
        unit_weight_kg_snapshot: item.unit_weight_kg ?? null,
        description_snapshot: manualDescription, commercial_description_snapshot: manualDescription,
        save_product_requested: true, product_catalog_id: catalog.id, product_catalog_version_id: null,
        reference_price_snapshot: item.unit_price, sop_discount_type_snapshot: null,
        sop_discount_value_snapshot: null, sop_minimum_price_snapshot: null,
        effective_unit_price: effectiveUnitPrice, is_outside_sop: false,
      });
      continue;
    }
    resultItems.push({
      ...item,
      item_type: 'manual',
      product_id: null,
      commercial_product_id: null,
      product_code_snapshot: cleanText(item.code, 80, `items.${index}.code`),
      product_name_snapshot: manualName,
      commercial_product_code_snapshot: null,
      commercial_product_name_snapshot: null,
      measurement_unit_snapshot: cleanText(item.unit, 20, `items.${index}.unit`) || 'UN',
      unit_weight_kg_snapshot: item.unit_weight_kg ?? null,
      description_snapshot: cleanText(item.description, null, `items.${index}.description`),
      commercial_description_snapshot: null,
      save_product_requested: item.save_product !== false,
      product_catalog_id: null, product_catalog_version_id: null, reference_price_snapshot: null,
      sop_discount_type_snapshot: null, sop_discount_value_snapshot: null, sop_minimum_price_snapshot: null,
      effective_unit_price: effectiveUnitPrice, is_outside_sop: false,
    });
  }
  return resultItems;
}

function addMonths(dateText, monthCount) {
  if (!dateText) return null;
  const [year, month, day] = dateText.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + monthCount, 1));
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString().slice(0, 10);
}

function distributeInstallments(amountCents, count) {
  const base = amountCents / BigInt(count);
  const remainder = amountCents % BigInt(count);
  return Array.from({ length: count }, (_, index) => base + (BigInt(index) < remainder ? 1n : 0n));
}

function buildPaymentMethods(methods, totalValue) {
  if (methods === undefined || methods === null) return [];
  if (!Array.isArray(methods)) throw httpError(400, 'Condições de pagamento inválidas.', { field: 'payment_methods' });
  const totalCents = decimalToUnits(totalValue, 2, 'total');
  const result = methods.map((method, index) => {
    try {
    const dynamic=method.method_type==='pix_dynamic'||method.method_type==='pix'&&method.is_dynamic_pix===true;
    const methodType = dynamic?'pix':String(method.method_type || 'other');
    const fields=paymentFields(dynamic?'pix_dynamic':methodType);
    if (!PAYMENT_TYPES.has(methodType)) throw httpError(400, 'Forma de pagamento inválida.', { field: `payment_methods.${index}.method_type` });
    const calculationType = String(method.calculation_type || 'amount');
    if (!['amount', 'percentage'].includes(calculationType)) throw httpError(400, 'Modo de pagamento inválido.', { field: `payment_methods.${index}.calculation_type` });
    let percentage = null;
    let amountCents;
    if (calculationType === 'percentage') {
      const percentageUnits = decimalToUnits(method.percentage, 4, `payment_methods.${index}.percentage`, { positive: true });
      if (percentageUnits > 1000000n) throw httpError(400, 'O percentual não pode superar 100%.', { field: `payment_methods.${index}.percentage` });
      percentage = unitsToDecimal(percentageUnits, 4);
      amountCents = percentageAmount(totalCents, percentageUnits);
    } else {
      amountCents = decimalToUnits(method.amount, 2, `payment_methods.${index}.amount`, { positive: true });
    }
    if (amountCents <= 0n) throw httpError(400, 'O valor da forma de pagamento deve ser maior que zero.', { field: `payment_methods.${index}.amount` });
    const schedule=paymentSchedule({...method,method_type:dynamic?'pix_dynamic':methodType},Number(amountCents),index);
    const installmentCount=schedule.count,paymentDate=schedule.paymentDate,firstDueDate=schedule.firstDate;
    const installments=schedule.installments.map(piece=>({...piece,bank_account_id:piece.bank_account_id||method.bank_account_id||null,payment_type:piece.payment_type||methodType}));
    return {
      method_type: methodType,
      payment_date:paymentDate,is_dynamic_pix:dynamic,
      description: cleanText(method.description, 180, `payment_methods.${index}.description`)
        || ({ cash: 'À vista', pix: 'PIX', bank_slip: 'Boleto', bank_transfer: 'Transferência', debit_card: 'Cartão de débito', credit_card: 'Cartão de crédito', check: 'Cheque', other: 'Outra condição' })[methodType],
      calculation_type: calculationType,
      percentage,
      amount: unitsToDecimal(amountCents, 2),
      installment_count: installmentCount,
      first_due_date: firstDueDate,
      notes: cleanText(method.notes, null, `payment_methods.${index}.notes`),
      installments,
      _amountCents: amountCents,
    };
    } catch(error) {
      if(error.status===400&&!error.message.startsWith('Condição '))error.message='Condição '+(index+1)+' — '+(paymentNames[method.method_type]||'Pagamento')+': '+error.message;
      throw error;
    }
  });
  if (result.length) {
    const allocated = result.reduce((sum, method) => sum + method._amountCents, 0n);
    if (allocated !== totalCents) {
      throw httpError(400, 'A soma das formas de pagamento deve ser igual ao total do orçamento.', {
        field: 'payment_methods', code: 'PAYMENT_TOTAL_MISMATCH',
        details: {
          quote_total: unitsToDecimal(totalCents, 2),
          allocated_total: unitsToDecimal(allocated, 2),
          difference: unitsToDecimal(allocated > totalCents ? allocated - totalCents : totalCents - allocated, 2),
          difference_type: allocated > totalCents ? 'excess' : 'remaining',
        },
      });
    }
  }
  return result.map(({ _amountCents, ...method }) => method);
}

async function nextQuoteNumber(client, quoteDate) {
  const year = Number(String(quoteDate).slice(0, 4));
  const result = await client.query(
    `INSERT INTO commercial_quote_counters (counter_year, last_value)
     VALUES ($1, 1)
     ON CONFLICT (counter_year) DO UPDATE
       SET last_value = commercial_quote_counters.last_value + 1,
         updated_at = NOW()
     RETURNING last_value`,
    [year],
  );
  return `ORC-${year}-${String(result.rows[0].last_value).padStart(6, '0')}`;
}

async function nextCommercialNumber(client, counterKey = 'global') {
  const result = await client.query(
    'SELECT next_commercial_quote_number($1) AS commercial_number',
    [counterKey],
  );
  return Number(result.rows[0].commercial_number);
}

async function insertItems(client, quoteId, items, preserveIds = false) {
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    await client.query(
      `INSERT INTO commercial_quote_items (
        id,commercial_quote_id, line_order, item_type, product_id, commercial_product_id, product_code_snapshot,
        product_name_snapshot, measurement_unit_snapshot, description_snapshot,
        commercial_product_code_snapshot,commercial_product_name_snapshot,commercial_description_snapshot,
        quantity, unit_price, gross_subtotal, unit_discount_amount, discount_amount, subtotal,
        product_catalog_id,product_catalog_version_id,reference_price_snapshot,
        sop_discount_type_snapshot,sop_discount_value_snapshot,sop_minimum_price_snapshot,
        effective_unit_price,is_outside_sop,save_product_requested,manufacturing_plan,unit_weight_kg_snapshot
       ) VALUES (COALESCE($30::uuid,gen_random_uuid()),$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29)
       ON CONFLICT(id) DO UPDATE SET line_order=EXCLUDED.line_order,item_type=EXCLUDED.item_type,product_id=EXCLUDED.product_id,commercial_product_id=EXCLUDED.commercial_product_id,
       product_code_snapshot=EXCLUDED.product_code_snapshot,product_name_snapshot=EXCLUDED.product_name_snapshot,measurement_unit_snapshot=EXCLUDED.measurement_unit_snapshot,description_snapshot=EXCLUDED.description_snapshot,
       commercial_product_code_snapshot=EXCLUDED.commercial_product_code_snapshot,commercial_product_name_snapshot=EXCLUDED.commercial_product_name_snapshot,commercial_description_snapshot=EXCLUDED.commercial_description_snapshot,
       quantity=EXCLUDED.quantity,unit_price=EXCLUDED.unit_price,gross_subtotal=EXCLUDED.gross_subtotal,unit_discount_amount=EXCLUDED.unit_discount_amount,discount_amount=EXCLUDED.discount_amount,subtotal=EXCLUDED.subtotal,
       product_catalog_id=EXCLUDED.product_catalog_id,product_catalog_version_id=EXCLUDED.product_catalog_version_id,reference_price_snapshot=EXCLUDED.reference_price_snapshot,sop_discount_type_snapshot=EXCLUDED.sop_discount_type_snapshot,
       sop_discount_value_snapshot=EXCLUDED.sop_discount_value_snapshot,sop_minimum_price_snapshot=EXCLUDED.sop_minimum_price_snapshot,effective_unit_price=EXCLUDED.effective_unit_price,is_outside_sop=EXCLUDED.is_outside_sop,
       save_product_requested=EXCLUDED.save_product_requested,manufacturing_plan=EXCLUDED.manufacturing_plan,unit_weight_kg_snapshot=EXCLUDED.unit_weight_kg_snapshot
       WHERE commercial_quote_items.commercial_quote_id=EXCLUDED.commercial_quote_id`,
      [quoteId, index + 1, item.item_type, item.product_id, item.commercial_product_id, item.product_code_snapshot,
        item.product_name_snapshot, item.measurement_unit_snapshot, item.description_snapshot,
        item.commercial_product_code_snapshot,item.commercial_product_name_snapshot,item.commercial_description_snapshot,
        item.quantity, item.unit_price, item.gross_subtotal, item.unit_discount_amount, item.discount_amount, item.subtotal,
        item.product_catalog_id,item.product_catalog_version_id,item.reference_price_snapshot,
        item.sop_discount_type_snapshot,item.sop_discount_value_snapshot,item.sop_minimum_price_snapshot,
        item.effective_unit_price,item.is_outside_sop,item.save_product_requested !== false,JSON.stringify(item.manufacturing_plan || null),item.unit_weight_kg_snapshot,preserveIds?item.id||null:null],
    );
  }
}

async function insertPaymentMethods(client, quoteId, methods) {
  for (let index = 0; index < methods.length; index += 1) {
    const method = methods[index];
    const result = await client.query(
      `INSERT INTO commercial_quote_payment_methods (
        commercial_quote_id, line_order, method_type, description, calculation_type,
        percentage, amount, installment_count, first_due_date, notes,payment_date,is_dynamic_pix
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [quoteId, index + 1, method.method_type, method.description, method.calculation_type,
        method.percentage, method.amount, method.installment_count, method.first_due_date, method.notes,method.payment_date,method.is_dynamic_pix===true],
    );
    for (const installment of method.installments) {
      if(!PAYMENT_TYPES.has(installment.payment_type))throw httpError(400,'Forma de pagamento da parcela inválida.');
      if(installment.bank_account_id && !(await client.query('SELECT 1 FROM finance_accounts WHERE id=$1 AND active',[installment.bank_account_id])).rowCount)throw httpError(400,'Conta bancária da parcela indisponível.');
      await client.query(
        `INSERT INTO commercial_quote_installments (payment_method_id, installment_number, due_date, amount,bank_account_id,payment_type)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [result.rows[0].id, installment.installment_number, installment.due_date, installment.amount,installment.bank_account_id,installment.payment_type],
      );
    }
  }
}

async function insertHistory(client, quoteId, action, userId, previousStatus = null, newStatus = null, details = null) {
  await client.query(
    `INSERT INTO commercial_quote_history
      (commercial_quote_id, action, previous_status, new_status, details, user_id)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [quoteId, action, previousStatus, newStatus, details, userId],
  );
}

function buildHeaderPayload(body) {
  const quoteDate = parseDate(body.quote_date || new Date().toISOString().slice(0, 10), 'quote_date', true);
  const validUntil = parseDate(body.valid_until, 'valid_until');
  if (validUntil && validUntil < quoteDate) throw httpError(400, 'A validade não pode ser anterior à data do orçamento.', { field: 'valid_until' });
  return {
    quote_date: quoteDate,
    valid_until: validUntil,
    notes: cleanText(body.notes, null, 'notes'),
    internal_notes: cleanText(body.internal_notes, null, 'internal_notes'),
  };
}

async function createQuoteInTransaction(client, body, user, internalPdvRequestId = null) {
    const company = await currentCompanyDocumentSnapshot(client);
    const header = buildHeaderPayload(body);
    const customer = await resolveCustomer(client, body);
    const rawItems = await buildItems(client, body.items, user.id);
    const calculation = calculateQuoteTotals(rawItems, body.discount_amount, body.freight_amount);
    const paymentMethods = buildPaymentMethods(body.payment_methods, calculation.totals.total);
    await prepareQuoteManufacturing(client, calculation.items, user);
    const quoteNumber = await nextQuoteNumber(client, header.quote_date);
    const commercialNumber = await nextCommercialNumber(client);
    const result = await client.query(
      `INSERT INTO commercial_quotes (
        quote_number, commercial_number, customer_id, customer_name_snapshot, customer_snapshot,
        company_snapshot, company_logo_snapshot,
        responsible_user_id, quote_date, valid_until, notes, internal_notes,
        items_gross_total, items_discount_total, subtotal, discount_amount, freight_amount, total,
        created_by, updated_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$8,$8)
       RETURNING *`,
      [quoteNumber, commercialNumber, customer.id, customer.name, customer.snapshot, company.snapshot, company.logo, user.id,
        header.quote_date, header.valid_until, header.notes, header.internal_notes,
        calculation.totals.items_gross_total, calculation.totals.items_discount_total,
        calculation.totals.subtotal, calculation.totals.discount_amount,
        calculation.totals.freight_amount, calculation.totals.total],
    );
    const quote = result.rows[0];
    if (internalPdvRequestId) await client.query('UPDATE commercial_quotes SET internal_pdv=true,pdv_request_id=$2 WHERE id=$1', [quote.id, internalPdvRequestId]);
    await client.query('UPDATE commercial_quotes SET delivery=$2 WHERE id=$1',[quote.id,deliveryData(customerDelivery(body.delivery,customer.snapshot))]);
    await client.query('UPDATE commercial_quotes SET manufacturing_enabled=$1,promised_date=$3 WHERE id=$2', [body.manufacturing_enabled === true, quote.id,productionDate(body.promised_date)]);
    await insertItems(client, quote.id, calculation.items);
    await insertPaymentMethods(client, quote.id, paymentMethods);
    await insertHistory(client, quote.id, 'created', user.id, null, 'draft', { quote_number: quoteNumber, commercial_number: commercialNumber, outside_sop_items: calculation.items.filter((item) => item.is_outside_sop).length });
    await logAudit(client, {
      entityType: 'commercial_quote', entityId: quote.id, action: 'create',
      newValue: { quote_number: quoteNumber, commercial_number: commercialNumber, status: 'draft', customer_id: customer.id, total: quote.total }, userId: user.id,
    });
    return getCommercialQuote(quote.id, client);
}

export async function createCommercialQuote(body, user) {
  return transaction((client) => createQuoteInTransaction(client, body, user));
}

export async function createDirectSale(body, user) {
  assertUuid(body.request_id, 'request_id');
  if(!hasPermission(user,'commercial.sales.create'))throw httpError(403,'Sem autorização para finalizar vendas pelo PDV.');
  if (!Array.isArray(body.payment_methods) || !body.payment_methods.length) throw httpError(400, 'Informe a forma e a condição de pagamento.');
  for(const method of body.payment_methods){const type=method.method_type==='pix_dynamic'?'pix':method.method_type;if(method.installments?.some(p=>p.payment_type&&p.payment_type!==type))throw httpError(400,'Use formas de pagamento separadas para modalidades diferentes.');}
  const bankPix=method=>method.method_type==='pix_dynamic'||method.method_type==='pix'&&(method.is_dynamic_pix===true||method.bank_account_id||method.installments?.some(p=>p.bank_account_id));
  const integrated=body.payment_methods.some(method=>method.method_type==='bank_slip'||bankPix(method));
  if (integrated && !canIssueCommercialCharges(user)) throw httpError(403,'Sem permissão para emitir cobranças.');
  return transaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['pdv:' + body.request_id]);
    const existing = (await client.query('SELECT s.* FROM commercial_sales s JOIN commercial_quotes q ON q.id=s.commercial_quote_id WHERE q.pdv_request_id=$1', [body.request_id])).rows[0];
    if (existing) return existing;
    if(!body.customer_id&&body.payment_methods.some(method=>bankPix(method)&&[method.payment_date,method.first_due_date,...(method.installments||[]).map(piece=>piece.due_date)].some(date=>String(date||'').slice(0,10)>commercialToday())))throw httpError(400,'Pix automático sem identificação aceita somente pagamento imediato. Para pagamento futuro, selecione um cliente e uma modalidade compatível.');
    const needsIdentity=body.payment_methods.some(method=>requiresIdentifiedCustomer(method));
    if(needsIdentity&&!body.customer_id)throw httpError(400,'Selecione um cliente identificado para cheques, boletos ou pagamentos futuros.',{code:'CHARGE_CUSTOMER_INCOMPLETE',details:{require_boleto:body.payment_methods.some(m=>m.method_type==='bank_slip'),missing:['cliente identificado']}});
    if (integrated&&body.customer_id) {
      if (!body.customer_id) throw httpError(400,'Selecione um cliente identificado para cobrança integrada.');
      const customer=(await client.query('SELECT * FROM customers WHERE id=$1 AND is_active=true',[body.customer_id])).rows[0];
      if (!customer) throw httpError(400,'Cliente não encontrado ou inativo.');
      const snapshot={id:customer.id,name:customer.name,tax_id:customer.tax_id,phone:customer.phone,whatsapp:customer.whatsapp,email:customer.email,address:{zip_code:customer.zip_code,street:customer.address,number:customer.address_number,neighborhood:customer.neighborhood,city:customer.city,state:customer.state}};
      const missing=body.payment_methods.some(method=>method.method_type==='bank_slip')?missingBoletoCustomerFields(snapshot):missingPixCustomerFields(snapshot);
      if (missing.length) throw httpError(400,'Complete o cadastro para cobrança: '+missing.join(', ')+'.',{code:'CHARGE_CUSTOMER_INCOMPLETE',details:{customer_id:customer.id,require_boleto:body.payment_methods.some(method=>method.method_type==='bank_slip'),missing}});
    }
    const integrations=integrated?await commercialBankOptions(client):[];
    const payment_methods=body.payment_methods.map(method=>{
      if(method.method_type!=='bank_slip'&&!bankPix(method))return method;
      const boleto=method.method_type==='bank_slip';if(boleto&&!method.first_due_date&&!method.installments?.[0]?.due_date)throw httpError(400,'Informe o primeiro vencimento do boleto.');const choice=chooseCommercialBank(integrations,boleto?'BOLETO':'PIX',method.bank_account_id||null,user);
      if(!body.customer_id&&(!choice.anonymous_pix_enabled||!choice.anonymous_pix_configured))throw httpError(409,'Pix automático sem identificação indisponível. Configure a chave Pix na integração Asaas ou selecione um cliente identificado.');
      const count=boleto?(Number.parseInt(method.installment_count,10)||1):1;
      return {...method,is_dynamic_pix:!boleto,installment_count:count,method_type:boleto?'bank_slip':'pix',description:boleto?'Boleto':!body.customer_id?'Pix automático Asaas':'Pix dinâmico Asaas',installments:Array.from({length:count},(_,index)=>({...method.installments?.[index],bank_account_id:choice.account_id}))};
    });
    const quote = await createQuoteInTransaction(client, { ...body,payment_methods, manufacturing_enabled: false, delivery: body.delivery || { mode: 'retirada' } }, user, body.request_id);
    for(const item of quote.items||[]){
      const changedPrice=item.commercial_product_id&&item.reference_price_snapshot!=null&&decimalToUnits(item.unit_price,2,'unit_price')!==decimalToUnits(item.reference_price_snapshot,2,'reference_price');
      const discounted=decimalToUnits(item.unit_discount_amount||0,2,'discount_amount')>0n;
      if((changedPrice||discounted)&&!hasPermission(user,'commercial.quotes.edit'))throw httpError(403,'Alterar preço ou desconto exige permissão comercial de edição.');
      if(item.is_outside_sop&&!hasPermission(user,'commercial.catalog.sop.edit'))throw httpError(403,'Preço abaixo da SOP Comercial. Solicite autorização de quem pode editar os limites comerciais.');
    }
    const updated = (await client.query("UPDATE commercial_quotes SET status='approved',approved_at=now(),approved_by=$2,updated_by=$2,updated_at=now() WHERE id=$1 RETURNING *", [quote.id, user.id])).rows[0];
    const sale = await createSaleForApprovedQuote(client, updated, user.id, { direct: true });
    await client.query("UPDATE commercial_sales SET origin='pdv' WHERE id=$1", [sale.id]);
    await insertHistory(client, quote.id, 'approved', user.id, 'draft', 'approved', { commercial_sale_id: sale.id, source: 'pdv' });
    await logAudit(client, { entityType: 'commercial_sale', entityId: sale.id, action: 'create_direct_sale', newValue: { quote_id: quote.id, sale_number: sale.sale_number }, userId: user.id });
    return { ...sale, origin: 'pdv' };
  });
}

export async function listCommercialQuotes(queryParams = {}) {
  const page = Math.max(1, Number.parseInt(queryParams.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(queryParams.limit, 10) || 20));
  const params = [];
  const filters = ['q.internal_pdv = false'];
  const search = cleanText(queryParams.search, 180, 'search');
  if (search) {
    params.push(`%${search}%`);
    filters.push(`(q.quote_number ILIKE $${params.length}
      OR COALESCE(q.commercial_number::text, '') ILIKE $${params.length}
      OR q.customer_name_snapshot ILIKE $${params.length})`);
  }
  const customerSearch = cleanText(queryParams.customer, 180, 'customer');
  if (customerSearch) {
    params.push(`%${customerSearch}%`);
    filters.push(`q.customer_name_snapshot ILIKE $${params.length}`);
  }
  if (queryParams.status) {
    if (!STATUS_VALUES.has(queryParams.status)) throw httpError(400, 'Status inválido.', { field: 'status' });
    params.push(queryParams.status);
    filters.push(`q.status = $${params.length}`);
  }
  if (queryParams.customer_id) {
    assertUuid(queryParams.customer_id, 'customer_id');
    params.push(queryParams.customer_id);
    filters.push(`q.customer_id = $${params.length}`);
  }
  const startDate = parseDate(queryParams.start_date, 'start_date');
  const endDate = parseDate(queryParams.end_date, 'end_date');
  if (startDate) { params.push(startDate); filters.push(`q.quote_date >= $${params.length}`); }
  if (endDate) { params.push(endDate); filters.push(`q.quote_date <= $${params.length}`); }
  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  const countResult = await pool.query(`SELECT COUNT(*)::int AS total FROM commercial_quotes q ${where}`, params);
  params.push(limit, (page - 1) * limit);
  const result = await pool.query(
    `SELECT q.id, q.quote_number, q.commercial_number, q.customer_id, q.customer_name_snapshot, q.status,
      q.quote_date, q.valid_until, q.subtotal, q.discount_amount, q.freight_amount, q.total,
      q.created_at, q.updated_at, u.name AS responsible_name
     FROM commercial_quotes q
     LEFT JOIN users u ON u.id = q.responsible_user_id
     ${where}
     ORDER BY q.quote_date DESC, q.commercial_number DESC NULLS LAST, q.quote_number DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  const total = countResult.rows[0].total;
  return { items: result.rows, pagination: { page, limit, total, total_pages: Math.max(1, Math.ceil(total / limit)) } };
}

export async function getCommercialQuote(id, database = pool) {
  assertUuid(id);
  const result = await database.query(
    `SELECT q.*, responsible.name AS responsible_name, creator.name AS created_by_name,
      updater.name AS updated_by_name
     FROM commercial_quotes q
     LEFT JOIN users responsible ON responsible.id = q.responsible_user_id
     LEFT JOIN users creator ON creator.id = q.created_by
     LEFT JOIN users updater ON updater.id = q.updated_by
     WHERE q.id = $1`,
    [id],
  );
  if (!result.rows[0]) throw httpError(404, 'Orçamento não encontrado.');
  const itemsResult = await database.query(
    `SELECT i.*,cp.measurement_unit_code current_commercial_unit,(mu.code IS NOT NULL AND mu.is_active) current_commercial_unit_valid FROM commercial_quote_items i LEFT JOIN commercial_products cp ON cp.id=i.commercial_product_id LEFT JOIN measurement_units mu ON mu.code=cp.measurement_unit_code WHERE i.commercial_quote_id=$1 ORDER BY i.line_order`, [id],
  );
  await recoverPlanningUnits(database,itemsResult.rows);
  const paymentsResult = await database.query(
    'SELECT * FROM commercial_quote_payment_methods WHERE commercial_quote_id = $1 ORDER BY line_order', [id],
  );
  const historyResult = await database.query(
    `SELECT h.*, u.name AS user_name
     FROM commercial_quote_history h LEFT JOIN users u ON u.id = h.user_id
     WHERE h.commercial_quote_id = $1 ORDER BY h.created_at DESC, h.id DESC`, [id],
  );
  const documentsResult = await database.query(
    `SELECT id, document_version, quote_status, filename, byte_size, sha256, created_by, created_at
     FROM commercial_quote_documents WHERE commercial_quote_id = $1
     ORDER BY document_version DESC`, [id],
  );
  const saleResult = await database.query(
    `SELECT cs.id,cs.sale_number,cs.status,cs.created_at,io.id AS production_order_id,io.promised_date,
      COUNT(csi.id)::int AS item_count,
      COUNT(*) FILTER (WHERE EXISTS(SELECT 1 FROM sold_items produced JOIN internal_tasks task ON task.sold_item_id=produced.id WHERE produced.commercial_sale_item_id=csi.id))::int AS production_item_count,
      COUNT(*) FILTER (WHERE NOT EXISTS(SELECT 1 FROM sold_items produced JOIN internal_tasks task ON task.sold_item_id=produced.id WHERE produced.commercial_sale_item_id=csi.id))::int AS pending_item_count
     FROM commercial_sales cs
     LEFT JOIN commercial_sale_items csi ON csi.commercial_sale_id=cs.id
     LEFT JOIN internal_orders io ON io.commercial_sale_id=cs.id
     WHERE cs.commercial_quote_id=$1 AND cs.status<>'reverted'
     GROUP BY cs.id,io.id`, [id],
  );
  const methodIds = paymentsResult.rows.map((row) => row.id);
  let installments = [];
  if (methodIds.length) {
    installments = (await database.query(
      `SELECT * FROM commercial_quote_installments
       WHERE payment_method_id = ANY($1::uuid[]) ORDER BY payment_method_id, installment_number`, [methodIds],
    )).rows;
  }
  return {
    ...result.rows[0],
    items: itemsResult.rows,
    payment_methods: paymentsResult.rows.map((method) => ({
      ...method,
      installments: installments.filter((installment) => installment.payment_method_id === method.id),
    })),
    documents: documentsResult.rows,
    history: historyResult.rows,
    sale: saleResult.rows[0] || null,
    promised_date:productionDate(saleResult.rows[0]?.production_order_id ? saleResult.rows[0].promised_date : result.rows[0].promised_date),
  };
}

export async function updateCommercialQuote(id, body, user) {
  assertUuid(id);
  return transaction(async (client) => {
    const company = await currentCompanyDocumentSnapshot(client);
    const currentResult = await client.query('SELECT * FROM commercial_quotes WHERE id = $1 FOR UPDATE', [id]);
    const current = currentResult.rows[0];
    if (!current) throw httpError(404, 'Orçamento não encontrado.');
    if (body.expected_updated_at && new Date(body.expected_updated_at).getTime() !== new Date(current.updated_at).getTime()) throw httpError(409, 'O orçamento foi alterado em outra sessão. Seu planejamento foi preservado; confira a versão atual.');
    if (!['draft', 'sent'].includes(current.status)) throw httpError(409, 'Somente orçamentos abertos podem ser editados.', { code: 'QUOTE_NOT_EDITABLE' });
    const header = buildHeaderPayload(body);
    const customer = await resolveCustomer(client, body);
    const oldItems = (await client.query('SELECT * FROM commercial_quote_items WHERE commercial_quote_id=$1',[id])).rows;
    const incoming = body.items?.map(item => ({...item, manufacturing_plan: item.manufacturing_plan === undefined ? oldItems.find(old=>old.id===item.id)?.manufacturing_plan || null : item.manufacturing_plan}));
    const retainedIds=(incoming||[]).filter(item=>item.id).map(item=>item.id);
    if(new Set(retainedIds).size!==retainedIds.length||retainedIds.some(itemId=>!oldItems.some(old=>old.id===itemId)))throw httpError(400,'Identificador de item inválido para este orçamento.');
    const rawItems = await buildItems(client, incoming, user.id, id);
    for(const [index,input] of incoming.entries()){
      const old=oldItems.find(item=>item.id===input.id);if(!old)continue;
      const plan=value=>JSON.stringify(value?{...value,save_tree:undefined,confirm_replace:undefined}:null);
      const same=String(input.commercial_product_id||'')===String(old.commercial_product_id||'')&&String(input.product_id||'')===String(old.product_id||'')&&Number(input.quantity)===Number(old.quantity)&&Number(input.unit_price)===Number(old.unit_price)&&Number(input.discount_amount||0)===Number(old.unit_discount_amount||0)&&(!input.unit||input.unit===old.measurement_unit_snapshot)&&(!input.name||input.name===old.product_name_snapshot)&&(!input.code||input.code===old.product_code_snapshot)&&String(input.description||'')===String(old.commercial_description_snapshot||old.description_snapshot||'')&&plan(input.manufacturing_plan)===plan(old.manufacturing_plan)&&!input.manufacturing_plan?.save_tree;
      if(same)rawItems[index]={...old,discount_amount:old.unit_discount_amount||'0'};
    }

    const calculation = calculateQuoteTotals(rawItems, body.discount_amount, body.freight_amount);
    const paymentMethods = buildPaymentMethods(body.payment_methods, calculation.totals.total);
    await prepareQuoteManufacturing(client, calculation.items, user);
    const result = await client.query(
      `UPDATE commercial_quotes SET
        customer_id=$1, customer_name_snapshot=$2, customer_snapshot=$3,
        company_snapshot=$4, company_logo_snapshot=$5,
        quote_date=$6, valid_until=$7, notes=$8, internal_notes=$9,
        items_gross_total=$10, items_discount_total=$11, subtotal=$12,
        discount_amount=$13, freight_amount=$14, total=$15,
        updated_by=$16, updated_at=clock_timestamp()
       WHERE id=$17 RETURNING *`,
      [customer.id, customer.name, customer.snapshot, company.snapshot, company.logo, header.quote_date, header.valid_until,
        header.notes, header.internal_notes, calculation.totals.items_gross_total,
        calculation.totals.items_discount_total, calculation.totals.subtotal,
        calculation.totals.discount_amount, calculation.totals.freight_amount,
        calculation.totals.total, user.id, id],
    );
    if(body.delivery!==undefined)await client.query('UPDATE commercial_quotes SET delivery=$2 WHERE id=$1',[id,deliveryData(customerDelivery(body.delivery,customer.snapshot))]);
    await client.query('UPDATE commercial_quotes SET manufacturing_enabled=$1,promised_date=$3 WHERE id=$2', [body.manufacturing_enabled === undefined ? current.manufacturing_enabled : body.manufacturing_enabled === true, id,productionDate(body.promised_date===undefined?current.promised_date:body.promised_date)]);
    await client.query('DELETE FROM commercial_quote_items WHERE commercial_quote_id=$1 AND NOT(id=ANY($2::uuid[]))',[id,retainedIds]);
    const offset=Math.max(0,...oldItems.map(item=>item.line_order))+calculation.items.length+1;
    await client.query('UPDATE commercial_quote_items SET line_order=line_order+$2 WHERE commercial_quote_id=$1',[id,offset]);
    await client.query('DELETE FROM commercial_quote_payment_methods WHERE commercial_quote_id = $1', [id]);
    await insertItems(client, id, calculation.items, true);
    await insertPaymentMethods(client, id, paymentMethods);
    await insertHistory(client, id, 'edited', user.id, current.status, current.status, {
      previous_total: current.total, new_total: result.rows[0].total, outside_sop_items: calculation.items.filter((item) => item.is_outside_sop).length,
    });
    await client.query(`INSERT INTO sale_changes(sale_id,kind,reason,actor,before_data,after_data,financial)
      SELECT id,'Orçamento revisado','Edição do orçamento original',$2,$3,$4,true FROM commercial_sales
      WHERE commercial_quote_id=$1 AND status='reverted' ORDER BY created_at DESC LIMIT 1`,
      [id,user.id,JSON.stringify({total:current.total}),JSON.stringify({total:result.rows[0].total,orcamento:id})]);
    await logAudit(client, {
      entityType: 'commercial_quote', entityId: id, action: 'edit',
      previousValue: { customer_id: current.customer_id, total: current.total, updated_at: current.updated_at },
      newValue: { customer_id: customer.id, total: result.rows[0].total, updated_at: result.rows[0].updated_at }, userId: user.id,
    });
    return getCommercialQuote(id, client);
  });
}

export async function emitCommercialQuote(id, user) {
  assertUuid(id);
  if (!hasPermission(user, 'commercial.quotes.edit')) throw httpError(403, 'Acesso não autorizado.');
  return transaction(async (client) => {
    const current = (await client.query('SELECT * FROM commercial_quotes WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!current) throw httpError(404, 'Orçamento não encontrado.');
    if (!['draft', 'sent'].includes(current.status)) {
      throw httpError(409, 'Somente orçamentos abertos podem ser emitidos.', { code: 'QUOTE_NOT_EMITTABLE' });
    }
    const paymentTotal = (await client.query(
      'SELECT count(*)::int n,COALESCE(SUM(amount), 0)::numeric AS total FROM commercial_quote_payment_methods WHERE commercial_quote_id = $1', [id],
    )).rows[0];
    if (paymentTotal.n && decimalToUnits(paymentTotal.total, 2, 'payment_total') !== decimalToUnits(current.total, 2, 'total')) {
      throw httpError(409, 'Defina condições de pagamento que fechem o total antes de emitir.', { code: 'QUOTE_PAYMENT_INCOMPLETE' });
    }
    if (current.status === 'draft') {
      await client.query(`UPDATE commercial_quotes SET status='sent',sent_at=NOW(),sent_by=$1,updated_by=$1
        WHERE id=$2`, [user.id, id]);
    }
    let quote = await getCommercialQuote(id, client);
    const document = await createOfficialQuoteDocument(client, quote, user.id, { forceNewVersion: true });
    await insertHistory(client, id, 'emitted', user.id, current.status, 'sent', { document_version: document.document_version });
    await logAudit(client, {
      entityType: 'commercial_quote', entityId: id, action: 'emit',
      previousValue: { status: current.status },
      newValue: { status: 'sent', document_version: document.document_version, sha256: document.sha256 }, userId: user.id,
    });
    quote = await getCommercialQuote(id, client);
    return { quote, document: { id: document.id, document_version: document.document_version, filename: document.filename, sha256: document.sha256 } };
  });
}

function requiredPermissionForStatus(status) {
  if (status === 'approved') return 'commercial.quotes.approve';
  if (status === 'cancelled') return 'commercial.quotes.cancel';
  return 'commercial.quotes.edit';
}

export async function changeCommercialQuoteStatus(id, newStatus, user, options = {}) {
  assertUuid(id);
  if (!STATUS_VALUES.has(newStatus)) throw httpError(400, 'Status inválido.', { field: 'status' });
  const permission = requiredPermissionForStatus(newStatus);
  if (!hasPermission(user, permission)) throw httpError(403, 'Acesso não autorizado.');
  return transaction(async (client) => {
    const result = await client.query('SELECT * FROM commercial_quotes WHERE id = $1 FOR UPDATE', [id]);
    const current = result.rows[0];
    if (!current) throw httpError(404, 'Orçamento não encontrado.');
    let saleCustomer=null;
    if (newStatus === 'approved' && current.status !== 'approved') {
      if (typeof options.manufacture !== 'boolean' || options.confirmed !== true) throw httpError(400, 'Confirme a conversão em venda com ou sem fabricação.');
      if (!options.expected_updated_at || new Date(options.expected_updated_at).getTime() !== new Date(current.updated_at).getTime()) throw httpError(409, 'O orçamento foi atualizado. Reabra a confirmação.');
      const future=(await client.query("SELECT m.method_type,m.payment_date::text,m.first_due_date::text,m.is_dynamic_pix FROM commercial_quote_payment_methods m WHERE m.commercial_quote_id=$1",[id])).rows.some(method=>requiresIdentifiedCustomer(method));
      if(future&&!options.customer_id&&!current.customer_id)throw httpError(400,'Selecione um cliente identificado para cheques, boletos ou pagamentos futuros.',{code:'CHARGE_CUSTOMER_INCOMPLETE',details:{missing:['cliente identificado']}});
      if(future&&options.customer_id&&!current.customer_id){const customer=(await client.query('SELECT * FROM customers WHERE id=$1 AND is_active=true',[options.customer_id])).rows[0];if(!customer)throw httpError(400,'Cliente não encontrado ou inativo.');saleCustomer=buildCustomerSnapshot(customer);}
      const integrated=(await client.query(`SELECT COALESCE(i.payment_type,m.method_type) method FROM commercial_quote_payment_methods m LEFT JOIN commercial_quote_installments i ON i.payment_method_id=m.id WHERE m.commercial_quote_id=$1 AND (COALESCE(i.payment_type,m.method_type)='bank_slip' OR (COALESCE(i.payment_type,m.method_type)='pix' AND (i.bank_account_id IS NOT NULL OR m.is_dynamic_pix)))`,[id])).rows;
      if(integrated.length){
        assertCommercialChargeAccess(user);
        await bindQuoteChargeBanks(client,id,user);
        if(options.customer_id&&current.customer_id&&options.customer_id!==current.customer_id)throw httpError(409,'Revise o orçamento antes de trocar o cliente desta conversão.');
        const customerId=options.customer_id||current.customer_id;
        const customer=customerId?(await client.query('SELECT * FROM customers WHERE id=$1 AND is_active=TRUE',[customerId])).rows[0]:null;
        const snapshot=customer?buildCustomerSnapshot(customer):{};
        const requireBoleto=integrated.some(m=>m.method==='bank_slip');
        const missing=requireBoleto?missingBoletoCustomerFields(snapshot):missingPixCustomerFields(snapshot);
        if(missing.length)throw httpError(400,'Complete o cadastro para cobrança: '+missing.join(', ')+'.',{code:'CHARGE_CUSTOMER_INCOMPLETE',details:{customer_id:customerId||null,require_boleto:requireBoleto,missing}});
        saleCustomer=snapshot;
      }
    }
    if (current.status === newStatus) {
      if (newStatus === 'approved') {
        await createSaleForApprovedQuote(client, current, user.id);
        if (options.manufacture === true && !(await client.query('SELECT 1 FROM internal_orders WHERE commercial_quote_id=$1 AND status<>\'deleted\'',[id])).rowCount) throw httpError(409,'Venda já confirmada sem produção. Utilize Gerar ordem de produção para recuperar o planejamento.');
      }
      return getCommercialQuote(id, client);
    }
    if (!STATUS_TRANSITIONS[current.status]?.has(newStatus)) {
      throw httpError(409, `Não é permitido alterar o status de ${current.status} para ${newStatus}.`, { code: 'QUOTE_STATUS_TRANSITION_INVALID' });
    }
    if (newStatus === 'sent' || newStatus === 'approved') {
      const paymentTotal = await client.query(
        'SELECT count(*)::int n,COALESCE(SUM(amount), 0)::numeric AS total FROM commercial_quote_payment_methods WHERE commercial_quote_id = $1', [id],
      );
      if (paymentTotal.rows[0].n && decimalToUnits(paymentTotal.rows[0].total, 2, 'payment_total') !== decimalToUnits(current.total, 2, 'total')) {
        throw httpError(409, 'Defina condições de pagamento que fechem o total antes de enviar.', { code: 'QUOTE_PAYMENT_INCOMPLETE' });
      }
    }
    await lockQuoteCatalogVersions(client, { items: (await client.query('SELECT product_catalog_version_id FROM commercial_quote_items WHERE commercial_quote_id=$1', [id])).rows });
    const outsideSop = (await client.query('SELECT COUNT(*)::int total FROM commercial_quote_items WHERE commercial_quote_id=$1 AND is_outside_sop=TRUE', [id])).rows[0].total;
    const timestampColumn = { sent: 'sent_at', approved: 'approved_at', rejected: 'rejected_at', cancelled: 'cancelled_at' }[newStatus];
    const userColumn = { sent: 'sent_by', approved: 'approved_by', rejected: 'rejected_by', cancelled: 'cancelled_by' }[newStatus];
    const assignments = ['status = $1', 'updated_by = $2', 'updated_at = NOW()'];
    if (timestampColumn) assignments.push(`${timestampColumn} = NOW()`, `${userColumn} = $2`);
    const updated = await client.query(
      `UPDATE commercial_quotes SET ${assignments.join(', ')} WHERE id = $3 RETURNING *`, [newStatus, user.id, id],
    );
    const action = newStatus === 'approved' ? 'approved'
      : newStatus === 'rejected' ? 'rejected'
        : newStatus === 'cancelled' ? 'cancelled'
          : newStatus === 'sent' ? 'sent' : 'reopened';
    let sale = null;
    if (newStatus === 'approved') {
      if(options.deliveryReviewed!==true)throw httpError(400,'Confira a modalidade de entrega antes de converter.');
      const delivery=deliveryData(customerDelivery(options.delivery||current.delivery||undefined,current.customer_snapshot));
      await client.query('UPDATE commercial_quotes SET delivery=$2 WHERE id=$1',[id,delivery]);
      updated.rows[0].delivery=delivery;
      if(options.promised_date!==undefined) await client.query('UPDATE commercial_quotes SET promised_date=$1 WHERE id=$2',[productionDate(options.promised_date),id]);
      sale = await createSaleForApprovedQuote(client, {...updated.rows[0],...(saleCustomer?{customer_id:saleCustomer.id,customer_snapshot:saleCustomer,customer_name_snapshot:saleCustomer.name}:{})}, user.id, { immediate: false });
      await carryCredit(client,sale,options,user);
      await recordImmediateSaleReceipts(client, sale, user.id);
      await issueQuoteManufacturing(id, options, user, client);
    }
    await insertHistory(client, id, action, user.id, current.status, newStatus, {
      outside_sop_items: outsideSop,
      special_authorization_required_in_future: outsideSop > 0,
      commercial_sale_id: sale?.id || null,
      sale_number: sale?.sale_number || null,
    });
    await logAudit(client, {
      entityType: 'commercial_quote', entityId: id, action: `status_${newStatus}`,
      previousValue: { status: current.status }, newValue: { status: newStatus }, userId: user.id,
    });
    const quote = await getCommercialQuote(updated.rows[0].id, client);
    if (newStatus === 'sent') {
      await createOfficialQuoteDocument(client, quote, user.id, { forceNewVersion: true });
    }
    return quote;
  });
}

export async function duplicateCommercialQuote(id, user) {
  assertUuid(id);
  return transaction(async (client) => {
    const source = await getCommercialQuote(id, client);
    const quoteDate = new Date().toISOString().slice(0, 10);
    const quoteNumber = await nextQuoteNumber(client, quoteDate);
    const commercialNumber = await nextCommercialNumber(client);
    const durationResult = await client.query(
      `SELECT CASE WHEN valid_until IS NULL THEN NULL ELSE GREATEST(valid_until - quote_date, 0) END AS duration
       FROM commercial_quotes WHERE id = $1`, [id],
    );
    const duration = durationResult.rows[0].duration;
    const validUntilResult = duration === null
      ? { rows: [{ valid_until: null }] }
      : await client.query('SELECT ($1::date + $2::int)::date AS valid_until', [quoteDate, duration]);
    const validUntil = validUntilResult.rows[0].valid_until;
    const result = await client.query(
      `INSERT INTO commercial_quotes (
        quote_number, commercial_number, customer_id, customer_name_snapshot, customer_snapshot, customer_snapshot_version,
        company_snapshot, company_snapshot_version, company_logo_snapshot,
        responsible_user_id, status, quote_date, valid_until, notes, internal_notes,
        items_gross_total, items_discount_total, subtotal, discount_amount, freight_amount, total,
        calculation_version, created_by, updated_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'draft',$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$10,$10)
       RETURNING *`,
      [quoteNumber, commercialNumber, source.customer_id, source.customer_name_snapshot, source.customer_snapshot,
        source.customer_snapshot_version, source.company_snapshot, source.company_snapshot_version,
        source.company_logo_snapshot, user.id, quoteDate, validUntil, source.notes, source.internal_notes,
        source.items_gross_total, source.items_discount_total, source.subtotal, source.discount_amount,
        source.freight_amount, source.total, source.calculation_version],
    );
    const duplicated = result.rows[0];
    if(source.delivery)await client.query('UPDATE commercial_quotes SET delivery=$2 WHERE id=$1',[duplicated.id,source.delivery]);
    await client.query(
      `INSERT INTO commercial_quote_items (
        commercial_quote_id, line_order, item_type, product_id, commercial_product_id, product_code_snapshot,
        product_name_snapshot, measurement_unit_snapshot, description_snapshot,
        commercial_product_code_snapshot,commercial_product_name_snapshot,commercial_description_snapshot,
        quantity, unit_price, gross_subtotal, unit_discount_amount, discount_amount, subtotal,
        product_catalog_id,product_catalog_version_id,reference_price_snapshot,sop_discount_type_snapshot,
        sop_discount_value_snapshot,sop_minimum_price_snapshot,effective_unit_price,is_outside_sop,
        save_product_requested,manufacturing_plan,unit_weight_kg_snapshot
       ) SELECT $1, line_order, item_type, product_id, commercial_product_id, product_code_snapshot,
        product_name_snapshot, measurement_unit_snapshot, description_snapshot,
        commercial_product_code_snapshot,commercial_product_name_snapshot,commercial_description_snapshot,
        quantity, unit_price, gross_subtotal, unit_discount_amount, discount_amount, subtotal,
        product_catalog_id,product_catalog_version_id,reference_price_snapshot,sop_discount_type_snapshot,
        sop_discount_value_snapshot,sop_minimum_price_snapshot,effective_unit_price,is_outside_sop,
        save_product_requested,manufacturing_plan,unit_weight_kg_snapshot
       FROM commercial_quote_items WHERE commercial_quote_id = $2`, [duplicated.id, id],
    );
    for (const method of source.payment_methods) {
      const paymentResult = await client.query(
        `INSERT INTO commercial_quote_payment_methods (
          commercial_quote_id, line_order, method_type, description, calculation_type,
          percentage, amount, installment_count, first_due_date, notes,payment_date,is_dynamic_pix
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
        [duplicated.id, method.line_order, method.method_type, method.description, method.calculation_type,
          method.percentage, method.amount, method.installment_count, method.first_due_date, method.notes,method.payment_date,method.is_dynamic_pix===true],
      );
      for (const installment of method.installments) {
        await client.query(
          `INSERT INTO commercial_quote_installments (payment_method_id, installment_number, due_date, amount,bank_account_id,payment_type)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [paymentResult.rows[0].id, installment.installment_number, installment.due_date, installment.amount,installment.bank_account_id,installment.payment_type],
        );
      }
    }
    await insertHistory(client, duplicated.id, 'duplicated', user.id, null, 'draft', {
      source_quote_id: source.id, source_quote_number: source.quote_number,
      source_commercial_number: source.commercial_number, commercial_number: commercialNumber,
    });
    await logAudit(client, {
      entityType: 'commercial_quote', entityId: duplicated.id, action: 'duplicate',
      newValue: { quote_number: quoteNumber, commercial_number: commercialNumber, source_quote_id: source.id }, userId: user.id,
    });
    return getCommercialQuote(duplicated.id, client);
  });
}

export async function searchCommercialQuoteProducts(search = '', user = null, reference = '', relatedOnly = false) {
  const term = cleanText(search, 160, 'q') || '';
  const result = await pool.query(
    `SELECT * FROM (
       SELECT cp.id,cp.id AS commercial_product_id,NULL::uuid AS product_id,'commercial'::text AS origin_type,
        COALESCE(cp.commercial_number::text,NULLIF(cp.commercial_code,'')) AS code,cp.name,cp.measurement_unit_code AS unit,(mu.code IS NOT NULL AND mu.is_active) AS unit_is_valid,
        p.internal_code,p.unit_weight_kg,cp.operational_product_id,cp.commercial_description AS description,
        rl.relationship_type,rl.default_quantity,rc.confirmed_at AS reference_confirmed_at,rc.revision AS reference_confirmation_revision,
        catalog.reference_price,catalog.id AS product_catalog_id,catalog.active_version_id AS product_catalog_version_id,
        catalog.sop_discount_type,catalog.sop_discount_value,version.version_number AS catalog_version_number,
        version.commercial_title AS catalog_title,0 AS origin_order
       FROM commercial_products cp
       LEFT JOIN products p ON p.id=cp.operational_product_id
       LEFT JOIN commercial_reference_links rl ON rl.commercial_product_id=cp.id AND rl.reference_id=$3::uuid
       LEFT JOIN commercial_reference_configurations rc ON rc.commercial_product_id=cp.id
       LEFT JOIN product_catalogs catalog ON catalog.commercial_product_id=cp.id
       LEFT JOIN product_catalog_versions version ON version.id=catalog.active_version_id
       LEFT JOIN measurement_units mu ON mu.code=cp.measurement_unit_code
       WHERE cp.is_active=TRUE
         ${reference ? 'AND '+catalogReferenceCondition(reference) : ''}
         ${relatedOnly ? 'AND rl.reference_id IS NOT NULL' : ''}
         AND ($1='' OR cp.name ILIKE $2 OR COALESCE(cp.commercial_code,'') ILIKE $2 OR cp.commercial_number::text ILIKE $2 OR COALESCE(cp.commercial_description,'') ILIKE $2)
     ) choices
     ORDER BY origin_order,CASE WHEN LOWER(COALESCE(code,''))=LOWER($1) THEN 0 ELSE 1 END,name,id`,
    [term, `%${term}%`,reference&&reference!=='none'?reference:null],
  );
  const canViewSop = user && hasPermission(user, 'commercial.catalog.sop.view');
  return result.rows.map((row) => ({ ...row, reference_selection_token:row.relationship_type?createHash('sha256').update(JSON.stringify([reference,row.commercial_product_id,row.relationship_type,row.default_quantity,row.unit,row.reference_price,row.code,row.name,row.operational_product_id,row.reference_confirmed_at,row.reference_confirmation_revision])).digest('hex'):undefined, catalog_configured: Boolean(row.product_catalog_id),
    sop_minimum_price: canViewSop ? calculateSop(row.reference_price,row.sop_discount_type,row.sop_discount_value)?.minimum_price || null : undefined,
    sop_discount_type: canViewSop ? row.sop_discount_type : undefined,
    sop_discount_value: canViewSop ? row.sop_discount_value : undefined }));
}

export async function validateCommercialReferenceSelection(body,user){
  const reference=String(body.reference_id||'');
  if(reference==='none'||!reference)throw httpError(400,'Selecione o produto de referência exato.');
  catalogReferenceCondition(reference);
  if(!Array.isArray(body.items)||!body.items.length||body.items.length>1000)throw httpError(400,'Seleção de produtos inválida.');
  const rows=await searchCommercialQuoteProducts('',user,reference,true),byId=new Map(rows.map(row=>[row.commercial_product_id,row]));
  const units=(await pool.query('SELECT code,is_fractional,commercial_precision FROM measurement_units WHERE code=ANY($1::text[])',[[...new Set(rows.map(row=>row.unit))]])).rows;
  const byUnit=new Map(units.map(unit=>[unit.code,unit])),seen=new Set(),items=[];
  for(const selected of body.items){
    const row=byId.get(selected.commercial_product_id);
    if(!row||seen.has(row.commercial_product_id)||!selected.reference_selection_token||selected.reference_selection_token!==row.reference_selection_token)
      throw httpError(409,'A seleção contém relacionamentos comerciais ausentes ou alterados. Reabra o modal e selecione os produtos novamente.',{code:'COMMERCIAL_REFERENCE_SELECTION_STALE'});
    if(!row.unit_is_valid||!byUnit.has(row.unit))throw httpError(409,'Regularize a unidade comercial antes de incluir '+row.name+'.');
    let quantity;try{quantity=normalizeCommercialQuantity(selected.quantity,byUnit.get(row.unit));}catch(error){throw httpError(400,error.message)}
    seen.add(row.commercial_product_id);items.push({...row,quantity});
  }
  return {items};
}

export function concealQuoteSop(quote, user) {
  const { company_logo_snapshot: _companyLogo, ...publicQuote } = quote;
  if (hasPermission(user, 'commercial.catalog.sop.view')) return publicQuote;
  return { ...publicQuote, items: (quote.items || []).map(({ sop_discount_type_snapshot: _type, sop_discount_value_snapshot: _value, sop_minimum_price_snapshot: _minimum, is_outside_sop: _outside, ...item }) => item) };
}

export async function searchCommercialQuoteCustomers(queryParams = {}) {
  const result = await listCustomers({ search: queryParams.q || '', status: 'active', page: 1, limit: 20 });
  return result.items;
}

export const commercialQuoteInternals = {
  buildPaymentMethods,
  distributeInstallments,
  nextCommercialNumber,
  nextQuoteNumber,
};
