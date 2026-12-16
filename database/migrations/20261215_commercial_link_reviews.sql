BEGIN;
CREATE TABLE commercial_product_link_reviews (
 commercial_product_id UUID PRIMARY KEY REFERENCES commercial_products(id),
 decision TEXT NOT NULL CHECK(decision IN ('reviewed','no_operational_required','deferred')),
 notes TEXT,
 reviewed_by UUID NOT NULL REFERENCES users(id),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
COMMIT;
