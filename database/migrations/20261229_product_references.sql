BEGIN;
-- Classification only: no stock, manufacturing or automatic reference marking.
CREATE TABLE product_reference_identities (
 id UUID PRIMARY KEY,
 operational_product_id UUID UNIQUE REFERENCES products(id) ON DELETE RESTRICT,
 commercial_product_id UUID UNIQUE REFERENCES commercial_products(id) ON DELETE RESTRICT,
 revision INTEGER NOT NULL DEFAULT 0,
 is_reference BOOLEAN NOT NULL DEFAULT FALSE,
 CHECK (num_nonnulls(operational_product_id,commercial_product_id)=1)
);
CREATE TABLE product_reference_links (
 product_identity_id UUID NOT NULL REFERENCES product_reference_identities(id) ON UPDATE CASCADE ON DELETE RESTRICT,
 reference_id UUID NOT NULL REFERENCES product_reference_identities(id) ON UPDATE CASCADE ON DELETE RESTRICT,
 relationship_type TEXT NOT NULL CHECK (relationship_type IN ('variant','spare_part','accessory','component')),
 default_quantity NUMERIC(20,6) NOT NULL DEFAULT 1 CHECK (default_quantity>0),
 notes TEXT CHECK (length(notes)<=2000),
 PRIMARY KEY(product_identity_id,reference_id),
 CHECK(product_identity_id<>reference_id)
);
CREATE INDEX product_reference_links_reference_idx ON product_reference_links(reference_id,product_identity_id);
COMMIT;
