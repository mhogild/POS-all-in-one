# PLAN — Z-report core (research + plan merged, D-227) · SPEC: `.planning/z-report/SPEC.md`

## 1. Facts checked (file:line)
- `proj_register_day_totals` / `proj_tender_totals` / `proj_seller_totals` are **net only** (C adds, D subtracts), recomputed from the journal, and exclude `training_id`/`void_transaction` (`src/core/projections/project.ts:152,155-156,164-180,219-238`; CONTRACT §7.12 `docs/CONTRACT.md:1148-1171`). `transaction_count = COUNT(*)` of included rows, so a correction counts +1 (D-110, `.planning/DECISIONS.md:2648`). `payment_count` counts tender **rows** (CONTRACT:1162).
- **No by-VAT projection and no gross/return split exists.** VAT lives only on `transaction_line.tax_rule` jsonb, "the rule as applied" (`db/migrations/0001_event_core.sql:355`; `TaxRuleV1.rateBasisPoints` is a string, `vatCode?` — `src/core/tax.ts:106-121`, validated by `assertTaxRuleV1` `:322`). → VAT and split read from the **journal** (J-51).
- Columns: `journal_transaction.trans_date` (`0001:223`), `amnt_tp` (`:249`), `void_transaction` (`:251`), `training_id` → boolean NOT NULL (`0002:288ff`), `corrects_transaction_id`/`correction_kind` (`:283-299`); line `amnt_tp` mirrors the header for every kind (CONTRACT §7.14 table, `:1274-1282`); `transaction_payment.payment_type`, `amount_minor`, `cur_code` (`0001:377-413`).
- `pos_app` has SELECT on the journal tables and the projections (`db/migrations/0004_role_grants.sql:31-41`) → **no migration, no grants block, no PRIVILEGE_MATRIX change**.
- `MinorUnits = bigint` (`src/contract/types.ts:70`). Fixtures: `migratedDb`, `aSale` (`tests/core/finalise-fixture.ts:225`), `sell`, `correct`, `aTwoLineSale`, `aPartialRefund`, `REDUCED_RATE` (`tests/core/correction-fixture.ts:23-158`).
- **Authority's Z content** (structure stated; *meaning* of some counts not): XSD v1.0.4 `eventReport` (`tools/authority/saf-t.zip` → `SAF-T.xsd:359-833`) has separate `reportReceiptNum`, `reportReturnNum/Amnt`, `reportVoidTransNum/Amnt`, `reportTrainingNum/Amnt` (`:625-648,724-727`), `reportPayments` (`paymentType`, `paymentNum`, `paymentAmnt`, `:463-493`), `reportCashSaleVat` (`vatCode?`, `vatPerc`, `cashSaleAmnt` ex VAT, `vatAmnt`, `vatAmntTp?`, `:549-586`), grand totals (`:828-833`). Technical description v1.5.3 (`tools/authority/technical-description-v153.pdf`, `pdftotext -raw`) p.54-56: `reportReceiptNum` = "number of cash sales receipts issued"; `reportReturnNum` = "number of returns from cash sales"; `reportVoidTransNum` = "non-completed cash sales"; training "not to be included" in grand totals; grand totals accumulate since installation; p.60 `totalCashSaleAmnt` = **gross** revenue excluding returns.
- Statute: bekendtgørelse § 64 nr. 5 ("rapport med dagens omsætning … nulstiller salgstællerne"), nr. 6 (X), nr. 8 (separate totals per tender), nr. 13 (training) — `.planning/compliance-confirmation-pass/CONFIRMATIONS.md:97-98,100,105`.

## 2. Decisions (D-entries to be logged by the lane lead)
- **J-48 (D-110).** Leave the projection's `transaction_count` exactly as built. The report carries `salesCount` (included, `amnt_tp='C'`), `returnCount` (included, `'D'` — every correction) and `journalTransactionCount` (their sum; must equal the projection, AC-Z.3). *Why:* the authority's own structure counts returns separately from receipts, so showing both answers either reading without moving V-1's dump. *Alt:* change the projection (rebuild + dump churn), or add a column (migration). *Confidence:* high on the shape; whether `reportReceiptNum` includes return receipts is **S5-11**. *Reversal:* cheap — a pure function.
- **J-49 Training / void.** Both are excluded from takings, tenders and VAT, consistent with §7.12/J-17 and v1.5.3 p.56. Each is shown separately as `count` + net inclusive amount. A row that is both training and void goes under **training only**. *Why:* the XSD has separate training/void fields, and §7.12 already excludes both. *Alt:* include voids in takings — contradicts every projection. *Confidence:* medium; whether our `void_transaction` is the authority's "non-completed cash sale" (and whether a voided correction belongs there) is **S5-13**. *Reversal:* cheap.
- **J-50 Period and scope.** One `(companyId, cashRegisterId, businessDate)`, where `businessDate` = `trans_date` verbatim (the signed Europe/Copenhagen rendering — CONTRACT §3.3/§7.12, never `occurred_at`). Every group keeps its currency; nothing is converted. There is no multi-register or location roll-up in this unit: `eventReport` carries one `registerID` (`SAF-T.xsd:374`), and a roll-up is a later pure sum. *Alt:* a range or location query — that adds API surface with no consumer. *Confidence:* high for groundwork. Whether a statutory Z covers the calendar day or "since the previous Z" (trading past midnight) is **S5-14**, and it becomes answerable once J-19's event exists. *Reversal:* cheap (add a query variant).
- **J-51 Source = journal, cross-checked against projections.** Every figure is computed from `journal_transaction`/`transaction_line`/`transaction_payment`. Then the net per currency (`total_in`, `total_ex`, `transaction_count`) and the net per `(payment_type, currency)` (`total_minor`, `payment_count`) must equal the projection rows for that key, including the "no row" case. On any mismatch it throws `projection-disagrees-with-journal`. *Why:* the projections lack the VAT and gross/return figures (§1), and X (projections) and Z must never disagree (`project.ts:146-151`). *Alt:* read the projections for net and the journal for the rest — two sources with nothing checking them against each other. *Confidence:* high. *Reversal:* cheap.
- **J-52 Sales / returns / net on every group.** Totals, tenders and VAT rates each carry `sales`, `returns` (magnitudes) and `net` (signed). `totalCashSaleAmnt` is stated as gross (v1.5.3 p.60), so `sales.inclMinor` is its value — implemented as a stated requirement. Whether `reportPayments` / `reportCashSaleVat` are gross or net of returns is **S5-12**. *Confidence:* high. *Reversal:* cheap.
- **J-53 VAT grouping key** = `(currency, rateBasisPoints, vatCode ?? null)` from the line's `tax_rule` as applied, validated with `assertTaxRuleV1`. `label` is display text, not part of the key. VAT for a line is `line_amnt_in − line_amnt_ex`, summed over lines and never re-derived from the rate (so KR2.2's 0 øre holds by construction). *Alt:* group by label (two labels for one rate would split), or recompute VAT from the rate (re-rounds). *Confidence:* high. *Reversal:* cheap.
- **J-54 Not a statutory Z.** No journal event (13009), no reset, no grand totals, no `eventReport`, no persistence. The type carries `provisional: true` and `contentVersion: 1`, and the name is `computeZReportCore`. *Why:* J-19 requires that the Z be journalled before the reset; that is item 7 proper. *Confidence:* high.
- **J-55 Snapshot consistency.** Run inside `db.transaction`, with first statement `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`, so the journal reads and the cross-check see one snapshot and a concurrent finalisation cannot raise a false J-51 refusal. If PGlite rejects it (the first test settles this), the fallback is a single statement with CTEs (one snapshot by construction). The Db port is unchanged (CONTRACT §8). *Confidence:* medium. *Reversal:* cheap.

**Advisor list (S-5; do not decide — append to the advisor questions):**
- **S5-11** — Does `reportReceiptNum` ("cash sales receipts issued") count correction/return receipts, or are they only counted in `reportReturnNum`? And under § 64 nr. 5, does a Z's transaction count include corrections (D-110)?
- **S5-12** — Are `reportPayments.paymentAmnt` and `reportCashSaleVat.cashSaleAmnt`/`vatAmnt` gross sales, or net of returns (`vatAmntTp` suggests a signed net)?
- **S5-13** — Is a transaction we flag `void_transaction` a "non-completed cash sale" for `reportVoidTransNum/Amnt`? Is a voided correction one?
- **S5-14** — Under § 64 nr. 5 ("dagens omsætning"), must a Z cover the calendar business day, or the period since the previous Z (for a register trading past midnight)?

The content stays **provisional** until these are answered. The build stands on the as-built reading (+1 per correction in `journalTransactionCount`).

## 3. API (the contract stub — written first, in Z-1 step 1)
`src/reports/z-report.ts`, re-exported from `src/reports/index.ts`:
```ts
export interface ZReportQuery { companyId: string; cashRegisterId: string; businessDate: string } // YYYY-MM-DD
export interface Amounts { inclMinor: MinorUnits; exclMinor: MinorUnits }            // magnitudes
export interface ZTotals { currency: string; sales: Amounts & { count: number };
  returns: Amounts & { count: number }; net: Amounts; journalTransactionCount: number }
export interface ZTender { paymentType: string; currency: string;                    // paymentType = basicID pointer
  sales: { count: number; amountMinor: MinorUnits }; returns: { count: number; amountMinor: MinorUnits };
  net: { count: number; amountMinor: MinorUnits } }                                  // net.count = tender rows (= projection)
export interface ZVatRate { currency: string; rateBasisPoints: string; vatCode: string | null;
  sales: { exclMinor: MinorUnits; vatMinor: MinorUnits }; returns: { …same }; net: { …same } }
export interface ZSideBucket { currency: string; count: number; netInclMinor: MinorUnits }
export interface ZReportCore { provisional: true; contentVersion: 1; companyId: string; cashRegisterId: string;
  businessDate: string; totals: readonly ZTotals[]; tenders: readonly ZTender[]; vatRates: readonly ZVatRate[];
  training: readonly ZSideBucket[]; voided: readonly ZSideBucket[] }
export class ZReportError extends Error { readonly code: 'invalid-business-date' | 'invalid-id'
  | 'projection-disagrees-with-journal' }
export function computeZReportCore(db: Db, query: ZReportQuery): Promise<ZReportCore>;
```
Sort order is applied in TypeScript: currency, then `paymentType` by code-unit order, then `rateBasisPoints` as a bigint descending, then `vatCode`. Amounts are read as text and parsed with `minorUnitsFromText`, never as JS numbers.

## 4. Units
- **Z-1 (this unit, about a day, ≈ 550 lines).** `src/reports/z-report.ts` (≈ 250), `src/reports/index.ts`, and
  `tests/reports/z-report-core.test.ts` (≈ 300). It has one concern and depends on nothing unmerged. It does
  not touch CONTRACT.md, the migrations or `src/core`. A CONTRACT note for `src/reports` is the lane lead's
  call at merge.
- Later (item 7 proper, not this phase): register/location roll-up, X-report alias, the `report.z_generated`
  event plus reset and grand totals, the `eventReport` mapping, and seller/drawer figures after item 5.

## 5. Tests — `tests/reports/z-report-core.test.ts` (PGlite; targeted run only, with the lock)
Lock: `mkdir C:/Users/magnu/Documents/GitHub/pos-worktrees/.saft-test.lock`, then
`npx vitest run tests/reports`, then `rmdir` (always, including on failure). Cases map 1:1 to AC-Z.1…9:
empty day · two rates with a split tender (hand-computed øre) · sale + sale + partial refund (counts, D-110
equality with the projection) · training pair + void sale isolated · Σ VAT = net and Σ tender = net ·
tamper `UPDATE proj_register_day_totals` (and, separately, `proj_tender_totals`) → refusal · another register,
date or company never leaks · determinism and the flag · bad input refused with no query issued (spy `Db`). The
PG17 leg is unproven under R-4a until CI returns.

## 6. Verifier smoke (outline)
In a scratch script on PGlite (`migratedDb`), write a scripted day: 3 sales across 25 % and 12.5 %, cash +
card + split; one partial refund in cash; a training sale + training refund; one voided sale; one sale on the
next date; one sale on register B. **Write the expected figures down before running.** Call
`computeZReportCore` for register A, day 1, print the JSON (bigint → string), and diff it against the
expectation. Then tamper one projection row and confirm the named refusal. Report the script and its output
verbatim.

## 7. Definition of Ready
- [x] SPEC has testable ACs with falsifiers. Out of scope is stated. The four risks have evidence or an
  assumption.
- [x] Research is merged here, with facts cited. Pending: one reviewer check on SPEC and one on PLAN.
- [x] Integration risk: none external. The PGlite `REPEATABLE READ` acceptance is retired by Z-1's first test,
  with the fallback named (J-55).
- [x] Contract stub: §3's types are written first. No migration, grants or PRIVILEGE_MATRIX change (§1).
- [x] S-5 readings are routed to the advisor (S5-11…14), not decided. No §1 case: the unit is read-only and
  has no route, and the S-1 tripwire is untouched.

## 8. Pointer-vs-code self-check
- `paymentType` is the supplier's `basicID` **pointer** (`transaction_payment.payment_type`), never a 12xxx code.
- `vatCode` is a pointer to a `vatCodeDetail` row; the report copies it from `tax_rule` and never writes a
  `standardVatCode`.
- The rate travels as `rateBasisPoints`; `vatPerc` rendering belongs to the later `eventReport` writer.
- 13009 (Z report) is **not** emitted. Returns are identified by `amnt_tp = 'D'`, never by 11xxx
  `predefinedBasicID`s (v1.5.3 p.60's "method 2"). No `1xxxx` value appears in code.

## 9. Review amendments (2026-10-10, independent product-manager check: READY-WITH-AMENDMENTS — binding; win over anything above)
- **ZA-1 (J-51).** Tender currency is keyed exactly as the projection keys it: `COALESCE(p.cur_code, t.currency)` (`project.ts:224,232`; CONTRACT:1166). AC-Z.6 gains a case: a tender in a foreign currency gives no false `projection-disagrees-with-journal`.
- **ZA-2 (J-48).** `returns` gains a breakdown by `correctionKind` (`full_cancellation` / `partial_refund`, one GROUP BY). S5-11 is widened: is a full cancellation (storno) a "return", a void or a correction for the Z-report? Total counts are unchanged, so D-110's answer stands.
- **ZA-3 (J-52).** The report carries sales, returns and net, and **does not label any of them** "gross revenue". Which figure is the statutory "gross revenue excluding returns" (v1.5.3 p.60) moves to S5-12; it is no longer called a stated requirement.
- **ZA-4 (J-49).**
  - "Training wins over void" is a presentation choice. It is listed in S5-13, together with how a **voided correction** should count (`correction.ts:196` accepts `voidTransaction`).
  - AC-Z.4 gains a voided-correction fixture.
- **ZA-5 (J-55).** The function takes a `DbDriver` and opens its own REPEATABLE READ read-only transaction, the same pattern as `recordCorrection` (CONTRACT:1266). It never joins a caller's transaction. A test covers the chosen signature.
- **ZA-6 (AC-Z.9).** `businessDate` must be a real calendar date: `2026-02-30` is refused `invalid-business-date` before any query runs.
- **Minor.** `corrects_transaction_id` / `correction_kind` live in **0001**:283-299, not 0002.

## 10. Z-2 / Z-3 — bookkeeper day summary and range (D-230; SPEC § Addendum, AC-Z.10…19)

### 10.1 Facts checked (file:line)
- **Z-1 API** (`src/reports/z-report.ts`):
  - `ZReportCore`, with `provisional: true` and `contentVersion: 1` (`:107-118`); `net` is a signed `SignedMinorUnits` (`:35`).
  - Pointers: `paymentType` is a `basicID` pointer (`:70`); `vatCode` points at a `vatCodeDetail` row (`:93-94`). Error codes: `:120-125`.
  - `computeZReportCore(db: DbDriver, q)` (`:234`) opens its own REPEATABLE READ snapshot (`:247-248`) and sorts in TypeScript (`:349-397`).
  - `acceptId` and `acceptBusinessDate` are module-private (`:144-163`). `index.ts:1` is `export *`, so an export from `z-report.ts` becomes public.
- **Free text reaches the output.** `payment_type` is any text of 1–36 chars (`db/migrations/0001_event_core.sql:383`), and `asPaymentType` does not check it (`src/contract/types.ts:197`). `vatCode` is any text of ≤ 20 chars (`src/core/tax.ts:90,304`). Currency is constrained to `^[A-Z]{3}$` (`0001:246,407`) and the ids are uuids, so only `key` needs hardening.
- **Every existing money formatter refuses negatives (P-D7):** `formatAmount` (`src/format/canonical.ts:131`, `.`), `formatDanishPrice` (`src/catalogue/price.ts:35`, `1.234,56 kr`), `minorUnitsToText` (`src/core/money.ts:149`) and `src/receipt/render.ts:474`. Net can be negative, so Z-2 owns a ~10-line signed renderer. The rate reuses `vatPercFromBasisPoints` (`tax.ts:375`) with `.`→`,`.
- **No CSV precedent** in `src/**`. `escapeXml` (`src/export/xml.ts:429`) is XML-only. `copenhagenRendering` (`src/core/finalise.ts:469`) exists but is not needed, because there is no clock in the output.
- **A correction gets its own `trans_date`** (`src/core/correction.ts:861`), so a past day moves only by a late sale dated that day.
- **The format is ours.** The export is commercial, "shape ours" (`.planning/danish-compliance-research/RESEARCH.md:273-279`; FIELD-CONTRACT E-08 `:148`). Widening toward bookkeeping touches U15 (`.planning/STRATEGY.md:71`).
- **Import-boundary precedent:** `tests/catalogue/import-boundary.test.ts` uses the TS parser and an allow-list, and is shown RED on a plant.

### 10.2 Decisions (J-entries; the lane lead logs the D-entries)
- **J-56 — Format: one long `;`-separated table.** RFC 4180 quoting, 11 fixed columns (§10.4), and a `record` kind column.
  - *Why:* it opens in Excel-DK and Danish bookkeeping imports, and Z-3 can concatenate days.
  - *Alternatives:* JSON (no bookkeeper opens it); XLSX (a dependency, binary); one wide row per day (variable columns).
  - *Confidence:* medium (KR2.3 tests it). *Reversal:* cheap (`format=…/2`).
- **J-57 — Numbers: decimal comma, exactly 2 decimals.** No thousands separator, no currency symbol, U+002D for a negative: `^-?(0|[1-9]\d*),\d{2}$`. Zero is `0,00`, never `-0,00`. An empty cell means not applicable. Counts are bare integers.
  - *Why:* Excel-DK misreads `12.50` as text or a date, and the regex keeps machine parsing exact.
  - *Alternatives:* `.` with a `,` separator; minor units (unreadable to a bookkeeper).
  - *Confidence:* medium. *Reversal:* cheap.
- **J-58 — Framing.** The string starts with **U+FEFF**, so a later UTF-8 writer emits a BOM; Excel-DK reads BOM-less UTF-8 as cp1252. Every record ends in **CRLF**, the last one included. There is no `sep=` line, because it defeats BOM detection. Headers are English `snake_case` ASCII, as machine keys; Danish labels are item 7 UI.
  - *Alternatives:* leave the BOM to the future S-4 writer (it would be forgotten); Danish headers.
  - *Confidence:* medium. *Reversal:* cheap.
- **J-59 — Injection hardening on `key`, the only free-text cell.** Two steps, in order:
  1. If the first char is one of `= + - @ TAB CR`, prefix `'` (OWASP).
  2. If the cell contains `;`, `"`, CR or LF, wrap it in `"` and double any inner `"`.

  The spec says to strip one `'` that precedes a trigger char. Numeric cells are ours and regex-shaped, so they are unguarded.
  - *Alternatives:* refuse such IDs (that fails a day over supplier data); quote only (Excel still evaluates `=`).
  - *Confidence:* high. *Reversal:* cheap.
- **J-60 — Content and order. Every cell is a Z-1 field, verbatim, with no arithmetic.** So there is no VAT on TOTAL rows and no incl on VAT rows.
  - Block order: META(4), TOTAL, RETURN_KIND, TENDER, VAT, TRAINING, VOIDED. Within a kind, Z-1's order; sides in the order SALES, RETURNS, NET.
  - The provisional flag and content version are META rows (`key` = `name=value`) inside the table, so they survive import. There is no timestamp.
  - TOTAL·NET `count` = `journalTransactionCount`, so no COUNTS kind is needed.
  - `provisional !== true` or `contentVersion !== 1` is refused with `unsupported-content-version`.
  - *Confidence:* high. *Reversal:* cheap.
- **J-61 — Range: N sequential `computeZReportCore` calls, each with its own snapshot.**
  - Bounds: `fromDate ≤ toDate`, inclusive, ≤ **92 days** (a VAT quarter); otherwise `invalid-date-range`.
  - Validation: dates are checked by the existing `acceptBusinessDate` before any query, and stepped in UTC calendar arithmetic (no DST).
  - **Empty days are kept.** Any day's error fails the range, with no partial output.
  - The separate snapshots are harmless. Each day is J-51-consistent in its own snapshot, nothing sums across days, and a past day moves only by a late sale (§10.1), which one snapshot would not stop either.
  - *Alternatives:* one snapshot, which would break ZA-5 (the core would have to join a caller's transaction); `Promise.all`, which PGlite's single connection rules out.
  - *Confidence:* high. *Reversal:* cheap.
- **J-62 — Two sequential, pipelined units.** Z-2 is ≈ 150 src + 230 test lines; Z-3 is ≈ 100 src + 170 test lines, built from Z-2's head. Together they come to ≈ 650 lines, over the ~600 cap. Each gets one review and one verifier pass. The contract takes a minor bump at integration, and the driver writes the entry, as for 1.12.0.

**Advisor list (S-5, appended; the build stands on each stated default):**
- **S5-15.** Does a bookkeeper-ready day-summary export move the **U15** reading, i.e. make us a supplier of a "digital bookkeeping system" (bogføringsloven § 19)?
  - *Default:* no. It reports the till's own figures; it has no ledger, accounts or postings (`PROJECT.md:89-91`).
  - Bundle this with U15.
- **S5-16.** Is a POS day summary acceptable as the **voucher (bilag)** for the daily takings posting? Must it identify more than company, register and date (a Z number, the first and last `nr`)?
  - *Default:* company, register and date only. Z-1 computes neither (J-54).

### 10.3 API
```ts
// z-report.ts: union widened only
export type ZReportErrorCode = … | 'unsupported-content-version' | 'invalid-date-range';
// dates.ts (Z-3): INTERNAL, never re-exported; acceptId/acceptBusinessDate move here unchanged
// z-summary.ts (Z-2)
export const Z_SUMMARY_FORMAT = 'pos-z-day-summary/1';
export const Z_SUMMARY_COLUMNS: readonly string[];               // §10.4, in order
export function formatZDaySummary(report: ZReportCore): string; // pure, sync
// z-range.ts (Z-3)
export const Z_RANGE_MAX_DAYS = 92;
export interface ZReportRangeQuery { readonly companyId: string; readonly cashRegisterId: string;
  readonly fromDate: string; readonly toDate: string }            // YYYY-MM-DD, inclusive
export interface ZReportRange { readonly provisional: true; readonly contentVersion: 1;
  readonly companyId: string; readonly cashRegisterId: string; readonly fromDate: string;
  readonly toDate: string; readonly days: readonly ZReportCore[] } // ascending, empty days kept
export function computeZReportRange(db: DbDriver, q: ZReportRangeQuery): Promise<ZReportRange>;
export function formatZRangeSummary(range: ZReportRange): string; // one header + each day's block
```

### 10.4 Column spec — `format=pos-z-day-summary/1`
Header: `record;business_date;cash_register_id;side;currency;key;rate_pct;count;amount_incl;amount_excl;vat`

| # | Column | Content (Z-1 field) |
|---|---|---|
| 1 | `record` | `META` `TOTAL` `RETURN_KIND` `TENDER` `VAT` `TRAINING` `VOIDED` |
| 2-3 | `business_date`, `cash_register_id` | `businessDate`; lowercase uuid |
| 4 | `side` | `SALES`/`RETURNS`/`NET`. Empty on META; `NET` on TRAINING/VOIDED; `RETURNS` on RETURN_KIND |
| 5 | `currency` | `^[A-Z]{3}$`; empty on META |
| 6 | `key` (J-59) | META: `format=…`, `provisional=true`, `content_version=1`, `company_id=<uuid>`. TENDER: **`paymentType` pointer**. VAT: **`vatCode` pointer** (empty = null). RETURN_KIND: `correctionKind` (empty = null). Otherwise empty |
| 7 | `rate_pct` | VAT only: `rateBasisPoints`/100, e.g. `25,00` |
| 8 | `count` | TOTAL: `sales.count`/`returns.count`/`journalTransactionCount`. RETURN_KIND, TENDER (NET = tender rows), TRAINING, VOIDED: `count`. Empty on VAT and META |
| 9 | `amount_incl` | TOTAL, RETURN_KIND: `inclMinor`. TENDER: `amountMinor`. TRAINING, VOIDED: `netInclMinor` |
| 10 | `amount_excl` | TOTAL, RETURN_KIND, VAT: `exclMinor` |
| 11 | `vat` | VAT only: `vatMinor` |

SALES and RETURNS cells are magnitudes; NET cells are signed.

### 10.5 Tests (targeted; PGlite; lane lock)
Run `mkdir C:/Users/magnu/Documents/GitHub/pos-worktrees/.saft-test.lock`, then `npx vitest run tests/reports`, then `rmdir` (always, including on failure).
- **Z-2:** `tests/reports/z-day-summary.test.ts` (AC-Z.10–15: golden string constant, framing, DB round-trip on the AC-Z.2/Z.3 fixtures, injection table, META and refusal, determinism, empty day) and `tests/reports/reports-boundary.test.ts` (AC-Z.16).
- **Z-3:** `tests/reports/z-range.test.ts` (AC-Z.17–19, with a spy driver for the no-query refusals).
- `z-report-core.test.ts` must stay green across the helper move.
- PG17 stays unproven under R-4a until CI returns (D-224).

### 10.6 S-4 allow-list (AC-Z.16)
- Direct imports in `src/reports/**` are limited to `./*`, `../contract/types`, `../db/port` (type-only), `../core/money` and `../core/tax`. No `node:*` and no package.
- The tokens `fetch`, `XMLHttpRequest`, `WebSocket` and `process.stdout` are refused.
- The test must be shown RED on a planted `import 'node:fs'`.

### 10.7 Verifier smoke (outline)
Use a scratch script on PGlite (`migratedDb`) with test-only data, writing only to the session scratchpad.
1. Build the §6 day, plus a tender with `paymentType` `=1+1` and a 0 % line. **Write the expected string first.**
2. Run `computeZReportCore` → `formatZDaySummary` and diff the output against the expected string.
3. Check that the file starts with bytes `EF BB BF`, and count the CRLFs.
4. Check that every line splits into 11 cells on unquoted `;`.
5. Check that the VAT rows' Σ(`amount_excl` + `vat`) equals TOTAL·NET `amount_incl`.
6. Z-3: run a 3-day range with an empty middle day; check that a 1-day range equals the day string and that a 93-day range is refused.
7. Report the script and its output verbatim.

### 10.8 Definition of Ready
- [x] AC-Z.10…19 carry falsifiers. Out of scope is stated. The four risks carry evidence or an assumption (value is assumed: I8, KR3.2).
- [x] Facts are cited (§10.1). One reviewer check of this addendum is pending (one round, per the Build bias).
- [x] No external integration risk. No migration, grants or `PRIVILEGE_MATRIX` change, and no new SQL.
- [x] Contract stub: the §10.3 types come first in each unit. The minor bump is the driver's, at integration.
- [x] S-5 is routed (S5-15, S5-16). No §1 case: nothing is written, sent, routed or shown. S-4 is enforced by AC-Z.16, and the S-1 tripwire is untouched.

### 10.9 Pointer-vs-code self-check
- TENDER `key` is the `paymentType` **pointer**, verbatim except for J-59's `'`. It is never a 12xxx code.
- VAT `key` is the `vatCode` **pointer** to a `vatCodeDetail` row. It is never a `standardVatCode`.
- `rate_pct` is display text rendered from `rateBasisPoints`, not SAF-T `vatPerc`.
- No `1xxxx` value appears in code or output. `RETURN_KIND` carries `correctionKind`, never an 11xxx `predefinedBasicID`.

### 10.10 Review amendments (2026-10-10, independent product-manager check: READY-WITH-AMENDMENTS — binding; win over §10.1–10.9)
- **ZB-1 (J-61).** `Z_RANGE_MAX_DAYS = 184`, so a half-year VAT period fits (skat.dk "Frister for moms": turnover under DKK 5 mio. reports half-yearly). AC-Z.18 tests 184 days (ok) and 185 days (refused). Date iteration uses UTC calendar arithmetic only (`setUTCDate(d+1)`, as `acceptBusinessDate` does at `z-report.ts:156-158`), never ms. AC-Z.17 adds a span across 2026-10-25 (DST end) and one across a February month end.
- **ZB-2 (J-59).** A text cell (`key`) gets a `'` prefix when its first character is `= + - @`, TAB, CR, **or `'`**. Decode rule, stated in §10.4: one leading `'` is stripped. AC-Z.13 asserts that `'=x`, `=x` and `x` each round-trip to their original value.
- **ZB-3 (AC-Z.11).** Every amount cell matches `^-?(0|[1-9]\d*),\d{2}$` or is empty. Every count cell matches `^\d+$` or is empty. Asserted over the whole golden output.
- **ZB-4 (J-57).** Signed renderer: `v < 0n ? '-' + mag(-v) : mag(v)`, which avoids `-0`. `rate_pct` reuses `vatPercFromBasisPoints` (`tax.ts:382`).
- **ZB-5 (AC-Z.16).** The S-4 import check also refuses the tokens `import(` and `require(` in `src/reports/**`.
- **ZB-6 (SPEC usability assumption).** Stated as assumptions for KR2.3 to test:
  - the headers are English;
  - the record and side codes are English (`SALES`, `NET`, …);
  - Excel shows pointer cells that look numeric as numbers and drops their leading zeros on display.
- **ZB-7 (J-56).** META rows have all 11 columns, with `side`, `currency` and the amount cells empty. Importers filter on `record <> 'META'`. Documented in the column spec.
- **ZB-8 (J-60).** Every cell is a verbatim Z-1 field **except** `rate_pct` (a rendering) and the ZB-2 `'` prefix. Refusing a non-provisional report is a runtime/version guard; the test needs a cast because `provisional` is a literal type. Z-3: a `needs-a-root-driver` refusal passes through **unwrapped**.
- **ZB-9 (§10.7 step 5).** The verifier compares the **NET** VAT rows' `amount_incl` per currency against TOTAL·NET `amount_incl`.
- **ZB-10.** §10.9 and §10.7 steps 3–4 are **superseded** because they repeat §10.4 and AC-Z.11. Ignore them.
