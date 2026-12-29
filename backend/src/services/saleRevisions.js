import {requiresIdentifiedCustomer} from '../../../shared/commercialCustomerRequirement.js';
import {paymentSchedule} from '../../../shared/paymentSchedule.js';
import { commercialBankOptions, chooseCommercialBank } from './commercialBankService.js';
import { randomUUID, createHash } from 'node:crypto';
import { query, transaction } from '../database/pool.js';
import { can, check, uuid, installments, methods } from './saleHub.js';
import { validDate, localDay } from '../../../shared/calendar.js';
import { cancelCharge, processCharge } from './financeCharges.js';
import { recordImmediateSaleReceipts } from './immediateSaleReceipts.js';
const cents = (n) => Math.round(Number(n) * 100);
const money = (n) => (n / 100).toFixed(2);
const amount = (n) => {
  check(
    /^\d{1,12}(\.\d{1,2})?$/.test(String(n)) && cents(n) > 0,
    'Informe um valor positivo, com até duas casas decimais.',
  );
  return cents(n);
};
const hash = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const cashDate = () => localDay('America/Cuiaba');
const reason = (b) => {
  check(
    typeof b.reason === 'string' && b.reason.trim().length > 0 && b.reason.length <= 2000,
    'Informe o motivo da alteração.',
  );
  return b.reason.trim();
};
const permit = (u, p) => check(can(u, p), 'Sem permissão para esta ação.', 403);
const audit = (db, id, kind, note, u, before, after, financial = false) =>
  db.query(
    'INSERT INTO sale_changes(sale_id,kind,reason,actor,before_data,after_data,financial) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [id, kind, note, u.id, JSON.stringify(before), JSON.stringify(after), financial],
  );
export async function credit(db, quoteId) {
  const { rows } = await db.query(
    "SELECT r.id,r.amount,r.received_on::text,r.method,r.note,r.sale_id,s.customer_id FROM sale_receipts r JOIN commercial_sales s ON s.id=r.sale_id WHERE s.commercial_quote_id=$1 AND s.status='reverted' AND r.reversed_at IS NULL ORDER BY r.id",
    [quoteId],
  );
  return { rows, total: rows.reduce((n, r) => n + cents(r.amount), 0), token: hash(rows) };
}
async function allocate(db, sale, id, n, slot) {
  const schedule = await installments(db, sale);
  for (const s of schedule) {
    if (slot && slot !== s.installment) continue;
    const take = Math.min(n, cents(s.remaining));
    if (take > 0) {
      await db.query('INSERT INTO sale_allocations VALUES($1,$2,$3)', [id, s.installment, money(take)]);
      n -= take;
    }
    if (!n) break;
  }
  check(!n, 'O valor ultrapassa o saldo da parcela ou da venda.');
}
export async function carryCredit(db, sale, body, u) {
  const previous = (
    await db.query(
      "SELECT id,sale_number FROM commercial_sales WHERE commercial_quote_id=$1 AND status='reverted' ORDER BY created_at DESC LIMIT 1",
      [sale.commercial_quote_id],
    )
  ).rows[0];
  if (previous) {
    const updated = { id: sale.id, orcamento: sale.commercial_quote_id };
    await audit(
      db,
      previous.id,
      'Orçamento aprovado novamente',
      'Nova conversão do orçamento original',
      u,
      previous,
      updated,
    );
    await audit(
      db,
      sale.id,
      'Venda gerada após revisão',
      'Nova conversão do orçamento original',
      u,
      previous,
      updated,
    );
  }
  const c = await credit(db, sale.commercial_quote_id);
  if (!c.rows.length) {
    check(!body.creditToken, 'O crédito mudou. Reabra a confirmação.', 409);
    return;
  }
  permit(u, 'terms');
  permit(u, 'finance');
  check(
    c.token === body.creditToken,
    'Confira e confirme o aproveitamento dos recebimentos da conversão anterior.',
    409,
  );
  check(
    c.rows.every((r) => r.customer_id === sale.customer_id),
    'O crédito pertence a outro cliente. Confira a negociação.',
    409,
  );
  check(
    c.total <= cents(sale.total),
    'O valor recebido supera o novo total. Trate a diferença financeira antes da conversão.',
    409,
  );
  for (const r of c.rows) {
    const old = (
      await db.query('SELECT installment,amount FROM sale_allocations WHERE receipt_id=$1', [r.id])
    ).rows;
    check(
      (
        await db.query(
          'UPDATE sale_receipts SET sale_id=$1 WHERE id=$2 AND reversed_at IS NULL AND sale_id=$3 RETURNING id',
          [sale.id, r.id, r.sale_id],
        )
      ).rowCount,
      'O crédito foi alterado. Reabra a confirmação.',
      409,
    );
    await db.query('DELETE FROM sale_allocations WHERE receipt_id=$1', [r.id]);
    await allocate(db, sale.id, r.id, cents(r.amount));
    await db.query('UPDATE sale_documents SET sale_id=$1 WHERE receipt_id=$2', [sale.id, r.id]);
    for (const id of [r.sale_id, sale.id])
      await audit(
        db,
        id,
        'Recebimento reaproveitado',
        'Nova aprovação confirmada',
        u,
        { ...r, allocations: old },
        { sale: sale.id, receipt: r.id, amount: r.amount },
        true,
      );
  }
}
async function context(db, id, lock = false) {
  const row = async (sql, params = [id]) => (await db.query(sql, params)).rows;
  const [link] = await row('SELECT commercial_quote_id FROM commercial_sales WHERE id=$1');
  check(link, 'Venda não encontrada.', 404);
  const [q] = await row('SELECT * FROM commercial_quotes WHERE id=$1' + (lock ? ' FOR UPDATE' : ''), [
    link.commercial_quote_id,
  ]);
  const [s] = await row('SELECT * FROM commercial_sales WHERE id=$1' + (lock ? ' FOR UPDATE' : ''));
  if (lock)
    await row(
      'SELECT i.id FROM sold_items i JOIN internal_orders o ON o.id=i.internal_order_id WHERE o.commercial_sale_id=$1 ORDER BY i.id FOR UPDATE OF i',
    );
  const [o] = await row(
    'SELECT * FROM internal_orders WHERE commercial_sale_id=$1' + (lock ? ' FOR UPDATE' : ''),
  );
  const tasks = o
    ? await row(
        `SELECT t.id,t.task_name,t.status,t.quantity,t.completed_quantity,t.is_released,t.is_pinned,t.pinned_at,t.completed_at,t.completed_by,EXISTS(SELECT 1 FROM audit_logs a WHERE a.entity_type='internal_task' AND a.entity_id=t.id AND a.action IN ('mark_ready','mark_pending','mark_ready_auto','pin','unpin')) used FROM internal_tasks t JOIN sold_items i ON i.id=t.sold_item_id WHERE i.internal_order_id=$1 ORDER BY t.id ${lock ? 'FOR UPDATE OF t' : ''}`,
        [o.id],
      )
    : [];
  const volumes = o
    ? await row(
        'SELECT v.id,v.label_status,v.shipped_at,v.shipment_code FROM shipment_volumes v JOIN sold_items i ON i.id=v.sold_item_id WHERE i.internal_order_id=$1 ORDER BY v.id ' +
          (lock ? 'FOR UPDATE OF v' : ''),
        [o.id],
      )
    : [];
  const receipts = await row(
    'SELECT id,amount,received_on::text,method,note,reason,reversed_at FROM sale_receipts WHERE sale_id=$1 ORDER BY id',
  );
  const schedule = await installments(db, id);
  const total = receipts.filter((r) => !r.reversed_at).reduce((n, r) => n + cents(r.amount), 0);
  const started = tasks.filter(
    (t) =>
      t.status !== 'pending' ||
      t.is_pinned ||
      t.pinned_at ||
      t.completed_at ||
      t.completed_by ||
      t.used ||
      Number(t.completed_quantity) > 0,
  );
  const shipped = volumes.filter((v) => v.shipped_at || v.label_status === 'shipped');
  const blockers = [];
  if ((await row("SELECT 1 FROM finance_charges WHERE sale_id=$1 AND status NOT IN ('cancelled','received') LIMIT 1")).length) blockers.push('Cancele as cobranças pendentes; pagamentos confirmados pela instituição exigem conferência antes do cancelamento da venda.');
  if((await row('SELECT 1 FROM sale_fulfillments f JOIN commercial_sale_items i ON i.id=f.item_id WHERE i.commercial_sale_id=$1 LIMIT 1')).length)blockers.push('Há preparações, retiradas ou envios registrados na expedição.');
  if (started.length)
    blockers.push(
      started.length +
        ' tarefa(s) com execução ou fixação registrada. Revise as demandas pendentes no planejamento.',
    );
  if (shipped.length || ['shipped', 'partially_shipped'].includes(o?.status))
    blockers.push('Há expedição registrada. Confira os volumes na aba Expedição.');
  if (
    !shipped.length &&
    volumes.some(
      (v) => v.shipment_code || ['label_generated', 'ready_without_label'].includes(v.label_status),
    )
  )
    blockers.push('Há volumes preparados ou etiquetados. Confira a expedição antes de encerrar.');
  return {
    s,
    q,
    o,
    tasks,
    receipts,
    schedule,
    total,
    blockers,
    token: hash([
      s.status,
      s.payment_methods_snapshot,
      s.customer_snapshot,
      s.notes,
      s.customer_reference,
      s.delivery_notes,
      q.updated_at,
      o?.updated_at,
      tasks,
      volumes,
      receipts,
      schedule,
    ]),
  };
}
export async function reviewContext(id, u) {
  return transaction(async (db) => {
    const { s, q, o, tasks, receipts, schedule, total, token, blockers } = await context(db, id);
    const charges = (await db.query("SELECT * FROM finance_charges WHERE sale_id=$1 AND status<>'cancelled' ORDER BY created_at,id", [id])).rows;
    return {
      token,
      blockers,
      charges,
      order: !!o,
      orderActive: !!o && o.status !== 'deleted',
      date: o ? o.promised_date : q.promised_date,
      notes: s.notes || '',
      contact: s.customer_snapshot?.phone || '',
      reference: s.customer_reference || '',
      delivery: s.delivery_notes || '',
      responsible: q.responsible_user_id,
      tasks: can(u, 'orders.view') ? tasks : [],
      ...(can(u, 'finance') ? { receipts, schedule, total: money(total) } : {}),
    };
  });
}
export async function reviseSale(id, op, b, u) {
  const permission = {
    cancel: 'cancel',
    revert: 'revert',
    terms: 'terms',
    receipt: 'correct',
    info: 'edit',
    date: 'edit',
  }[op];
  check(typeof permission === 'string', 'Operação inválida.');
  permit(u, permission);
  if (op === 'cancel' && b.cancelCharges === true) {
    permit(u, 'finance.charges.cancel');
    const charges = await transaction(async db => {
      const c = await context(db, id, true);
      reason(b);
      check(b.confirmed === true && b.token === c.token, 'Reabra e confirme a conferência da venda.', 409);
      check(c.s.status === 'confirmed', 'A venda já foi encerrada.', 409);
      check(!c.total, 'Existem pagamentos recebidos. Solicite regularização financeira autorizada.', 409);
      const operational = c.blockers.filter(message => !message.startsWith('Cancele as cobranças pendentes;'));
      check(!operational.length, operational.join(' '), 409);
      if (c.o && c.o.status !== 'deleted') {
        permit(u, 'orders.delete');
        check(b.closeOrder === true, 'Confirme a retirada da ordem da programação.');
      }
      return (await db.query("SELECT id FROM finance_charges WHERE sale_id=$1 AND status<>'cancelled' ORDER BY created_at,id", [id])).rows;
    });
    // Each confirmed cancellation commits independently so a retry resumes safely.
    for (const charge of charges) {
      await cancelCharge(charge.id, u, reason(b));
      await processCharge(charge.id);
      const current = (await query('SELECT status,failure FROM finance_charges WHERE id=$1', [charge.id])).rows[0];
      check(current?.status === 'cancelled', ['received','confirmed'].includes(current?.status)
        ? 'Pagamento identificado durante o cancelamento. Solicite conferência financeira.'
        : current?.failure || 'Cancelamento bancário ainda não confirmado. A venda continua ativa; tente novamente.', 409);
    }
  }
  return transaction(async (db) => {
    const c = await context(db, id, true),
      { s, q, o } = c;
    if (op === 'revert') check(s.origin !== 'pdv', 'Venda direta não possui orçamento para reversão.', 409);
    check(s.status === 'confirmed', 'A venda já foi encerrada.', 409);
    check(b.token === c.token, 'A venda mudou. Feche e reabra a conferência.', 409);
    if (['cancel', 'revert'].includes(op)) {
      const why = reason(b);
      check(b.confirmed === true, 'Confirme as consequências apresentadas.');
      check(!c.blockers.length, c.blockers.join(' '), 409);
      if (c.total) {
        permit(u, 'finance');
        check(b.keepCredit === true, 'Confirme a preservação dos recebimentos registrados.');
      }
      if (o && o.status !== 'deleted') {
        permit(u, 'orders.delete');
        check(b.closeOrder === true, 'Confirme a retirada da ordem da programação.');
        await db.query(
          "UPDATE internal_orders SET status='deleted',deleted_by=$2,deleted_at=now(),updated_at=now() WHERE id=$1",
          [o.id, u.id],
        );
      }
      const document = (
        await db.query(
          'SELECT id FROM commercial_quote_documents WHERE commercial_quote_id=$1 ORDER BY document_version DESC LIMIT 1',
          [q.id],
        )
      ).rows[0];
      const items = (
        await db.query(
          'SELECT i.id,i.commercial_quote_item_id,q.manufacturing_plan FROM commercial_sale_items i LEFT JOIN commercial_quote_items q ON q.id=i.commercial_quote_item_id WHERE i.commercial_sale_id=$1',
          [id],
        )
      ).rows;
      const status = op === 'cancel' ? 'cancelled' : 'reverted';
      await db.query('UPDATE commercial_sales SET status=$2,closed_snapshot=$3 WHERE id=$1', [
        id,
        status,
        {
          items,
          document: document?.id,
          received: money(c.total),
          promised_date: o ? o.promised_date : q.promised_date,
          responsible: q.responsible_user_id,
          manufacturing: q.manufacturing_enabled,
        },
      ]);
      if (op === 'revert') {
        if (
          (
            await db.query(
              "SELECT 1 FROM sale_changes WHERE sale_id=$1 AND kind='Condições de pagamento renegociadas' LIMIT 1",
              [id],
            )
          ).rowCount
        ) {
          await db.query('DELETE FROM commercial_quote_payment_methods WHERE commercial_quote_id=$1', [q.id]);
          for (const [index, m] of s.payment_methods_snapshot.entries()) {
            const entries = m.installments || [],
              first = entries[0]?.due_date;
            const method = (
              await db.query(
                "INSERT INTO commercial_quote_payment_methods(commercial_quote_id,line_order,method_type,description,calculation_type,amount,installment_count,first_due_date,notes) VALUES($1,$2,$3,$4,'amount',$5,$6,$7,$8) RETURNING id",
                [
                  q.id,
                  index + 1,
                  m.method_type || 'cash',
                  m.description,
                  m.amount,
                  Math.max(1, entries.length),
                  first || null,
                  m.notes || null,
                ],
              )
            ).rows[0];
            for (const [j, i] of entries.entries())
              await db.query(
                'INSERT INTO commercial_quote_installments(payment_method_id,installment_number,amount,due_date,bank_account_id,payment_type) VALUES($1,$2,$3,$4,$5,$6)',
                [method.id, j + 1, i.amount, i.due_date || null,i.bank_account_id||null,i.payment_type||null],
              );
          }
        }
        await db.query('UPDATE commercial_quotes SET notes=$2,customer_snapshot=$3 WHERE id=$1', [
          q.id,
          s.notes,
          s.customer_snapshot,
        ]);
        await db.query(
          "UPDATE commercial_quotes SET status='draft',approved_at=NULL,approved_by=NULL,manufacturing_issued_at=NULL,manufacturing_issued_by=NULL,manufacturing_choice=NULL,promised_date=$2,updated_at=clock_timestamp(),updated_by=$3 WHERE id=$1",
          [q.id, o ? o.promised_date : q.promised_date, u.id],
        );
        await db.query(
          'UPDATE commercial_sale_items SET commercial_quote_item_id=NULL WHERE commercial_sale_id=$1',
          [id],
        );
      }
      await audit(
        db,
        id,
        op === 'cancel' ? 'Venda cancelada' : 'Conversão revertida',
        why,
        u,
        { status: s.status, order: o?.status },
        { status, order: o?.id },
      );
      if (o && o.status !== 'deleted')
        await audit(
          db,
          id,
          'Ordem retirada da programação',
          why,
          u,
          { id: o.id, status: o.status },
          { status: 'deleted' },
        );
      await db.query(
        'INSERT INTO commercial_quote_history(commercial_quote_id,action,previous_status,new_status,details,user_id) VALUES($1,$2,$3,$4,$5,$6)',
        [
          q.id,
          op === 'cancel' ? 'sale_cancelled' : 'sale_reverted',
          q.status,
          op === 'cancel' ? q.status : 'draft',
          { sale_id: id, sale_number: s.sale_number, reason: why },
          u.id,
        ],
      );
      return { quote: q.id, status };
    }
    if (op === 'info') {
      for (const key of ['contact', 'reference', 'notes', 'delivery'])
        check(typeof b[key] === 'string' && b[key].length <= 3000, 'Confira os campos de texto.');
      check(
        !b.responsible ||
          (uuid(b.responsible) &&
            (await db.query('SELECT 1 FROM users WHERE id=$1 AND is_active', [b.responsible])).rowCount),
        'Responsável inválido.',
      );
      await db.query(
        "UPDATE commercial_sales SET notes=$2,customer_reference=$3,delivery_notes=$4,customer_snapshot=jsonb_set(customer_snapshot,'{phone}',to_jsonb($5::text)) WHERE id=$1",
        [id, b.notes, b.reference, b.delivery, b.contact],
      );
      await db.query(
        'UPDATE commercial_quotes SET responsible_user_id=$2,updated_at=clock_timestamp() WHERE id=$1',
        [q.id, b.responsible || null],
      );
      await audit(
        db,
        id,
        'Informações comerciais corrigidas',
        '',
        u,
        {
          contact: s.customer_snapshot?.phone,
          reference: s.customer_reference,
          delivery: s.delivery_notes,
          notes: s.notes,
          responsible: q.responsible_user_id,
        },
        {
          contact: b.contact,
          reference: b.reference,
          delivery: b.delivery,
          notes: b.notes,
          responsible: b.responsible,
        },
      );
    } else if (op === 'date') {
      permit(u, o ? 'orders.edit' : 'commercial.quotes.edit');
      check(validDate(b.date) || (!o && !b.date), 'Informe uma previsão válida.');
      await db.query(
        'UPDATE commercial_quotes SET promised_date=$2,updated_at=clock_timestamp() WHERE id=$1',
        [q.id, b.date || null],
      );
      if (o)
        await db.query('UPDATE internal_orders SET promised_date=$2,updated_at=now() WHERE id=$1', [
          o.id,
          b.date,
        ]);
      await audit(
        db,
        id,
        'Previsão de entrega alterada',
        '',
        u,
        { date: o ? o.promised_date : q.promised_date },
        { date: b.date },
      );
    } else if (op === 'terms') {
      check(!(await db.query("SELECT 1 FROM finance_charges c LEFT JOIN sale_installments i ON i.sale_id=c.sale_id AND i.installment=c.installment WHERE c.sale_id=$1 AND (c.manual_resolution IS NOT NULL AND c.status='review' OR c.status NOT IN ('cancelled') AND i.amount>COALESCE((SELECT sum(a.amount) FROM sale_allocations a JOIN sale_receipts r ON r.id=a.receipt_id WHERE r.sale_id=c.sale_id AND r.reversed_at IS NULL AND a.installment=c.installment),0)) LIMIT 1",[id])).rowCount,'Confira os recebimentos e cancele as cobranças antes de renegociar.',409);
      permit(u, 'finance');
      check(Array.isArray(b.lines) && b.lines.length <= 120, 'Confira as parcelas.');
      const left = cents(s.total) - c.total,
        kept = c.schedule
          .filter((x) => cents(x.amount) > cents(x.remaining))
          .map((x) => ({
            id: randomUUID(),
            description: x.description,
            method_type: x.method,
            ...(x.method==='credit_card'?{installment_count:x.installment_count||1,payment_date:x.due}:{}),
            amount: money(cents(x.amount) - cents(x.remaining)),
            installments: [
              {
                id: x.installment,
                amount: money(cents(x.amount) - cents(x.remaining)),
                installment_number: x.number || 1,
                due_date: x.due,
              },
            ],
          }));
      const lines = b.lines.length
        ? b.lines
        : left
          ? [{ amount: money(left), description: 'À vista', method: 'cash', due: cashDate() }]
          : [];
      check(
        lines.reduce((n, x) => n + amount(x.amount), 0) === left,
        'A distribuição deve fechar exatamente o saldo restante.',
      );
      const bankOptions = lines.some(x=>['bank_slip','pix_dynamic'].includes(x.method)) ? await commercialBankOptions(db) : [];
      const pending = lines.map((x, i) => {
        check(
          (!x.due || validDate(x.due)) &&
            [
              'cash',
              'pix',
              'bank_slip',
              'pix_dynamic',
              'bank_transfer',
              'credit_card',
              'debit_card',
              'check',
              'other',
            ].includes(x.method),
          'Confira vencimento e forma de pagamento.',
        );
        check(
          String(x.notes || '').length <= 2000 && String(x.description || '').length <= 160,
          'Texto da parcela muito longo.',
        );
        check(x.method!=='bank_slip'||validDate(x.due),'Informe o vencimento do boleto.');
        const card=x.method==='credit_card'?paymentSchedule({method_type:'credit_card',payment_date:x.due||cashDate(),installment_count:x.installment_count??1},cents(x.amount),i):null;
        const bank = ['bank_slip','pix_dynamic'].includes(x.method) ? chooseCommercialBank(bankOptions,x.method==='bank_slip'?'BOLETO':'PIX',x.bank_account_id||null,u) : null;
        return {
          id: randomUUID(),
          installment_count:card?.count||1,payment_date:card?.paymentDate||null,
          first_due_date: x.method==='pix_dynamic'?cashDate():x.due||cashDate(),
          is_dynamic_pix: x.method==='pix_dynamic',
          method_type: x.method==='pix_dynamic'?'pix':x.method,
          description: x.description || 'Parcela ' + (i + 1),
          amount: x.amount,
          notes: x.notes || '',
          percentage: Number(((cents(x.amount) * 100) / cents(s.total)).toFixed(4)),
          installments: [
            { id: randomUUID(), amount: x.amount, due_date: x.method==='pix_dynamic'?cashDate():x.due || cashDate(), installment_number: i + 1, bank_account_id: bank?.account_id||null },
          ],
        };
      });
      check(s.customer_id||!pending.some(method=>requiresIdentifiedCustomer(method)),'Selecione um cliente identificado antes de negociar cheques, boletos ou pagamentos futuros.',409);
      const next = [...kept, ...pending];
      await db.query('UPDATE commercial_sales SET payment_methods_snapshot=$2 WHERE id=$1', [
        id,
        JSON.stringify(next),
      ]);
      check(b.confirmImmediate === true, 'Confirme as novas condições e o registro dos pagamentos imediatos de hoje.');
      await recordImmediateSaleReceipts(db, s, u.id, pending);
      await audit(
        db,
        id,
        'Condições de pagamento renegociadas',
        '',
        u,
        s.payment_methods_snapshot,
        next,
        true,
      );
    } else {
      permit(u, 'finance');
      const r = c.receipts.find((x) => x.id === b.receipt && !x.reversed_at);
      check(r, 'Recebimento indisponível.', 409);
      const n = amount(b.amount);
      check(
        validDate(b.date) &&
          b.date <= cashDate() &&
          methods.includes(b.method) &&
          typeof b.note === 'string' &&
          b.note.length <= 2000,
        'Confira data, forma e observação.',
      );
      const why = n !== cents(r.amount) ? reason(b) : String(b.reason || '');
      check(n <= cents(s.total) - c.total + cents(r.amount), 'O valor ultrapassa o saldo da venda.');
      const old = (
        await db.query('SELECT installment,amount FROM sale_allocations WHERE receipt_id=$1', [r.id])
      ).rows;
      if (n !== cents(r.amount) || b.target) {
        check(b.target, 'Escolha a parcela ou confirme a redistribuição.');
        await db.query('DELETE FROM sale_allocations WHERE receipt_id=$1', [r.id]);
        await allocate(db, id, r.id, n, b.target === 'auto' ? null : b.target);
      }
      await db.query('UPDATE sale_receipts SET amount=$2,received_on=$3,method=$4,note=$5 WHERE id=$1', [
        r.id,
        b.amount,
        b.date,
        b.method,
        b.note,
      ]);
      await audit(
        db,
        id,
        'Recebimento corrigido',
        why,
        u,
        { ...r, allocations: old },
        {
          id: r.id,
          amount: b.amount,
          date: b.date,
          method: b.method,
          note: b.note,
          allocations: (
            await db.query('SELECT installment,amount FROM sale_allocations WHERE receipt_id=$1', [r.id])
          ).rows,
        },
        true,
      );
    }
    return { id };
  });
}
