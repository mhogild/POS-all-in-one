-- 0016_variant_sku.sql: market-critic P1 item 5 (D-89): the shop's own code for one variant.
-- Catalogue table ONLY. Additive: one nullable column, one partial unique index, one column-level
-- UPDATE grant. No row written, no existing column altered, no journal table touched.
--
-- `sku` is NOT the article id: `art_id` stays the system-assigned, immutable SAF-T artID (AC-9). The
-- SKU is the owner's, may change, and is never journalled or printed.
-- Stored in upper case (the service upper-cases it), so the unique index ignores case.
-- Uniqueness covers archived variants too; `setVariantSku` takes a code over from an archived one.
--
-- Idempotent (applies twice). Same file on PGlite and Postgres 17. NUMBERED AT MERGE (LANES R-2).

ALTER TABLE catalogue_variant ADD COLUMN IF NOT EXISTS sku text
    CHECK (sku IS NULL OR sku ~ '^[0-9A-ZÆØÅ][0-9A-ZÆØÅ._/-]{0,39}$');

CREATE UNIQUE INDEX IF NOT EXISTS catalogue_variant_sku_key
    ON catalogue_variant (company_id, sku) WHERE sku IS NOT NULL;

DO $grants$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_owner') THEN
        RAISE NOTICE 'variant sku grants: role pos_owner absent (PGlite single-user, D-186): no grants applied';
        RETURN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_app') THEN
        RAISE EXCEPTION 'variant sku grants: pos_owner exists but pos_app does not: run npm run provision first'
            USING ERRCODE = 'P0001';
    END IF;
    GRANT UPDATE (sku) ON catalogue_variant TO pos_app;
END
$grants$;
