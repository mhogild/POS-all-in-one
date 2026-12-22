# ERD — the event core

**Item 2b, build unit U-6. This is the project's first ERD**, and it is 2b's deliverable
(SPEC **AC-16**, PLAN §6 U-6). `docs/ARCHITECTURE.md` said *"no ERD yet, and that is correct —
the first one is item 2b's deliverable, drawn from the frozen event contract."* This is it.

**Drawn from:** `docs/CONTRACT.md` **v1.3.0** (the frozen contract, §3; drawn at v1.2.0 and brought up to v1.3.0 with `0002`),
**re-checked against v1.6.0** at the item-2b checkpoint (2026-09-30) — contract 1.4.0…1.6.0 (U-4b, U-4c, U-4d) added
behaviour and no migration, so no table or column changed · **re-checked against v1.10.0 (S-U-A)**
(2026-10-04) — migration `0006` adds `company.tax_registration_country` and five tables, drawn in §3 ·
**re-checked against v1.11.0 (S-U-6)** (2026-10-04) — migration `0008` makes `journal_event.saft_event_type`
NOT NULL; no table or column added · **re-checked against the employee master-data migration (item 5,
S-U1a; contract bump numbered at merge)** (2026-10-10) — `0009` adds four `employee` columns, drawn in §3 ·
**re-checked against the employee-credential migration (item 5, U-A2a; contract 1.17.0, numbered at merge)**
(2026-10-11) — `0010` adds the `employee_credential` table, drawn in §3, and widens `journal_event`'s
event-type CHECK to fourteen ·
**re-checked against v1.19.0 (U-K6)** (2026-10-10) — migration `0011`
adds `transaction_line.art_group_id` and `transaction_line.ppu`, drawn in §2; no table added ·
**re-checked against v1.34.0 (item 7, U-D14; numbered at merge, main took 1.33.0 at row 76)** (2026-12-01) — migration `0013` widens `journal_event`'s event-type
CHECK to seventeen (`drawer.state_corrected`); no table or column added · **re-checked against v1.27.0 (item 7, U-D1)**
(2026-11-01) — migration `0012` widens `journal_event`'s event-type
CHECK to sixteen (`drawer.opened`, `drawer.closed`); no table or column added ·
**re-checked against v1.35.0 (item 6, U-T1 and the U-T7 index)** (2026-12-19) — migration `0014` widens `journal_event`'s
event-type CHECK to twenty-three (the six open-order types) and `0015` adds one partial expression index on
`journal_event`; no table or column added ·
**re-checked against the variant SKU migration (market-critic P1 item 5)** (2026-12-19) — `0016` adds
`catalogue_variant.sku` and its partial unique index, drawn in §7; contract unchanged ·
**re-checked against v1.36.0 (item 8, U-K1)** (2026-12-22) — migration `0017` widens `journal_event`'s
event-type CHECK to twenty-four (the kitchen done-ack); no table or column added ·
**checked against:** the schema `db/migrations/0001_event_core.sql`,
`db/migrations/0002_saft_and_replay_corrections.sql`, `db/migrations/0003_journal_immutability.sql`,
`db/migrations/0004_role_grants.sql` (neither adds a table or column),
`db/migrations/0005_catalogue.sql` (item 3, build unit U-C1; drawn in §7),
`db/migrations/0006_saft_master_data.sql` (item 16, build unit S-U-A; drawn in §3),
`db/migrations/0007_catalogue_presentation.sql` (item 3, build unit U-C7; new catalogue columns, drawn
in §7) and
`db/migrations/0008_journal_event_saft_event_type_not_null.sql` (item 16, build unit S-U-6; one `SET NOT
NULL`, noted on `journal_event` below) and
`db/migrations/0009_employee_master_data.sql` (item 5, build unit S-U1a; four `employee` columns, one
trigger, a column-level UPDATE grant; drawn in §3) and
`db/migrations/0010_employee_credential_and_auth_events.sql` (item 5, build unit U-A2a; the
`employee_credential` table, drawn in §3, and the event-type CHECK widened to fourteen types) build together,
as they actually stand.
`db/migrations/0011_transaction_line_art_group_ppu.sql` (item 4, build unit U-K6; two nullable columns on
`transaction_line`, drawn in §2) and
`db/migrations/0013_drawer_state_corrected_event_type.sql` (item 7, build unit U-D14, 1.34.0 at merge; CHECK-only, seventeenth type) ·
`db/migrations/0012_drawer_event_types.sql` (item 7, build unit U-D1; CHECK-only, the event-type CHECK widened to
sixteen types; no table or column) and
`db/migrations/0014_open_order_event_types.sql` (item 6, build unit U-T1, 1.35.0 at merge; CHECK-only, twenty-three types) ·
`db/migrations/0015_open_orders_index.sql` (item 6, the U-T7 index unit, D-1203; index-only) and
`db/migrations/0016_variant_sku.sql` (market-critic P1 item 5; one `catalogue_variant` column) and
`db/migrations/0017_kitchen_ticket_done.sql` (item 8, build unit U-K1, 1.36.0; CHECK-only, twenty-fourth type) build
together, as they actually stand.

> **This file is machine-checked.** `tests/compliance/field-contract.test.ts` parses **every**
> migration, applies each later `ALTER TABLE` to the tables `0001` creates, and asserts:
>
> * the set of tables in the "Every table" list below equals the set of tables in the schema;
> * every entity drawn with attributes draws **exactly** the columns that table has, by name, in
>   both directions. A column a migration adds and this file does not draw fails the suite, and so
>   does a drawn column that does not exist. Types and quoted comments are still prose to the test;
> * every file in `db/migrations/` is named in this document;
> * every `table.column` named in `docs/COMPLIANCE-MAP.md` exists.
>
> A new migration therefore moves this file and the test in the same commit.

---

## 1. The whole schema, relationships only

**32 tables.** Twenty-eight are joined by foreign keys: the twelve of the event core, the five SAF-T
master-data tables of item 16 (`0006`, attributes in §3) and item 5's `employee_credential` (`0010`,
attributes in §3) drawn here, and the ten `catalogue_*` tables of item 3, which this diagram leaves out
and §7 draws on their own. The three
`proj_*` projections have **no foreign keys at all**, deliberately — they are derived, rebuilt rather than edited, and nothing may be read
from them that cannot be recomputed from the journal (P-D4). `schema_migrations` is runner
bookkeeping and stands alone. *(The count is asserted by the test against the parsed migration, so
it cannot drift.)*

```mermaid
erDiagram
    COMPANY                     ||--o{ LOCATION                   : "operates"
    COMPANY                     ||--o{ CASH_REGISTER              : "owns"
    LOCATION                    ||--o{ CASH_REGISTER              : "houses"
    COMPANY                     ||--o{ EMPLOYEE                   : "employs"
    EMPLOYEE                    ||--o| EMPLOYEE_CREDENTIAL        : "holds at most one PIN credential"
    COMPANY                     ||--|| CONSECUTIVE_NUMBER_COUNTER : "one counter per CVR"

    COMPANY                     ||--o{ COMPANY_ADDRESS            : "is addressed at"
    LOCATION                    ||--o{ LOCATION_ADDRESS           : "is addressed at"
    COMPANY                     ||--o{ FISCAL_YEAR                : "declares"
    COMPANY                     ||--o{ ACCOUNTING_PERIOD          : "declares"
    COMPANY                     ||--o{ SAFT_BASIC                 : "describes pointers"

    COMPANY                     ||--o{ SIGNING_KEY                : "holds"
    CASH_REGISTER               ||--o{ SIGNING_KEY                : "resolved per register"
    SIGNING_KEY                 ||--o{ CHAIN_SEGMENT              : "opens"
    CASH_REGISTER               ||--o{ CHAIN_SEGMENT              : "one chain per register"

    COMPANY                     ||--o{ JOURNAL_EVENT              : "scopes"
    LOCATION                    ||--o{ JOURNAL_EVENT              : "scopes"
    CASH_REGISTER               ||--o{ JOURNAL_EVENT              : "records"
    EMPLOYEE                    ||--o{ JOURNAL_EVENT              : "performs"

    JOURNAL_EVENT               ||--|| JOURNAL_TRANSACTION        : "finalises into"
    COMPANY                     ||--o{ JOURNAL_TRANSACTION        : "scopes"
    CASH_REGISTER               ||--o{ JOURNAL_TRANSACTION        : "chains"
    SIGNING_KEY                 ||--o{ JOURNAL_TRANSACTION        : "signs"
    CHAIN_SEGMENT               ||--o{ JOURNAL_TRANSACTION        : "contains"
    JOURNAL_TRANSACTION         ||--o{ JOURNAL_TRANSACTION        : "corrects"

    JOURNAL_TRANSACTION         ||--o{ TRANSACTION_LINE           : "itemises"
    JOURNAL_TRANSACTION         ||--o{ TRANSACTION_PAYMENT        : "is tendered by"
    JOURNAL_TRANSACTION         ||--o{ RENDERED_RECEIPT           : "issues"

    PROJ_REGISTER_DAY_TOTALS    }o..o{ JOURNAL_TRANSACTION        : "derived from (no FK)"
    PROJ_TENDER_TOTALS          }o..o{ TRANSACTION_PAYMENT        : "derived from (no FK)"
    PROJ_SELLER_TOTALS          }o..o{ JOURNAL_TRANSACTION        : "derived from (no FK)"

    SCHEMA_MIGRATIONS {
        text version "runner bookkeeping; no relationships"
    }
```

> **`JOURNAL_EVENT ||--|| JOURNAL_TRANSACTION` is one-to-**at-most**-one.** Mermaid has no
> `||--o|`-with-optionality that reads cleanly here. In the schema it is
> `journal_transaction.event_id NOT NULL UNIQUE` → `journal_event(event_id)`: every transaction has
> exactly one originating event, and an event has at most one transaction. Fourteen of the seventeen
> event types (all but `sale.finalised`, `correction.recorded` and `void.recorded`) produce **no** transaction row at
> all (six of the ten at first; corrected 2026-11-01 at merge-queue row 47).

---

## 2. The journal core, with attributes

The five **protected** tables (`docs/CONTRACT.md` §7.5, as corrected by **D-15**): no application
code path may `UPDATE` or `DELETE` any of them.

```mermaid
erDiagram
    JOURNAL_EVENT {
        uuid        event_id                 PK "CLIENT-minted UUID v7. THE DEDUP KEY (AC-2, C3)"
        uuid        company_id               FK ""
        uuid        location_id              FK "nullable"
        uuid        cash_register_id         FK "nullable"
        uuid        employee_id              FK "nullable"
        text        event_type                  "CHECK: the seventeen types of CONTRACT §4 (sixteen until 0013, fourteen until 0012, ten until 0010)"
        timestamptz occurred_at                 "UTC instant. THE TRUTH. Never ordered by"
        timestamptz recorded_at                 "default now()"
        jsonb       payload                     ""
        integer     schema_version              "CHECK >= 1"
        text        saft_predefined_basic_id    "basicType 13. CHECK 13001-13999 since 0002 §5"
        text        saft_event_type             "SAF-T eventType - free string, NOT a code. NOT NULL since 0008"
    }

    JOURNAL_TRANSACTION {
        uuid        id                       PK ""
        uuid        event_id                 FK "NOT NULL UNIQUE - provenance, and AC-2's dedup key"
        uuid        company_id               FK ""
        uuid        cash_register_id         FK ""
        text        nr                          "SERVER, per CVR. UNIQUE(company_id, nr). Signed"
        text        trans_id                    "CLIENT. UNIQUE(company_id, trans_id). Signed"
        text        trans_type                  "pointer to a basics row of basicType 11. CHECK 1..36 since 0002 §1. Signed"
        text        saft_predefined_basic_id    "basicType 11 companion, 0002 §4. Nullable. CHECK 11001-11999"
        date        trans_date                  "Europe/Copenhagen rendering. Signed"
        time        trans_time                  "CHECK whole seconds - hh-mm-ss is signed"
        text        emp_id                      "Signed"
        bigint      trans_amnt_in_minor         "CHECK >= 0. Signed as 2 decimals"
        bigint      trans_amnt_ex_minor         "CHECK >= 0. Signed as 2 decimals"
        text        currency                    "CHECK ISO-4217 shape"
        text        amnt_tp                     "C or D. NOT one of the 11 signed fields"
        boolean     void_transaction            "NOT NULL DEFAULT false"
        boolean     training_id                 "SAF-T trainingID. NOT NULL, NO default, since 0002 §6"
        text        signature                   "base64. CHECK 1..999"
        text        previous_signature          "literal 0 at a chain head. CHECK 1..999"
        text        signed_message              "persisted VERBATIM (P-D8)"
        uuid        signing_key_id           FK ""
        uuid        chain_segment_id         FK ""
        text        receipt_digest              "SHA-256 hex. NOT covered by the OCES3 signature"
        text        receipt_renderer_version    "the version the digest belongs to, 0002 §8. NULL together with the digest"
        uuid        corrects_transaction_id  FK "self-reference. A PRODUCT decision (C-05)"
        text        correction_kind             "full_cancellation or partial_refund"
        timestamptz started_at                  "nullable"
        timestamptz finalised_at                ""
    }

    TRANSACTION_LINE {
        uuid    id                 PK ""
        uuid    transaction_id     FK ""
        text    nr                    "UNIQUE(transaction_id, nr)"
        text    line_id               ""
        text    line_type             "pointer to a basics row of basicType 05"
        bigint  line_amnt_in_minor    "CHECK >= 0"
        bigint  line_amnt_ex_minor    "CHECK >= 0"
        text    amnt_tp               "C or D"
        text    art_id                "nullable"
        text    description           "0002 §3. Nullable, CHECK 1..255. NULL means art_id is the summary"
        numeric qnt                   "numeric(24,6), CHECK >= 0. Read as a STRING, never a number"
        jsonb   tax_rule              "THE RULE AS APPLIED, ON THE LINE (AC-3, C7, R-10)"
        text    art_group_id          "0011. Nullable, CHECK G + 32 hex. SAF-T artGroupID, pointer to basics type 04 (D-161)"
        numeric ppu                   "0011. Nullable numeric(24,6), CHECK >= 0. SAF-T ppu, VAT-inclusive unit price (D-414)"
    }

    TRANSACTION_PAYMENT {
        uuid    id                       PK ""
        uuid    transaction_id           FK ""
        text    nr                          "0002 §2. NOT NULL, CHECK 1..36. UNIQUE(transaction_id, nr)"
        text    payment_type                "SAF-T paymentType - a POINTER, not a 12xxx code"
        text    saft_predefined_basic_id    "basicType 12; CHECK 12001-12999. U-6 maps"
        bigint  amount_minor                "CHECK >= 0"
        text    emp_id                      "NOT NULL - the XSD requires empID per payment"
        text    cur_code                    "nullable; NULL means the transaction's currency"
        numeric exch_rt                     "numeric(24,6), CHECK >= 0"
        text    digital_payment_ref         "SAF-T paymentRefID (X-04)"
    }

    RENDERED_RECEIPT {
        uuid        id               PK ""
        uuid        transaction_id   FK ""
        bytea       bytes               ""
        text        content_type        ""
        text        renderer_version    "UNIQUE(transaction_id, renderer_version)"
        timestamptz rendered_at         ""
    }

    JOURNAL_EVENT       ||--|| JOURNAL_TRANSACTION : "event_id"
    JOURNAL_TRANSACTION ||--o{ TRANSACTION_LINE    : "transaction_id"
    JOURNAL_TRANSACTION ||--o{ TRANSACTION_PAYMENT : "transaction_id"
    JOURNAL_TRANSACTION ||--o{ RENDERED_RECEIPT    : "transaction_id"
    JOURNAL_TRANSACTION ||--o{ JOURNAL_TRANSACTION : "corrects_transaction_id"
```

### The three constraints a reader will look for, and where they are

| What it guarantees | Where |
|---|---|
| One gap-free consecutive series **per CVR**, spanning registers (**AC-5**, J-04) | `UNIQUE (company_id, nr)` + `consecutive_number_counter.company_id` **PK** |
| No chain fork **inside** a segment — including a segment with two heads | `UNIQUE (chain_segment_id, previous_signature)` |
| No chain fork **across** segments (goes live only if **U16** is answered "continue") | partial unique index `journal_transaction_chain_fork_idx` on `(cash_register_id, previous_signature) WHERE previous_signature <> '0'` |

**Both chain constraints are kept and neither subsumes the other** — `docs/CONTRACT.md` §3.3 records
that this was verified by probe across all four fork cases, not reasoned about.

### What migration `0002` changed on these tables

`db/migrations/0002_saft_and_replay_corrections.sql` (build unit U-S1) adds no table. It adds four
columns and changes constraints on existing ones. Each change is proved by a real `INSERT` in
`tests/db/migration-0002.test.ts`.

| § | Change | Source |
|---|---|---|
| 1 | `journal_transaction.trans_type` gains `CHECK (char_length BETWEEN 1 AND 36)`. It is field 4 of the 11 signed fields | U-6 F-8, D-65 |
| 2 | `transaction_payment.nr` added, `NOT NULL`, `CHECK 1..36`, with `UNIQUE (transaction_id, nr)` as the business key. No backfill | D-21 |
| 3 | `transaction_line.description` added, nullable, `CHECK 1..255` | D-44, D-53 |
| 4 | `journal_transaction.saft_predefined_basic_id` added, nullable, `CHECK 11001..11999`. It is the `basicType` 11 companion to `trans_type` | U-6 F-1 |
| 5 | `journal_event.saft_predefined_basic_id` `CHECK` widened from `13001..13028` to `13001..13999`, so it admits `13999` | U-6 F-3 |
| 6 | `journal_transaction.training_id` retyped from nullable `text` to `boolean NOT NULL`. There is no `DEFAULT` and no backfill, unlike `void_transaction`, which is `NOT NULL DEFAULT false` | U-6 F-2, D-75 |
| 7 | `cash_register.register_id` and `employee.emp_id` refuse surrounding whitespace, `;`, CR and LF | D-24 |
| 8 | `journal_transaction.receipt_renderer_version` added, nullable, `CHECK >= 1`, and `NULL` exactly when `receipt_digest` is `NULL` | D-76, D-79 |
| 9 | `nr` on `journal_transaction`, `transaction_line` and `transaction_payment` gains `CHECK (nr ~ '^[1-9][0-9]*$')`, so `ORDER BY char_length(nr), nr COLLATE "C"` is numeric order. Our narrowing inside SAF-T `IdentificationString36`, not a SAF-T rule | D-91, D-92 |

`0002` adds no foreign key, so the relationship diagram in §1 is unchanged.

### What migration `0008` changed on these tables

`db/migrations/0008_journal_event_saft_event_type_not_null.sql` (item 16, build unit S-U-6, F-9) adds no
table, column or foreign key: `journal_event.saft_event_type` becomes **`NOT NULL`** (SAF-T `event/eventType`
is M 1..1). The migration refuses a journal that already holds a NULL there and never backfills. Proved in
`tests/db/migration-saft-event-type.test.ts`.

### What migration `0011` changed on these tables

`db/migrations/0011_transaction_line_art_group_ppu.sql` (item 4, build unit U-K6, SPEC AC-13) adds no table and
no foreign key. It adds two **nullable** columns to `transaction_line`, with no backfill: `art_group_id`
(`CHECK ~ '^G[0-9a-f]{32}$'`, mirroring `catalogue_category.art_group_id`; SAF-T `ctLine/artGroupID`, a pointer
to a `basics` type 04 row, D-161) and `ppu` (`numeric(24,6)`, `CHECK >= 0`; SAF-T `ctLine/ppu`, the
VAT-inclusive unit price as sold, D-414). Payload version 2 carries both (`docs/CONTRACT.md` 1.19.0). Grants are
table-level, so `0004` needed no change. Proved in `tests/core/payload-v2.test.ts`.

---

## 3. The dimensions and the signing material

```mermaid
erDiagram
    COMPANY {
        uuid        id                       PK ""
        text        cvr                         "8 digits. CHECK. This is what reaches companyIdent in the signed string"
        text        name                        ""
        timestamptz created_at                  ""
        text        tax_registration_country    "0006 §1. SAF-T taxRegistrationCountry. Nullable, NO default. CHECK two capitals"
    }

    LOCATION {
        uuid        id         PK ""
        uuid        company_id FK ""
        text        name          ""
        timestamptz created_at    ""
    }

    CASH_REGISTER {
        uuid        id                   PK ""
        uuid        company_id           FK ""
        uuid        location_id          FK ""
        text        register_id             "SAF-T registerID (String100). ONE OF THE 11 SIGNED FIELDS. Field-safe CHECK since 0002 §7"
        text        system_serial_number    "the statutory system serial. NEVER signed"
        timestamptz created_at              "UNIQUE(company_id, register_id)"
    }

    EMPLOYEE {
        uuid        id             PK "immutable (employee master-data trigger)"
        uuid        company_id     FK "immutable"
        text        emp_id            "SAF-T empID. One of the 11 signed fields. UNIQUE(company_id, emp_id). Field-safe CHECK since 0002 §7. Immutable"
        text        name              "nullable. DEPRECATED - never written by src/staff, immutable, not UPDATE-able by pos_app (D-454)"
        timestamptz created_at        "SAF-T dateOfEntry/timeOfEntry, rendered Europe/Copenhagen (D-450). Immutable"
        text        first_name        "SAF-T firstName (String50). NOT NULL, no default. CHECK 1..50 chars"
        text        sur_name          "SAF-T surName (String100). NOT NULL, no default. CHECK 1..100 chars"
        text        role              "NOT NULL DEFAULT staff. CHECK staff or manager. A label only, authorises nothing (D-452)"
        timestamptz deactivated_at    "nullable. One-way - set once, never cleared or moved (D-453, D-463)"
    }

    SIGNING_KEY {
        uuid        id               PK ""
        uuid        company_id       FK "AC-9: resolution is per (company, register). No global cert"
        uuid        cash_register_id FK ""
        text        key_version         "SAF-T keyVersion. UNIQUE(company, register, key_version)"
        text        certificate_pem     "SAF-T certificateData. Identifies US, the leverandoer"
        timestamptz valid_from          ""
        timestamptz valid_to            "nullable"
        timestamptz created_at          ""
    }

    CHAIN_SEGMENT {
        uuid        id               PK ""
        uuid        company_id       FK ""
        uuid        cash_register_id FK ""
        uuid        signing_key_id   FK ""
        text        seed_signature      "literal 0 at a first chain. Keeps U16 open (AC-11)"
        timestamptz opened_at           ""
        timestamptz closed_at           "nullable"
    }

    CONSECUTIVE_NUMBER_COUNTER {
        uuid   company_id PK "PK IS THE SCOPE: per CVR, spanning registers (AC-5)"
        bigint next_value    "CHECK >= 1. UPDATE ... RETURNING inside the caller's transaction"
    }

    COMPANY       ||--o{ LOCATION                   : "company_id"
    COMPANY       ||--o{ CASH_REGISTER              : "company_id"
    LOCATION      ||--o{ CASH_REGISTER              : "location_id"
    COMPANY       ||--o{ EMPLOYEE                   : "company_id"
    COMPANY       ||--o{ SIGNING_KEY                : "company_id"
    CASH_REGISTER ||--o{ SIGNING_KEY                : "cash_register_id"
    SIGNING_KEY   ||--o{ CHAIN_SEGMENT              : "signing_key_id"
    COMPANY       ||--|| CONSECUTIVE_NUMBER_COUNTER : "company_id"

    COMPANY_ADDRESS {
        uuid        id                          PK ""
        uuid        company_id                  FK "UNIQUE(company_id, id)"
        text        streetname                     "String100. CHECK 1..100"
        text        number                         "String20"
        text        building                       "nullable. NULL or 1..20, never empty"
        text        additional_address_details     "nullable. NULL or 1..100"
        text        city                           "String50"
        text        postal_code                    "String20"
        text        region                         "nullable. NULL or 1..50"
        text        country                        "CHECK two capitals. The Countrycode list is enforced at serialisation"
        integer     sort_order                     "CHECK >= 0. Emission order"
        timestamptz archived_at                    "nullable. Archive, never delete. The export emits unarchived rows"
        timestamptz created_at                     ""
    }

    LOCATION_ADDRESS {
        uuid        id                          PK ""
        uuid        company_id                  FK "composite FK (company_id, location_id) to location. No cross-tenant attach"
        uuid        location_id                 FK "backed by the unique index location (company_id, id)"
        text        streetname                     "String100"
        text        number                         "String20"
        text        building                       "nullable. NULL or 1..20"
        text        additional_address_details     "nullable. NULL or 1..100"
        text        city                           "String50"
        text        postal_code                    "String20"
        text        region                         "nullable. NULL or 1..50"
        text        country                        "CHECK two capitals"
        integer     sort_order                     "CHECK >= 0"
        timestamptz archived_at                    "nullable. Unarchived rows only reach the file"
        timestamptz created_at                     ""
    }

    FISCAL_YEAR {
        uuid        id           PK ""
        uuid        company_id   FK "UNIQUE(company_id, fiscal_year), UNIQUE(company_id, start_date)"
        text        fiscal_year     "declared label YYYY or YYYY-YYYY, never computed (D-302)"
        date        start_date      "finite, >= 0001-01-01"
        date        end_date        "finite, >= start_date. The export uses the ONE row containing its window"
        timestamptz created_at      ""
    }

    ACCOUNTING_PERIOD {
        uuid        id             PK ""
        uuid        company_id     FK "no FK to fiscal_year, on purpose (D-302)"
        smallint    period_number     "nullable. 0..999"
        text        period_desc       "nullable. NULL or 1..50"
        date        start_date        "finite, >= 0001-01-01"
        time        start_time        "whole seconds, < 24:00:00"
        date        end_date          "finite"
        time        end_time          "whole seconds, < 24:00:00. End not before start"
        timestamptz created_at        "UNIQUE(company_id, start_date, start_time)"
    }

    SAFT_BASIC {
        uuid        id          PK ""
        uuid        company_id  FK ""
        text        basic_type     "05 (lineType) or 12 (paymentType) only"
        text        basic_id       "the POINTER value. UNIQUE(company_id, basic_id) ACROSS types. Never a Code-list code"
        text        basic_desc     "operator-entered basicDesc, 1..999"
        timestamptz created_at     ""
    }

    COMPANY       ||--o{ COMPANY_ADDRESS            : "company_id"
    LOCATION      ||--o{ LOCATION_ADDRESS           : "(company_id, location_id)"
    EMPLOYEE_CREDENTIAL {
        uuid        employee_id      PK "FK (company_id, employee_id) to employee (company_id, id) - tenant-keyed. One row per employee at most"
        uuid        company_id       FK "NOT NULL"
        text        pin_credential      "the U-A1 encoded form only ($pos-pin$v1$scrypt$...$pv=..$salt$verifier). Peppered; nullable. The ONLY PIN material in the schema. No PIN length stored"
        integer     failed_count        "NOT NULL DEFAULT 0. CONSECUTIVE failures; the lock tier (1/5/15/30 min) is derived from it (D-471)"
        timestamptz locked_until        "nullable. Only when failed_count >= 5. No permanent lock"
        timestamptz set_at              "NULL exactly when pin_credential is NULL"
        boolean     must_set            "NOT NULL DEFAULT true. false requires a credential"
        timestamptz setup_expires_at    "nullable. The self-set window after a reset; only while must_set"
    }

    COMPANY       ||--o{ FISCAL_YEAR                : "company_id"
    COMPANY       ||--o{ ACCOUNTING_PERIOD          : "company_id"
    COMPANY       ||--o{ SAFT_BASIC                 : "company_id"
```

**`cash_register` carries two identifiers and they are never collapsed** (J-06 (a) and (b)).
`register_id` is signed; `system_serial_number` is not. Two values, two obligations, two lifetimes.

**The employee master data (item 5, build unit S-U1a).** `db/migrations/0009_employee_master_data.sql`
adds `first_name` and `sur_name` (NOT NULL, no default: a database already holding an employee row refuses
the migration rather than receive a fabricated name, D-451), `role` (`staff` | `manager`, default `staff`,
a label only until the PIN/authority design is approved) and `deactivated_at` (D-453; the application never
deletes an employee). `created_at` is the SAF-T entry instant (D-450). An `ENABLE ALWAYS` trigger,
`employee_immutable_columns`, refuses any change to `id`, `company_id`, `emp_id`, `created_at` or the
deprecated `name`, and any change to a non-NULL `deactivated_at` (D-463). `pos_app`'s UPDATE on `employee`
is column-level: `first_name`, `sur_name`, `role`, `deactivated_at` only (D-455). On Postgres the identity
columns are therefore refused to `pos_app` by privilege; on a PGlite till by the trigger only, which the
single superuser can drop (D-186). No relationship moves.

**The employee credential (item 5, build unit U-A2a).** `db/migrations/0010_employee_credential_and_auth_events.sql`
adds `employee_credential` (AUTH-DESIGN §1.3, §2): **mutable state, not a journal table** — no trigger, not
one of D-15's five protected tables; the journal events of AUTH-DESIGN §5 are the history. It is separate from
`employee` so a SAF-T or employee read never selects credential material. `pin_credential` holds only the
U-A1 encoded, peppered scrypt verifier (KDF, parameters, salt and pepper version travel inside it); the pepper
is never in the database. The lock columns hold the consecutive failure count and the end of the current lock;
the tier is derived from the count. `(company_id, employee_id)` references `employee (company_id, id)` through
a new unique index `employee_company_id_id_key`, so a cross-tenant credential is refused. `pos_app` holds
`SELECT, INSERT, DELETE` and column-level `UPDATE` of all but `employee_id`/`company_id` on it (a reset clears
the credential, a deactivation deletes it). The same
migration replaces `journal_event`'s event-type CHECK (ten types) with `journal_event_event_type_chk`
(fourteen); no journal row or trigger changes.

**The SAF-T master data (item 16, build unit S-U-A).** `db/migrations/0006_saft_master_data.sql` adds
one nullable column, `company.tax_registration_country`, and five tables: `company_address`,
`location_address`, `fiscal_year`, `accounting_period` and `saft_basic` (decisions D-302…D-305). They hold
facts the operator declares and the export only reads: none has a default, and an absent value is a named
export gap, never a guess. `pos_app` holds **SELECT only** on the five tables; rows are entered through the
owner login until an admin unit widens the grants. `saft_basic` holds descriptions for the journal's
`lineType` (05) and `paymentType` (12) pointers. It never holds a predefined `12xxx` code, which stays per
payment on `transaction_payment.saft_predefined_basic_id`. A company's or location's address is its
**current** (unarchived) row, so a re-export of an old window shows today's address (advisor question S5-9).

---

## 4. The projections — derived only, and deliberately unconstrained

```mermaid
erDiagram
    PROJ_REGISTER_DAY_TOTALS {
        uuid   company_id        PK ""
        uuid   cash_register_id  PK ""
        date   business_date     PK "the Europe/Copenhagen trans_date, matching the signed string"
        text   currency          PK ""
        bigint total_in_minor       ""
        bigint total_ex_minor       ""
        bigint transaction_count    ""
    }

    PROJ_TENDER_TOTALS {
        uuid   company_id        PK ""
        uuid   cash_register_id  PK ""
        date   business_date     PK ""
        text   payment_type      PK "keyed on the POINTER, not a 12xxx code - what a Z report groups by"
        text   currency          PK ""
        bigint total_minor          "J-21 - separate totals per tender type"
        bigint payment_count        ""
    }

    PROJ_SELLER_TOTALS {
        uuid   company_id        PK ""
        uuid   cash_register_id  PK ""
        date   business_date     PK ""
        text   emp_id            PK "J-25 - transactions and totals recorded separately per seller"
        text   currency          PK ""
        bigint total_in_minor       ""
        bigint total_ex_minor       ""
        bigint transaction_count    ""
    }
```

**No foreign keys, on purpose.** A projection is a pure function of the event stream and is rebuilt,
not edited; a foreign key would make a rebuild depend on delete order. They are mutable — but they
are **not** the only mutable tables. The rule (D-15, `docs/CONTRACT.md` §7.5) is an allowlist of
**five protected journal tables** — `journal_event`, `journal_transaction`, `transaction_line`,
`transaction_payment`, `rendered_receipt` — that no application path may `UPDATE` or `DELETE`.
Everything else stays mutable: these three projections, `consecutive_number_counter` (§7.6 requires
`UPDATE … RETURNING`), `chain_segment` (AC-11 sets `closed_at`), and the dimension tables.

---

## 5. Every table, what it discharges, and where it lands in SAF-T

**This list is what the test checks.** It must name every table the migrations in `db/migrations/`
create, and no others.

<!-- erd-tables -->

| Table | SAF-T element it feeds | Discharges |
|---|---|---|
| `company` | `auditfile/company` (`companyIdent`) | J-03, AC-4 |
| `location` | `company/location` | E-04, C5, AC-4 |
| `cash_register` | `location/cashregister` (`registerID`) | **J-06 (a) + (b)**, AC-4 |
| `employee` | `company/employees/employee` (`empID`) | J-07, AC-4 |
| `employee_credential` | — (mutable credential and lock state; never exported) | item 5 AUTH-DESIGN §1.3, §2; D-471, D-479 |
| `signing_key` | `cashtransaction/keyVersion`, `certificateData` | R-6, AC-9, AC-11, J-12, J-13 |
| `chain_segment` | — (internal; keeps **U16** open) | AC-11 |
| `consecutive_number_counter` | — (internal; produces `cashtransaction/nr`) | AC-5, J-04, P-D6 |
| `journal_event` | `cashregister/event` | AC-1, AC-2, **J-01**, J-05, J-19, J-20, J-22, J-17 |
| `journal_transaction` | `cashregister/cashtransaction` | AC-3, AC-5, AC-6, AC-8, AC-13, AC-15, J-04, J-05, J-08–J-11, J-17 |
| `transaction_line` | `cashtransaction/ctLine` | AC-3, C7, R-10 |
| `transaction_payment` | `cashtransaction/payment` | J-18, J-21, X-04 |
| `rendered_receipt` | — (statutory record, not a SAF-T element) | AC-15, D3, T-05, J-24 |
| `proj_register_day_totals` | — (derived) | AC-2 |
| `proj_tender_totals` | — (derived) | AC-2, **J-21** |
| `proj_seller_totals` | — (derived) | AC-2, **J-25** |
| `catalogue_category` | `basics` type 04 row, pointed at by `ctLine/artGroupID` (`art_group_id`; on the line as `transaction_line.art_group_id` since `0011`, D-161) | item 3 AC-1, AC-9, AC-11 |
| `catalogue_product` | — (owner-facing grouping; its name is the first part of `artDesc`) | item 3 AC-2, AC-10, AC-11 |
| `catalogue_option_axis` | — (catalogue data) | item 3 AC-3 |
| `catalogue_axis_value` | — (catalogue data; the rest of a variant's `artDesc`) | item 3 AC-3 |
| `catalogue_variant` | `company/articles/article` (`artID`) and `ctLine/artID`; `articles` is emitted by item 16 | item 3 AC-3, AC-9, AC-10 |
| `catalogue_variant_price` | source of `ctLine/ppu` (on the line as `transaction_line.ppu` since `0011`, D-414) | item 3 AC-7, AC-8 |
| `catalogue_modifier_group` | — (catalogue data) | item 3 AC-4 |
| `catalogue_modifier_option` | `company/articles/article` (`artID`) and the option line's `ctLine/artID` (D-160) | item 3 AC-5, AC-9 |
| `catalogue_option_price` | — (source of the option line's `lineAmntIn`) | item 3 AC-5, AC-8 |
| `catalogue_product_modifier_group` | — (catalogue data) | item 3 AC-4, AC-6 |
| `company_address` | `company/streetAddress` (1..U) | item 16 S-U-A, F-4 (address), D-303 |
| `location_address` | `company/location/streetAddress` (1..U) | item 16 S-U-A, F-5, D-303 |
| `fiscal_year` | `header/fiscalYear`, `header/startDate`, `header/endDate` | item 16 S-U-A, FISCAL_YEAR, D-302 |
| `accounting_period` | `company/periods/period` | item 16 S-U-A, PERIODS, D-302 |
| `saft_basic` | `company/basics/basic/basicDesc` for basic types 05 and 12 | item 16 S-U-A, BASIC_DESC, D-304 |
| `schema_migrations` | — (runner bookkeeping) | — |

> `schema_migrations` is created by `db/migrate.ts`, not by `0001_event_core.sql`, so the test's
> table-set comparison treats it as a known exception rather than expecting to find it in the
> migration file.

---

## 6. What this ERD does **not** show

Named so the gap is visible rather than discovered:

* **No table of `basics` rows.** SAF-T `company/basics` is **mandatory**, and the writer synthesises it
  at export: types 11 and 13 from the journal's pointers and the S-5 mapping, types 05 and 12 from the
  journal's pointers with their `basicDesc` from `saft_basic` (`0006` §5), and the type-12
  `predefinedBasicID` from `transaction_payment.saft_predefined_basic_id`. A `saft_basic` row never
  creates a `basic` row on its own. See `docs/SAFT-SUFFICIENCY.md` §5–§6.
* **No address history.** Since `0006` §2 `company_address` and `location_address` hold the
  mandatory 1..U addresses, but only as current rows with `archived_at`, not with validity dates
  (D-303; advisor question S5-9).
* **No `articles`, `vatCodeDetails`, `generalLedger`, `customersSuppliers` tables.** The source data for
  `articles` exists (§7: `catalogue_variant.art_id` and `catalogue_modifier_option.art_id`, item 3);
  reading it into the export is item 16's adapter A-U-1. `vatCodeDetails` is writer-synthesised from
  the lines' tax rules (D-199). The rest are recorded in the sufficiency proof with their dispositions.
* **No employee names in an export yet** (F-6). Since item 5's S-U1a the columns exist (§3); the export
  does not read them until lane saft's S-U-5, and the first real employee record waits on the human's S-3
  (D-196).
* **No backup posture, and no GRANTs or role separation on PGlite tills** — SPEC **O-4**'s remaining
  residue (bogføringsloven § 15 nr. 1–2), sequenced before Milestone 1 exits. For the protected set
  above: **Postgres (CI today; any future server deployment):** the application connects as `pos_app`, which holds only `SELECT, INSERT` on the five journal tables, so UPDATE/DELETE/TRUNCATE are refused by privilege (`42501`) before the `ENABLE ALWAYS` triggers (migration `0003`, `P0001`) are reached. Those triggers refuse every principal that does hold the privilege. `pos_app` is neither owner nor superuser, so it cannot disable or drop the triggers, replace the function, drop the tables or set `session_replication_role`, and the app refuses to start as the owner or a superuser. **Still able to bypass:** the owner role `pos_owner` (through the migration login) and any superuser. That is credential custody and operations (bogføringsloven § 15 nr. 1–2), not a database setting. **PGlite offline tills:** the database is single-user and that user is a superuser, so role separation cannot apply. The control there is the O-4 triggers plus **detection** by the signature chain and receipt digest. That is a stated temporary control (D-186), not prevention. O-4 on the till is "partially closed by a temporary control", never "closed", until item 13 and the Danish-advisor question (with U15) answer it. The function and the ten triggers (`<table>_append_only_row` /
  `<table>_append_only_stmt`) are created by `db/migrations/0003_journal_immutability.sql`, and the
  grants by `db/migrations/0004_role_grants.sql` (a no-op on PGlite); neither adds a table or column, so
  no entity above changes. Never read this diagram as "DB-protected" without those qualifiers.
* **No constraint names or `CHECK` bodies.** The comments above summarise the bounds. The migrations
  are the authority for the exact expressions, and `tests/db/migration-0002.test.ts` executes them.

---

## 7. The catalogue (item 3), with attributes

`db/migrations/0005_catalogue.sql` (build unit U-C1; drafted as `0003` and renumbered to `0005` at
merge so it applies after O-4's `0004_role_grants.sql`, LANES R-2) adds ten tables and alters none.
`db/migrations/0007_catalogue_presentation.sql` (build unit U-C7, `.planning/menu-catalogue/RECONCILE-PROTO.md`
§6.1) then adds presentation columns to five of them, additively: `short_label` on category, product,
axis value and modifier option; `available` on product and option; `is_default` on axis value and option
(at most one per axis or group, by a partial unique index); and `presentation` (`standard` | `removal`)
on modifier group, which is set at create only and has **no** `UPDATE` grant (D-381). The new mutable
columns get a column-level `UPDATE` grant for `pos_app`; no other column or table changes. The rules
both are written under, from their headers and `.planning/menu-catalogue/PLAN.md` §2.1:

* **Tenant key everywhere** (item 3 AC-11). Every table has `company_id NOT NULL` → `company`, and every
  child reaches its parent through a **composite** `(company_id, parent_id)` foreign key onto the
  parent's `UNIQUE (company_id, id)`, so the database itself refuses a cross-tenant attach. The
  `company` edges are drawn below only for the two roots; every table carries one.
* **Archive, never delete** (AC-6). Rows end with `archived_at`. Axes have none: they are permanent in
  M1 (D-165).
* **Prices are VAT-inclusive `bigint` øre** (AC-7), in two history tables ordered by an identity `seq`.
  The current price is the highest-`seq` row; there is no current-price column to drift (AC-8). **The
  history is append-only at the application layer, plus one privilege**: where roles are provisioned
  (Postgres), `pos_app` is granted only `SELECT, INSERT` on the `*_price` tables (DC-13), so its
  `UPDATE`/`DELETE` is refused (`42501`). There is no trigger: the owner `pos_owner`, any superuser and
  the single PGlite user can still edit them, so they are not to be described as protected by the
  database without that qualifier. On the other eight tables `pos_app` holds `SELECT, INSERT` and a
  **column-level** `UPDATE` on only the columns the services change (names, `sort_order`,
  `archived_at`, `vat_code`, `min_select`/`max_select`, a product's `category_id`; DC-16), so an id,
  `company_id`, `art_id`, `art_group_id`, `created_at` or parent foreign key is refused by privilege
  too, and no catalogue table grants `DELETE`. The same three bypasses apply.
* **No location column** (AC-12). Per-store prices are a new table in item 14.
* `art_id` is `'V'` (variant) or `'M'` (option) + 32 lowercase hex and `art_group_id` is `'G'` + 32
  hex, each pinned by a `CHECK` and by `UNIQUE (company_id, …)` per table (AC-9, D-162). `vat_code` is
  `CHECK (vat_code IN ('1', '0'))`; the classes themselves are a code constant, not a table (AC-10).

```mermaid
erDiagram
    CATALOGUE_CATEGORY {
        uuid        id            PK "UNIQUE(company_id, id) is the composite FK target, as on every parent"
        uuid        company_id    FK ""
        text        art_group_id     "G + 32 hex. CHECK. UNIQUE(company_id, art_group_id). basics type 04 (D-161)"
        text        name             "1..80 characters"
        integer     sort_order       ">= 0. Dense 0..n-1, ties broken by id, deliberately not UNIQUE"
        timestamptz archived_at      "nullable"
        timestamptz created_at       ""
        text        short_label      "nullable, 1..12. Till tab text only (catalogue presentation migration)"
    }

    CATALOGUE_PRODUCT {
        uuid        id            PK ""
        uuid        company_id    FK ""
        uuid        category_id   FK "composite (company_id, category_id)"
        text        name             "1..80 characters"
        text        vat_code         "1 or 0, default 1. CHECK"
        integer     sort_order       ">= 0"
        timestamptz archived_at      "nullable"
        timestamptz created_at       ""
        text        short_label      "nullable, 1..14. Till tile text only (catalogue presentation migration)"
        boolean     available        "default true. false greys the tile; still listed (catalogue presentation migration)"
    }

    CATALOGUE_OPTION_AXIS {
        uuid        id            PK ""
        uuid        company_id    FK ""
        uuid        product_id    FK "composite (company_id, product_id)"
        text        name             "1..40 characters"
        smallint    axis_position    "1..3. CHECK. UNIQUE(product_id, axis_position). Permanent in M1"
        timestamptz created_at       ""
    }

    CATALOGUE_AXIS_VALUE {
        uuid        id            PK ""
        uuid        company_id    FK ""
        uuid        axis_id       FK "composite (company_id, axis_id)"
        text        name             "1..40 characters"
        integer     sort_order       ">= 0"
        timestamptz archived_at      "nullable"
        timestamptz created_at       ""
        text        short_label      "nullable, 1..12. Segment text only (catalogue presentation migration)"
        boolean     is_default       "default false. At most one per axis: partial UNIQUE index (catalogue presentation migration)"
    }

    CATALOGUE_VARIANT {
        uuid        id               PK "the sellable unit"
        uuid        company_id       FK ""
        uuid        product_id       FK "composite (company_id, product_id)"
        text        art_id              "V + 32 hex. CHECK. UNIQUE(company_id, art_id). SAF-T artID"
        uuid        axis_value_1_id  FK "nullable. UNIQUE NULLS NOT DISTINCT(product_id, values 1..3)"
        uuid        axis_value_2_id  FK "nullable; only when value 1 is set (CHECK)"
        uuid        axis_value_3_id  FK "nullable; only when value 2 is set (CHECK)"
        text        vat_code            "nullable override of the product class. CHECK 1 or 0"
        text        sku                 "nullable. The shop's own code, upper case, CHECK. Unique per company (partial index)"
        integer     sort_order          ">= 0"
        timestamptz archived_at         "nullable"
        timestamptz created_at          ""
    }

    CATALOGUE_VARIANT_PRICE {
        bigint      seq                PK "GENERATED ALWAYS AS IDENTITY. Highest seq is the current price"
        uuid        company_id         FK ""
        uuid        variant_id         FK "composite (company_id, variant_id)"
        bigint      amount_incl_minor     "VAT-inclusive oere, >= 0. Zero accepted (D-160)"
        text        currency              "DKK only. CHECK"
        timestamptz recorded_at           "append-only: app layer + no UPDATE/DELETE grant for pos_app (see bullet)"
    }

    CATALOGUE_MODIFIER_GROUP {
        uuid        id            PK "reusable across products"
        uuid        company_id    FK ""
        text        name             "1..80 characters"
        integer     min_select       ">= 0, default 0"
        integer     max_select       "nullable means unbounded; else >= GREATEST(min_select, 1)"
        timestamptz archived_at      "nullable"
        timestamptz created_at       ""
        text        presentation     "standard or removal, default standard. CHECK. Set at create only, no UPDATE grant (catalogue presentation migration)"
    }

    CATALOGUE_MODIFIER_OPTION {
        uuid        id            PK ""
        uuid        company_id    FK ""
        uuid        group_id      FK "composite (company_id, group_id)"
        text        art_id           "M + 32 hex. CHECK. UNIQUE(company_id, art_id). No VAT field (D-157)"
        text        name             "1..80 characters"
        integer     sort_order       ">= 0"
        timestamptz archived_at      "nullable"
        timestamptz created_at       ""
        text        short_label      "nullable, 1..12. Chip text only (catalogue presentation migration)"
        boolean     available        "default true. false greys the chip; still listed (catalogue presentation migration)"
        boolean     is_default       "default false. At most one per group: partial UNIQUE index (catalogue presentation migration)"
    }

    CATALOGUE_OPTION_PRICE {
        bigint      seq                PK "GENERATED ALWAYS AS IDENTITY. Highest seq is the current delta"
        uuid        company_id         FK ""
        uuid        option_id          FK "composite (company_id, option_id)"
        bigint      amount_incl_minor     "VAT-inclusive oere delta, >= 0"
        text        currency              "DKK only. CHECK"
        timestamptz recorded_at           "append-only: app layer + no UPDATE/DELETE grant for pos_app (see bullet)"
    }

    CATALOGUE_PRODUCT_MODIFIER_GROUP {
        uuid        company_id    FK ""
        uuid        product_id    PK "PK(product_id, group_id). Composite FK (company_id, product_id)"
        uuid        group_id      PK "composite FK (company_id, group_id)"
        integer     sort_order       ">= 0. The product's group order"
        timestamptz archived_at      "detach archives the link; re-attach restores it (D-165)"
        timestamptz created_at       ""
    }

    COMPANY                   ||--o{ CATALOGUE_CATEGORY               : "company_id"
    COMPANY                   ||--o{ CATALOGUE_MODIFIER_GROUP         : "company_id"
    CATALOGUE_CATEGORY        ||--o{ CATALOGUE_PRODUCT                : "category_id"
    CATALOGUE_PRODUCT         ||--o{ CATALOGUE_OPTION_AXIS            : "product_id, at most 3"
    CATALOGUE_OPTION_AXIS     ||--o{ CATALOGUE_AXIS_VALUE             : "axis_id"
    CATALOGUE_PRODUCT         ||--o{ CATALOGUE_VARIANT                : "product_id"
    CATALOGUE_AXIS_VALUE      |o--o{ CATALOGUE_VARIANT                : "axis_value_1/2/3_id"
    CATALOGUE_VARIANT         ||--o{ CATALOGUE_VARIANT_PRICE          : "variant_id"
    CATALOGUE_MODIFIER_GROUP  ||--o{ CATALOGUE_MODIFIER_OPTION        : "group_id"
    CATALOGUE_MODIFIER_OPTION ||--o{ CATALOGUE_OPTION_PRICE           : "option_id"
    CATALOGUE_PRODUCT         ||--o{ CATALOGUE_PRODUCT_MODIFIER_GROUP : "product_id"
    CATALOGUE_MODIFIER_GROUP  ||--o{ CATALOGUE_PRODUCT_MODIFIER_GROUP : "group_id"
```

**What the database cannot hold, and the service does** (U-C2, U-C3): `min_select` no greater than the
group's active option count; refusing to archive an option that would break `min`; a variant's axis
values belonging to its own product's axes at the matching position; a product having at least one
variant, and every variant at least one price row; names trimmed and NFC-normalised before insert;
dense `sort_order`. No catalogue table is in the journal's protected set, and none is read by
`src/core`, `src/journal` or `src/receipt`: a sale line carries its own snapshot of description, price
and tax rule.

---

### Provenance

Drawn 2026-09-05/06 from `docs/CONTRACT.md` v1.2.0 and `db/migrations/0001_event_core.sql` at
`build/2b-u6-compliance`. Brought up to `db/migrations/0002_saft_and_replay_corrections.sql` on
2026-09-15 at `build/2b-us1-schema`, with the test changed in the same commit. Re-checked 2026-09-30 at the
item-2b checkpoint (`build/2b-checkpoint`, after U-4d's merge `2cd1222`, contract v1.6.0): `db/migrations/`
still holds exactly `0001` and `0002`, so every entity and column stands; §4's mutability sentence was
corrected to D-15's five-table rule, and §6 now states that the protection is application-layer only.
Brought up to `db/migrations/0003_journal_immutability.sql` on 2026-10-01 (O-4 unit 1, contract v1.7.0):
`db/migrations/` holds `0001`–`0003`; `0003` adds no table or column, only one function and 10 triggers,
so every entity and column stands and only §6's residue sentence moved. Brought up to
`db/migrations/0004_role_grants.sql` on 2026-10-01 (O-4 unit 2): `db/migrations/` holds `0001`–`0004`; `0004`
adds no table or column, only grants. Brought up to `db/migrations/0005_catalogue.sql` (item 3, build unit U-C1, lane `catalogue`; drafted
2026-10-01 numbered `0003` and renumbered to `0005` when it merged after O-4's `0003` and `0004`,
2026-10-04): §7 added, the table list and the count moved from 16 to 26, and the test's diagram pin
moved from four to five in the same commit. Brought up to `db/migrations/0006_saft_master_data.sql` (item 16,
build unit S-U-A, lane `saft`, 2026-10-04): `company.tax_registration_country` and five tables drawn in §3
and listed in §5, §1's count moved from 26 to 31 with five relationship lines, §6 rewritten to what
remains; the diagram pin stays at five. Brought up to `db/migrations/0007_catalogue_presentation.sql`
(item 3, build unit U-C7, lane `catalogue`, 2026-10-04; drafted as `0006` and renumbered to `0007` when it
merged after saft's `0006_saft_master_data.sql`, LANES R-2): no table added, so the list and the count
stand; nine columns drawn into §7's catalogue attribute blocks and §7's opening paragraph extended, in the
same commit. Brought up to
`db/migrations/0008_journal_event_saft_event_type_not_null.sql` (item 16, build unit S-U-6, lane `saft`,
2026-10-04): `journal_event.saft_event_type` noted NOT NULL in §2's diagram and in the `0008` change note; no
table, column or relationship moved, the count stays at 31 and the diagram pin at five. Brought up to
`db/migrations/0009_employee_master_data.sql` (item 5, build unit S-U1a, lane `staff`, 2026-10-10; numbered at
merge, LANES R-2): four `employee` columns drawn in §3's `EMPLOYEE` block with the immutability annotations,
§3's employee paragraph and §6's F-6 bullet rewritten; no table or relationship moved, the count stays at 31
and the diagram pin at five. Brought up to `db/migrations/0010_employee_credential_and_auth_events.sql`
(item 5, build unit U-A2a, lane `staff`, 2026-10-11; numbered at merge, LANES R-2): `employee_credential`
drawn in §3 and listed in §5, one relationship line in §1, §1's count moved from 31 to 32, `journal_event.event_type`'s
note moved to fourteen types; the diagram pin stays at five. Brought up to
`db/migrations/0011_transaction_line_art_group_ppu.sql` (item 4, build unit U-K6, lane `checkout`, 2026-10-10;
numbered at merge, LANES R-2): `transaction_line.art_group_id` and `transaction_line.ppu` drawn in §2 with a
`0011` change note; no table or relationship moved, the count stays at 32 and the diagram pin at five. SAF-T element names read directly from **`SAF-T.xsd` v1.0.4**
(`tools/authority/saf-t.zip`, read 2026-09-05) and **technical description v1.5.3** (March 2025,
`tools/authority/technical-description-v153.pdf`, read 2026-09-05 with `pdftotext -raw`).
