# PLAN — Item 2b · Event core & sale contract

**Level 2 artifact · roadmap item 2b · phase `/plan`.** Owner: tech-lead.
**Written:** 2026-09-02 · **Status:** ✅ approved 2026-09-02 (`8c02a96`) · in build — wave B running 2026-09-03
**Inputs (the only two):** `.planning/event-core-sale-contract/SPEC.md` ·
`.planning/event-core-sale-contract/RESEARCH.md`
**Output consumed by:** `/agent-team:build` — one coder per build unit, in an isolated worktree.

> **What this document is.** The executable decomposition: which units exist, what each one owns,
> what contract it may not silently change, and how each is verified against the SPEC's acceptance
> criteria. It makes the calls SPEC and RESEARCH deliberately left to `/plan` — stack, store,
> module boundaries, sequencing — and names the ones it is *not* entitled to make.

---

## 0. ✅ The three upstream gates are closed. Approved 2026-09-02.

| Gate | Owner | State | Consequence |
|---|---|---|---|
| **`SPEC.md` approved** | human | ✅ **approved 2026-09-02** — `455d5fc`, its own commit per convention. | Definition of Ready satisfied. Build may touch a unit. |
| **`RESEARCH.md` reviewed** | human | ✅ **reviewed 2026-09-02** — `6e3ac80`, accepted in full. | §1–§5 stand, so §2 and §4 below do not move. U-0 may freeze the contract. |
| **`PLAN.md` approved** | human | ✅ **approved 2026-09-02** — this commit. | Third of three. |

**Order as actually executed:** SPEC approved (`455d5fc`) → RESEARCH reviewed (`6e3ac80`) → this
plan approved, with **P-D5 confirmed** at the same gate. The pre-build checklist §3 was **not**
complete at approval — P-1 and P-2 remain, and §3 records who owns each. U-0 does not start until
P-2 lands; S-2 does not start until P-1 lands.

**P-1 was reassigned from human to agent at this gate.** §3's stated reason for making it
human-only — *"Danish authority domains are recorded as blocked from cloud sessions"* — does not
hold for this session. `CONFIRMATIONS.md` §1 already recorded item 2a retrieving all sixteen
sources *"local session, direct HTTPS"* from this machine, and a probe at this gate confirmed it
(`skat.dk` 308, `retsinformation.dk` 301, sub-second). The pessimistic default was tested rather
than inherited. The **human still verifies** the vendored versions and checksums before S-2
depends on them.

**One SPEC criterion cannot be built as literally worded.** AC-15 says the rendered receipt is
*"covered by the transaction signature."* It cannot be, in the literal sense: AC-8 fixes the signed
string as exactly **11 published fields** and adding a twelfth would break AC-7. §2 **P-D5** records
the reading this plan builds to. **Confirmed by the human 2026-09-02** at this gate: the receipt is
a deterministic pure function of signed transaction data and its SHA-256 digest is stored on the
transaction row, protected by the append-only journal. The digest is **not** itself covered by the
OCES3 signature, and U-5 and `docs/CONTRACT.md` must say so plainly rather than implying otherwise.
It remains the only place this plan interprets rather than implements.

---

## 1. Sizing, honestly

RESEARCH §0.2 is right and the plan adopts it: **2b is the first commit of application code in this
repository.** It lands the toolchain, the migration mechanism, the test runner, the database
strategy and CI *at the same time* as it lands the event core. Seven units, four waves, two spikes
ahead of them. That is the size; shrinking the plan would not shrink the work.

**What makes it tractable:** the schema is dictated by statute rather than discovered, and item 2a
already enumerated it. The units below are mostly *transcription under a frozen contract*, and the
genuinely uncertain part — the signature — has one spike in front of it and one authority-owned
script as its judge.

---

## 2. Decisions this plan makes (SPEC and RESEARCH left these to `/plan`)

Each is a decision, not a preference; each carries what it costs.

| # | Decision | Rationale | Trade-off accepted |
|---|---|---|---|
| **P-D1** | **Stack ratified: TypeScript on Node, Postgres, one deployable, one package.** `docs/ARCHITECTURE.md`'s candidate stack is confirmed, not re-opened. **npm** (present, 10.2.3) — not pnpm (absent). **Vitest** as the only test framework. | RESEARCH §3 proved on this exact stack that Node's standard library reproduces the authority's construction **byte-identically, with no third-party crypto dependency**. That is evidence, and it is the highest-risk part of the item. Vitest is TS-native, so the first commit needs no build step to run a test. | A second language (Python) enters the toolchain anyway — see P-D3. Accepted; it is an acceptance-test dependency, not a runtime one. |
| **P-D2** | **Two database drivers behind one `Db` port: PGlite in local dev/test, real Postgres 17 in CI and production.** Migrations and the whole suite run identically against both. | Verified on this machine: **no Docker, no `psql`, no pnpm**. Testcontainers is not an option, and AC-2 needs a *disposable empty store per run*. PGlite is in-process, needs no install, and gives a genuinely empty database per test file. The remote `mhogild/POS-all-in-one` exists, so CI gets a real Postgres service container for free — divergence is caught there, every push. | PGlite is Postgres-in-WASM; a behaviour that differs silently would be caught only in CI, not locally. Mitigated by running the *same* migrations and the *same* suite on both, and by keeping SQL plain (no extensions, no advisory locks — see P-D6). |
| **P-D3** | **Python is a build-time dependency, declared.** `python 3.12` + `cryptography` in the CI image; the authority's validation scripts invoked as acceptance tests. | RESEARCH R-2. AC-7 is one of the verifier's two headline tests and the script is Python. Pretending otherwise means AC-7 never runs in CI. Both are already present locally (3.12.10 / `cryptography` 45.0.5). | Contributors need Python. Named in the README rather than discovered. |
| **P-D4** | **Projections rebuild synchronously, inside the finalisation transaction.** (Closes SPEC O-2 / `ARCHITECTURE.md` open question 2.) | X-03 already serialises finalisation per register, and P-D6 serialises it per CVR — asynchronous projections would buy latency we are not spending anyway, while making AC-2's byte-identical comparison a race. Projections stay **pure functions of the event stream**, so the async option remains open without a schema change. | Finalisation latency includes projection writes. At a café's ~10³ transactions/day this is not a throughput concern; if it ever is, the purity is what makes the switch cheap. |
| **P-D5** | **AC-15's "covered by the transaction signature" is built as: the receipt is a deterministic pure function of signed transaction data, and its SHA-256 digest is stored on the transaction row.** | The signed string is **fixed at 11 fields by AC-8**; a twelfth field fails AC-7. So the bytes cannot be inside the signature. What *is* achievable — and what § 22 and § 64 nr. 10–11 actually need — is that the receipt is re-derivable, tamper-evident and provably the one issued. Determinism + a stored digest gives that, and the digest is protected by the append-only journal. | The digest is not itself signed by OCES3. Stated plainly rather than implied. **Flagged for human confirmation at this gate** (§0). |
| **P-D6** | **The consecutive number is allocated by a `SELECT … FOR UPDATE` / `UPDATE … RETURNING` on a per-company counter row, inside the finalisation transaction.** Behind a `NumberAllocator` port. | RESEARCH §2's recommended option. Gap-free *because* it rolls back with the transaction — unlike a Postgres `SEQUENCE`, which rolls forward and leaves gaps. Row-level locking works identically on PGlite and Postgres; advisory locks are avoided for that reason. | Finalisation is serialised **per CVR**, stricter than X-03's per-register. Accepted at café volumes. The port is what lets Milestone 3 replace the strategy without touching the schema. |
| **P-D7** | **Negative amounts default to: amounts stay positive, sign is carried by `amntTp = D`.** (RESEARCH U20.) | CONFIRMATIONS §4.2 publishes the rule *"revenue increase = `C`, decrease = `D`"*, which is only meaningful if the magnitude is unsigned. This was the reading, not a guess. | ✅ **CONFIRMED by S-2, 2026-09-02** — from the technical description and signature guideline, *not* from the sample, which contains no negative amount at all (`tools/authority/README.md` §Correction 2). **U20 is closed.** ⚠️ **But S-2 found the consequence:** the authority applies `abs()` before applying the `amntTp` sign, so a leading `-` is **silently swallowed** — `-50.00` with `amntTp=C` reads as **+50.00** — and the XSD will not catch it (`Amount2decimals` has no `minInclusive`). **U-4 must reject a negative magnitude at the boundary rather than rely on the format.** |
| **P-D8** | **The signed message is persisted verbatim** on the transaction row (`signed_message`), alongside the signature. | A 5-year statutory record must be verifiable in year four by someone who does not have our formatter. Storing the exact bytes signed makes re-verification independent of code drift, and makes AC-8 checkable by inspection. | ~150 bytes/transaction of redundancy. A test asserts the stored bytes equal a fresh re-derivation, so the redundancy cannot silently diverge. |
| **P-D9** | **Migrations are plain numbered `.sql` files with a ~50-line runner.** No ORM, no migration library. Data access is hand-written SQL in a narrow repository module. | AC-1 requires a **review pass finding no mutating statement against journal tables**. That review is only cheap if the SQL is visible and confined to a handful of files. An ORM would scatter generated mutation paths across the codebase and make the criterion unreviewable. | Hand-written SQL and hand-written row mapping. Accepted; the schema is frozen by statute, so the churn an ORM saves does not exist here. |
| **P-D10** | ~~**Node 22 LTS pinned**~~ → ⚠️ **AMENDED 2026-09-02: Node 24 LTS**, pinned in `.nvmrc`, `engines` and the CI matrix. Approved by the human at the U-0 gate, against the Node project's own `schedule.json`: **Node 22 entered Maintenance 2025-10-21 and EOLs 2027-04-30**, while **Node 24 is Active LTS to 2028-04-30**. P-D10's own rationale — first commit of a product with 5-year retention — argues for 24; "22" was inherited from RESEARCH R-5 without re-checking the calendar. (`winget` also carries no 22.x.) **Do not "correct" this back to 22.** | RESEARCH R-5. Node 20 is EOL (April 2026) and this is the first commit of a product with 5-year retention. RESEARCH's spike used only long-standing `node:crypto` API, so the result is stable across 20 → 22 → 24. | ~~The machine currently runs 20.10.0~~ — ✅ **resolved 2026-09-02: `node v24.19.0`, `npm 11.17.0` installed.** P-2 discharged. |

---

## 3. Pre-build checklist — none of this is a coder's job

Build does not start until every box is ticked. Three of the four are the human's.

| # | Action | Owner | Blocks | Why it cannot wait |
|---|---|---|---|---|
| **P-1** | **Vendor the authority assets into the repo** — signature validation script **v1.0.9 (12/06/2026)**, the **krypterings-verifikationsscript**, the sample **`saf-t.zip`**, and the pinned technical description **v1.5.3** (for §6.2 `ctLine`) — into `tools/authority/`, each with URL + read date per this project's convention. | **agent, local session — human verifies versions + checksums** (reassigned 2026-09-02, §0) | **S-2, U-2, U-6** | RESEARCH R-1. **Four separate open items wait on this one action** — AC-7, U20, `ctLine`'s field list, and U10's mid-range event codes. ~~Danish authority domains are recorded as blocked from cloud sessions, so no agent can do it.~~ **Withdrawn 2026-09-02** — that is the cloud-session finding, and this is a local session with proven direct egress (§0). **This is the single highest-value pre-build action.** |
| **P-2** | ~~Install Node 22 LTS~~ → **Install Node 24 LTS.** | human | U-0 | ✅ **DONE 2026-09-02** — `node v24.19.0`, `npm 11.17.0`. See P-D10's amendment for why 24 and not 22. |
| **P-3** | **Send one email to `digital.salg@sktst.dk` covering U19 + U16.** (Mon/Wed 10–12, Thu 14–16.) | human | **nothing** — ✅ reverted 2026-09-02 | RESEARCH §9.7. U19's answer changes what Milestone 3 costs; asking early beats asking accurately. **Briefly escalated to blocking U-6 when S-2 could not close U10, then reverted the same day:** SPIKE.md §5's "cheaper step first" was taken — the pinned Code list v1.3.0 had simply never been vendored — and it closed U10 outright. **U10 is off this email.** P-3 is back to blocking nothing; 2b builds to AC-5 as written either way. |
| **P-4** | **Approve SPEC, review RESEARCH, approve this plan** — three commits. | human | everything | §0. |

---

## 4. The frozen contract

This is what unit 0 lands and what **no later unit may change without coming back to this document**.
It is written here so a reviewer can evaluate it cold, before any code exists.

### 4.1 The three identifiers — frozen, and never collapsed

RESEARCH §1 names this as the single most likely thing for a coder to collapse. It is therefore the
first line of the contract.

| Identifier | Minted by | When | Load-bearing on | Replay behaviour |
|---|---|---|---|---|
| `event_id` (UUID v7) | **client** | at user action | idempotent replay, dedup, offline (C3) | **the dedup key** |
| `trans_id` | **client** (may equal the event id) | at user action | internal transaction identity → SAF-T `transID` | replayed as data |
| `nr` | **server**, per CVR | **at finalisation, immediately before signing** | momsbekendtgørelsen § 64 nr. 2 litra b | **read from the event, never re-allocated** |

> **The rule that makes AC-2 and AC-5 compatible:** `nr` is not business logic — it is a *statutory
> attribute recorded onto the event at finalisation and immutable thereafter*. Replay reads it.
> A replay that re-derives `nr` fails AC-2 the moment two registers interleave. A test asserts this
> directly (`replay-does-not-reallocate-nr`).

A canonical UUID string is exactly 36 characters, so `trans_id` fits `IdentificationString36`
without truncation. Used deliberately.

### 4.2 Entities (migration `0001_event_core.sql`, owned by unit 0)

Hierarchy is the mandated SAF-T export shape (E-04), not a guess:
`company → location → cash_register → journal_transaction → transaction_line`.

| Table | Carries | Discharges |
|---|---|---|
| `company` | `cvr` (8 chars), name | J-03, AC-4 |
| `location` | company_id, name | E-04, C5, AC-4 |
| `cash_register` | company_id, location_id, **`register_id`** (SAF-T, signed) **and** **`system_serial_number`** (statutory system serial) — **two distinct identifiers** | **J-06 (a) and (b)**, AC-4 |
| `employee` | company_id, `emp_id` | J-07, AC-4 |
| `signing_key` | company_id, cash_register_id, `key_version`, `certificate_pem`, valid_from/to | **R-6**, AC-9, AC-11 |
| `chain_segment` | company_id, cash_register_id, signing_key_id, `seed_signature`, opened_at, closed_at | **AC-11** — chain segments representable across certificate rotation (U16) without resolving U16 |
| `consecutive_number_counter` | company_id **PK**, `next_value` | **AC-5**, P-D6 |
| `journal_event` | `event_id` **PK** (client), company/location/register/employee, `event_type`, `occurred_at` (timestamptz, **UTC is the truth**), `recorded_at`, `payload` jsonb, `schema_version` | AC-1, AC-2, **J-01** |
| `journal_transaction` | company_id, cash_register_id, `nr`, `trans_id`, `trans_type`, `trans_date`, `trans_time`, `emp_id`, `trans_amnt_in_minor`, `trans_amnt_ex_minor`, `currency`, `amnt_tp`, `void_transaction`, `training_id`, `signature`, `previous_signature`, `signed_message`, `signing_key_id`, `chain_segment_id`, `receipt_digest`, `corrects_transaction_id`, `correction_kind`, `started_at`, `finalised_at` | AC-3, AC-5, AC-6, AC-8, AC-13, AC-15, **J-04, J-05, J-08–J-11, J-17** |
| `transaction_line` | transaction_id, `nr`, `line_id`, `line_type`, `line_amnt_in_minor`, `line_amnt_ex_minor`, `amnt_tp`, `art_id`, `qnt`, **`tax_rule` jsonb (the rule as applied, on the line)** | **AC-3, C7, R-10**, `ctLine` |
| `transaction_payment` | 🛑 **CORRECTED 2026-09-02 — see below.** ~~`payment_code` (12001–12999)~~ → transaction_id, **`payment_type`** (text, `IdentificationString36` — the *pointer*), **`saft_predefined_basic_id`** (text `String9`, nullable — where `12001`–`12999` actually lives), `amount_minor`, **`emp_id` (NOT NULL — required by the XSD)**, **`cur_code`**, **`exch_rt`**, `digital_payment_ref` | **J-18, J-21, X-04** |
| `rendered_receipt` | transaction_id, `bytes`, `content_type`, `renderer_version`, rendered_at | **AC-15, D3, T-05** |
| `proj_register_day_totals`, `proj_tender_totals`, `proj_seller_totals` | derived only | AC-2, **J-21, J-25** |
| `schema_migrations` | runner bookkeeping | — |

> 🛑 **`payment_code` was this plan's error, and it is the second instance of one pattern.**
> Caught at U-0's code review, confirmed against the authority's own sample export:
> `<paymentType>101</paymentType>` carries the supplier's **`basicID`**, while `12001` lives on the
> `basics` row as `predefinedBasicID`. **A `CHECK (payment_code BETWEEN 12001 AND 12999)` would have
> rejected the authority's own file.** This is structurally identical to §4.3's `saft_event_code`
> error — **`basicType` 12 and 13 have now both been wrong in this document.**
>
> **The general rule, so there is not a third:** wherever this plan names a `1xxxx` code, check
> whether the SAF-T element *holds* it or merely *points at* a `basics` row. Almost always it points.
>
> **Type ruling (2026-09-02):** `predefinedBasicID` is `String9` in the XSD, so it is **`text`** on
> *both* `journal_event` and `transaction_payment` — one SAF-T field name, one SQL type. Range
> preserved as a regex plus cast. Currency is carried once on `journal_transaction` for lines (the
> XSD has no per-line `curCode`) but **payments carry their own `cur_code` + `exch_rt`**, because a
> foreign-currency tender is representable in SAF-T.

**Money:** every amount is `bigint` minor units with `currency` explicit. **No float anywhere, at any
layer** (C7). Formatting to two decimals happens *only* at the canonical-form boundary.

**Time:** `occurred_at` is a UTC instant and is the truth. `trans_date`/`trans_time` are the
**Europe/Copenhagen rendering** used for the signed string. **Nothing orders by timestamp** —
RESEARCH §4.1: during the October DST fallback two transactions an hour apart render the same local
string. Chain order and `nr` are the only orderings, which is what S-08 §2.2 requires anyway.

### 4.3 Event types (AC-12 — event types, not fields)

`sale.started` · `sale.line_added` · **`sale.discontinued`** (J-01 + J-05 — RESEARCH §6 names this
the row most likely to be missed) · `sale.finalised` · `correction.recorded` · `void.recorded` ·
`report.x_generated` (J-20) · `report.z_generated` (J-19, logged **before** the counter reset) ·
`system.clock_adjusted` (J-22) · `training.registration` (J-17).

> ✅ **U10 CLOSED 2026-09-02 at code review.** The Code list v1.3.0 was pinned but had never been
> vendored; it is now (`tools/authority/code-list-v130.pdf`) and it settles the codes outright — no
> email needed. The "column misalignment" was a **`pdftotext -layout` artifact, not a defect in the
> source**: with **`-raw`**, §2.5 is a clean contiguous table `13001`–`13028`. **Use `-raw`.**
> `-layout` is not merely lossy, it is *wrong* — it reports `13008` as *"Open cash drawer"* when
> `13008` is **X report** (`13005` is the drawer). Corroborated independently:
> `technical-description-v153.pdf` §5.2 says X/Z reports use *"predefinedBasicID 13008 or 13009."*
> The full table is in `tools/authority/README.md` §Correction 5. Mapping for §4.3's event types:
> **`report.x_generated` → 13008 · `report.z_generated` → 13009 · `training.registration` → 13017 /
> 13023 / 13024.** The ban below is lifted **for codes read from the Code list with `-raw` and
> cross-checked against the technical description**; it still stands for any code taken from a
> `-layout` extraction or inferred.
>
> 🛑 **Corrected by S-2, 2026-09-02 — this paragraph conflated two different fields.** The `13xxx`
> values are **`predefinedBasicID`** values on a `basics` row of `basicType` 13. They are **not**
> `eventType` values. `eventType` is a free `IdentificationString36` whose v1.5.3 example is the
> string **`DRAWOPEN`** and whose value in the vendored sample export is **`104`** — not a 5-digit
> code at all. **So U10 is two questions, not one**, and the column name **`saft_event_code` will
> mislead U-6.** U-0 owns the schema: name the column for whichever field it actually holds, and if
> both are needed they are two columns. The prohibition below stands and hardens.
>
> ⚠️ **`saft_event_code` is nullable and unpopulated at unit 0.** CONFIRMATIONS §4.3 records that
> mid-range event codes `13003`–`13025` are unreliable in the code-list PDF (column misalignment) —
> **U10**. **No mid-range event-code integer may be hard-coded** until S-2 reads them from the XSD in
> `saf-t.zip`. `13001`, `13002` and `13028` are unambiguous and may be used.

### 4.4 The canonical form (AC-8) — frozen, one module, one implementation

```
previous_signature;nr;transID;transType;transDate;transTime;empID;transAmntIn;transAmntEx;registerID;companyIdent
```

UTF-8 · separator `;` · amounts exactly two decimals with `.`, no thousand separators, `"0.00"` where
there is no amount, never empty · `transDate` `YYYY-MM-DD` · `transTime` `hh:mm:ss` · `companyIdent`
= the café's **8-digit CVR**, no surrounding spaces · chain head seeds with the literal one-character
string **`0`**.

Signed value is **SHA-512(SHA-512(message))**, PKCS#1 v1.5, RSA-3072 — ⚠️ **but that phrase is
ambiguous and the wrong reading is silent.** The construction is: inner SHA-512 over the UTF-8
message, its **raw 64 bytes** passed to an ordinary **RSA-PKCS1v15-SHA512** sign that applies the
outer hash itself. Hashing twice and raw-signing the result yields a *different* signature with no
warning. **`docs/CONTRACT.md` must carry the unambiguous form, not this phrase** — the exact recipe
and a verifying one-liner are in `tests/fixtures/authority-vectors.json` → `canonical_form.construction`,
and match `signature-guideline-v152.pdf` §2.4.7's own published code. The authority's **Python sample
and §4.2 format string govern; its C sample is erroneous** (omits the `;` after the previous
signature) — both facts get a code comment, per RESEARCH §3.

**One formatter, shared by the signer and the future SAF-T writer** (RESEARCH §4.5). Not two
implementations that agree today. `src/format/canonical.ts` is owned by exactly one unit and imported
by the rest.

### 4.5 Ports (frozen signatures — a unit may implement, never widen)

```ts
// src/db/port.ts            — unit 0
interface Db { query<T>(sql: string, params?: unknown[]): Promise<T[]>; transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>; }

// src/signing/port.ts       — unit 2
interface SigningPort {
  resolve(companyId: string, cashRegisterId: string): Promise<{ keyVersion: string; certificatePem: string }>;
  sign(companyId: string, cashRegisterId: string, message: string): Promise<{ signature: string; keyVersion: string }>;
}

// src/numbering/port.ts     — unit 3
interface NumberAllocator { allocate(tx: Db, companyId: string): Promise<string>; }
```

**`resolve` takes `(company, cashRegister)` and there is no other overload.** AC-9: no
`SUPPLIER_CERT` global, nothing baked into the signer's construction. In Milestone 1 every lookup
returns the supplier certificate — **the indirection is the point**, and it is the one condition with
a real migration cost if skipped.

**AC-10 belongs to the signer, asserted not commented:** the **certificate** identifies *us*, the
leverandør; `companyIdent` in the signed string is the **café's CVR**. A test configures a certificate
whose subject is *not* the CVR and asserts both values reach their correct places.

---

## 5. Spikes — sequenced ahead of the units that depend on them

Per the plan skill: any named top risk from RESEARCH gets a real end-to-end spike **before** its
dependents. Not a docs read.

### S-1 · Vendor the authority assets *(human, local session — see §3 P-1)*
Not an agent task. It is listed as a spike because **S-2 and U-2 are blocked on it**, and blocked
work should be visible in the sequence rather than discovered at build time.

### S-2 · End-to-end signature validation spike
**Retires:** RESEARCH R-1's consequences · **U20** · `ctLine`'s field list · **U10**.
**Depends on:** S-1. **Blocks:** U-2 (done-ness), U-4 (corrections), U-6 (mapping completeness).

Throwaway, in the scratchpad; the *outputs* are committed, the spike code is not.

| Question | Method | Output committed |
|---|---|---|
| Does script **v1.0.9** accept a signature produced by our canonical form + double hash? | Generate an RSA-3072 dev key, sign a known vector, run the vendored script and the krypterings-verifikationsscript against it. | `tests/fixtures/authority-vectors.json` — message, key, expected signature |
| **U20** — how is a negative amount represented inside the signed string? | Read a correction/return transaction out of the sample `saf-t.zip`. | Confirms or overturns **P-D7**; one constant in `format/canonical.ts` |
| **`ctLine`** — the full field list at v1.5.3 §6.2 | Read the vendored technical description + XSD. | `docs/SAFT-SUFFICIENCY.md` seed |
| **U10** — mid-range event codes `13003`–`13025` | Read the XSD in `saf-t.zip`, not the PDF. | The `saft_event_code` values U-6 may use |

**Exit:** a `SPIKE.md` of ≤1 page in `.planning/event-core-sale-contract/`, the fixtures committed,
and RESEARCH's U20 answered either way. **If the script rejects our signature, build does not start
— we replan §4.4.** That is the whole reason the spike is first.

---

## 6. Build units

Seven units. Every unit: one coder, one fresh worktree, **zero shared production files** — the
ownership column is exhaustive and non-overlapping by construction.

### Wave A — the contract foundation *(serial, alone)*

#### **U-0 · Toolchain, schema and frozen contract**
- **spec-ref:** enables all; directly AC-4 (dimensions exist from the first migration), AC-16 (contract written down).
- **Owns:** `package.json` · `tsconfig.json` · `.nvmrc` · `vitest.config.ts` · `.github/workflows/ci.yml` · `db/migrations/0001_event_core.sql` · `db/migrate.ts` · `src/db/port.ts` · `src/db/pglite.ts` · `src/db/postgres.ts` · `src/contract/types.ts` · `docs/CONTRACT.md` · `README.md` (dev setup section)
- **Contract it lands (frozen from here):** §4.1 identifiers · §4.2 entities · §4.3 event types · §4.5 `Db` port · §4.4's module *location* (empty file with the exported signature).
- **Must not:** implement any behaviour. No signer, no allocator, no projections. **Empty but structurally real.**
- **Verify:** `npm test` green on PGlite *and* CI green on real Postgres 17 · migration applies to an empty database and is idempotent · `docs/CONTRACT.md` states its version and the pins **v1.5.3 / v1.5.2 / v1.3.0 / XSD v1.0.4** — four documents, all four now vendored in `tools/authority/` — and what changing each costs.

### Wave B — three units in parallel *(all depend only on U-0)*

#### **U-1 · Append-only enforcement and the journal repository**
- **spec-ref:** **AC-1** · J-14 stk. 2 · C-01, C-02.
- **Owns:** `src/journal/repository.ts` · `src/journal/append-only.ts` · `tests/journal/**` · `tools/lint/no-journal-mutation.ts`
- **Contract:** the repository exposes `append(tx, event)` and read functions **only**. No `update*`, no `delete*`, at any visibility.
- **Must not:** touch migrations. Database-level GRANTs and backup posture are **SPEC O-4's named residue**, deliberately out of this unit — application-code enforcement only.
- **Verify:** a test attempts `UPDATE` and `DELETE` on `journal_event` and `journal_transaction` through every exported path and **fails** · `tools/lint/no-journal-mutation.ts` greps the whole `src/` tree for mutating SQL against journal tables and **fails CI** on a hit · a reviewer's read of the data layer finds no mutating statement.

#### **U-2 · Canonical formatter, signing port, dev-key driver, chain**
- **spec-ref:** **AC-6, AC-7, AC-8, AC-9, AC-10, AC-11** · J-08–J-13.
- **Depends on:** U-0 **and S-2**.
- **Owns:** `src/format/canonical.ts` · `src/signing/port.ts` · `src/signing/dev-key-driver.ts` · `src/signing/chain.ts` · `src/signing/key-store.ts` · `tests/signing/**` · `tests/acceptance/authority-script.test.ts`
- **Contract:** §4.4 canonical form · §4.5 `SigningPort`. **`resolve(company, cashRegister)` has no other overload.**
- **Key material:** **generated in test setup, in memory, or injected by env var. Never a fixture file** — RESEARCH R-3: `.gitignore` excludes `*.pem`/`*.key` and `.claude/settings.json` **denies** `Read(**/*.pem)`, so a coder agent reaching for a key fixture will be blocked by policy, and committing one would be wrong regardless. RSA-3072 keygen is ~1–2 s: once per suite, not per test.
- **Verify:** **AC-7 — the vendored authority script v1.0.9 and the krypterings-verifikationsscript accept our signature, run as a test in CI** · a two-register stream walks **both** chains unbroken end to end (AC-6) · the first transaction seeds with literal `0` · **two tenants with two different keys** both sign and verify (AC-9) · a certificate whose subject ≠ CVR proves the two identities are not collapsed (AC-10) · the hex-string misreading and the single-hash variant are each asserted to produce a *different* signature — RESEARCH §3 showed the hex trap is **silent**, so it gets a test, not a comment.

> **Three things S-2 established that U-2 must build to (2026-09-02):**
> 1. **The construction is not what "SHA-512(SHA-512(message))" literally says.** Inner SHA-512 over
>    the UTF-8 message; its **raw 64 bytes** are passed to an ordinary **RSA-PKCS1v15-SHA512** sign
>    that applies the outer hash itself. Hashing twice and raw-signing the result is a *different*
>    signature with no warning. The exact recipe and a verifying one-liner are in
>    `tests/fixtures/authority-vectors.json` → `canonical_form.construction`. **This trap caught the
>    orchestrator during review; assume it will catch you.**
> 2. **The assertion about the single-hash variant must stay "differs", never "the script rejects it".**
>    S-2 found both authority scripts try a *list* of padding × message-form combinations and
>    therefore **accept the single-hash variant too** (as `type was: encoded`). Only the hex misread
>    is actually rejected. The plan's wording above is already correct — do not "improve" it.
> 3. ⚠️ **AC-7's "run as a test in CI" is not free, and S-2 did not retire it.** Neither authority
>    script has a non-interactive entry point: the krypterings script is an unbounded `while True:`
>    `input()` loop that **never exits** and reports success only via loguru to stderr; v1.0.9 prompts
>    for a path and for "delete report?", and emits an **XLSX report rather than an exit code**. Its
>    `requirements.txt` pulls pandas/numpy/lxml/openpyxl/XlsxWriter/pyOpenSSL into a Node project's CI,
>    and `validate_certificate.py` performs **live OCSP over the network on every run**. **U-2's first
>    task is to decide and write down how AC-7 actually runs in CI** — a wrapper harness driving stdin
>    and scraping output, scoped to the `Signature check` row while tolerating the three expected
>    certificate findings; or AC-7's CI leg scoped to a re-implementation with the vendored scripts
>    kept as a **manual** gate. Either is acceptable; leaving it undecided is not.
> 4. ⚠️ **v1.0.9 never verifies the first transaction of a register.** It seeds `prev_signature = "0"`,
>    skips that transaction and starts at the second. So **any CI fixture for AC-7 needs ≥2
>    transactions per register, or v1.0.9 silently verifies nothing and the test is worthless.**
>    AC-6's literal-`0` chain head is therefore *not* testable through v1.0.9 — the
>    krypterings-verifikationsscript is what proves it.

#### **U-3 · Consecutive number allocator**
- **spec-ref:** **AC-5** · J-04 · X-02(a).
- **Owns:** `src/numbering/port.ts` · `src/numbering/counter-allocator.ts` · `tests/numbering/**`
- **Contract:** §4.5 `NumberAllocator`. Allocation happens **inside the caller's transaction** (P-D6) — the port takes `tx`, never opens its own.
- **Must not:** use a Postgres `SEQUENCE` or `IDENTITY` (rolls forward on rollback → gaps), or advisory locks (P-D2 portability).
- **Verify:** **two registers under one CVR interleaving transactions produce a single gap-free series** (AC-5's stated demonstration) · a rolled-back finalisation consumes **no** number · two companies' series are independent · concurrent allocation under load produces no duplicate and no gap. ⚠️ **This last one is provable on the Postgres leg only** (added 2026-09-03 from the U-3 build). PGlite is single-connection and physically cannot open two transactions at once, so `FOR UPDATE` is never contended there and a local green run says nothing whatever about locking. P-D2 and CONTRACT §8.1 say the two legs run the same suite; **for this unit they are not equivalent.** The test asserts leg-conditionally and prints the measured concurrency, so the CI log carries the evidence — CI run `33797413314` recorded **8** genuinely concurrent transactions on Postgres 17 against 1 on PGlite.

### Wave C — the integrating unit *(serial, after B)*

#### **U-4 · Event log, finalisation, replay, projections, money and tax**
- **spec-ref:** **AC-2, AC-3, AC-13** · C3, C7, R-10 · C-01…C-05 · J-24.
- **Depends on:** U-1, U-2, U-3.
- **Owns:** `src/core/money.ts` · `src/core/tax.ts` · `src/core/finalise.ts` · `src/core/replay.ts` · `src/core/projections/*.ts` · `src/core/correction.ts` · `tests/core/**` · `tests/acceptance/replay.test.ts`
- **Contract:** finalisation ordering is fixed and may not be reordered — **allocate `nr` → format canonical message → sign → render the receipt → append → project, all in one transaction** (J-10: at finalisation, never batched). ⚠️ **`render` was inserted 2026-09-03 (D-14) and this line was stale until 2026-09-05** — it read "sign → append" with no render step, which is **unbuildable**: `receipt_digest` sits on the journal row, and writing it afterwards is an `UPDATE` that AC-1 forbids and U-1's guard refuses at runtime. **U-5 has moved out of wave D into wave C, ahead of U-4**, and is already built — call `render(source) → {bytes, contentType, rendererVersion, digest}` between `sign` and `append`, pass `rendered.digest` into the `journal_transaction` INSERT, then append the `rendered_receipt` row after the journal row exists (FK). Projections are **pure functions of the event stream** (P-D4).
- **Corrections (AC-13):** a correction is a **further recorded transaction** — signed, chained, numbered; the original stays in the journal and in the chain. Carries `transType`, `amntTp`, `voidTransaction`, `lineType`, **plus `corrects_transaction_id` and `correction_kind`** — the C-05 product decision. **`docs/CONTRACT.md` must state, in the words of SPEC §2, that this is a product decision and may never be described as a compliance requirement, nor its absence as a gap.**
- **Verify:** **AC-2 — replaying a recorded stream into an empty store produces byte-identical projections, and replaying the same stream twice produces no duplicate rows and no changed projection** · `replay-does-not-reallocate-nr` · AC-3 — a historical receipt re-derives exactly after a VAT-rate change, because the rule is on the line · a full cancellation is distinguishable from a partial refund (C-04) · no float appears in any money path (a type-level test).

### Wave D — ~~two units in parallel *(after C)*~~ → **see the amendment below**

> ⚠️ **AMENDED 2026-09-05.** This wave no longer exists as written.
> **U-5 moved into wave C, ahead of U-4** (D-14) — U-4 cannot finalise without a renderer, because
> `receipt_digest` is an append-time input. **U-6 was pulled forward to run in parallel with wave C**
> (D-47): §7's diagram draws `U4 --> U6`, but U-6's own dependency line below says **U-0 and S-2**,
> both closed, and U-6 produces documentation and sufficiency proofs rather than finalisation code.
> The §7 mermaid diagram still shows the old edges and is **stale**; this text governs.

#### **U-5 · Receipt rendering and persistence**
- **spec-ref:** **AC-15** · D3 · T-05 · J-24 · bogføringsloven § 22, § 64 nr. 10–11.
- **Owns:** `src/receipt/render.ts` · `src/receipt/store.ts` · `tests/receipt/**`
- **Contract:** ~~`render(transaction) → bytes`~~ → ⚠️ **AMENDED 2026-09-05 (D-46), and this line was stale until now (F-8):** `render(source) → {bytes, contentType, rendererVersion, digest}`, **pure and deterministic**. The bytes-only return contradicted this line's own next clause — `renderer_version` cannot be "stored with the bytes" if the function returns only bytes — and bundling the digest makes a digest/bytes mismatch unrepresentable on a five-year record. `source` is a **value object**, not a row id: `render` is called on **signed-but-not-yet-inserted** data, between `sign` and `append` (D-14), and queries nothing. `renderer_version` is stored with the bytes; digest per **P-D5**. **U-5 ran in wave C, ahead of U-4.**
- **Verify:** re-rendering the same transaction produces the same bytes · the stored document is retrievable and printable on demand · **positive and negative amounts are visibly distinguished** (J-24) · the stored `receipt_digest` matches a fresh render.

#### **U-6 · The 27 obligations, SAF-T sufficiency, and the ERD**
- **spec-ref:** **AC-12, AC-14, AC-16** · D2 · E-04, E-07, E-09.
- **Depends on:** U-0 (schema) **and S-2** (`ctLine`, U10, U20).
- **Owns:** `docs/COMPLIANCE-MAP.md` · `docs/SAFT-SUFFICIENCY.md` · **`docs/ERD.md`** · `tests/compliance/field-contract.test.ts` · `tests/compliance/saft-sufficiency.test.ts`
- **Contract:** `docs/COMPLIANCE-MAP.md` is a **row-by-row table over J-01…J-27**, naming for each: a field, an event type, a capability deferred *with its roadmap item*, or a deployment constraint. `docs/SAFT-SUFFICIENCY.md` covers **all 16 mandatory `cashtransaction` elements** plus `ctLine`, over `company → location → cash register → cash transaction`, pinned **v1.5.3 / v1.5.2 / v1.3.0 / XSD v1.0.4** (four documents — the XSD joined the set at code review, 2026-09-02).
  ⚠️ **Build it from `saf-t.zip`'s XSD — which is v1.0.4, not the v1.0.3 also vendored.** The two
  differ semantically (`Decimal8` loses `minInclusive="0"` in v1.0.4, and `Decimal8` types `vatPerc`,
  so a negative VAT percentage is invalid under one and valid under the other). Do **not** diff them
  as a cross-check. See `tools/authority/README.md` §Correction 4.
  ⚠️ **Build it from the XSD, not the PDF (S-2, 2026-09-02).** The §6.2 column misalignment
  CONFIRMATIONS §4.3 flagged is **not cosmetic**: read from the PDF, the `vat` and `savings`
  repetitions come out as `0..U`/`0..1` — the **reverse** of the XSD's `0..1`/`0..U`. Use the PDF
  **only** for the conditional `Req` flags the XSD cannot express. `ctLine`'s 23 children are
  already tabulated in `SPIKE.md`.
- **Must not:** ship an XML writer. **D2 is a sufficiency proof, not the writer** — E-10 is its own later item. **Every unmapped element gets a pending or failing test naming it.** Under-building stays *visible*; that is the whole purpose of R1.
- **Citation hygiene (U14, SPEC O-3):** cite **the provision and the read date**, never `BEK 1435/2023 § 64` as *the* consolidated text.
- **Verify:** **`docs/ERD.md` exists — 2b's deliverable and the project's first** — drawn from the frozen contract and checked against §A · the field-contract test enumerates all 27 rows and fails on any unaccounted one · the sufficiency test fails on any unmapped mandatory element.

---

## 7. Sequence and dependencies

> **As built — redrawn at the item-2b checkpoint, 2026-09-30.** The original 2026-09-02 diagram
> showed waves A–D with U-4 as one unit and CI on Postgres as unproven. Reality diverged three times,
> each recorded: **U-5 moved ahead of U-4** (D-14), **U-6 ran in parallel with wave C** (D-47), and
> **U-4 split into U-4a…U-4d** with **U-S1** inserted before them (D-93). CI on Postgres 17 was proven
> on U-0's merge (run `33795038506`). Merge commits and dates are on each node.

```mermaid
flowchart LR
    P1["✅ P-1 · authority assets<br/>vendored · 1583358"]:::done --> S2["✅ S-2 · signature spike<br/>GREEN · 7777042"]:::done
    GATE["✅ SPEC · RESEARCH · PLAN<br/>approved 2026-09-02"]:::done --> U0
    U0["✅ U-0 · toolchain · schema 0001<br/>Db port · CI both legs<br/>ca90fe7 · 09-03 · contract 1.2.0"]:::done
    U0 --> U3["✅ U-3 · number allocator<br/>2adc53c · 09-05"]:::done
    U0 --> U2["✅ U-2 · formatter · signer · chain<br/>bfe840f · 09-06"]:::done
    U0 --> U1["✅ U-1 · append-only guard<br/>journal repository<br/>2154cb9 · 09-07"]:::done
    S2 --> U2
    U0 --> U6["✅ U-6 · 27 rows · SAF-T · ERD<br/>91f43a4 · 09-07 (D-47)"]:::done
    S2 --> U6
    U0 --> U5["✅ U-5 · receipt render + digest<br/>3ef59b9 · 09-08 (D-14)"]:::done
    U1 & U2 & U3 & U5 & U6 --> US1["✅ U-S1 · migration 0002<br/>a71b588 · 09-22 · contract 1.3.0"]:::done
    US1 --> U4A["✅ U-4a · money · tax · S-3<br/>95fccda · 09-23"]:::done
    U4A --> U4B["✅ U-4b · finaliseSale<br/>67e3c1a · 09-27 · 1.4.0"]:::done
    U4B --> U4C["✅ U-4c · replay · projections<br/>58f87ca · 09-27 · 1.5.0"]:::done
    U4C --> U4D["✅ U-4d · corrections<br/>2cd1222 · 09-30 · 1.6.0"]:::done
    U4D --> V["✅ Phase verification V-1…V-8<br/>CI 36750485869 · both legs"]:::done
    V --> CP["✅ Checkpoint · 09-30<br/>build/2b-checkpoint"]:::gate

    classDef done fill:#14532d,stroke:#4ade80,stroke-width:2px,color:#dcfce7
    classDef gate fill:#2d6a4f,stroke:#95d5b2,stroke-width:3px,color:#ffffff
```

**Critical path, as it actually ran:** U-0 → wave B (U-1, U-2, U-3 in parallel, with U-5 and U-6
alongside) → U-S1 → U-4a → U-4b → U-4c → U-4d → phase verification. The U-4 sub-units were strictly
serial (D-93): each one's contract was the next one's input.

---

## 8. Phase verification — how 2b as a whole is proven

Per unit, the Verify line above is the coder's gate. The **phase** gate is the verifier's, and it is
a real smoke test of the built artifact, not a re-read of green unit tests.

| # | Test | Criterion | Who |
|---|---|---|---|
| **V-1** | **Headline.** Record a stream across two registers under one CVR, replay it into an empty store, diff projections **byte for byte**. Replay again; assert no duplicates and no change. | **AC-2** | verifier |
| **V-2** | **Headline.** Run **Skattestyrelsen's own validation script v1.0.9** and the krypterings-verifikationsscript against signatures our system produced. | **AC-7** | verifier |
| **V-3** | Walk both chains of a two-register stream end to end; assert unbroken, and that the head seeds with `0`. | AC-6 | verifier |
| **V-4** | Two registers interleaving under one CVR → one gap-free series. Roll one back → still gap-free. | AC-5 | verifier |
| **V-5** | Two tenants, two different keys, both sign and verify; certificate subject ≠ `companyIdent`. | AC-9, AC-10 | verifier |
| **V-6** | Attempt `UPDATE` and `DELETE` on journal rows through every application path; all fail. Reviewer confirms no mutating SQL in the data layer. | AC-1 | code-reviewer + verifier |
| **V-7** | Re-render a historical receipt after a VAT-rate change; identical to as-issued. Digest matches. | AC-3, AC-15 | verifier |
| **V-8** | `docs/COMPLIANCE-MAP.md` accounts for all **27** rows; `docs/SAFT-SUFFICIENCY.md` covers all **16** mandatory elements + `ctLine`; every unmapped element has a failing or pending test. `docs/ERD.md` exists. | AC-12, AC-14, AC-16 | code-reviewer |

> ✅ **Result, 2026-09-30: all eight pass.** Phase harness on `verify/2b-phase-202609301200`, CI run
> `36750485869` green on both legs. V-1 dump sha `fecca3c981f43cc3` (two tenants, three registers,
> corrections, a VAT change, rollbacks, a concurrent burst; re-replay unchanged) · V-2 authority cores
> 16/16, v1.0.9 whole pipeline *Signature check OK*, negative control fails (value-check `transType`
> and dev-cert findings expected — D-109) · V-3 chains intact from `"0"` · V-4 gap-free 1..14 ·
> V-5 cross-verify false, subject ≠ `companyIdent` · V-6 **application layer only**, 250 attempts, 0
> executed (D-108) · V-7 byte-identical after 25 → 20 % · V-8 27/27, 16 + `ctLine`, ERD both ways.
> Detail: `SUMMARY.md` in this folder.

**Definition of Done for 2b:** independent code review → V-1…V-8 pass on the built artifact → **the
verifier confirms the rendered artifact.** (Written as "human confirms" under agent-team 1.x;
`ESCALATION.md` 2.0.0 moved that confirmation to the verifier and it outranks this file. The gate
did not get weaker — it is now the only backstop.) If any gate cannot run — most likely **V-2**,
whose authority scripts have no non-interactive entry point — the phase is presented as **"review
pending,"** never silently "done."

---

## 9. Sign-off

| Gate | Owner | Status |
|---|---|---|
| Every unit carries a spec-ref | tech-lead | ✅ §6 — U-0…U-6, all 16 ACs covered |
| Every unit carries a frozen contract | tech-lead | ✅ §4 + per-unit contract lines |
| Units own disjoint files | tech-lead | ✅ §6 — ownership is exhaustive and non-overlapping |
| Contract foundation lands as unit 0 before parallel units | tech-lead | ✅ §7 — U-0 is serial and alone |
| Integration-risk spikes sequenced ahead of dependents | tech-lead | ✅ §5 — S-2 precedes U-2, U-4, U-6 |
| Verification steps tied to acceptance criteria | tech-lead | ✅ §8 |
| Decisions `/plan` owed carry their trade-offs | tech-lead | ✅ §2 — P-D1…P-D10 |
| **P-D5's reading of AC-15 confirmed** | **human** | ✅ **confirmed 2026-09-02** — built as deterministic render + stored digest; the digest is *not* itself OCES3-signed, and this is recorded rather than implied |
| **Pre-build checklist P-1…P-3 complete** | **human** | ✅ **P-1 done** (`1583358`, agent-fetched, *human verification of versions + checksums still outstanding*) · ✅ **P-2 done 2026-09-02** — `node v24.19.0`, `npm 11.17.0`; the "Node 20.10.0" text here was stale and is corrected · **P-3 ☐ open — blocks nothing**, U10 closed without it |
| **S-2 spike passed** | tech-lead | ✅ **GREEN 2026-09-02** (`7777042`) — both authority scripts accept our signature; §4.4 frozen, U-2 may proceed |
| **U-0 built, reviewed, verified** | tech-lead | ✅ **2026-09-02/03**, branch `build/2b-u0-toolchain-schema-contract`. Independent review **BLOCKED** it once (the `payment_code` conflation above); fixed, re-reviewed, cleared. Verifier: 28/28 on PGlite from a clean `npm ci`. Contract **v1.2.0**. |
| **U-0 on real Postgres 17** | verifier | ✅ **PROVEN BY EXECUTION 2026-09-03** — CI run [`33795038506`](https://github.com/mhogild/POS-all-in-one/actions/runs/33795038506), green first attempt on merge `ca90fe7`. PostgreSQL **17.11** service container, `DATABASE_URL` set, `0001_event_core` applied over the pg wire driver, **28/28 in 2.16 s** (~38 s on PGlite, so the two legs are genuinely different drivers). `DROP SCHEMA public CASCADE` needed no change: `pos` owns `pos_test` and is therefore a member of `pg_database_owner`. Still true: no Postgres, Docker or `psql` on the dev machine, so local green remains PGlite-only and CI stays the only place divergence surfaces. |
| **⚠️ Upstream: `SPEC.md` approved** | **human** | ✅ `455d5fc` |
| **⚠️ Upstream: `RESEARCH.md` reviewed** | **human** | ✅ `6e3ac80` |
| **Plan approved** | **human** | ✅ **approved 2026-09-02** |
| **All build units merged** | tech-lead | ✅ U-0…U-6, U-S1, U-4a…U-4d — last merge `2cd1222`, 2026-09-30, contract **1.6.0** |
| **Phase verification V-1…V-8** | verifier + code-reviewer | ✅ **all pass 2026-09-30** — CI `36750485869` both legs (§8) |
| **Checkpoint** | solution-lead | ✅ 2026-09-30 — `SUMMARY.md`, `OUTCOME.md`, D-108…D-112 |

> **An unapproved plan does not proceed to `/agent-team:build`.** Record approval as its own commit,
> per this project's convention.

**Residues this plan carries forward unchanged, and does not pretend to close:** **U7** (offline
numbering — P-D6's port is what keeps it a strategy swap) · **U14** (citation hygiene — U-6) ·
**U15** (bogføringsloven § 19 — travels to GA) · **U16** (chain across certificate rotation —
`chain_segment` keeps both answers open, per AC-11) · **U19** (does *fortløbende* prohibit gaps —
P-3's email; 2b builds to AC-5 as written either way) · **SPEC O-4** (infrastructure access
management, backup, § 15 nr. 1–2 — a live obligation, deferred with eyes open, and it must be
sequenced before Milestone 1 exits).

> ✅ **Superseded 2026-09-15:** `.planning/STRATEGY.md` now exists (D-88). 2b still closed with no
> prediction to check, because it was specced before the strategy — see `OUTCOME.md`. The note below
> is kept as written.
>
> **⚠️ Still no `.planning/STRATEGY.md`.** 2b is the **fourth** consecutive item closing without a
> business objective or key result, so no truthful `OUTCOME.md` can be written for it either.
> `/agent-team:product-strategy` must run **before item 3 is specced** — the SPEC's waiver expires
> with this item, and compliance work is the last kind that survives its absence.
