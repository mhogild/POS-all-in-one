-- ============================================================================
-- 0001_event_core.sql — the event core, item 2b, build unit U-0.
--
-- Frozen contract: `.planning/event-core-sale-contract/PLAN.md` §4.2, transcribed here.
-- Human-readable statement of the same contract: `docs/CONTRACT.md`.
--
-- Rules this file is written under, and which a later unit may not quietly relax:
--
--  * PLAIN SQL ONLY. No extensions, no advisory locks (PLAN.md P-D2) — the same file must apply
--    byte-for-byte to PGlite (local/test) and to Postgres 17 (CI/production).
--  * IDEMPOTENT. Every statement is `IF NOT EXISTS`. Applying this file twice is a no-op, in
--    addition to `db/migrate.ts` skipping an already-recorded version.
--  * NO MUTATION PATHS. AC-1 requires a review pass over the data layer that finds no UPDATE or
--    DELETE against a journal table. This file therefore contains no triggers, no rules and no
--    functions — everything here is CREATE TABLE / CREATE INDEX, so that review is a read.
--  * MONEY IS bigint MINOR UNITS with `currency` explicit. There is no `real`, `double precision`
--    or `float` column in this schema, at any layer (PLAN.md §4.2, C7).
--  * NOTHING ORDERS BY TIMESTAMP. `occurred_at` is the UTC truth, but the Europe/Copenhagen DST
--    fallback renders two instants an hour apart as the same local string. The only orderings are
--    the signature chain and `nr` (PLAN.md §4.2, RESEARCH §4.1, S-08 §2.2). No index below exists
--    to serve a business ordering by time.
-- ============================================================================


-- ---------------------------------------------------------------------------
-- The organisational hierarchy — the mandated SAF-T export shape (E-04):
--   company -> location -> cash_register -> journal_transaction -> transaction_line
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS company (
    id          uuid        PRIMARY KEY,
    -- The cafe's CVR. This is the value that reaches `companyIdent` in the signed string.
    -- It is NOT the identity in our signing certificate — that one identifies us, the
    -- leverandoer. The two are never collapsed (AC-10).
    cvr         text        NOT NULL UNIQUE CHECK (cvr ~ '^[0-9]{8}$'),
    name        text        NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS location (
    id          uuid        PRIMARY KEY,
    company_id  uuid        NOT NULL REFERENCES company (id),
    name        text        NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS location_company_idx ON location (company_id);

CREATE TABLE IF NOT EXISTS cash_register (
    id                   uuid        PRIMARY KEY,
    company_id           uuid        NOT NULL REFERENCES company (id),
    location_id          uuid        NOT NULL REFERENCES location (id),
    -- TWO DISTINCT IDENTIFIERS (J-06 (a) and (b)). Do not collapse them.
    --   register_id           — the SAF-T `registerID`. It is one of the 11 SIGNED fields.
    --   system_serial_number  — the statutory serial number of the system itself. Never signed.
    -- String100, per XSD v1.0.4 line 341 — NOT IdentificationString36. The 36 cap that stood here
    -- was borrowed from the type that governs nr/transID/empID/artID and does not govern this
    -- field. `registerID` is one of the 11 signed fields, so a too-tight cap is unfixable later.
    -- The sample export's value is `123.45678-A`.
    register_id          text        NOT NULL CHECK (char_length(register_id) BETWEEN 1 AND 100),
    system_serial_number text        NOT NULL,
    created_at           timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, register_id)
);
CREATE INDEX IF NOT EXISTS cash_register_location_idx ON cash_register (location_id);

CREATE TABLE IF NOT EXISTS employee (
    id          uuid        PRIMARY KEY,
    company_id  uuid        NOT NULL REFERENCES company (id),
    -- SAF-T `empID`; one of the 11 signed fields.
    emp_id      text        NOT NULL CHECK (char_length(emp_id) BETWEEN 1 AND 36),
    name        text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, emp_id)
);


-- ---------------------------------------------------------------------------
-- Signing material and chain segments (AC-9, AC-11, R-6).
-- Resolution is per (company, cash_register) — there is no global certificate row, by design.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS signing_key (
    id               uuid        PRIMARY KEY,
    company_id       uuid        NOT NULL REFERENCES company (id),
    cash_register_id uuid        NOT NULL REFERENCES cash_register (id),
    -- Load-bearing (AC-11): stored per transaction so a signature stays verifiable after rotation.
    key_version      text        NOT NULL,
    certificate_pem  text        NOT NULL,
    valid_from       timestamptz NOT NULL,
    valid_to         timestamptz,
    created_at       timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, cash_register_id, key_version)
);

-- U16 — whether the chain continues or re-seeds across certificate rotation — is OPEN and is not
-- 2b's to resolve. This table exists so the schema forecloses neither answer (AC-11):
-- a continuing chain opens a new segment whose `seed_signature` is the previous segment's last
-- signature; a re-seeding chain opens one whose `seed_signature` is the literal string '0'.
CREATE TABLE IF NOT EXISTS chain_segment (
    id               uuid        PRIMARY KEY,
    company_id       uuid        NOT NULL REFERENCES company (id),
    cash_register_id uuid        NOT NULL REFERENCES cash_register (id),
    signing_key_id   uuid        NOT NULL REFERENCES signing_key (id),
    -- Literal '0' for the head of a register's first chain (AC-6). Never NULL, never empty.
    seed_signature   text        NOT NULL CHECK (char_length(seed_signature) >= 1),
    opened_at        timestamptz NOT NULL,
    closed_at        timestamptz
);
CREATE INDEX IF NOT EXISTS chain_segment_register_idx ON chain_segment (company_id, cash_register_id);


-- ---------------------------------------------------------------------------
-- The consecutive number counter (AC-5, P-D6).
--
-- Deliberately NOT a Postgres SEQUENCE or IDENTITY: a sequence rolls FORWARD on rollback and
-- leaves gaps, and § 64 nr. 2 litra b requires the series to be gap-free. The counter is a row,
-- allocated with SELECT ... FOR UPDATE / UPDATE ... RETURNING inside the caller's finalisation
-- transaction, so a rolled-back finalisation consumes no number.
--
-- SCOPE IS PER CVR (per company), spanning registers — not per register. That is the correction
-- item 2a exists for. The company_id primary key is what enforces it.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS consecutive_number_counter (
    company_id uuid   PRIMARY KEY REFERENCES company (id),
    next_value bigint NOT NULL DEFAULT 1 CHECK (next_value >= 1)
);


-- ---------------------------------------------------------------------------
-- The journal (AC-1, AC-2, J-01, J-14 stk. 2). APPEND ONLY.
--
-- Enforcement of append-only in application code, and the lint that proves it, belong to U-1.
-- Database-level GRANTs and backup posture are SPEC O-4's named residue and are NOT here.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS journal_event (
    -- THE DEDUP KEY. Minted by the CLIENT, at the user action, as a UUID v7. It is what makes
    -- replay idempotent (AC-2) and offline capture possible (C3). No server-side autoincrement is
    -- load-bearing in business logic.
    event_id         uuid        PRIMARY KEY,
    company_id       uuid        NOT NULL REFERENCES company (id),
    location_id      uuid        REFERENCES location (id),
    cash_register_id uuid        REFERENCES cash_register (id),
    employee_id      uuid        REFERENCES employee (id),
    -- The ten event types of PLAN.md §4.3. Adding an eleventh is a migration, on purpose.
    event_type       text        NOT NULL CHECK (event_type IN (
                         'sale.started',
                         'sale.line_added',
                         'sale.discontinued',
                         'sale.finalised',
                         'correction.recorded',
                         'void.recorded',
                         'report.x_generated',
                         'report.z_generated',
                         'system.clock_adjusted',
                         'training.registration'
                     )),
    -- THE TRUTH. A UTC instant. Never ordered by (see the header note on DST).
    occurred_at      timestamptz NOT NULL,
    recorded_at      timestamptz NOT NULL DEFAULT now(),
    payload          jsonb       NOT NULL,
    schema_version   integer     NOT NULL CHECK (schema_version >= 1),

    -- TWO DIFFERENT SAF-T FIELDS, and PLAN.md §4.3 conflated them (S-2, 2026-09-02). They are two
    -- columns here because they hold two different things, and a single `saft_event_code` column
    -- would mislead U-6:
    --
    --   saft_predefined_basic_id — a `predefinedBasicID` on a `basics` row of `basicType` 13.
    --     This is where the 13xxx values live. U10 is CLOSED (Code list v1.3.0, extracted with
    --     `pdftotext -raw`, cross-checked against technical description v1.5.3 §5.2): 13008 =
    --     X report, 13009 = Z report, 13017/13023/13024 = training. Full table in
    --     `tools/authority/README.md` §Correction 5.
    --     TEXT, not integer: XSD v1.0.4 line 305 types `predefinedBasicID` as **String9**. The
    --     range guard below preserves the 13001-13028 meaning without pretending the field is
    --     numeric — the same field on `transaction_payment` is text for the same reason.
    --
    --   saft_event_type — SAF-T's `eventType`, which is a FREE IdentificationString36, not an
    --     enumeration. v1.5.3's own example is the string `DRAWOPEN`; the vendored sample export
    --     uses `104`. There is no 13xxx code here.
    --
    -- Both are nullable and unpopulated at U-0. U-6 owns the mapping; the constant table lives in
    -- `src/contract/types.ts`.
    saft_predefined_basic_id text CHECK (
                                 saft_predefined_basic_id ~ '^[0-9]{5}$'
                             AND saft_predefined_basic_id::integer BETWEEN 13001 AND 13028
                             ),
    saft_event_type          text    CHECK (char_length(saft_event_type) BETWEEN 1 AND 36)
);
CREATE INDEX IF NOT EXISTS journal_event_company_register_idx
    ON journal_event (company_id, cash_register_id);
CREATE INDEX IF NOT EXISTS journal_event_type_idx ON journal_event (company_id, event_type);


CREATE TABLE IF NOT EXISTS journal_transaction (
    id                      uuid        PRIMARY KEY,

    -- Provenance link back to the `sale.finalised` / `correction.recorded` / `void.recorded`
    -- event that produced this row. NOT in PLAN.md §4.2's literal column list — added by U-0 and
    -- flagged, because no unit after U-0 owns `db/migrations/`, so a missing link could not be
    -- added later without replanning. UNIQUE is what makes replay idempotent at this table (AC-2).
    event_id                uuid        NOT NULL UNIQUE REFERENCES journal_event (event_id),

    company_id              uuid        NOT NULL REFERENCES company (id),
    cash_register_id        uuid        NOT NULL REFERENCES cash_register (id),

    -- SERVER-minted, per CVR, at finalisation immediately before signing. On REPLAY this is READ
    -- FROM THE EVENT and NEVER RE-ALLOCATED — a replay that re-derives `nr` fails AC-2 the moment
    -- two registers interleave. Text, not bigint: SAF-T `nr` is an IdentificationString36 and the
    -- signed string carries it verbatim. The counter that produces it is bigint; the rendering to
    -- text happens once, at allocation.
    nr                      text        NOT NULL CHECK (char_length(nr) BETWEEN 1 AND 36),

    -- CLIENT-minted (may equal the event id — a canonical UUID string is exactly 36 characters,
    -- so it fits IdentificationString36 without truncation). Replayed as data.
    trans_id                text        NOT NULL CHECK (char_length(trans_id) BETWEEN 1 AND 36),

    trans_type              text        NOT NULL,

    -- The Europe/Copenhagen RENDERING used to build the signed string. `date` and `time`, not
    -- `timestamptz`: these two are display-shaped values that must reproduce byte-for-byte in
    -- year four, and they are deliberately NOT the truth. `journal_event.occurred_at` is.
    trans_date              date        NOT NULL,
    -- ⚠️ Unqualified `time` is time(6) and SILENTLY ACCEPTS a fraction: '12:34:56.789' round-trips
    -- intact. §4.4 fixes the format at hh:mm:ss, so a stray fraction yields a signed string that
    -- no longer re-derives from the row. The CHECK rejects it instead.
    -- *** NOT time(0): that ROUNDS FORWARD *** — '12:34:56.789'::time(0) is 12:34:57, which would
    -- silently move a transaction into the next second rather than refuse it.
    trans_time              time        NOT NULL CHECK (
                                            extract(second from trans_time) = floor(extract(second from trans_time))
                                        ),

    emp_id                  text        NOT NULL CHECK (char_length(emp_id) BETWEEN 1 AND 36),

    -- Money: minor units, always positive. The sign is carried by `amnt_tp` (P-D7, confirmed by
    -- S-2). The authority applies abs() before applying the sign, so a leading '-' is SILENTLY
    -- swallowed and the XSD will not catch it (Amount2decimals has no minInclusive). The CHECK
    -- below is the schema's half of that guard; U-4 must reject a negative magnitude at the
    -- application boundary as well, because the published format never will.
    trans_amnt_in_minor     bigint      NOT NULL CHECK (trans_amnt_in_minor >= 0),
    trans_amnt_ex_minor     bigint      NOT NULL CHECK (trans_amnt_ex_minor >= 0),
    -- ISO 4217 shape. Deliberately LOOSER than the XSD: v1.0.4's `Currencycode` enumerates only
    -- DKK and EUR, so anything else is storable here but not exportable. Recorded rather than
    -- enforced — a too-tight CHECK on our own storage is the `register_id` mistake again, and the
    -- export boundary is U-6's to police.
    currency                text        NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    -- C = revenue increase (sale), D = revenue decrease (return). NOT one of the 11 signed fields,
    -- so the signature does not distinguish a return from an equivalent sale.
    amnt_tp                 text        NOT NULL CHECK (amnt_tp IN ('C', 'D')),

    void_transaction        boolean     NOT NULL DEFAULT false,
    training_id             text,

    -- The signature trail. `signed_message` is persisted VERBATIM (P-D8) so a signature stays
    -- re-verifiable in year four by someone who does not have our formatter.
    -- String999, per XSD v1.0.4 (`<xsd:element name="signature" type="String999"/>`). RSA-3072
    -- base64 is 512 characters (384 bytes; 684 would be RSA-4096 — corrected 2026-09-03 at the U-2
    -- build, which pinned 512 in a test), so the bound is never reached in practice — but `previous_signature`
    -- is an INDEX KEY below, and an unbounded value there fails with `index row size exceeds btree
    -- maximum` rather than a clean constraint violation.
    signature               text        NOT NULL CHECK (char_length(signature) BETWEEN 1 AND 999),
    previous_signature      text        NOT NULL CHECK (char_length(previous_signature) BETWEEN 1 AND 999),
    signed_message          text        NOT NULL,
    signing_key_id          uuid        NOT NULL REFERENCES signing_key (id),
    chain_segment_id        uuid        NOT NULL REFERENCES chain_segment (id),

    -- SHA-256 (lowercase hex) of the deterministic receipt render (P-D5). It is protected by the
    -- append-only journal. It is *** NOT *** itself covered by the OCES3 signature — the signed
    -- string is fixed at 11 fields by AC-8 and a twelfth would fail AC-7.
    --
    -- ⚠️ CORRECTED 2026-09-03 (D-14). This comment used to read "Nullable: U-5 writes it." That is
    -- UNBUILDABLE: U-5 writing it later is an UPDATE of a journal row, which AC-1 forbids and U-1's
    -- append-only guard now refuses at runtime. The receipt is a deterministic pure function of
    -- SIGNED transaction data, so it is rendered INSIDE finalisation, between `sign` and `append`,
    -- and `receipt_digest` is an APPEND-TIME INPUT. See CONTRACT §7.4. The column stays nullable
    -- only for rows written before U-5 lands; once wave C is complete a non-null digest is expected
    -- on every finalised transaction.
    receipt_digest          text        CHECK (receipt_digest ~ '^[0-9a-f]{64}$'),

    -- C-05, ratified in SPEC §2 as a PRODUCT DECISION. SAF-T requires it at no published version
    -- through v1.5.3; `refID` is not a correction pointer. It may never be described as a
    -- compliance requirement, nor its absence as a gap.
    corrects_transaction_id uuid        REFERENCES journal_transaction (id),
    correction_kind         text        CHECK (correction_kind IN ('full_cancellation', 'partial_refund')),

    started_at              timestamptz,
    finalised_at            timestamptz NOT NULL,

    -- AC-5: one gap-free series per CVR, spanning registers.
    UNIQUE (company_id, nr),
    -- The client-minted transaction identity is unique within a CVR.
    UNIQUE (company_id, trans_id),
    -- AC-6 chain-fork detection, WITHIN a segment. This one catches the case the partial index
    -- below cannot: two transactions in the SAME segment both claiming the chain head — i.e. a
    -- segment with two heads. Both are needed; see the index comment.
    UNIQUE (chain_segment_id, previous_signature),
    -- A correction_kind without a target, or a target without a kind, is not a state we can
    -- describe (C-04 needs both to tell a full cancellation from a partial refund).
    CHECK ((corrects_transaction_id IS NULL) = (correction_kind IS NULL))
);
CREATE INDEX IF NOT EXISTS journal_transaction_chain_idx
    ON journal_transaction (company_id, cash_register_id, chain_segment_id);
CREATE INDEX IF NOT EXISTS journal_transaction_corrects_idx
    ON journal_transaction (corrects_transaction_id);
CREATE INDEX IF NOT EXISTS journal_transaction_signing_key_idx
    ON journal_transaction (signing_key_id);

-- AC-6 chain-fork detection, ACROSS segments — the other half of the guard.
--
-- The table-level UNIQUE (chain_segment_id, previous_signature) is scoped to one segment, so a
-- segment-2 transaction claiming a predecessor signature that lives in segment 1 slips past it.
-- Proven empirically before this index was written, not assumed.
--
-- Unreachable today, because a rotated segment reseeds at the literal '0'. But *** U16 — chain
-- behaviour across certificate rotation — IS EXPLICITLY OPEN ***, and if it is later answered
-- "a rotated segment continues from the prior segment's last signature", the gap goes live in a
-- file no unit after U-0 owns.
--
-- This index is U16-AGNOSTIC, which is the point. Check both readings:
--   * reseed-at-'0'          — every segment head carries '0' and is exempted by the WHERE, while
--                              non-head predecessors stay unique per register.
--   * continue-from-previous — segment 2's head carries segment 1's last signature, which is
--                              unique within the register and is therefore correctly guarded.
--
-- *** BOTH CONSTRAINTS ARE KEPT, DELIBERATELY. *** Replacing the table-level UNIQUE with this
-- index alone would newly ACCEPT two transactions in one segment both seeding '0' — a segment with
-- two heads — because the WHERE clause exempts exactly those rows. Verified by probe across all
-- four fork cases. Together they reject every fork and accept only legitimate multi-segment seeding.
--
-- ⚠️ The '0' literal here is `CHAIN_HEAD_SEED` in `src/contract/types.ts`. Plain SQL cannot
-- reference a TypeScript constant, so a test asserts the two agree rather than trusting this note.
CREATE UNIQUE INDEX IF NOT EXISTS journal_transaction_chain_fork_idx
    ON journal_transaction (cash_register_id, previous_signature)
    WHERE previous_signature <> '0';


CREATE TABLE IF NOT EXISTS transaction_line (
    id                  uuid    PRIMARY KEY,
    transaction_id      uuid    NOT NULL REFERENCES journal_transaction (id),
    -- SAF-T ctLine `nr` — the line's sequence within the transaction.
    nr                  text    NOT NULL CHECK (char_length(nr) BETWEEN 1 AND 36),
    line_id             text    NOT NULL CHECK (char_length(line_id) BETWEEN 1 AND 36),
    line_type           text    NOT NULL CHECK (char_length(line_type) BETWEEN 1 AND 36),
    line_amnt_in_minor  bigint  NOT NULL CHECK (line_amnt_in_minor >= 0),
    line_amnt_ex_minor  bigint  NOT NULL CHECK (line_amnt_ex_minor >= 0),
    amnt_tp             text    NOT NULL CHECK (amnt_tp IN ('C', 'D')),
    art_id              text    CHECK (char_length(art_id) BETWEEN 1 AND 36),
    -- SAF-T Amount6decimals. `numeric` is EXACT — it is not a float, and it is read into
    -- TypeScript as a string, never a number. Quantity, not money, so it is not minor units.
    -- Unsigned for the same reason every amount is (P-D7): the magnitude is a magnitude, and the
    -- sign lives on `amnt_tp`.
    qnt                 numeric(24, 6) CHECK (qnt >= 0),
    -- THE RULE AS APPLIED, ON THE LINE (AC-3, C7, R-10). This is what lets a historical receipt
    -- re-derive exactly after a VAT-rate change: the rate is not looked up at read time.
    tax_rule            jsonb   NOT NULL,
    UNIQUE (transaction_id, nr)
);
CREATE INDEX IF NOT EXISTS transaction_line_transaction_idx ON transaction_line (transaction_id);


-- The SAF-T `payment` sequence, XSD v1.0.4 lines 1089-1113, in schema order:
--   paymentType (IdentificationString36, required) · paidAmnt (Amount2decimals, required) ·
--   empID (IdentificationString36, *** REQUIRED — no minOccurs="0" ***) · curCode (optional) ·
--   exchRt (optional) · paymentRefID (String999, optional) · accID (optional).
--
-- 🛑 PLAN.md §4.2 says `payment_code` (12001-12999). *** THE PLAN IS WRONG ***, in exactly the way
-- S-2 corrected for event codes: it conflates two different fields. Confirmed against the
-- authority's own sample export, which a 12001-12999 CHECK would have REJECTED:
--
--     <payment><paymentType>101</paymentType><paidAmnt>50.00</paidAmnt><empID>1002</empID></payment>
--     <basic><basicType>12</basicType><basicID>101</basicID>
--            <predefinedBasicID>12001</predefinedBasicID><basicDesc>Kontantbetaling</basicDesc></basic>
--
-- `paymentType` is a POINTER: it carries the supplier's own `basicID` (here `101`), which resolves
-- to a `basics` row of `basicType` 12. The 12xxx value lives on THAT row, as `predefinedBasicID`.
-- Two fields, two columns — mirroring the split on `journal_event`.
CREATE TABLE IF NOT EXISTS transaction_payment (
    id                  uuid    PRIMARY KEY,
    transaction_id      uuid    NOT NULL REFERENCES journal_transaction (id),

    -- SAF-T `paymentType`. The supplier-chosen `basicID` of a `basics` row of `basicType` 12 —
    -- NOT a 12xxx code. Free IdentificationString36; the sample uses `101`.
    payment_type        text    NOT NULL CHECK (char_length(payment_type) BETWEEN 1 AND 36),

    -- The `predefinedBasicID` on the `basics` row that `payment_type` points at (J-18). This is
    -- where the 12001-12999 domain actually lives. Text, because XSD v1.0.4 line 305 types
    -- `predefinedBasicID` as String9. Nullable and unpopulated at U-0 — U-6 owns the mapping,
    -- exactly as for the identically named column on `journal_event`.
    saft_predefined_basic_id text CHECK (
                                 saft_predefined_basic_id ~ '^[0-9]{5}$'
                             AND saft_predefined_basic_id::integer BETWEEN 12001 AND 12999
                             ),

    -- SAF-T `paidAmnt`. Minor units, unsigned (P-D7).
    amount_minor        bigint  NOT NULL CHECK (amount_minor >= 0),

    -- SAF-T `empID`, REQUIRED on every payment by the XSD and present on all three in the sample.
    -- A separate column rather than an inference from `journal_transaction.emp_id`: at café scale
    -- they will usually agree, but "usually agree" is not something a schema nobody can amend
    -- later should assume on our behalf.
    emp_id              text    NOT NULL CHECK (char_length(emp_id) BETWEEN 1 AND 36),

    -- SAF-T `curCode` / `exchRt`, both optional. Present because a foreign-currency tender IS
    -- representable in SAF-T. NULL means "the transaction's own currency" — the transaction is
    -- still where currency is carried by default, which remains the right call for
    -- `transaction_line` (the XSD has no per-line curCode at all).
    cur_code            text    CHECK (cur_code ~ '^[A-Z]{3}$'),
    exch_rt             numeric(24, 6) CHECK (exch_rt >= 0),

    -- SAF-T `paymentRefID` (String999) — the digital-payment reference (J-21, X-04).
    digital_payment_ref text    CHECK (char_length(digital_payment_ref) BETWEEN 1 AND 999)
);
CREATE INDEX IF NOT EXISTS transaction_payment_transaction_idx ON transaction_payment (transaction_id);


CREATE TABLE IF NOT EXISTS rendered_receipt (
    id               uuid        PRIMARY KEY,
    transaction_id   uuid        NOT NULL REFERENCES journal_transaction (id),
    bytes            bytea       NOT NULL,
    content_type     text        NOT NULL,
    -- Stored WITH the bytes: a render is only reproducible against the renderer that made it.
    renderer_version text        NOT NULL,
    rendered_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (transaction_id, renderer_version)
);


-- ---------------------------------------------------------------------------
-- Projections (AC-2, J-21, J-25). DERIVED ONLY.
--
-- These are pure functions of the event stream (P-D4) and are rebuilt synchronously inside the
-- finalisation transaction. Nothing may be read from here that cannot be recomputed from the
-- journal. `business_date` is the Europe/Copenhagen `trans_date`, matching the signed string.
--
-- These three are mutable, and they are rebuilt rather than edited.
--
-- ⚠️ CORRECTED 2026-09-03 (D-15/F-7). This used to read "These three are the ONLY tables in this
-- schema that a later unit may legitimately UPDATE or DELETE." That is FALSE, and a coder
-- implementing it literally would build a guard that breaks U-3: §7.6 REQUIRES
-- `UPDATE consecutive_number_counter ... RETURNING`, and AC-11 REQUIRES setting
-- `chain_segment.closed_at`. The real rule is an allowlist of five PROTECTED journal tables --
-- journal_event, journal_transaction, transaction_line, transaction_payment, rendered_receipt --
-- which no application code path may UPDATE or DELETE. Everything else, including the counter,
-- the chain segments and the dimension tables, stays mutable. See docs/CONTRACT.md §7.5.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS proj_register_day_totals (
    company_id        uuid   NOT NULL,
    cash_register_id  uuid   NOT NULL,
    business_date     date   NOT NULL,
    currency          text   NOT NULL,
    total_in_minor    bigint NOT NULL,
    total_ex_minor    bigint NOT NULL,
    transaction_count bigint NOT NULL,
    PRIMARY KEY (company_id, cash_register_id, business_date, currency)
);

-- Keyed on `payment_type`, not a 12xxx code — it inherits `transaction_payment`'s correction, and
-- the tender's identity is the supplier's own `basicID`, which is what a Z report groups by.
CREATE TABLE IF NOT EXISTS proj_tender_totals (
    company_id        uuid   NOT NULL,
    cash_register_id  uuid   NOT NULL,
    business_date     date   NOT NULL,
    payment_type      text   NOT NULL,
    currency          text   NOT NULL,
    total_minor       bigint NOT NULL,
    payment_count     bigint NOT NULL,
    PRIMARY KEY (company_id, cash_register_id, business_date, payment_type, currency)
);

CREATE TABLE IF NOT EXISTS proj_seller_totals (
    company_id        uuid   NOT NULL,
    cash_register_id  uuid   NOT NULL,
    business_date     date   NOT NULL,
    emp_id            text   NOT NULL,
    currency          text   NOT NULL,
    total_in_minor    bigint NOT NULL,
    total_ex_minor    bigint NOT NULL,
    transaction_count bigint NOT NULL,
    PRIMARY KEY (company_id, cash_register_id, business_date, emp_id, currency)
);

-- `schema_migrations` (PLAN.md §4.2, runner bookkeeping) is bootstrapped by `db/migrate.ts`
-- before any migration runs, so that the runner can record this file itself.
