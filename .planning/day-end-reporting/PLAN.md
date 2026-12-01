# PLAN: item 7, day-end reporting (drawer session, blind count, journalled X/Z, manager download)

**Author:** tech-lead, 2026-10-31 · **Branch:** `plan/day-end` (from `research/day-end` @ `0249f70`, which carries `main`
`b396214`, contract 1.23.0) · **Inputs:** `SPEC.md` (AC-Z.20…53, D-625…D-634, D-670…D-673), `RESEARCH.md` (D-650…D-654),
`DISCOVERY.md`, `HANDOFF.md`, the PM's amendment pass `spec/amend-items-6-7` @ `f47919b` (D-718…D-735, AC-Z.54 new; READY), `.planning/z-report/SPEC.md` (AC-Z.1…19), `src/reports/*`; security-architect's
`S1-ASKS.md` (`security/s1-asks-items-6-7` @ `84f19d6`, D-667…D-669; sent as 7-B id 24 / 7-A id 25, **unanswered**); item 6's draft PLAN
(`plan/open-tabs` worktree @ `59a41c0`: U-T0 `OpenOrdersRead`, U-T2, U-T4, U-T12, its §7 hand-offs).
**Decisions:** D-655…D-659, D-695…D-699, D-706…D-711, D-746…D-757 (review fix pass, 2026-10-31; D-746 supersedes D-708, D-748 supersedes D-657's stale rule) (full text in `.planning/DECISIONS.md`).
**Status:** asserted under ESCALATION §2. No approval gate. A reviewer checks it before any unit is assigned.
**Sequencing:** item 7 builds **before** item 6 (D-591). This PLAN is on the critical path.

Paths are relative to the repo root. "Lock" always means the company counter row lock (D-650). Money in payloads is
canonical base-10 text of minor units (CONTRACT §7.15); `bigint` in TypeScript.

---

## 1. Definition of Ready of the SPEC — verified by tech-lead (not the author)

| DoR item | Verdict | What I checked |
|---|---|---|
| Value: evidence or logged acceptance | **PASS (accepted)** | D-600: the legal core is a § 64 obligation, accepted in writing. A2 (the blind count's value) is stated as low confidence with its test (DISCOVERY §5.1, the human's, S-3). |
| Usability | **PASS (accepted, open)** | The paper test is not run; it is logged as open. D-388 smoke is AC-Z.48. Nothing built here depends on its result except Danish wording. |
| Feasibility | **PASS, with spikes as units** | RESEARCH settled R-1's design, R-3 and R-4 **by reading**, not by an executed test. These are risks in our own code, not a third-party integration, so a docs-read gate does not apply. But a read is not a proof: §4 schedules S-R1…S-R4 as test-only units, and each dependent unit's DoR names its spike PASS (D-695). |
| Viability | **PASS (accepted on defaults)** | S5-* defaults listed in SPEC §10.1; Z stays `provisional: true`; "no real café closes a real day before the advisor" is a GA gate. |
| ACs testable | **PASS with `f47919b` + §2.2** | 35 ACs (AC-Z.54 added, D-722). R-4/AC-Z.46 (D-723), AC-Z.51 (D-721), TM-F8 (D-719) and the V2 leg formula (D-731) are fixed in the SPEC @ `f47919b`. Still needed: P-1…P-12 (§2.2), chiefly the count-attempt shape and `count-stale` exit (D-748), clock-free session placement (D-659) and AC-Z.33's held-leg exclusion (D-747, settles D-735). |
| Out of scope stated | **PASS** | SPEC §4.2. |
| KR instrument named | **PASS** | SPEC §2.1; this PLAN names the module `src/reports/kr-day-end.ts` (U-D9). |
| Integration spikes | **PASS as scheduled** | Item 7 has no third-party service. Its integration risks are the checkout seam (U-D8, after U-A7a), the event CHECK collision with item 6 (U-D1 takes `0012`, item 6 `0013`), and lane saft's mapping rows (U-D1s). |
| S-1 routed | **PASS (routed, unanswered)** | 7-B (grant) and 7-A (routes) prepared by security-architect. Every unit that depends on an answer is **NOT READY** (§5). |

**Result:** the in-process units may be assigned once their per-unit DoR holds. Routes, UI and download may not.

---

## 2. SPEC amendments

**Base:** `spec/amend-items-6-7` @ **`f47919b`** (READY; D-718…D-735, AC-Z.54 new). Where this PLAN relies on that
text it cites `f47919b`. §2.1 lists what the SPEC already says and the PLAN only references. §2.2 is the **one list the
PM applies** (P-1…P-12), after this fix pass. Until the PM has applied it, §2.2 governs build (D-698).

### 2.1 Settled in the SPEC @ `f47919b` (references, no new text)

- **R-4 / AC-Z.46's read (D-723):** item 6's object signature, D-652's "latest started unfinished order" rule and its
  two residuals. U-D6 builds exactly that.
- **AC-Z.51 (D-721, D-734):** a manager-only read route on the till server, role checked before any figure,
  `no-store`. It merges after U-A6's manager sign-in semantics are proven and U-A7b is on `main`, and only if 7-A = A.
- **TM-F8 (D-719):** the X is not hidden; the bypass is recorded, not prevented. Binding on build (D-707): no payload,
  function or route returns a field equal to an open session's expected cash before a count. The X carries no
  `expectedMinor`.
- **Standard float (D-720), `xReportsInSession[]` (D-719), AC-Z.54 (D-722):** in unit 0 as written, except P-7's
  placement and P-2's ordering.
- **D-731, the banked subset C\*:** both leg terms of expected cash use C\* = this open's `carriedInCashLegs[]` ∩ the
  register's previous `drawer.closed.heldCashLegs[]`. U-D5a implements it, and falsifiers (3), (4) and (5) are U-D5a's
  tests. **This PLAN's former A-8 and D-708 are withdrawn** (D-746).
- **AC-Z.46 / AC-Z.47 variants: NOT decided here.** Item 7 builds **V1** (D-631). The V2 switch is item 6's U-T12
  (its D-648). The grant (A/B/C) is the human's answer to 7-B (ask id 24, `f47919b` D-732). Under B or C no payload
  field is needed (the `authority.approved` event's `forEventId` links to the close or Z).
- **"Re-check at PLAN" (`f47919b` §10.2, D-735):** done. §2.1 figures → U-D9; AC-Z.20 → U-D4; AC-Z.24/28 → U-D5b and
  P-1/P-11; AC-Z.31 → U-D8 and P-3; AC-Z.37/39 → U-D7a1/U-D7b and P-2; AC-Z.46 read → U-D6; AC-Z.46-V2 formula and
  falsifiers (4)/(5) → U-D5a (pure) and item 6's U-T12 (end to end); AC-Z.51 → U-D13; AC-Z.54 → U-D8 and U-D11. AC-Z.33's
  open point is settled by P-5 (D-747).

### 2.2 Amendments the PM applies to `SPEC.md` (P-1…P-12)

**P-1 · Count attempts and `count-stale` (AC-Z.24, AC-Z.28; D-657 as superseded by D-748).**
- AC-Z.28: each `countAttempts[]` element is `{ countedMinor, denominations | null, expectedMinor, varianceMinor,
  throughNr, submittedBy }` (`submittedBy`: P-11).
- AC-Z.20/AC-Z.28: each `carriedInCashLegs[]`/`heldCashLegs[]` entry is `{ legEventId, saleEventId, amountMinor }`.
  The sale id is what tells C\*'s "finalised in this session's `nr` range".
- Replace AC-Z.24's sentence "At most 20 attempts; the 21st `submitCount` is refused `count-attempts-exhausted` and the
  closer confirms the last one." with: *"`confirmClose` recomputes the expected figure under the lock, leg terms
  included. If it differs from the last attempt's `expectedMinor` (cash moved during the count), the close is refused
  `count-stale` (`err.countStale`) and the closer counts again. A sale that leaves expected cash unchanged (card,
  training, void) does not make a count stale. `closedThroughNr` and `heldCashLegs[]` are taken at the confirm. A
  `submitCount` is refused `count-attempts-exhausted` (`err.countExhausted`) only when at least 20 attempts exist **and**
  the last one is not stale. While the last attempt is stale, one more attempt is always accepted, so a drawer can always
  close. Every accepted attempt is journalled, so `countAttempts[]` may hold more than 20 entries. **Residual, stated:**
  each attempt past 20 needs a real change in expected cash, so a register that keeps taking or refunding cash during
  the count can keep the close open. The closer's way out is to take no cash for one count and then confirm."* Added falsifiers: *20 attempts, then a cash sale, then a 21st count and
  a confirm → the close succeeds with 21 attempts; a card sale between count and confirm → the confirm succeeds; a 21st
  count with no change since the 20th → refused.*

**P-2 · Clock-free session placement (AC-Z.20, AC-Z.28, AC-Z.37; D-659).**
- AC-Z.20: `drawer.opened` gains `sessionSeq` (1-based per register) and `periodZNumber` (last `zNumber` + 1), both
  assigned under the lock.
- AC-Z.37: an X gains `drawerSessionId` (the session open at the X, or `null`). "`drawerSessions[]`: each session that
  opened or closed in the period" becomes "each session whose `drawer.opened.periodZNumber` equals this report's
  `periodZNumber`".
- AC-Z.28 (`f47919b` D-719): `xReportsInSession[]` "after this session's open and before its close, in journal order"
  is computed as the Xs whose `drawerSessionId` is this session, ordered by `xNumber`. This is the same set and order,
  because no session straddles a Z (AC-Z.32) and `xNumber` is assigned under the lock.

**P-3 · AC-Z.31's test scope (D-696 as corrected by D-751).** Replace "Item 4's AC-1…AC-13 still pass in both
settings, with their fixtures opening a session when it is on" with: *"Item 4's existing suite passes unchanged with
the setting off (the default). A new test file proves the setting on. Item 4's AC-1 (cash finalise) and AC-5 (cash
rounding, including the D-424 rounding-only sale) succeed with a session open and are refused `DRAWER_NOT_OPEN` without
one. AC-6 (card-manual) succeeds without one. AC-7 (idempotent replay): a retry of a sale already recorded returns the
first result even if the drawer has closed since. The gate runs only for a sale not yet recorded, so it never refuses a
replay."*

**P-4 · What the shipped till can prove (RESEARCH finding 1).** Add to §2.1: *"On the shipped till the database is
in-memory (D-421). Z numbering, grand totals, 'since the previous Z' and carried-in legs hold within one process
lifetime and are proven by in-process tests only. No artefact may say 'since installation'."*

**P-5 · AC-Z.33, settling D-735 (D-746, D-747).** No "carried-in outside-session leg" term (the former A-8 is
withdrawn; under D-731 such a leg is already in expected cash). Append to AC-Z.33: *"**Minus** Σ `amountMinor` over the
distinct cash legs (by `legEventId`) in any of the register's `drawer.closed.heldCashLegs[]` whose sale's
`journal_transaction` lies in this period with an `nr` in no session's range. That part of the payment row was already
counted in the expected cash of the session that held it, so it is not cash outside sessions. Falsifier (setting off):
a 50,00 cash leg is taken in session 1 and held at its close, and the order is then finalised with no session open for
30,00 more cash. Session 1's expected cash is float + 50,00 (variance 0 on a correct count), and
`cashOutsideSessionsMinor` = 3000, not 8000."* A cash leg taken with no drawer open is reported as a beside-figure in
`kr-day-end.ts` (journal-derived, not in the payload, not part of KR2.2(a)'s must-be-0 figure).

**P-6 · D-731's terms apply under V1 and V2 (D-709).** In AC-Z.46-V2's "Expected cash" bullet, add: *"These terms
apply whenever the open-orders read returns legs, under V1 and V2 alike: a drawer closes with orders still open under
either Z rule. Under item 4 the read returns no legs, so both terms are 0."* In item 6's SPEC AC-18 (`f47919b`
`.planning/open-tabs-split-bills/SPEC.md:240-246`), after "counted in the **finalising** session", add "(for a leg taken
outside every session; a leg held at a previous close was already counted there, D-731)". D-718 itself is append-only and
is not edited.

**P-7 · Where the standard float lives (D-709).** In AC-Z.20's D-720 amendment, replace "a field on the checkout
service's deps set by `apps/till/server/boot.ts`" with *"a field on the drawer service's deps, set by
`apps/till/server/boot.ts` beside `requireDrawerSession`. The drawer service is bound to the till's own register, so the
float is per register by construction."*

**P-8 · AC-Z.36's cross-checks for `nr`-range periods (D-654, D-752).** Append to AC-Z.36: *"For an `nr`-range period,
AC-Z.6's projection cross-check does not apply, because the projections are keyed by business date, not by `nr`. Its
role (a J-51 tamper tripwire) is taken by `grandTotalCheck` (AC-Z.38), `verifyZSequence` (AC-Z.40) and AC-Z.53's
whole-day equality test. The per-date core keeps the cross-check unchanged."*

**P-9 · Empty period (D-706).** Append to AC-Z.34: *"A Z over a period with no transactions is issued (given a closed
drawer and no blocking order). `throughNr` equals the previous Z's `throughNr` (or `null` if the register has never
traded), `fromNrExclusive = throughNr`, the figure arrays are empty and `zNumber` increments. `verifyZSequence` accepts
it. Whether an empty mandatory `eventReport` container is lawful is G-Z7."*

**P-10 · Danish strings (D-753).** Add to §5.1 (product-designer may refine the wording, not the meaning):

| Key | Danish | Where |
|---|---|---|
| err.countStale | **Kassebeholdningen har ændret sig siden optællingen. Tæl igen.** | confirm refused `count-stale` (a cash sale or a cash refund since the count) |
| err.countExhausted | **Der er talt 20 gange. Bekræft den seneste optælling.** | `count-attempts-exhausted` |
| err.denominationSum | **Mønter og sedler giver ikke det indtastede beløb.** | `denomination-sum-mismatch` |
| err.invalidDenomination | **Ukendt mønt eller seddel.** | `invalid-denomination` |
| err.reasonNotApplicable | **Der er ingen difference, så der skal ikke vælges en årsag.** | `reason-not-applicable` |
| err.drawerState | **Kassens tilstand kan ikke læses. Kontakt support.** | `drawer-state-inconsistent` |

**P-11 · Who submitted each count, and where attempts live (D-750).** AC-Z.28: each attempt carries `submittedBy`, the
`employee_id` of the operator who submitted it, so a throwaway count by one operator confirmed by another names both.
Add to AC-Z.24: *"Attempts are held by the till's drawer service (one per till process) and journalled in
`drawer.closed` at the confirm. An unconfirmed attempt is lost if the service restarts. On the shipped till that needs
a process restart, which also discards the whole journal (D-421), so no partial record can result. A stored till
database (item 13) must write each attempt as it happens. That change is a new event type and is decided with
item 13."*

**P-12 · State read and closed-session figures (AC-Z.50, AC-Z.54; D-755).** Append to AC-Z.54: *"The till's
drawer-state route returns `{ open }` only: no float, opener or sequence."* Append to AC-Z.50: *"Reading of 7-A
condition 3: expected or variance figures are returned before a confirm only by the count route's response, after that
count. Figures of a **confirmed** close (the close route's response, a stored X/Z's `drawerSessions[]`) may be returned.
Security-architect confirms this reading at U-D11's design review."*

---

## 3. Unit 0 · U-D0, the contract stub (READY now)

**spec-ref:** AC-Z.20, 24, 28, 31 (option only), 33, 34, 36–38, 43 (names), 46 (read shape); D-650…D-655, D-657…D-659.
**Size:** ≈ 380 (≈ 260 code, ≈ 120 CONTRACT text). **Owner:** one coder. **Owned files:** `src/drawer/types.ts` (new,
pure), `src/drawer/open-orders-interim.ts` (new: signature only, throws `not implemented`), `src/drawer/service.ts`
(new: factory and method signatures that throw), `src/reports/period-types.ts` (new, pure), `src/reports/day-end.ts`
(new: signatures that throw), `docs/CONTRACT.md` (new section **§7.x Day-end events, UNNUMBERED PENDING R-2**: the four
payload v1 schemas, SPEC §8's source table updated for P-1/P-2, the `requireDrawerSession`/`standardFloatMinor` host
options, the D-653 limit, P-4's statement), ~~`tests/drawer/contract.typecheck.ts`~~ *(2026-11-01, PLAN-fix-2 review F-4: struck, see D-855)* (type-level: item 6's
`OpenOrdersRead` shape assigns to `OpenOrdersView`, written against a local copy until item 6's U-T0 lands).
*(Integrator note 2026-11-01, merge-queue row 43: the section landed as **CONTRACT §7.17**, contract 1.25.0.)*
**Not owned:** `EVENT_TYPES`, migrations, `src/checkout/*` (U-D1, U-D8).

**Frozen interface (coders transcribe it; a change is escalated to tech-lead and logged):**

```ts
// ── src/drawer/types.ts ── pure
export type MinorText = string;          // canonical base-10, >= 0 (MINOR_TEXT)
export type SignedMinorText = string;    // canonical base-10, optional leading '-', never '-0'
export type NrText = string;             // ^[1-9][0-9]*$ ; compared ONLY via nrRangeSql / compareNr (U-D2), never < or ::bigint
export const DRAWER_EVENT_TYPES = ['drawer.opened', 'drawer.closed'] as const;
export const DAY_END_PAYLOAD_SCHEMA_VERSION = 1;
export const VARIANCE_REASON_CODES = ['COUNT_ERROR', 'CHANGE_GIVEN', 'TENDER_MISKEYED', 'PETTY_CASH', 'OTHER', 'UNKNOWN'] as const;
export type VarianceReasonCode = (typeof VARIANCE_REASON_CODES)[number];
export const DKK_DENOMINATIONS_MINOR = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000] as const;
export const CASH_UNIT_MINOR = 50n;      // S5-35 default
export const MAX_COUNT_ATTEMPTS = 20;
export interface DenominationCount { readonly denominationMinor: number; readonly count: number }
export interface CashLegRef { readonly legEventId: string; readonly saleEventId: string; readonly amountMinor: MinorText } // D-672, P-1
export interface DrawerOpenedV1 {
  readonly schemaVersion: 1;
  readonly sessionId: string;                 // UUID v7
  readonly sessionSeq: number;                // 1-based per register, assigned under the lock (D-659)
  readonly periodZNumber: number;             // last zNumber + 1 at the open (D-659)
  readonly cashRegisterId: string;
  readonly floatMinor: MinorText;
  readonly denominations: readonly DenominationCount[] | null;
  readonly openedAfterNr: NrText | null;      // register's highest nr under the lock
  readonly carriedInCashLegs: readonly CashLegRef[];   // [] under item 4 / V1
  readonly standardFloatMinor: MinorText | null;       // host option; null = not configured (D-658)
  readonly floatDeviationMinor: SignedMinorText | null; // floatMinor - standardFloatMinor, null when not configured
}
export interface CountAttemptV1 {
  readonly countedMinor: MinorText; readonly denominations: readonly DenominationCount[] | null;
  readonly expectedMinor: MinorText; readonly varianceMinor: SignedMinorText;
  readonly throughNr: NrText | null;          // the snapshot the expected figure was computed at (D-657)
  readonly submittedBy: string;               // employee_id of the submitting operator (D-750, P-11)
}
export interface DrawerClosedV1 {
  readonly schemaVersion: 1;
  readonly sessionId: string; readonly cashRegisterId: string;
  readonly floatMinor: MinorText;             // = the open's
  readonly countedMinor: MinorText; readonly denominations: readonly DenominationCount[] | null;
  readonly expectedMinor: MinorText; readonly varianceMinor: SignedMinorText;
  readonly reasonCode: VarianceReasonCode | null;
  readonly closedThroughNr: NrText | null;
  readonly countAttempts: readonly CountAttemptV1[];   // length >= 1, NO upper bound in the type or the strict check: > 20 via the stale exit (D-748); submission order; last = confirmed (D-671)
  readonly heldCashLegs: readonly CashLegRef[];        // [] under item 4 / V1
  readonly xReportsInSession: readonly string[];       // report.x_generated with drawerSessionId = sessionId, by xNumber (D-719, P-2)
}
export interface RegisterQuery { readonly companyId: string; readonly cashRegisterId: string }  // identical to item 6's
/** The consumer view item 7 reads. Item 6's OpenOrdersRead (its U-T0) is structurally assignable to it (D-655). */
export interface OpenOrdersView {
  readonly count: number; readonly openValueMinor: bigint; readonly takenLegsMinor: bigint;
  readonly latestStartedOrderId: string | null;
  readonly orders: readonly { readonly orderId: string; readonly active: boolean;
    readonly legs: readonly { readonly legEventId: string; readonly saleEventId: string; readonly paymentType: string; readonly amountMinor: bigint }[] }[];
}
export type OpenOrdersReader = (db: Db, q: RegisterQuery) => Promise<OpenOrdersView>;
export type SerialRunner = <T>(fn: () => Promise<T>) => Promise<T>;   // NOT re-entrant: never call another service's method inside it (D-757)

// ── src/drawer/open-orders-interim.ts ── body in U-D6
export function listOpenOrders(db: Db, q: RegisterQuery): Promise<OpenOrdersView>;   // item 4 interim (D-652); writes nothing

// ── src/drawer/service.ts ── bodies in U-D4 / U-D5b
export type DrawerErrorCode = 'invalid-input' | 'drawer-already-open' | 'drawer-not-open' | 'not-a-cash-amount'
  | 'invalid-denomination' | 'denomination-sum-mismatch' | 'count-required' | 'count-attempts-exhausted' | 'count-stale'
  | 'reason-required' | 'reason-not-applicable' | 'drawer-state-inconsistent';
export class DrawerError extends Error { readonly code: DrawerErrorCode; readonly messageDa: string }  // §5.1 + P-10 strings
export interface DrawerDeps {
  readonly companyId: string; readonly cashRegisterId: string;   // the till's OWN register (boot context), never the operator's (D-749)
  readonly db: DbDriver; readonly sessions: OperatorSessionRegistry; readonly locationId: string;
  readonly clock: () => Date; readonly newId?: () => string;
  readonly standardFloatMinor: MinorUnits | null;          // host option, machine-only (AC-Z.54); multiple of 50, validated at construction (D-709)
  readonly openOrders?: OpenOrdersReader;                  // default listOpenOrders (interim)
  readonly serial?: SerialRunner;                          // shared with the checkout service at till boot (D-699)
}
/** In-process only. The till route returns `{ open }` alone (AC-Z.54, P-12). */
export interface DrawerStateView { readonly open: boolean; readonly sessionId: string | null; readonly sessionSeq: number | null;
  readonly openedBy: string | null; readonly floatMinor: MinorUnits | null }               // NEVER an expected figure (AC-Z.24)
export interface DrawerService {
  state(operator: OperatorContext): Promise<DrawerStateView>;
  openDrawer(operator: OperatorContext, input: { floatMinor: MinorUnits; denominations?: readonly DenominationCount[] }):
    Promise<{ eventId: string; payload: DrawerOpenedV1 }>;
  submitCount(operator: OperatorContext, input: { countedMinor: MinorUnits; denominations?: readonly DenominationCount[] }):
    Promise<{ expectedMinor: MinorUnits; varianceMinor: bigint; attempt: number }>;
  /** Input object is strict; 7-B = B/C adds a `grant` key here (GB seam, SPEC §6.7). */
  confirmClose(operator: OperatorContext, input: { reasonCode?: VarianceReasonCode }):
    Promise<{ eventId: string; payload: DrawerClosedV1 }>;
}
export function createDrawerService(deps: DrawerDeps): DrawerService;
/** Read-only, for the checkout gate (U-D8). Derived from the journal; no table (AC-Z.22). */
export function isDrawerSessionOpen(db: Db, q: RegisterQuery): Promise<boolean>;

// ── src/reports/period-types.ts ── pure
export type Wire<T> = T extends bigint ? string : T extends readonly (infer U)[] ? readonly Wire<U>[]
  : T extends object ? { readonly [K in keyof T]: Wire<T[K]> } : T;
export interface SellerFigureV1 { readonly empId: string; readonly currency: string; readonly count: number; readonly netInclMinor: SignedMinorText }
export interface EmpPaymentFigureV1 { readonly empId: string; readonly paymentType: string; readonly currency: string; readonly count: number; readonly netAmountMinor: SignedMinorText }
export interface ArtGroupFigureV1 { readonly artGroupId: string | null; readonly currency: string; readonly lineCount: number; readonly netInclMinor: SignedMinorText }
//   ↑ amended by §3.1 (D-873, "Changed in 1.28.0"): + `quantity: SignedDecimalText` and + `saleCount: number`.
export interface VatReconciliationV1 { readonly currency: string; readonly diffExclMinor: SignedMinorText; readonly diffInclMinor: SignedMinorText }
export interface GrandTotalFiguresV1 { readonly salesInclMinor: MinorText; readonly returnsInclMinor: MinorText; readonly netInclMinor: SignedMinorText }
export interface GrandTotalsV1 extends GrandTotalFiguresV1 { readonly currency: string }
export interface GrandTotalCheckV1 { readonly currency: string; readonly ok: boolean; readonly journal: GrandTotalFiguresV1; readonly carried: GrandTotalFiguresV1 }
export interface DrawerSessionSummaryV1 {
  readonly sessionId: string; readonly sessionSeq: number; readonly openEventId: string; readonly closeEventId: string | null;
  readonly openedBy: string; readonly closedBy: string | null;
  readonly floatMinor: MinorText; readonly standardFloatMinor: MinorText | null; readonly floatDeviationMinor: SignedMinorText | null;
  readonly countedMinor: MinorText | null; readonly expectedMinor: MinorText | null; readonly varianceMinor: SignedMinorText | null;
  readonly reasonCode: VarianceReasonCode | null; readonly countAttemptCount: number;
  readonly firstCountVarianceMinor: SignedMinorText | null; readonly xReportsInSession: readonly string[]; // [] while still open (D-719)
}
export interface ReportPayloadCommonV1 {
  readonly schemaVersion: 1; readonly contentVersion: 1; readonly provisional: true;
  readonly cashRegisterId: string; readonly periodZNumber: number;
  readonly fromNrExclusive: NrText | null; readonly throughNr: NrText | null;
  readonly firstNr: NrText | null; readonly lastNr: NrText | null; readonly transDates: readonly string[];
  readonly totals: Wire<readonly ZTotals[]>; readonly tenders: Wire<readonly ZTender[]>; readonly vatRates: Wire<readonly ZVatRate[]>;
  readonly training: Wire<readonly ZSideBucket[]>; readonly voided: Wire<readonly ZSideBucket[]>;
  readonly vatReconciliation: readonly VatReconciliationV1[];
  readonly sellers: readonly SellerFigureV1[]; readonly empPayments: readonly EmpPaymentFigureV1[]; readonly artGroups: readonly ArtGroupFigureV1[];
  readonly openingFloatMinor: MinorText | null; readonly drawerSessions: readonly DrawerSessionSummaryV1[];
  readonly openCashBoxCount: number;
  readonly grandTotals: readonly GrandTotalsV1[]; readonly grandTotalCheck: readonly GrandTotalCheckV1[];
  readonly zeroByAbsence: { readonly receiptProformaCount: 0; readonly receiptProformaAmountMinor: '0'; readonly discountCount: 0;
    readonly discountAmountMinor: '0'; readonly receiptDeliveryCount: 0; readonly receiptDeliveryAmountMinor: '0' };
  readonly openOrders: { readonly count: number; readonly openValueMinor: MinorText; readonly takenLegsMinor: MinorText }; // all 0 under V1
  readonly cashOutsideSessionsMinor: SignedMinorText;
}
export interface ZReportV1 extends ReportPayloadCommonV1 { readonly zNumber: number }   // zNumber === periodZNumber
export interface XReportV1 extends ReportPayloadCommonV1 { readonly xNumber: number; readonly drawerSessionId: string | null }

// ── src/reports/day-end.ts ── bodies in U-D7a1, U-D7a2 / U-D7b
export type DayEndReportErrorCode = 'invalid-input' | 'drawer-open' | 'open-order' | 'active-order' /* reserved, V2 */;
export class DayEndReportError extends Error { readonly code: DayEndReportErrorCode; readonly messageDa: string }
export interface ReportServiceDeps { readonly companyId: string; readonly cashRegisterId: string; /* the till's own register, D-749 */ readonly db: DbDriver; readonly sessions: OperatorSessionRegistry; readonly locationId: string;
  readonly clock: () => Date; readonly newId?: () => string; readonly openOrders?: OpenOrdersReader; readonly serial?: SerialRunner }
export interface ReportService {
  generateX(operator: OperatorContext): Promise<{ eventId: string; payload: XReportV1 }>;
  /** Input object is strict; 7-B = B/C adds `grant`. */
  generateZ(operator: OperatorContext, input?: Record<string, never>): Promise<{ eventId: string; payload: ZReportV1 }>;
}
export function createReportService(deps: ReportServiceDeps): ReportService;
/** Pure read inside the caller's (locked) transaction; U-D7a1 + U-D7a2. */
export function computePeriodReport(tx: Db, q: RegisterQuery & { readonly openOrders: OpenOrdersView; readonly openSessionId: string | null }):
  Promise<Omit<ReportPayloadCommonV1, 'schemaVersion' | 'contentVersion' | 'provisional'>>;

// ── checkout (U-D8; shape frozen here, written there) ──
//   CheckoutDeps gains `readonly requireDrawerSession?: boolean` (default false) and `readonly serial?: SerialRunner`.
//   CheckoutErrorCode gains 'DRAWER_NOT_OPEN' (messageDa 'Åbn kassen før kontant betaling.'); ApiErrorDto.code gains it.
//   No route, IPC, UI or CLI reads or writes requireDrawerSession or standardFloatMinor (AC-Z.54, D-722; 7-A condition 4).
//   standardFloatMinor sits on DrawerDeps, not CheckoutDeps (the drawer service is its only reader); boot.ts sets both
//   options side by side, which is the SPEC's "beside requireDrawerSession" (f47919b D-720; D-709).
```

### 3.1 CONTRACT §7.17 amendment, "Changed in 1.28.0" (D-873; the integrator numbers it, R-2)

§7.17 is frozen at 1.25.0, so the change comes back through the document. Text for the integrator to apply, in the
"Changed in" section (no released section is edited):

> **Changed in 1.28.0 (item 7, D-873).** `ArtGroupFigureV1` (the elements of `XReportV1.artGroups[]` /
> `ZReportV1.artGroups[]`, payload v1) gains two keys beside `lineCount`, which stays:
> `quantity` — the signed net Σ of `transaction_line.qnt` in the group (`C` lines add, `D` lines subtract), as canonical
> decimal text with at most 6 fraction digits, no trailing fraction zeros, no `-0` (the XSD's `Amount6decimals` scale);
> and `saleCount` — the number of distinct included transactions with at least one line in the group, counted like
> `lineCount` (both directions). The strict check (`src/reports/period-payload-checks.ts`) requires both. Payload stays
> `schemaVersion: 1` / `contentVersion: 1`: no `report.x_generated`/`report.z_generated` has ever been written (RESEARCH
> F6; U-D7b is unbuilt). Which of `lineCount`, `quantity` or `saleCount` feeds SAF-T `artGroupNum` is item 16's choice
> (SPEC §8 sub-table, D-858), on the advisor list if it stays unclear.

**Owner:** U-D3b, in the same diff as its `ART_GROUPS` aggregation (`src/reports/period-types.ts`,
`src/reports/period-payload-checks.ts`, `tests/reports/day-end-contract.test.ts`; ~~the CONTRACT block above~~, struck 2026-11-01, A-1: the integrator applies it).
*(2026-11-01, addendum review A-1:)* U-D3b's coder changes the code and test files only and does **not** edit
`docs/CONTRACT.md`. The integrator applies the block above at U-D3b's integration as **the next contract minor at that
integration** ("1.28.0" is a placeholder; merge order decides the number, R-2).
*(A-2:)* **Precondition for item 16's `artGroupNum` mapping:** read the pinned technical description v1.5.3 PDF's
`artGroupNum` row on a machine that renders PDFs (not done here; D-873) and record the quote before item 16 chooses.
*(2026-11-01, A-2 met:)* the pinned v1.5.3 text has been read (quote in D-873's dated note): §5.5 `reportArtGroup`, p. 62,
`artGroupNum` = "Number of cash sales in article group.", `Amount6decimals`, example `2`, which agrees with v2.0. All
three keys stay. **Default mapping for item 16: `saleCount`**, per the authority's own description; `quantity` is kept
because the type permits fractions. Advisor question: confirm `artGroupNum` = number of cash sales (not quantity)
despite `Amount6decimals` (BACKLOG, item 16 line).

**Module boundaries (PLAN-fix-3, D-906, D-907).** `src/drawer/expected-cash.ts` (the expected figure) may be imported
only by `src/drawer/service.ts` (D-882's scan in `drawer-count-close.test.ts`). The figure-free leg arithmetic that the
reports need (`legsFinalisedInWindow`, `cashOutsideSessionsMinor`, plus `bankedSubset` if shared) moves to
`src/drawer/leg-arithmetic.ts`; `src/reports` may import that module and nothing else from `src/drawer` beyond what
`reports-boundary.test.ts` already allows (its allow-list gains exactly `../drawer/leg-arithmetic`). Pure copies across
boundaries (the payment-type list in checkout/drawer/reports; the `nr` tuple predicate in journal/reports) stay copies,
each with a guard test equating it to its source (D-861, D-907).

**Pure-leaf rule (PLAN-fix-4, D-934; U-D7a1 review ruling).** A module guarded as a pure leaf (`src/drawer/types.ts`,
`src/drawer/leg-arithmetic.ts`, and *(review F-1, 2026-11-01)* `src/drawer/payload-checks.ts`, which `src/reports` now imports; its guard test is **U-D7b's**, the next unit to touch the reports boundary) may run a **read-only SELECT on a `Db` the caller passes in**. It may not contain or
import anything that runs INSERT/UPDATE/DELETE/DDL, takes a lock (`FOR UPDATE`, `pg_advisory*`) or opens a transaction
(`.transaction(`); its guard test checks both the import specifiers and those tokens in the file, and fails on a planted
one. D-906's widening is **two** paths, not one: `reports-boundary.test.ts` admits `../drawer/leg-arithmetic` and
`../drawer/payload-checks` (the assembly must strict-check every drawer event it reads, D-814 forbids a second copy, and
`leg-arithmetic` already depends on it). `expected-cash` stays refused.

**Rules every unit inherits.** Every write method: (1) `attributionFrom(sessions, operator, { companyId: deps.companyId,
cashRegisterId: deps.cashRegisterId })` first, with the service's **own** register, never the operator's (AUTH-DESIGN §3,
D-749; employee id from it, never from input); one service instance per till process (D-750); (2) inside `serial` if given; (3) one READ COMMITTED
transaction that calls `lockCompanyCounter` first, then reads state, refuses, computes and appends (D-650);
(4) `append` with `schemaVersion: 1`, `saftEventType` = the type name, `saftPredefinedBasicId: null`, and a strict v1
payload assert run on the built payload before append (unknown key, missing key, number-for-text refused); (5) no
13xxx literal anywhere in `src/drawer/**` or `src/reports/**` (AC-Z.44). Every `nr` comparison uses U-D2's helpers.
Tests: `tests/reports/` (D-837; the PLAN's earlier `tests/drawer/` paths read as `tests/reports/`), one PGlite per file, closed in `afterAll`, never `tests/core/` (B-4, D-435).

**Tests:** typecheck file + ~~`tests/drawer/contract.test.ts`~~ `tests/reports/day-end-contract.test.ts` *(2026-11-01, PLAN-fix-2 review F-4: struck, see D-855)* (constants: six reason codes, eleven denominations, 20).
**DoR:** none beyond this PLAN's review. **§1 check:** none (types). **Verifier smoke:** `npm run typecheck` and the
CONTRACT §7.x table read against SPEC §8 + P-1/P-2 row by row.

---

## 4. Spikes (test-only; prototypes live in the test file and are promoted by the named unit)

| Spike | Size | File | Pass criteria (RESEARCH §2) | Blocks | May start |
|---|---|---|---|---|---|
| **S-R1** period boundary under concurrency | 1 day, ≈ 350 | `tests/reports/spike-r1-period-lock.test.ts` | RESEARCH R-1 criteria 1–5. Stand-in events use `report.x_generated`/`report.z_generated` (already in the CHECK); the double-open race uses a stand-in on the same lock. Negative control (lock removed → a miss) on PG. | U-D2, U-D7b, U-D4 (AC-Z.21) | now |
| **S-R2** replay of the four types — **READY now** (U-D1+U-D1s and U-D4 are on `main`; PLAN-fix-3, D-911) | 0.5 day, ≈ 220 | `tests/reports/spike-r2-replay.test.ts` | D-911's four criteria (the S-R2 scope note below this table; review P3-2, 2026-11-01): stream-only types, `deriveDrawerState` identical, Z numbers and payloads byte-identical, clock regression harmless. Recomputed-figure equality is U-D9's. | U-D9 | now (U-D1+U-D1s and U-D4 on `main`) |
| **S-R3** expected cash over checkout fixtures | 0.5 day, ≈ 200 | `tests/reports/spike-r3-expected-cash.test.ts` | RESEARCH R-3: fixture day → 106500; refund as CASH 3249 → structural variance ≤ 49 øre; CASH 3200 + CASH_ROUNDING 49 → 0 reachable; card refunded in cash lowers expected; `CASH` is the only drawer pointer. | U-D5a | now |
| **S-R4** open orders under item 4 | 0.5 day, ≈ 200 | `tests/reports/spike-r4-open-orders.test.ts` | RESEARCH R-4 criteria 1–5 with `f47919b` D-723's two residuals asserted. | U-D6 | now |

*(PLAN-fix-2, 2026-11-01, D-855:)* since U-A4a (contract 1.24.0) `recordCorrection` needs an `AuthorityGrant`; S-R3 and
S-R4 mint one per call through the auth module's test path (they fail on `main` without it, row 45).
*(PLAN-fix-3, 2026-11-01, D-911) **S-R2 scope:** a test-only file `tests/reports/spike-r2-replay.test.ts` (one PGlite, closed in
`afterAll`). It writes a fixture day with all four types through the real appenders on `main`
(`src/journal/day-end-events.ts`: `appendDrawerOpened`/`appendDrawerClosed`/`appendXReport`/`appendZReport`, payloads
built to U-D0's strict checks, the X/Z figures minimal but valid): open, sales, X, close, Z, open, sale, close, Z. It
replays with `replayCompany` (`src/core/replay.ts`) into a fresh store. Pass: (1) the four types are appended in the
stream pass and materialise nothing; `TRANSACTION_BEARING_EVENT_TYPES` is untouched; (2) `deriveDrawerState`
(`src/drawer/state.ts`) is identical before and after; (3) the Z numbers and every stored payload are byte-identical;
(4) a planted clock regression (a `drawer.closed` whose `occurred_at` precedes its open) still derives the same state.
Recomputing figures from the replayed journal is U-D9's (needs U-D7a1/U-D7a2). Nothing on `main` satisfies S-R2 today:
`tests/reports/day-end-events.test.ts` checks the replay type sets, not a replay round-trip.*
**"S-R1 PASS" in a DoR** means PGlite criteria 1 and 5 pass and PG criteria 2–4 are written and recorded as
PG17-unproven (D-224). S-R3 adds `f47919b` falsifiers (4)/(5) as pure cases if cheap; otherwise U-D5a owns them.
**Outcome reporting:** S-R1 criteria 2–4 and every PG leg are **PG17-unproven** while D-224 lasts. A PGlite pass is
reported as "serialised by construction", never as a race proof. A spike that fails sends its dependents back to plan.

---

## 5. Build units

Sizes are diff lines including tests. READY = may be assigned once the named predecessors are on `main`.

### U-D1 · migration `0012` + `EVENT_TYPES` (≈ 220) — READY after U-D0
> **2026-11-01 (PLAN-fix-2, tech-lead, D-855):** as built, U-D1 also adds `src/journal/day-end-events.ts` (the drawer/report appenders); contract **1.27.0** with U-D1s at its integration.

**spec-ref:** AC-Z.43. **Files:** `db/migrations/0012_drawer_event_types.sql` (drop both CHECK names as `0010:100-121`,
re-add with 16 types; no table, no grants block, no `PRIVILEGE_MATRIX` row), `src/contract/types.ts` (`EVENT_TYPES` 14 →
16; **not** `TRANSACTION_BEARING_EVENT_TYPES`, not `SAFT_PREDEFINED_BASIC_ID`), the F16 pins
(`tests/db/employee-credential.test.ts:289-291` → 16, `tests/db/migrate.test.ts:285` → 12 and `:404-412`,
`tests/compliance/field-contract.test.ts:512-536`, `tests/db/role-separation.test.ts:642` `schema_migrations` → 12n), docs lists (`docs/CONTRACT.md` §4 "The fourteen event types", `:785-791` on `main`, `docs/ERD.md:110`,
`docs/COMPLIANCE-MAP.md:37`, `docs/SAFT-SUFFICIENCY.md:456`). **Number:** `0012` today; the integrator renumbers per R-2
(`0010:9-17` checklist) if another lane lands a migration first. Item 6 is `0013` and rebases onto 16 types.
**Merge requirement:** `tests/export/contract.test.ts:97` pins the mapping keys equal to `EVENT_TYPES`, so **U-D1 merges
only together with U-D1s** (one integration). **Tests:** a drawer event inserts; a seventeenth name is refused.
**§1:** none. **Smoke:** apply all migrations to a fresh PGlite and print the CHECK definition.

### U-D1s · lane saft: two `basics` rows + mapping entries (≈ 60) — owner **lane saft**, built on U-D1's branch
**spec-ref:** AC-Z.44, D-630. **Files:** `src/export/mapping-defaults.ts` (one entry per drawer type, `pendingAdvisor`,
each on its **own** `basics` row; `predefinedBasicID` **chosen by lane saft**, default `13999`), the export read path
(`src/export/assemble.ts`: include both types; they must not fall to `S5_MAPPING`, `:852-855`), `tests/export/contract.test.ts`
and the export assemble tests. The drawer events carry **no `transId`**, so a code in `TRANS_ID_REQUIRED_EVENT_CODES`
(`src/export/mapping-defaults.ts:75-77`, 13010–13016/13019/13028) would raise an export gap. Item 7 writes **no** 1xxxx value. **§1:** none. **DoR:** U-D1's branch exists; the driver schedules lane saft. **Smoke:** an export
over a fixture day with both events shows two distinct `basics` rows and no `S5_MAPPING` gap for them.

### U-D2 · `lockCompanyCounter` + `nr` range helpers (≈ 180) — READY after U-D0 and S-R1 PASS (PGlite leg)
**spec-ref:** D-650, D-654, AC-Z.34/35 (mechanism). **Files:** `src/numbering/counter-allocator.ts` (new export; the
allocator's `SELECT … FOR UPDATE` and lazy `INSERT … ON CONFLICT DO NOTHING`, no increment, no transaction of its own,
no advisory lock), `src/journal/repository.ts` (exports beside `ORDER_BY_NR`), `tests/numbering/lock-company-counter.test.ts`,
`tests/journal/nr-range.test.ts`.
```ts
export function lockCompanyCounter(tx: Db, companyId: string): Promise<void>;   // refuses a root DbDriver: outside a tx the lock is released at once (D-757)
/** `(char_length(col), col COLLATE "C") > / <= (char_length($n::text), $n::text COLLATE "C")`; a null bound is omitted. */
export function nrRangeSql(column: string, bounds: { fromExclusiveParam: number | null; throughParam: number | null }): string;
export const NR_DESC = 'char_length(nr) DESC, nr COLLATE "C" DESC';    // for "highest nr" with LIMIT 1
export function compareNr(a: NrText, b: NrText): -1 | 0 | 1;           // TS twin; re-exports src/receipt/render.ts's rule
```
**Tests:** the predicate and `compareNr` agree on ≥ 200 generated pairs, including `nr` of 20 and 36 digits and
`'9' < '10'`; the lock blocks the allocator (PG leg) and does not change `next_value`. **Consumers:** item 7 and item 6's
U-T4 (D-684). **§1:** none. **Smoke:** none beyond tests (no rendered artefact; the verifier reruns the two files).

### U-D3a · extract the Z query layer, behaviour unchanged (≈ 320, mostly moved) — READY after U-D0
**spec-ref:** D-654, AC-Z.1…19 (must stay green), F3. **Files:** `src/reports/period-query.ts` (new: the `HEADERS`/`TENDERS`/
`LINES` SQL and the row-to-figure aggregation, taking `(tx: Db, scope)` with `scope = { kind: 'date'; businessDate }`),
`src/reports/z-report.ts` (keeps its signature, its root-driver refusal, its `REPEATABLE READ, READ ONLY` snapshot and the
projection cross-check; calls the layer). **Rule:** no test under `tests/reports/z-*.test.ts` changes. **Tests:** existing
four files green; `tests/reports/period-query.test.ts` asserts the layer inside a caller's transaction equals
`computeZReportCore` for the same date. **§1:** none. **Smoke:** `formatZDaySummary` over the HANDOFF §3 fixture is
byte-identical before and after (verifier diffs the two strings).

### U-D3b · `nr`-range scope + sellers, empPayments, artGroups, VAT reconciliation (≈ 370) — READY after U-D2, U-D3a
> **2026-11-01 (PLAN-fix-2 addendum, D-873):** `ART_GROUPS` aggregates **`lineCount`, `quantity` (Σ signed `qnt`, `numeric` summed in SQL, returned as text) and `saleCount` (`COUNT(DISTINCT l.transaction_id)`)** per art group × currency, and U-D3b applies §3.1's contract amendment in the same diff. Test: a weighed line (`qnt` 0.375) and a two-unit line in one group give `quantity` `2.375`, `lineCount` 2; two lines of the group on one receipt give `saleCount` 1.
> **2026-11-01 (PLAN-fix-2, tech-lead, D-855):** U-D3a as built (`lane/dayend-ud3a` @ `f4249be`, D-843) exports `PeriodScope = { kind: 'date'; companyId; cashRegisterId; businessDate }` and `queryPeriodFigures(tx, scope)`; `scopeParams` is module-private. U-D3b therefore **edits** `src/reports/period-query.ts` (adds the `nr-range` kind, which also carries `companyId`/`cashRegisterId`, its parameters in `scopeParams`, and the `SELLERS`, `EMP_PAYMENTS`, `ART_GROUPS` queries and VAT reconciliation), rather than extending the module from outside. Test file: `tests/reports/period-query.test.ts` (extended) or `period-query-range.test.ts`.

**spec-ref:** AC-Z.36, AC-Z.37 (`sellers[]`, `empPayments[]`, `artGroups[]`), AC-Z.53, D-654. **Files:**
`src/reports/period-query.ts` (scope gains `{ kind: 'nr-range'; fromNrExclusive: NrText | null; throughNr: NrText | null }`
via `nrRangeSql`; new queries `SELLERS` on `journal_transaction.emp_id`, `EMP_PAYMENTS` on `transaction_payment.emp_id`,
`ART_GROUPS` on `transaction_line.art_group_id` with a `null` bucket; `vatReconciliation` = AC-Z.5's differences, recorded
not thrown), `tests/reports/period-query-range.test.ts`. **No projection cross-check for ranges** (D-654).
**Tests:** a whole-day range equals the per-date core's figures and `proj_register_day_totals.transaction_count` (AC-Z.53);
a planted line/header mismatch gives `diffExclMinor ≠ 0` and does not throw; every return lands in `artGroupId: null`
(F25, G-Z5); a range bounded by 20-digit `nr` values. **§1:** none. **Smoke:** print the range figures for the fixture day
as JSON; the verifier checks them by hand against SPEC AC-Z.25's fixture.

### U-D4 · drawer state + open (≈ 380) — READY after U-D1+U-D1s, U-D2, S-R1 PASS; **merges to `main` only with or after U-D6** (D-853)
> **2026-11-01 (PLAN-fix-2, tech-lead, D-853, D-855):** (1) `openDrawer` reads `carriedInCashLegs[]` from the open-orders reader inside its transaction; the default is U-D0's throwing stub until U-D6 lands, so an un-injected open rolls back (D-828). Nothing may boot `openDrawer` (till boot, U-D8's harness, U-D11) before U-D6 is on `main`; U-D4's tests inject a reader. (2) Files as built (D-825): no `src/drawer/events.ts` (the checks are U-D0's `src/drawer/payload-checks.ts`, D-814); `DrawerError` lives in `src/drawer/errors.ts` (re-exported from `service.ts`); tests at `tests/reports/drawer-open.test.ts` and `tests/reports/day-end-events.test.ts` (D-837's rule: item 7's tests live under `tests/reports/`). (3) `isDrawerSessionOpen` and `state` can throw `drawer-state-inconsistent` (D-827); see U-D8 and D-852.

> **2026-10-31 (integrator edit, docs-9, D-814):** the strict payload checks for `DrawerOpenedV1`/`DrawerClosedV1` already exist since U-D0 (`src/drawer/payload-checks.ts`; on `lane/dayend-ud0`, not yet on `main` at this edit). U-D4 calls them before append and deepens the shallow figure arrays; it does **not** write a second set of asserts in `src/drawer/events.ts` (U-D0 review L-1, `review-dayend-ud0.md`).

**spec-ref:** AC-Z.20, 21, 22, 23 (open half); D-650, D-658, D-659. **Files:** ~~`src/drawer/events.ts` (builders + strict
asserts for `DrawerOpenedV1` and `DrawerClosedV1`)~~ *(2026-11-01, PLAN-fix-2 review F-4: struck, see D-855)* — U-D0's `src/drawer/payload-checks.ts`, whose `DrawerClosedV1` check requires ≥ 1 `countAttempts` and accepts
more than 20 (D-748); `src/drawer/errors.ts`, `src/drawer/state.ts` (derive: latest `drawer.opened` by `sessionSeq`;
open iff no `drawer.closed` with its `sessionId`; more than one unpaired open → `drawer-state-inconsistent`; never by
`occurred_at`), `src/drawer/cash-amount.ts` (multiple-of-50, denominations, sum check), `src/drawer/service.ts`
(`createDrawerService`, `state`, `openDrawer`, `isDrawerSessionOpen`), ~~`tests/drawer/open.test.ts`~~ `tests/reports/drawer-open.test.ts` *(2026-11-01, PLAN-fix-2 review F-4: struck, see D-855)*.
**Behaviour:** under the lock: refuse if open; `sessionSeq` = last + 1; `periodZNumber` = last `zNumber` + 1 (by
`zNumber`, not time); `openedAfterNr` by `NR_DESC`; `carriedInCashLegs` = CASH legs of `openOrders(...).orders[].legs`
(empty under the interim; the leg terms apply whenever the reader returns legs, D-709); `standardFloatMinor` frozen as read
at the open and `floatDeviationMinor` from it, never a refusal (f47919b D-720; falsifier: standard 1 000,00, float 800,00 → −20000). **Tests:** AC-Z.20…23 falsifiers; a staff-role
operator may open (AC-Z.47-GA); an ended operator context is refused; an operator context minted for register B is refused
`context-mismatch` by register A's drawer service (D-749); a double open (PGlite queue; PG leg PG17-unproven).
**§1:** none (implements AUTH-DESIGN §3 attribution; no surface). **Smoke:** a script opens a drawer on an in-memory
PGlite and prints the `journal_event` row; the verifier checks `employee_id`, `saft_event_type` and every key.

### U-D5a · expected-cash core, pure (≈ 300) — built on `lane/dayend-ud5` @ `b5fd57e` (in review); READY after U-D0, S-R3 PASS
> **2026-11-01 (PLAN-fix-2, tech-lead, D-850):** U-D5 is split (driver's D-797, logged here as D-850). U-D5a is the
> computation only; U-D5b is the service half.

**spec-ref:** AC-Z.25, AC-Z.46-V2 formula (`f47919b` D-731), P-5's held-leg term (for U-D7a1); D-709, D-746, D-747, D-830…D-832.
**Files:** `src/drawer/expected-cash.ts` (`computeExpectedCash(db, input)` = float + signed CASH sum over the register's
included transactions in the `(openedAfterNr, throughNr]` tuple window (corrected PLAN-fix-4, D-933; the X/Z boundary field is `fromNrExclusive`), `CASH_ROUNDING` never summed, then `expectedWithLegs`
with C\* = `bankedSubset(carriedIn, prevHeld)`; also `legsFinalisedInWindow` and `cashOutsideSessionsMinor` for U-D7a1;
takes no lock and writes nothing: the caller holds the lock), `tests/reports/expected-cash*.test.ts`.
**Refuses, never flags (D-831):** an included payment row in the window whose `payment_type` is outside
`DRAWER_PAYMENT_TYPES`, an `amnt_tp` outside C/D, or contradictory leg input → `DrawerError('drawer-state-inconsistent')`.
**Tests:** fixture day = 106500; the three wrong values are not produced; `f47919b` falsifiers (3), (4), (5) with
synthetic legs; P-5's 3000. Refund fixtures go through `recordCorrection`, which since U-A4a (contract 1.24.0) needs an
`AuthorityGrant` per call: the tests mint one through the auth module's test path. **§1:** none. **Smoke:** script prints
the breakdown for the fixture day; the verifier checks it against AC-Z.25.

### U-D5b · count attempts, stale rule, variance, reason, close (≈ 350) — READY after U-D4 and U-D5a on `main` (and U-D6, D-853)
> **2026-11-01 (PLAN-fix-3, tech-lead, D-909, D-910):** (1) **Open orders never block the drawer close (D-880).** The open-orders reader feeds `heldCashLegs` only; P-6 governs ("a drawer closes with orders still open under either Z rule"); AC-Z.46-V1 refuses the **Z** (U-D7b) and nothing else. The frozen `DrawerErrorCode` has no `open-order`. (2) **`expectedMinor` is SIGNED (D-879):** on `CountAttemptV1`, `DrawerClosedV1` and `DrawerSessionSummaryV1` it is `SignedMinorText` (negative when cash refunds in the window exceed float + cash sales), never clamped or refused; the integrator applies D-879's §7.17 text as **the next contract minor at U-D5b's integration** (wording corrected, review P3-3, 2026-11-01). (3) **Attempts vs commit (review L-2):** attempts are written to the in-memory map inside the transaction body, before commit, so a failed commit can leave a phantom attempt (submit) or lose the attempts (confirm). Harmless on the in-memory till (a failed commit there means the process is failing); item 13 must make attempt bookkeeping commit-ordered (precondition line in §7).
**spec-ref:** AC-Z.23 (count half), 24, 26–29, AC-Z.47-GA (close); P-1, P-11; D-656, D-671, D-748, D-750, D-851.
**Files:** `src/drawer/service.ts` (`submitCount`, `confirmClose`; the frozen `DrawerService`/`DrawerDeps`/
`DrawerStateView` of CONTRACT §7.17 are unchanged), `src/drawer/payload-checks.ts` (**export** `cashLegsProblem`, no
behaviour change; U-D5b validates `heldCashLegs` with it before `computeExpectedCash`), `tests/reports/drawer-count-close.test.ts`.
Uses `src/drawer/errors.ts` (`DrawerError`, U-D4) and `computeExpectedCash` (U-D5a).
**Behaviour:** `submitCount` (under the lock) reads the previous `drawer.closed` (`sessionSeq − 1`) for `prevHeld`, calls
`computeExpectedCash` at the current `throughNr`, records `submittedBy`, and returns expected only after the count.
`confirmClose` recomputes under the lock; **stale iff the recomputed expected ≠ the last attempt's `expectedMinor`**
(D-748); `closedThroughNr` and `heldCashLegs` are taken at the confirm; the exhaustion rule and its stale exit per P-1;
reason rules per AC-Z.27; `xReportsInSession` = the register's `report.x_generated` with this `drawerSessionId`, by
`xNumber`. **No function returns expected cash for an open session before a count** (AC-Z.24, D-707).
**`drawer-state-inconsistent` at day-end (D-851): refusal, no "flag and continue".** `submitCount`/`confirmClose`
propagate it with `err.drawerState` ("Kassens tilstand kan ikke læses. Kontakt support."); nothing is journalled; the
drawer stays open and the Z stays refused (AC-Z.32). A tripwire test pins every `PAYMENT_TYPE` pointer in
`src/checkout/payment.ts` to `DRAWER_PAYMENT_TYPES`, so a new tender breaks a test before it can reach a till.
*(2026-11-01, review F-1:)* **After the refusal:** the till keeps selling (the U-D8 gate reads drawer events only, so
the open session still takes cash; card is never affected), but the register cannot count, close or run a Z. Two
causes, two exits: (i) an **unknown tender** in the window — a code fix that adds it to `DRAWER_PAYMENT_TYPES` ships, and
the close then works with nothing lost; (ii) a **row or leg the arithmetic cannot explain** (a bug or a write outside the
app) — on the shipped in-memory till the only exit is a process restart, which **discards that day's un-Z'd journal**
(D-421); with a stored till DB (item 13) the exit is D-852's U-D14, which needs a new S-1 first.
**Leg rules (D-874, D-875).** (a) A leg in C\* whose amount differs between this open's `carriedInCashLegs[]` and the
previous close's `heldCashLegs[]` is **refused** `drawer-state-inconsistent` (U-D5a already throws it, D-831), never
flagged or averaged: a leg is an immutable record, so a disagreement is a bug or a write outside the app (D-851, D-852).
(b) A C\* leg counts as "finalised in the session" only when its sale is an **included** transaction (not training,
not void) in the window. A C\* leg whose sale is finalised as training or void is therefore **not** subtracted. That
matches AC-Z.25's base, which leaves out that sale's payment rows, so the leg's cash is counted exactly once, as held
at the previous close. *(2026-11-01, addendum review A-3:)* **Assumption, binding on item 6:** cash handed back to a
customer for a voided or abandoned order is journalled as its **own included cash payment row** (a `D` row, which AC-Z.25
subtracts). If item 6's abandoned-order or void path (ask 6-B, U-T8b/U-T12) returns a cash leg without such a row, the
leg stays in expected cash (held, or banked in C\*) although the money left the drawer, and an honest close shows a
shortage. Handed to item 6 in BACKLOG "Owed to other items".
Tests: a C\* leg with a mismatched amount → refused, nothing written; a C\* leg whose order is
finalised as a void sale in this session → expected = float + base (the leg is neither added nor subtracted).
**Tests:** fixture day −2000 on count 104500; count, re-count, confirm → both attempts journalled with `submittedBy`;
operator A counts, B confirms → both named; a non-zero close without a reason writes nothing; staff-role close (GA);
P-1's three falsifiers; an X with this `drawerSessionId` is listed; an unknown `payment_type` in the window → refused,
nothing written; refund fixtures mint an `AuthorityGrant` per `recordCorrection`. **§1:** none. **Smoke:** script runs the
fixture day end to end and prints the `drawer.closed` payload; the verifier checks AC-Z.25/26/28.

### U-D6 · interim `listOpenOrders` (≈ 220) — READY after U-D0, S-R4 PASS (parallel with U-D2…U-D5b)
**spec-ref:** AC-Z.46-V1 (the read), `f47919b` D-723, D-652, D-655. **Files:** `src/drawer/open-orders-interim.ts` (body),
`tests/reports/open-orders-interim.test.ts` (D-837). **Behaviour:** D-723's rule; returns `OpenOrdersView` with at most one order
(`active: true`, `legs: []`, `openValueMinor` = Σ added line amounts, an over-statement after removals because D-406
journals none — used only for the V1 refusal text, never in a payload under V1). *(PLAN-fix-2, D-855:)* `openValueMinor`
can drift **either way** (`updateLine` journals nothing either, D-406); nothing displays it under V1. The read issues two
queries that are not atomic on a plain `Db`; callers that need consistency (U-D7b) call it inside their locked transaction. **Item 6 hand-off:** U-T2 replaces the
body or re-points the default reader to `src/checkout/open-orders.ts`; these tests stay green or are retired with a note.
**§1:** none. **Smoke:** script: add a line, read (1 open); clear, read (0); print both.

### U-D7a1 · period bounds, figures, sessions, cash outside sessions (≈ 350) — READY after U-D3b, U-D5a, U-D5b, U-D6
> **2026-11-01 (PLAN-fix-4, tech-lead, D-934):** as built (`lane/dayend-ud7a1`, review PASS-WITH-FIXES): the module is **`src/reports/period-assembly.ts`** (`assemblePeriod(tx, { companyId, cashRegisterId }): Promise<PeriodAssembly>`), not `period.ts`; tests `tests/reports/period-assembly.test.ts`. It runs inside the caller's locked transaction and takes no lock. `PeriodAssembly.afterNr` is the payload's `fromNrExclusive`; figures come back as raw unsorted maps (sorting and `Wire` conversion are U-D7a2's). Two error families can escape: `ZReportError` (`invalid-nr`, `unknown-payment-type`, `period-state-inconsistent`) and `DrawerError('drawer-state-inconsistent')`; U-D7b handles both (D-938). Every assembly reads every drawer event the register ever wrote (review N-3): same fix family as U-D8c, which owns it.
> **2026-11-01 (PLAN-fix-3, tech-lead, D-906, D-909, D-911):** (1) U-D7a1 creates `src/drawer/leg-arithmetic.ts` (moving `legsFinalisedInWindow` and `cashOutsideSessionsMinor` out of `expected-cash.ts`, no behaviour change) and widens `reports-boundary.test.ts` by exactly that path (D-906). *(Review P3-1, 2026-11-01:)* `leg-arithmetic.ts` is guarded as a **pure leaf**, like `src/drawer/types.ts` (D-793): it must not import `service` (or any module that writes); a test scans its imports and fails on a planted one. (2) **P-9 `throughNr: null`** (a register that has never traded) is handled **here**, not in U-D3b's layer, whose `nr-range` scope requires a non-null `throughNr` (D-862): U-D7a1 skips the figure queries and emits empty figure arrays with `fromNrExclusive = throughNr = null`. (3) `drawerSessions[].expectedMinor` is signed (D-879).
**spec-ref:** AC-Z.33 (with P-5), 34, 36, 37, 53; D-659, D-706, D-747, D-752. **Files:** ~~`src/reports/period.ts`
(`computePeriodReport` minus grand totals), `tests/reports/period-report.test.ts`~~ `src/reports/period-assembly.ts`, `tests/reports/period-assembly.test.ts` (PLAN-fix-4). **Behaviour (inside the caller's
locked tx):** `lastZ` by max `zNumber` of the register's `report.z_generated`; `throughNr` by `NR_DESC`; figures from
U-D3b's range scope; `transDates[]`; `drawerSessions[]` = sessions with this `periodZNumber` (with the open's standard
float/deviation and the close's `xReportsInSession`, `[]` while open); `openingFloatMinor` = lowest `sessionSeq`'s float;
`openCashBoxCount` = their count; `cashOutsideSessionsMinor` = cash over `nr` in no session range (the open session's
range is `(openedAfterNr, throughNr]` on an X) **minus** held legs whose sale was finalised outside every session (P-5;
only legs whose sale is an **included** transaction are selected, because a training or void sale's payment rows are not
in the raw sum either, D-875);
`openOrders` from the given view (zero under V1); the empty period (P-9). **Tests:** AC-Z.34's three cases; AC-Z.36/37
against direct SQL recomputation; AC-Z.33 legacy day (no sessions) ≠ 0; **P-5's falsifier (3000, not 8000)** with
synthetic held legs; AC-Z.53; an empty-period payload. **§1:** none. **Smoke:** script prints a period payload for the
fixture day; the verifier checks five figures by hand.

### U-D7a2 · grand totals + X/Z payload builders and asserts (≈ 300) — READY after U-D7a1
> **2026-11-01 (PLAN-fix-4, tech-lead, D-935, D-936):** as built (`lane/dayend-ud7a2`, review pending): `src/reports/grand-totals.ts` + `src/reports/report-events.ts`; no `period.ts` (U-D7b composes, below). **AC-Z.53 is a counting rule**: `journalTransactionCount` = Σ per-date `transaction_count` over a whole-day period; an X is cumulative from the period start (it is not "Σ of Xs = Z"; the PLAN never said so, nothing struck). A "payment totals = Σ legs" cross-assert is **not** U-D7a2's or U-D7b's: U-D9's recomputation of each frozen payload from the journal covers it (D-924 accepted). The per-date `z-report.ts` path keeps its own ≈ 40 lines of output shaping beside `report-events.ts` (D-925): kept, extraction is a BACKLOG item after item 7 closes (D-936).
> **2026-11-01 (PLAN-fix-3, tech-lead, D-909):** payload notes: `drawerSessions[].expectedMinor` is `SignedMinorText` (D-879). `artGroups[]` carries `lineCount`, `quantity` and `saleCount` (§3.1); item 16's default mapping for `artGroupNum` is **`saleCount`** (D-873's v1.5.3 quote), `quantity` kept for the fractional type.
> **2026-10-31 (integrator edit, docs-9, D-814):** the strict payload checks for `XReportV1`/`ZReportV1` already exist since U-D0 (`src/reports/period-payload-checks.ts`; on `lane/dayend-ud0`, not yet on `main` at this edit). U-D7a2 calls them before append and deepens the shallow figure arrays; it does **not** write a second set of asserts in `src/reports/report-events.ts` (U-D0 review L-1, `review-dayend-ud0.md`).

**spec-ref:** AC-Z.38, AC-Z.37 (payload completeness), AC-Z.43 (strict assert); D-629, D-710. **Files:**
`src/reports/grand-totals.ts`, `src/reports/report-events.ts` (builders + strict asserts for `XReportV1`/`ZReportV1`),
~~`src/reports/period.ts` (wires grand totals in)~~ (PLAN-fix-4: U-D7b composes), `tests/reports/grand-totals.test.ts`, `tests/reports/report-events.test.ts`.
**Behaviour:** `grandTotals` = previous Z's + this period (first Z from the register's first transaction);
`grandTotalCheck` recomputes from the whole journal `nr ≤ throughNr` and never refuses. **Tests:** monotone; a planted
mismatch → `ok: false` and the payload still builds; asserts refuse an unknown key, a missing key and a number-for-text.
**§1:** none. **Smoke:** the verifier builds a Z payload from the fixture day and checks the grand totals by hand.

### U-D7b · `generateX` / `generateZ` writers (≈ 350) — READY after U-D7a2 on `main` (S-R1 is on `main`, row 45)
> **2026-11-01 (PLAN-fix-4, tech-lead, D-935, D-938):** (1) U-D7b fills `day-end.ts`'s `computePeriodReport` stub by composing **`assemblePeriod` → grand totals → `report-events` builders**, inside the locked transaction. (2) **Errors:** `ZReportError` and `DrawerError('drawer-state-inconsistent')` from the assembly propagate unchanged (the transaction rolls back, nothing is written). `DayEndReportErrorCode` (CONTRACT §7.17) gains no code; U-D11 maps both families to the support message ("Kassens tilstand kan ikke læses. Kontakt support."). Test: a planted unknown payment type → `generateZ` throws `ZReportError('unknown-payment-type')`, journal unchanged. (3) *(Review F-1, 2026-11-01:)* U-D7b adds the pure-leaf guard test for `src/drawer/payload-checks.ts` (imports and write/lock/transaction tokens, failing on a planted one).
**spec-ref:** AC-Z.32, 35, 39, 41, 46-V1 (refusal), 47-GA (Z); D-650. **Files:** `src/reports/day-end.ts`
(`createReportService`), `tests/reports/generate-xz.test.ts`, `tests/reports/generate-z-race.test.ts` (PG leg via
`it.runIf(DATABASE_URL)`, S-R1's design promoted). **Behaviour:** attribution (own register, D-749) → serial → tx → lock → Z: refuse
`drawer-open` (AC-Z.32), then `open-order` if `openOrders.count > 0` (V1), then compute and append with
`zNumber = last + 1`; X: never refuses on drawer or orders, `xNumber` = Xs with this `periodZNumber` + 1,
`drawerSessionId` = the open session or null, moves nothing (AC-Z.39). **Tests:** falsifiers of AC-Z.32/39/41/46-V1;
a staff-role operator may run a Z (GA); an operator of another register is refused (D-749); race (PG17-unproven); a sale after the Z lands in the next period.
**§1:** none in-process. **Smoke:** script: open, sell, X, close, Z, sell, X; print the four events in journal order with
`employee_id`; verifier checks AC-Z.48's event sequence in-process.

### U-D8 · AC-Z.31 cash gate, checkout half (≈ 180) — built on `lane/dayend-ud8`; merges alone
> **2026-11-01 (PLAN-fix-4, tech-lead, D-931):** **Split (driver D-919).** U-D8 is the `src/checkout` half only: `requireDrawerSession` option, `DRAWER_NOT_OPEN` code, `serial?: SerialRunner` on `CheckoutDeps` (chained through the service's own queue, review M-1 (a)), the gate in `finaliseOrder`, `tests/checkout/drawer-gate.test.ts`. The `apps/` files listed below (`api.ts`, the status map, `boot.ts`, `drawer-settings-surface.test.ts`, the CONTRACT paragraph, the real-browser smoke) move to **U-D8b**. The measured gate cost (median 86–96 ms on 365 sessions against the 10 ms first threshold) makes the cheaper read **U-D8c** mandatory before U-D12.
> **2026-11-01 (PLAN-fix-2, tech-lead, D-854):** (1) `isDrawerSessionOpen` can **throw** `drawer-state-inconsistent` (D-827). The gate treats a throw as **no cash**, never as "closed" or "open": the cash tender is refused `CheckoutError('DRAWER_NOT_OPEN')` with `messageDa` = `err.drawerState` (not `err.cashNeedsDrawer`, which would send the operator to an open that also fails). Card is unaffected. With the option off the gate does not read drawer state at all. Test: a planted double open → cash refused with `err.drawerState`, card succeeds. (2) **Cost (review L-2):** the derivation scans the register's drawer events per call. U-D8 keeps it and its test **prints and records** the gate's time on a fixture of 365 closed sessions (recorded, never asserted: a timing assertion would be flaky on a shared machine; PLAN-fix-3, D-910); if it exceeds 10 ms on the dev machine (*2026-11-01, review F-2:* both numbers are an **arbitrary first threshold**, not derived: 365 is one register's daily sessions for a year, far more than an in-memory till ever holds; 10 ms is small beside a finalise round-trip; revisit with a real measurement), a cheaper read (top two opens by `sessionSeq` plus one `NOT EXISTS`) is a follow-up unit that must land **before U-D12 turns the option on**.

**spec-ref:** AC-Z.31 (P-3), AC-Z.54 (type half), D-651, D-670, D-696, D-699, D-751. **Files:** `src/checkout/service.ts` (deps `requireDrawerSession?:
boolean` default false, `serial?: SerialRunner`; inside the order's `serial()`, **after** the service's idempotent paths
(an order already finalised in memory returns its result; an order whose `saleEventId` already has a `journal_transaction`
goes straight to `finaliseSale`, which replays) and **before** a new `finaliseSale` and any number, a cash tender with the
option on and `isDrawerSessionOpen` false → `CheckoutError('DRAWER_NOT_OPEN')`; D-751),
`src/checkout/errors.ts`, `apps/till/shared/api.ts` (`ApiErrorDto.code` member), `apps/till/server` status map (409),
`apps/till/server/boot.ts` (passes `requireDrawerSession: false` and one shared `SerialRunner` to checkout; no route,
D-421 unchanged), `docs/CONTRACT.md` ("Changed in" paragraph, UNNUMBERED PENDING R-2), `tests/checkout/drawer-gate.test.ts`
(P-3 scope, incl. "recorded sale retried after the drawer closed → first result"), `tests/checkout/till-server/drawer-settings-surface.test.ts` (AC-Z.54's type half: no request/response DTO in
`apps/till/shared/api.ts` and no route handler names `requireDrawerSession` or `standardFloat`). **Third writer of `service.ts`:** U-A7a → U-D8 → item 6's U-T3a (D-695). **Tests:** P-3; with the option off,
the existing item-4 suite passes untouched. **§1:** the till API gains an error code, not a route; dedicated
`code-reviewer` pass because it edits item 4's shipped finalise path (contract-level, D-670). **Smoke:** boot the till
server (option off) in a real browser, sell 45,00 cash — unchanged; then a test-harness boot that builds deps with the option on (no env var, argv flag or CLI: AC-Z.54) and no
session → the Danish `err.cashNeedsDrawer` renders (D-388).

### U-D8b · AC-Z.31 cash gate, `apps/` half (≈ 200) — READY after U-D8 on `main` (U-A7b is on `main`)
> **2026-11-01 (PLAN-fix-4, tech-lead, D-931):** the second half of the driver's D-919 split.

**spec-ref:** AC-Z.31 (P-3), AC-Z.54 (type half); D-699, D-751, D-854, D-901. **Files:** `apps/till/shared/api.ts`
(`ApiErrorDto.code` gains `DRAWER_NOT_OPEN`), `apps/till/server` status map (409), `apps/till/server/boot.ts`
(`requireDrawerSession: false`, and **one shared `SerialRunner` passed to the checkout and drawer services**, D-699,
which closes D-901's close-racing-a-finalise gap), `tests/checkout/till-server/drawer-settings-surface.test.ts`
(AC-Z.54's type half). ~~`docs/CONTRACT.md`~~ *(review F-2, 2026-11-01: the coder does not edit CONTRACT; the integrator applies the "Changed in" paragraph at the next contract minor at U-D8b's integration.)* No new route
(D-421 unchanged). **Tests:** a confirm and a cash finalise issued together through the shared runner never interleave
(the finalise either sees the open session or is refused); the surface test. **§1:** an error code and boot wiring, no
route; dedicated `code-reviewer` pass. **Smoke (D-388):** boot the till (option off) in a real browser, sell 45,00 cash:
unchanged; a test-harness boot with the option on and no session renders `err.cashNeedsDrawer`, and with a planted double
open renders `err.drawerState`.

### U-D8c · cheaper drawer-state read + bounded assembly read (≈ 300) — READY after U-D8 and U-D7a1 on `main`; **must land before U-D12**
> **2026-11-01 (PLAN-fix-4, tech-lead, D-932):** driver D-920; measured gate cost 86–96 ms median on 365 closed
> sessions (U-D8 review), about 9× D-854's first threshold.

**spec-ref:** AC-Z.22, AC-Z.31; D-827, D-854, D-920. **Files:** `src/drawer/state.ts` (`deriveDrawerState`,
`isDrawerSessionOpen`), `src/reports/period-assembly.ts` (its session read, review N-3), a migration only if step 2
needs it (numbered at integration), `tests/reports/drawer-state-cost.test.ts`.
**Step 1, no schema change:** replace the read-everything-and-strict-check derivation with SQL that answers the three
D-827 questions directly, so the result is unchanged: (a) **duplicate `sessionSeq` anywhere** (`count(*) <> count(DISTINCT
seq)` over the register's `drawer.opened`); (b) **every unpaired open** (`NOT EXISTS` a `drawer.closed` with its
`sessionId`, returning their seqs, normally zero or one row), refusing if more than one, or if one exists that is not the
latest; (c) the **latest** open's payload strict-checked, only that one. Reading only the top two opens is **not**
acceptable: it misses a duplicate further down and an older unpaired open. The assembly reads only the sessions with
the current `periodZNumber` and the previous close (for C\*), not every drawer event ever written. **Step 2, only if step 1
still records above the threshold:** an expression index on `journal_event` for the register's drawer events (a
migration with no grants change; an index is not a table).
**Tests:** every D-827 refusal case from U-D4's tests passes unchanged against the new read (duplicate seq low in the
history, older unpaired open, two unpaired opens); the 365-session timing is printed and recorded, never asserted
(D-910), and U-D12 may start only when it is recorded within the threshold or the driver accepts the recorded figure in
a logged decision. **§1:** none. **Smoke:** the verifier runs the cost test and reads the printed timings.

### U-D9 · `verifyZSequence`, replay proof, KR instrument (≈ 380) — READY after U-D7b, S-R2 PASS
> **2026-11-01 (PLAN-fix-4, tech-lead, D-933):** (1) READY once S-R2 (`lane/dayend-sr2`) merges and U-D7b is on `main`. (2) **Finding set, extended from S-R2:** `z-number-gap`, `duplicate-z-number`, `z-period-gap` (a `fromNrExclusive`/`throughNr` chain break; the spike's `z-chain-break`), `grand-total-mismatch`, `orphan-close` (a `drawer.closed` with no open), `session-seq-gap`, `duplicate-close`, `x-number-gap`, `duplicate-x-number`, `x-reports-in-session-mismatch` (a close's list ≠ the Xs carrying its `drawerSessionId`, which are X **event ids** ordered by `xNumber`), `z-sessions-mismatch`. Each gap or duplicate is computed against its **predecessor**, not against a running count, so one fault yields one finding (the spike's cascade on seq 1,3,4 and X numbers 1,1,2); findings are deduplicated by (code, event id). The spike's names are aligned to these. (3) **Why here:** `deriveDrawerState` does not see an orphan close or a seq gap, by design (AC-Z.22, D-827: neither changes the open/closed answer), and the appenders on `main` accept a duplicate `zNumber`, a broken chain, a seq gap and an orphan close. On a PGlite till this verifier is the **only** control (detection, O-4's qualifiers). (4) *(Reworded, review F-3, 2026-11-01:)* S-R2's negative-`expectedMinor` pin is already flipped on its lane (`34dc206`, re-check PASS). The rule is: S-R2 integrates after U-D5b (on `main` since row 56) with the flipped pin (D-918).
> **2026-11-01 (PLAN-fix-3, tech-lead, D-911):** "S-R2 PASS" means §4's S-R2 row as re-scoped by D-911 (state, numbering and payload bytes survive replay); the "recomputed figures deep-equal the frozen payload" criterion is U-D9's own, because it needs U-D7a1/U-D7a2.
**spec-ref:** AC-Z.30, 40, 42; KR2.1, KR2.2(a); D-629, D-706, D-746, D-756. **Files:** `src/reports/verify-z.ts` (`verifyZSequence(db, companyId,
cashRegisterId)` → findings `z-number-gap | z-period-gap | grand-total-mismatch` (extended by PLAN-fix-4, see note)), `src/reports/kr-day-end.ts` (KR2.1
counts + contiguity; KR2.2(a) `unexplainedVarianceMinor` and its beside-figures from SPEC §2.1 and `f47919b` D-719/D-720:
all-closes variance, first-count variance and re-counted closes, closes with a non-empty `xReportsInSession[]`,
Σ |`floatDeviationMinor`|, `cashOutsideSessionsMinor`, and cash legs taken with no drawer open (D-746, journal-only; rule: for each session, its
`carriedInCashLegs[]` minus the previous close's `heldCashLegs[]` by `legEventId`, summed; a leg taken **and** finalised
outside every session is already in `cashOutsideSessionsMinor` and is not added again)), `tests/reports/verify-z.test.ts`, `tests/reports/replay-day-end.test.ts` (S-R2 promoted).
**Tests:** delete Z #2 of three (as superuser on PGlite) → both gap findings; planted `grandTotalCheck.ok = false` →
finding; an empty-period Z (`fromNrExclusive = throughNr`) is accepted (D-706); AC-Z.30's two results; replay deep-equal of
state, numbering, findings and recomputed figures. **Stated:** detection only on a PGlite
till (unsigned events, O-4 qualifiers). **§1:** none. **Smoke:** script prints `verifyZSequence` before and after a
deletion.

### U-D10 · `eventReport` source-map test (≈ 180) — READY after U-D0
> **2026-11-01 (PLAN-fix-2, tech-lead, D-856):** (1) The CONTRACT §7.17 "source map" is a prose paragraph, not a table, and 10 of 35 mandatory rows are missing. Building the table is **integrator docs-10's**; until it lands, **AC-Z.45 is PARTIAL** (the test exists and runs against what is there). (2) The 35 writer-emission todos the test lists are **item 16's** (the `eventReport` writer), not item 7's. (3) **Item-16 hand-off (not U-D10's), aligned with SPEC `b57074d` §8's sub-table (D-858):** each container's mandatory children and their candidate payload source are listed there; item 16's PLAN maps each to a payload field or a named gap. Two corrections to this note's first version: `reportPayment` has **no** `empID` (only `reportEmpPayment` does), and `reportArtGroup` requires `artGroupID` (`artGroups[].artGroupId`; the `null` bucket is G-Z5). Children per container: `reportTotalCashSales` → `totalCashSaleAmnt`; `reportArtGroup` → `artGroupID`, `artGroupNum` (candidates `lineCount`/`quantity`/`saleCount`, D-873; *A-2, met 2026-11-01:* v1.5.3 p. 62 reads "Number of cash sales in article group." (quoted in D-873), so item 16's default is `saleCount`, `quantity` kept for the fractional type; advisor to confirm), `artGroupAmnt`; `reportPayment` → `paymentType`, `paymentNum`, `paymentAmnt`; `reportEmpPayment` → `empID`, `paymentType`, `paymentNum`, `paymentAmnt`; `reportCashSaleVat` → `vatPerc`, `cashSaleAmnt`, `vatAmnt` (`vatCode` is optional).

**spec-ref:** AC-Z.45, SPEC §8. **Files:** `tests/reports/event-report-source-map.test.ts` (unzips the vendored
`tools/authority/saf-t.zip` in memory, walks `eventReport`'s mandatory elements, compares with the CONTRACT §7.x table);
`docs/CONTRACT.md` table fixes only. **Tests:** a missing row fails; a row for an element the XSD lacks fails.
**§1:** none. **Smoke:** the verifier removes one row locally and sees the test fail.

### U-D11 · till server routes: drawer, X, Z, reads (≈ 400) — **NOT READY: 7-A, 7-B, U-D5b, U-D7b, U-D8b (U-A7b is on `main`); merges only with U-D12 (D-754)**
> **2026-11-01 (PLAN-fix-3, tech-lead, D-908):** when `POST /api/drawer/close` returns `count-required`, the response tells the client to go back to the count step. On a wedged register (D-851, D-874) the count step is where the support message ("Kassens tilstand kan ikke læses. Kontakt support.") appears, so the close must never loop the operator on "count first" (U-D5b review check 6).
**spec-ref:** AC-Z.50, AC-Z.54 (route half), AC-Z.48/49 (server half). **Provisional route set (frozen at assignment from the 7-A answer):**
`POST /api/drawer/open`, `POST /api/drawer/count`, `POST /api/drawer/close`, `POST /api/reports/x`, `POST /api/reports/z`,
`GET /api/drawer` (returns `{ open }` only, P-12, D-755), `GET /api/reports/:eventId`. **Binding (7-A conditions 1–7):**
behind the bearer resolve; strict bodies — no `employeeId`, `expectedMinor`, `throughNr`, register or `grant` (unless 7-B
= B/C, then shape 1 manager tile + PIN through `verifyEmployeePin` and the U-A2c throttle); route-table test pins the
list and still no correction/refund/void/discount route (D-107); before a confirm, only `/api/drawer/count`'s response carries
expected or variance (P-12's reading of condition 3: a confirmed close's figures may be returned; security-architect
confirms at design review); no route touches `requireDrawerSession`/`standardFloatMinor` (AC-Z.54's route half: the route-table test asserts it); idempotency fingerprint includes the token
digest. **Security:** `security-architect` design review of the frozen route list before assignment; dedicated
`code-reviewer` pass. **Tests:** `tests/checkout/till-server/day-end-routes.test.ts` (strict bodies, 401 without a token, server-derived fields)
and the route-table test extended (`tests/checkout/till-server/`). **§1:** this unit **is** the 7-A widening; nothing merges
without the answer. **Smoke:** curl is not enough (D-388). U-D11 is **built** when its DoR holds but **integrates together
with U-D12**, whose real-browser run is its smoke (D-754). Until then its state is "review pending, smoke not run".

### U-D12 · till web UI: open, X, close day, Z; flip `requireDrawerSession` on (≈ 400, frontend-engineer) — **NOT READY: U-D11, U-A7c, and U-D8c on `main` with its timing recorded within the threshold or accepted in a logged decision (D-854, D-932)**
> *(Review P3-4, 2026-11-01; open question PM D-914, handed to the **product-designer**):* should the till check for open orders **before** the count starts? Under V1 the Z refuses open orders anyway (AC-Z.46-V1) and the close does not (D-880), so this is a screen-order choice only, not a rule change. The product-designer decides it with U-D12's design; the default until then is the order in AC-Z.48 (count first, the Z refusal names the open order).
> **2026-11-01 (PLAN-fix-3, tech-lead, D-908):** UI binding: a close answered `count-required` routes back to the count screen; a count answered `drawer-state-inconsistent` shows its `messageDa` ("Kontakt support") on the count screen and offers no retry loop. e2e case: a wedged register reaches the support message in at most two taps from "Luk dagen".
> *(2026-11-01, review F-6, D-854):* the UI must **not** offer "Åbn kasse" on `DRAWER_NOT_OPEN` alone, because the gate reuses that code for the inconsistent state. On that code it renders the server's `messageDa` and offers "Åbn kasse" only after a drawer-state read returns `{ open: false }` without error.

**spec-ref:** AC-Z.48, 49, SPEC §5.1 strings incl. `z.floatDeviation` (f47919b D-720), D-670, D-711. **Files:** `apps/till/web/src/day-end/*`, `copy.ts` strings,
the in-browser fake, e2e cases (one per §5.1 `err.*` trigger + AC-Z.48's day), `apps/till/server/boot.ts`
(`requireDrawerSession: true` — allowed only in this unit's integration or later, D-670). **Binding:** the count screen
renders no expected figure (verifier inspects the DOM and the network log); Danish only; provisional banner on X and Z.
**§1:** under 7-A. **Smoke:** the verifier runs AC-Z.48 in a real browser and reads the journal for the four events and
their employee; AC-Z.49's refusals render in Danish with nothing journalled. Note: `apps/till/web` tests are not in CI.

### U-D13 · manager download route (≈ 180) — **NOT READY: 7-A = A, U-A6's manager sign-in semantics proven, U-A7b on `main`, U-D11's route plumbing**
**spec-ref:** AC-Z.51 (SPEC @ `f47919b`, D-721), AC-Z.52. **Files:** `apps/till/server` (one `GET` handler: role check from the
resolved `OperatorContext` before any query; `formatZDaySummary`/`formatZRangeSummary`; CSV headers; `no-store`), the
AC-Z.16 import scan extended to the handler module (refuses `fetch`, `XMLHttpRequest`, `WebSocket`, SMTP and HTTP
clients). **Tests:** `tests/checkout/till-server/z-download.test.ts` (bytes equal the in-process string, 401, 403, role checked
before any query) and the AC-Z.16 scan in `tests/reports/reports-boundary.test.ts` extended to the handler module.
**§1:** under 7-A; dedicated `code-reviewer` pass. **Smoke:** real browser: a manager downloads, the bytes equal
the in-process string (`cmp`); a staff token gets 403; no token 401.

### U-D14 · drawer-state recovery — **READY (U-D14 = YES, D-1128, Telegram msg 38/40); designed below (tech-lead, 2026-12-01, lane dayend2)**
> **2026-12-01 (tech-lead design, lane dayend2, D-1132):** the human answered YES to the U-D14 ask (D-1128): a
> **manager-attributed corrective drawer event** as the recovery from `drawer-state-inconsistent` (TM-F12/D-852),
> **append-only chain intact**, **reachable only from `drawer-state-inconsistent`**. This section is the design the
> build follows; deviations are review findings.
>
> **Event type.** `drawer.state_corrected` — a seventeenth `journal_event.event_type`, admitted by migration
> **`0013`** (next free; CHECK-only widen 16 → 17, the exact `0012` idiom and renumber checklist). Like the other
> drawer events it is unsigned, not in the sale chain, carries no `transId` (D-818), and its `saft_event_type` holds
> the type name (the `basics` row is lane saft's, as for U-D1s). Appender `appendDrawerStateCorrected` in
> `src/journal/day-end-events.ts`; strict check `assertDrawerStateCorrectedV1` in `src/drawer/payload-checks.ts`.
>
> **Payload v1** (`DrawerStateCorrectedV1` in `src/drawer/types.ts`): `{ schemaVersion: 1, cashRegisterId, reasonCode:
> VarianceReasonCode }` — the closed reason list, **no free text** (D-626 pattern); `reasonCode` is required (a
> recovery always names why; `OTHER`/`UNKNOWN` exist). No `sessionId`, no figures: the event declares intent, not amounts.
>
> **Semantics (the part that must not be guessed).** Let C be the register's LATEST `drawer.state_corrected` event
> (by INSERTION order: `recorded_at`, then `event_id` — `recorded_at` defaults to `now()`, so an owner's out-of-app write
> lands where it was actually written). `deriveDrawerState` (`src/drawer/state.ts`) then:
> (a) **waives every inconsistency among drawer events inserted BEFORE C** (malformed/duplicate `sessionSeq`,
> unpaired opens, an invalid latest-open payload) — the pre-C journal is evidence, not state;
> (b) applies the EXISTING strict rules to the post-C sub-journal only: if post-C events are themselves
> contradictory, the state is still `drawer-state-inconsistent` (a bug after a recovery is never waived);
> (c) right after a recovery (no post-C opens) the state is `{ open: false, latest: null }`;
> (d) **`DerivedDrawerState` gains `maxSessionSeq: number`** — the max `sessionSeq` over ALL `drawer.opened` events,
> pre- and post-C — and `openDrawer` assigns the next open `maxSessionSeq + 1` (was `latest + 1`; equal in every
> consistent state, and the only correct baseline after a recovery, so a new open can never collide with a waived
> seq). This is the ONLY change to the frozen `DrawerService`/`DrawerStateView`/`DerivedDrawerState` shapes, and the
> reason the unit takes contract **1.33.0** (next free minor at merge, R-2).
>
> **Service.** `DrawerService` gains `recoverState(operator, input: { reasonCode: VarianceReasonCode })`:
> refuses `DrawerError('not-inconsistent')` (new code; Danish `err.notInconsistent` = "Kassens tilstand er ikke låst.
> Ingen gendannelse nødvendig.", PM owns wording) with 409 unless `deriveDrawerState` currently throws
> `drawer-state-inconsistent` — **reachable only from the inconsistent state**; asserts `operator.role === 'manager'`
> in the service too (the route checks first, defense in depth); inside `serial` + one transaction + `lockCompanyCounter`,
> appends the corrective event attributed to the operator (`employee_id` from the `OperatorContext`, D-749) and returns
> `{ eventId, payload }`. NOTHING existing is updated or deleted (append-only, D-852; O-4 qualifiers).
>
> **Route.** `POST /api/drawer/recover` in `apps/till/server/routes/day-end.ts` (the U-D14 ask's approved surface, so
> the route-table test pins 8 day-end routes after this unit): bearer; `role === 'manager'` on the resolved
> `OperatorContext` checked BEFORE any query (403 `FORBIDDEN`, T7-11 pattern); body strictly `{ reasonCode }` (string,
> closed list — anything else 400). Refusals map through `DayEndRefusal` as in U-D11.
>
> **UI.** out of scope for the build (the wedge screen shows the support message with no retry loop, D-908); a
> manager-only "Gendan kasse" entry on that screen is a follow-up listed in STATUS *For the driver*.
>
> **spec-ref:** AC-Z.22 (derivation), D-827/D-852/TM-F12, the U-D14 ask (Telegram msg 38, YES D-1128).
> **Files:** migration `0013` + `tests/db/migrate.test.ts` + `tests/db/role-separation.test.ts` count + `docs/ERD.md`
> (R-2 renumber checklist in `0012`'s header); `src/drawer/types.ts` (+`DrawerStateCorrectedV1`, `not-inconsistent` code,
> `recoverState`, `DerivedDrawerState.maxSessionSeq`), `src/drawer/messages.ts` (+`err.notInconsistent`),
> `src/drawer/payload-checks.ts` (+`assertDrawerStateCorrectedV1`/`isDrawerStateCorrectedV1`),
> `src/journal/day-end-events.ts` (+`appendDrawerStateCorrected`), `src/drawer/state.ts` (waive-pre-C semantics +
> `maxSessionSeq`), `src/drawer/service.ts` (`recoverState`, next-seq via `maxSessionSeq`), `src/day-end/report-service.ts`
> (none — but its `deriveDrawerState` call inherits the waived semantics; its tests must not break),
> `apps/till/server/routes/day-end.ts` (+`POST /api/drawer/recover`), `docs/CONTRACT.md` §7.17 (+event type, payload,
> service method, error code, version 1.33.0), `src/contract/types.ts` `CONTRACT_VERSION` 1.33.0,
> `tests/reports/drawer-state-recovery.test.ts`, `tests/checkout/till-server/day-end-routes.test.ts` (recover route cases +
> route-table pin), `tests/db/migrate.test.ts`. **Tests:** every D-827 case (duplicate seq low/high, older unpaired
> open, two unpaired opens, malformed seq) → after a manager `recoverState` the state reads `{open:false}` and a new
> open gets `maxSessionSeq+1` and journals normally; `recoverState` on a CONSISTENT register → 409 `not-inconsistent`,
> nothing appended; staff role → 403; non-manager at service → refusal; the corrective event carries the manager's
> `employee_id`, append-only (row count +1, no row changed); post-C contradiction → still inconsistent; replay
> (S-R2 pattern) survives the new event; route: 401/403/400 shapes, idempotent replay journals once. **§1:** covered by
> the U-D14 YES (D-1128). **Smoke:** the verifier replays a wedged register end to end: plant a double open (owner write,
> test-only), GET /api/drawer → 409 support message, manager POST /api/drawer/recover → 200, GET /api/drawer →
> `{open:false}`, open again → `sessionSeq` continues above the waived max, journal append-only.

---

## 6. Sequence, dependencies, concurrency

```
U-D0                                   ─► U-D1 + U-D1s (one integration), U-D3a, U-D10
U-D0, S-R1                             ─► U-D2
U-D2, U-D3a                            ─► U-D3b
U-D1 + U-D1s, U-D2, S-R1               ─► U-D4        (merges to main with or after U-D6, D-853)
U-D0, S-R4                             ─► U-D6
U-D0, S-R3                             ─► U-D5a
U-D4, U-D5a, U-D6                      ─► U-D5b
U-D3b, U-D5a, U-D5b, U-D6              ─► U-D7a1 ─► U-D7a2 ─► U-D7b
S-R1 (main)                            ─► U-D7b       (PLAN-fix-4, review: edge was missing)
U-D1 + U-D1s, U-D4 (all on main)       ─► S-R2        (built, in review on lane/dayend-sr2)
U-D7b, S-R2                            ─► U-D9
U-A7a, U-D4, U-D6 (main)               ─► U-D8 ─► U-D8b
U-D8, U-D7a1                           ─► U-D8c ─► U-D12   (cheaper read before the option is turned on)
7-A, 7-B, U-A7b, U-D5b, U-D7b, U-D8b   ─► U-D11 ══ one integration ══ U-D12 ◄─ U-A7c   (U-D12 flips requireDrawerSession on)
7-A = A, U-A6 semantics, U-A7b, U-D11  ─► U-D13
```
*(Redrawn as an edge list, review P3-2, 2026-11-01: the previous drawing showed S-R2 twice and its column bars had broken.)*
*(2026-11-01, review F-3:)* U-D6 gates U-D4's merge (D-853), U-D5b, U-D7a1 and U-D8; U-D5a feeds U-D5b and U-D7a1.
*(PLAN-fix-3, 2026-11-01:)* U-D7a1 now also owns `src/drawer/leg-arithmetic.ts` and the boundary widening (D-906); S-R2 can run now, beside the path (D-911). The path itself is unchanged.
*(PLAN-fix-4, 2026-11-01, D-937:)* on `main` now: U-D0, U-D1+U-D1s, U-D2, U-D3a, U-D3b, U-D4, U-D5a, U-D5b, U-D6, U-D10, S-R1, S-R3, S-R4 (RUN.md rows 43–56); in review on lanes: U-D7a1, U-D7a2, U-D8, S-R2. The remaining critical path is **U-D7a1 → U-D7a2 → U-D7b → U-D9** (≈ 1 380 lines), with U-D8 → U-D8b and U-D8c beside it; U-D11/U-D12/U-D13 stay NOT READY on asks 24/25.
**Critical path:** U-D0 (380) → U-D1 + U-D1s (280) → U-D4 (380, merged with U-D6) → U-D5b (350) → U-D7a1 (350) → U-D7a2 (300) → U-D7b (350) → U-D9 (380) ≈ **2 770 lines** (recounted 2026-11-01, review F-3; U-D5a, U-D6, U-D2 and U-D3a/b run beside it).
**Contract versions (PLAN-fix-2, 2026-11-01; numbered by the integrator, R-2):** U-D0 **1.25.0** (row 43, CONTRACT
§7.17) · U-A7a 1.26.0 (row 44) · U-D1 + U-D1s **1.27.0** (landing) · each later item-7 unit that changes the contract
(U-D4, U-D5b, U-D7b, U-D8, …) takes the next minor at its integration. CONTRACT §7.17's frozen `DrawerService`,
`DrawerDeps` and `DrawerStateView` do not change in any of them.
**Concurrency budget (D-695):** at most **3** item-7 coders at once (the machine also runs lane staff;
every coder runs PGlite suites, B-4). Wave 1: U-D0 + one coder on S-R1 + one on S-R3/S-R4. Wave 2: U-D1, U-D2, U-D3a.
Wave 3: U-D4, U-D3b, U-D6 (+ U-D10). Then serial along the critical path, with U-D8 slotted when U-A7a lands.
**Item 6 coordination:** item 6's U-T4 needs `lockCompanyCounter` (U-D2) and AC-Z.31 (U-D8); U-T3a needs U-D8 on `main`;
U-T12 needs U-D5a/U-D5b/U-D7b; U-T2 replaces U-D6's body. Item 6's foundation units (U-T0, U-T1 as `0013`, U-T2) do not touch
item 7's files and may run in parallel.

---

## 7. What waits on what

| Waits on | Units | State |
|---|---|---|
| **U-A7a** on `main` (service.ts writer #1) | U-D8 | building |
| **U-A7b** (till sign-in, bearer) | U-D11, U-D13 | planned |
| **U-A7c** (till sign-in UI) | U-D12 | planned |
| **U-A6** (manager sign-in semantics: role from the operator context) | U-D13 | planned |
| **7-B** answer (grant) | U-D11 (route bodies), GB wiring if B/C (+ U-A4a/U-A4b on `main`) | prepared, unanswered |
| **7-A** answer (routes) | U-D11, U-D12, U-D13 (A only) | prepared, unanswered |
| **Lane saft** U-D1s | U-D1's merge, so everything that writes a drawer event | to schedule (driver) |
| **Advisor** (S5-11…16, S5-32, S5-34…38, G-Z4, G-Z7, D-653's refund rounding) | nothing at build; GA; the Z stays provisional | open |
| **CI billing** (D-224) | every PG leg; AC-Z.21/35 race proof | open (human, S-3) |
| **Drawer-state recovery** (S-1 ask, Telegram msg 38) | U-D14 (designed, tech-lead 2026-12-01, D-1132) | **YES (D-1128)** |
| **Stored till DB** (new S-1, item 13) | the production meaning of Z numbering and grand totals (P-4); *(PLAN-fix-3, D-910)* item 13 precondition: count-attempt bookkeeping must be commit-ordered (a failed commit may otherwise leave a phantom attempt or lose attempts, U-D5b review L-2); *(review F-7)* item 13 precondition: D-852's drawer-state recovery ask (U-D14) is prepared **before** a stored till DB ships (BACKLOG "Owed to other items") | not asked |

---

## 8. AC → unit map (35 ACs, SPEC @ `f47919b`)

| AC | Unit | Note |
|---|---|---|
| Z.20 | U-D4 | P-1/P-2 fields; float deviation per `f47919b` D-720, P-7 |
| Z.21 | U-D4 (+ S-R1) | race PG17-unproven |
| Z.22 | U-D4, U-D9 | no table |
| Z.23 | U-D4 (open), U-D5b (count) | |
| Z.24 | U-D5b | P-1 `count-stale` + exit (D-748), P-11; TM-F8 residual `f47919b` D-719 |
| Z.25 | U-D5a (+ S-R3) | |
| Z.26 | U-D5b | |
| Z.27 | U-D5b | |
| Z.28 | U-D5b | P-1/P-11 attempt fields; `xReportsInSession` per `f47919b` D-719, ordered per P-2 |
| Z.29 | U-D5b | |
| Z.30 | U-D9 | `kr-day-end.ts` (moved, D-756) |
| Z.31 | U-D8 (checkout), U-D8b (apps), U-D8c (read cost) | P-3; default flips in U-D12 |
| Z.32 | U-D7b | |
| Z.33 | U-D7a1 | P-5 held-leg exclusion (D-747, settles D-735); A-8 withdrawn (D-746) |
| Z.34 | U-D7a1, U-D7b | P-9 empty period |
| Z.35 | U-D7b (+ S-R1) | PG17-unproven |
| Z.36 | U-D3b, U-D7a1 | P-8 cross-check (D-752) |
| Z.37 | U-D3b, U-D7a1, U-D7a2 | P-2 |
| Z.38 | U-D7a2 | |
| Z.39 | U-D7b | |
| Z.40 | U-D9 | detection only; finding set extended (D-933) |
| Z.41 | U-D7b | |
| Z.42 | U-D9 (+ S-R2) | |
| Z.43 | U-D0 (CONTRACT), U-D1 | |
| Z.44 | U-D1s (lane saft) | merge requirement |
| Z.45 | U-D10 | **PARTIAL** until docs-10 builds the CONTRACT table (D-856) |
| Z.46-V1 | U-D6, U-D7b | `f47919b` D-723 |
| Z.46-V2 | formula: U-D5a (pure, falsifiers 3–5); switch: **item 6 U-T12** | V2 refusal rule is item 6's switch (D-648); D-731 terms apply under V1 too (P-6) |
| Z.47-GA | U-D4, U-D5b, U-D7b | in-process; staff-role tests in each |
| Z.47-GB | **deferred, pending 7-B** (and U-A4 if B/C) | seam reserved |
| Z.48 | U-D12 | [B] |
| Z.49 | U-D12 | [B] |
| Z.50 | U-D11 | [B], P-12 |
| Z.51 | U-D13 | [B], `f47919b` D-721; deferred if 7-A ≠ A |
| Z.52 | U-D13 | [B] |
| Z.53 | U-D3b, U-D7a1 | |
| Z.54 | U-D8b (DTO/type scan, in-process), U-D11 (route table + `{ open }` only, [B]) | `f47919b` D-722, P-12; route half pending 7-A |

---

## 9. Phase verification (what "item 7 closed for build" will require, and what it may claim)

1. Every in-process unit: independent review, its script smoke run by the verifier, local PGlite gate. Marked
   **PG17-unproven** in RUN.md while D-224 lasts; re-run CI on `main` when billing returns.
2. The fixture day of HANDOFF §3 runs end to end in one test (`tests/reports/day-end-acceptance.test.ts`, owned by U-D9):
   open → sales/refund/training/void → X → count 104500 → reason → close → Z → `verifyZSequence` clean → KR2.2(a),
   KR2.2(b), KR2.1 printed. Its JSON is copied into SUMMARY.
3. Real-browser smoke (D-388) for U-D8, U-D11+U-D12 (one run), U-D13 — a curl pass is not a pass.
4. **Claims allowed:** "in-process, PGlite-proven; race proofs PG17-unproven; Z numbering, grand totals and carried-in
   legs hold within one process lifetime on the shipped till (in-memory DB, D-421)". **Never:** "since installation",
   "DB-protected", "statutory", or a race "proved" on PGlite.

---

## 10. Risks

| # | Risk | Mitigation |
|---|---|---|
| 1 | Three writers on `src/checkout/service.ts` (U-A7a, U-D8, item 6 U-T3a) | Strict order (D-695); U-D8 is ≈ 60 lines in that file. |
| 2 | U-D1 alone breaks `tests/export/contract.test.ts:97` | U-D1 + U-D1s in one integration; the driver schedules lane saft early. |
| 3 | Migration collision with item 6 | Item 7 `0012`, item 6 `0013`; renumber per R-2; never one migration across lanes. |
| 4 | A text `<` or `::bigint` on `nr` passes small fixtures | U-D2 helpers only; reviewers grep for `nr <`, `nr >`, `::bigint`; tests with 20/36-digit `nr`. |
| 5 | Lock held during period computation blocks company sales | Accepted at café volume (allocator's stated cost); U-D7b's test prints the hold time on the fixture day. |
| 6 | Payload v1 frozen before 7-B / TM-F8 settle | 7-B records reserved under every answer (D-658); GB needs no payload field; D-707 binding. A PM change that adds a field before U-D4 merges is cheap; after, it is a v2. |
| 7 | V1 blocks a Z on an all-lines-removed order (D-406) | Residual 2, stated; `err.openOrder` says "ryd"; item 6's line events remove it. |
| 8 | Count attempts lost on a service-instance restart (D-656, D-750) | Only a process restart reaches it on the shipped till, and that discards the journal too; one service instance per till process; P-11 states it; item 13 must write attempts as they happen. |
| 9 | Refund of a non-50-øre cash amount leaves a structural variance | D-653: stands; closer picks a reason; candidate S-5 for the advisor (unanswered). |
| 10 | Memory (B-4) | No `tests/core/` file; no `finalise.ts`/`correction.ts` edit; one PGlite per file. |
| 11 | `requireDrawerSession` flipped on before the till can open a drawer | Only U-D12 may flip it (D-670, D-711); reviewers check `boot.ts`. |
| 12 | A drawer that can never close (count-stale vs the cap) | D-748's stale exit; P-1's falsifiers in U-D5b. |
| 13 | Double report of held legs finalised between sessions | P-5 exclusion and its 3000 falsifier (D-747). |
| 14 | A register in `drawer-state-inconsistent` can never open, close or (with U-D8) take cash again: the journal is append-only | Accepted residual (D-852): reachable only by owner/superuser writes outside the app (O-4) or a bug; on the in-memory till a restart clears it; a recovery write path is U-D14, NOT READY pending a new S-1 ask |
| 15 | The U-D8 gate's drawer-event scan grows with the register's history (*measured 86–96 ms median on 365 sessions, PLAN-fix-4*; U-D8c owns the fix, D-932) | Timed in U-D8 on 365 sessions; a cheaper read before U-D12 flips the option if > 10 ms (D-854). Both numbers are an arbitrary first threshold (review F-2), revisited with a real measurement |
| 16 | `openDrawer` booted before U-D6 rolls back every open | U-D4 merges with or after U-D6 (D-853) |
| 17 | Pure copies (payment types, `nr` predicate) drift across checkout/drawer/journal/reports | Guard tests equate each copy to its source; a fourth copy triggers U-D15, a shared pure module under `src/contract/` (BACKLOG; D-907) |
