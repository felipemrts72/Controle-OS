SET LOCAL lock_timeout='5s';

ALTER TABLE commercial_quotes ADD COLUMN IF NOT EXISTS internal_pdv boolean NOT NULL DEFAULT false;
ALTER TABLE commercial_quotes ADD COLUMN IF NOT EXISTS pdv_request_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS commercial_quotes_pdv_request_unique ON commercial_quotes(pdv_request_id) WHERE pdv_request_id IS NOT NULL;
ALTER TABLE commercial_sales ADD COLUMN IF NOT EXISTS origin text NOT NULL DEFAULT 'quote' CHECK (origin IN ('quote','pdv'));
CREATE INDEX IF NOT EXISTS commercial_sales_origin_created ON commercial_sales(origin,created_at DESC);
CREATE TABLE IF NOT EXISTS finance_asaas_customer_links(
 integration_id uuid NOT NULL REFERENCES finance_integrations(id),
 customer_id uuid NOT NULL REFERENCES customers(id),
 external_id text NOT NULL,
 linked_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(integration_id,customer_id),
 UNIQUE(integration_id,external_id)
);
ALTER TABLE finance_bank_events ADD COLUMN IF NOT EXISTS disposition text;

INSERT INTO permissions(code,name,description,group_name)
VALUES ('commercial.sales.create','Criar vendas diretas','Permite concluir vendas pelo PDV sem acesso administrativo a orçamentos.','Comercial')
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r JOIN permissions p ON p.code='commercial.sales.create' WHERE r.slug='admin'
ON CONFLICT DO NOTHING;
