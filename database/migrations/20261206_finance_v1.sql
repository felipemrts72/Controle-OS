SET LOCAL lock_timeout='5s';

CREATE TABLE finance_categories (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name varchar(120) NOT NULL UNIQUE,
 active boolean NOT NULL DEFAULT true
);
CREATE TABLE finance_accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name varchar(120) NOT NULL,
 institution varchar(40) NOT NULL,
 beneficiary varchar(180) NOT NULL,
 tax_id varchar(14) NOT NULL,
 agency varchar(30), account_number varchar(40), account_type varchar(40),
 pix_key varchar(180), pix_key_type varchar(20), city varchar(120),
 active boolean NOT NULL DEFAULT true, notes text,
 default_pix boolean NOT NULL DEFAULT false,
 default_boleto boolean NOT NULL DEFAULT false,
 default_manual boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX finance_default_pix ON finance_accounts(default_pix) WHERE default_pix;
CREATE UNIQUE INDEX finance_default_boleto ON finance_accounts(default_boleto) WHERE default_boleto;
CREATE UNIQUE INDEX finance_default_manual ON finance_accounts(default_manual) WHERE default_manual;
ALTER TABLE commercial_quote_installments ADD COLUMN bank_account_id uuid REFERENCES finance_accounts(id);
ALTER TABLE commercial_quote_installments ADD COLUMN payment_type varchar(30);
CREATE TABLE finance_preferences (
 owner_id uuid PRIMARY KEY REFERENCES users(id),
 reminders jsonb NOT NULL DEFAULT '[7200,2880,0]',
 reminder_time time NOT NULL DEFAULT '09:00',
 calendar_enabled boolean NOT NULL DEFAULT true
);

CREATE TABLE finance_invoices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 access_key char(44) NOT NULL,
 recipient_tax_id varchar(14) NOT NULL,
 supplier_id uuid REFERENCES suppliers(id),
 document jsonb NOT NULL,
 original_xml bytea NOT NULL,
 sha256 char(64) NOT NULL,
 status text NOT NULL DEFAULT 'review' CHECK(status IN ('review','confirmed','without_obligation')),
 justification text,
 actor uuid NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 confirmed_at timestamptz,
 UNIQUE(recipient_tax_id,access_key)
);
CREATE TABLE finance_payables (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 supplier_id uuid REFERENCES suppliers(id),
 invoice_id uuid REFERENCES finance_invoices(id),
 description varchar(250) NOT NULL,
 installment varchar(40), issued_on date, due_on date,
 amount numeric(14,2) NOT NULL CHECK(amount>0),
 method varchar(40), barcode varchar(60), notes text,
 category_id uuid REFERENCES finance_categories(id),
 responsible uuid NOT NULL REFERENCES users(id),
 calendar_enabled boolean NOT NULL DEFAULT true,
 calendar_series_id uuid REFERENCES calendar_series(id),
 reminders jsonb NOT NULL DEFAULT '[7200,2880,0]',
 reminder_time time NOT NULL DEFAULT '09:00',
 cancelled_at timestamptz, cancelled_by uuid REFERENCES users(id), cancel_reason text,
 version integer NOT NULL DEFAULT 1,
 actor uuid NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(invoice_id,installment)
);
CREATE INDEX finance_payables_due ON finance_payables(due_on,id) WHERE cancelled_at IS NULL;
CREATE TABLE finance_payments (
 id uuid PRIMARY KEY,
 payable_id uuid NOT NULL REFERENCES finance_payables(id),
 principal numeric(14,2) NOT NULL CHECK(principal>0),
 paid numeric(14,2) NOT NULL CHECK(paid>=0),
 interest numeric(14,2) NOT NULL DEFAULT 0 CHECK(interest>=0),
 fine numeric(14,2) NOT NULL DEFAULT 0 CHECK(fine>=0),
 discount numeric(14,2) NOT NULL DEFAULT 0 CHECK(discount>=0),
 paid_on date NOT NULL, method varchar(40) NOT NULL,
 account_id uuid REFERENCES finance_accounts(id),
 notes text, actor uuid NOT NULL REFERENCES users(id),
 reversed_at timestamptz, reversed_by uuid REFERENCES users(id), reason text,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(paid=principal+interest+fine-discount)
);
CREATE INDEX finance_payments_payable ON finance_payments(payable_id);
CREATE TABLE finance_documents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 payable_id uuid REFERENCES finance_payables(id),
 invoice_id uuid REFERENCES finance_invoices(id),
 payment_id uuid REFERENCES finance_payments(id),
 name varchar(250) NOT NULL, mime varchar(80) NOT NULL,
 content bytea NOT NULL, sha256 char(64) NOT NULL,
 actor uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(payable_id IS NOT NULL OR invoice_id IS NOT NULL)
);
CREATE TABLE finance_audit (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 entity_id uuid NOT NULL, kind text NOT NULL,
 actor uuid NOT NULL REFERENCES users(id),reason text,
 before_data jsonb, after_data jsonb,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX finance_audit_entity ON finance_audit(entity_id,created_at DESC);
CREATE TABLE finance_integrations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account_id uuid NOT NULL REFERENCES finance_accounts(id),
 provider text NOT NULL CHECK(provider IN ('asaas','sicredi','sicoob')),
 environment text NOT NULL DEFAULT 'sandbox' CHECK(environment IN ('sandbox','production')),
 credentials bytea,enabled boolean NOT NULL DEFAULT false,production_authorized boolean NOT NULL DEFAULT false,
 connection_status text NOT NULL DEFAULT 'Não configurada',tested_at timestamptz,
 actor uuid NOT NULL REFERENCES users(id),updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(account_id,provider,environment)
);
CREATE TABLE finance_charges (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),sale_id uuid NOT NULL REFERENCES commercial_sales(id),
 installment text NOT NULL,account_id uuid NOT NULL REFERENCES finance_accounts(id),
 integration_id uuid REFERENCES finance_integrations(id),method text NOT NULL,
 amount numeric(14,2) NOT NULL CHECK(amount>0),due_on date NOT NULL,
 status text NOT NULL DEFAULT 'queued',external_id text,external_status text,payment_data jsonb,
 actor uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),attempted_at timestamptz,
 next_attempt timestamptz NOT NULL DEFAULT now(),failure text,
 UNIQUE(integration_id,external_id)
);
CREATE UNIQUE INDEX finance_active_charge ON finance_charges(sale_id,installment) WHERE status NOT IN ('cancelled');
CREATE INDEX finance_charge_queue ON finance_charges(next_attempt) WHERE status IN ('queued','uncertain','cancel_pending');
CREATE TABLE finance_bank_events (
 integration_id uuid NOT NULL REFERENCES finance_integrations(id),event_id text NOT NULL,
 payload bytea NOT NULL,received_at timestamptz NOT NULL DEFAULT now(),processed_at timestamptz,
 PRIMARY KEY(integration_id,event_id)
);
CREATE VIEW finance_payable_balances AS
 SELECT p.*,coalesce(v.paid,0) settled,p.amount-coalesce(v.paid,0) balance,
 CASE WHEN p.cancelled_at IS NOT NULL THEN 'Cancelado'
 WHEN coalesce(v.paid,0)>=p.amount THEN 'Pago'
 WHEN p.due_on<(now() AT TIME ZONE 'America/Cuiaba')::date THEN 'Atrasado'
 WHEN coalesce(v.paid,0)>0 THEN 'Parcialmente pago' ELSE 'Em aberto' END status
 FROM finance_payables p LEFT JOIN LATERAL (
 SELECT sum(principal) paid FROM finance_payments WHERE payable_id=p.id AND reversed_at IS NULL
 ) v ON true;

INSERT INTO permissions(code,name,group_name) SELECT 'finance.'||key,value,'Financeiro' FROM jsonb_each_text('{"view":"Consultar financeiro","payables.create":"Cadastrar contas a pagar","payables.edit":"Editar obrigações financeiras","payments.register":"Registrar pagamentos","payments.correct":"Corrigir pagamentos","xml.import":"Importar XML de NF-e","receivables.view":"Consultar contas a receber","charges.issue":"Emitir cobranças","charges.cancel":"Cancelar cobranças","accounts.manage":"Configurar contas bancárias","integrations.manage":"Configurar integrações financeiras","documents.view":"Consultar documentos financeiros"}'::jsonb) ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.slug='admin' AND p.code LIKE 'finance.%' ON CONFLICT DO NOTHING;
