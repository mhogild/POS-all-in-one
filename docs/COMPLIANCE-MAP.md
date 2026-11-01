# COMPLIANCE MAP — the 27 obligations, row by row

**Item 2b, build unit U-6.** Discharges SPEC **AC-12** and item 2a's condition ①.

The source of truth for the obligations is
[`.planning/danish-compliance-research/FIELD-CONTRACT.md`](../.planning/danish-compliance-research/FIELD-CONTRACT.md)
**§A + §A.2 — 27 rows, not the original 17.** This document answers, for each of them: **where does
it land?** Every row names exactly one of —

* a **field** in `db/migrations/0001_event_core.sql`,
* an **event type** from `docs/CONTRACT.md` §4,
* a capability **deferred**, *with its roadmap item*,
* or a **deployment constraint** on how the product is run.

— or a combination, joined by `+`. **All 27 are accounted for. None is silently dropped.**

> **This file is machine-checked.** `tests/compliance/field-contract.test.ts` parses
> `FIELD-CONTRACT.md` for its J-row IDs and asserts the set below is **equal** to it — an obligation
> added upstream and not answered here fails the suite, and so does a row here that upstream does not
> have. It also asserts that every `` `table.column` `` in the **Lands in** column exists in the
> migration, that every `` `event.type` `` there is one of the ten, and that every row whose
> disposition includes `deferred` names a roadmap item or says `unscheduled`. **The table shape below
> is load-bearing; do not reformat it without reading the test.**

---

## 1. The map

**Reading the Evidence column.** `[A]` = verbatim provision text · `[B]` = authority-authored
guidance, carrying `FIELD-CONTRACT.md`'s own grade. The date is **the date that source was read**,
not the date it was written. §5 explains why the dates matter and what is *not* claimed.

<!-- compliance-map -->

| ID | Obligation | Disposition | Lands in | Evidence |
|---|---|---|---|---|
| **J-01** | Every **action** through the system is recorded — not only completed sales | event type | The sixteen types on `journal_event` (ten at first; `0010` added four auth types, `0012` the two drawer types `drawer.opened` / `drawer.closed`, mapped to `13999` on their own SAF-T *basics* rows, D-840). An abandoned purchase is `sale.discontinued`; in-progress actions are `sale.started` and `sale.line_added` — none of the three produces a transaction row. all three need `predefinedBasicID` **13999**, which the `CHECK` has admitted since migration `0002` §5 (it was rejected before) | § 64 nr. 1 [A, read 2026-08-22] |
| **J-02** | The journal records **all information required on the customer receipt** — a superset, never a subset | field | `journal_transaction`, `transaction_line` and `transaction_payment` hold every §B datum; `rendered_receipt` additionally stores the issued bytes, so the journal is strictly richer than the receipt | § 64 nr. 2 1. pkt. → § 66 [A, read 2026-08-22] |
| **J-03** | The **CVR number** of the erhvervsdrivende, per transaction | field | `company.cvr`, reached from `journal_transaction.company_id`; the same value is inside `journal_transaction.signed_message` as `companyIdent` | § 64 nr. 2 litra a [A, read 2026-08-22] |
| **J-04** | A **consecutive transaction number, unique per CVR**, with no gaps | field | `journal_transaction.nr`, allocated from `consecutive_number_counter.next_value` whose primary key **is** the scope. `UNIQUE (company_id, nr)`. Gap-free because the counter rolls back with the transaction — never a `SEQUENCE` | § 64 nr. 2 litra b [A, read 2026-08-22] · SAF-T §6.1 `nr` [B, read 2026-09-05] |
| **J-05** | **Two distinct timestamps** — purchase start, and completion **or discontinuation** | field + event type | `journal_transaction.started_at` and `journal_transaction.finalised_at`; a discontinued purchase is recorded as `sale.discontinued`, which RESEARCH §6 names the row most likely to be missed | § 64 nr. 2 litra c [A, read 2026-08-22] |
| **J-06** | **Two distinct identifiers:** (a) the serial number of the *system*, (b) *which register* | field | (a) `cash_register.system_serial_number` — never signed. (b) `cash_register.register_id` — SAF-T `registerID`, and **one of the 11 signed fields**. Never collapsed | § 64 nr. 2 litra e [A, read 2026-08-22] · SAF-T §4.3 [B, read 2026-09-05] |
| **J-07** | **Which employee** performed the transaction | field | `journal_transaction.emp_id` (signed), `employee.emp_id`, `transaction_payment.emp_id` (the XSD requires one per payment), `journal_event.employee_id` — ⚠️ nullable, finding **F-7** | § 64 nr. 2 [A, read 2026-08-22] · SAF-T §6.1 `empID` **M** [B, read 2026-09-05] |
| **J-08** | A **digital signature over the transaction data** | field | `journal_transaction.signature`, with the exact bytes signed persisted verbatim in `journal_transaction.signed_message` so the signature stays re-verifiable in year four without our formatter | § 64 nr. 1 [A, read 2026-08-22] |
| **J-09** | The signature **includes the previous transaction's signature**, scoped to the same company in the same register | field | `journal_transaction.previous_signature`, scoped by `chain_segment` and guarded by two constraints that catch a fork **within** and **across** segments. A chain head seeds with the literal `0` in `chain_segment.seed_signature` | signature guideline v1.5.2 §2.1 nr. 6 [B, via S-2 2026-09-02] |
| **J-10** | The signature is created **at finalisation**, never batched | field | `journal_transaction.finalised_at` and `journal_transaction.signed_message` are written in the one finalisation transaction. The ordering — allocate → format → sign → render → append → project — is fixed and owned by U-4b (`src/core/finalise.ts`, CONTRACT §7.4) | § 64 nr. 1 [A, read 2026-08-22] · sig. guideline §2.1 nr. 5 [B, via S-2 2026-09-02] |
| **J-11** | **Every** journalled transaction is signed; nothing sits outside the chain | field | `journal_transaction.signature`, `journal_transaction.previous_signature` and `journal_transaction.signed_message` are all `NOT NULL`, as are `journal_transaction.signing_key_id` and `journal_transaction.chain_segment_id`. There is no representable unsigned transaction | sig. guideline §2.3 [B, via S-2 2026-09-02] |
| **J-12** | The certificate is a Danish **OCES3 organisationscertifikat (VOCES)** — identifying the trader **or** the supplier, never both | field | `signing_key.certificate_pem`, resolved per `(company, cash_register)`. There is no global certificate row, by design (AC-9). The eIDAS alternative asserted by the first compliance spike was **withdrawn** — no such clause exists in § 64 | § 64 nr. 1 [A, read 2026-08-22] · sig. guideline §1.5.2 [B, via S-2 2026-09-02] |
| **J-13** | Signing uses **RSA-SHA512-3072**, PKCS#1 v1.5 | field | `signing_key.key_version` — stored per transaction so a signature survives rotation. The construction is frozen and unambiguous in the contract, and was accepted by both of Skattestyrelsen's own scripts | sig. guideline §2.4 [B, via S-2 2026-09-02, GREEN] |
| **J-14** | The system contains **no function** (stk. 2) and is **not connectable** to software or hardware (stk. 3) that can add, edit or delete journal information | deployment constraint | Five **protected** tables — `journal_event`, `journal_transaction`, `transaction_line`, `transaction_payment`, `rendered_receipt` — which no application path may `UPDATE` or `DELETE`, enforced at runtime by U-1's guard (`appendOnly()` in `src/journal/append-only.ts`) and by a text lint (`npm run lint:append-only`, `tools/lint/no-journal-mutation.ts`) over the `.ts` files under `src/` and `db/` — it **deliberately skips `db/migrations/*.sql`**, because a migration's `ALTER TABLE` is a reviewed schema change, not an application path rewriting a row. ⚠️ **Below the application layer (O-4 units 1–2, 2026-10-01):** **Postgres (CI today; any future server deployment):** the application connects as pos_app, which holds only `SELECT, INSERT` on the five journal tables, so UPDATE/DELETE/TRUNCATE are refused by privilege (`42501`) before the `ENABLE ALWAYS` triggers (migration `0003`, `P0001`) are reached. Those triggers refuse every principal that does hold the privilege. pos_app is neither owner nor superuser, so it cannot disable or drop the triggers, replace the function, drop the tables or set session_replication_role, and the app refuses to start as the owner or a superuser. **Still able to bypass:** the owner role pos_owner (through the migration login) and any superuser. That is credential custody and operations (bogføringsloven § 15 nr. 1–2), not a database setting. **PGlite offline tills:** the database is single-user and that user is a superuser, so role separation cannot apply. The control there is the O-4 triggers plus **detection** by the signature chain and receipt digest. That is a stated temporary control (D-186), not prevention. O-4 on the till is "partially closed by a temporary control", never "closed", until the till roadmap work and the open Danish-advisor question answer it (both tracked outside this row; see CONTRACT §7.5). (Proven per form and table by `tests/journal/db-immutability.test.ts` and `tests/db/role-separation.test.ts`; V-6, 2026-09-30, proved the application paths: 250 mutation attempts, 0 executed.) Never describe the journal as "DB-protected" without these qualifiers. **Status stays partial.** **stk. 3 reaches infrastructure**: owner/superuser credential custody, backup posture and access management are operational, and the till is a temporary control (D-186) — SPEC **O-4**'s residue, sequenced before Milestone 1 exits | § 64 **stk. 2 + stk. 3** [A, read 2026-08-22] |
| **J-15** | **Digital payments are registered automatically** into the journal | field + deferred → **item 10** | `transaction_payment.digital_payment_ref` carries the terminal's reference from the first migration. The *automatic* capture needs a terminal, which is **item 10** (payment terminal integration, momsloven § 55 d / X-04). 2b makes the tender model able to carry it; it does not integrate a terminal | § 64 nr. 7 [A, read 2026-08-22] |
| **J-16** | **Any voluntary data** the system stores about a transaction is **also** in the journal — never richer outside than inside | deployment constraint | `journal_event.payload` is where voluntary data goes. The obligation is a prohibition on a *second* store, so it binds every later unit rather than adding a column: no unit may hold transaction data outside the journal. Residue **R-B** records that the payload's shape is not pinned | FAQ (leverandører) Q7 [B, read 2026-08-22] |
| **J-17** | **Training / test registrations** are journalled **and** distinguishable as non-sales | event type + field | `training.registration`, and `journal_transaction.training_id` → SAF-T `trainingID`. The column is `boolean NOT NULL` with no `DEFAULT` since migration `0002` §6, matching the mandatory boolean element (before `0002` it was nullable *text*) | § 64 nr. 13 [A, read 2026-08-22] · SAF-T `trainingID` **M** [B, read 2026-09-05] |
| **J-18** | The **payment method used**, per transaction | field | `transaction_payment.payment_type` — the supplier's own `basicID`, a **pointer** — plus `transaction_payment.saft_predefined_basic_id`, where the `12001`–`12999` domain actually lives. A `CHECK` of `12001`–`12999` on the *pointer* would have rejected the authority's own sample file | § 64 nr. 2 litra d [A, read 2026-08-22] · Code list v1.3.0 §2.4 [B, read 2026-09-05] |
| **J-19** | A **Z-report** whose generation is registered in the journal **before** counters reset | event type + deferred → **item 7** | `report.z_generated`, `predefinedBasicID` **13009**. 2b builds the event type so the generation can be recorded; the report itself — shift close, cash count, takings by tender and VAT rate — is **item 7** (day-end reporting & Z-report). The `eventReport` sub-structure is a gap, routed to item 7 | § 64 nr. 5 [A, read 2026-08-22] · Code list v1.3.0 §2.5 [B, read 2026-09-05] |
| **J-20** | An **X-report** (turnover to date, no reset) | event type + deferred → **item 7** | `report.x_generated`, `predefinedBasicID` **13008**. Same split as J-19: the event type is 2b's, the report is item 7's | § 64 nr. 6 [A, read 2026-08-22] · Code list v1.3.0 §2.5 [B, read 2026-09-05] |
| **J-21** | **Separate totals per tender type** — cash / card / mobile | field | `proj_tender_totals`, keyed on `transaction_payment.payment_type` — the tender the supplier defined, which is what a Z report groups by, not a `12xxx` code. Summed from `transaction_payment.amount_minor` | § 64 nr. 8 [A, read 2026-08-22] |
| **J-22** | A built-in **clock on Danish normal time**, and **every adjustment of system time journalled** | event type + deployment constraint | The adjustment is `system.clock_adjusted`. The **clock itself is a deployment constraint** — the terminal must run Danish normal time; nothing in the schema can enforce it, and `journal_event.occurred_at` is a UTC instant precisely so the Europe/Copenhagen rendering is derived rather than trusted. ⚠️ SAF-T v1.5.3 publishes **no `basicType` 13 code for a clock adjustment**; see `docs/SAFT-SUFFICIENCY.md` §7 | § 64 nr. 9 [A, read 2026-08-22] |
| **J-23** | A **printer function** attached for receipts, unless the customer pre-accepted digital delivery | deferred → **item 12** | No schema surface. **Item 12** (desktop shell + hardware — cash drawer, USB receipt printer, scanner) is the device port's second driver. The *digital-delivery pre-acceptance* half has no roadmap item and is **unscheduled** — see §4 | § 64 nr. 10 [A, read 2026-08-22] |
| **J-24** | A receipt printable **on demand**, with **positive and negative amounts clearly distinguished** | field + deferred → **item 12** | The document is `rendered_receipt` — deterministic, persisted, retrievable, its digest on `journal_transaction.receipt_digest`. The distinction is `journal_transaction.amnt_tp` (`C` sale / `D` return) and `transaction_line.amnt_tp`, rendered visibly by U-5. **Printing** is item 12 | § 64 nr. 11 [A, read 2026-08-22] · bogf. § 22 [A, read 2026-08-22] |
| **J-25** | Where the system is for **multiple sellers**, transactions **and totals** are recorded separately per seller | field | `proj_seller_totals`, keyed on `journal_transaction.emp_id`, carrying transaction count and both amounts per seller per business date. Per-transaction attribution is `journal_transaction.emp_id`; per-payment is `transaction_payment.emp_id` | § 64 nr. 12 [A, read 2026-08-22] |
| **J-26** | Where cash is accepted: **cash drawer** plus **float / vekselkasse** capability | deferred → **item 12** | No schema surface in 2b. **Item 12** carries the cash drawer. ⚠️ The **float/vekselkasse** half — coin and note type breakdown — has no roadmap item and is **unscheduled**; SAF-T's `reportEmpOpeningChangeFloat` sub-structure (§5.15–5.16) is where it would export, and that belongs with item 7 | § 64 nr. 14 [A, read 2026-08-22] · lov om betalinger § 83 stk. 1 [A, read 2026-08-22] |
| **J-27** | If the journal is held by a **third party**, requirements nr. 2–14 apply **unchanged** | deployment constraint | **A multi-tenant cloud POS is the third-party case**, and hosting relaxes nothing. Binds this product's deployment model directly: every obligation above must hold for a café whose journal lives on our infrastructure. Adds no column — it removes an excuse. It is also what makes SPEC **O-4** (§ 15 nr. 1–2 IT-security, access management, backup) *our* obligation and not only the café's | § 64 nr. 15 [A, read 2026-08-22] |

**27 rows. 27 accounted for.**

---

## 2. The same map, counted

| Disposition | Rows | Which |
|---|---|---|
| **field** only | 14 | J-02, J-03, J-04, J-06, J-07, J-08, J-09, J-10, J-11, J-12, J-13, J-18, J-21, J-25 |
| **field + event type** | 2 | J-05, J-17 |
| **field + deferred** | 2 | J-15 → item 10 · J-24 → item 12 |
| **event type** only | 1 | J-01 |
| **event type + deferred** | 2 | J-19 → item 7 · J-20 → item 7 |
| **event type + deployment constraint** | 1 | J-22 |
| **deferred** only | 2 | J-23 → item 12 · J-26 → item 12 |
| **deployment constraint** only | 3 | J-14, J-16, J-27 |
| | **27** | |

**This summary is prose; §1 is the record.** The test counts the parsed §1 table, not this one — a
figure here that drifts from §1 is a documentation bug, and the way to find it is to read §1.

### 2.1 ⚠️ One row is dispositioned but **not dischargeable today**

**The table above counts the Disposition column, and a reader who stops there gets a cleaner picture
than the truth.** One obligation names a field, which is honest because the field exists, while a
schema defect stops it being satisfied. §1's `Lands in` cell flags it; this table is so that §2
does too.

J-01 (F-3) and J-17 (F-2) were in this table until migration `0002` (build unit U-S1) resolved both
findings. See `docs/SAFT-SUFFICIENCY.md` §5.4.

<!-- compliance-blocking -->

| ID | §1 says | But this blocks it | Until |
|---|---|---|---|
| **J-07** | field | **F-7** — `journal_event.employee_id` is nullable while SAF-T `event/empID` is `M 1..1`, so an event without an operator cannot be exported | **item 16** decides: require an operator, or define a system pseudo-employee |

The findings are `docs/SAFT-SUFFICIENCY.md` §5. The test asserts this table names **exactly** the
J-rows whose `Lands in` cell cites an `F-n`, and that each cited finding actually exists over
there — so a finding cannot be quietly dropped from one document while the other still points at
it.

**Nothing in §1 is deferred without a roadmap item or an explicit `unscheduled`.** Six rows carry a
`deferred`: J-15 → **item 10**; J-19 and J-20 → **item 7**; J-23, J-24 and J-26 → **item 12**. Two
of those rows also name an `unscheduled` half — see §4.

---

## 3. What 2b builds versus what it defers, said plainly

**2b builds the event types so the journal can record these things happening. It does not build the
features.** That is SPEC §4's line and it is the single most misreadable thing in this map:

| Row | 2b ships | 2b does **not** ship |
|---|---|---|
| J-19 / J-20 | `report.z_generated`, `report.x_generated` and their `predefinedBasicID`s | the X and Z **reports** — item 7 |
| J-22 | `system.clock_adjusted` | any clock management — a deployment constraint |
| J-17 | `training.registration`, `journal_transaction.training_id` | a training **mode** — item 4/5 |
| J-15 | `transaction_payment.digital_payment_ref` | terminal integration — item 10 |
| J-23 / J-26 | nothing | printer, cash drawer, float — item 12 |
| J-24 | `rendered_receipt` and the sign distinction | **printing** — item 12 |

---

## 4. ⚠️ Two obligations whose destination does not exist on the roadmap

Recorded rather than invented — and **the first of the two has since been fixed by the coordinator,
because this section named it.**

1. ✅ **E-10 — the statutory SAF-T XML writer — now has an item, and this document is why.** When
   U-6 wrote this section, `ROADMAP.md` ran 1, 2a, 2b, 3–15 and **none of them was the statutory
   export**: SPEC §4 deferred it to *"its own later item"*, `PLAN.md` §6 U-6 repeated it, and no such
   item had ever been created — so every finding routed *"→ E-10"* pointed at nothing. Item 7 is
   *day-end reporting & Z-report … bookkeeper export*, and **E-08 says in terms that the commercial
   bookkeeper export is a different artifact and does not discharge the statutory one.**
   **Closed 2026-09-06 (D-64): `ROADMAP.md` item 16, Milestone 2, flagged a GA blocker.** Every
   route in `docs/SAFT-SUFFICIENCY.md` §5 now points at item 16, and the test resolves every routed
   item number against `ROADMAP.md` rather than trusting the arrow.
2. **J-23's digital-delivery pre-acceptance** and **J-26's float / vekselkasse breakdown** — the
   halves of those two rows that item 12 does not cover. Both marked `unscheduled` above.

**Item 16 was the coordinator's to schedule and is done.** The two half-obligations in 2 remain
unscheduled and are named here so a checkpoint or a `/agent-team:plan` for item 3 sees them.

---

## 5. Citation hygiene — U14 / SPEC **O-3**

**What is claimed, exactly.** Every `[A]` and `[B]` grade in §1 is **carried from item 2a's
confirmation pass**, which opened the primary sources directly on **2026-08-22** and recorded each
retrieval in `CONFIRMATIONS.md` §1. **U-6 did not re-open retsinformation.dk.** Sources U-6 *did*
open, on **2026-09-05**, are exactly four, all vendored: `SAF-T.xsd` v1.0.4, technical description
v1.5.3, Code list v1.3.0, and `db/migrations/0001_event_core.sql`.

**The provision, and the read date.** Where §1 writes *"§ 64 nr. 5"* it means **§ 64 of
bekendtgørelse nr. 1435 af 29/11/2023 om merværdiafgift (momsbekendtgørelsen), as amended by BEK
nr. 1075 af 03/10/2024, read in full 2026-08-22.** Retention rows trace to **lov om bogføring,
LOV nr. 700 af 24/05/2022, read in full 2026-08-22.**

> 🛑 **What is *not* claimed, and this is the residue itself.** This document does **not** assert
> that *"BEK 1435/2023 § 64"* is the current consolidated text at 2026-09-05. **U14 / SPEC O-3 is
> open**: which bekendtgørelse rewrote momsbekendtgørelsen § 65 with effect from 01/01/2025, and
> whether it also touched § 64, was never established. Item 1 cited the **wrong document** for this
> provision once already — `BEK 808/2015 § 64` concerns foreign businesses under the special
> schemes, not cash registers — which is why the correction ritual here is a provision plus a date
> rather than a bare ELI link. **Anyone relying on this map for a legal conclusion must re-verify
> the consolidated text on the day they rely on it.**

Three upstream corrections are inherited and must not be quietly undone:

* **T-03 is withdrawn.** *"Printable in clear text without processing, calculation or adjustment"* is
  **not** statutory language — LOV 700/2022 was searched for `klar skrift`, `bearbejdning`,
  `beregning`, `tilpasning` with no matches. D3 stands on **bogføringsloven § 22** and **§ 64
  nr. 10–11** instead.
* **J-12's eIDAS clause is withdrawn.** No *"or an eIDAS certificate at corresponding security
  level"* alternative exists in § 64.
* **C-05's original-transaction reference is a *product* decision, not a compliance requirement.**
  `journal_transaction.corrects_transaction_id` and `journal_transaction.correction_kind` exist
  because C-04's full-versus-partial VAT distinction and J-24's positive/negative rule must both be
  derivable. **SAF-T requires it at no published version through v1.5.3 — `refID` is not a
  correction pointer. It may never be described as a compliance requirement, nor its absence as a
  gap.**

---

## 6. **U15 is open, and this document does not close it**

**bogføringsloven § 19** imposes a pre-market notification duty on suppliers of digital
**bookkeeping** systems. **Whether a POS is caught by it is genuinely ambiguous and is unresolved.**

* It appears in no row of §1, because it is **not** a § 64 journal obligation — it is a duty on
  *us*, the supplier, not on the café's till.
* It **does not block item 2b** and never did (`SPEC.md` §5 **O-6**; item 9's `FINDINGS.md` §8).
* It **may block GA**.
* It is a **statutory interpretation with compliance liability** — an `ESCALATION.md` **S-5**
  question. **It is the human's, and it is the top question for a Danish advisor.** No agent on this
  team, U-6 included, may resolve it.

One consequence is already load-bearing and is recorded rather than decided: `PROJECT.md` §4's
*"not a full ERP / accounting package"* is **now compliance-relevant**. Widening scope toward
bookkeeping is no longer only a product decision — it changes the odds on U15.

---

## 7. Where the map does **not** reach

* **§B receipt obligations (R-01…R-10), §C corrections (C-01…C-05), §D exports (E-01…E-10) and §E
  retention (T-01…T-06)** are not enumerated here. AC-12 is about §A's 27 rows. §D is answered by
  `docs/SAFT-SUFFICIENCY.md`; §C is U-4d's (`src/core/correction.ts`) and is contracted in `docs/CONTRACT.md` §7.3 and §7.14.
* **No claim that any of the 27 is *verified working*.** This map proves the obligations are
  **accounted for in the design** and that the fields exist. J-01's guard, J-04's gap-freedom, J-09's
  chain and J-14's append-only are proven by **their own units' tests**, not by this document.
* **No migration.** U-6 does not touch `db/migrations/**`. Findings **F-1** through **F-8** are
  routed in `docs/SAFT-SUFFICIENCY.md` §5.

---

### Provenance

Written 2026-09-05/06 at `build/2b-u6-compliance`, against `FIELD-CONTRACT.md` as revised 2026-08-22
(27 rows), `docs/CONTRACT.md` v1.2.0, and `db/migrations/0001_event_core.sql` as it actually stands.
Brought up to migration `0002` on 2026-09-15 at `build/2b-us1-schema`: J-01 and J-17 are no longer
blocked (F-3 and F-2 resolved), and column references resolve against the schema every migration
builds.
Re-checked at the item-2b checkpoint, 2026-09-30, against `docs/CONTRACT.md` **v1.6.0** and the tree after
U-4d (merge `2cd1222`): unit references now name the sub-unit that actually built them (U-4b finalisation,
U-4d corrections), and J-14 states that the append-only protection is application-layer only (SPEC **O-4**,
D-108). No row changed its landing place.
Updated 2026-10-01 for O-4 unit 1 (migration `0003`, contract v1.7.0): J-14 now reads DML on the journal tables is refused by database triggers (`ENABLE ALWAYS`, migration `0003`). The table owner or a superuser can still bypass them: disable or drop the triggers, replace the function, or drop the tables. Today every connection (PGlite at the till, CI's `pos` user) is both. Closing that is O-4 unit 2.
Updated 2026-10-01 for O-4 unit 2 (migration `0004`, contract v1.8.0): J-14 now reads **Postgres (CI today; any future server deployment):** the application connects as `pos_app`, which holds only `SELECT, INSERT` on the five journal tables, so UPDATE/DELETE/TRUNCATE are refused by privilege (`42501`) before the `ENABLE ALWAYS` triggers (migration `0003`, `P0001`) are reached. Those triggers refuse every principal that does hold the privilege. `pos_app` is neither owner nor superuser, so it cannot disable or drop the triggers, replace the function, drop the tables or set `session_replication_role`, and the app refuses to start as the owner or a superuser. **Still able to bypass:** the owner role `pos_owner` (through the migration login) and any superuser. That is credential custody and operations (bogføringsloven § 15 nr. 1–2), not a database setting. **PGlite offline tills:** the database is single-user and that user is a superuser, so role separation cannot apply. The control there is the O-4 triggers plus **detection** by the signature chain and receipt digest. That is a stated temporary control (D-186), not prevention. O-4 on the till is "partially closed by a temporary control", never "closed", until item 13 and the Danish-advisor question (with U15) answer it.
J-14 **stays partial**: owner/superuser custody is operational, and the till is a temporary control (D-186).
Roadmap item numbers are read from `ROADMAP.md`; where no item exists, §4 says so instead of
inventing one.
