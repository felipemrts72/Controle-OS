SET LOCAL lock_timeout='5s';
CREATE TABLE sale_ledger_start(singleton boolean PRIMARY KEY CHECK(singleton), started_at timestamptz NOT NULL);
INSERT INTO sale_ledger_start VALUES(true,now());
CREATE TABLE sale_receipts(
 id uuid PRIMARY KEY, sale_id uuid NOT NULL REFERENCES commercial_sales, amount numeric(14,2) NOT NULL CHECK(amount>0),
 received_on date NOT NULL, method text NOT NULL, note text NOT NULL DEFAULT '', actor uuid NOT NULL REFERENCES users,
 created_at timestamptz NOT NULL DEFAULT now(), reversed_at timestamptz, reversed_by uuid REFERENCES users, reason text,
 request jsonb NOT NULL
);
CREATE INDEX sale_receipts_sale ON sale_receipts(sale_id,created_at);
CREATE TABLE sale_allocations(receipt_id uuid NOT NULL REFERENCES sale_receipts, installment text NOT NULL, amount numeric(14,2) NOT NULL CHECK(amount>0), PRIMARY KEY(receipt_id,installment));
CREATE TABLE sale_documents(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),sale_id uuid NOT NULL REFERENCES commercial_sales,
 receipt_id uuid REFERENCES sale_receipts, financial boolean NOT NULL, name text NOT NULL,mime text NOT NULL, sha256 char(64) NOT NULL, actor uuid NOT NULL REFERENCES users,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX sale_documents_sale ON sale_documents(sale_id,created_at);
CREATE TABLE sale_notes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),sale_id uuid NOT NULL REFERENCES commercial_sales, body text NOT NULL,actor uuid NOT NULL REFERENCES users,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX sale_notes_sale ON sale_notes(sale_id,created_at);
INSERT INTO permissions(code,name,description,group_name) VALUES
 ('commercial.sales.finance','Consultar financeiro de vendas','Consultar valores, saldos e comprovantes da venda','Comercial'),
 ('commercial.sales.receive','Registrar recebimentos','Registrar recebimentos em vendas confirmadas','Comercial'),
 ('commercial.sales.reverse','Estornar recebimentos','Corrigir recebimentos com justificativa','Comercial'),
 ('commercial.sales.edit','Anotar vendas','Adicionar observações internas','Comercial'),
 ('commercial.sales.attach','Anexar documentos de vendas','Incluir documentos privados em vendas','Comercial')
 ON CONFLICT(code) DO NOTHING;
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.slug='admin' AND p.code IN ('commercial.sales.finance','commercial.sales.receive','commercial.sales.reverse','commercial.sales.edit','commercial.sales.attach') ON CONFLICT DO NOTHING;

CREATE INDEX sale_approval_local_date ON commercial_sales(((approved_at AT TIME ZONE 'America/Cuiaba')::date),id);
CREATE VIEW sale_installments AS
 SELECT s.id sale_id,COALESCE(i->>'id',m->>'id','cash') installment,
 COALESCE(m->>'description','À vista') description,(i->>'installment_number')::int number,
 COALESCE((i->>'amount')::numeric,(m->>'amount')::numeric,s.total) amount,
 CASE WHEN m IS NULL THEN (s.approved_at AT TIME ZONE 'America/Cuiaba')::date
 ELSE COALESCE(left(i->>'due_date',10),left(m->>'first_due_date',10))::date END due,
 m->>'method_type' method,m->>'percentage' percentage,m->>'notes' notes
 FROM commercial_sales s LEFT JOIN LATERAL jsonb_array_elements(s.payment_methods_snapshot) m ON true
 LEFT JOIN LATERAL jsonb_array_elements(m->'installments') i ON true;

CREATE VIEW sale_hub AS
 SELECT b.*,CASE WHEN NOT tracked THEN 'Sem histórico financeiro' WHEN balance=0 THEN 'Recebido integralmente' WHEN received>0 THEN 'Parcialmente recebido' ELSE 'A receber' END financial,
 (tracked AND next_due<(now() AT TIME ZONE 'America/Cuiaba')::date AND balance>0) overdue,
 CASE WHEN order_id IS NULL THEN CASE WHEN manufacturing_enabled THEN 'Aguardando geração' ELSE 'Sem fabricação' END WHEN tasks>0 AND tasks=done THEN 'Fabricação concluída' WHEN order_status='deleted' THEN 'Ordem excluída' ELSE 'Em fabricação' END production,
 CASE WHEN volumes>0 AND shipped=volumes THEN 'Expedido' WHEN shipped>0 THEN 'Parcialmente expedido' WHEN order_status='ready_for_label' OR (tasks>0 AND tasks=done) OR prepared>0 THEN 'Aguardando expedição' WHEN order_id IS NOT NULL THEN 'Aguardando fabricação' ELSE 'Sem registro' END shipping
 FROM (SELECT s.id,s.sale_number,s.commercial_quote_id,s.commercial_number,s.customer_name_snapshot,s.approved_at,s.status,s.total,q.manufacturing_enabled,
 u.name responsible,q.responsible_user_id,o.id order_id,o.sale_number order_number,o.status order_status,
 CASE WHEN o.id IS NULL THEN q.promised_date ELSE o.promised_date END promised_date,
 p.tasks,p.done,p.released,p.blocked,v.volumes,v.prepared,v.shipped,
 s.created_at>=(SELECT started_at FROM sale_ledger_start) OR r.entries>0 tracked, r.received,s.total-r.received balance,
 (SELECT min(i.due) FROM sale_installments i WHERE i.sale_id=s.id AND i.amount>COALESCE((SELECT SUM(a.amount) FROM sale_allocations a JOIN sale_receipts sr ON sr.id=a.receipt_id WHERE sr.sale_id=s.id AND sr.reversed_at IS NULL AND a.installment=i.installment),0)) next_due
 FROM commercial_sales s JOIN commercial_quotes q ON q.id=s.commercial_quote_id LEFT JOIN users u ON u.id=q.responsible_user_id
 LEFT JOIN internal_orders o ON o.commercial_sale_id=s.id
 CROSS JOIN LATERAL (SELECT count(*)::int tasks,count(*) FILTER(WHERE t.status='ready')::int done,count(*) FILTER(WHERE t.status<>'ready' AND t.is_released)::int released,count(*) FILTER(WHERE t.status<>'ready' AND NOT t.is_released)::int blocked FROM internal_tasks t JOIN sold_items si ON si.id=t.sold_item_id WHERE si.internal_order_id=o.id) p
 CROSS JOIN LATERAL (SELECT count(*)::int volumes,count(*) FILTER(WHERE v.label_status IN ('label_generated','ready_without_label','shipped'))::int prepared,count(*) FILTER(WHERE v.label_status='shipped')::int shipped FROM shipment_volumes v JOIN sold_items si ON si.id=v.sold_item_id WHERE si.internal_order_id=o.id) v
 CROSS JOIN LATERAL (SELECT count(*) entries,COALESCE(sum(amount) FILTER(WHERE reversed_at IS NULL),0) received FROM sale_receipts WHERE sale_id=s.id) r) b;
