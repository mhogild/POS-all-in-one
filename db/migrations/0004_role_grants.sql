-- 0004_role_grants — SPEC O-4 unit 2 (U-O4-2), plan .planning/journal-immutability/PLAN-U2.md §2.
-- The application role pos_app gets exactly the privilege matrix below and nothing else. Every object
-- here is OWNED by pos_owner, because migrations run as pos_owner (PLAN-U2 §3), so pos_app cannot
-- ALTER, DISABLE TRIGGER, DROP or replace anything.
-- CONDITIONAL ON THE ROLES EXISTING. Roles are cluster-level and are created by `npm run provision`
-- (db/provision.ts), never by a migration. On PGlite, a single-user superuser with no pos_owner,
-- this file is a recorded no-op: role separation cannot apply there (D-186).
-- FAIL-CLOSED FOR NEW TABLES: no default table privileges are granted. A later migration that adds a
-- table must add its own GRANT block in this shape, plus an entry in PRIVILEGE_MATRIX
-- (tests/db/role-separation.test.ts), or the PG leg goes red.
-- No ALTER TABLE statement appears in this file (the applyAlters parsers stay untouched).
DO $grants$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_owner') THEN
        RAISE NOTICE '0004_role_grants: role pos_owner absent (PGlite single-user, D-186): no grants applied';
        RETURN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_app') THEN
        RAISE EXCEPTION '0004_role_grants: pos_owner exists but pos_app does not: run npm run provision first'
            USING ERRCODE = 'P0001';
    END IF;

    REVOKE ALL ON SCHEMA public FROM PUBLIC;
    GRANT USAGE ON SCHEMA public TO pos_app;

    REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM PUBLIC;
    REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM pos_app;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;

    GRANT SELECT, INSERT ON journal_event, journal_transaction, transaction_line,
                            transaction_payment, rendered_receipt TO pos_app;
    GRANT SELECT, INSERT, UPDATE ON company, location, cash_register, employee TO pos_app;
    GRANT SELECT, INSERT ON signing_key TO pos_app;
    GRANT UPDATE (valid_to) ON signing_key TO pos_app;
    GRANT SELECT, INSERT ON chain_segment TO pos_app;
    GRANT UPDATE (closed_at) ON chain_segment TO pos_app;
    GRANT SELECT, INSERT ON consecutive_number_counter TO pos_app;
    GRANT UPDATE (next_value) ON consecutive_number_counter TO pos_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON proj_register_day_totals, proj_tender_totals,
                                            proj_seller_totals TO pos_app;
    GRANT SELECT ON schema_migrations TO pos_app;

    ALTER DEFAULT PRIVILEGES FOR ROLE pos_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
END
$grants$;
