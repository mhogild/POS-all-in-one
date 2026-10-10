-- 0009_employee_master_data.sql — item 5 (staff & authority), build unit S-U1a.
--
-- Frozen spec: `.planning/staff-authority/PLAN.md` §2.1 and §2.5 (decisions D-450…D-466; the trigger is
-- D-463, the grants guard D-464). SPEC ACs AC-1…AC-4.
--
-- NUMBERED AT MERGE (LANES R-2): drafted as `0009` on the `main` it branched from. The driver
-- renumbers it if another migration lands first. A renumber touches EVERY one of these sites:
--   1. this file's name and line 1 of this header;
--   2. `tests/db/migrate.test.ts`: the version in BOTH applied lists (`skipped: false` and
--      `skipped: true`) and the `schema_migrations` count (`toBe(<n>n)`);
--   3. `tests/db/role-separation.test.ts`: 7d's `schema_migrations` count and the comment above
--      `PRIVILEGE_MATRIX.employee`;
--   4. `docs/ERD.md`: the header's "checked against" line, §7, the Provenance paragraph and the
--      `employee` column notes;
--   5. `docs/CONTRACT.md`: the "In code" list, the §3 `employee` row and the changelog paragraph.
--   Re-grep for every pin of the old number and of the migration count; do not trust this list alone.
-- The S-U1a tests find this file by its `_employee_master_data.sql` suffix, never by number.
--
--  * ADDITIVE. Four columns on `employee`, one trigger, a column-level narrowing of 0004's UPDATE grant.
--    No row is written; no journal table is touched; `0003`'s triggers are untouched.
--  * `created_at` (0001) IS the SAF-T `dateOfEntry`/`timeOfEntry` instant (D-450): the moment the record
--    was registered in this POS. No separate entry columns.
--  * NO BACKFILL. `first_name`/`sur_name` are NOT NULL with no default, so a database that already holds
--    an employee row REFUSES this migration (23502), the whole file rolls back (db/migrate.ts runs it in
--    one transaction) and the version is not recorded. A backfilled name would be a fabricated fact; no
--    real deployment holds employee rows (S-3, D-196). Such a database is a stop, not a migration's call.
--  * `name` (0001) is left in place, DEPRECATED: never written by `src/staff`, never UPDATE-able by
--    `pos_app`, and immutable by the trigger below.
--  * IDEMPOTENT. `ADD COLUMN IF NOT EXISTS` skips the whole column definition (its CHECK included) on a
--    re-apply; `CREATE OR REPLACE` the function and trigger; `ENABLE ALWAYS` is idempotent and is
--    re-asserted after the trigger is replaced (CREATE OR REPLACE TRIGGER resets it to 'O'); the grants
--    block REVOKEs then GRANTs. The same file applies byte-for-byte to PGlite and Postgres 17.
--  * WHO IS PROTECTED, AND BY WHAT (D-463). On Postgres, `pos_app` is refused an UPDATE of `id`,
--    `company_id`, `emp_id`, `created_at` or `name` BY PRIVILEGE (42501) before the trigger is reached.
--    On a PGlite till (one superuser, D-186) the TRIGGER is the only refusal, and that superuser can
--    drop or disable it: bypassable there, a temporary control like 0003's. The trigger also makes
--    `deactivated_at` one-way (NULL → an instant, never cleared or moved), which no column grant can say.

-- §1 · the four columns (AC-1). CHECKs are inline, so `IF NOT EXISTS` skips them with the column.
ALTER TABLE employee ADD COLUMN IF NOT EXISTS first_name text NOT NULL
    CHECK (char_length(first_name) BETWEEN 1 AND 50);
ALTER TABLE employee ADD COLUMN IF NOT EXISTS sur_name text NOT NULL
    CHECK (char_length(sur_name) BETWEEN 1 AND 100);
ALTER TABLE employee ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'staff'
    CHECK (role IN ('staff', 'manager'));
ALTER TABLE employee ADD COLUMN IF NOT EXISTS deactivated_at timestamptz;

-- §2 · immutability trigger (D-463). Row-level BEFORE UPDATE; an identical value is not a change, so a
-- no-op UPDATE (or re-stamping `deactivated_at` with the instant it already holds) passes. DELETE is not
-- covered here: `pos_app` holds no DELETE on `employee` (0004), and attributed rows are FK-pinned.
CREATE OR REPLACE FUNCTION employee_refuse_immutable_change() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog
AS $fn$
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.emp_id IS DISTINCT FROM OLD.emp_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.name IS DISTINCT FROM OLD.name THEN
        RAISE EXCEPTION 'employee %: id, company_id, emp_id, created_at and name are immutable (D-463)', OLD.id
            USING ERRCODE = 'P0001';
    END IF;
    IF OLD.deactivated_at IS NOT NULL AND NEW.deactivated_at IS DISTINCT FROM OLD.deactivated_at THEN
        RAISE EXCEPTION 'employee %: deactivated_at is set once and never cleared or moved (D-463)', OLD.id
            USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END;
$fn$;

CREATE OR REPLACE TRIGGER employee_immutable_columns
    BEFORE UPDATE ON employee FOR EACH ROW EXECUTE FUNCTION employee_refuse_immutable_change();
ALTER TABLE employee ENABLE ALWAYS TRIGGER employee_immutable_columns;

-- §3 · privileges for `pos_app` (AC-3), in the shape of 0005's block. Conditional on the roles existing
-- (roles are created by `npm run provision`, never by a migration). Fail-closed when `pos_owner` exists
-- but `pos_app` does not (D-464). REVOKE of the table-level UPDATE from 0004 also drops any column-level
-- UPDATE, so the GRANT that follows is the whole of pos_app's UPDATE on `employee`. SELECT, INSERT stay
-- as 0004 granted them; no DELETE, ever. The trigger function gets no EXECUTE for anyone (a trigger fires
-- without it); 0004's default privileges already say so for functions pos_owner creates, and the explicit
-- REVOKE keeps it true whoever runs the file.
DO $grants$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_owner') THEN
        RAISE NOTICE 'employee grants: role pos_owner absent (PGlite single-user, D-186): no grants applied';
        RETURN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_app') THEN
        RAISE EXCEPTION 'employee grants: pos_owner exists but pos_app does not: run npm run provision first'
            USING ERRCODE = 'P0001';
    END IF;

    REVOKE UPDATE ON employee FROM pos_app;
    GRANT UPDATE (first_name, sur_name, role, deactivated_at) ON employee TO pos_app;
    REVOKE EXECUTE ON FUNCTION employee_refuse_immutable_change() FROM PUBLIC;
END
$grants$;
