BEGIN;
ALTER TABLE employees ADD COLUMN termination_date date;
ALTER TABLE employees ADD CONSTRAINT employee_termination_after_admission CHECK(termination_date IS NULL OR admission_date IS NULL OR termination_date>=admission_date);
INSERT INTO permissions(code,name,group_name) VALUES
('employees.incomplete.save','Permitir salvar cadastro de funcionário incompleto','Administrativo'),
('employees.indicators.view','Visualizar indicadores de funcionários','Administrativo') ON CONFLICT(code) DO NOTHING;
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.slug='admin' AND p.code IN ('employees.incomplete.save','employees.indicators.view') ON CONFLICT DO NOTHING;
ALTER TABLE finance_asaas_preferences ADD COLUMN anonymous_pix_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE finance_asaas_preferences ADD COLUMN anonymous_pix_key text;
ALTER TABLE finance_charges ADD COLUMN pix_qr_code_id text;
ALTER TABLE finance_charges ADD COLUMN anonymous_pix boolean NOT NULL DEFAULT false;
ALTER TABLE finance_charges ADD COLUMN pix_invalidated_at timestamptz;
CREATE UNIQUE INDEX finance_static_pix_identity ON finance_charges(integration_id,pix_qr_code_id) WHERE pix_qr_code_id IS NOT NULL;
COMMIT;
