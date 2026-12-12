SET LOCAL lock_timeout='5s';

ALTER TABLE products ADD COLUMN IF NOT EXISTS unit_weight_kg numeric(12,3)
  CHECK (unit_weight_kg >= 0);
ALTER TABLE commercial_quote_items ADD COLUMN IF NOT EXISTS unit_weight_kg_snapshot numeric(12,3) CHECK (unit_weight_kg_snapshot >= 0);
ALTER TABLE commercial_sale_items ADD COLUMN IF NOT EXISTS unit_weight_kg_snapshot numeric(12,3) CHECK (unit_weight_kg_snapshot >= 0);
COMMENT ON COLUMN products.unit_weight_kg IS 'Peso físico unitário em kg; nulo significa desconhecido. Não substitui o peso padrão de volumes de expedição.';

CREATE TABLE IF NOT EXISTS carriers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(180) NOT NULL,
  trade_name varchar(180),
  tax_id varchar(14),
  phone varchar(20),
  whatsapp varchar(20),
  email varchar(180),
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id),
  updated_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS carriers_name_normalized_unique ON carriers(lower(btrim(name)));
CREATE UNIQUE INDEX IF NOT EXISTS carriers_tax_unique ON carriers(tax_id) WHERE tax_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS carriers_search_name ON carriers(lower(name));
