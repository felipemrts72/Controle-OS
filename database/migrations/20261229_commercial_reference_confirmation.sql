BEGIN;
-- Commercial confirmation is scoped to the exact commercial product. Existing
-- shared identities/links and every product record remain untouched.
CREATE TABLE commercial_reference_configurations (
 commercial_product_id UUID PRIMARY KEY REFERENCES commercial_products(id) ON DELETE RESTRICT,
 reference_identity_id UUID NOT NULL REFERENCES product_reference_identities(id) ON UPDATE CASCADE ON DELETE RESTRICT,
 is_reference BOOLEAN NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1,
 confirmed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 confirmed_by UUID,
 source_audit_id UUID REFERENCES audit_logs(id) ON DELETE SET NULL
);
CREATE TABLE commercial_reference_links (
 commercial_product_id UUID NOT NULL REFERENCES commercial_reference_configurations(commercial_product_id) ON DELETE CASCADE,
 reference_id UUID NOT NULL REFERENCES product_reference_identities(id) ON UPDATE CASCADE ON DELETE RESTRICT,
 relationship_type TEXT NOT NULL CHECK (relationship_type IN ('variant','spare_part','accessory','component')),
 default_quantity NUMERIC(20,6) NOT NULL CHECK (default_quantity>0),
 notes TEXT CHECK (length(notes)<=2000),
 PRIMARY KEY(commercial_product_id,reference_id)
);
CREATE INDEX commercial_reference_links_reference_idx ON commercial_reference_links(reference_id,commercial_product_id);

-- Recover only configurations demonstrably saved for that exact commercial
-- product in the same transaction and by the same actor. No name/code matching,
-- no inference from the current operational link, no operational-only audits.
WITH candidates AS (
 SELECT r.id audit_id,r.entity_id identity_id,r.created_at,r.user_id,r.new_value,
        c.entity_id commercial_product_id,count(*) OVER (PARTITION BY r.id) candidates
 FROM audit_logs r JOIN audit_logs c ON c.created_at=r.created_at
  AND c.user_id IS NOT DISTINCT FROM r.user_id AND c.entity_type='commercial_product'
  AND c.action IN ('create','update')
  AND COALESCE(NULLIF(c.new_value->>'operational_product_id','')::uuid,c.entity_id)=r.entity_id
 WHERE r.entity_type='product_reference' AND r.action='update'
  AND jsonb_typeof(r.new_value->'reference_links')='array'
), latest AS (
 SELECT DISTINCT ON (commercial_product_id) * FROM candidates WHERE candidates=1
 ORDER BY commercial_product_id,created_at DESC,audit_id DESC
)
INSERT INTO commercial_reference_configurations(commercial_product_id,reference_identity_id,is_reference,confirmed_at,confirmed_by,source_audit_id)
SELECT s.commercial_product_id,s.identity_id,COALESCE((s.new_value->>'is_reference')::boolean,FALSE),s.created_at,s.user_id,s.audit_id
FROM latest s JOIN commercial_products cp ON cp.id=s.commercial_product_id
JOIN product_reference_identities i ON i.id=s.identity_id;

INSERT INTO commercial_reference_links(commercial_product_id,reference_id,relationship_type,default_quantity,notes)
SELECT c.commercial_product_id,(piece->>'reference_id')::uuid,piece->>'relationship_type',
 (piece->>'default_quantity')::numeric,NULLIF(piece->>'notes','')
FROM commercial_reference_configurations c JOIN audit_logs a ON a.id=c.source_audit_id
CROSS JOIN LATERAL jsonb_array_elements(a.new_value->'reference_links') piece
JOIN product_reference_identities i ON i.id=(piece->>'reference_id')::uuid;
COMMIT;
