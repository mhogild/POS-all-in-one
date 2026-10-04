-- 0007_catalogue_presentation.sql: item 3, build unit U-C7 (RECONCILE-PROTO §6.1).
-- Catalogue tables ONLY. Additive: new nullable/defaulted columns, two partial unique indexes,
-- column-level UPDATE grants (none for `presentation`: set at create only, D-381). No existing column altered, no row written, no non-catalogue table touched.
-- Table-level SELECT/INSERT granted in 0005 already cover new columns; only UPDATE is column-level (DC-16).
-- Idempotent (applies twice). NUMBERED AT MERGE (R-2): drafted as `0006`; renumbered to `0007` because `saft`'s
-- `0006_saft_master_data.sql` merged first. It applies after 0006, whose grants it does not touch.
--
-- Renumber sites (as 0005's header, re-grep; do not trust this list alone):
--   1. this file's name and line 1 of this header;
--   2. `tests/db/migrate.test.ts`: the version in BOTH applied lists and the `schema_migrations` count;
--   3. `tests/db/role-separation.test.ts`: the comment above the catalogue PRIVILEGE_MATRIX entries
--      and 7d's `schema_migrations` count;
--   4. `docs/ERD.md`: the header's "checked against" line, §7, the Provenance paragraph, and the ERD
--      attribute annotations (kept number-free: "(catalogue presentation migration)").
-- The catalogue tests find this file by its `_catalogue_presentation.sql` suffix, never by number.
--
-- Business rules the DB does NOT hold (application-layer only, `src/catalogue/*.ts`): an archived row
-- is never a default; a modifier default only in an active 1/1 standard group; a removal group has
-- min 0 and every delta 0. The DB holds only the CHECKs and "at most one default" below.

ALTER TABLE catalogue_category ADD COLUMN IF NOT EXISTS short_label text
    CHECK (short_label IS NULL OR char_length(short_label) BETWEEN 1 AND 12);

ALTER TABLE catalogue_product ADD COLUMN IF NOT EXISTS short_label text
    CHECK (short_label IS NULL OR char_length(short_label) BETWEEN 1 AND 14);
ALTER TABLE catalogue_product ADD COLUMN IF NOT EXISTS available boolean NOT NULL DEFAULT true;

ALTER TABLE catalogue_axis_value ADD COLUMN IF NOT EXISTS short_label text
    CHECK (short_label IS NULL OR char_length(short_label) BETWEEN 1 AND 12);
ALTER TABLE catalogue_axis_value ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false;

ALTER TABLE catalogue_modifier_group ADD COLUMN IF NOT EXISTS presentation text NOT NULL DEFAULT 'standard'
    CHECK (presentation IN ('standard', 'removal'));

ALTER TABLE catalogue_modifier_option ADD COLUMN IF NOT EXISTS short_label text
    CHECK (short_label IS NULL OR char_length(short_label) BETWEEN 1 AND 12);
ALTER TABLE catalogue_modifier_option ADD COLUMN IF NOT EXISTS available boolean NOT NULL DEFAULT true;
ALTER TABLE catalogue_modifier_option ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS catalogue_axis_value_one_default
    ON catalogue_axis_value (company_id, axis_id) WHERE is_default;
CREATE UNIQUE INDEX IF NOT EXISTS catalogue_modifier_option_one_default
    ON catalogue_modifier_option (company_id, group_id) WHERE is_default;

DO $grants$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_owner') THEN
        RAISE NOTICE 'catalogue presentation grants: role pos_owner absent (PGlite single-user, D-186): no grants applied';
        RETURN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_app') THEN
        RAISE EXCEPTION 'catalogue presentation grants: pos_owner exists but pos_app does not: run npm run provision first'
            USING ERRCODE = 'P0001';
    END IF;
    GRANT UPDATE (short_label)                         ON catalogue_category        TO pos_app;
    GRANT UPDATE (short_label, available)              ON catalogue_product         TO pos_app;
    GRANT UPDATE (short_label, is_default)             ON catalogue_axis_value      TO pos_app;
    -- catalogue_modifier_group.presentation: NO UPDATE grant. Set at create only (D-381).
    GRANT UPDATE (short_label, available, is_default)  ON catalogue_modifier_option TO pos_app;
END
$grants$;
