# PLAN: item 7, day-end reporting (drawer session, blind count, journalled X/Z, manager download)

**Author:** tech-lead, 2026-10-31 · **Branch:** `plan/day-end` (from `research/day-end` @ `0249f70`, which carries `main`
`b396214`, contract 1.23.0) · **Inputs:** `SPEC.md` (AC-Z.20…53, D-625…D-634, D-670…D-673), `RESEARCH.md` (D-650…D-654),
`DISCOVERY.md`, `HANDOFF.md`, the PM's amendment pass `spec/amend-items-6-7` @ `706d058` (D-718…D-724, AC-Z.54 new; under review), `.planning/z-report/SPEC.md` (AC-Z.1…19), `src/reports/*`; security-architect's
`S1-ASKS.md` (`security/s1-asks-items-6-7` @ `4f42a98`, D-667…D-669, **not yet answered**); item 6's draft PLAN
(`plan/open-tabs` worktree @ `59a41c0`: U-T0 `OpenOrdersRead`, U-T2, U-T4, U-T12, its §7 hand-offs).
**Decisions:** D-655…D-659, D-695…D-699, D-706…D-711 (D-708/D-709 added for `706d058`) (full text in `.planning/DECISIONS.md`).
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
| ACs testable | **PASS with `706d058` + §2** | 35 ACs (AC-Z.54 added, D-722). R-4/AC-Z.46 (D-723), AC-Z.51 (D-721) and TM-F8 (D-719) are fixed in the SPEC @ `706d058`. Still needed from this PLAN: AC-Z.28's attempt shape (a sale between count and confirm makes "values equal what the closer saw" unfalsifiable, D-657), clock-free session placement (D-659), and AC-Z.33's outside-session legs (D-708). §2 gives the text. |
| Out of scope stated | **PASS** | SPEC §4.2. |
| KR instrument named | **PASS** | SPEC §2.1; this PLAN names the module `src/reports/kr-day-end.ts` (U-D9). |
| Integration spikes | **PASS as scheduled** | Item 7 has no third-party service. Its integration risks are the checkout seam (U-D8, after U-A7a), the event CHECK collision with item 6 (U-D1 takes `0012`, item 6 `0013`), and lane saft's mapping rows (U-D1s). |
| S-1 routed | **PASS (routed, unanswered)** | 7-B (grant) and 7-A (routes) prepared by security-architect. Every unit that depends on an answer is **NOT READY** (§5). |

**Result:** the in-process units may be assigned once their per-unit DoR holds. Routes, UI and download may not.

---

## 2. SPEC amendments

The PM's amendment pass `spec/amend-items-6-7` @ `706d058` (D-718…D-724, under review) already carries R-4/AC-Z.46
(D-723), AC-Z.51 (D-721), the two 7-B records (D-719, D-720), TM-F8's residual (D-719) and the new **AC-Z.54** (D-722).
Where this PLAN relies on that text it cites `706d058`. The rest below are **this PLAN's** amendments. The PM applies
them to `SPEC.md`; until then this section governs build (D-698).

**A-1 · R-4 and AC-Z.46's open-orders read: by reference.** SPEC @ `706d058` §6.6 (D-723 amendment) and §9 R-4 state
D-652's rule and its two residuals, with item 6's object signature. U-D6 builds exactly that. No further text.

**A-2 · AC-Z.51 on the till server: by reference.** SPEC @ `706d058` §6.9 (D-721): manager-only read route on the till
server, role checked before any figure, `no-store`. It merges after U-A6's manager sign-in semantics are proven and
U-A7b is on `main`, and only if 7-A = A. Under B it waits for a later ask (D-697).

**A-3 · AC-Z.46 and AC-Z.47 variants: NOT decided here.** AC-Z.46: item 7 builds **V1** (D-631). The V2 switch is item
6's (its D-648 adopts D-673; item 6's U-T12 performs it). Item 7's payload v1 already carries `openOrders`,
`carriedInCashLegs[]` and `heldCashLegs[]`, and its expected-cash function already implements D-672's terms (U-D5), so
the switch is a predicate change plus wiring. AC-Z.47: the in-process service is built to **GA** with the GB seam
(§6.7's build rule). **The A/B/C choice is the human's answer to 7-B** (SPEC @ `706d058` D-724). Under B or C, GB needs
no payload v2: the link is the `authority.approved` event's `forEventId` (AUTH-DESIGN §4.2a).

**A-4 · Payload v1 additions beyond `706d058` (D-657, D-659).** Additive to AC-Z.20, AC-Z.24, AC-Z.28 and AC-Z.37; the
frozen shapes are in §3 (U-D0). `standardFloatMinor`/`floatDeviationMinor` and `xReportsInSession[]` are already the
SPEC's (D-719, D-720) and are not repeated here.
- AC-Z.20 `drawer.opened` gains `sessionSeq` (1-based per register) and `periodZNumber` (the Z that will close the
  period), both assigned under the lock (D-659).
- AC-Z.28: each `countAttempts[]` element gains `expectedMinor` and `throughNr` (D-657). Add to AC-Z.24: *"`confirmClose`
  recomputes the expected figure under the lock; if the register's highest `nr` moved since the last `submitCount` (a
  sale landed during the count), it is refused `count-stale` and the closer counts again."*
- AC-Z.28's `xReportsInSession[]` (D-719, "after this session's `drawer.opened` and before this `drawer.closed`, in
  journal order") is implemented clock-free: every X carries `drawerSessionId` (the session open at the X, or `null`),
  and the close lists the Xs with its `sessionId`, ordered by `xNumber`. That is the same set and order, because a
  session never straddles a Z (AC-Z.32) and `xNumber` is assigned under the lock.
- AC-Z.37: "`drawerSessions[]`: each session that opened or closed in the period" becomes "each session whose
  `drawer.opened.periodZNumber` equals this report's `periodZNumber`". Equivalent for the same reason; needs no clock (F13).
- `carriedInCashLegs[]` / `heldCashLegs[]` entries are `{ legEventId, saleEventId, amountMinor }` (D-672 needs the sale
  id to know whether a carried-in leg's sale was finalised in this session).

**A-5 · AC-Z.31's test scope (D-696).** Replace "Item 4's AC-1…AC-13 still pass in both settings, with their fixtures
opening a session when it is on" with: *"Item 4's existing suite passes unchanged with the setting off (the default). A
new test file proves the setting on: every item-4 finalise path that takes cash (AC-1 cash, AC-3 rounding, AC-4 the
D-424 rounding-only sale, AC-5 replay) succeeds with a session open and is refused `DRAWER_NOT_OPEN` without one, and
the card-manual path succeeds without one."* (Running the whole item-4 suite twice would breach the B-4 memory rule.)

**A-6 · TM-F8: settled by the SPEC @ `706d058` (D-719); binding note (D-707).** The X is not hidden; the bypass is
recorded, not prevented. Binding on build: no payload, function or route returns a field equal to an open session's
expected cash before a count, and the X carries no `expectedMinor`.

**A-7 · What the shipped till can prove (RESEARCH finding 1).** Add to SPEC §2.1: *"On the shipped till the database
is in-memory (D-421). Z numbering, grand totals, 'since the previous Z' and carried-in legs hold within one process
lifetime and are proven by in-process tests only. No artefact may say 'since installation'."*

**A-8 · D-718's V2 reading, settled (D-708, D-709).** The PM's reading of D-672 (SPEC @ `706d058`, D-718) is
**correct as arithmetic**: a cash leg taken while no drawer session is open, on an order still open when the next drawer
opens, is in that open's `carriedInCashLegs[]`, and when the order is finalised in that session the formula subtracts it
again, so it contributes **0** to that session's expected cash. D-653's sentence ("counted in the finalising session")
therefore holds only while the reader exposes no legs (item 4's interim). Two corrections:
1. **The leg terms do not depend on the Z variant (D-709).** Drawer sessions close with orders still open under V1 as
   well as V2, so U-D4/U-D5 fill the snapshots from whatever the open-orders reader returns. Under item 4's interim they
   are always empty; once item 6's reader is wired they apply, whichever Z rule is in force.
2. **That leg would otherwise disappear from every figure, so `cashOutsideSessionsMinor` counts it (D-708).** Replace
   in AC-Z.33 "the signed AC-Z.25 cash sum over the period's included transactions whose `nr` falls in **no**
   session's `(openedAfterNr, closedThroughNr]`" with: *"…falls in no session's `(openedAfterNr, closedThroughNr]`,
   **plus** Σ `amountMinor` of every cash leg in the `carriedInCashLegs[]` of a session in the period that is not in
   the `heldCashLegs[]` of the register's previous session (`sessionSeq − 1`), or of any session if it is the first
   (the leg was taken while no session was open)."* With `requireDrawerSession` on, AC-Z.31 refuses such a leg and the
   term is 0. No payload field changes. Added falsifier (item 6's U-T12 runs it): setting off, a 50,00 cash leg taken
   with no session open, drawer opened, order finalised for 30,00 more → session variance 0 on a correct count of float
   + 30,00, and the Z's `cashOutsideSessionsMinor` = 5000.

---

## 3. Unit 0 · U-D0, the contract stub (READY now)

**spec-ref:** AC-Z.20, 24, 28, 31 (option only), 33, 34, 36–38, 43 (names), 46 (read shape); D-650…D-655, D-657…D-659.
**Size:** ≈ 380 (≈ 260 code, ≈ 120 CONTRACT text). **Owner:** one coder. **Owned files:** `src/drawer/types.ts` (new,
pure), `src/drawer/open-orders-interim.ts` (new: signature only, throws `not implemented`), `src/drawer/service.ts`
(new: factory and method signatures that throw), `src/reports/period-types.ts` (new, pure), `src/reports/day-end.ts`
(new: signatures that throw), `docs/CONTRACT.md` (new section **§7.x Day-end events, UNNUMBERED PENDING R-2**: the four
payload v1 schemas, SPEC §8's source table updated for A-4, the `requireDrawerSession`/`standardFloatMinor` host
options, the D-653 limit, A-7's statement), `tests/drawer/contract.typecheck.ts` (type-level: item 6's
`OpenOrdersRead` shape assigns to `OpenOrdersView`, written against a local copy until item 6's U-T0 lands).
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
export interface CashLegRef { readonly legEventId: string; readonly saleEventId: string; readonly amountMinor: MinorText } // D-672, A-4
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
}
export interface DrawerClosedV1 {
  readonly schemaVersion: 1;
  readonly sessionId: string; readonly cashRegisterId: string;
  readonly floatMinor: MinorText;             // = the open's
  readonly countedMinor: MinorText; readonly denominations: readonly DenominationCount[] | null;
  readonly expectedMinor: MinorText; readonly varianceMinor: SignedMinorText;
  readonly reasonCode: VarianceReasonCode | null;
  readonly closedThroughNr: NrText | null;
  readonly countAttempts: readonly CountAttemptV1[];   // 1..20, submission order; last = confirmed (D-671)
  readonly heldCashLegs: readonly CashLegRef[];        // [] under item 4 / V1
  readonly xReportsInSession: readonly string[];       // report.x_generated with drawerSessionId = sessionId, by xNumber (D-719, A-4)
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
export type SerialRunner = <T>(fn: () => Promise<T>) => Promise<T>;

// ── src/drawer/open-orders-interim.ts ── body in U-D6
export function listOpenOrders(db: Db, q: RegisterQuery): Promise<OpenOrdersView>;   // item 4 interim (D-652); writes nothing

// ── src/drawer/service.ts ── bodies in U-D4 / U-D5
export type DrawerErrorCode = 'invalid-input' | 'drawer-already-open' | 'drawer-not-open' | 'not-a-cash-amount'
  | 'invalid-denomination' | 'denomination-sum-mismatch' | 'count-required' | 'count-attempts-exhausted' | 'count-stale'
  | 'reason-required' | 'reason-not-applicable' | 'drawer-state-inconsistent';
export class DrawerError extends Error { readonly code: DrawerErrorCode; readonly messageDa: string }  // §5.1 strings
export interface DrawerDeps {
  readonly db: DbDriver; readonly sessions: OperatorSessionRegistry; readonly locationId: string;
  readonly clock: () => Date; readonly newId?: () => string;
  readonly standardFloatMinor: MinorUnits | null;          // host option, machine-only (AC-Z.54); multiple of 50, validated at construction (D-709)
  readonly openOrders?: OpenOrdersReader;                  // default listOpenOrders (interim)
  readonly serial?: SerialRunner;                          // shared with the checkout service at till boot (D-699)
}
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

// ── src/reports/day-end.ts ── bodies in U-D7a / U-D7b
export type DayEndReportErrorCode = 'invalid-input' | 'drawer-open' | 'open-order' | 'active-order' /* reserved, V2 */;
export class DayEndReportError extends Error { readonly code: DayEndReportErrorCode; readonly messageDa: string }
export interface ReportServiceDeps { readonly db: DbDriver; readonly sessions: OperatorSessionRegistry; readonly locationId: string;
  readonly clock: () => Date; readonly newId?: () => string; readonly openOrders?: OpenOrdersReader; readonly serial?: SerialRunner }
export interface ReportService {
  generateX(operator: OperatorContext): Promise<{ eventId: string; payload: XReportV1 }>;
  /** Input object is strict; 7-B = B/C adds `grant`. */
  generateZ(operator: OperatorContext, input?: Record<string, never>): Promise<{ eventId: string; payload: ZReportV1 }>;
}
export function createReportService(deps: ReportServiceDeps): ReportService;
/** Pure read inside the caller's (locked) transaction; U-D7a. */
export function computePeriodReport(tx: Db, q: RegisterQuery & { readonly openOrders: OpenOrdersView; readonly openSessionId: string | null }):
  Promise<Omit<ReportPayloadCommonV1, 'schemaVersion' | 'contentVersion' | 'provisional'>>;

// ── checkout (U-D8; shape frozen here, written there) ──
//   CheckoutDeps gains `readonly requireDrawerSession?: boolean` (default false) and `readonly serial?: SerialRunner`.
//   CheckoutErrorCode gains 'DRAWER_NOT_OPEN' (messageDa 'Åbn kassen før kontant betaling.'); ApiErrorDto.code gains it.
//   No route, IPC, UI or CLI reads or writes requireDrawerSession or standardFloatMinor (AC-Z.54, D-722; 7-A condition 4).
//   standardFloatMinor sits on DrawerDeps, not CheckoutDeps (the drawer service is its only reader); boot.ts sets both
//   options side by side, which is the SPEC's "beside requireDrawerSession" (706d058 D-720; D-709).
```

**Rules every unit inherits.** Every write method: (1) `attributionFrom(sessions, operator, { companyId, cashRegisterId })`
first (AUTH-DESIGN §3; employee id from it, never from input); (2) inside `serial` if given; (3) one READ COMMITTED
transaction that calls `lockCompanyCounter` first, then reads state, refuses, computes and appends (D-650);
(4) `append` with `schemaVersion: 1`, `saftEventType` = the type name, `saftPredefinedBasicId: null`, and a strict v1
payload assert run on the built payload before append (unknown key, missing key, number-for-text refused); (5) no
13xxx literal anywhere in `src/drawer/**` or `src/reports/**` (AC-Z.44). Every `nr` comparison uses U-D2's helpers.
Tests: `tests/drawer/` or `tests/reports/`, one PGlite per file, closed in `afterAll`, never `tests/core/` (B-4, D-435).

**Tests:** typecheck file + `tests/drawer/contract.test.ts` (constants: six reason codes, eleven denominations, 20).
**DoR:** none beyond this PLAN's review. **§1 check:** none (types). **Verifier smoke:** `npm run typecheck` and the
CONTRACT §7.x table read against SPEC §8 + A-4 row by row.

---

## 4. Spikes (test-only; prototypes live in the test file and are promoted by the named unit)

| Spike | Size | File | Pass criteria (RESEARCH §2) | Blocks | May start |
|---|---|---|---|---|---|
| **S-R1** period boundary under concurrency | 1 day, ≈ 350 | `tests/reports/spike-r1-period-lock.test.ts` | RESEARCH R-1 criteria 1–5. Stand-in events use `report.x_generated`/`report.z_generated` (already in the CHECK); the double-open race uses a stand-in on the same lock. Negative control (lock removed → a miss) on PG. | U-D2, U-D7b, U-D4 (AC-Z.21) | now |
| **S-R2** replay of the four types | 0.5 day, ≈ 220 | `tests/reports/spike-r2-replay.test.ts` | RESEARCH R-2 criteria, with A-4's shapes: state by `sessionSeq`, a planted clock regression still derives correctly; `TRANSACTION_BEARING_EVENT_TYPES` untouched. | U-D9 | after U-D1+U-D1s (needs the CHECK) |
| **S-R3** expected cash over checkout fixtures | 0.5 day, ≈ 200 | `tests/reports/spike-r3-expected-cash.test.ts` | RESEARCH R-3: fixture day → 106500; refund as CASH 3249 → structural variance ≤ 49 øre; CASH 3200 + CASH_ROUNDING 49 → 0 reachable; card refunded in cash lowers expected; `CASH` is the only drawer pointer. | U-D5 | now |
| **S-R4** open orders under item 4 | 0.5 day, ≈ 200 | `tests/reports/spike-r4-open-orders.test.ts` | RESEARCH R-4 criteria 1–5 with A-1's two residuals asserted. | U-D6 | now |

**Outcome reporting:** S-R1 criteria 2–4 and every PG leg are **PG17-unproven** while D-224 lasts. A PGlite pass is
reported as "serialised by construction", never as a race proof. A spike that fails sends its dependents back to plan.

---

## 5. Build units

Sizes are diff lines including tests. READY = may be assigned once the named predecessors are on `main`.

### U-D1 · migration `0012` + `EVENT_TYPES` (≈ 220) — READY after U-D0
**spec-ref:** AC-Z.43. **Files:** `db/migrations/0012_drawer_event_types.sql` (drop both CHECK names as `0010:100-121`,
re-add with 16 types; no table, no grants block, no `PRIVILEGE_MATRIX` row), `src/contract/types.ts` (`EVENT_TYPES` 14 →
16; **not** `TRANSACTION_BEARING_EVENT_TYPES`, not `SAFT_PREDEFINED_BASIC_ID`), the F16 pins
(`tests/db/employee-credential.test.ts:289-291` → 16, `tests/db/migrate.test.ts:285` → 12 and `:404-412`,
`tests/compliance/field-contract.test.ts:512-536`), docs lists (`docs/CONTRACT.md:759-768`, `docs/ERD.md:110`,
`docs/COMPLIANCE-MAP.md:37`, `docs/SAFT-SUFFICIENCY.md:456`). **Number:** `0012` today; the integrator renumbers per R-2
(`0010:9-17` checklist) if another lane lands a migration first. Item 6 is `0013` and rebases onto 16 types.
**Merge requirement:** `tests/export/contract.test.ts:97` pins the mapping keys equal to `EVENT_TYPES`, so **U-D1 merges
only together with U-D1s** (one integration). **Tests:** a drawer event inserts; a seventeenth name is refused.
**§1:** none. **Smoke:** apply all migrations to a fresh PGlite and print the CHECK definition.

### U-D1s · lane saft: two `basics` rows + mapping entries (≈ 60) — owner **lane saft**, built on U-D1's branch
**spec-ref:** AC-Z.44, D-630. **Files:** `src/export/mapping-defaults.ts` (one entry per drawer type, `pendingAdvisor`,
each on its **own** `basics` row; `predefinedBasicID` **chosen by lane saft**, default `13999`), the export read path
(`src/export/assemble.ts`: include both types; they must not fall to `S5_MAPPING`, `:852-855`), `tests/export/*`.
Item 7 writes **no** 1xxxx value. **DoR:** U-D1's branch exists; the driver schedules lane saft. **Smoke:** an export
over a fixture day with both events shows two distinct `basics` rows and no `S5_MAPPING` gap for them.

### U-D2 · `lockCompanyCounter` + `nr` range helpers (≈ 180) — READY after U-D0 and S-R1 PASS (PGlite leg)
**spec-ref:** D-650, D-654, AC-Z.34/35 (mechanism). **Files:** `src/numbering/counter-allocator.ts` (new export; the
allocator's `SELECT … FOR UPDATE` and lazy `INSERT … ON CONFLICT DO NOTHING`, no increment, no transaction of its own,
no advisory lock), `src/journal/repository.ts` (exports beside `ORDER_BY_NR`), `tests/numbering/lock-company-counter.test.ts`,
`tests/journal/nr-range.test.ts`.
```ts
export function lockCompanyCounter(tx: Db, companyId: string): Promise<void>;
/** `(char_length(col), col COLLATE "C") > / <= (char_length($n), $n COLLATE "C")`; a null bound is omitted. */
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

### U-D3b · `nr`-range scope + sellers, empPayments, artGroups, VAT reconciliation (≈ 330) — READY after U-D2, U-D3a
**spec-ref:** AC-Z.36, AC-Z.37 (`sellers[]`, `empPayments[]`, `artGroups[]`), AC-Z.53, D-654. **Files:**
`src/reports/period-query.ts` (scope gains `{ kind: 'nr-range'; fromNrExclusive: NrText | null; throughNr: NrText | null }`
via `nrRangeSql`; new queries `SELLERS` on `journal_transaction.emp_id`, `EMP_PAYMENTS` on `transaction_payment.emp_id`,
`ART_GROUPS` on `transaction_line.art_group_id` with a `null` bucket; `vatReconciliation` = AC-Z.5's differences, recorded
not thrown), `tests/reports/period-query-range.test.ts`. **No projection cross-check for ranges** (D-654).
**Tests:** a whole-day range equals the per-date core's figures and `proj_register_day_totals.transaction_count` (AC-Z.53);
a planted line/header mismatch gives `diffExclMinor ≠ 0` and does not throw; every return lands in `artGroupId: null`
(F25, G-Z5); a range bounded by 20-digit `nr` values. **§1:** none. **Smoke:** print the range figures for the fixture day
as JSON; the verifier checks them by hand against SPEC AC-Z.25's fixture.

### U-D4 · drawer state + open (≈ 380) — READY after U-D1+U-D1s, U-D2, S-R1 PASS
**spec-ref:** AC-Z.20, 21, 22, 23 (open half); D-650, D-658, D-659. **Files:** `src/drawer/events.ts` (builders + strict
asserts for `DrawerOpenedV1` and `DrawerClosedV1`), `src/drawer/state.ts` (derive: latest `drawer.opened` by `sessionSeq`;
open iff no `drawer.closed` with its `sessionId`; more than one unpaired open → `drawer-state-inconsistent`; never by
`occurred_at`), `src/drawer/cash-amount.ts` (multiple-of-50, denominations, sum check), `src/drawer/service.ts`
(`createDrawerService`, `state`, `openDrawer`, `isDrawerSessionOpen`), `tests/drawer/open.test.ts`.
**Behaviour:** under the lock: refuse if open; `sessionSeq` = last + 1; `periodZNumber` = last `zNumber` + 1 (by
`zNumber`, not time); `openedAfterNr` by `NR_DESC`; `carriedInCashLegs` = CASH legs of `openOrders(...).orders[].legs`
(empty under the interim; the leg terms apply whenever the reader returns legs, D-709); `standardFloatMinor` frozen as read
at the open and `floatDeviationMinor` from it, never a refusal (706d058 D-720; falsifier: standard 1 000,00, float 800,00 → −20000). **Tests:** AC-Z.20…23 falsifiers; a staff-role
operator may open (AC-Z.47-GA); an ended operator context is refused; a double open (PGlite queue; PG leg PG17-unproven).
**§1:** none (implements AUTH-DESIGN §3 attribution; no surface). **Smoke:** a script opens a drawer on an in-memory
PGlite and prints the `journal_event` row; the verifier checks `employee_id`, `saft_event_type` and every key.

### U-D5 · blind count, expected cash, variance, close, KR2.2(a) (≈ 400) — READY after U-D4, S-R3 PASS
**spec-ref:** AC-Z.23 (count half), 24–30, AC-Z.47-GA (close); D-656, D-657, D-671, D-672, D-653. **Files:**
`src/drawer/expected-cash.ts` (SQL: signed CASH sum over included transactions of the register in `(after, through]` via
`nrRangeSql`, `CASH_ROUNDING` excluded, sign by `amnt_tp`; plus the pure D-672 function
`expectedWithLegs(base, float, carriedIn, held, finalisedInSession)`), `src/drawer/service.ts` (`submitCount`,
`confirmClose`; attempts held in the service's memory per `sessionId`, D-656), `src/reports/kr-day-end.ts`
(`unexplainedVarianceMinor` and the beside-figures of SPEC §2.1 KR2.2(a), incl. 706d058's two: closes with a non-empty
`xReportsInSession[]` and Σ |`floatDeviationMinor`|), `tests/drawer/count-close.test.ts`,
`tests/drawer/expected-cash-legs.test.ts` (pure, D-672 falsifier 3 with synthetic legs).
**Behaviour:** `submitCount` (under the lock) computes expected at the current `throughNr` and returns it only after the
count; the 21st attempt is refused. `confirmClose` re-computes under the lock and refuses `count-stale` if `throughNr`
moved (D-657); reason rules per AC-Z.27; `heldCashLegs` from the reader; `xReportsInSession` = ids of `report.x_generated`
events of the register whose payload `drawerSessionId` = this session. **No function returns expected cash for an open
session before a count** (AC-Z.24, A-6). **Tests:** fixture day = 106500 and −2000 (and the three wrong values named in
AC-Z.25 are not produced); count 104500, re-count 106500, confirm → both attempts journalled; a non-zero close without a
reason writes nothing; AC-Z.30's two results; a cash sale between count and confirm → `count-stale`; a raw-inserted
`report.x_generated` with this `drawerSessionId` appears in `xReportsInSession`. **§1:** none. **Smoke:** script runs the
fixture day end to end and prints the `drawer.closed` payload; verifier checks the numbers against AC-Z.25/26/28.

### U-D6 · interim `listOpenOrders` (≈ 220) — READY after U-D0, S-R4 PASS (parallel with U-D2…U-D5)
**spec-ref:** AC-Z.46-V1 (the read), A-1, D-652, D-655. **Files:** `src/drawer/open-orders-interim.ts` (body),
`tests/drawer/open-orders-interim.test.ts`. **Behaviour:** A-1's rule; returns `OpenOrdersView` with at most one order
(`active: true`, `legs: []`, `openValueMinor` = Σ added line amounts, an over-statement after removals because D-406
journals none — used only for the V1 refusal text, never in a payload under V1). **Item 6 hand-off:** U-T2 replaces the
body or re-points the default reader to `src/checkout/open-orders.ts`; these tests stay green or are retired with a note.
**§1:** none. **Smoke:** script: add a line, read (1 open); clear, read (0); print both.

### U-D7a · period report computation (≈ 400) — READY after U-D3b, U-D5, U-D6
**spec-ref:** AC-Z.33, 34, 36, 37, 38, 53; D-629, D-659, D-706, D-710. **Files:** `src/reports/period.ts`
(`computePeriodReport`), `src/reports/grand-totals.ts`, `src/reports/report-events.ts` (builders + strict asserts for
`XReportV1`/`ZReportV1`), `tests/reports/period-report.test.ts`. **Behaviour (inside the caller's locked tx):** `lastZ` by
max `zNumber` of the register's `report.z_generated`; `throughNr` by `NR_DESC`; figures from U-D3b's range scope;
`transDates[]`; `drawerSessions[]` = sessions with `periodZNumber` match; `openingFloatMinor` = lowest `sessionSeq`'s
float; `openCashBoxCount` = their count; `cashOutsideSessionsMinor` over `nr` in no session range (the open session's
range is `(openedAfterNr, throughNr]` on an X) plus outside-session carried-in legs (A-8, D-708); `grandTotals` = previous Z's + this period (first Z from the register's
first transaction), `grandTotalCheck` recomputes from the whole journal `nr ≤ throughNr` and never refuses (D-710);
`openOrders` from the given view (zero under V1); an empty period is legal (D-706). **Tests:** AC-Z.34's three cases;
AC-Z.36/37 against direct SQL recomputation in the test; AC-Z.38 monotone and a planted mismatch → `ok: false` and the
Z still computes; AC-Z.33 legacy day (no sessions) ≠ 0; AC-Z.53. **§1:** none. **Smoke:** script prints a period payload
for the fixture day; verifier checks five figures by hand.

### U-D7b · `generateX` / `generateZ` writers (≈ 350) — READY after U-D7a, S-R1 PASS
**spec-ref:** AC-Z.32, 35, 39, 41, 46-V1 (refusal), 47-GA (Z); D-650. **Files:** `src/reports/day-end.ts`
(`createReportService`), `tests/reports/generate-xz.test.ts`, `tests/reports/generate-z-race.test.ts` (PG leg via
`it.runIf(DATABASE_URL)`, S-R1's design promoted). **Behaviour:** attribution → serial → tx → lock → Z: refuse
`drawer-open` (AC-Z.32), then `open-order` if `openOrders.count > 0` (V1), then compute and append with
`zNumber = last + 1`; X: never refuses on drawer or orders, `xNumber` = Xs with this `periodZNumber` + 1,
`drawerSessionId` = the open session or null, moves nothing (AC-Z.39). **Tests:** falsifiers of AC-Z.32/39/41/46-V1;
a staff-role operator may run a Z (GA); race (PG17-unproven); a sale after the Z lands in the next period.
**§1:** none in-process. **Smoke:** script: open, sell, X, close, Z, sell, X; print the four events in journal order with
`employee_id`; verifier checks AC-Z.48's event sequence in-process.

### U-D8 · AC-Z.31 cash gate in the checkout service (≈ 180) — **NOT READY until U-A7a is on `main`**; then after U-D4
**spec-ref:** AC-Z.31, AC-Z.54 (type half), D-651, D-670, D-696, D-699. **Files:** `src/checkout/service.ts` (deps `requireDrawerSession?:
boolean` default false, `serial?: SerialRunner`; inside the order's `serial()` and **before** `finaliseSale` and any
number, a cash tender with the option on and `isDrawerSessionOpen` false → `CheckoutError('DRAWER_NOT_OPEN')`),
`src/checkout/errors.ts`, `apps/till/shared/api.ts` (`ApiErrorDto.code` member), `apps/till/server` status map (409),
`apps/till/server/boot.ts` (passes `requireDrawerSession: false` and one shared `SerialRunner` to checkout; no route,
D-421 unchanged), `docs/CONTRACT.md` ("Changed in" paragraph, UNNUMBERED PENDING R-2), `tests/checkout/drawer-gate.test.ts`
(A-5 scope), `tests/checkout/till-server/drawer-settings-surface.test.ts` (AC-Z.54's type half: no request/response DTO in
`apps/till/shared/api.ts` and no route handler names `requireDrawerSession` or `standardFloat`). **Third writer of `service.ts`:** U-A7a → U-D8 → item 6's U-T3a (D-695). **Tests:** A-5; with the option off,
the existing item-4 suite passes untouched. **§1:** the till API gains an error code, not a route; dedicated
`code-reviewer` pass because it edits item 4's shipped finalise path (contract-level, D-670). **Smoke:** boot the till
server (option off) in a real browser, sell 45,00 cash — unchanged; then a test-only boot with the option on and no
session → the Danish `err.cashNeedsDrawer` renders (D-388).

### U-D9 · `verifyZSequence`, replay proof, KR2.1 instrument (≈ 300) — READY after U-D7b, S-R2 PASS
**spec-ref:** AC-Z.40, 42; KR2.1; D-629. **Files:** `src/reports/verify-z.ts` (`verifyZSequence(db, companyId,
cashRegisterId)` → findings `z-number-gap | z-period-gap | grand-total-mismatch`), `src/reports/kr-day-end.ts` (KR2.1
counts + contiguity), `tests/reports/verify-z.test.ts`, `tests/reports/replay-day-end.test.ts` (S-R2 promoted).
**Tests:** delete Z #2 of three (as superuser on PGlite) → both gap findings; planted `grandTotalCheck.ok = false` →
finding; replay deep-equal of state, numbering, findings and recomputed figures. **Stated:** detection only on a PGlite
till (unsigned events, O-4 qualifiers). **§1:** none. **Smoke:** script prints `verifyZSequence` before and after a
deletion.

### U-D10 · `eventReport` source-map test (≈ 180) — READY after U-D0
**spec-ref:** AC-Z.45, SPEC §8. **Files:** `tests/reports/event-report-source-map.test.ts` (unzips the vendored
`tools/authority/saf-t.zip` in memory, walks `eventReport`'s mandatory elements, compares with the CONTRACT §7.x table);
`docs/CONTRACT.md` table fixes only. **Tests:** a missing row fails; a row for an element the XSD lacks fails.
**§1:** none. **Smoke:** the verifier removes one row locally and sees the test fail.

### U-D11 · till server routes: drawer, X, Z, reads (≈ 400) — **NOT READY: 7-A, 7-B, U-A7b on `main`, U-D5, U-D7b, U-D8**
**spec-ref:** AC-Z.50, AC-Z.54 (route half), AC-Z.48/49 (server half). **Provisional route set (frozen at assignment from the 7-A answer):**
`POST /api/drawer/open`, `POST /api/drawer/count`, `POST /api/drawer/close`, `POST /api/reports/x`, `POST /api/reports/z`,
`GET /api/drawer` (state, no amounts beyond the float), `GET /api/reports/:eventId`. **Binding (7-A conditions 1–7):**
behind the bearer resolve; strict bodies — no `employeeId`, `expectedMinor`, `throughNr`, register or `grant` (unless 7-B
= B/C, then shape 1 manager tile + PIN through `verifyEmployeePin` and the U-A2c throttle); route-table test pins the
list and still no correction/refund/void/discount route (D-107); only `/api/drawer/count`'s response carries expected or
variance; no route touches `requireDrawerSession`/`standardFloatMinor` (AC-Z.54's route half: the route-table test asserts it); idempotency fingerprint includes the token
digest. **Security:** `security-architect` design review of the frozen route list before assignment; dedicated
`code-reviewer` pass. **§1:** this unit **is** the 7-A widening; nothing merges without the answer. **Smoke:** curl is
not enough (D-388); covered by U-D12's real-browser run.

### U-D12 · till web UI: open, X, close day, Z; flip `requireDrawerSession` on (≈ 400, frontend-engineer) — **NOT READY: U-D11, U-A7c**
**spec-ref:** AC-Z.48, 49, SPEC §5.1 strings incl. `z.floatDeviation` (706d058 D-720), D-670, D-711. **Files:** `apps/till/web/src/day-end/*`, `copy.ts` strings,
the in-browser fake, e2e cases (one per §5.1 `err.*` trigger + AC-Z.48's day), `apps/till/server/boot.ts`
(`requireDrawerSession: true` — allowed only in this unit's integration or later, D-670). **Binding:** the count screen
renders no expected figure (verifier inspects the DOM and the network log); Danish only; provisional banner on X and Z.
**§1:** under 7-A. **Smoke:** the verifier runs AC-Z.48 in a real browser and reads the journal for the four events and
their employee; AC-Z.49's refusals render in Danish with nothing journalled. Note: `apps/till/web` tests are not in CI.

### U-D13 · manager download route (≈ 180) — **NOT READY: 7-A = A, U-A6's manager sign-in semantics proven, U-A7b on `main`, U-D11's route plumbing**
**spec-ref:** AC-Z.51 (SPEC @ `706d058`, D-721), AC-Z.52. **Files:** `apps/till/server` (one `GET` handler: role check from the
resolved `OperatorContext` before any query; `formatZDaySummary`/`formatZRangeSummary`; CSV headers; `no-store`), the
AC-Z.16 import scan extended to the handler module (refuses `fetch`, `XMLHttpRequest`, `WebSocket`, SMTP and HTTP
clients). **§1:** under 7-A; dedicated `code-reviewer` pass. **Smoke:** real browser: a manager downloads, the bytes equal
the in-process string (`cmp`); a staff token gets 403; no token 401.

---

## 6. Sequence, dependencies, concurrency

```
U-D0 ──┬─► U-D1 ──(+ U-D1s, lane saft; one integration)──┬─► S-R2 ──────────────────────────────┐
       │                                                  │                                       │
S-R1 ──┼─► U-D2 ──► U-D3b ◄── U-D3a ◄── U-D0              └─► U-D4 ──► U-D5 ──┐                   │
S-R3 ──┼──────────────────────────────────────────────────────────────┘ (S-R3)│                   │
S-R4 ──┼─► U-D6 ───────────────────────────────────────────────────────────────┼─► U-D7a ─► U-D7b ─┴─► U-D9
       └─► U-D10                                                    U-D3b ─────┘
[main: U-A7a] + U-D4 ──► U-D8
[7-A, 7-B, U-A7b] + U-D5 + U-D7b + U-D8 ──► U-D11 ──► [U-A7c] ──► U-D12 (flips requireDrawerSession on)
[7-A = A, U-A6 semantics, U-A7b] + U-D11 ──► U-D13
```
**Critical path:** U-D0 → U-D1(+U-D1s) → U-D4 → U-D5 → U-D7a → U-D7b → U-D9 (≈ 2 250 lines). U-D2 and U-D3a/b run beside it.
**Concurrency budget (D-695):** at most **3** item-7 coders at once (the machine also runs lane staff;
every coder runs PGlite suites, B-4). Wave 1: U-D0 + one coder on S-R1 + one on S-R3/S-R4. Wave 2: U-D1, U-D2, U-D3a.
Wave 3: U-D4, U-D3b, U-D6 (+ U-D10). Then serial along the critical path, with U-D8 slotted when U-A7a lands.
**Item 6 coordination:** item 6's U-T4 needs `lockCompanyCounter` (U-D2) and AC-Z.31 (U-D8); U-T3a needs U-D8 on `main`;
U-T12 needs U-D5/U-D7b; U-T2 replaces U-D6's body. Item 6's foundation units (U-T0, U-T1 as `0013`, U-T2) do not touch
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
| **Stored till DB** (new S-1, item 13) | the production meaning of Z numbering and grand totals (A-7) | not asked |

---

## 8. AC → unit map (35 ACs, SPEC @ `706d058`)

| AC | Unit | Note |
|---|---|---|
| Z.20 | U-D4 | A-4 fields; float deviation per `706d058` |
| Z.21 | U-D4 (+ S-R1) | race PG17-unproven |
| Z.22 | U-D4, U-D9 | no table |
| Z.23 | U-D4 (open), U-D5 (count) | |
| Z.24 | U-D5 | + `count-stale` (A-4), A-6 |
| Z.25 | U-D5 (+ S-R3) | |
| Z.26 | U-D5 | |
| Z.27 | U-D5 | |
| Z.28 | U-D5 | A-4 attempt fields; `xReportsInSession` per `706d058` |
| Z.29 | U-D5 | |
| Z.30 | U-D5 | `kr-day-end.ts` |
| Z.31 | U-D8 | A-5; default flips in U-D12 |
| Z.32 | U-D7b | |
| Z.33 | U-D7a | A-8 leg term (D-708) |
| Z.34 | U-D7a, U-D7b | |
| Z.35 | U-D7b (+ S-R1) | PG17-unproven |
| Z.36 | U-D3b, U-D7a | |
| Z.37 | U-D3b, U-D7a | A-4 |
| Z.38 | U-D7a | |
| Z.39 | U-D7b | |
| Z.40 | U-D9 | detection only |
| Z.41 | U-D7b | |
| Z.42 | U-D9 (+ S-R2) | |
| Z.43 | U-D0 (CONTRACT), U-D1 | |
| Z.44 | U-D1s (lane saft) | merge requirement |
| Z.45 | U-D10 | |
| Z.46-V1 | U-D6, U-D7b | A-1 |
| Z.46-V2 | **deferred to item 6 U-T12** | V2 is item 6's switch (D-648); payload and D-672 math are ready here |
| Z.47-GA | U-D4, U-D5, U-D7b | in-process |
| Z.47-GB | **deferred, pending 7-B** (and U-A4 if B/C) | seam reserved |
| Z.48 | U-D12 | [B] |
| Z.49 | U-D12 | [B] |
| Z.50 | U-D11 | [B] |
| Z.51 | U-D13 | [B], `706d058` D-721; deferred if 7-A ≠ A |
| Z.52 | U-D13 | [B] |
| Z.53 | U-D3b, U-D7a | |
| Z.54 | U-D8 (DTO/type scan, in-process), U-D11 (route table, [B]) | new at `706d058` (D-722); route half pending 7-A |

---

## 9. Phase verification (what "item 7 closed for build" will require, and what it may claim)

1. Every in-process unit: independent review, its script smoke run by the verifier, local PGlite gate. Marked
   **PG17-unproven** in RUN.md while D-224 lasts; re-run CI on `main` when billing returns.
2. The fixture day of HANDOFF §3 runs end to end in one test (`tests/reports/day-end-acceptance.test.ts`, owned by U-D9):
   open → sales/refund/training/void → X → count 104500 → reason → close → Z → `verifyZSequence` clean → KR2.2(a),
   KR2.2(b), KR2.1 printed. Its JSON is copied into SUMMARY.
3. Real-browser smoke (D-388) for U-D8, U-D12, U-D13 — a curl pass is not a pass.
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
| 6 | Payload v1 frozen before 7-B / TM-F8 settle | 7-B records reserved under every answer (D-658); GB needs no payload field; A-6 binding. A PM change that adds a field before U-D4 merges is cheap; after, it is a v2. |
| 7 | V1 blocks a Z on an all-lines-removed order (D-406) | Residual 2, stated; `err.openOrder` says "ryd"; item 6's line events remove it. |
| 8 | Count attempts lost on a service-instance restart (D-656) | Only reachable in tests on the shipped till; re-count required; stated in CONTRACT. |
| 9 | Refund of a non-50-øre cash amount leaves a structural variance | D-653: stands; closer picks a reason; candidate S-5 for the advisor (unanswered). |
| 10 | Memory (B-4) | No `tests/core/` file; no `finalise.ts`/`correction.ts` edit; one PGlite per file. |
| 11 | `requireDrawerSession` flipped on before the till can open a drawer | Only U-D12 may flip it (D-670, D-711); reviewers check `boot.ts`. |
