-- Arquiva apenas raízes comerciais criadas pela migração do catálogo legado.
-- Produtos operacionais, catálogos e snapshots históricos permanecem intactos.
UPDATE commercial_products
SET is_active=false, updated_at=now()
WHERE source_system='OLIMEN_LEGACY_CATALOG' AND is_active=true;
