SET LOCAL lock_timeout='5s';
ALTER TABLE commercial_quotes ADD COLUMN delivery jsonb;
ALTER TABLE commercial_sales ADD COLUMN delivery jsonb;
ALTER TABLE internal_orders DROP CONSTRAINT internal_orders_delivery_type_check,
 ADD CHECK(delivery_type IN ('a_definir','retirada','transportadora','frota_propria'));
CREATE TABLE sale_fulfillments (
 id uuid PRIMARY KEY, item_id uuid NOT NULL REFERENCES commercial_sale_items,
 kind text NOT NULL CHECK(kind IN ('ready','pickup','dispatch')), quantity numeric(18,6) NOT NULL CHECK(quantity>0),
 occurred_at timestamptz NOT NULL, actor uuid NOT NULL REFERENCES users, recipient text, notes text,
 created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX sale_fulfillment_item ON sale_fulfillments(item_id,kind);
CREATE VIEW sale_delivery_lines AS
 SELECT s.id sale_id,s.sale_number,s.delivery,coalesce(s.delivery->>'mode','a_definir') mode,
 coalesce(nullif(s.customer_name_snapshot,'Cliente não identificado'),nullif(c.name,'Cliente não identificado'),nullif(q.customer_name_snapshot,'Cliente não identificado'),s.delivery->>'customer','Cliente não identificado') customer,
 i.id item_id,i.product_name_snapshot product,i.quantity,i.measurement_unit_snapshot unit,
 o.sale_number order_number,coalesce(o.promised_date,q.promised_date) promised_date,
 EXISTS(SELECT 1 FROM internal_tasks t WHERE t.sold_item_id=si.id AND t.status<>'ready') OR
 (o.id IS NULL AND q.manufacturing_enabled AND q.manufacturing_choice IS DISTINCT FROM false) AS manufacturing_pending,
 coalesce(f.ready,0) ready,coalesce(f.picked,0) picked,coalesce(f.sent,0) sent,
 v.volumes,v.shipped
 FROM commercial_sales s JOIN commercial_quotes q ON q.id=s.commercial_quote_id
 JOIN commercial_sale_items i ON i.commercial_sale_id=s.id
 LEFT JOIN customers c ON c.id=coalesce(s.customer_id,q.customer_id)
 LEFT JOIN internal_orders o ON o.commercial_sale_id=s.id AND o.status<>'deleted'
 LEFT JOIN sold_items si ON si.internal_order_id=o.id AND si.commercial_sale_item_id=i.id
 LEFT JOIN LATERAL (SELECT sum(quantity) FILTER(WHERE kind='ready') ready,sum(quantity) FILTER(WHERE kind='pickup') picked,sum(quantity) FILTER(WHERE kind='dispatch') sent FROM sale_fulfillments WHERE item_id=i.id) f ON true
 LEFT JOIN LATERAL (SELECT count(*) volumes,count(*) FILTER(WHERE label_status='shipped') shipped FROM shipment_volumes WHERE sold_item_id=si.id) v ON true
 WHERE s.status='confirmed';
CREATE FUNCTION protect_sale_delivery_volume() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE mode text;
BEGIN
 SELECT coalesce(s.delivery->>'mode','a_definir') INTO mode FROM sold_items i JOIN internal_orders o ON o.id=i.internal_order_id JOIN commercial_sales s ON s.id=o.commercial_sale_id WHERE i.id=NEW.sold_item_id;
 IF mode IN ('retirada','a_definir') AND (NEW.shipment_code IS DISTINCT FROM OLD.shipment_code OR (NEW.label_status IS DISTINCT FROM OLD.label_status AND NEW.label_status IN ('label_generated','ready_without_label','shipped'))) THEN
 RAISE EXCEPTION 'Confira a modalidade de entrega na venda antes de preparar o envio.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protect_sale_delivery_volume BEFORE UPDATE OF label_status,shipment_code ON shipment_volumes FOR EACH ROW EXECUTE FUNCTION protect_sale_delivery_volume();

ALTER VIEW sale_hub RENAME TO sale_hub_before_delivery;
DO $$
DECLARE cols text;
BEGIN
 SELECT string_agg(CASE WHEN attname='shipping' THEN
 'CASE WHEN d.mode=''retirada'' AND d.complete THEN ''Retirado'' WHEN d.mode=''retirada'' AND d.partial THEN ''Retirada parcial'' WHEN d.mode=''retirada'' AND d.ready THEN ''Aguardando retirada'' WHEN d.mode=''retirada'' THEN ''Aguardando preparação'' WHEN d.dispatched AND d.complete THEN ''Expedido'' WHEN d.dispatched THEN ''Parcialmente expedido'' WHEN d.mode=''a_definir'' AND b.shipped=0 THEN ''A definir'' ELSE b.shipping END AS shipping'
 ELSE 'b.'||quote_ident(attname) END,',' ORDER BY attnum) INTO cols FROM pg_attribute WHERE attrelid='sale_hub_before_delivery'::regclass AND attnum>0 AND NOT attisdropped;
 EXECUTE 'CREATE VIEW sale_hub AS SELECT '||cols||' FROM sale_hub_before_delivery b LEFT JOIN LATERAL (SELECT max(mode) mode,bool_and(picked+sent>=quantity OR (volumes>0 AND shipped=volumes)) complete,bool_or(picked>0) partial,bool_or(ready>picked) ready,bool_or(sent>0) dispatched FROM sale_delivery_lines WHERE sale_id=b.id) d ON true';
END $$;

CREATE FUNCTION shipping_customer_name(sale uuid, order_name text) RETURNS text LANGUAGE sql STABLE AS $$
 SELECT coalesce(nullif(order_name,'Cliente não identificado'),(SELECT coalesce(nullif(s.customer_name_snapshot,'Cliente não identificado'),nullif(c.name,'Cliente não identificado'),nullif(q.customer_name_snapshot,'Cliente não identificado'),s.delivery->>'customer') FROM commercial_sales s JOIN commercial_quotes q ON q.id=s.commercial_quote_id LEFT JOIN customers c ON c.id=coalesce(s.customer_id,q.customer_id) WHERE s.id=sale),order_name)
$$;
