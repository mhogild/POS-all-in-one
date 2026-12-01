-- 0013_drawer_state_corrected_event_type.sql — item 7 (day-end & reporting), build unit U-D14 (D-1132).
--
-- Frozen plan: `.planning/day-end-reporting/PLAN.md` §U-D14 (tech-lead design, 2026-12-01); contract 1.34.0 at merge (main took 1.33.0 at row 76). The S-1 ask was
-- answered YES (U-D14, D-1128, Telegram msg 38): a manager-attributed corrective drawer event, append-only.
--
-- NUMBERED AT MERGE (LANES R-2): drafted as `0013` on the `main` it branched from (through `0012`). A renumber
-- touches EVERY one of these sites, and nothing else (same checklist as 0012's header):
--   1. this file's name and line 1 of this header;
--   2. `tests/db/migrate.test.ts`: the version in BOTH applied lists (`skipped: false` and `skipped: true`) and
--      the `schema_migrations` count (`toBe(<n>n)`);
--   3. `tests/db/role-separation.test.ts`: the `schema_migrations` count;
--   4. `docs/ERD.md` and `docs/CONTRACT.md` places that name this file;
--   Re-grep for every pin of the old number and of the migration count; do not trust this list alone.
--
--  * CHECK-ONLY. No table, no column, no index, no grants block, no `PRIVILEGE_MATRIX` row. `journal_event`'s
--    event-type CHECK is replaced by a WIDER one (sixteen -> seventeen types); only `drawer.state_corrected` is new.
--  * NO ROW IS INSERTED, CHANGED OR REMOVED. `0003`'s journal triggers are untouched and do not fire (they fire on
--    UPDATE/DELETE/TRUNCATE; adding a CHECK scans the table and writes no row). Every existing row satisfies the
--    wider list, so the scan cannot fail. Same file on PGlite and Postgres 17.
--  * IDEMPOTENT. `DROP CONSTRAINT IF EXISTS` for the generated name (`0001`) and this file's explicit name, then
--    `ADD CONSTRAINT` (Postgres has no `ADD CONSTRAINT IF NOT EXISTS`; `0002`/`0010`'s idiom).
--  * NO SAF-T `1xxxx` CODE is stored or chosen here. `saft_event_type` stays NOT NULL (`0008`) and holds the event-type
--    name as the pointer; the `basics` row and its code are lane saft's (U-D1s pattern, `src/export/mapping-defaults.ts`).
--      drawer.state_corrected -> saft_event_type 'drawer.state_corrected'
--  * Not transaction-bearing: replay materialises nothing from it and it carries no `transId` (D-818, like the other
--    drawer events; it is unsigned — an accepted residual until item 13's stored-DB answer).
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
        'drawer.closed',
        'drawer.state_corrected'
    ));
