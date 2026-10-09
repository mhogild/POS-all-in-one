-- ============================================================================
-- 0008_journal_event_saft_event_type_not_null.sql — item 16 (SAF-T writer), build unit S-U-6.
--
-- Frozen spec: `.planning/saft-export/PLAN.md` §6.3 (decisions J-34…J-39 = D-310). The two
-- statements below are the PLAN's §6.3.3 body verbatim; only comments are added.
--
-- PURPOSE: closes F-9. SAF-T `event/eventType` is mandatory (M 1..1, XSD v1.0.4 :348) and is read
-- from `journal_event.saft_event_type`, which `0001` left nullable. Every production writer has set
-- it since U-4b; this makes the database refuse the next writer that does not.
--
-- NUMBERED `0008` AT MERGE (LANES R-2): drafted as `0007` and renumbered to `0008` because catalogue's
-- `0007_catalogue_presentation` (U-C7) reached `main` first. The driver renumbers it again at
-- integration if another migration lands first. Any renumber touches EVERY one of these sites, and nothing else:
--   1. this file's name and line 2 of this header;
--   2. `tests/db/migrate.test.ts`: the version in BOTH applied lists (`skipped: false` and
--      `skipped: true`) and the `schema_migrations` count (`toBe(<n>n)`);
--   3. `tests/db/role-separation.test.ts`: 7d's `schema_migrations` count (`toBe(<n>n)`);
--   4. `docs/ERD.md`, every place that names this file: the header's "checked against" line, the
--      `journal_event.saft_event_type` column note, and the Provenance paragraph;
--   5. `docs/CONTRACT.md`: the "In code" list, the §3 `journal_event` row and the 1.11.0 paragraph;
--   6. `docs/SAFT-SUFFICIENCY.md`: the `saft-resolved` table's `0008 §1` (F-9) cite.
--   Re-grep for every pin of the old number and of the migration count; do not trust this list alone.
--   (§0's refusal message is deliberately number-free, so a renumber does not touch it.)
-- The S-U-6 tests find this file by its `_saft_event_type_not_null.sql` suffix, never by number.
--
--  * PLAIN SQL, IDEMPOTENT. Two statements: a read-only pre-check and one `ALTER COLUMN … SET NOT
--    NULL`. Re-applying the file is a no-op (`SET NOT NULL` on a NOT NULL column is accepted; the
--    pre-check finds nothing). The same file applies byte-for-byte to PGlite and Postgres 17.
--  * NO ROW IS INSERTED, CHANGED OR REMOVED, AND NO BACKFILL (J-35). Filling a NULL would rewrite an
--    append-only bookkeeping row. A real database that hits §0's refusal is an `ESCALATION.md` §1
--    stop (S-4, irreversible), never a migration's call.
--  * `0003`'S TRIGGERS ARE NOT TOUCHED, AND DO NOT FIRE (J-34). They fire on row/statement
--    UPDATE, DELETE and TRUNCATE only; `SET NOT NULL` scans the table and writes no row. Migrations
--    run as `pos_owner`, the table owner (`0004`), so the ALTER is permitted. `0004`'s grants are
--    unchanged: no column privilege changes and no table is new.
--  * `db/migrate.ts` runs this file in one transaction, so a §0 refusal rolls the whole file back
--    and the version is not recorded in `schema_migrations`.
-- ============================================================================

-- §0 · refuse a journal holding an event with NULL saft_event_type — never backfill (J-35).
-- `0002` §0's shape (D-87): the CAST must not be a constant (Postgres folds one at plan time and it
-- would raise on every database), so the message concatenates `count(*)`, an aggregate, and
-- `HAVING count(*) > 0` evaluates the target list only when a NULL row exists.
SELECT CAST('saft_event_type NOT NULL (item 16 S-U-6, F-9) refused: journal_event holds '
            || count(*) || ' row(s) with NULL saft_event_type; no backfill: see PLAN §6.3' AS integer)
  FROM journal_event
 WHERE saft_event_type IS NULL
HAVING count(*) > 0;

-- §1 · F-9 — SAF-T event/eventType is M 1..1 (XSD v1.0.4 :348).
ALTER TABLE journal_event ALTER COLUMN saft_event_type SET NOT NULL;
