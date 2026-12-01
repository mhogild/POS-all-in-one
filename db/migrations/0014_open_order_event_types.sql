-- 0014_open_order_event_types.sql — item 6 (open tabs / split bills), build unit U-T1 (AC-29).
--
-- Frozen plan: `.planning/open-tabs-split-bills/PLAN.md` §6 U-T1; payload shapes: `docs/CONTRACT.md`
-- §7.18 (UNNUMBERED, PENDING R-2); names: `OPEN_ORDER_EVENT_TYPES` in `src/checkout/events.ts` (U-T0).
--
-- NUMBERED AT MERGE (LANES R-2): drafted as `0014` on the `main` it branched from (through `0013`, which
-- item 7's U-D14 took). The driver/integrator renumbers if another migration lands first. A renumber
-- touches EVERY one of these sites, and nothing else:
--   1. this file's name and line 1 of this header;
--   2. `tests/db/migrate.test.ts`: the version in BOTH applied lists (`skipped: false` and `skipped: true`) and
--      the `schema_migrations` count (`toBe(<n>n)`);
--   3. `tests/db/role-separation.test.ts`: the `schema_migrations` count;
--   4. `docs/ERD.md` and `docs/CONTRACT.md` places that name this file;
--   Re-grep for every pin of the old number and of the migration count; do not trust this list alone.
-- The U-T1 tests find this file by its `_open_order_event_types.sql` suffix, never by number.
--
--  * CHECK-ONLY. No table, no column, no index, no grants block, no `PRIVILEGE_MATRIX` row (D-644: the six
--    types write no new relation). `journal_event`'s event-type CHECK is replaced by a WIDER one
--    (seventeen -> twenty-three types). `sale.line_added` keeps its v1 payload until U-T3a; this migration
--    admits the NAME only, the v2 payload is a writer-side version bump, not a schema change.
--  * NO ROW IS INSERTED, CHANGED OR REMOVED. `0003`'s journal triggers are untouched and do not fire (they
--    fire on UPDATE/DELETE/TRUNCATE; adding a CHECK scans the table and writes no row). Every existing row
--    satisfies the wider list, so the scan cannot fail. Same file on PGlite and Postgres 17.
--  * IDEMPOTENT. `DROP CONSTRAINT IF EXISTS` for the generated name (`0001`) and this file's explicit name,
--    then `ADD CONSTRAINT` (Postgres has no `ADD CONSTRAINT IF NOT EXISTS`; `0002`/`0010`'s idiom).
--  * NO SAF-T `1xxxx` CODE is stored or chosen here. `saft_event_type` stays NOT NULL (`0008`) and holds the
--    event-type name as the pointer; the `basics` rows and their codes are lane saft's (U-T1s,
--    `src/export/mapping-defaults.ts` — 13999 pending the advisor, no 13010/13011 until S5-31, D-677).
--  * None of the six new types is transaction-bearing: replay materialises nothing from them and they
--    carry no `transId` (`TRANSACTION_BEARING_EVENT_TYPES` unchanged).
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
        'drawer.state_corrected',
        'sale.line_changed',
        'sale.line_removed',
        'sale.parked',
        'sale.resumed',
        'sale.part_declared',
        'sale.tender_taken'
    ));
