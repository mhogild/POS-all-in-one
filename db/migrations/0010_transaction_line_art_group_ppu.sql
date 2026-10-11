-- ============================================================================
-- 0010_transaction_line_art_group_ppu.sql — item 4 (checkout), build unit U-K6.
--
-- Frozen spec: `.planning/checkout/PLAN.md` §3 U-K6 (SPEC AC-13; decisions D-161, D-407, D-414).
--
-- PURPOSE: lands SAF-T `ctLine/artGroupID` (element 4) and `ctLine/ppu` (element 10) on the line, so
-- `docs/SAFT-SUFFICIENCY.md` rows 4 and 10 stop being GAPs. Both are OPTIONAL (`0..1`) in the XSD.
--
--  * `art_group_id` — a POINTER to a `basics` row of `basicType` 04 (D-161), never a code. Its value is
--    the category's system-assigned `catalogue_category.art_group_id`, snapshotted onto the line when
--    the line was priced; the CHECK mirrors `0005`'s on that column character for character.
--  * `ppu` — SAF-T `Amount6decimals`, the VAT-INCLUSIVE unit price as sold (D-414): the variant's unit
--    price for a variant line, the option's delta for an option line, so `lineAmntIn = ppu × qnt`
--    holds exactly. `numeric` is EXACT and is read into TypeScript as a STRING, never a number (C7),
--    the same as `qnt`. Unsigned for the same reason every amount is (P-D7): the sign is `amnt_tp`.
--
-- NUMBERED `0010` AT MERGE (LANES R-2). The driver renumbers it at integration if another migration
-- lands first. A renumber touches EVERY one of these sites, and nothing else:
--   1. this file's name and line 2 of this header;
--   2. `tests/db/migrate.test.ts`: the version in BOTH applied lists and the `schema_migrations` count;
--   3. `tests/db/role-separation.test.ts`: 7d's `schema_migrations` count;
--   4. `docs/ERD.md`: the header's "checked against" line, the `0010` change note, the two column
--      comments on `TRANSACTION_LINE`, and the Provenance paragraph;
--   5. `docs/CONTRACT.md`: the "In code" list, the §3 `transaction_line` row and the 1.17.0 paragraph;
--   6. `docs/SAFT-SUFFICIENCY.md`: `ctLine` rows 4 and 10.
--   Re-grep for every pin of the old number and of the migration count; do not trust this list alone.
--
--  * PLAIN SQL, IDEMPOTENT. `ADD COLUMN IF NOT EXISTS` plus DROP-then-ADD of each named CHECK, `0002`
--    §3's idiom. The same file applies byte-for-byte to PGlite and Postgres 17.
--  * BOTH COLUMNS ARE NULLABLE, AND NOTHING IS BACKFILLED. Lines written before this migration (payload
--    v1) keep NULL: filling a value would rewrite an append-only bookkeeping row, and the value was
--    never recorded. NULL passes each CHECK by SQL's three-valued logic, the idiom `0001` uses on
--    `art_id` and `qnt`. A NULL omits the element from the export; both are `0..1`.
--  * `0003`'S TRIGGERS ARE NOT TOUCHED, AND DO NOT FIRE. `ADD COLUMN` with no default writes no row.
--    Migrations run as `pos_owner`, the table owner (`0004`).
--  * `0004`'S GRANTS ARE UNCHANGED, AND NEED NO CHANGE (AC-13): they are TABLE-level
--    (`GRANT SELECT, INSERT ON transaction_line`), so `pos_app` may insert and read the new columns and
--    still may not UPDATE, DELETE or TRUNCATE. No relation is new, so no grants block and no
--    `PRIVILEGE_MATRIX` entry is owed. `tests/db/role-separation.test.ts` proves it.
-- ============================================================================

-- §1 · SAF-T ctLine/artGroupID — a pointer to basics type 04 (D-161). Mirrors `0005`'s CHECK.
ALTER TABLE transaction_line
    ADD COLUMN IF NOT EXISTS art_group_id text;
ALTER TABLE transaction_line
    DROP CONSTRAINT IF EXISTS transaction_line_art_group_id_chk;
ALTER TABLE transaction_line
    ADD CONSTRAINT transaction_line_art_group_id_chk
    CHECK (art_group_id ~ '^G[0-9a-f]{32}$');

-- §2 · SAF-T ctLine/ppu — Amount6decimals, VAT-inclusive unit price as sold (D-414).
ALTER TABLE transaction_line
    ADD COLUMN IF NOT EXISTS ppu numeric(24, 6);
ALTER TABLE transaction_line
    DROP CONSTRAINT IF EXISTS transaction_line_ppu_chk;
ALTER TABLE transaction_line
    ADD CONSTRAINT transaction_line_ppu_chk
    CHECK (ppu >= 0);
