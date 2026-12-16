BEGIN;
CREATE TABLE product_merge_ledger (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 primary_product_id UUID NOT NULL,
 secondary_product_ids UUID[] NOT NULL,
 before_state JSONB NOT NULL,
 after_state JSONB NOT NULL,
 performed_by UUID NOT NULL REFERENCES users(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 recovered_by UUID REFERENCES users(id),
 recovered_at TIMESTAMPTZ
);
COMMIT;
