-- 0017_kitchen_ticket_done.sql — item 8 (kitchen cut-line), build unit U-K1 (AC-K.5).
--
-- Frozen plan: `.planning/kitchen-cut-line/PLAN.md` U-K1; payload shape: `docs/CONTRACT.md`
-- §7.19 (numbered 1.36.0 at integration, R-2); name: `KITCHEN_EVENT_TYPE` in `src/checkout/events.ts`.
--
-- NUMBERED AT MERGE (LANES R-2): drafted as `0017` on the `main` it branched from (through `0016`,
-- U-T14's variant SKU). The driver/integrator renumbers if another migration lands first. A renumber
-- touches EVERY one of these sites, and nothing else:
--   1. this file's name and line 1 of this header;
--   2. `tests/db/migrate.test.ts`: the version in BOTH applied lists (`skipped: false` and `skipped: true`) and
--      the `schema_migrations` count (`toBe(<n>n)`);
--   3. `tests/db/role-separation.test.ts`: the `schema_migrations` count;
--   4. `docs/ERD.md` and `docs/CONTRACT.md` places that name this file;
--   Re-grep for every pin of the old number and of the migration count; do not trust this list alone.
-- The U-K1 tests find this file by its `_kitchen_ticket_done.sql` suffix, never by number.
--
--  * CHECK-ONLY. No table, no column, no index, no grants block, no `PRIVILEGE_MATRIX` row (D-644: the
--    new type writes no new relation). `journal_event`'s event-type CHECK is replaced by a WIDER one
--    (twenty-three -> twenty-four types). No row is inserted, changed or removed; `0003`'s journal
--    triggers are untouched and do not fire. Every existing row satisfies the wider list, so the scan
--    cannot fail. Same file on PGlite and Postgres 17.
--  * IDEMPOTENT. `DROP CONSTRAINT IF EXISTS` for the generated name (`0001`) and this file's explicit name,
--    then `ADD CONSTRAINT` (Postgres has no `ADD CONSTRAINT IF NOT EXISTS`; `0002`/`0010`'s idiom).
--  * NO SAF-T `1xxxx` CODE is stored or chosen here. `saft_event_type` stays NOT NULL (`0008`) and holds the
--    event-type name as the pointer; the `basics` row and its code are the export mapping's (the 13999
--    pendingAdvisor row in `src/export/mapping-defaults.ts`, same commit as the EVENT_TYPES change —
--    `tests/export/contract.test.ts` hard-requires it; no other 1xxxx value until the advisor answers S5-34, D-1333).
--  * Not transaction-bearing: replay materialises nothing from it and it carries no `transId`
--    (`TRANSACTION_BEARING_EVENT_TYPES` unchanged).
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
        'sale.tender_taken',
        'kitchen.ticket_done'
    ));
