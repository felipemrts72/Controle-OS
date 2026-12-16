BEGIN;
CREATE TABLE IF NOT EXISTS product_duplicate_reviews (
 id BIGSERIAL PRIMARY KEY,
 product_ids UUID[] NOT NULL,
 decision VARCHAR(30) NOT NULL CHECK (decision IN ('distinct','confirmed','deferred')),
 primary_product_id UUID REFERENCES products(id),
 notes TEXT,
 reviewed_by UUID REFERENCES users(id),
 reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS product_duplicate_reviews_group_uq ON product_duplicate_reviews(product_ids);
COMMIT;
