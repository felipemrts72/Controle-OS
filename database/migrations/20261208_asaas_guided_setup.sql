CREATE TABLE finance_asaas_webhooks (
 integration_id uuid PRIMARY KEY REFERENCES finance_integrations(id),
 remote_id text, url text NOT NULL, email text NOT NULL,
 configured_at timestamptz, authenticated_at timestamptz, validated_at timestamptz,
 last_synced_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE finance_asaas_sandbox_customers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), integration_id uuid NOT NULL REFERENCES finance_integrations(id),
 external_id text NOT NULL, name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(integration_id,external_id)
);
CREATE TABLE finance_asaas_sandbox_charges (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), integration_id uuid NOT NULL REFERENCES finance_integrations(id),
 customer_id uuid NOT NULL REFERENCES finance_asaas_sandbox_customers(id),
 external_id text NOT NULL, method text NOT NULL CHECK(method IN ('PIX','BOLETO')),
 status text NOT NULL, value numeric(14,2) NOT NULL, due_on date NOT NULL,
 payment_data jsonb, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(integration_id,external_id)
);
CREATE TABLE finance_asaas_preferences (
 integration_id uuid PRIMARY KEY REFERENCES finance_integrations(id),
 default_boleto_account_id uuid REFERENCES finance_accounts(id),
 default_pix_account_id uuid REFERENCES finance_accounts(id),
 interest jsonb, fine jsonb, discount jsonb,
 notifications_enabled boolean NOT NULL DEFAULT false, due_days integer,
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE finance_integrations ADD COLUMN boleto_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE finance_integrations ADD COLUMN pix_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE finance_integrations ADD COLUMN auto_receipts_enabled boolean NOT NULL DEFAULT false;
