# ERD — the event core

**Item 2b, build unit U-6. This is the project's first ERD**, and it is 2b's deliverable
(SPEC **AC-16**, PLAN §6 U-6). `docs/ARCHITECTURE.md` said *"no ERD yet, and that is correct —
the first one is item 2b's deliverable, drawn from the frozen event contract."* This is it.

**Drawn from:** `docs/CONTRACT.md` **v1.3.0** (the frozen contract, §3; drawn at v1.2.0 and brought up to v1.3.0 with `0002`),
**re-checked against v1.6.0** at the item-2b checkpoint (2026-09-30) — contract 1.4.0…1.6.0 (U-4b, U-4c, U-4d) added
behaviour and no migration, so no table or column changed ·
**checked against:** the schema `db/migrations/0001_event_core.sql` and
`db/migrations/0002_saft_and_replay_corrections.sql` build together, as they actually stand.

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

**16 tables.** Twelve are joined by foreign keys. The three `proj_*` projections have **no foreign
keys at all**, deliberately — they are derived, rebuilt rather than edited, and nothing may be read
from them that cannot be recomputed from the journal (P-D4). `schema_migrations` is runner
bookkeeping and stands alone. *(The count is asserted by the test against the parsed migration, so
it cannot drift.)*

```mermaid
erDiagram
    COMPANY                     ||--o{ LOCATION                   : "operates"
    COMPANY                     ||--o{ CASH_REGISTER              : "owns"
    LOCATION                    ||--o{ CASH_REGISTER              : "houses"
    COMPANY                     ||--o{ EMPLOYEE                   : "employs"
    COMPANY                     ||--|| CONSECUTIVE_NUMBER_COUNTER : "one counter per CVR"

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
> exactly one originating event, and an event has at most one transaction. Six of the ten event
> types (`sale.started`, `sale.line_added`, `sale.discontinued`, `report.*`, `system.clock_adjusted`)
> produce **no** transaction row at all.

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
        text        event_type                  "CHECK: the ten types of CONTRACT §4"
        timestamptz occurred_at                 "UTC instant. THE TRUTH. Never ordered by"
        timestamptz recorded_at                 "default now()"
        jsonb       payload                     ""
        integer     schema_version              "CHECK >= 1"
        text        saft_predefined_basic_id    "basicType 13. CHECK 13001-13999 since 0002 §5"
        text        saft_event_type             "SAF-T eventType - free string, NOT a code"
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

---

## 3. The dimensions and the signing material

```mermaid
erDiagram
    COMPANY {
        uuid        id         PK ""
        text        cvr           "8 digits. CHECK. This is what reaches companyIdent in the signed string"
        text        name          ""
        timestamptz created_at    ""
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
        uuid        id         PK ""
        uuid        company_id FK ""
        text        emp_id        "SAF-T empID. One of the 11 signed fields. UNIQUE(company_id, emp_id). Field-safe CHECK since 0002 §7"
        text        name          "nullable - see the SAF-T employee gap"
        timestamptz created_at    ""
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
```

**`cash_register` carries two identifiers and they are never collapsed** (J-06 (a) and (b)).
`register_id` is signed; `system_serial_number` is not. Two values, two obligations, two lifetimes.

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

**This list is what the test checks.** It must name every table in `0001_event_core.sql` and no
others.

<!-- erd-tables -->

| Table | SAF-T element it feeds | Discharges |
|---|---|---|
| `company` | `auditfile/company` (`companyIdent`) | J-03, AC-4 |
| `location` | `company/location` | E-04, C5, AC-4 |
| `cash_register` | `location/cashregister` (`registerID`) | **J-06 (a) + (b)**, AC-4 |
| `employee` | `company/employees/employee` (`empID`) | J-07, AC-4 |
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
| `schema_migrations` | — (runner bookkeeping) | — |

> `schema_migrations` is created by `db/migrate.ts`, not by `0001_event_core.sql`, so the test's
> table-set comparison treats it as a known exception rather than expecting to find it in the
> migration file.

---

## 6. What this ERD does **not** show

Named so the gap is visible rather than discovered:

* **No `basics` table.** SAF-T `company/basics` is **mandatory**. Since `0002` §4 the `basicType` 11
  rows for `transType` have a source column (`journal_transaction.saft_predefined_basic_id`), but no
  table holds the `basics` rows themselves. See `docs/SAFT-SUFFICIENCY.md` §5. This is a finding,
  not an omission of this diagram.
* **No addresses.** `company/streetAddress` and `location/streetAddress` are both **mandatory 1..U**
  in SAF-T and neither table has an address column. Also §5 of the sufficiency proof.
* **No `articles`, `periods`, `vatCodeDetails`, `generalLedger`, `customersSuppliers`.** The first
  is item 3; the rest are recorded in the sufficiency proof with their dispositions.
* **No backup posture, and no GRANTs or role separation on PGlite tills** — SPEC **O-4**'s remaining
  residue (bogføringsloven § 15 nr. 1–2), sequenced before Milestone 1 exits. For the protected set
  above: **Postgres (CI today; any future server deployment):** the application connects as `pos_app`, which holds only `SELECT, INSERT` on the five journal tables, so UPDATE/DELETE/TRUNCATE are refused by privilege (`42501`) before the `ENABLE ALWAYS` triggers (migration `0003`, `P0001`) are reached. Those triggers refuse every principal that does hold the privilege. `pos_app` is neither owner nor superuser, so it cannot disable or drop the triggers, replace the function, drop the tables or set `session_replication_role`, and the app refuses to start as the owner or a superuser. **Still able to bypass:** the owner role `pos_owner` (through the migration login) and any superuser. That is credential custody and operations (bogføringsloven § 15 nr. 1–2), not a database setting. **PGlite offline tills:** the database is single-user and that user is a superuser, so role separation cannot apply. The control there is the O-4 triggers plus **detection** by the signature chain and receipt digest. That is a stated temporary control (D-186), not prevention. O-4 on the till is "partially closed by a temporary control", never "closed", until item 13 and the Danish-advisor question (with U15) answer it. The function and the ten triggers (`<table>_append_only_row` /
  `<table>_append_only_stmt`) are created by `db/migrations/0003_journal_immutability.sql`, and the
  grants by `db/migrations/0004_role_grants.sql` (a no-op on PGlite); neither adds a table or column, so
  no entity above changes. Never read this diagram as "DB-protected" without those qualifiers.
* **No constraint names or `CHECK` bodies.** The comments above summarise the bounds. The migrations
  are the authority for the exact expressions, and `tests/db/migration-0002.test.ts` executes them.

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
adds no table or column, only grants. SAF-T element names read directly from **`SAF-T.xsd` v1.0.4**
(`tools/authority/saf-t.zip`, read 2026-09-05) and **technical description v1.5.3** (March 2025,
`tools/authority/technical-description-v153.pdf`, read 2026-09-05 with `pdftotext -raw`).
