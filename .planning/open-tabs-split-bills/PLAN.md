# PLAN: item 6, an order that is not paid in one go (open orders, park/resume, split tender, split by item)

**Author:** tech-lead, 2026-10-31 · **Branch:** `plan/open-tabs` (from `research/open-tabs` @ `0f33bec`, with `main`
@ `b396214` merged in: contract **1.23.0**, U-A2c on `main`, migrations through `0011`) · **Inputs (all reviewed PASS):**
`SPEC.md` (AC-1…AC-34), `RESEARCH.md` (F/P/T/A/S facts, D-640…D-645), `DISCOVERY.md`, `HANDOFF.md` in this folder;
item 7's SPEC `spec/day-end` @ `5ff1590` (D-673, AC-Z.31, AC-Z.46) and RESEARCH `research/day-end` @ `e78fa74`
(D-650…D-654; reviewed head `0249f70`); the S-1 asks `security/s1-asks-items-6-7` @ `84f19d6` (6-A, 6-B, D-665, D-669);
the PM's SPEC amendment pass `spec/amend-items-6-7` @ `f47919b` (re-cited from `b33a2b0`, integrator edit, docs-6: `f47919b` is the reviewed head merged to `main`; D-716 value-based trigger, D-717 routes inside 6-A, D-718 drawer legs,
D-731 the C* expected-cash rule superseding D-672's carried-in term, D-733 A-1 accepted).
· **Decisions:** D-646…D-649, D-675…D-684; review fix pass D-742, D-743 (renumbered from D-708/D-709, D-741), D-712…D-715; re-review fix pass D-744, D-745 (`.planning/DECISIONS.md`, appended on this branch).
**Review:** PASS-WITH-FIXES on `59a41c0` (H-1…H-4, M-1…M-7, L-1…L-8), applied at `43d3262`. Re-review BLOCK (narrow) on `43d3262` (R-1…R-4, nit), all applied in this revision. M-8 is closed by the PM's D-733.
**Status:** asserted under ESCALATION §2. No approval gate. A reviewer checks it before build relies on it.
**No code was changed and no test was run in this phase.**

---

## 0. Definition of Ready of the SPEC, verified (tech-lead, not the author)

| DoR item | Verdict | What I checked |
|---|---|---|
| Four risks carry evidence or a logged acceptance | **PASS, with a written acceptance** | Value: accepted, not retired (D-585, D-610), said plainly. Usability: open, test named (S-3, the human's). Feasibility: retired by RESEARCH F11–F16 (core needs no change); the two remaining unknowns (C3 rebuild, multi-leg crash safety) are spikes S-T1/S-T2 below, sequenced ahead of every dependent. Viability: S-5 defaults stated (S5-28…S5-33), business model unretired and said so. |
| ACs testable (falsifiable) | **PASS** after §2's amendments | AC-6/AC-12 could not be met as written on an in-memory till DB (F7). §2 restates them at D-640's reading. AC-17's `CASH_LEG_ZERO` fallback rested on a premise research falsified (F14). AC-28's variants are restated to item 7's D-673 rule. |
| Out-of-scope stated | PASS | SPEC §3 Out. |
| KR instrument named | PASS | The re-ring signature query (SPEC §2, D-638) and the removals query, files `src/reports/kr/re-ring-signature.ts` and `src/reports/kr/removals.ts` (D-644) → unit U-T6. |
| Each integration risk has a completed real spike | **NOT YET, so it is scheduled first, not waved through** | The C3 rebuild (S-T1) and multi-leg crash safety (S-T2) are designed (RESEARCH §6) but not run. No dependent unit (U-T2 onward) is assignable before its spike passes. No third-party service is involved: the card terminal stays item 10's, and `PaymentPort` is reused unchanged. |

**Verdict: the SPEC is READY for build of U-T0 and the spikes S-T1/S-T2 now. Every later unit carries its own DoR in §5–§6.** D-591 still
holds: item 6's build follows item 7's build, except for **foundation units**, which touch neither `src/checkout/service.ts` nor
a route: U-T0, S-T1/S-T2, U-T1, U-T2, U-T6 and U-T7. D-591 does not block any of them, and they may take a free slot. Only
U-T0 and the spikes are assignable today. U-T1, U-T2, U-T6 and U-T7 wait on their dependencies (the S-T1/S-T2 passes, U-T0/U-T1 on `main`), not on D-591.

---

## 1. Shape of the build (one paragraph)

Open orders become a **pure projection of journal events** (`src/checkout/open-orders.ts`, D-644). The checkout service
keeps item 4's method set acting on **the register's active order**, so AC-8 and item 4's AC-1…AC-13 stay green. It
gains park, resume, new order, leg and part calls (D-678). The service is split into four modules, so that no file triples
in size:
- `open-orders.ts`: the rebuild, plus the reads item 7 consumes.
- `order-session.ts`: many orders, labels, line edits.
- `tendering.ts`: legs and the closing finalise.
- `split.ts` [C]: parts.

Six new event types plus `sale.line_added` v2 land in **one CHECK-only migration** with no new relation (D-641, D-644).
Core (`src/core/*`) is **not changed** (RESEARCH F11–F14), so no unit touches the heavy `tests/core/*` files (D-435, B-4).
Every new test goes under `tests/checkout/` or `tests/reports/kr/`, with one PGlite per file, closed in `afterAll`.

---

## 2. SPEC amendments (binding on build; SPEC.md itself is not edited, D-682)

Each amendment replaces the quoted SPEC text exactly. A verifier reads the SPEC through this section.

**A-1 · AC-6 (SPEC.md:162), D-640.** Replace
> Stop the server process, start a fresh one on the same database, and rebuild the open orders **from journal events alone**.

with
> Drop the checkout service instance and every in-memory structure it owns (orders, caches, the operator session
> registry), construct a new service over the **same `DbDriver`**, and rebuild the open orders **from journal events
> alone**. A real till-process restart cannot be tested while the till DB is in-memory (D-421). Open orders survive a
> real till restart only once a stored till DB exists, which is a new S-1 belonging to item 13. Item 6's checkpoint
> says so.

**A-2 · AC-12 (SPEC.md:190), D-640.** Replace
> Kill the process at each step of a part's payment:

with
> Inject a failure (a wrapping `DbDriver` that throws at the named point, precedent `tests/checkout/session.test.ts:179-205`)
> at each step of a part's payment, then drop the service instance and construct a new one over the same `DbDriver`
> (A-1):

The kill-point list, the invariant and the retry rules that follow stay unchanged.

**A-3 · AC-17 (SPEC.md:221-222), RESEARCH F14.** Delete the sentence
> If research finds that §7.8 refuses a rounding-only close, that closing leg is refused `CASH_LEG_ZERO` and must be taken by card (D-639).

No replacement. A rounding-only close balances under §7.8 (`finalise.ts:1239-1247`) and is the cash port's existing
behaviour (D-424). `CASH_LEG_ZERO` does not exist.

**A-4 · AC-28 (SPEC.md:293), D-649.** Replace
> `listOpenOrders(companyId, cashRegisterId)` returns count, Σ open value and Σ taken legs, and item 7 consumes it.

with
> `listOpenOrders(db, { companyId, cashRegisterId })` (the frozen shape in §4 U-T0) returns `count`,
> `openValueMinor`, `takenLegsMinor`, `latestStartedOrderId` and `orders[]`. Each order has `parked`, `active` and its taken legs
> with their event ids. Item 7 consumes it.

**A-5 · AC-28's two variants (SPEC.md:296-302), D-648 adopting item 7's D-673.** Replace the bullet beginning
"**Both variants are tested**" with
> **The Z rule for item 6's orders is item 7's V2 (D-673), adopted by item 6 (D-648).** A Z refuses `active-order` only
> while the register's **active, un-parked** order has ≥ 1 open line. The Z never parks it. Parked and pay-later
> orders, including one with a taken leg, are **listed** (`openOrders` from `listOpenOrders`) and roll forward. *Listed (tested):* an
> order parked before a Z appears in that Z's `openOrders` block. Finalised after the Z, it falls in the next period, and its
> carried-in cash leg follows D-672. *Refused (tested):* an active, un-parked order with a line refuses the Z. An active order
> with no lines does not. The V1 test that refuses on any open order is item 7's (AC-Z.46-V1), and it lapses
> when V2 is on `main`.

**A-6 · AC-1 (SPEC.md:142), D-675, a gap fill, not a change of intent.** After "One more is refused `OPEN_ORDERS_FULL`, and
nothing is written." insert
> The cap counts open orders (a `sale.started` that is unsettled, undiscontinued and has a line, whether parked or active).
> It is enforced when a new order's first line would write `sale.started`. An active order that was never parked holds no label.
> An order takes its label at its first park and keeps it until it closes, including while it is resumed and active.

**A-7 · SPEC §5 payloads, D-641/D-676 (research and plan own the shapes, so this restates them rather than amending).** Every item-6 event carries
`orderSeq`. `sale.line_changed` carries `qntBefore`. `sale.line_removed` carries `description` and `qnt`. `sale.part_declared`
carries a client-minted `partKey` beside the server-minted `saleEventId`. Frozen in §4 U-T0.

---

## 3. Sequence, dependencies, concurrency

```
U-T0 contract stub (branch) ─► S-T1 rebuild spike ─► S-T2 crash spike ─► U-T0 integrated (final freeze, D-712)
                    ├─► U-T1 migration (+ saft basics rows, U-T1s; needs S-T1 PASS) ─┬─► U-T6 KR queries  (parallel)
                    │                                               └─► U-T2 projection (needs S-T1 PASS)
                    │                                                     └─► U-T7 S-T3 measure (quiet machine)
   [main: U-A7a, then item 7 AC-Z.31 + lockCompanyCounter] ──► U-T3a line edits ──► U-T3b many orders
                                                                  └─► U-T4a legs ──► U-T4b closing finalise ──► U-T5 split by item [C]
   [main: U-A4a + U-A4b + 6-A answer A–C] ──► U-T8a order.line_void ──► [+ U-A7c, U-T9] U-T8c manager-PIN route + dialog
   [6-B answer] ──► U-T8b stuck-order exit
   [main: U-A7c] ──► U-T10a web open orders (fake) ──► U-T10b web Del regning (fake)
   [main: U-A7b + the 6-A answer (D-665/D-717) + (V2 on main or U-T8b)] ──► U-T9 till routes
   [main: item 7 Z + drawer units] ──► U-T12 item-7 integration (V2 switch, AC-28, drawer gate on legs)
   U-T9 + U-T10b + U-A7c (+ U-T8c under 6-A ∈ {A,B,C}) ──► U-T11 real-browser phase e2e (AC-31…AC-34)
```

- **Concurrency budget: ≤ 2 test-running units at once** (D-551; 9.4 GiB, 4 cores). The foundation is a chain after D-712
  (U-T0 branch → S-T1 → S-T2 → U-T0 merged → U-T1), so good pairs come later: U-T2 ∥ U-T6, U-T3a ∥ U-T6, U-T10a ∥ U-T4a, U-T10b ∥ U-T5.
  U-T7 and U-T8a's `tests/core/authority-*` run go **alone** on a quiet machine (D-435 rule).
- **`src/checkout/service.ts` has three writers in this order: U-A7a, then item 7's AC-Z.31 drawer check, then item 6's U-T3a**
  (item 7 RESEARCH §1.7, D-651). No item-6 unit edits `service.ts` before both are on `main`.
- **Migrations:** item 7 takes `0012` (14 → 16 types, CHECK only). Item 6's U-T1 is written as `0013` (16 → 22). If item 6 merges first,
  the integrator renumbers whichever lands second (R-2). The two are never merged into one migration across lanes.
- **Contract:** every CONTRACT change below is written **UNNUMBERED, PENDING R-2**. The integrator numbers it on the then-current
  `main` (1.23.0 today; staff U-A4a/U-A5b will take 1.24.0, D-660).

---

## 4. Unit 0 · U-T0, the contract stub (READY now)

**spec-ref:** SPEC §5, AC-20, AC-28, AC-29 (shapes only); RESEARCH D-641…D-643; D-649, D-675…D-678. **Size:** ≈ 380
(≈ 280 code, ≈ 100 CONTRACT text). **Owner:** one coder. **Owned files:** `src/checkout/orders.ts` (new, types and constants
only, pure), `src/checkout/events.ts` (payload types and strict asserts for the seven shapes; **no writer change**),
`src/checkout/errors.ts` (new codes), `src/checkout/payment.ts` (`TenderContext.legId?: string | null`, **optional**, and its doc
comment only, D-643; optional, so the existing call in `service.ts` compiles unchanged and **U-T0 does not touch `service.ts`**, D-712),
`src/checkout/open-orders.ts` (new: signatures that throw `not implemented`),
`apps/till/shared/open-orders-api.ts` (**new file**: the `OpenOrdersApi` interface and its DTO types, types only; **`TillApi` and `api.ts`
are not touched**, because U-A7b owns `api.ts` first, PLAN-AUTH-UNITS:401), `docs/CONTRACT.md` (§7.x draft),
`tests/checkout/orders-contract.test.ts` (new: asserts that refuse unknown, missing and wrong-typed keys, and a type test that no leg shape can hold card data).

**Frozen interface (the code transcribes this; a coder who needs a change escalates to tech-lead):**

```ts
// ── src/checkout/orders.ts ── pure; the in-browser fake may bundle it
export const OPEN_ORDER_LABELS_DEFAULT: readonly string[];      // '1'…'20' (D-614); the till config may pass another preset set
export const SPLIT_WAYS_MIN = 2; export const SPLIT_WAYS_MAX = 6;
export type LegPaymentType = 'CASH' | 'CARD_MANUAL';            // never CASH_ROUNDING: rounding exists only on the closing leg
export interface RegisterQuery { readonly companyId: string; readonly cashRegisterId: string }

export interface OpenLine extends OrderLine {                   // OrderLine = item 4's frozen line (types.ts)
  readonly addedBy: string;                                     // journal_event.employee_id of its sale.line_added
  readonly addedSeq: number;                                    // orderSeq of its sale.line_added
  readonly declaredQuantity: number;                            // Σ over declared, unsettled parts [C]; 0 without parts
}
// SUPERSEDED by D-1424 (U-T8a): no watermark; own = added by this operator and after the last park.
// "Your own line" (D-742, watermark rule completed by D-745). The service keeps, per order and in memory only, `sessionSeqWatermark`:
//   - an order STARTED in the current operator session gets watermark 0, so its lines from orderSeq 1 count as in-session;
//   - on a sign-in or a switch on this register, EVERY order held in memory sets its watermark to its current `seq`;
//   - after an A-1 rebuild every rebuilt order has watermark null until the next sign-in/switch sets it, so pre-rebuild lines stay foreign.
// A line is in-session iff addedBy === operator.employeeId && addedSeq > sessionSeqWatermark. It is never compared by
// occurred_at (D-641). Tested: one operator, a new order, a mistap fixed with no grant (AC-8); a rebuild makes no line own (fail-closed).
export function isOwnLine(line: OpenLine, order: OpenOrder, operatorEmployeeId: string, sessionSeqWatermark: number | null): boolean;
//   = line.addedBy === operatorEmployeeId && sessionSeqWatermark !== null && line.addedSeq > sessionSeqWatermark
//     && (order.lastParkedSeq === null || line.addedSeq > order.lastParkedSeq)
export function lowersLineValue(before: MinorUnits, after: MinorUnits | null /* null = removal */): boolean;  // D-716 trigger
export interface TakenLeg {
  readonly legEventId: EventId;                                 // the sale.tender_taken event id (item 7: carried/held legs)
  readonly legId: string;                                       // client-minted UUID v7, the idempotency key (D-643)
  readonly saleEventId: EventId;                                // the order's or a declared part's sale id
  readonly paymentType: LegPaymentType;
  readonly amountMinor: MinorUnits;
  readonly takenBy: string;                                     // employee_id
  readonly orderSeq: number;
}
export interface DeclaredPart {                                 // [C]
  readonly partKey: string;                                     // client-minted UUID v7 (D-676)
  readonly saleEventId: EventId;                                // server-minted UUID v7 = eventId = transId (D-412, D-642)
  readonly lines: readonly { readonly orderLineId: string; readonly quantity: number }[];
  readonly legs: readonly TakenLeg[];
  readonly dueInclMinor: MinorUnits;                            // Σ the part's line amounts (per-unit split, AC-10)
}
export interface PaidPart { readonly saleEventId: EventId; readonly transactionId: string; readonly nr: ConsecutiveNumber;
  readonly lines: readonly { readonly orderLineId: string; readonly quantity: number }[]; readonly totalInclMinor: MinorUnits }
export interface OpenOrder {
  readonly orderId: string; readonly saleEventId: EventId;      // the order's own id, used when it is finalised whole (D-642 (1))
  readonly startedAt: Date;                                     // the sale.started occurred_at
  readonly label: string | null;                                // null until the first park (D-675)
  readonly parked: boolean;
  readonly lastParkedSeq: number | null;                        // for D-615's candidate predicate
  readonly seq: number;                                         // the highest orderSeq applied
  readonly lines: readonly OpenLine[];                          // lines not on a paid part (quantities net of paid parts)
  readonly legs: readonly TakenLeg[];                           // order-level legs (even split / by amount)
  readonly parts: readonly DeclaredPart[];                      // [C]
  readonly paidParts: readonly PaidPart[];                      // [C]
}
export interface OpenOrderSummary {
  readonly orderId: string; readonly label: string | null; readonly parked: boolean;
  readonly active: boolean;                                     // un-parked AND ≥ 1 open line (item 7 D-673's "active order")
  readonly lineCount: number; readonly startedAt: Date; readonly parkedBy: string | null;   // employee_id of the latest sale.parked
  readonly openValueMinor: MinorUnits;                          // Σ lineAmntIn of lines not on a paid part
  readonly takenLegsMinor: MinorUnits;                          // Σ legs on unsettled sale ids (order + declared parts)
  readonly legs: readonly TakenLeg[];                           // every unsettled leg, order-level and part-level
}
export interface OpenOrdersRead {                               // ITEM 7 CONSUMES THIS SHAPE (D-649, item 7 D-652)
  readonly count: number;
  readonly openValueMinor: MinorUnits;                          // = item 7's Z payload openOrders.openValueMinor
  readonly takenLegsMinor: MinorUnits;                          // = item 7's Z payload openOrders.takenLegsMinor
  readonly latestStartedOrderId: string | null;                 // the register's latest started unfinished order (item 7 D-652)
  readonly orders: readonly OpenOrderSummary[];                 // ordered by sale.started saleEventId (UUID v7), newest first
}
export interface LegPaymentLink {                               // item 7 H-3: which transaction_payment row a leg became
  readonly legEventId: EventId; readonly legId: string;
  readonly transactionId: string; readonly paymentNr: string;   // transaction_payment business key (transaction_id, nr)
}
export interface OpenOrderState extends OrderState {            // OrderState = item 4's frozen state
  readonly label: string | null; readonly parked: boolean;
  readonly legs: readonly TakenLeg[]; readonly parts: readonly DeclaredPart[]; readonly paidParts: readonly PaidPart[];
  readonly remainingMinor: MinorUnits;                          // order due − Σ order-level legs (whole-order view)
}
export type LegTarget = { readonly kind: 'order' }
  | { readonly kind: 'part'; readonly partKey: string; readonly lines: readonly { readonly orderLineId: string; readonly quantity: number }[] }; // [C]
export interface TakeLegRequest {
  readonly legId: string;                                       // UUID v7 from the till web; validated server-side
  readonly target: LegTarget;
  readonly amount: { readonly kind: 'remaining' } | { readonly kind: 'amount'; readonly minor: MinorUnits };
  readonly tender: TenderRequest;                               // item 4's frozen union; no card data (D-404)
}
export type LegOutcome =
  | { readonly status: 'taken'; readonly order: OpenOrderState }                                // non-closing, journalled
  | { readonly status: 'finalised'; readonly order: OpenOrderState; readonly sale: SaleResult }  // closing leg; replayed tells a replay apart
  | { readonly status: 'declined'; readonly reasonDa: string; readonly order: OpenOrderState }    // the port declined; nothing written
  | { readonly status: 'approved-not-recorded';                                                   // D-744: the port APPROVED, a re-check under the lock failed
      readonly reason: 'LEG_ALREADY_TAKEN' | 'SALE_SETTLED' | 'DRAWER_CLOSED';
      readonly paymentType: LegPaymentType; readonly amountMinor: MinorUnits;                     // the money that was taken and is on no record
      readonly reasonDa: string;                    // tells staff exactly what to do: hand the cash back, or cancel the charge on the terminal
      readonly order: OpenOrderState };             // nothing is journalled; no new event type

// ── src/checkout/open-orders.ts ── signatures frozen here; bodies land in U-T2
export function rebuildOpenOrders(db: Db, q: RegisterQuery): Promise<readonly OpenOrder[]>;
export function listOpenOrders(db: Db, q: RegisterQuery): Promise<OpenOrdersRead>;      // read-only; writes nothing
export function legPaymentLinks(db: Db, q: { companyId: string; saleEventId: EventId }): Promise<readonly LegPaymentLink[]>;
export class OpenOrdersRebuildError extends Error { readonly code: 'V1_LINE_ON_OPEN_ORDER' | 'SEQ_GAP' | 'SEQ_DUPLICATE' | 'ORPHAN_EVENT' }

// ── src/checkout/tendering.ts ── pure part frozen here (U-T4a implements)
export function evenShares(dueMinor: MinorUnits, ways: number): readonly MinorUnits[];   // AC-15

// ── CheckoutService additions (U-A7a's shape + these; implemented by U-T3b/U-T4a/U-T4b/U-T5) ──
//   item 4's methods (current, addLine, updateLine, removeLine, clear, finalise, next) act on the ACTIVE order
openOrders(): OpenOrdersRead;                                          // from memory; equals listOpenOrders after the rebuild
newOrder(operator: OperatorContext): Promise<OpenOrderState>;          // AC-5: parks the active order if it has lines
park(operator: OperatorContext, label?: string): Promise<OpenOrderState>;          // AC-3; returns the new empty active order
resume(orderId: string, operator: OperatorContext): Promise<OpenOrderState>;       // AC-4; switch-parks the active order (AC-5)
takeLeg(req: TakeLegRequest, operator: OperatorContext): Promise<LegOutcome>;      // AC-15…AC-19, AC-9…AC-14 [C]
```

**Payloads, schema v1 unless named (amounts are minor-unit text, `qnt` is `"N.000000"`, `orderSeq` is an integer ≥ 1; `sale.started` is seq 0 and stays v1):**

| Type | Payload |
|---|---|
| `sale.line_added` **v2** | v1's fields + `artGroupId` + `options[].groupId` + `orderSeq` (D-641). The writer emits v2 only, from U-T3a on. |
| `sale.line_changed` | `{ orderId, orderSeq, qntBefore, lineAmntInBeforeMinor, line: <the v2 line snapshot without orderId/orderSeq> }`. `lineAmntInBeforeMinor` lets AC-24's query (D-716: amount before/after) read a value drop from one row, with no snapshot replay (D-742). |
| `sale.line_removed` | `{ orderId, orderSeq, orderLineId, description, qnt, lineAmntInMinor, lineAmntExMinor }` |
| `sale.parked` | `{ orderId, orderSeq, label }` |
| `sale.resumed` | `{ orderId, orderSeq }` |
| `sale.part_declared` [C] | `{ orderId, orderSeq, partKey, saleEventId, lines: [{ orderLineId, qnt }] }` |
| `sale.tender_taken` | `{ orderId, orderSeq, saleEventId, legId, paymentType: 'CASH'│'CARD_MANUAL', amountMinor }`, with no field able to hold card data (AC-20) |

**New `CheckoutErrorCode` members:** `OPEN_ORDERS_FULL`, `ORDER_NOT_ON_REGISTER`, `UNKNOWN_ORDER`, `LABEL_IN_USE`,
`ORDER_NOT_PARKED`, `PART_LOCKED`, `ORDER_TENDERING`, `TENDER_TAKEN`, `CASH_LEG_NOT_50`, `LEG_EXCEEDS_DUE`,
`INVALID_PARTITION`, `AUTHORITY_REQUIRED`. The till DTO maps `AUTHORITY_REQUIRED` to the SPEC's `authority-required` code
string, and the Danish strings are SPEC §4.6's.

**`OpenOrdersApi` (new file `apps/till/shared/open-orders-api.ts`, types only; a separate interface, not `TillApi` additions, D-712):**
`openOrders(): Promise<OpenOrdersDto>`, `newOrder()`, `park(label?)`, `resume(orderId)`, `takeLeg(req: TakeLegDto): Promise<LegOutcomeDto>`, with
`OpenOrderDto extends OrderDto` (label, parked, legs, parts, paid, remainingIncl) and `OpenOrderSummaryDto` (label, lineCount, openTotalIncl,
takenIncl, startedAt ISO, `parkedByName`). `parkedByName` is the employee's display name, already shown on tiles (U-A7). U-T10a's fake implements
it. U-T9 implements it in `http.ts` (`createHttpTillApi` returns `TillApi & OpenOrdersApi` only from U-T9 on). The web UI renders open-order
controls **only when the api object implements `OpenOrdersApi`** (M-7, D-715).

**CONTRACT §7.x draft (UNNUMBERED, PENDING R-2), carried in U-T0's diff:** the seven payload schemas above; the rule "**settled iff
`journal_transaction.id = saleEventId`**" (F16); **payment numbering** (D-643 (4): taken legs ordered by `orderSeq` take `nr` `'1'…'k'`,
then the closing leg's port legs; each taken leg's `empId` is `employee.emp_id` of its event's `employee_id`); the
`legPaymentLinks` derivation from that rule; the `listOpenOrders` shape; the D-653 limit (§7, item-7 notes); and the
**§7.15 erratum** (CONTRACT.md:1774-1775, "NULL until lane staff lands", stale since S-U2/D-438) unless the integrator has already applied it.

**Provisional freeze (D-646, sequencing corrected by D-712):** U-T0 is built on its own branch and **is not integrated into `main` until
S-T2 passes**. S-T1 and S-T2 run on U-T0's branch and exercise exactly these types and asserts. If either spike fails, tech-lead
amends U-T0 on that branch and logs it. The freeze is final at S-T2's PASS, and only then does U-T0 (with its CONTRACT text) enter the merge
queue. No provisional contract text reaches `main`.

**ACs covered:** AC-20 (shape half), AC-29 (assert half). **Tests:** `tests/checkout/orders-contract.test.ts`, plus the existing
`tests/checkout/payment.typecheck.ts` extended for `legId`. **§1 check:** exposes nothing; it adds types and asserts only (`legId` is optional, so no call site changes).
No route, no IPC, no `recordCorrection` import. **Verifier smoke:** `tsc` on root and on `apps/till/web` (both untouched callers compile: `legId` is optional, `TillApi` is unchanged); the
new contract test green; the CONTRACT diff matches the table above line for line. **DoR:** `main` ≥ `b396214`. **READY.** Merge: after S-T2 PASS.

---

## 5. Spikes (test-only, PGlite leg only, CHECK widened in their own test DB per D-645)

### S-T1 · journal rebuild of open orders (C3). Size: ≈ 450 lines, **test-only**, so over the ~400 cap on purpose (no `src/` change). 1 day. **Runs on U-T0's branch.**
**CHECK widening (D-645, L-5):** the spike re-creates the CHECK from `EVENT_TYPES` (whatever `main` carries: 14, or 16 once item 7's `0012`
lands) **plus** the six candidates. It does not use a hard-coded list of 14.
**spec-ref:** AC-6, AC-7, AC-28 (read half); RESEARCH §6 S-T1 (fixture, pass/fail criteria 1–5, verbatim). **File:**
`tests/checkout/spike-open-orders-rebuild.test.ts`, plus `tests/checkout/spike-support/rebuild-prototype.ts` (the prototype
U-T2 promotes). It imports U-T0's types and asserts and writes events through `append` with locally cast type names.
**Pass/fail (in addition to RESEARCH's criteria 1–5):** (6) `listOpenOrders`' prototype returns `latestStartedOrderId` and
`active` correctly for orders A–D (item 7 D-652/D-673); (7) a `legPaymentLinks` prototype maps order C's part legs to
`(transactionId, nr)` per D-643 (4) after the real `finaliseSale`. **Exit:** a PASS record with the deep-equal output, logged by
tech-lead in DECISIONS, with the provisional shapes amended if needed. **DoR for dependents:** U-T2 may not start before this PASS.

### S-T2 · crash safety across several payments. Size: ≈ 400 lines, test-only, 1 day. **After S-T1, on U-T0's branch** (it reuses the prototype; same CHECK rule).
**spec-ref:** AC-12, AC-17, AC-18; RESEARCH §6 S-T2 (kill points K1–K5, invariant, rounding-only close, per-payment `empId`).
**File:** `tests/checkout/spike-multi-leg-crash.test.ts`. **Addition (D-684):** each K2 leg write takes the company counter
row `FOR UPDATE` first (prototyped in the test with the allocator's own lock statement, or item 7's `lockCompanyCounter` if it is
on `main`). The port call is made **before and outside** that transaction (D-714). The spike asserts that a K3 rollback leaves the counter unchanged with the leg still committed. **Exit:** a
PASS record. That makes U-T0's freeze final and releases U-T0 to the merge queue (D-646, D-712). **DoR for dependents:** U-T4a may not start before this PASS.

---

## 6. Build units

Each unit is ≤ ~400 changed lines, runs in a fresh worktree, owns the files listed, and gets an independent code review and a verifier.
"§1 check" answers *does this unit expose anything new?*

### U-T1 · migration, event types, export mapping (+ U-T1s, lane saft). Size ≈ 250. Foundation.
**spec-ref:** AC-29. **Files:** `db/migrations/0013_open_order_event_types.sql` (CHECK drop and re-add with the full list; renumber per R-2),
`src/contract/types.ts` (`EVENT_TYPES` + the six; `TRANSACTION_BEARING_EVENT_TYPES` unchanged), `src/checkout/events.ts`
(`PREFINAL_EVENT_TYPE` names), the pins listed in RESEARCH P3 (`tests/db/employee-credential.test.ts:290`,
`tests/db/migrate.test.ts:261,281,285`, `tests/db/role-separation.test.ts:642`, `tests/export/contract.test.ts:97`), the
renumber checklist in `0008`'s header, and `docs/CONTRACT.md` (event list).
**U-T1s, a merge requirement and not cosmetic (D-677):** lane saft adds the six `PENDING_ADVISOR_MAPPING.eventType` entries
(`src/export/mapping-defaults.ts`), each on its **own `basics` row**, with the code **assigned by saft and never inferred**
(no 13010/13011 until S5-31). It is committed on U-T1's branch before READY, because `src/export/assemble.ts:852-855` marks an
unmapped type as a gap and `tests/export/contract.test.ts:97` requires mapping keys = `EVENT_TYPES`. **The item-6 coder writes no
`1xxxx` value.** **Tests:** the pins above (existing `tests/db/*` pins extended in place); `tests/checkout/open-order-events-migration.test.ts` (new: the CHECK admits
the six and refuses an unknown type, PGlite plus a PG leg that is PG17-unproven while billing is down, D-224); `tests/checkout/open-order-events-replay.test.ts`
(new: the six types append on replay and materialise nothing, F15). Nothing goes under `tests/core/`. **No new relation**, so no grants block and no
`PRIVILEGE_MATRIX` entry (D-644). **§1 check:** none; it widens a CHECK only. **Verifier smoke:** migrate a fresh PGlite, append one
event of each new type through `append`, export it, and see six distinct `basics` rows with saft's codes and no `S5_MAPPING` gap
for them. **DoR:** U-T0 on `main` (so after S-T2's PASS, D-712); **S-T1 PASS, including its clock-regression criterion**, so that if `orderSeq` is not enough, the
column goes into this migration and not a second one (risk 10, M-1); item 7's migration number known (it takes `0012`); saft lane assigned to U-T1s.
**READY after those** (U-T1s is scheduled by the driver).

### U-T2 · the open-orders projection. Size ≈ 380. Foundation; no `service.ts` edit.
**spec-ref:** AC-6 (the rebuild), AC-7 (rebuild half), AC-28 (`listOpenOrders`, day boundary), item 7 H-3. **Files:**
`src/checkout/open-orders.ts` (bodies: promote S-T1's prototype), `tests/checkout/open-orders.test.ts`. If item 7's interim
`listOpenOrders` (D-652) is already on `main`, U-T2 replaces **only its body**, re-pointing item 7's import or moving the function
here with a re-export, and keeps item 7's R-4 tests green or retires them with a note. The projection removes D-652's residuals (`research/day-end` @ `0249f70`):
an order whose lines were all removed is open but **not active** (no open line), so it does not block a V2 Z, and the orphan-after-restart case is
rebuilt rather than guessed. **Rules:** apply per order **by `orderSeq`**,
never by `occurred_at` (D-641). A gap or duplicate `orderSeq` raises `OpenOrdersRebuildError`. A v1 `line_added` on an open order raises
`V1_LINE_ON_OPEN_ORDER`. Settled iff `journal_transaction.id = saleEventId` (F16). The rebuild reads `journal_event`, `journal_transaction`
and `employee` only, never the catalogue. Read-only. **Tests:** S-T1's fixture as a permanent test (now on the real CHECK); day
boundary (started 23:58, read at 00:02, still open, `startedAt` unchanged, AC-28); register isolation (register B sees none of A's orders,
AC-1 read half); `legPaymentLinks` per D-643 (4). **§1 check:** none; it is a read-only function, not exposed. **Verifier smoke:** in-process script:
seed S-T1's fixture through `append`, run `listOpenOrders`, print the JSON, and check it by hand against the fixture. **DoR:** U-T0, U-T1 on `main`;
S-T1 PASS. **READY after those.**

### U-T3a · journalled line edits and the v2 writer on the active order. Size ≈ 300.
> **Superseded 2026-12-20 (D-1424, U-T8a):** the session watermark is gone. A line is foreign if another employee added it or it was rung before the order's last park (6-A = A).
**spec-ref:** AC-2, AC-30 (scan half), AC-8 (item 4 still green). **Files:** `src/checkout/order-session.ts` (new: `orderSeq`
allocation, `line_changed`/`line_removed` writers, v2 `line_added`), `src/checkout/service.ts` (delegates; `updateLine`/`removeLine`
now journal, D-406 reversed for open orders), `src/checkout/pricing.ts` (only if a snapshot helper must emit v2),
`tests/checkout/line-edits.test.ts`, `tests/checkout/boundary.test.ts` (extend: no `recordCorrection`, void or `verifyEmployeePin` import
anywhere under `src/checkout`). **Rules:** one event per transaction; memory changes only after commit; `employee_id` = the operator
from `attributionFrom`, never NULL. **The `OrderActionPolicy` seam (D-647 as corrected by D-742)** fires on **any change that lowers the line's
`lineAmntIn`** (quantity down, a cheaper option or variant, removal; `lowersLineValue`, D-716), and on a clear holding such a line. Its interim
default **fails closed** with `AUTHORITY_REQUIRED` unless `isOwnLine` (U-T0) holds: added by this operator, in-session by the order-sequence
watermark, and after the last park. That is tighter than 6-A's options A, C and D. For own in-session lines it equals item 4's shipped
behaviour, so it is looser than option B there. Under B, U-T8a also gates own lines. No grant path exists until U-T8a, and none at the till until U-T8c.
**Tests add:** a cheaper-variant swap and a cheaper-option swap on a colleague's line are refused (T6-6); the same swap on an own in-session line passes;
after an A-1 rebuild no line is own (fail-closed); a switch sets a new watermark on every held order; **one operator, a new order, a mistap
fixed with no grant** (watermark 0 for an order started in-session, D-745; AC-8). **ACs:** AC-2 in full; AC-26's refusal half (no grant, so nothing is written). **§1 check:** nothing new is exposed. Existing
routes (`/api/order/lines/:id/update|remove`) now journal more and refuse more. Both directions are narrower, and it is no permission model:
the seam's default is the strictest reading pending S-1. The reviewer confirms that no grant-accepting path exists. **Verifier smoke:**
in-process, two signed-in dev employees: A adds 3 lines, changes one quantity, removes one; B (after a switch) tries to remove A's line and is
refused; the journal dump shows `line_changed` and `line_removed` with A's `employee_id` and `orderSeq` 1…n. **DoR:** U-T1, U-T2 on `main`; **U-A7a on
`main`** (U-A5b before it, D-579); **item 7's AC-Z.31 service change on `main`** (the third writer, item 7 D-651). **NOT READY** until those land.

### U-T3b · many open orders: park, resume, switch, labels, rebuild at start. Size ≈ 400.
> **DONE 2026-12-19 @ `1111940` (D-1420).** Built fresh; `lane/item6-ut14` and the lanes under it are not merged. The service gained `ready()`.
**spec-ref:** AC-1, AC-3, AC-4, AC-5, AC-6 (lines, edits and park), AC-8, AC-21 (park/resume/switch alone), AC-22 (no-leg clear), AC-25 (no grant for these).
**Files:** `src/checkout/order-session.ts` (orders keyed by `orderId`; labels from the deps' preset set, default
`OPEN_ORDER_LABELS_DEFAULT`; cap at `sale.started`, D-675), `src/checkout/service.ts` (`newOrder`, `park`, `resume`, `openOrders`; at
construction `rebuildOpenOrders` for `ctx.cashRegisterId`), `apps/till/server/boot.ts` (pass the label set; signature only),
`tests/checkout/open-orders-session.test.ts`, `tests/checkout/open-orders-restart.test.ts`. **Rules:** one service per register (F1);
`resume` of an order journalled on another register → `ORDER_NOT_ON_REGISTER`; two concurrent resumes → one wins, the other
`ORDER_NOT_PARKED`; switching never writes `sale.discontinued`; `clear` ("Ryd ordre") writes `sale.discontinued` only for an order with
open lines and no taken leg, its v1 payload counting the remaining open lines, and passes the same fail-closed policy seam (D-647/D-742).
**§1 check:** no new exposure (in-process only). Resume and finalise of another operator's order are ungated, as written to D-592's
recommendation (AC-4, AC-25). If the answer gates them, U-T8a adds the grant through the same seam. **Verifier smoke:** in-process:
A parks order 1 (label "1"), starts order 2, parks it ("2"), B resumes "1" and adds a line; the service is dropped and rebuilt over the same driver (A-1)
and `openOrders()` deep-equals the pre-restart read; the journal holds zero `sale.discontinued`. **DoR:** U-T3a on `main`; **U-A7b on `main`** (it owns `apps/till/server/boot.ts` first). **NOT READY** until then.

### U-T4a · legs: take a non-closing leg, even split, by amount, the lock and the drawer check. Size ≈ 250.
> **DONE 2026-12-20 @ `db6f00f` (D-1421).** The outcome and error lists in §4's contract block are the ones in `src/checkout/orders.ts` and `errors.ts`, which have the two new codes.
> **Amended 2026-12-20 (D-1421).** Rule 1: a known `legId` returns the current state only for the same amount and type, otherwise `LEG_ID_REUSED`; a settled sale answers `finalised`. Rule 4 has a fourth reason, `ORDER_CHANGED`, which is also refused before the port.
**Split point pre-declared (review L-2, D-714):** U-T4 is two units. U-T4a covers the legs, the lock and the drawer check. U-T4b covers the closing finalise,
per-leg `empId` and the crash file.
**spec-ref:** AC-15, AC-16, AC-18 (the non-closing half), AC-19 (the freeze), AC-20, AC-6 (taken leg), AC-12 (K2). **Files:** `src/checkout/tendering.ts` (new:
`evenShares`; `takeLeg` for `{kind:'order'}` with a non-closing amount), `src/checkout/service.ts` (delegate `takeLeg`), `tests/checkout/tendering-legs.test.ts`.
**Rules (in this order; D-714 resolves review M-6):**
1. **Before the port, outside any transaction:** validate `legId` (UUID v7); return the current state if the projection already holds that
   `legId` (no port call, D-643 (1)); return `replayed` if `journal_transaction.id = saleEventId` exists (D-643 (3)); for a cash leg with
   `requireDrawerSession` on, refuse `DRAWER_NOT_OPEN` if no drawer session is open (D-681); check `CASH_LEG_NOT_50` and `LEG_EXCEEDS_DUE`.
2. **Port call, outside any transaction and never holding the counter lock.** A manual-card confirmation must not stall the company's finalisations.
3. **The leg transaction:** `lockCompanyCounter(tx, companyId)` (no increment, D-684), then **re-check under the lock**: the drawer session (cash), settled,
   and `legId`. Then append `sale.tender_taken` and commit.
4. **A re-check fails after the port approved (D-744, superseding D-714 (1)'s answers):** the service writes nothing and returns the frozen outcome
   **`approved-not-recorded`**, with the reason, the payment type and the amount. It never returns `replayed` or `declined` here, because this leg's money
   was taken and is on no sale. `reasonDa` tells staff what to do:
   - `LEG_ALREADY_TAKEN`: another call recorded this `legId` first, so this approval is a second charge. Cancel this charge on the terminal, or hand this cash back.
   - `SALE_SETTLED`: the sale was finalised by another call, so this money belongs to no sale. Cancel the charge on the terminal, or hand the cash back.
   - `DRAWER_CLOSED`: the drawer was closed in between. Hand the cash back, then open the drawer and take the leg again.

   This is **not** item 4's crash gap, where the till cannot know. Here the till knows, and it says so. On one till `serial()` makes these branches
   unreachable. They exist for the server-correct shape, and **each reason is tested with a fault-injecting driver** in `tests/checkout/tendering-legs.test.ts`.
- While a leg is taken: line edits → `ORDER_TENDERING`, "Ryd ordre" → `TENDER_TAKEN`; park, resume and restart are allowed.

**§1 check:** money path, nothing new exposed (in-process). `PaymentPort` is unchanged apart from the optional `legId` (D-643), and no card data exists (AC-20).
Security-rubric review on payments. **Verifier smoke:** in-process: 47,25 split evenly into 2; take the card leg 23,50; the journal shows one `tender_taken`
(CARD_MANUAL 2350, `employee_id` A); retry the same `legId` → the port spy count is unchanged; the order is parked, resumed by B and survives an A-1 rebuild
with its leg. **DoR:** U-T3b on `main`; S-T2 PASS; **item 7's `lockCompanyCounter` on `main`**. *Conditional work item, not a precondition:* if item 7's AC-Z.31 check is
on `main` when U-T4a starts, U-T4a wires the cash-leg drawer check; otherwise U-T12 does (D-681). **NOT READY** until those land.

### U-T4b · the closing leg, payments, crash safety. Size ≈ 250.
> **DONE 2026-12-20 @ `37a326a` (D-1422).** `finalise` has no `approved-not-recorded`; it throws with the same undo text. A new leg id on a sold order is `ORDER_LOCKED`.
**spec-ref:** AC-17 (as A-3), AC-18 (closing half), AC-12 (K3–K5, order-level), AC-8, AC-21 (S2 end to end), AC-14's rule for a whole order, AC-7 (finalise after
catalogue edits). **Files:** `src/checkout/tendering.ts` (the closing leg → `finaliseSale` with taken legs first by `orderSeq`, per-leg `empId` from `employee.emp_id`,
header `empId` = the finaliser), `src/checkout/payment.ts` (`toFinalisePayments` gains a per-leg `empId` variant; implementations unchanged), `src/checkout/service.ts`
(item 4's `finalise` becomes "closing leg, amount remaining, `legId` null"), `tests/checkout/tendering-close.test.ts`, `tests/checkout/tendering-crash.test.ts`
(S-T2's K2–K5 on the real code). The closing leg follows the same before-port checks as U-T4a. If its post-approval checks find the sale settled by
another call, or the drawer closed, or `finaliseSale` replays a sale this call did not create, it returns `approved-not-recorded` (D-744). A
fault-injection test in `tests/checkout/tendering-close.test.ts` covers each reason. `finaliseSale` takes the counter lock itself (step 1, allocate).
Only the closing cash leg rounds (D-612). **§1 check:** as U-T4a. **Verifier smoke:** in-process: 47,25 split evenly into 2, card then cash → one sale with payments
`1` CARD_MANUAL 2350 (empId A), `2` CASH 2350 and `3` CASH_ROUNDING 25 (empId B), header empId B, one receipt listing all three; the 10,25 rounding-only close; a K4
retry shows the port count unchanged and `replayed: true`; `legPaymentLinks` maps the card leg to `(transactionId, '1')`. **DoR:** U-T4a on `main`. **NOT READY** until then.

### U-T5 [C] · split by item. Size ≈ 380. Cut whole under the shrink rule.
**spec-ref:** AC-9…AC-14, AC-6 (paid part; declared part beside an undeclared sibling), AC-11, AC-15 (even split on a part), AC-19 (no re-partition
of a declared part), AC-21 (S1 end to end), AC-22 (clear after paid parts counts only the remaining lines). **Files:** `src/checkout/split.ts` (new: partition
validation, whole-unit division, option lines follow their line (D-160), per-line ex-VAT per §7.11 with ≤ 1 øre per resulting line),
`src/checkout/tendering.ts` (the `{kind:'part'}` target: `sale.part_declared` before the first leg or the part's `finaliseSale`, D-635/D-642),
`tests/checkout/split.test.ts`, `tests/checkout/split-crash.test.ts` (K1 and the AC-12 invariant). **Rules (D-676):** the client mints
`partKey`, and the server mints `saleEventId`. A retry with the same `partKey` and the same lines resolves the declared part. Different lines → `INVALID_PARTITION`.
A line with any declared or paid quantity cannot be edited or removed (`PART_LOCKED`). An order-level taken leg refuses a split by item (`ORDER_TENDERING`, D-642 (5)).
**§1 check:** none new (in-process; no correction path on a paid part, D-107). **Verifier smoke:** in-process S1: 5 lines incl. 3 × 9,99 split 1 + 1 + 1 into
three parts paid cash / card / cash → three sales with consecutive `nr`, Σ `lineAmntIn` = order total, rounding per part per AC-14's fixture; the
journal shows three `part_declared` and zero `discontinued`. **DoR:** U-T4b on `main`. **NOT READY** until then.

### U-T6 · KR instrument: re-ring signature and removals queries. Size ≈ 300. Foundation, parallel.
**spec-ref:** AC-23, AC-24; SPEC §2 (D-638). **Files:** `src/reports/kr/re-ring-signature.ts`, `src/reports/kr/removals.ts` (each exports
`QUERY_VERSION`), `tests/reports/kr/re-ring-signature.test.ts`, `tests/reports/kr/removals.test.ts`. Fixtures A/B/C exactly as AC-23. The removals
query's columns are exactly AC-24's nine. "Added in this session" uses the latest `staff.signed_in` on that register before the removal. "Approving manager" comes from
`authority.approved` with `forEventId` = the removal's event id (the type is on `main` since `0010`, so the fixture writes it directly).
**§1 check:** none; nothing sends or writes these anywhere (D-608: sending is S-3). **Verifier smoke:** run both on fixture B and print the rows; R1 = 2 of 2,
R2 = 1 for the park re-ring. **DoR:** U-T1 on `main`. **READY after U-T1.**

### U-T7 · S-T3 measurement at a year's size (measure only). Size ≈ 150 test lines.
> **PASS 2026-12-20 after U-T7b (D-1427):** 1.50 s and 1.66 s against 2 s; re-ring 0.41 s against 1 s, on a day with 30
> discontinued orders. The open-orders read failed on 2026-12-01 (D-1237) and again with `0015`'s index; the re-ring pass of D-1237 measured an empty day.
> U-T7b rewrote both reads. This part of U-T9's DoR is met.
**spec-ref:** SPEC DoR item 7 (5); RESEARCH §6 S-T3; D-679. **File:** `tests/checkout/perf-open-orders.test.ts` (skipped by default; run with an
env flag, alone, on a quiet machine, D-435). **Pass:** `rebuildOpenOrders` < 2 s with ≈ 5 open among ≈ 110 k orders; re-ring per register-day
< 1 s. **On fail:** tech-lead inserts an index unit (an expression index on `(company_id, cash_register_id, (payload->>'orderId'))`) or a cache-table unit (grants + matrix)
**before U-T9** (D-644's reversal). **DoR:** U-T2 and U-T6 on `main`. **READY after those.**

### U-T8a · `order.line_void` grant, service side (AC-26, AC-27). Size ≈ 350.
> **DONE 2026-12-20 @ `8f3632d` (D-1424).** Binding design: `SECURITY-REVIEW-U-T8A.md`. U-T8c maps the new error codes in `src/checkout/errors.ts` to HTTP.
> **2026-12-01 (D-1183, lane item6, 6-A = A per D-1128):** the grant-table half of U-T8a has LANDED on
> `lane/item6-ut8a`: `order.line_void` (bind `{ orderId, orderLineId }` / `{ orderId }`) and, from 6-B = A,
> `order.close_unpaid` (bind `{ orderId }`) are in the closed `AUTHORITY_ACTIONS` set, `acceptBind` validates
> them before any PIN attempt, and `authoriseAction` mints genuine grants for them (tests/staff/
> authority-order-actions.test.ts; an `order.*` grant cannot spend a correction — authority-gate). Both stay
> RESERVED. The rest of this unit — the `order-session.ts` policy seam that accepts a grant (one
> transaction, two events) and the AC-27 cross-check — waits on the item-6 foundation (U-T0…U-T3b), which
> waits on item 7 per D-591; lane `dayend2` is doing item 7 phase 2. When the foundation lands, this unit
> builds on top of it, in this order, per the brief.
**spec-ref:** AC-26, AC-27, AC-22's gated clear (as amended by D-716), and the predicate the human picks in 6-A (A: another adder or rung before the last
park; B: every lowering; C: not in the current session; D: no action is built and the removals list is the only control). **Files:** `src/core/authority.ts`
(append `order.line_void` to `AUTHORITY_ACTIONS`; **this is a `src/core/` edit**, against the "core is not changed" claim in §1, so a shared-file change under LANES R-2;
lane staff owns the file, precedent D-510), `src/staff/authority.ts` (bind shape `{orderId, orderLineId}` or `{orderId}` for a clear),
`src/checkout/order-session.ts` (a policy that accepts a grant; **one transaction, two events**: `authority.approved` with `event_id = grantId` and `forEventId` = the
change/removal/discontinue event's pre-minted id, plus that event, RESEARCH A5), `tests/checkout/line-void.test.ts`, `tests/checkout/line-void-crosscheck.test.ts`
(AC-27: every value-lowering change on a foreign line has a matching `authority.approved`). **Existing core tests:** `tests/core/authority-gate.test.ts` and
`tests/core/authority-fail-closed.test.ts` assert the closed action list, so U-T8a **edits them by one entry each and runs them alone on a quiet machine** (D-435, B-4).
No new file goes under `tests/core/`. **§1 check: YES, a permission model.** It is built only to the human's 6-A answer, with security-architect's design review before
assignment and a security-rubric code review. **DoR:** the 6-A answer logged and ∈ {A, B, C} (under D this unit is not built); U-A4a **and** U-A4b (the combined-request
path, D-509) on `main`; U-T3b on `main`.

### U-T8c · the manager-PIN line-change route and dialog at the till. Size ≈ 350. **NOT READY.** (Review H-4, D-713.)
> **2026-12-01 (D-1183, 6-A = A per D-1128):** unblocked by the answer but still waiting on its DoR —
> U-A7c + U-T9 + U-T8a on `main`, and U-T9 waits on U-T3b/U-T4b, i.e. on the item-6 foundation after item 7
> (D-591). The route will be the `order.line_void` instance of U-A7d's combined-request shape, carrying the
> manager tile + PIN in the same request through `verifyEmployeePin` + the U-A2c throttle, amending U-A7b's
> AC-10 pin to allow exactly that route (D-745). Not started: no open-order routes exist yet (U-T9's DoR).
**What it is:** AC-26's grant has to reach the till, or a foreign-line change is refused there with no way through. U-T8c is the **`order.line_void`
instance of U-A7d's combined-request shape** (PLAN-AUTH-UNITS §4.4): one route that carries the change plus the manager's tile and PIN (shape 1), and the
dialog that collects them. **Relation to U-A7d (D-713):** U-A7d's precondition 4, a refund/void SPEC, exists because no SPEC defines what a correction takes.
For `order.line_void`, item 6's AC-26 as amended by D-716/D-717 is that SPEC, so precondition 4 is met for this action only. U-A7d's correction and refund
routes stay blocked as before, and U-T8c builds no correction path (D-107). If U-A7d lands first, U-T8c reuses its dialog. Otherwise U-T8c lands the
dialog component and U-A7d reuses it. **Files:** `apps/till/server/routes.ts` (one route, POST `/api/order/lines/:id/change-with-approval` and the clear variant, both
inside 6-A's wording per D-717), `apps/till/shared/open-orders-api.ts`, `apps/till/web/src/api/http.ts`, `apps/till/web/src/ui/ManagerApproval.tsx` (new),
`tests/checkout/till-server/line-void-route.test.ts`, `apps/till/web/e2e/line-void.spec.ts`, and **U-A7b's AC-10 route-absence test** (lane staff's
`tests/till/server/**`, PLAN-AUTH-UNITS §4.2 AC 10 and §4.4). U-T8c amends it to allow **exactly** the `order.line_void` route(s), while still pinning that no correction,
refund, void or `recordCorrection` route and no correction dialog exist (D-745). **Binding conditions (6-A, D-717):** the manager PIN goes through
`verifyEmployeePin` **and** the U-A2c per-register throttle, and a test drives the throttle to `throttled` through this route. Bearer resolve comes first, the body is strict,
and the route-table pin is updated. Real-browser smoke (D-388). **§1 check:** inside 6-A's approval. security-architect confirms in writing that the route **and the amended AC-10 pin** match 6-A's
"change-with-manager-PIN route" before READY (D-743, D-745). **Why U-A7d's preconditions do not block this one action (D-745):** §4.4 (1)–(2) are in this DoR;
(3) is met by a 6-A answer of A, B or C, which names the change-with-manager-PIN route; (4) asks for "which receipt, which lines, which tender back". `order.line_void` acts on an
**unpaid** open order, so it has no receipt and no tender back, and AC-26 (as D-716) names the lines. Every correction, refund and `recordCorrection` path stays blocked under §4.4
as before. The driver adds a pointer to D-713/D-745 under PLAN-AUTH-UNITS §4.4 when it next integrates lane staff. **DoR:** the 6-A answer ∈ {A, B, C}; U-A4a + U-A4b + **U-A7c** on `main`; U-T8a and U-T9 on `main`.
**Until U-T8c is on `main`, the checkpoint states: "removing or lowering a colleague's line is refused at the till, with no grant path."**

### U-T8b · the stuck-order exit (AC-19's gated exit). Not sized. **NOT READY.**
The shape (`order.tender_reversed` or a gated "close the remainder") is message 6-B's answer (D-592 item 3). tech-lead plans it when the answer arrives.
> **2026-12-01 (D-1183, 6-B = A per D-1128):** the answer is A — a manager-gated close with the rest
> recorded unpaid, no money out (fallback C, never reversal B), working name `order.close_unpaid`. Its grant
> action is in the closed set (landed on `lane/item6-ut8a`, bind `{ orderId }`); the exit's service path
> (the events that record the unpaid remainder, one transaction with the `authority.approved`) waits on
> U-T4b on `main`, i.e. on the item-6 foundation after item 7 (D-591).
**DoR:** the 6-B answer; U-A4a/U-A4b on `main`; U-T4b on `main`. Under D-648, V2 makes the Z independent of this unit. The order itself
still has no end without it.

### U-T9 · till API and server routes. Size ≈ 400. **NOT READY (awaits the 6-A answer).**
**spec-ref:** AC-30 (route-table half), the server side of AC-31…AC-34. **Files:** `apps/till/shared/open-orders-api.ts` + a new
`apps/till/shared/open-orders-dto.ts` (DTO parsers, strict), **`apps/till/web/src/api/http.ts`** (implements `OpenOrdersApi`, D-712),
`apps/till/server/routes.ts`, `apps/till/server/server.ts` (status map for the new codes; **`approved-not-recorded` maps to its own response status and DTO
variant**, never to a decline or a replay, D-744), `tests/checkout/till-server/open-orders-routes.test.ts`.
**The routes the UI units need. Each is inside 6-A's approval ("any answer A–D also approves the till routes for this (park, resume, split, payments …)",
D-665, D-717). D-743 supersedes D-680, so there is no separate D-421 ask:**

| Method | Path | Service call |
|---|---|---|
| GET | `/api/orders` | `openOrders()` |
| POST | `/api/orders/new` | `newOrder(op)` |
| POST | `/api/orders/park` | `park(op, label?)` (body `{label?}`) |
| POST | `/api/orders/:orderId/resume` | `resume(orderId, op)` |
| POST | `/api/order/legs` | `takeLeg(req, op)` (body = `TakeLegDto`, strict; a `pan` or any unknown key → `INVALID_TENDER`) |

Every route sits behind U-A7b's bearer middleware, the origin guard and the 127.0.0.1 literal. The existing `/api/order/*` routes keep their paths
and act on the active order. The route-table test pins that no correction, void, `recordCorrection` or `verifyEmployeePin` route exists, and no
`order.line_void` route before U-T8c. **§1 check:** inside 6-A. **security-architect confirms in writing, not the human, that these five routes fall within
6-A's wording** before U-T9 is READY. A separate D-421 ask is needed **only** if the table grows beyond what 6-A names (a new kind of route, or any change to the
transport conditions). An answer of **D** triggers no separate ask: it still approves these routes, and only the PIN route is moot (D-743).
**As built (D-1434):** `legs` carries the `orderId` too, for the same reason; `finalise` is `{orderId, tender}`, `clear` is `{orderId}`; `approved-not-recorded` is HTTP 202; a part target is parsed and refused `INVALID_PARTITION` until U-T5.
**Order id on `finalise` and `clear` (D-1420, binding):** the routes carry the `orderId` the screen shows and the service refuses a mismatch; otherwise a late retry after a switch charges or clears another order. `GET /api/order` awaits `ready()`.
**Verifier smoke:** a real-browser smoke (D-388): the web app on the real server parks, resumes and takes a leg with a real `Origin`. **DoR:** U-A7b on `main`;
**the 6-A answer (any of A–D) logged**, plus security-architect's written route confirmation; U-T3b and U-T4b on `main` (and U-T5 for the part target); U-T7 PASS or its follow-up
unit on `main`; **D-648: V2 on `main` (from whichever writer M-5's rule picks, U-T12) or U-T8b on `main`**. This is item 7's hand-off rule: no long-lived open
orders on a till while the Z runs V1.

### U-T10a · till web: open orders, park, resume, switch (on the in-browser fake). Size ≈ 400.
**spec-ref:** AC-31, AC-3 (display), AC-5 (UI), D-a10 (no confirm modal), ≥ 44 px targets, header label. **Files:** `apps/till/web/src/ui/OpenOrders.tsx`
(new), `apps/till/web/src/ui/Till.tsx` (wire), `apps/till/web/src/api/fake.ts` (multi-order; implements `OpenOrdersApi`),
`apps/till/web/e2e/open-orders.spec.ts` (fake mode). Danish strings from SPEC §4.6. **Capability gate (D-715, review M-7):** every open-order control
("Parkér", "Åbne ordrer", "Ny ordre" as a switch, the header label) renders **only when the api object implements `OpenOrdersApi`**. Until U-T9, only the fake does,
so the real till screen is unchanged. An e2e case against the real server build asserts that none of these controls appear before U-T9. **Header label (L-7):** a
resumed or once-parked active order shows "Ordre {label}". A never-parked active order shows "Ny ordre" (no number, D-675). **§1 check:** none; it runs on the in-browser
fake, with no route (D-592 permits UI work on the fake). **Verifier smoke:** real browser at 1180 × 820 and 1024 × 768 on the fake: park → "Åbne ordrer" shows "Ordre 1" with line
count, total, minutes and parker; "Genoptag" by touch; no modal; and against the real server build, no open-order control is visible. **DoR:** U-T0 on `main`; **U-A7c on `main`**
(it owns `Till.tsx` and `fake.ts` first). **NOT READY** until U-A7c lands.

### U-T10b · till web: "Del regning" (even, by amount, by item [C]), "Betalt delvist", locked parts. Size ≈ 400.
**spec-ref:** AC-32 [C], AC-33, AC-19 (UI: "Betalt delvist", no clear), AC-11 (locked "Betalt · nr …"), AC-16 ("Tilbage at betale"), D-a11 (no tender preselected
on any leg), AC-20 (no reference field on any leg). **Files:** `apps/till/web/src/ui/Split.tsx` (new), `Tender.tsx` (the leg mode), `fake.ts` (legs and parts;
`evenShares` imported from `src/checkout/tendering.ts`, which stays pure), `apps/till/web/e2e/split.spec.ts` (fake mode). The web client mints `legId`/`partKey` as UUID v7.
The same capability gate as U-T10a applies. **`approved-not-recorded` is a blocking notice** (D-744): it shows the amount and the instruction, and needs an
explicit "Forstået" before the screen continues. It is not a confirm modal for a normal action, so D-a10 is not engaged. The fake can produce each reason, and the e2e covers one.
**§1 check:** none (fake only). **Verifier smoke:** real browser, both viewports, on the fake: S2 (card then cash, one receipt with
two payments + rounding) and [C] S1 (three receipts; a tap on a paid part shows "Denne del er betalt og kan ikke ændres"). **DoR:** U-T10a on `main`; U-T4a's `evenShares` on `main`.

### U-T11 · phase e2e on the real server (AC-31…AC-34). Size ≈ 200 (e2e only).
**spec-ref:** AC-31, AC-32 [C], AC-33, **AC-34** (PROJECT §7 criterion 1, as worded: A signs in by PIN, takes an order, parks it; B signs in by PIN,
resumes, adds a line, splits by item [C] or evenly under the shrink rule, and closes it, all by touch). **Files:** `apps/till/web/e2e/open-orders-server.spec.ts`.
**§1 check:** none beyond U-T9. **Verifier:** runs it on the rendered artefact in a real browser (D-388), never on a re-read of tests. **DoR:** U-T9, U-T10b and U-A7c on `main`;
U-T8c on `main` if the 6-A answer is A–C and AC-34's path lowers a colleague's line (the scripted path does not).

### U-T12 · item-7 integration: V2, AC-28 both variants, drawer gate on legs. Size ≈ 250.
**spec-ref:** AC-28 (A-5), item 7 AC-Z.46-V2, AC-Z.31 for legs, D-672 carried/held legs, H-3. **Work:** item 7's `generateZ` open-order check (switch V1 → V2:
refuse only `orders.some(o => o.active)`), item 7's drawer open/close snapshot (fill `carriedInCashLegs[]`/`heldCashLegs[]` from `listOpenOrders(...).orders[].legs`
where `paymentType = 'CASH'`), the AC-Z.31 cash-leg check in `src/checkout/tendering.ts` (if U-T4a could not wire it), `tests/checkout/open-orders-z.test.ts`.
**One writer, one branch (D-714, review M-5):** if item 7's lane is open when V2 is next, the V1 → V2 switch and the snapshot fill are an **item-7 unit on item 7's lane
branch**. That unit retires AC-Z.46-V1's test in the same diff, and U-T12 shrinks to the item-6 side (the tendering check and `tests/checkout/open-orders-z.test.ts`). Otherwise
U-T12 does all of it on item 6's lane branch. Its owned paths are then item 7's `generateZ` and drawer files (named from item 7's PLAN once it exists), and it retires
AC-Z.46-V1 in the same diff. Either way D-648 is the logged choice, and U-T9's precondition points at whichever landed. **§1 check:** none new. **Verifier smoke:** item 7's D-672
falsifiers (3), (4) and (5) (D-672 as superseded by D-731), run end to end: (3) a 50,00 cash leg in session 1, Z lists the order, finalised in session 2 for 30,00 more → both
variances 0; (4) with the setting off, a 50,00 leg taken while no drawer is open, finalised in the next session → that session's expected includes the 50,00; (5) the same leg
held across one close and finalised in the session after → counted once. **DoR:** item 7's Z and drawer units on `main`;
U-T2 and U-T4b on `main`.

---

## 7. Binding notes from item 7 (hand-offs, all carried)

1. **D-673 / D-648:** item 6 adopts V2. A Z refuses only an active, un-parked order with lines and never parks it (A-5). Until V2 is on `main`, item 6 ships no route that lets a
   till hold a parked order (U-T9's DoR), unless AC-19's exit (U-T8b) is on `main`.
2. **Seam shape (D-649, item 7 D-652):** `listOpenOrders(db, { companyId, cashRegisterId }): Promise<OpenOrdersRead>`, the **object form**. It supersedes item 7's
   SPEC positional text, and item 7's RESEARCH froze the same. Field names equal item 7's Z payload (`openValueMinor`, `takenLegsMinor`). `latestStartedOrderId` gives item 7's
   interim "latest started unfinished order" cheaply, and under item 6 `orders[]` holds them all. U-T2 replaces item 7's interim body only.
3. **H-3:** each leg exposes `legEventId` and `legId` while open (`orders[].legs`), and after finalisation `legPaymentLinks(db, {companyId, saleEventId})` gives the
   `transaction_payment` row `(transactionId, paymentNr)` it became, by the frozen D-643 numbering rule.
4. **AC-Z.31:** item 6's cash `sale.tender_taken` legs fall under `requireDrawerSession` (U-T4a, or U-T12, D-681; SPEC amendment D-718).
5. **D-653 limit, stated:** with `requireDrawerSession` **off**, a cash leg taken outside any drawer session but finalised inside one is counted in the
   finalising session's expected cash and **never** in `cashOutsideSessionsMinor`. With it **on**, AC-Z.31 refuses such a leg, and the case cannot occur. CONTRACT §7.x (U-T0) states this.
   Under V2 the PM's **D-731** (`spec/amend-items-6-7` @ `f47919b`) supersedes D-672's carried-in term with the C* rule: C* = the open's `carriedInCashLegs[]` ∩ the previous
   close's `heldCashLegs[]`, used in both leg terms, so every cash leg is counted exactly once, including one taken outside every session (D-718 now reads "the same holds").
   Item 7's PLAN aligns its own entry to D-731.
   See also **D-735** (integrator edit, docs-6): with the setting off, a cash leg held at a close whose order is finalised between sessions is reported twice (in expected cash and in `cashOutsideSessionsMinor`); item 7's PLAN settles it under AC-Z.33.
6. **Lock order (D-684, item 7 D-650):** `sale.tender_taken` takes `consecutive_number_counter` `FOR UPDATE` (via `lockCompanyCounter`) first, then appends, in the same order as
   `finaliseSale` and the Z/drawer writes. So a Z's held-leg snapshot and a leg are totally ordered. The port call is never made under the lock, and the drawer, settled and
   `legId` checks are repeated under it (U-T4a, D-714). `sale.started`, `line_added/changed/removed`, `parked`, `resumed` and
   `part_declared` **do not** take the lock. They move no money, and their only race with a Z is an order that becomes active just after the V2 check,
   which rolls into the next period. That is the specified behaviour.
7. **Migration:** item 7 takes `0012` (CHECK only). Item 6 is `0013` (D-677). Each is separate.
8. **G-Z1:** `sale.line_changed`/`sale.line_removed` (U-T3a) are the source item 7's `reportCorrLines` waits for.

---

## 8. AC → unit map (all 34 land; none deferred, eight are partly blocked; SPEC as amended by A-1…A-7 and `spec/amend-items-6-7` D-716…D-718)

| AC | Unit(s) | Blocked on |
|---|---|---|
| AC-1 | U-T3b (U-T2 read isolation) | U-A7a, AC-Z.31 |
| AC-2 | U-T3a | U-A7a, AC-Z.31 |
| AC-3 | U-T3b; display U-T10a | — |
| AC-4 | U-T3b | the 6-A answer may move it (U-T8a) |
| AC-5 | U-T3b; UI U-T10a | — |
| AC-6 (A-1) | S-T1 proof; U-T2; U-T3b (edits, park); U-T4a (taken leg); U-T5 [C] (paid and declared parts) | — |
| AC-7 | S-T1; U-T2; U-T4b (finalise after catalogue edits) | — |
| AC-8 | U-T3b, U-T4b | — |
| AC-9…AC-11 [C] | U-T5 (AC-11 UI: U-T10b) | — |
| AC-12 [C] (A-2) | S-T2; U-T4a (K2); U-T4b (K3–K5); U-T5 (K1) | — |
| AC-13, AC-14 [C] | U-T5 | — |
| AC-15 | U-T4a (`evenShares`, order); U-T5 (on a part) | — |
| AC-16 | U-T4a; UI U-T10b | — |
| AC-17 (A-3) | U-T4b | — |
| AC-18 (+ D-718) | U-T4a (non-closing leg, drawer check); U-T4b (closing) | — |
| AC-19 | U-T4a (freeze); U-T5 (no re-partition); UI U-T10b; **exit U-T8b** | exit: the 6-B answer |
| AC-20 | U-T0 (shape); U-T4a; U-T10b (no reference field) | — |
| AC-21 | U-T3b (park/resume/switch); U-T4b (S2, even, by amount); U-T5 (S1, by item) | — |
| AC-22 | U-T3b (clear rule); U-T5 (after paid parts); gate U-T8a/U-T8c | the gate: the 6-A answer |
| AC-23 | U-T6 | — |
| AC-24 (as D-716: every value-lowering change, amount before/after) | U-T6, built value-based | — |
| AC-25 (as D-716) | U-T3b/U-T4a (to the recommendation); re-checked in U-T8a | the 6-A answer may move it |
| AC-26, AC-27 (as D-716) | **U-T8a** (service), **U-T8c** (till route and dialog); fail-closed refusal half in U-T3a (D-647/D-742) | the 6-A answer ∈ {A,B,C}; U-A4a/U-A4b; U-A7c for U-T8c |
| AC-28 (A-4, A-5) | U-T2 (read, day boundary); U-T12 (Z variants) | item 7's Z units |
| AC-29 | U-T0 (asserts); U-T1 + U-T1s (CHECK, `EVENT_TYPES`, mapping, `saft_event_type`) | lane saft's codes |
| AC-30 (+ D-717) | U-T3a (source scan); U-T9 and U-T8c (route table) | — |
| AC-31 | U-T10a (fake); U-T11 (server) | U-A7c; the 6-A answer (U-T9) |
| AC-32 [C], AC-33 | U-T10b (fake); U-T11 (server) | the 6-A answer (U-T9) |
| AC-34 | U-T11 | U-A7c, U-T9 (the 6-A answer); U-T8c only if the path lowers a colleague's line |

**Item 7 AC-Z.31 interplay limit (D-653, qualified by D-718):** with `requireDrawerSession` off, a cash leg taken outside a drawer session and finalised inside one
is counted in the finalising session and never in `cashOutsideSessionsMinor` (under V1; under V2 D-731's C* rule counts it exactly once). It is recorded in note 5 of §7 and in CONTRACT §7.x.
It is not an item-6 AC, so it is not marked met or unmet here.
**A-8 (pending product-manager in the review) is now a reference, not new text:** AC-24…AC-27's value-based trigger is the PM's amendment **D-716**
(`spec/amend-items-6-7` @ `f47919b`). The routes are named in the SPEC as inside 6-A (**D-717**), and the drawer limit is **D-718**. The units above are built to the amended text.
**Shrink rule (D-593/D-639, D-683):** cut means U-T5 is removed whole, along with U-T10b's by-item flow, AC-32, the part target in U-T0/U-T9, and S-T2's K1. U-T0 then
freezes five event types, and U-T1/U-T1s carry five. The tally has not run, so the default is **build C and report value as unretired**.

---

## 9. Phase verification (Definition of Done for item 6)

1. Every unit: independent code review (security rubric on U-T3a, U-T4a, U-T4b, U-T8a, U-T8c, U-T9), a verifier smoke as listed, and a local PGlite gate. A PG leg
   is **PG17-unproven** while CI billing is down (D-224), and that is said in RUN.md, never reported as passed.
2. The phase is "done" only when U-T11 passes on the rendered till in a real browser at both viewports (D-388). Until the 6-A answer arrives (and U-T9 lands), item 6
   can at most be **"built in-process, not exposed"**. **`apps/till/web` tests (U-T10a/U-T10b/U-T11, the fake-mode e2e) are not in CI**: the verifier runs them
   locally and RUN.md says so.
3. The checkpoint says plainly: C3 survives a real till restart only once a stored till DB exists (A-1). KR1.1/KR1.2 are unmeasured (S-3). Value is unretired.
   The S-5 defaults are unanswered. AC-34's "splits the bill" is a stretch under the shrink rule (D-593). SAF-T row 15 `refID` and row 29 are re-routed to unscheduled.
   Until U-T8c is on `main` (6-A ∈ {A,B,C}): **removing or lowering a colleague's line is refused at the till with no grant path.**

---

## 10. Risks

1. **Three writers on `service.ts`** (U-A7a → item 7 AC-Z.31 → U-T3a). Mitigation: a hard DoR, and U-T0 no longer touches it (D-712). The modules are split out, so U-T4a/U-T4b/U-T5 touch `service.ts`
   only for one-line delegations.
2. **The 6-A / 6-B S-1 answers move ACs** (AC-4, AC-19, AC-22, AC-25, AC-26). Mitigation: the `OrderActionPolicy` seam (D-647/D-742) makes any answer a U-T8a change, not
   a rework. The in-process default fails closed on any value-lowering change to a line that is not own and in-session. Under 6-A option B, own lines are gated too, in U-T8a.
3. **One S-1 answer (6-A) gates every route** (D-743). Item 6 can stall at "built, not exposed". The UI work proceeds on the fake meanwhile, capability-gated so the real till is unchanged (D-715).
4. **Item 7 still on V1** would make any open order block a Z. Mitigation: U-T9's DoR (D-648); U-T12 performs the switch if item 7's lane does not.
5. **The C3 promise is test-only** until a stored till DB is approved (A-1, item 13).
6. **PG17-unproven** (D-224): the CHECK migration, the rebuild queries and the counter lock on legs are exactly where PGlite and PG17 could diverge.
7. **Memory (B-4/D-435):** only U-T8a touches `tests/core/*`: one entry each in `authority-gate`/`authority-fail-closed`, run alone on a quiet machine. U-T7 runs alone. Crash tests use one PGlite per file.
8. **A frozen no-leg part after a K3 crash** (D-642, medium confidence) is a usability wart. S-T2 shows it concretely, and product-designer reviews it at U-T10b.
9. **Lane saft availability** for U-T1s, a merge requirement. If saft is busy, U-T1 waits in the queue, but U-T2 and U-T6 can still build on U-T1's branch.
10. **`orderSeq` vs a server sequence column** (D-641, medium). If S-T1's clock-regression case shows `orderSeq` is not enough, the migration grows a column (one migration, before U-T1 freezes).
11. **Browser-minted ids** (`legId`, `partKey`): the till web (browser) never mints a fiscal id. The till service mints `saleEventId`/`transId` (D-412, D-676 wording per D-715), so a forged key can at most collide with the browser's own legs.
12. **The lock window on legs (D-714, D-744):** the port call runs outside the counter lock, and the re-checks under the lock can find, after an approval, that the `legId` was
    already taken, the sale was settled, or the drawer closed. The till knows the money was taken, so it returns `approved-not-recorded`, tells staff to hand the cash back or
    cancel the terminal charge, and journals nothing. This is not item 4's crash gap. The residual risk is staff ignoring the notice. The money is then on no record, and the
    re-ring and drawer variance are the only after-the-fact signals. The branches are unreachable on one till (`serial()`) and tested by fault injection.

---

## 11. For the driver (not tech-lead's to act on)

- **M-8: closed.** The PM accepted A-1's product consequence in **D-733** (`spec/amend-items-6-7` @ `f47919b`): open orders, and a taken leg's record, are lost on a real till restart until
  item 13's stored DB. Item 6's checkpoint states it.
- **PLAN-AUTH-UNITS §4.4 pointer:** at the next lane-staff integration, add a line under §4.4 pointing at D-713/D-745 (the `order.line_void` reading of preconditions 3–4, and U-T8c's amended AC-10 pin).
- **D-741 renumber:** this branch's D-708/D-709 are now D-742/D-743. `plan/day-end` keeps D-708/D-709 for item 7.
- **Item 7's lane** needs to know D-648/D-714's one-writer rule for the V2 switch (U-T12).
- **security-architect:** the written confirmation that U-T9's five routes and U-T8c's PIN route sit inside 6-A's wording (D-743), before those units are READY.
