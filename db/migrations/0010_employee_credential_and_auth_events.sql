-- 0010_employee_credential_and_auth_events.sql — item 5 (staff & authority), build unit U-A2a.
--
-- Frozen design: `.planning/staff-authority/AUTH-DESIGN.md` §1.3 (the table), §2 (what the lock columns
-- hold), §5 (the four event types and their SAF-T mapping); human-approved S-1 design D-467; D-471, D-475,
-- D-479 (the table moved here from U-A1), D-493 (U-A2a = schema only), D-494 (the saft-owned mapping edit).
--
-- NUMBERED AT MERGE (LANES R-2): drafted as `0010` on the `main` it branched from (through `0009`). The
-- driver renumbers it if another migration lands first. A renumber touches EVERY one of these sites:
--   1. this file's name and line 1 of this header;
--   2. `tests/db/migrate.test.ts`: the version in BOTH applied lists (`skipped: false` and
--      `skipped: true`) and the `schema_migrations` count (`toBe(<n>n)`);
--   3. `tests/db/role-separation.test.ts`: 7d's `schema_migrations` count and the comment above
--      `PRIVILEGE_MATRIX.employee_credential`;
--   4. `docs/ERD.md`: the header's "checked against" line, §3's `employee_credential` paragraph and the
--      Provenance paragraph;
--   5. `docs/CONTRACT.md`: the "In code" list, §3's `employee_credential` row, §4 and the changelog paragraph.
--   Re-grep for every pin of the old number and of the migration count; do not trust this list alone.
-- The U-A2a tests find this file by its `_employee_credential_and_auth_events.sql` suffix, never by number.
-- The grants block's NOTICE/EXCEPTION texts are number-free, so a renumber does not touch them.
--
--  * ADDITIVE. One new table, one new unique index on `employee`, and `journal_event`'s event-type CHECK
--    replaced by a WIDER one (ten → fourteen types). No row is inserted, updated or deleted; `0003`'s
--    journal triggers are untouched and do not fire (they fire on UPDATE/DELETE/TRUNCATE; adding a CHECK
--    scans the table and writes no row). Every existing row satisfies the wider list, so the scan cannot
--    fail. The same file applies byte-for-byte to PGlite and Postgres 17.
--  * IDEMPOTENT. `IF NOT EXISTS` on the table and index; `DROP CONSTRAINT IF EXISTS` then `ADD CONSTRAINT`
--    for the CHECK (Postgres has no `ADD CONSTRAINT IF NOT EXISTS`, `0002`'s idiom); the grants block
--    REVOKEs then GRANTs.
--  * `employee_credential` IS MUTABLE STATE, NOT A JOURNAL TABLE (AUTH-DESIGN §1.3, §5: "the journal is the
--    history"). It is not in `0003`'s trigger set and not in D-15's five protected tables. It is separate
--    from `employee` so that a SAF-T or employee read never selects credential material.
--  * NO PIN MATERIAL EXCEPT THE ENCODED CREDENTIAL. `pin_credential` holds exactly the U-A1 encoded form
--    (`src/staff/pin.ts` `encodePinCredential`: `$pos-pin$v1$scrypt$ln=..,r=..,p=..,len=..$pv=..$<salt>$<verifier>`),
--    a peppered scrypt verifier that cannot be checked or attacked without the pepper, which never enters
--    the database (AUTH-DESIGN §1.2). KDF name, parameters, salt and pepper version travel inside it, so a
--    parameter raise or pepper rotation is a lazy re-enrol, never a migration. PIN LENGTH IS NOT STORED
--    (§1.3: it would tell an attacker the search space).
--    THE SHAPE CHECK (`employee_credential_pin_credential_shape_chk`) IS THE ONLY DATABASE-SIDE GUARD AGAINST
--    NON-ENCODED CONTENT in this column: nothing else in the database stops a writer storing a plaintext PIN
--    or any other string here. It anchors the WHOLE encoded structure `encodePinCredential` emits
--    (`$pos-pin$v<n>$<kdf>$<k>=<n>,…$pv=<n>$<salt base64>$<verifier base64>`, same base64 alphabet and padding
--    as `src/staff/pin.ts`), with the version, KDF and parameter segments kept generic so a later Argon2id
--    lazy upgrade still fits. It cannot tell a real verifier from well-formed garbage; decoding, parameter
--    bounds and salt/verifier lengths are `decodePinCredential`'s (D-484).
--  * THE LOCK COLUMNS (AUTH-DESIGN §2.1, D-471). `failed_count` is the CONSECUTIVE failure count (reset to
--    0 on success or by a manager's clear). The lock tier is DERIVED from it — the k-th block of five
--    failures locks for 1, 5, 15, then 30 minutes for every further block — so it has no column of its
--    own that could disagree with the count; `locked_until` is the instant the current lock ends. There is
--    no permanent-lock flag (review B1). An offline merge (item 13, §2.4) sums counts, which keeps the tier
--    derivable. The row-lock discipline (`SELECT … FOR UPDATE`) and the lock arithmetic are U-A2b's.
--  * TENANT KEY. `(company_id, employee_id)` references `employee (company_id, id)` through the new unique
--    index, so the database refuses a credential row whose company is not its employee's (`23503`) —
--    `0006`'s `location_address` pattern.

-- §1 · the tenant-keyed FK target on `employee`. `employee.id` is already the PK, so this cannot fail on
-- existing rows; it only lets a composite foreign key name `(company_id, id)`.
CREATE UNIQUE INDEX IF NOT EXISTS employee_company_id_id_key ON employee (company_id, id);

-- §2 · `employee_credential` (AUTH-DESIGN §1.3, §2, §6). One row per employee at most (PK).
--   must_set          — the employee must set a PIN before signing in: a new employee, after a manager's
--                       reset, or after promotion to manager (§6.1). A row that may sign in (must_set false)
--                       must hold a credential.
--   set_at            — when the current credential was set; NULL exactly when there is none.
--   setup_expires_at  — end of the self-set window a reset opens (§6.1, 10 minutes); only while must_set.
CREATE TABLE IF NOT EXISTS employee_credential (
    employee_id       uuid        PRIMARY KEY,
    company_id        uuid        NOT NULL,
    pin_credential    text        CONSTRAINT employee_credential_pin_credential_shape_chk
                                  CHECK (char_length(pin_credential) <= 512
                                         AND pin_credential ~ ('^[$]pos-pin[$]v[0-9]+[$][a-z0-9]+[$]'
                                             || '[a-z0-9]+=[0-9]+(,[a-z0-9]+=[0-9]+)*[$]pv=[1-9][0-9]{0,8}[$]'
                                             || '[A-Za-z0-9+/]+={0,2}[$][A-Za-z0-9+/]+={0,2}$')),
    failed_count      integer     NOT NULL DEFAULT 0
                                  CONSTRAINT employee_credential_failed_count_chk CHECK (failed_count >= 0),
    locked_until      timestamptz,
    set_at            timestamptz,
    must_set          boolean     NOT NULL DEFAULT true,
    setup_expires_at  timestamptz,
    CONSTRAINT employee_credential_employee_fk
        FOREIGN KEY (company_id, employee_id) REFERENCES employee (company_id, id),
    CONSTRAINT employee_credential_set_at_chk CHECK ((pin_credential IS NULL) = (set_at IS NULL)),
    CONSTRAINT employee_credential_usable_chk CHECK (must_set OR pin_credential IS NOT NULL),
    CONSTRAINT employee_credential_setup_window_chk CHECK (setup_expires_at IS NULL OR must_set),
    -- A lock exists only after at least one full block of five consecutive failures (§2.1).
    CONSTRAINT employee_credential_lock_chk CHECK (locked_until IS NULL OR failed_count >= 5)
);

-- §3 · the four new journal event types (AUTH-DESIGN §5, D-475): ten → fourteen. "Adding one is a
-- migration, on purpose." `0001` wrote this CHECK inline, so Postgres named it
-- `journal_event_event_type_check` (pinned by `tests/db/migrate.test.ts` before this unit, by a real
-- refused insert). Both that generated name and this file's explicit name are dropped, so a re-apply
-- replaces rather than duplicates; `tests/db/employee-credential.test.ts` proves exactly one event-type
-- CHECK remains and that the old one is gone (a DROP against a wrong name would silently no-op).
--   staff.signed_in        → SAF-T 13003 Employee log in
--   staff.signed_out       → SAF-T 13004 Employee log out
--   authority.approved     → SAF-T 13999 Øvrige (its own `basics` row)
--   staff.account_changed  → SAF-T 13999 Øvrige (its own, distinct `basics` row)
-- The 13xxx codes are NOT stored by this CHECK: `saft_event_type` holds the pointer (the event-type name)
-- and the code lives on the `basics` row `src/export/mapping-defaults.ts` emits for it.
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
        'staff.account_changed'
    ));

-- §4 · privileges for `pos_app` (AUTH-DESIGN §1.3: SELECT, INSERT, UPDATE, DELETE; UPDATE narrowed at review to
-- every column except the key `employee_id` and the tenant key `company_id`), in the shape of
-- `0005`/`0009`'s block. Conditional on the roles existing (roles are created by `npm run provision`, never
-- by a migration). Fail-closed: `0004` grants no default table privileges, so without this block the table
-- is unreachable for `pos_app`; and the block RAISES when `pos_owner` exists but `pos_app` does not (D-464).
-- `journal_event`'s grants are unchanged (`pos_app` keeps SELECT, INSERT only). No TRUNCATE, REFERENCES or
-- TRIGGER for anyone but the owner. The REVOKE first makes a re-apply land on exactly this set.
DO $grants$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_owner') THEN
        RAISE NOTICE 'employee credential grants: role pos_owner absent (PGlite single-user, D-186): no grants applied';
        RETURN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_app') THEN
        RAISE EXCEPTION 'employee credential grants: pos_owner exists but pos_app does not: run npm run provision first'
            USING ERRCODE = 'P0001';
    END IF;

    REVOKE ALL ON employee_credential FROM pos_app;
    GRANT SELECT, INSERT, DELETE ON employee_credential TO pos_app;
    GRANT UPDATE (pin_credential, failed_count, locked_until, set_at, must_set, setup_expires_at)
        ON employee_credential TO pos_app;
END
$grants$;
