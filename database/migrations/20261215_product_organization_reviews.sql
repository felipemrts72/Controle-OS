BEGIN;
ALTER TABLE product_duplicate_reviews
 ADD COLUMN IF NOT EXISTS group_key TEXT,
 ADD COLUMN IF NOT EXISTS fingerprint TEXT,
 ADD COLUMN IF NOT EXISTS candidate_id UUID REFERENCES products(id),
 ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
UPDATE product_duplicate_reviews SET group_key=array_to_string(product_ids,':'),candidate_id=primary_product_id WHERE group_key IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS product_duplicate_reviews_key_uq ON product_duplicate_reviews(group_key);
COMMIT;
