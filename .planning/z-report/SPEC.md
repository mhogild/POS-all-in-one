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

## Addendum (Z-2/Z-3) — bookkeeper day summary, in-process string (D-230; PLAN §10, J-56…J-62)
**Consumer:** the café's **bookkeeper** (bogholder/revisor), through the owner. They import or open the summary to post a day's takings. Today no code path hands it over: writing it to disk or sending it is **S-4**, so the product returns a string only.
**KR:** **KR2.3** — 0 blocking findings from one Danish revisor reviewing a scripted day's receipts, Z-report and **bookkeeper export** (`.planning/STRATEGY.md:176`); `PROJECT.md` §7 criterion 3 ("exports in a form a bookkeeper accepts", `:168-170`); ROADMAP item 7 "bookkeeper export" (`ROADMAP.md:52`). It is a **commercial** artifact, and its shape is ours. It is not SAF-T and discharges nothing statutory (FIELD-CONTRACT E-08 `:148`; `RESEARCH.md:273-279`).
**In scope:** a pure `formatZDaySummary(report)` over `computeZReportCore`'s output (Z-2). `computeZReportRange` plus `formatZRangeSummary` produce one report per business date over an inclusive span of ≤ 184 days (Z-3; was 92, superseded by PLAN §10.10 ZB-1, D-317). Both are flagged provisional, like Z-1.
**Out of scope:** disk, download, e-mail, HTTP, IPC, CLI and UI (S-4 / no route). Danish column labels. A generation timestamp. Any figure Z-1 does not compute: no VAT on totals, no incl on VAT rows, no first/last `nr`, no Z number (J-54). Ledger account mapping and posting suggestions ("not an ERP", `PROJECT.md:89-91`; U15). Location roll-up. SAF-T. Any change to Z-1's figures.

**Acceptance criteria (each falsifiable):**
- **AC-Z.10** *Golden.* A hand-built `ZReportCore` literal (DKK at 25 % and 12.5 %; cash and card; one partial refund; one training row; one voided row; a negative net tender) serialises to a checked-in expected string, **byte for byte**. *Falsifier:* any byte differs.
- **AC-Z.11** *Framing.* The string starts with U+FEFF. Every line ends in CRLF, the last one included, and no bare LF occurs outside a quoted cell. Line 1 is exactly the PLAN §10.4 header. Every line has 11 cells. *Falsifier:* any of these fails.
- **AC-Z.12** *Fidelity.* For the AC-Z.2 and AC-Z.3 DB days, every amount and count cell parses back (`,`→ nothing, `BigInt`) to the Z-1 field it maps to (§10.4), and a negative net renders with a leading `-`. *Falsifier:* any cell ≠ its field.
- **AC-Z.13** *Injection and quoting.* Test each `paymentType` / `vatCode` among `=1+1`, `+1`, `-1`, `@x`, a TAB-led value, `a;b`, `a"b` and a value containing LF. Each comes back with a `'` prefix where it starts with a trigger character, and is quoted where it contains `;`, `"`, CR or LF. Line and cell counts are unchanged. *Falsifier:* an unprefixed trigger, or an extra line or cell.
- **AC-Z.14** *Provisional.* Every report block opens with the META rows `format=pos-z-day-summary/1`, `provisional=true`, `content_version=1` and `company_id=…`. A report whose `contentVersion !== 1` or `provisional !== true` is refused with `unsupported-content-version`. *Falsifier:* a META row is missing, or such a report serialises.
- **AC-Z.15** *Determinism.* The same report gives an identical string twice. An empty day gives the header plus 4 META rows. The output contains no clock-derived text. *Falsifier:* a diff between calls, or a timestamp.
- **AC-Z.16** *S-4.* Every import in `src/reports/**` is on the allow-list (PLAN §10.6). The tokens `fetch`, `XMLHttpRequest`, `WebSocket` and `process.stdout` do not appear. The checker is shown **RED** on a planted `import 'node:fs'`. *Falsifier:* a disallowed import passes.
- **AC-Z.17** *(Z-3)* A 3-day span whose middle day is empty returns 3 days in date order, the middle one empty. `formatZRangeSummary` has exactly one header. The string for a 1-day range equals `formatZDaySummary` of that day. *Falsifier:* a day is omitted or reordered, the header repeats, or the strings differ.
- **AC-Z.18** *(Z-3)* `from > to`, a span of 185 days, and `2026-02-30` are refused before any query runs (spy driver): the first two with `invalid-date-range`, the last with `invalid-business-date`. A 184-day span is accepted (was 93/92, superseded by PLAN §10.10 ZB-1, D-317). *Falsifier:* a query runs, or a wrong code comes back.
- **AC-Z.19** *(Z-3)* A J-51 refusal on any day fails the whole range with `projection-disagrees-with-journal`, and no partial result comes back. *Falsifier:* a range returns with a day missing.

**Four risks:**
- **Value.** Medium-low and **assumed**. No owner or bookkeeper has been asked (STRATEGY I8; KR3.2 unmeasured, `:192`). KR3.2's rule may re-scope item 7's export, but this unit is cheap and in-process, and KR2.3's revisor review is the real test.
- **Usability.** Assumed. The `;` and decimal comma choice and the BOM target Excel-DK (J-57/J-58), and that is unverified. The format is versioned, so changing it is cheap.
- **Feasibility.** High: a pure function over a merged type, plus N calls to a merged function.
- **Viability.** The format is ours (E-08). Two readings go to the advisor, **S5-15** and **S5-16** (PLAN §10.2), and the build stands on the stated defaults. No §1 case arises, because nothing is written, sent or exposed.
