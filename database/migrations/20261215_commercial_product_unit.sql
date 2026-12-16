BEGIN;
-- Standalone commercial products need a unit too. Linked records use the operational source.
ALTER TABLE commercial_products ADD COLUMN measurement_unit_code VARCHAR(20) REFERENCES measurement_units(code);
COMMENT ON COLUMN commercial_products.measurement_unit_code IS 'Unidade comercial para cadastro sem vínculo operacional; não representa conversão nem saldo. Legados sem unidade permanecem pendentes.';
COMMIT;
