BEGIN;
INSERT INTO permissions(code,name,group_name) VALUES('commercial.sales.charges.issue','Emitir cobranças novas vinculadas às próprias vendas','Comercial') ON CONFLICT(code) DO NOTHING;
INSERT INTO role_permissions(role_id,permission_id)
SELECT DISTINCT rp.role_id,p.id FROM role_permissions rp JOIN permissions existing ON existing.id=rp.permission_id CROSS JOIN permissions p
WHERE existing.code IN ('commercial.sales.create','commercial.quotes.approve') AND p.code='commercial.sales.charges.issue' ON CONFLICT DO NOTHING;
-- Administrators with an assigned role must not depend on the root username.
INSERT INTO permissions(code,name,group_name) VALUES('commercial.sales.cancel','Cancelar vendas','Comercial') ON CONFLICT(code) DO NOTHING;
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.slug='admin' AND p.code='commercial.sales.cancel' ON CONFLICT DO NOTHING;
ALTER TABLE commercial_quote_payment_methods ADD COLUMN payment_date date;
ALTER TABLE commercial_quote_payment_methods ADD COLUMN is_dynamic_pix boolean NOT NULL DEFAULT false;
ALTER TABLE finance_charges ADD COLUMN pix_expires_at timestamptz;
ALTER TABLE finance_charges ADD COLUMN pix_expired_at timestamptz;
ALTER TABLE finance_charges ADD COLUMN replaces_charge_id uuid REFERENCES finance_charges(id);
CREATE UNIQUE INDEX finance_pix_replacement_once ON finance_charges(replaces_charge_id) WHERE replaces_charge_id IS NOT NULL;
CREATE INDEX finance_pix_counter_queue ON finance_charges(next_attempt,pix_expires_at) WHERE pix_expires_at IS NOT NULL AND status IN ('queued','issued','uncertain','failed','processing','cancel_pending','confirmed');
COMMIT;
