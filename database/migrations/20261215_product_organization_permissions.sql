BEGIN;
INSERT INTO permissions(code,name,description,group_name) VALUES
 ('measurement_units.manage','Gerenciar unidades de medida','Administrar unidades e precisões comerciais e industriais.','Configurações'),
 ('products.organization.manage','Organizar cadastros de produtos','Revisar produtos, vínculos e alterações cadastrais auditáveis.','Estoque'),
 ('products.merge.manage','Mesclar produtos e recuperar mesclagens','Executar mesclagens suportadas após prévia e recuperar alterações seguras.','Estoque')
ON CONFLICT(code) DO NOTHING;
INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.slug='admin' AND p.code IN ('measurement_units.manage','products.organization.manage','products.merge.manage')
ON CONFLICT DO NOTHING;
COMMIT;
