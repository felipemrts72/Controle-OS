BEGIN;

ALTER TABLE measurement_units
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS commercial_precision SMALLINT NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS industrial_precision SMALLINT NOT NULL DEFAULT 6,
  ADD COLUMN IF NOT EXISTS is_fractional BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE measurement_units
  ADD CONSTRAINT measurement_units_commercial_precision_check CHECK (commercial_precision BETWEEN 0 AND 3),
  ADD CONSTRAINT measurement_units_industrial_precision_check CHECK (industrial_precision BETWEEN 0 AND 6);

UPDATE measurement_units SET commercial_precision=0,is_fractional=FALSE
WHERE code IN ('UN','PC','JG','KIT','PAR','CX','PCT','BARRA','CHAPA','ROLO','CONJ');
UPDATE measurement_units SET commercial_precision=2,is_fractional=TRUE
WHERE code NOT IN ('UN','PC','JG','KIT','PAR','CX','PCT','BARRA','CHAPA','ROLO','CONJ');

INSERT INTO measurement_units(code,name,symbol,aliases,sort_order,commercial_precision,industrial_precision,is_fractional) VALUES
 ('CJ','Conjunto','cj',ARRAY['cj'],220,0,6,FALSE),
 ('BR','Barra','br',ARRAY['br'],230,0,6,FALSE),
 ('CH','Chapa','ch',ARRAY['ch'],240,0,6,FALSE),
 ('SV','Serviço','sv',ARRAY['sv','serviço','servico'],250,0,6,FALSE),
 ('H','Hora','h',ARRAY['h','hora','horas'],260,2,6,TRUE)
ON CONFLICT (code) DO NOTHING;

ALTER TABLE measurement_units ADD CONSTRAINT measurement_units_indivisible_precision_check
 CHECK (is_fractional OR commercial_precision=0);

-- Existing CONJ/BARRA/CHAPA values retain their codes; aliases are not rewritten.
CREATE TABLE IF NOT EXISTS measurement_unit_change_audit (
 id BIGSERIAL PRIMARY KEY,
 unit_code VARCHAR(20) NOT NULL,
 actor_id UUID REFERENCES users(id),
 action VARCHAR(30) NOT NULL,
 before_value JSONB,
 after_value JSONB,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMIT;
