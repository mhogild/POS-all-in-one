-- 0012_drawer_event_types.sql — item 7 (day-end & reporting), build unit U-D1.
--
-- Frozen plan: `.planning/day-end-reporting/PLAN.md` §3 U-D1 (AC-Z.43); payload shapes: `docs/CONTRACT.md`
-- §7.17 "Day-end events" (1.25.0; types added in 1.27.0); names: `DRAWER_EVENT_TYPES` in `src/drawer/types.ts` (U-D0).
--
-- NUMBERED AT MERGE (LANES R-2): drafted as `0012` on the `main` it branched from (through `0011`). Item 6 is `0013`
-- and rebases onto sixteen types. The driver/integrator renumbers if another migration lands first. A renumber
-- touches EVERY one of these sites, and nothing else:
--   1. this file's name and line 1 of this header;
--   2. `tests/db/migrate.test.ts`: the version in BOTH applied lists (`skipped: false` and `skipped: true`) and
--      the `schema_migrations` count (`toBe(<n>n)`);
--   3. `tests/db/role-separation.test.ts`: 7d's `schema_migrations` count;
--   4. `docs/ERD.md` and `docs/CONTRACT.md` places that name this file;
--   Re-grep for every pin of the old number and of the migration count; do not trust this list alone.
-- The U-D1 tests find this file by its `_drawer_event_types.sql` suffix, never by number.
--
--  * CHECK-ONLY. No table, no column, no index, no grants block, no `PRIVILEGE_MATRIX` row. `journal_event`'s
--    event-type CHECK is replaced by a WIDER one (fourteen -> sixteen types). `report.x_generated` and
--    `report.z_generated` are already admitted (since `0001`); only the two drawer types are new.
--  * NO ROW IS INSERTED, CHANGED OR REMOVED. `0003`'s journal triggers are untouched and do not fire (they fire on
--    UPDATE/DELETE/TRUNCATE; adding a CHECK scans the table and writes no row). Every existing row satisfies the
--    wider list, so the scan cannot fail. Same file on PGlite and Postgres 17.
--  * IDEMPOTENT. `DROP CONSTRAINT IF EXISTS` for the generated name (`0001`) and this file's explicit name, then
--    `ADD CONSTRAINT` (Postgres has no `ADD CONSTRAINT IF NOT EXISTS`; `0002`/`0010`'s idiom).
--  * NO SAF-T `1xxxx` CODE is stored or chosen here. `saft_event_type` stays NOT NULL (`0008`) and holds the event-type
--    name as the pointer; the `basics` row and its code are lane saft's (U-D1s, `src/export/mapping-defaults.ts`).
--      drawer.opened  -> saft_event_type 'drawer.opened'
--      drawer.closed  -> saft_event_type 'drawer.closed'
--  * Neither new type is transaction-bearing: replay materialises nothing from them and they carry no `transId`.
ALTER TABLE journal_event
    DROP CONSTRAINT IF EXISTS journal_event_event_type_check;
ALTER TABLE journal_event
    DROP CONSTRAINT IF EXISTS journal_event_event_type_chk;
ALTER TABLE journal_event
    ADD CONSTRAINT journal_event_event_type_chk
    CHECK (event_type IN (
        'sale.started',
        'sale.line_added',
        'sale.discontinued',
        'sale.finalised',
        'correction.recorded',
        'void.recorded',
        'report.x_generated',
        'report.z_generated',
        'system.clock_adjusted',
        'training.registration',
        'staff.signed_in',
        'staff.signed_out',
        'authority.approved',
        'staff.account_changed',
        'drawer.opened',
        'drawer.closed'
    ));
