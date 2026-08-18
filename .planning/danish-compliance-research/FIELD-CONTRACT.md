# FIELD-CONTRACT — draft obligations for the item-2 event contract

**Level 2 · Roadmap item 1 · SPEC criterion 8.** Companion to `RESEARCH.md`.
**Written:** 2026-08-18 · **Status:** ⏳ draft — awaiting the same human review as `RESEARCH.md`

**What this is.** A checklist of **obligations**, each written as a single testable statement, so
item 2's frozen contract can be **checked against it** rather than merely informed by it
(SPEC §6, decision 3). Every item points at the finding in `RESEARCH.md` that justifies it.

**What this is not.** Not a schema. Not table or column names. Not a design. SPEC §4 names
"research that starts proposing table structures" as a specific risk — obligations here are stated
as *"the record must carry X"*, and **how** is item 2's call.

**Confidence.** Every obligation inherits `RESEARCH.md` §0: derived from search extracts of primary
sources, **not from primary text read in context**. Items marked **⚠ unverified** additionally
depend on an unknown that `RESEARCH.md` §11 lists as blocking.

**Status key** — 🔒 obligation stands · ⚠ shape known, detail unverified · 🚩 known incomplete

---

## A. Journal — per transaction

| # | Obligation | Source | Status |
|---|---|---|---|
| **A1** | The record carries every element that section **C** requires on the receipt, for every transaction. | R §2 J1 | 🔒 |
| **A2** | The record carries the business's **CVR number** on every transaction — independently of whether the receipt printed it. | R §2 J2 | 🔒 |
| **A3** | The record carries a **consecutive transaction number, unique per CVR**, forming an unbroken sequence. It exists whether or not it is printed. | R §2 J3, §3 | 🔒 |
| **A4** | The record identifies **which cash register** produced the transaction, distinguishably within one system. | R §2 J4 | 🔒 |
| **A5** | The record identifies **which employee** performed the transaction. | R §2 J5 | 🔒 |
| **A6** | The record carries the transaction's **digital signature** and the **predecessor signature** it chains to. | R §2 J6, §4 | 🔒 |
| **A7** | The record carries a **transaction/event type** drawn from the SAF-T Cash Register vocabulary (`BasicType` / `PreDefinedBasicID`). | R §5, §6 | ⚠ *U-6* |

## B. Journal — actions that are not sales

| # | Obligation | Source | Status |
|---|---|---|---|
| **B1** | **Every action** through the system is recorded — not only sales. The log is a till-action log of which sales are one kind. | R §2 | 🔒 |
| **B2** | **Cash drawer open and close** are recorded as journal events, including a no-sale open, with A4 and A5 attribution. | R §2 J7 | 🔒 |
| **B3** | **Returns / credit notes** are recorded as their own events (SAF-T `13013` receipt event, `11013` line code). | R §2 J8, §5 | 🔒 |
| **B4** | **Training / test transactions** are recorded and flagged as training, distinguishable from live sales in the journal and in export. | R §2 J9, §3 R7 | 🔒 |

## C. Receipt — required content

Stated for the **kassebon** (till receipt), which is what a café counter issues. Full-invoice
obligations are out of scope for item 2.

| # | Obligation | Source | Status |
|---|---|---|---|
| **C1** | The receipt shows the **issue date**. | R §3 R1 | 🔒 |
| **C2** | The receipt shows the business's **name or CVR/SE number** (either satisfies the receipt; **A2 still requires CVR in the journal**). | R §3 R3 | 🔒 |
| **C3** | The receipt shows the **quantity and nature** of each good, or the scope and nature of each service. | R §3 R4 | 🔒 |
| **C4** | The receipt shows the **total amount**. | R §3 R5 | 🔒 |
| **C5** | The receipt shows the **VAT amount**, or the information needed to compute it — a statement that VAT is **20% of the total inc. VAT** satisfies this. | R §3 R6 | 🔒 |
| **C6** | A **training/test receipt is clearly marked invalid** on its face (e.g. *"Træning – ikke gyldig"*). | R §3 R7 | 🔒 |
| **C7** | A **consecutive number is not required on the printed kassebon** — this relaxes the paper only, never **A3**. | R §3 | 🔒 |
| **C8** | Any issued receipt is **re-derivable exactly as issued** for the full retention period, which requires the **tax rule to be recorded on the line** (PROJECT.md C7). | R §3, §7 | 🔒 |

## D. Integrity and tamper-evidence

| # | Obligation | Source | Status |
|---|---|---|---|
| **D1** | Journal information **cannot be added to, edited or deleted** through any feature of the system. | R §4.1 | 🔒 |
| **D2** | The system is **not integrated with software or hardware that would permit** such addition, editing or deletion. *(Reaches direct database access — item-2 `/plan` question.)* | R §4.2, U-7 | 🔒 |
| **D3** | Transaction data is **digitally signed with a Danish OCES certificate** identifying the business owner or the system supplier. | R §4.3 | 🔒 |
| **D4** | Each signature covers **that transaction's data plus the previous transaction's signature**, scoped **per company, per cash register**. | R §4.3 | 🔒 |
| **D5** | The signature uses the algorithm the current SKAT guideline mandates — **RSA-SHA512-3072 via OCES** on the evidence seen. | R §4.3 | ⚠ *U-2* |
| **D6** | The record carries a **signer identity** so the signing party is attributable, whoever that turns out to be. | R §4, U-4 | 🔒 |
| **D7** | **Append-only alone does not satisfy D3–D4.** Item 2's contract must reserve a place for the signature chain even if signing itself lands later. | R §4 verdict | 🔒 |

## E. Corrections and voids

| # | Obligation | Source | Status |
|---|---|---|---|
| **E1** | A mistaken sale is corrected by a **new, oppositely-signed reversing entry** — never by deleting or editing the original. | R §5 | 🔒 |
| **E2** | The **original transaction remains in the journal**, unchanged, after correction. | R §5, §4.1 | 🔒 |
| **E3** | The correcting entry carries a **typed reference to the transaction it corrects**. | R §5 | 🔒 |
| **E4** | The correcting entry is itself a full journal transaction — its own number (A3), attribution (A4, A5) and signature (A6). | R §5 | 🔒 |
| **E5** | Exact field requirements for a correction, and the distinction between **voiding a line mid-sale** and **voiding a completed receipt**, are unestablished. | R §5, U-3 | 🚩 *U-3* |

## F. Export

| # | Obligation | Source | Status |
|---|---|---|---|
| **F1** | The system can **generate a file directly from the electronic journal in SAF-T format** (Danish SAF-T for Cash Register data), UTF-8 XML. | R §6 | 🔒 |
| **F2** | Stored information is **deliverable digitally to Skatteforvaltningen** at, or immediately after, a control visit. | R §6 | 🔒 |
| **F3** | Exported receipts appear in **signature-chain order**, so the chain can be walked and verified. | R §6, §4 | 🔒 |
| **F4** | Every element the SAF-T schema requires has a **source in the event log** — no required element may depend on data the log never captured. | R §6 | ⚠ *U-6* |
| **F5** | Exported values use the **SAF-T code list vocabulary** (VAT codes, `BasicType` / `PreDefinedBasicID`) or map to it losslessly. | R §6 | ⚠ *U-2, U-6* |
| **F6** | The **element-by-element required list is not yet held.** This is the single largest gap between this contract and a checkable one. | R §6, U-6 | 🚩 *U-6* |
| **F7** | The export port serves **two consumers** — the statutory SAF-T file and the bookkeeper export (roadmap item 7). They are not the same artifact. | R §6 | 🔒 |

## G. Retention

| # | Obligation | Source | Status |
|---|---|---|---|
| **G1** | Journal data is retained **at least 5 years from the end of the accounting year** it relates to. | R §7 | 🔒 |
| **G2** | **No process deletes or ages out journal events** within the retention period — no cleanup job, no hard delete, no retention-driven purge. | R §7 | 🔒 |
| **G3** | Data stays **retrievable and producible in a recognised file format** for the whole period (F1). | R §7 | 🔒 |
| **G4** | Because **we** hold the data as a third party, reliable retention is our operational obligation, not only the café's. | R §7 | 🔒 |
| **G5** | The 5-year figure is the conservative reading against a 1-year cash-register-tape rule; **design for 5**. | R §7, U-5 | ⚠ *U-5* |

---

## How item 2 uses this

1. **As an acceptance checklist.** Each row above is a statement the frozen contract either
   satisfies or does not. "Informed by the research" is not the bar — SPEC §6 chose *checked
   against*.
2. **Rows marked ⚠ or 🚩 are not yet checkable.** They depend on `RESEARCH.md` §11's blocking
   unknowns (U-2, U-3, U-6). **A2–A6, B1–B4, C1–C8, D1–D4, D6–D7, E1–E4, F1–F3, F7, G1–G4 are
   stable enough to design against today**; the rest need the verification pass.
3. **Two rows will cost the most design effort**, and both should be tackled first:
   - **D4** (per-register signature chain) against **PROJECT.md C3** (replayable, idempotent,
     client-generated, possibly late-arriving events). `RESEARCH.md` §4 sets out the tension.
   - **F4/F6** (every SAF-T element has a source) — unresolvable until U-6 lands, and the reason
     §11 blocks the freeze.
4. **A5 crosses a roadmap boundary.** Employee identity is required from the first compliant
   transaction, but staff PIN is roadmap item 5. **The field belongs in item 2's contract with a
   stub-able source** — this is not a reason to reorder the roadmap.

## Change control

This contract is **draft** until `RESEARCH.md` is signed off. After the verification pass it should
be re-issued with the ⚠/🚩 rows resolved, and from that point it is **frozen alongside item 2's
contract** — a change to either is a change to both.
