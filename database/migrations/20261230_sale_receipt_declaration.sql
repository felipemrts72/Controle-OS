BEGIN;
ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS sale_receipt_declaration TEXT;
COMMIT;
