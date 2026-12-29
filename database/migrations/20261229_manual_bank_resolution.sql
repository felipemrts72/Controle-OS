BEGIN;
ALTER TABLE finance_charges ADD COLUMN manual_resolution jsonb;
-- A later real payment on an older, resolved attempt must remain visible even if
-- the administrator has explicitly issued a replacement for the installment.
DROP INDEX finance_active_charge;
CREATE UNIQUE INDEX finance_active_charge ON finance_charges(sale_id,installment)
 WHERE status<>'cancelled' AND (manual_resolution IS NULL OR status<>'review');
COMMENT ON COLUMN finance_charges.manual_resolution IS 'Administrative declaration, never an API cancellation or payment confirmation. Original bank identifiers and history remain intact.';
INSERT INTO permissions(code,name,description,group_name) VALUES
 ('finance.charges.resolve_manual','Resolver conferências bancárias manualmente','Resolver excepcionalmente emissões incertas após conferência direta na instituição financeira.','Financeiro')
ON CONFLICT(code) DO NOTHING;
INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE r.slug='admin' AND p.code='finance.charges.resolve_manual'
ON CONFLICT DO NOTHING;
COMMIT;
