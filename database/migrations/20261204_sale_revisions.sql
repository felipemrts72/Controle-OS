SET LOCAL lock_timeout='5s';
ALTER TABLE commercial_sales DROP CONSTRAINT commercial_sales_status_check,
 ADD CHECK(status IN ('confirmed','cancelled','reverted')),
 DROP CONSTRAINT commercial_sales_commercial_quote_id_key,
 ADD COLUMN closed_snapshot jsonb, ADD COLUMN customer_reference text, ADD COLUMN delivery_notes text;
CREATE UNIQUE INDEX sale_current_conversion ON commercial_sales(commercial_quote_id) WHERE status<>'reverted';
CREATE INDEX sale_quote_revisions ON commercial_sales(commercial_quote_id,created_at);
ALTER TABLE commercial_sale_items ALTER COLUMN commercial_quote_item_id DROP NOT NULL;
DROP INDEX uq_internal_orders_commercial_quote;
CREATE UNIQUE INDEX uq_internal_orders_commercial_quote ON internal_orders(commercial_quote_id) WHERE commercial_quote_id IS NOT NULL AND status<>'deleted';
CREATE TABLE sale_changes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sale_id uuid NOT NULL REFERENCES commercial_sales,
 kind text NOT NULL, reason text NOT NULL, actor uuid NOT NULL REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(),
 before_data jsonb, after_data jsonb,financial boolean NOT NULL DEFAULT false);
CREATE INDEX sale_changes_chronology ON sale_changes(sale_id,created_at);
INSERT INTO permissions(code,name,description,group_name) VALUES
 ('commercial.sales.cancel','Cancelar vendas','Cancelar negociações confirmadas','Comercial'),
 ('commercial.sales.revert','Reverter conversão','Reabrir o orçamento original','Comercial'),
 ('commercial.sales.terms','Renegociar condições','Editar condições e parcelas de vendas','Comercial'),
 ('commercial.sales.correct','Corrigir recebimentos','Corrigir lançamentos financeiros','Comercial')
 ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.slug='admin' AND p.code IN ('commercial.sales.cancel','commercial.sales.revert','commercial.sales.terms','commercial.sales.correct') ON CONFLICT DO NOTHING;

CREATE OR REPLACE VIEW sale_hub AS
 SELECT b.*,CASE WHEN status='reverted' THEN 'Conversão revertida' WHEN status='cancelled' THEN 'Venda cancelada' WHEN NOT tracked THEN 'Sem histórico financeiro' WHEN balance=0 THEN 'Recebido integralmente' WHEN received>0 THEN 'Parcialmente recebido' ELSE 'A receber' END financial,
 (status='confirmed' AND tracked AND next_due<(now() AT TIME ZONE 'America/Cuiaba')::date AND balance>0) overdue,
 CASE WHEN order_id IS NULL THEN CASE WHEN manufacturing_enabled THEN 'Aguardando geração' ELSE 'Sem fabricação' END WHEN tasks>0 AND tasks=done THEN 'Fabricação concluída' WHEN order_status='deleted' THEN 'Ordem excluída' ELSE 'Em fabricação' END production,
 CASE WHEN volumes>0 AND shipped=volumes THEN 'Expedido' WHEN shipped>0 THEN 'Parcialmente expedido' WHEN order_status='ready_for_label' OR (tasks>0 AND tasks=done) OR prepared>0 THEN 'Aguardando expedição' WHEN order_id IS NOT NULL THEN 'Aguardando fabricação' ELSE 'Sem registro' END shipping
 FROM (SELECT s.id,s.sale_number,s.commercial_quote_id,s.commercial_number,s.customer_name_snapshot,s.approved_at,s.status,s.total,COALESCE((s.closed_snapshot->>'manufacturing')::boolean,q.manufacturing_enabled) manufacturing_enabled,
 u.name responsible,u.id responsible_user_id,o.id order_id,o.sale_number order_number,o.status order_status,
 CASE WHEN s.closed_snapshot IS NOT NULL THEN left(s.closed_snapshot->>'promised_date',10)::date WHEN o.id IS NULL THEN q.promised_date ELSE o.promised_date END promised_date,
 p.tasks,p.done,p.released,p.blocked,v.volumes,v.prepared,v.shipped,
 s.created_at>=(SELECT started_at FROM sale_ledger_start) OR r.entries>0 tracked, r.received,s.total-r.received balance,
 (SELECT min(i.due) FROM sale_installments i WHERE i.sale_id=s.id AND i.amount>COALESCE((SELECT SUM(a.amount) FROM sale_allocations a JOIN sale_receipts sr ON sr.id=a.receipt_id WHERE sr.sale_id=s.id AND sr.reversed_at IS NULL AND a.installment=i.installment),0)) next_due
 FROM commercial_sales s JOIN commercial_quotes q ON q.id=s.commercial_quote_id LEFT JOIN users u ON u.id=CASE WHEN s.closed_snapshot IS NULL THEN q.responsible_user_id ELSE (s.closed_snapshot->>'responsible')::uuid END
 LEFT JOIN internal_orders o ON o.commercial_sale_id=s.id
 CROSS JOIN LATERAL (SELECT count(*)::int tasks,count(*) FILTER(WHERE t.status='ready')::int done,count(*) FILTER(WHERE t.status<>'ready' AND t.is_released)::int released,count(*) FILTER(WHERE t.status<>'ready' AND NOT t.is_released)::int blocked FROM internal_tasks t JOIN sold_items si ON si.id=t.sold_item_id WHERE si.internal_order_id=o.id) p
 CROSS JOIN LATERAL (SELECT count(*)::int volumes,count(*) FILTER(WHERE v.label_status IN ('label_generated','ready_without_label','shipped'))::int prepared,count(*) FILTER(WHERE v.label_status='shipped')::int shipped FROM shipment_volumes v JOIN sold_items si ON si.id=v.sold_item_id WHERE si.internal_order_id=o.id) v
 CROSS JOIN LATERAL (SELECT count(*) entries,COALESCE(sum(amount) FILTER(WHERE reversed_at IS NULL),0) received FROM sale_receipts WHERE sale_id=s.id) r) b;

ALTER TABLE sale_documents ADD COLUMN superseded_by uuid REFERENCES sale_documents;

-- A request already open in an operational screen cannot reactivate a retired conversion.
CREATE FUNCTION protect_closed_sale_work() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM sold_items i JOIN internal_orders o ON o.id=i.internal_order_id
   JOIN commercial_sales s ON s.id=o.commercial_sale_id WHERE i.id=NEW.sold_item_id
   AND o.status='deleted' AND s.status IN ('cancelled','reverted')) THEN
   RAISE EXCEPTION 'Ordem arquivada pela revisão comercial.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER sale_archived_task BEFORE UPDATE OF status,completed_quantity,is_pinned ON internal_tasks
 FOR EACH ROW EXECUTE FUNCTION protect_closed_sale_work();
CREATE TRIGGER sale_archived_volume BEFORE UPDATE OF label_status,shipped_at ON shipment_volumes
 FOR EACH ROW EXECUTE FUNCTION protect_closed_sale_work();
CREATE FUNCTION protect_closed_sale_order() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM commercial_sales WHERE id=OLD.commercial_sale_id AND status IN ('cancelled','reverted')) THEN
   RAISE EXCEPTION 'A conversão anterior está encerrada.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER sale_archived_order BEFORE UPDATE OF status ON internal_orders FOR EACH ROW
 WHEN (OLD.status='deleted' AND NEW.status<>'deleted' AND OLD.commercial_sale_id IS NOT NULL)
 EXECUTE FUNCTION protect_closed_sale_order();

ALTER TABLE sale_receipts ADD COLUMN reversal_type text CHECK(reversal_type IN ('error','duplicate','amount','refund','other'));
