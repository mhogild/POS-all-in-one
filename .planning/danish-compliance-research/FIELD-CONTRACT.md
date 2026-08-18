# FIELD CONTRACT (DRAFT — UNVERIFIED)

**Companion to** `RESEARCH.md` (2026-08-18) · **Status:** ⚠️ **every item below is UNVERIFIED**

> **Do not build against this file.** `RESEARCH.md` §0 records that no primary source was
> reachable from this environment. This document has the *shape* SPEC criterion 8 asks for — one
> testable obligation per line, each pointing at the finding that would justify it — but the
> findings behind it are all secondary-source-only and formally unknowns. Its real job today is
> to be the **checklist for the verification session**: each row is a question to answer against
> the statutory text, and a box to tick when it is.
>
> Obligations state **what must be recorded**, never how to store it. Item 2 owns the schema.

**Confidence key:** `U?` = the unknown in `RESEARCH.md` §4 that governs this row.
**Verified column:** ☐ until someone has read the cited primary source and dated it.

---

## A. Electronic journal — per-transaction obligations

| # | Obligation | Source of claim | Governing unknown | Verified |
|---|---|---|---|---|
| J1 | Each transaction records the operator's **CVR number** | RESEARCH §2.2 | U2 | ☐ |
| J2 | Each transaction carries a **consecutive number unique to the operator**, with no gaps | RESEARCH §2.2 | U2, U4 | ☐ |
| J3 | Each transaction records the **time the purchase started** | RESEARCH §2.2 | U2 | ☐ |
| J4 | Each transaction records the **time it completed or was cancelled**, distinguishing the two | RESEARCH §2.2, §2.5 | U2, U5 | ☐ |
| J5 | Each transaction records **everything the receipt must show** (all of §B) | RESEARCH §2.2 | U2 | ☐ |
| J6 | **Every action** on or through the system is journalled — not only completed sales | RESEARCH §2.2 | U2 | ☐ |
| J7 | Journal entries can never be **added out of band, edited, or deleted**, and the system must not be connectable to anything that permits it | RESEARCH §2.4 | U3, U4 | ☐ |
| J8 | Transaction data is **cryptographically signed** with an OCES certificate identifying the operator or supplier | RESEARCH §2.4 | **U3 — highest priority** | ☐ |
| J9 | Integrity is **verifiable at inspection** — i.e. a third party can check the journal was not altered | RESEARCH §2.4 | U3, U4 | ☐ |
| J10 | **UNENUMERATED REMAINDER.** Sources describe "15 technical requirements"; only the above were recoverable. This row exists so the gap is visible in the contract itself | RESEARCH §2.2 | **U2 — blocks freeze on its own** | ☐ |

## B. Receipt (kassebon) — required content

Kept separate from §A per SPEC criterion 3; the two lists are **not** assumed identical.

| # | Obligation | Source of claim | Governing unknown | Verified |
|---|---|---|---|---|
| R1 | Shows the business **name or CVR number** | RESEARCH §2.3 | U6 | ☐ |
| R2 | Shows the **issue date** | RESEARCH §2.3 | U6 | ☐ |
| R3 | Shows the **type of goods** sold | RESEARCH §2.3 | U6 | ☐ |
| R4 | Shows the **total amount including VAT** | RESEARCH §2.3 | U6 | ☐ |
| R5 | **OPEN:** whether the **VAT amount must be broken out separately** on a kassebon, or an inclusive total suffices | RESEARCH §2.3 | **U6 — explicitly unresolved** | ☐ |
| R6 | Above DKK 3,000 incl. VAT, the **simplified-invoice** tier applies instead and adds an **invoice number** | RESEARCH §2.3 | U6 | ☐ |

## C. Corrections and voids

| # | Obligation | Source of claim | Governing unknown | Verified |
|---|---|---|---|---|
| C1 | A mistaken sale is corrected by a **reversing entry**, never by deletion | RESEARCH §2.5 (implied, not stated) | U5 | ☐ |
| C2 | The **cancelled/voided transaction itself remains** in the journal | RESEARCH §2.5 | U5 | ☐ |
| C3 | The **time of cancellation** is recorded | RESEARCH §2.5 | U5 | ☐ |
| C4 | **OPEN:** what else the record must retain about a correction — reason, operator identity, authorising staff member, link to the reversed transaction. **No source addressed this** | RESEARCH §2.5 | **U5** | ☐ |

## D. Export

| # | Obligation | Source of claim | Governing unknown | Verified |
|---|---|---|---|---|
| E1 | The system produces a file **directly from the electronic journal** in **SAF-T** (OECD Standard Audit File – Tax) | RESEARCH §2.6 | U7 | ☐ |
| E2 | The export is deliverable **digitally to SKAT on an inspection visit** | RESEARCH §2.1, §2.6 | U7 | ☐ |
| E3 | The export file is **signed with an OCES certificate** on request | RESEARCH §2.4, §2.6 | U3, U7 | ☐ |
| E4 | **OPEN:** which SAF-T **version/schema**, and whether the cash-register variant differs from the bookkeeping one | RESEARCH §2.6 | **U7** | ☐ |

*Design implication if E1–E4 hold:* the export port's primary contract is a schema-fixed signed
XML over a date range, with any bookkeeper-friendly CSV sitting on top of it — not the reverse.

## E. Retention

| # | Obligation | Source of claim | Governing unknown | Verified |
|---|---|---|---|---|
| T1 | Records are retained **5 years from the end of the financial year** they relate to | RESEARCH §2.7 | U8 | ☐ |
| T2 | Retention is **digital**, at the business or a third party, with ongoing **backups** | RESEARCH §2.7 | U8 | ☐ |
| T3 | **OPEN:** what a POS must retain — raw events, derived projections, rendered receipts, or all three | RESEARCH §2.7 | **U8** | ☐ |

---

## What this contract already tells item 2, even unverified

Two structural warnings survive regardless of how the details land, and both are worth carrying
into the plan as *risks to design against*, not as settled requirements:

1. **J8/J9 (signing) may make `PROJECT.md` C3 insufficient.** Append-only satisfies J7. It does
   not by itself satisfy J8 or J9. If those hold, the event record needs signature material and
   probably a hash chain from its very first migration.
2. **J2 (gapless per-operator sequence) sits awkwardly with C3's** "no server-generated
   autoincrement is load-bearing in business logic." A gapless operator-scoped sequence is a
   server-side ordering guarantee. These two constraints need reconciling in the plan — that is a
   design question for item 2, and this file only flags it.

**Gate:** this file becomes a real contract when every ☐ above is ☑ against a dated primary
source, and not before.
