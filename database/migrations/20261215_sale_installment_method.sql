BEGIN;
-- Read the explicitly saved method of each installment; amounts and snapshots remain intact.
CREATE OR REPLACE VIEW sale_installments AS
 SELECT s.id sale_id,COALESCE(i->>'id',m->>'id','cash') installment,
 COALESCE(m->>'description','À vista') description,(i->>'installment_number')::int number,
 COALESCE((i->>'amount')::numeric,(m->>'amount')::numeric,s.total) amount,
 CASE WHEN m IS NULL THEN (s.approved_at AT TIME ZONE 'America/Cuiaba')::date
 ELSE COALESCE(left(i->>'due_date',10),left(m->>'first_due_date',10))::date END due,
 COALESCE(NULLIF(i->>'payment_type',''),m->>'method_type') method,
 m->>'percentage' percentage,m->>'notes' notes
 FROM commercial_sales s LEFT JOIN LATERAL jsonb_array_elements(s.payment_methods_snapshot) m ON true
 LEFT JOIN LATERAL jsonb_array_elements(m->'installments') i ON true;
COMMIT;
