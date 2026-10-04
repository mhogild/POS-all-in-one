-- 0003_journal_immutability — SPEC O-4 unit 1 (U-O4-1).
-- SUPERSEDES 0001_event_core.sql:13-15 ("no triggers, no rules and no functions"), which cannot be
-- edited (checksum). From here on, DML on the five journal tables is refused BY DATABASE TRIGGERS.
-- What this does NOT stop: the table owner or a superuser can ALTER TABLE … DISABLE TRIGGER, DROP
-- TRIGGER, CREATE OR REPLACE this function, or DROP the tables. Today every connection (PGlite at the
-- till, CI's `pos` user) is both. Closing that is O-4 unit 2 (roles), not this file.
-- A future migration that must BACKFILL a journal column needs an explicit, reviewed
-- DISABLE TRIGGER … / ENABLE ALWAYS TRIGGER … pair around the UPDATE (CONTRACT §7.5).
-- Idempotent: CREATE OR REPLACE throughout; ENABLE ALWAYS is idempotent.

CREATE OR REPLACE FUNCTION journal_refuse_mutation() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog
AS $fn$
BEGIN
    RAISE EXCEPTION 'journal table % is append-only: % refused (O-4)', TG_TABLE_NAME, TG_OP
        USING ERRCODE = 'P0001';
END;
$fn$;

-- journal_event
CREATE OR REPLACE TRIGGER journal_event_append_only_row
    BEFORE UPDATE OR DELETE ON journal_event FOR EACH ROW EXECUTE FUNCTION journal_refuse_mutation();
CREATE OR REPLACE TRIGGER journal_event_append_only_stmt
    BEFORE UPDATE OR DELETE OR TRUNCATE ON journal_event FOR EACH STATEMENT EXECUTE FUNCTION journal_refuse_mutation();
ALTER TABLE journal_event ENABLE ALWAYS TRIGGER journal_event_append_only_row;
ALTER TABLE journal_event ENABLE ALWAYS TRIGGER journal_event_append_only_stmt;

-- journal_transaction
CREATE OR REPLACE TRIGGER journal_transaction_append_only_row
    BEFORE UPDATE OR DELETE ON journal_transaction FOR EACH ROW EXECUTE FUNCTION journal_refuse_mutation();
CREATE OR REPLACE TRIGGER journal_transaction_append_only_stmt
    BEFORE UPDATE OR DELETE OR TRUNCATE ON journal_transaction FOR EACH STATEMENT EXECUTE FUNCTION journal_refuse_mutation();
ALTER TABLE journal_transaction ENABLE ALWAYS TRIGGER journal_transaction_append_only_row;
ALTER TABLE journal_transaction ENABLE ALWAYS TRIGGER journal_transaction_append_only_stmt;

-- transaction_line
CREATE OR REPLACE TRIGGER transaction_line_append_only_row
    BEFORE UPDATE OR DELETE ON transaction_line FOR EACH ROW EXECUTE FUNCTION journal_refuse_mutation();
CREATE OR REPLACE TRIGGER transaction_line_append_only_stmt
    BEFORE UPDATE OR DELETE OR TRUNCATE ON transaction_line FOR EACH STATEMENT EXECUTE FUNCTION journal_refuse_mutation();
ALTER TABLE transaction_line ENABLE ALWAYS TRIGGER transaction_line_append_only_row;
ALTER TABLE transaction_line ENABLE ALWAYS TRIGGER transaction_line_append_only_stmt;

-- transaction_payment
CREATE OR REPLACE TRIGGER transaction_payment_append_only_row
    BEFORE UPDATE OR DELETE ON transaction_payment FOR EACH ROW EXECUTE FUNCTION journal_refuse_mutation();
CREATE OR REPLACE TRIGGER transaction_payment_append_only_stmt
    BEFORE UPDATE OR DELETE OR TRUNCATE ON transaction_payment FOR EACH STATEMENT EXECUTE FUNCTION journal_refuse_mutation();
ALTER TABLE transaction_payment ENABLE ALWAYS TRIGGER transaction_payment_append_only_row;
ALTER TABLE transaction_payment ENABLE ALWAYS TRIGGER transaction_payment_append_only_stmt;

-- rendered_receipt
CREATE OR REPLACE TRIGGER rendered_receipt_append_only_row
    BEFORE UPDATE OR DELETE ON rendered_receipt FOR EACH ROW EXECUTE FUNCTION journal_refuse_mutation();
CREATE OR REPLACE TRIGGER rendered_receipt_append_only_stmt
    BEFORE UPDATE OR DELETE OR TRUNCATE ON rendered_receipt FOR EACH STATEMENT EXECUTE FUNCTION journal_refuse_mutation();
ALTER TABLE rendered_receipt ENABLE ALWAYS TRIGGER rendered_receipt_append_only_row;
ALTER TABLE rendered_receipt ENABLE ALWAYS TRIGGER rendered_receipt_append_only_stmt;
