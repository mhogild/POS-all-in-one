-- ============================================================================
-- 0002_saft_and_replay_corrections.sql — item 2b, build unit U-S1.
--
-- Nine corrections that wave B, wave C and their review/verify gates each raised and none of them
-- owned: `PLAN.md` §6 gives `db/migrations/**` to U-0 alone, so every unit after it could only
-- report. This file is where they are collected. It runs AFTER wave B/C merge and BEFORE U-4, which
-- must not write its replay path against a schema that cannot enforce payment idempotency.
--
-- Sources, in the order the sections below appear:
--   §1  U-6 F-8, D-65 (HIGH)      §5  U-6 F-3
--   §2  D-21                      §6  U-6 F-2, D-75
--   §3  D-44 / D-53               §7  D-24
--   §4  U-6 F-1                   §8  D-76 / D-79
--                                 §9  D-91 / D-92
--
-- ---------------------------------------------------------------------------
-- THE RULES `0001_event_core.sql` IS WRITTEN UNDER, AND WHICH THIS FILE KEEPS
-- ---------------------------------------------------------------------------
--
--  * PLAIN SQL ONLY (P-D9). No extensions, no functions, no `DO $$ … $$` blocks, no advisory locks.
--    The same file must apply byte-for-byte to PGlite (local and test) and to Postgres 17 (CI).
--  * NO UPDATE, DELETE OR INSERT. AC-1's review pass must find no row-level mutation of a journal
--    table, and there is none: apart from §0's read-only pre-checks, every statement is
--    `ALTER TABLE`. Stated precisely, because "no mutation" would overclaim:
--      - §6's `ALTER COLUMN … TYPE … USING` REWRITES the table's storage. On a table with rows it
--        would convert every stored `training_id`. §0 guarantees the table is empty, so in practice
--        it rewrites no row.
--      - `ADD CONSTRAINT … CHECK`, `ADD CONSTRAINT … UNIQUE` and `SET NOT NULL` SCAN existing rows
--        to validate them (UNIQUE also builds an index). They change no row.
--      - `ADD COLUMN` without a `DEFAULT` changes no stored row.
--    ⚠️ There is NO BACKFILL. §2 and §6 both introduce a `NOT NULL` where a nullable value stood.
--  * IDEMPOTENT. Applying this file twice is a no-op, in addition to `db/migrate.ts` recording and
--    skipping an applied version. Postgres has no `ADD CONSTRAINT IF NOT EXISTS`, so the idiom
--    throughout is `DROP CONSTRAINT IF EXISTS` immediately followed by `ADD CONSTRAINT`. §6's retype
--    against an already-`boolean` column, and `SET NOT NULL` against an already `NOT NULL` column,
--    are both accepted; `tests/db/migration-0002.test.ts` re-executes the file to prove it.
--
-- ---------------------------------------------------------------------------
-- WHAT DATABASE THIS MAY BE APPLIED TO (D-87)
-- ---------------------------------------------------------------------------
--
-- **0002 requires `journal_transaction` and `transaction_payment` to hold no rows.** §0 refuses
-- otherwise, with one message, and `db/migrate.ts` runs the file in one transaction, so the whole
-- file rolls back and `0002` is not recorded in `schema_migrations`.
--
-- A deliberate precondition, not an accident of the `NOT NULL`s. No real sales data exists anywhere
-- before GA, and an upgrade path from a populated `0001` would have to invent a payment ordinal (§2)
-- and assert a training flag (§6) for rows that never carried either: claims about a five-year
-- statutory record that no migration is entitled to make. Without §0 the verifier measured (CI run
-- 35010353112) that a populated database already failed, on payments with a NULL `nr`, on a NULL
-- `training_id` (the normal `0001` state) and on `training_id = 'T-1'`, and rolled back each time.
-- That outcome was correct but accidental, with three different messages. §0 makes it explicit.
--
-- `journal_event` and the dimension tables MAY hold rows. §5 only widens a `CHECK`, and §7's
-- `CHECK`s validate existing `register_id` / `emp_id` values like any other constraint.
--  * `0001_event_core.sql`'s DDL IS NOT TOUCHED. It has been applied; `db/migrate.ts` checksums
--    applied migrations and editing one is a hard error. A schema's history is not editable.
--
-- ---------------------------------------------------------------------------
-- WHY EVERY CONSTRAINT HERE CARRIES AN EXPLICIT NAME
-- ---------------------------------------------------------------------------
--
-- `0001` writes its `CHECK`s inline on the column, so Postgres generates the names
-- (`journal_event_saft_predefined_basic_id_check` and so on). §5 below has to DROP one of those,
-- and a `DROP CONSTRAINT IF EXISTS` against a *guessed* name would silently no-op and leave the
-- narrow constraint standing — a widening that appears to have happened and has not. So:
--
--   * the one generated name this file depends on is named in §5 with the probe that confirmed it;
--   * and `tests/db/migration-0002.test.ts` proves every constraint below BY REAL INSERT — a value
--     that must be accepted is inserted and a value that must be rejected is inserted and expected
--     to raise. Constraint TEXT is never asserted. That is this item's standing lesson (bb2b7fb).
--
-- Names use the `_chk` suffix so they cannot collide with Postgres's own `_check` generation.
-- ============================================================================


-- ---------------------------------------------------------------------------
-- §0 · D-87 — refuse a database that already holds sales.
--
-- Plain SQL has no `RAISE` (P-D9 rules out `DO $$ … $$`), so each check raises by casting its
-- message to `integer`, which fails with the message quoted in the error:
--
--   invalid input syntax for type integer: "0002 requires journal tables with no pre-0002 sales;
--   see D-87 (journal_transaction holds 3 rows)"
--
-- ⚠️ THE CAST MUST NOT BE A CONSTANT. Postgres folds a constant expression at plan time, so
-- `CAST('literal' AS integer)` raises on EVERY database, including an empty one. Measured, not
-- assumed: with the message made constant, an empty database failed to migrate on PGlite. The message is
-- concatenated with `count(*)`, an aggregate, which is not folded, and `HAVING count(*) > 0` means
-- the target list is evaluated only when rows exist. `tests/db/migration-0002.test.ts` proves both
-- directions: an empty `0001` database migrates, and a populated one is refused.
--
-- `transaction_payment` cannot hold a row without a `journal_transaction` (foreign key), so its
-- check is redundant today. It is kept so the precondition reads as stated, table by table.
-- ---------------------------------------------------------------------------

SELECT CAST('0002 requires journal tables with no pre-0002 sales; see D-87 (journal_transaction holds '
            || count(*) || ' rows)' AS integer)
  FROM journal_transaction
HAVING count(*) > 0;

SELECT CAST('0002 requires journal tables with no pre-0002 sales; see D-87 (transaction_payment holds '
            || count(*) || ' rows)' AS integer)
  FROM transaction_payment
HAVING count(*) > 0;


-- ---------------------------------------------------------------------------
-- §1 · F-8 (HIGH, D-65) — `journal_transaction.trans_type` has no length CHECK.
--
-- THIS LEADS THE FILE, and the ordering is deliberate: if `0002` were ever split, this is the one
-- that must not be dropped.
--
-- `docs/CONTRACT.md` §6 puts `transType` at FIELD 4 OF THE 11 SIGNED FIELDS. Its siblings in the
-- same eleven — `nr`, `trans_id`, `emp_id` — all carry `BETWEEN 1 AND 36`; this one carries
-- nothing, so both an EMPTY and a 40-character value are storable.
--
-- ⚠️ WHY IT IS UNFIXABLE AFTER THE FACT, which is what makes it HIGH rather than MEDIUM.
-- The canonical form is `;`-joined. An empty value still yields ten separators, so the authority's
-- own `len([x for x in string if x == ";"]) == 10` gate passes and the string is signed. The row is
-- then appended to the immutable chain. The defect surfaces only at E-10 export, where the XSD
-- rejects `IdentificationString36` — and at that point the transaction CANNOT be re-signed, CANNOT
-- be UPDATEd under append-only, and CANNOT be exported.
--
-- This is the SECOND defect of this class on these same eleven fields; review caught `register_id`'s
-- cap in U-0. Whenever a field of the eleven gains a column, check its bound against the XSD type.
--
-- `src/format/canonical.ts` already refuses empty and over-length at the formatting boundary. This
-- is the other half: the boundary only protects values that go through it.
-- ---------------------------------------------------------------------------

ALTER TABLE journal_transaction
    DROP CONSTRAINT IF EXISTS journal_transaction_trans_type_length_chk;
ALTER TABLE journal_transaction
    ADD CONSTRAINT journal_transaction_trans_type_length_chk
    CHECK (char_length(trans_type) BETWEEN 1 AND 36);


-- ---------------------------------------------------------------------------
-- §2 · D-21 — `transaction_payment` has no business unique key.
--
-- Every sibling has one: `journal_event.event_id`, `journal_transaction.event_id`,
-- `transaction_line (transaction_id, nr)`, `rendered_receipt (transaction_id, renderer_version)`.
-- `transaction_payment` had only `id uuid PRIMARY KEY`, so `ON CONFLICT (id) DO NOTHING` could dedup
-- only on a value the CALLER minted.
--
-- ⚠️ THE CONCRETE FAILURE. U-4 replays a `sale.finalised` stream and mints payment ids with
-- `randomUUID()` — the obvious implementation, and nothing prevented it. Events, transactions and
-- lines all no-op correctly; `transaction_payment` inserts a SECOND 5000-øre row; `proj_tender_totals`
-- sums both and reports **100.00 DKK cash against a 50.00 DKK sale**. That is a SAF-T-exported
-- tender total (J-21) — an authority-facing number — and AC-2 is violated with nothing to catch it.
--
-- ⚠️ WHY `nr` AND NOT A CONTENT KEY. `(transaction_id, payment_type, amount_minor)` would collapse
-- two legitimate identical split tenders — 25.00 cash twice against one 50.00 sale — into one row
-- and UNDER-REPORT THE TAKINGS. With `nr` they are '1' and '2': distinguishable, both retained, both
-- idempotent on replay. `nr` is the payment's ordinal in the transaction's SAF-T `payment` sequence,
-- mirroring `transaction_line.nr` exactly, including its `IdentificationString36` bound.
--
-- ⚠️ NO BACKFILL, DELIBERATELY. The column is added nullable, constrained, and only then made
-- `NOT NULL`. On a table that already holds rows the `SET NOT NULL` FAILS — which is the correct
-- outcome: an ordinal cannot be invented for an existing payment without deciding what order those
-- payments were in, and that is not a decision a migration may take on a five-year record. No rows
-- exist today (2b is the first application code in this repository), so it applies cleanly.
-- ---------------------------------------------------------------------------

ALTER TABLE transaction_payment
    ADD COLUMN IF NOT EXISTS nr text;
ALTER TABLE transaction_payment
    DROP CONSTRAINT IF EXISTS transaction_payment_nr_length_chk;
ALTER TABLE transaction_payment
    ADD CONSTRAINT transaction_payment_nr_length_chk
    CHECK (char_length(nr) BETWEEN 1 AND 36);
ALTER TABLE transaction_payment
    ALTER COLUMN nr SET NOT NULL;

-- The business key. `ON CONFLICT (transaction_id, nr) DO NOTHING` in
-- `src/journal/repository.ts` resolves against this, exactly as `appendTransactionLine` resolves
-- against `transaction_line`'s. A named UNIQUE CONSTRAINT rather than a bare unique index, so it
-- appears in `information_schema.table_constraints` in the same shape as its sibling.
ALTER TABLE transaction_payment
    DROP CONSTRAINT IF EXISTS transaction_payment_transaction_nr_key;
ALTER TABLE transaction_payment
    ADD CONSTRAINT transaction_payment_transaction_nr_key UNIQUE (transaction_id, nr);


-- ---------------------------------------------------------------------------
-- §3 · D-44 / D-53 — `transaction_line` carries no description of the goods.
--
-- The table held `art_id` and `qnt` but no name, so a receipt rebuilt from `journal_transaction` +
-- `transaction_line` prints `ART-100` and never "Kaffe, stor" — while **R-03 requires the nature of
-- the goods** and **J-02 states the journal is a SUPERSET of the receipt, never a subset.**
--
-- The description IS recoverable from `journal_event.payload` (jsonb), so J-02 arguably held. It
-- held BY ACCIDENT: nothing pins the `sale.finalised` payload shape, and relying on it would make an
-- unpinned jsonb blob load-bearing for AC-3/R-10 re-derivation in year five. The proof of how thin
-- that was is inside U-5's own diff — its AC-3 round-trip test built the historical transaction with
-- `description: undefined` AND `label: undefined` precisely so the round trip could close, so the
-- only proof of AC-3 in this repository was a proof about a receipt carrying no item names at all.
--
-- NULLABLE, and the fallback is a documented compliance position rather than a silent default:
-- **a NULL description means `art_id` stands as R-03's SUMMARY statement of the nature of the
-- goods** (`docs/CONTRACT.md` §3.6). `line_id` is NOT a third fallback — a uuid-ish line id is not
-- a summary of anything.
--
-- The 255 bound is a storage bound, not a SAF-T type: `ctLine` has no `description` element, so the
-- column exists for the receipt and for J-02, and no XSD type governs it. NULL passes this `CHECK`
-- by SQL's three-valued logic — the same idiom `0001` uses on `art_id`, `qnt` and `cur_code`.
-- ---------------------------------------------------------------------------

ALTER TABLE transaction_line
    ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE transaction_line
    DROP CONSTRAINT IF EXISTS transaction_line_description_length_chk;
ALTER TABLE transaction_line
    ADD CONSTRAINT transaction_line_description_length_chk
    CHECK (char_length(description) BETWEEN 1 AND 255);


-- ---------------------------------------------------------------------------
-- §4 · U-6 F-1 — no `predefinedBasicID` companion for `trans_type`.
--
-- THE THIRD INSTANCE OF THE `1xxxx` POINTER CONFUSION IN THIS PROJECT, and the first that is an
-- OMISSION rather than a miscoding. The rule, from `docs/SAFT-SUFFICIENCY.md` §1: a `1xxxx` code is
-- never held by the element that appears to carry it. The element carries a supplier-chosen
-- `basicID` that POINTS AT a `basics` row, and the standard code lives on that row as
-- `predefinedBasicID`. A pointer whose `basicType` has a predefined domain needs TWO columns.
--
-- `journal_event` and `transaction_payment` each got both columns in `0001`. `journal_transaction`
-- got only the pointer, so the `basics` rows of `basicType` 11 — the domain holding **11009
-- Correction**, **11013 Return products**, 11006, 11016, 11017 — cannot be synthesised from our
-- data, and an exporter would have to infer them in code.
--
-- Shape mirrors both siblings exactly: `text` (XSD v1.0.4 line 305 types `predefinedBasicID` as
-- **String9**, not an integer), five digits, and a range guard that preserves the meaning without
-- pretending the field is numeric. The range ends at 11999 for the same reason the sibling's ends at
-- 12999: the published domain is 11001–11017 plus 11999 "Other", and a `CHECK` tighter than the
-- authority's own "other" escape is the `register_id` mistake again.
--
-- Nullable and unpopulated, exactly as its two siblings are. Populating it belongs to whichever unit
-- writes transactions (U-4) and to item 16 (E-10).
-- ---------------------------------------------------------------------------

ALTER TABLE journal_transaction
    ADD COLUMN IF NOT EXISTS saft_predefined_basic_id text;
ALTER TABLE journal_transaction
    DROP CONSTRAINT IF EXISTS journal_transaction_saft_predefined_basic_id_chk;
ALTER TABLE journal_transaction
    ADD CONSTRAINT journal_transaction_saft_predefined_basic_id_chk
    CHECK (    saft_predefined_basic_id ~ '^[0-9]{5}$'
           AND saft_predefined_basic_id::integer BETWEEN 11001 AND 11999);


-- ---------------------------------------------------------------------------
-- §5 · U-6 F-3 — `journal_event`'s 13xxx CHECK rejects `13999 Other`.
--
-- `0001` wrote `BETWEEN 13001 AND 13028`, taken from `tools/authority/README.md` §Correction 5,
-- whose table stops at 13028. The published `basicType` 13 domain also contains **13999 Øvrige
-- hændelser**, and code list v1.3.0 §1.1 directs suppliers to it: *"If no predefined is suitable,
-- please use the 'other' types."* The sibling column on `transaction_payment` is 12001–12999 and
-- DOES admit its 12999.
--
-- Concretely: `sale.started`, `sale.line_added` and `sale.discontinued` have no predefined 13xxx
-- code of their own, so 13999 is their ONLY correct value — and the schema rejected it.
--
-- Widened to 13001–13999 rather than to `13001–13028 ∪ 13999`, mirroring the 12xxx sibling. A
-- `CHECK` on our own storage that is tighter than the authority's own domain is the `register_id`
-- mistake; policing the exact published set is the export boundary's job (E-10, item 16).
--
-- ⚠️ THE ONE GENERATED CONSTRAINT NAME THIS FILE DEPENDS ON. `0001` writes this `CHECK` inline, so
-- Postgres named it. `journal_event_saft_predefined_basic_id_check` was read out of `pg_constraint`
-- on a freshly migrated database (2026-09-08), not guessed. A `DROP … IF EXISTS` against a wrong
-- name would silently no-op and leave the narrow constraint standing, so
-- `tests/db/migration-0002.test.ts` INSERTS 13999 and requires it to succeed — if the name were
-- ever wrong, that test is red rather than the widening being quietly absent.
-- ---------------------------------------------------------------------------

ALTER TABLE journal_event
    DROP CONSTRAINT IF EXISTS journal_event_saft_predefined_basic_id_check;
ALTER TABLE journal_event
    DROP CONSTRAINT IF EXISTS journal_event_saft_predefined_basic_id_chk;
ALTER TABLE journal_event
    ADD CONSTRAINT journal_event_saft_predefined_basic_id_chk
    CHECK (    saft_predefined_basic_id ~ '^[0-9]{5}$'
           AND saft_predefined_basic_id::integer BETWEEN 13001 AND 13999);


-- ---------------------------------------------------------------------------
-- §6 · U-6 F-2 / D-75 — `training_id` is nullable `text` where SAF-T wants a mandatory Flag.
--
-- XSD v1.0.4 line 1127: `<xsd:element name="trainingID" type="Flag"/>`, `Flag` = `xsd:boolean`, no
-- `minOccurs` — so **M 1..1**. Its sibling mandatory Flag, `void_transaction`, is already
-- `boolean NOT NULL`. A NULL cannot render a `1..1` element, and `text` makes "unknown"
-- indistinguishable from "not training" — precisely the distinction **J-17** requires.
--
-- ⚠️ A STRAIGHT RETYPE, AND NO `DEFAULT false`, AND NO BACKFILL. This is D-75's explicit warning and
-- it is the whole reason the section is written out rather than being one line:
--
--   * There is no `UPDATE … SET training_id = false WHERE training_id IS NULL`. A backfill would
--     silently reassert every unknown row as "this was not a training transaction" — a claim about a
--     statutory record that no migration is entitled to make. `SET NOT NULL` instead FAILS on any
--     surviving NULL, which is the loud outcome.
--   * There is no `DEFAULT false` either, unlike `void_transaction`. `trainingID` is mandatory
--     `1..1`; a default would let a direct-SQL writer omit it and have "not training" asserted on
--     its behalf. `src/journal/repository.ts` does not supply one either: `trainingId` is a REQUIRED
--     boolean on the append input and a missing or non-boolean value throws (N-1). An earlier
--     version wrote `trainingId ?? false` there, which was this same default moved into code.
--     THIS IS A DELIBERATE ASYMMETRY WITH `void_transaction`, not an oversight. `0001`'s
--     `DEFAULT false` on `void_transaction` is left standing (not this migration's to remove), but
--     the repository requires `voidTransaction` too, so no caller of the write path relies on it.
--
-- §0 refuses any database whose `journal_transaction` holds rows (D-87), so this retype converts
-- no stored value. It is nonetheless written so that it could never turn a legacy value into a
-- statutory claim:
--
-- ⚠️ NOT `training_id::boolean`. Postgres's `text::boolean` silently accepts 't', 'yes', 'y', 'on'
-- and '1' as TRUE (and their opposites as FALSE), so a legacy '1' would have become "this was a
-- training transaction". The `USING` below accepts EXACTLY 'true' and 'false'. Every other value,
-- including NULL, becomes NULL, and the `SET NOT NULL` that follows then fails the migration.
-- ---------------------------------------------------------------------------

ALTER TABLE journal_transaction
    ALTER COLUMN training_id TYPE boolean
    USING (CASE training_id WHEN 'true' THEN true WHEN 'false' THEN false END);
ALTER TABLE journal_transaction
    ALTER COLUMN training_id SET NOT NULL;


-- ---------------------------------------------------------------------------
-- §7 · D-24 — `register_id` and `emp_id` accept values the signer will refuse.
--
-- `src/format/canonical.ts` `assertFieldSafe` rejects, on all eleven canonical fields: an empty
-- value, an embedded `;` (it re-partitions the signed message and there is no published escape), an
-- embedded CR or LF (the authority's krypterings script reads one line per value via `input()`, so a
-- newline truncates the field and feeds the remainder in as the NEXT prompt's answer), and leading
-- or trailing whitespace.
--
-- Those rules only ever BITE on `registerID` and `empID` — every other field is machine-minted or
-- regex-guarded — and **both accepted all of it at the schema.** A register provisioned as
-- `'REG-01 '` was schema-legal, and once U-4 wires finalisation `canonicalMessage` would throw on
-- **every sale for that register**. The till stops, and it stops AT SIGNING TIME rather than at
-- provisioning, where the fix is a single edit.
--
-- SCOPE, STATED. D-24 named the whitespace half. The `;` and CR/LF halves are added with it because
-- they fail in exactly the same place for exactly the same reason, and half a guard leaves the same
-- till stopped on the same day. Recorded in this unit's report as a scope call.
--
-- ⚠️ THE CHARACTER CLASS IS ENUMERATED, NOT `[[:space:]]`. It is the exact set ECMA-262
-- `String.prototype.trim` strips, because `value !== value.trim()` is what the formatter tests and
-- the two must agree — a character the schema accepts and the formatter refuses is this defect all
-- over again. `[[:space:]]` is the wrong set twice over: it omits U+00A0, U+2007, U+202F and U+FEFF
-- (a non-breaking space pasted out of a PDF is the realistic case), and its membership depends on
-- the database's ctype, which is not something a five-year record should vary by.
--
--   U+0009 U+000A U+000B U+000C U+000D U+0020 U+00A0 U+1680 U+2000–U+200A
--   U+2028 U+2029 U+202F U+205F U+3000 U+FEFF
--
-- U+200B ZERO WIDTH SPACE is deliberately ABSENT: ECMA-262 does not strip it, so `trim()` does not,
-- so the formatter does not, so neither does this. The sets agree or they are useless.
-- `tests/db/migration-0002.test.ts` walks that list character by character against a real INSERT and
-- against `assertFieldSafe`, so the agreement is executed rather than described.
--
-- Interior whitespace is NOT rejected — `'REG 01'` is a legitimate identifier and the formatter
-- accepts it. Only the surrounding kind, which cannot be intentional and is invisible in every log.
-- ---------------------------------------------------------------------------

ALTER TABLE cash_register
    DROP CONSTRAINT IF EXISTS cash_register_register_id_field_safe_chk;
ALTER TABLE cash_register
    ADD CONSTRAINT cash_register_register_id_field_safe_chk
    CHECK (    register_id !~ E'^[\u0009\u000A\u000B\u000C\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]'
           AND register_id !~ E'[\u0009\u000A\u000B\u000C\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]$'
           AND register_id !~ E'[;\u000A\u000D]');

ALTER TABLE employee
    DROP CONSTRAINT IF EXISTS employee_emp_id_field_safe_chk;
ALTER TABLE employee
    ADD CONSTRAINT employee_emp_id_field_safe_chk
    CHECK (    emp_id !~ E'^[\u0009\u000A\u000B\u000C\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]'
           AND emp_id !~ E'[\u0009\u000A\u000B\u000C\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]$'
           AND emp_id !~ E'[;\u000A\u000D]');


-- ---------------------------------------------------------------------------
-- §8 · D-76 / D-79 — the receipt digest has no version attached to it.
--
-- `rendered_receipt` is `UNIQUE (transaction_id, renderer_version)` and `readRenderedReceipts` is
-- built to return many versions side by side. That is the documented mechanism by which *"re-derives
-- exactly as issued"* survives a renderer change (D-39). But `receipt_digest` was ONE COLUMN WITH NO
-- VERSION ATTACHED, so `verifyStoredReceipt(db, tx, v2)` compared v2's bytes against v1's digest and
-- reported `intact: false` **on a perfectly genuine document**. The moment `RENDERER_VERSION` is
-- bumped, every historical receipt re-rendered at the new version reads as tampered.
--
-- The failure direction was the safe one — a false alarm, never a false pass. **But a tamper-detector
-- that cries wolf on every genuine document after a version bump is a tamper-detector that gets
-- ignored**, and this one guards a five-year statutory record.
--
-- ⚠️ THE COLUMN FIXES NOTHING ON ITS OWN (D-79). If `verifyStoredReceipt` still read
-- `receipt_digest` unconditionally while selecting `rendered_receipt` by version, it would keep
-- comparing v2's bytes to v1's digest — the same false alarm, now with a column that makes it LOOK
-- handled. The version is threaded into BOTH lookups in `src/receipt/store.ts`, and a version that
-- was never the issued one returns a DISTINCT result, never `intact: false`.
--
-- NULLABLE, and paired: the digest and the version it belongs to travel together or not at all. The
-- pairing `CHECK` mirrors `0001`'s `(corrects_transaction_id IS NULL) = (correction_kind IS NULL)`.
-- P-D5 — human-confirmed 2026-09-02 — places the digest on the transaction row, so it stays there; a
-- per-`rendered_receipt` digest would also have worked and is not this unit's to relocate.
--
-- NO UPPER BOUND, deliberately. `rendered_receipt.renderer_version` is unbounded `text NOT NULL`, so
-- a cap here and not there would make a version storable in one table and not in its pair, breaking
-- the very pairing this section adds. `>= 1` mirrors `chain_segment.seed_signature`.
-- ---------------------------------------------------------------------------

ALTER TABLE journal_transaction
    ADD COLUMN IF NOT EXISTS receipt_renderer_version text;
ALTER TABLE journal_transaction
    DROP CONSTRAINT IF EXISTS journal_transaction_receipt_renderer_version_chk;
ALTER TABLE journal_transaction
    ADD CONSTRAINT journal_transaction_receipt_renderer_version_chk
    CHECK (char_length(receipt_renderer_version) >= 1);
ALTER TABLE journal_transaction
    DROP CONSTRAINT IF EXISTS journal_transaction_receipt_digest_versioned_chk;
ALTER TABLE journal_transaction
    ADD CONSTRAINT journal_transaction_receipt_digest_versioned_chk
    CHECK ((receipt_digest IS NULL) = (receipt_renderer_version IS NULL));


-- ---------------------------------------------------------------------------
-- §9 · D-91 / D-92 — `nr` is ordered as text, so line 10 reads back before line 2.
--
-- `nr` is `text` on all three tables, and `readTransactionLines`, `readTransactionPayments` and
-- `readTransactionsByNr` said `ORDER BY nr`. That sorts '10' before '2', and for anything that is
-- not plain ASCII the result also depends on the database's collation. Line and payment order feeds
-- the byte-deterministic receipt and replay (AC-2), so a sale with ten or more lines read back in
-- the wrong order.
--
-- THE FIX IS TWO HALVES, AND NEITHER WORKS ALONE. The reads now say
-- `ORDER BY char_length(nr), nr COLLATE "C"` — shorter first, then byte order. That equals numeric
-- order EXACTLY WHEN every value is a canonical positive decimal: ASCII digits, no sign, no leading
-- zero, not zero. This CHECK is what makes that "when" a schema fact rather than a hope. Without it,
-- `'01'` and `'1'` would both be storable (they are distinct under `UNIQUE`), would sort by length
-- as 1 < 01, and would mean the same number. `nr::bigint` was rejected as the read: a legal
-- 20–36-digit value overflows it and the read would THROW.
--
-- ⚠️ THIS IS OUR PRODUCT CHOICE, NOT A SAF-T REQUIREMENT. SAF-T types `nr` as
-- `IdentificationString36`, a free string of up to 36 characters; `'A-7'`, `'007'` and `'0'` are
-- all valid SAF-T. We narrow to a subset of what the standard allows, inside it, so every value this
-- accepts is still a valid `IdentificationString36`. Nothing in the standard asks for it.
--
-- `journal_transaction.nr` already satisfies it by construction: `src/numbering/counter-allocator.ts`
-- renders a `bigint` counter with `String()`, and `consecutive_number_counter.next_value` is
-- `CHECK (next_value >= 1)`, so no sign, no zero and no leading zero can come out. The CHECK is
-- added there too so the three sequence columns share one rule and one read.
--
-- `[0-9]`, not `\d` or `[[:digit:]]`: those classes can admit non-ASCII digits depending on the
-- database's locale, which is exactly the collation dependence this section removes. The existing
-- 1..36 length CHECKs stay, and bound the digit count. §0 guarantees `journal_transaction` and
-- `transaction_payment` are empty; `transaction_line` cannot hold a row without a
-- `journal_transaction` (foreign key), so no stored value is ever re-validated against this.
-- ---------------------------------------------------------------------------

ALTER TABLE journal_transaction
    DROP CONSTRAINT IF EXISTS journal_transaction_nr_canonical_chk;
ALTER TABLE journal_transaction
    ADD CONSTRAINT journal_transaction_nr_canonical_chk
    CHECK (nr ~ '^[1-9][0-9]*$');

ALTER TABLE transaction_line
    DROP CONSTRAINT IF EXISTS transaction_line_nr_canonical_chk;
ALTER TABLE transaction_line
    ADD CONSTRAINT transaction_line_nr_canonical_chk
    CHECK (nr ~ '^[1-9][0-9]*$');

ALTER TABLE transaction_payment
    DROP CONSTRAINT IF EXISTS transaction_payment_nr_canonical_chk;
ALTER TABLE transaction_payment
    ADD CONSTRAINT transaction_payment_nr_canonical_chk
    CHECK (nr ~ '^[1-9][0-9]*$');
