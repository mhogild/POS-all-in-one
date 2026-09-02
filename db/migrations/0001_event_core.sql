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
    register_id          text        NOT NULL CHECK (char_length(register_id) BETWEEN 1 AND 36),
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
    --   saft_predefined_basic_id — an integer `predefinedBasicID` on a `basics` row of
    --     `basicType` 13. This is where the 13xxx values live. U10 is CLOSED (Code list v1.3.0,
    --     extracted with `pdftotext -raw`, cross-checked against technical description v1.5.3
    --     §5.2): 13008 = X report, 13009 = Z report, 13017/13023/13024 = training. The full table
    --     is in `tools/authority/README.md` §Correction 5.
    --
    --   saft_event_type — SAF-T's `eventType`, which is a FREE IdentificationString36, not an
    --     enumeration. v1.5.3's own example is the string `DRAWOPEN`; the vendored sample export
    --     uses `104`. There is no 13xxx code here.
    --
    -- Both are nullable and unpopulated at U-0. U-6 owns the mapping; the constant table lives in
    -- `src/contract/types.ts`.
    saft_predefined_basic_id integer CHECK (saft_predefined_basic_id BETWEEN 13001 AND 13028),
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
    trans_time              time        NOT NULL,

    emp_id                  text        NOT NULL CHECK (char_length(emp_id) BETWEEN 1 AND 36),

    -- Money: minor units, always positive. The sign is carried by `amnt_tp` (P-D7, confirmed by
    -- S-2). The authority applies abs() before applying the sign, so a leading '-' is SILENTLY
    -- swallowed and the XSD will not catch it (Amount2decimals has no minInclusive). The CHECK
    -- below is the schema's half of that guard; U-4 must reject a negative magnitude at the
    -- application boundary as well, because the published format never will.
    trans_amnt_in_minor     bigint      NOT NULL CHECK (trans_amnt_in_minor >= 0),
    trans_amnt_ex_minor     bigint      NOT NULL CHECK (trans_amnt_ex_minor >= 0),
    currency                text        NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    -- C = revenue increase (sale), D = revenue decrease (return). NOT one of the 11 signed fields,
    -- so the signature does not distinguish a return from an equivalent sale.
    amnt_tp                 text        NOT NULL CHECK (amnt_tp IN ('C', 'D')),

    void_transaction        boolean     NOT NULL DEFAULT false,
    training_id             text,

    -- The signature trail. `signed_message` is persisted VERBATIM (P-D8) so a signature stays
    -- re-verifiable in year four by someone who does not have our formatter.
    signature               text        NOT NULL,
    previous_signature      text        NOT NULL CHECK (char_length(previous_signature) >= 1),
    signed_message          text        NOT NULL,
    signing_key_id          uuid        NOT NULL REFERENCES signing_key (id),
    chain_segment_id        uuid        NOT NULL REFERENCES chain_segment (id),

    -- SHA-256 (lowercase hex) of the deterministic receipt render (P-D5). It is protected by the
    -- append-only journal. It is *** NOT *** itself covered by the OCES3 signature — the signed
    -- string is fixed at 11 fields by AC-8 and a twelfth would fail AC-7. Nullable: U-5 writes it.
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
    qnt                 numeric(24, 6),
    -- THE RULE AS APPLIED, ON THE LINE (AC-3, C7, R-10). This is what lets a historical receipt
    -- re-derive exactly after a VAT-rate change: the rate is not looked up at read time.
    tax_rule            jsonb   NOT NULL,
    UNIQUE (transaction_id, nr)
);
CREATE INDEX IF NOT EXISTS transaction_line_transaction_idx ON transaction_line (transaction_id);


CREATE TABLE IF NOT EXISTS transaction_payment (
    id                  uuid    PRIMARY KEY,
    transaction_id      uuid    NOT NULL REFERENCES journal_transaction (id),
    -- SAF-T payment-method domain (J-18). The range is checked here; the individual codes are
    -- U-6's to map, not U-0's to enumerate.
    payment_code        integer NOT NULL CHECK (payment_code BETWEEN 12001 AND 12999),
    -- Minor units, in `journal_transaction.currency` — currency is carried once, on the
    -- transaction, rather than repeated per payment where it could drift.
    amount_minor        bigint  NOT NULL CHECK (amount_minor >= 0),
    digital_payment_ref text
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
-- These three are the ONLY tables in this schema that a later unit may legitimately UPDATE or
-- DELETE. The journal tables are not.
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

CREATE TABLE IF NOT EXISTS proj_tender_totals (
    company_id        uuid    NOT NULL,
    cash_register_id  uuid    NOT NULL,
    business_date     date    NOT NULL,
    payment_code      integer NOT NULL,
    currency          text    NOT NULL,
    total_minor       bigint  NOT NULL,
    payment_count     bigint  NOT NULL,
    PRIMARY KEY (company_id, cash_register_id, business_date, payment_code, currency)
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
