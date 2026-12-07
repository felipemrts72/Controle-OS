SET LOCAL lock_timeout='5s';

ALTER TABLE finance_payables
 ADD COLUMN beneficiary_name varchar(180),
 ADD COLUMN invoice_number varchar(60),
 ADD COLUMN pix_key_type varchar(30),
 ADD COLUMN pix_key varchar(180),
 ADD COLUMN pix_beneficiary varchar(180),
 ADD COLUMN pix_institution varchar(180),
 ADD COLUMN pix_copy_paste text,
 ADD COLUMN group_id uuid,
 ADD COLUMN recurrence_id uuid,
 ADD COLUMN occurrence_on date,
 ADD COLUMN amount_confirmed boolean NOT NULL DEFAULT true;

CREATE TABLE finance_recurrences (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 description varchar(250) NOT NULL,
 supplier_id uuid REFERENCES suppliers(id),
 beneficiary_name varchar(180),
 category_id uuid REFERENCES finance_categories(id),
 responsible uuid NOT NULL REFERENCES users(id),
 amount numeric(14,2) NOT NULL CHECK(amount>0),
 amount_confirmed boolean NOT NULL DEFAULT true,
 method varchar(40),
 pix_key_type varchar(30), pix_key varchar(180),
 pix_beneficiary varchar(180), pix_institution varchar(180),
 frequency varchar(20) NOT NULL CHECK(frequency IN ('weekly','fortnightly','monthly','yearly','custom')),
 interval_days integer CHECK(interval_days BETWEEN 1 AND 365),
 starts date NOT NULL, due_day integer CHECK(due_day BETWEEN 1 AND 31),
 last_day boolean NOT NULL DEFAULT false,
 ends date, occurrence_limit integer CHECK(occurrence_limit BETWEEN 1 AND 120),
 business_day varchar(10) NOT NULL DEFAULT 'none' CHECK(business_day IN ('none','previous','next')),
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE finance_payables ADD CONSTRAINT finance_payable_recurrence_fk FOREIGN KEY(recurrence_id) REFERENCES finance_recurrences(id);
CREATE UNIQUE INDEX finance_recurrence_occurrence ON finance_payables(recurrence_id,occurrence_on) WHERE recurrence_id IS NOT NULL;
CREATE INDEX finance_payable_group ON finance_payables(group_id) WHERE group_id IS NOT NULL;

DROP VIEW finance_payable_balances;
CREATE VIEW finance_payable_balances AS
 SELECT p.*,coalesce(v.paid,0) settled,p.amount-coalesce(v.paid,0) balance,
 CASE WHEN p.cancelled_at IS NOT NULL THEN 'Cancelado'
 WHEN NOT p.amount_confirmed THEN 'Prevista'
 WHEN coalesce(v.paid,0)>=p.amount THEN 'Pago'
 WHEN p.due_on<(now() AT TIME ZONE 'America/Cuiaba')::date THEN 'Atrasado'
 WHEN coalesce(v.paid,0)>0 THEN 'Parcialmente pago' ELSE 'Em aberto' END status
 FROM finance_payables p LEFT JOIN LATERAL (
 SELECT sum(principal) paid FROM finance_payments WHERE payable_id=p.id AND reversed_at IS NULL
 ) v ON true;
