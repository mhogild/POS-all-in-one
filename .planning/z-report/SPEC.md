# SPEC — Z-report core (item 7 groundwork, lane `saft` phase 3 unit 3)

Discovery and spec are merged into this one file (D-227). PLAN: `.planning/z-report/PLAN.md`. Decisions: J-48…J-55.

## Objective and the KR it moves
- **KR2.2 "Day closes true"**, second half (`.planning/STRATEGY.md:175`): **0 øre** difference between the
  Z-report's VAT-rate totals and the same totals re-derived from lines. The first half (cash count against the
  drawer) needs item 5 and is out of scope here.
- Groundwork for **J-19 / § 64 nr. 5** (Z-report), **nr. 6** (X-report) and **nr. 8** (separate totals per
  tender) (`.planning/compliance-confirmation-pass/CONFIRMATIONS.md:97-98,100`), and for SAF-T `eventReport`
  (`docs/SAFT-SUFFICIENCY.md:434`, residue R-B). This unit builds **none of those statutory artifacts**. What it
  builds is the pure figure-computation they will all read.

## Consumer
No human uses this yet. Its consumers are code: item 7's X/Z report screen and the `report.z_generated` journal
event (J-19), and item 16's `eventReport` writer. The people behind those are the shift lead (KR2.2) and,
later, an auditor.

## In scope
- One in-process, **read-only** function `computeZReportCore(db, query)` in `src/reports/`. It covers one cash
  register and one business date (`trans_date`), and returns a typed object with money in minor units (`bigint`).
- Takings: sales, returns (corrections) and net, inclusive and exclusive of VAT. Counts: sales, returns, and
  the journal count as built (D-110).
- Per tender (`payment_type` × currency): count and amount for sales, returns and net.
- Per VAT rate (`rateBasisPoints` × `vatCode` × currency): exclusive amount and VAT for sales, returns and net.
- Training and voided transactions: counted and summed **separately**, and kept out of takings.
- A cross-check: net totals and net tenders must equal 2b's projections, or the function refuses with a named error.

## Out of scope (stated so that creep is visible)
UI and printing. Journalling the report (`report.z_generated`, 13009 — J-19). Resetting counters. Grand totals
since installation. Shift, cash drawer, opening float, employee or seller attribution (item 5). The bookkeeper
file. Emitting SAF-T `eventReport`. Location or company roll-ups. "Since the last Z" periods. Any migration, any
new projection, any route, IPC or CLI. Corrections stay unexposed (the S-1 tripwire, D-107).

## Acceptance criteria (each one can be falsified)
- **AC-Z.1** A day with no included rows returns empty `totals`, `tenders` and `vatRates`, with no zero rows.
  *Falsifier:* the function returns a row of zeros, or throws.
- **AC-Z.2** For two sales at 25 % and 12.5 %, split across cash and card, every figure equals a hand-computed
  øre value. *Falsifier:* any field is off by 1 øre.
- **AC-Z.3** (D-110 / J-48) After 2 sales and 1 partial refund: `salesCount = 2`, `returnCount = 1`, and
  `journalTransactionCount = 3`, which also equals `proj_register_day_totals.transaction_count`.
  `returns.inclMinor` is the refund's magnitude, and `net = sales − returns`. *Falsifier:* the refund is counted
  as a sale, or the projection's count has changed.
- **AC-Z.4** (J-49) A training sale plus its training refund, and a voided sale, appear only under `training`
  and `voided`. Takings, tenders and VAT are byte-identical to the same day without them. *Falsifier:* any
  takings figure moves.
- **AC-Z.5** (KR2.2) For every currency, Σ `vatRates.net.exclMinor` equals `totals.net.exclMinor`, and
  Σ (excl + VAT) equals `totals.net.inclMinor`, to the øre. For a single-currency day, Σ `tenders.netMinor`
  equals `totals.net.inclMinor`. *Falsifier:* any difference other than 0.
- **AC-Z.6** (J-51) If a `proj_register_day_totals` or `proj_tender_totals` row is tampered with, the function
  throws `ZReportError` with code `projection-disagrees-with-journal`. *Falsifier:* it returns a report.
- **AC-Z.7** (J-50) Rows from another register, another business date or another company never appear.
  *Falsifier:* any figure changes when those rows are added.
- **AC-Z.8** The output is deterministic. Two calls give deep-equal results, every array is sorted in TypeScript
  (not by SQL collation, per D-91), and `provisional: true` is present. *Falsifier:* the order differs between
  calls, or the flag is missing.
- **AC-Z.9** Bad input is refused before any query runs: `invalid-business-date` (not `YYYY-MM-DD`) and
  `invalid-id` (not a uuid). *Falsifier:* a query runs, or a different code comes back.

## The four risks
- **Value.** Medium, with evidence. § 64 nr. 5, 6 and 8 make the report a legal minimum (`CONFIRMATIONS.md:97-100`),
  and KR2.2 names its VAT check. *Assumption:* owners want this content. Discovery never asked them (STRATEGY
  I8), so item 7's UI phase owns that question.
- **Usability.** Not applicable here, because there is no UI. The risk is that the shape does not map onto
  `eventReport`. It is mitigated by carrying sales, returns and net for every group (J-52), so any reading the
  advisor gives (S5-11…S5-14) maps without recomputing.
- **Feasibility.** High. Every input is a column that already exists (PLAN §1). The one unknown is whether
  PGlite accepts `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`. The coder's first test settles it, and the
  fallback is named in J-55.
- **Viability / compliance.** The content is **provisional**. What a statutory Z-report counts is a Danish-law
  reading, and that is S-5. Four advisor questions go out (S5-11…S5-14), and the build stands on the as-built
  reading meanwhile. The function is read-only, writes nothing and exposes nothing, so no `ESCALATION.md` §1 case
  arises.
