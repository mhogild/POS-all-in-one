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
