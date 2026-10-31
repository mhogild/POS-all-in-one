# PLAN: item 6, an order that is not paid in one go (open orders, park/resume, split tender, split by item)

**Author:** tech-lead, 2026-10-31 · **Branch:** `plan/open-tabs` (from `research/open-tabs` @ `0f33bec`, with `main`
@ `b396214` merged in: contract **1.23.0**, U-A2c on `main`, migrations through `0011`) · **Inputs (all reviewed PASS):**
`SPEC.md` (AC-1…AC-34), `RESEARCH.md` (F/P/T/A/S facts, D-640…D-645), `DISCOVERY.md`, `HANDOFF.md` in this folder;
item 7's SPEC `spec/day-end` @ `5ff1590` (D-673, AC-Z.31, AC-Z.46) and RESEARCH `research/day-end` @ `e78fa74`
(D-650…D-654). · **Decisions:** D-646…D-649, D-675…D-684 (`.planning/DECISIONS.md`, appended on this branch).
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

**Verdict: the SPEC is READY for build of U-T0, S-T1, S-T2, U-T1 and U-T6. Every later unit carries its own DoR in §5.** D-591 still
holds: item 6's build follows item 7's build, except for foundation units that touch neither `src/checkout/service.ts` nor
a route. Those are U-T0, S-T1/S-T2, U-T1, U-T2, U-T6 and U-T7, and they may take a free slot.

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
U-T0 contract stub ─┬─► S-T1 rebuild spike ──► S-T2 crash spike ─────────────┐
                    ├─► U-T1 migration (+ saft basics rows, U-T1s) ─┬─► U-T6 KR queries  (parallel)
                    │                                               └─► U-T2 projection ◄┘ (needs S-T1 PASS)
                    │                                                     └─► U-T7 S-T3 measure (quiet machine)
   [main: U-A7a, then item 7 AC-Z.31 + lockCompanyCounter] ──► U-T3a line edits ──► U-T3b many orders
                                                                  └─► U-T4 tendering (needs S-T2 PASS) ──► U-T5 split by item [C]
   [main: U-A4a(+U-A4b) + D-592 answer] ──► U-T8a order.line_void        [D-592 answer] ──► U-T8b stuck-order exit
   [main: U-A7c] ──► U-T10a web open orders (fake) ──► U-T10b web Del regning (fake)
   [main: U-A7b + D-592 answer + D-421 route answer + (V2 on main or U-T8b)] ──► U-T9 till routes
   [main: item 7 Z + drawer units] ──► U-T12 item-7 integration (V2 switch, AC-28, drawer gate on legs)
   U-T9 + U-T10b + U-A7c (+ U-T8a) ──► U-T11 real-browser phase e2e (AC-31…AC-34)
```

- **Concurrency budget: ≤ 2 test-running units at once** (D-551; 9.4 GiB, 4 cores). Good pairs: S-T1 ∥ U-T1, S-T2 ∥ U-T6,
  U-T2 ∥ U-T6, U-T10a ∥ U-T4. U-T7 runs **alone** on a quiet machine (D-435 rule).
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
`src/checkout/errors.ts` (new codes), `src/checkout/payment.ts` (`TenderContext.legId` and its doc comment only, D-643),
`src/checkout/service.ts` (**one line**: pass `legId: null` at the existing port call; this is the only service edit before U-A7a,
and it is trivially rebased), `src/checkout/open-orders.ts` (new: signatures that throw `not implemented`),
`apps/till/shared/api.ts` (DTO types and `TillApi` additions, types only), `docs/CONTRACT.md` (§7.x draft),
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
  | { readonly status: 'declined'; readonly reasonDa: string; readonly order: OpenOrderState };   // nothing written

// ── src/checkout/open-orders.ts ── signatures frozen here; bodies land in U-T2
export function rebuildOpenOrders(db: Db, q: RegisterQuery): Promise<readonly OpenOrder[]>;
export function listOpenOrders(db: Db, q: RegisterQuery): Promise<OpenOrdersRead>;      // read-only; writes nothing
export function legPaymentLinks(db: Db, q: { companyId: string; saleEventId: EventId }): Promise<readonly LegPaymentLink[]>;
export class OpenOrdersRebuildError extends Error { readonly code: 'V1_LINE_ON_OPEN_ORDER' | 'SEQ_GAP' | 'SEQ_DUPLICATE' | 'ORPHAN_EVENT' }

// ── src/checkout/tendering.ts ── pure part frozen here (U-T4 implements)
export function evenShares(dueMinor: MinorUnits, ways: number): readonly MinorUnits[];   // AC-15

// ── CheckoutService additions (U-A7a's shape + these; implemented by U-T3b/U-T4/U-T5) ──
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
| `sale.line_changed` | `{ orderId, orderSeq, qntBefore, line: <the v2 line snapshot without orderId/orderSeq> }` |
| `sale.line_removed` | `{ orderId, orderSeq, orderLineId, description, qnt, lineAmntInMinor, lineAmntExMinor }` |
| `sale.parked` | `{ orderId, orderSeq, label }` |
| `sale.resumed` | `{ orderId, orderSeq }` |
| `sale.part_declared` [C] | `{ orderId, orderSeq, partKey, saleEventId, lines: [{ orderLineId, qnt }] }` |
| `sale.tender_taken` | `{ orderId, orderSeq, saleEventId, legId, paymentType: 'CASH'│'CARD_MANUAL', amountMinor }`, with no field able to hold card data (AC-20) |

**New `CheckoutErrorCode` members:** `OPEN_ORDERS_FULL`, `ORDER_NOT_ON_REGISTER`, `UNKNOWN_ORDER`, `LABEL_IN_USE`,
`ORDER_NOT_PARKED`, `PART_LOCKED`, `ORDER_TENDERING`, `TENDER_TAKEN`, `CASH_LEG_NOT_50`, `LEG_EXCEEDS_DUE`,
`INVALID_PARTITION`, `AUTHORITY_REQUIRED`. The till DTO maps `AUTHORITY_REQUIRED` to the SPEC's `authority-required` code
string, and the Danish strings are SPEC §4.6's.

**TillApi additions (types only; the routes are U-T9's):** `openOrders(): Promise<OpenOrdersDto>`, `newOrder()`, `park(label?)`,
`resume(orderId)`, `takeLeg(req: TakeLegDto): Promise<LegOutcomeDto>`, with `OpenOrderDto extends OrderDto` (label, parked, legs,
parts, paid, remainingIncl) and `OpenOrderSummaryDto` (label, lineCount, openTotalIncl, takenIncl, startedAt ISO, `parkedByName`).
`parkedByName` is the employee's display name, already shown on tiles (U-A7).

**CONTRACT §7.x draft (UNNUMBERED, PENDING R-2), carried in U-T0's diff:** the seven payload schemas above; the rule "**settled iff
`journal_transaction.id = saleEventId`**" (F16); **payment numbering** (D-643 (4): taken legs ordered by `orderSeq` take `nr` `'1'…'k'`,
then the closing leg's port legs; each taken leg's `empId` is `employee.emp_id` of its event's `employee_id`); the
`legPaymentLinks` derivation from that rule; the `listOpenOrders` shape; the D-653 limit (§7, item-7 notes); and the
**§7.15 erratum** (CONTRACT.md:1774-1775, "NULL until lane staff lands", stale since S-U2/D-438) unless the integrator has already applied it.

**Provisional freeze (D-646):** U-T0 freezes these shapes **provisionally**. S-T1 and S-T2 exercise exactly these types and
asserts. If either spike fails, tech-lead amends U-T0, logs it, and only then freezes. The freeze is final at S-T2's PASS.

**ACs covered:** AC-20 (shape half), AC-29 (assert half). **Tests:** `tests/checkout/orders-contract.test.ts`, plus the existing
`tests/checkout/payment.typecheck.ts` extended for `legId`. **§1 check:** exposes nothing; it adds types, asserts and one null argument.
No route, no IPC, no `recordCorrection` import. **Verifier smoke:** `tsc` on root and on `apps/till/web`; the new contract test green; the
CONTRACT diff matches the table above line for line. **DoR:** `main` ≥ `b396214`. **READY.**

---

## 5. Spikes (test-only, PGlite leg only, CHECK widened in their own test DB per D-645)

### S-T1 · journal rebuild of open orders (C3). Size: ≈ 450 test lines, 1 day. **READY once U-T0 is on the plan branch or `main`.**
**spec-ref:** AC-6, AC-7, AC-28 (read half); RESEARCH §6 S-T1 (fixture, pass/fail criteria 1–5, verbatim). **File:**
`tests/checkout/spike-open-orders-rebuild.test.ts`, plus `tests/checkout/spike-support/rebuild-prototype.ts` (the prototype
U-T2 promotes). It imports U-T0's types and asserts and writes events through `append` with locally cast type names.
**Pass/fail (in addition to RESEARCH's criteria 1–5):** (6) `listOpenOrders`' prototype returns `latestStartedOrderId` and
`active` correctly for orders A–D (item 7 D-652/D-673); (7) a `legPaymentLinks` prototype maps order C's part legs to
`(transactionId, nr)` per D-643 (4) after the real `finaliseSale`. **Exit:** a PASS record with the deep-equal output, logged by
tech-lead in DECISIONS, with the provisional shapes amended if needed. **DoR for dependents:** U-T2 may not start before this PASS.

### S-T2 · crash safety across several payments. Size: ≈ 400 test lines, 1 day. **After S-T1** (it reuses the prototype).
**spec-ref:** AC-12, AC-17, AC-18; RESEARCH §6 S-T2 (kill points K1–K5, invariant, rounding-only close, per-payment `empId`).
**File:** `tests/checkout/spike-multi-leg-crash.test.ts`. **Addition (D-684):** each K2 leg write takes the company counter
row `FOR UPDATE` first (prototyped in the test with the allocator's own lock statement, or item 7's `lockCompanyCounter` if it is
on `main`), and the spike asserts that a K3 rollback leaves the counter unchanged with the leg still committed. **Exit:** a
PASS record. That makes U-T0's freeze final (D-646). **DoR for dependents:** U-T4 may not start before this PASS.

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
`1xxxx` value.** **Tests:** the pins above; a PG-leg migration test (PG17-unproven while billing is down, D-224); one
replay test showing that the six types append and materialise nothing (F15). **No new relation**, so no grants block and no
`PRIVILEGE_MATRIX` entry (D-644). **§1 check:** none; it widens a CHECK only. **Verifier smoke:** migrate a fresh PGlite, append one
event of each new type through `append`, export it, and see six distinct `basics` rows with saft's codes and no `S5_MAPPING` gap
for them. **DoR:** U-T0 on `main`; item 7's migration number known (it takes `0012`); saft lane assigned to U-T1s. **READY** (U-T1s is scheduled by the driver).

### U-T2 · the open-orders projection. Size ≈ 380. Foundation; no `service.ts` edit.
**spec-ref:** AC-6 (the rebuild), AC-7 (rebuild half), AC-28 (`listOpenOrders`, day boundary), item 7 H-3. **Files:**
`src/checkout/open-orders.ts` (bodies: promote S-T1's prototype), `tests/checkout/open-orders.test.ts`. If item 7's interim
`listOpenOrders` (D-652) is already on `main`, U-T2 replaces **only its body**, re-pointing item 7's import or moving the function
here with a re-export, and keeps item 7's R-4 tests green or retires them with a note. **Rules:** apply per order **by `orderSeq`**,
never by `occurred_at` (D-641). A gap or duplicate `orderSeq` raises `OpenOrdersRebuildError`. A v1 `line_added` on an open order raises
`V1_LINE_ON_OPEN_ORDER`. Settled iff `journal_transaction.id = saleEventId` (F16). The rebuild reads `journal_event`, `journal_transaction`
and `employee` only, never the catalogue. Read-only. **Tests:** S-T1's fixture as a permanent test (now on the real CHECK); day
boundary (started 23:58, read at 00:02, still open, `startedAt` unchanged, AC-28); register isolation (register B sees none of A's orders,
AC-1 read half); `legPaymentLinks` per D-643 (4). **§1 check:** none; it is a read-only function, not exposed. **Verifier smoke:** in-process script:
seed S-T1's fixture through `append`, run `listOpenOrders`, print the JSON, and check it by hand against the fixture. **DoR:** U-T0, U-T1 on `main`;
S-T1 PASS. **READY after those.**

### U-T3a · journalled line edits and the v2 writer on the active order. Size ≈ 300.
**spec-ref:** AC-2, AC-30 (scan half), AC-8 (item 4 still green). **Files:** `src/checkout/order-session.ts` (new: `orderSeq`
allocation, `line_changed`/`line_removed` writers, v2 `line_added`), `src/checkout/service.ts` (delegates; `updateLine`/`removeLine`
now journal, D-406 reversed for open orders), `src/checkout/pricing.ts` (only if a snapshot helper must emit v2),
`tests/checkout/line-edits.test.ts`, `tests/checkout/boundary.test.ts` (extend: no `recordCorrection`, void or `verifyEmployeePin` import
anywhere under `src/checkout`). **Rules:** one event per transaction; memory changes only after commit; `employee_id` = the operator
from `attributionFrom`, never NULL; a removal or reduction passes the **`OrderActionPolicy` seam first (D-647)**: the default policy
**fails closed** with `AUTHORITY_REQUIRED` for any line that is not (added by this operator **and** in the current operator
session **and** after the order was last parked). That is the intersection of D-592's and D-615's candidate predicates. No grant path
exists until U-T8a. **ACs:** AC-2 in full; AC-26's refusal half (no grant, so nothing is written). **§1 check:** nothing new is exposed. Existing
routes (`/api/order/lines/:id/update|remove`) now journal more and refuse more. Both directions are narrower, and it is no permission model:
the seam's default is the strictest reading pending S-1. The reviewer confirms that no grant-accepting path exists. **Verifier smoke:**
in-process, two signed-in dev employees: A adds 3 lines, changes one quantity, removes one; B (after a switch) tries to remove A's line and is
refused; the journal dump shows `line_changed` and `line_removed` with A's `employee_id` and `orderSeq` 1…n. **DoR:** U-T1, U-T2 on `main`; **U-A7a on
`main`** (U-A5b before it, D-579); **item 7's AC-Z.31 service change on `main`** (the third writer, item 7 D-651). **NOT READY** until those land.

### U-T3b · many open orders: park, resume, switch, labels, rebuild at start. Size ≈ 400.
**spec-ref:** AC-1, AC-3, AC-4, AC-5, AC-6 (lines, edits and park), AC-8, AC-21 (park/resume/switch alone), AC-22 (no-leg clear), AC-25 (no grant for these).
**Files:** `src/checkout/order-session.ts` (orders keyed by `orderId`; labels from the deps' preset set, default
`OPEN_ORDER_LABELS_DEFAULT`; cap at `sale.started`, D-675), `src/checkout/service.ts` (`newOrder`, `park`, `resume`, `openOrders`; at
construction `rebuildOpenOrders` for `ctx.cashRegisterId`), `apps/till/server/boot.ts` (pass the label set; signature only),
`tests/checkout/open-orders-session.test.ts`, `tests/checkout/open-orders-restart.test.ts`. **Rules:** one service per register (F1);
`resume` of an order journalled on another register → `ORDER_NOT_ON_REGISTER`; two concurrent resumes → one wins, the other
`ORDER_NOT_PARKED`; switching never writes `sale.discontinued`; `clear` ("Ryd ordre") writes `sale.discontinued` only for an order with
open lines and no taken leg, its v1 payload counting the remaining open lines, and passes the same fail-closed policy seam (D-647).
**§1 check:** no new exposure (in-process only). Resume and finalise of another operator's order are ungated, as written to D-592's
recommendation (AC-4, AC-25). If the answer gates them, U-T8a adds the grant through the same seam. **Verifier smoke:** in-process:
A parks order 1 (label "1"), starts order 2, parks it ("2"), B resumes "1" and adds a line; the service is dropped and rebuilt over the same driver (A-1)
and `openOrders()` deep-equals the pre-restart read; the journal holds zero `sale.discontinued`. **DoR:** U-T3a on `main`. **NOT READY** until then.

### U-T4 · tendering: legs, even split, by amount, the closing finalise. Size ≈ 400.
**spec-ref:** AC-15, AC-16, AC-17 (as A-3), AC-18, AC-19 (the freeze), AC-20, AC-12 (order-level K2–K5), AC-6 (taken leg), AC-8,
AC-21 (S2 end to end), AC-14's rule for a whole order. **Files:** `src/checkout/tendering.ts` (new: `evenShares`; `takeLeg` for `{kind:'order'}`;
the closing leg → `finaliseSale` with taken legs first by `orderSeq`, per-leg `empId` from `employee.emp_id`, header `empId` = the finaliser),
`src/checkout/payment.ts` (`toFinalisePayments` gains a per-leg `empId` variant; implementations unchanged),
`src/checkout/service.ts` (`takeLeg`; item 4's `finalise` becomes "closing leg, amount remaining, `legId` null"),
`tests/checkout/tendering.test.ts`, `tests/checkout/tendering-crash.test.ts` (S-T2's K2–K5 on the real code). **Rules:**
- `legId` is checked against the projection **before** the port, and an existing sale (`journal_transaction.id = saleEventId`) is checked
  **before** the port (D-643 (1), (3)).
- A non-closing cash leg must be a multiple of 50 øre (`CASH_LEG_NOT_50`), and amount ≤ remaining (`LEG_EXCEEDS_DUE`).
- Only the closing cash leg rounds (D-612).
- **The `sale.tender_taken` transaction first takes the company counter row lock via item 7's `lockCompanyCounter(tx, companyId)`,
  then appends (D-684, the same lock order as `finaliseSale` and item 7's Z/drawer writes, D-650).** No other item-6 event takes it.
- **Cash legs pass item 7's `requireDrawerSession` check (AC-Z.31) before the port**, with the same `DRAWER_NOT_OPEN` refusal (D-681).
- While a leg is taken: line edits → `ORDER_TENDERING`, "Ryd ordre" → `TENDER_TAKEN`; park, resume and restart are allowed.

**§1 check:** money path, but nothing new is exposed (in-process). `PaymentPort` is unchanged apart from the optional `legId` (D-643), and no card data exists
(AC-20). The reviewer runs the security rubric on payments. **Verifier smoke:** in-process: 47,25 split evenly into 2, card then cash →
journal: one `tender_taken` (CARD_MANUAL 2350), one sale with payments `1` CARD_MANUAL 2350 (empId A), `2` CASH 2350 and `3` CASH_ROUNDING 25
(empId B), header empId B, one receipt listing all three; the 10,25 rounding-only close; a K4 retry shows the port count unchanged and `replayed: true`.
**DoR:** U-T3b on `main`; S-T2 PASS; item 7's `lockCompanyCounter` and AC-Z.31 check on `main` (if AC-Z.31 is not, U-T12 wires the cash-leg check, D-681). **NOT READY** until then.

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
journal shows three `part_declared` and zero `discontinued`. **DoR:** U-T4 on `main`. **NOT READY** until then.

### U-T6 · KR instrument: re-ring signature and removals queries. Size ≈ 300. Foundation, parallel.
**spec-ref:** AC-23, AC-24; SPEC §2 (D-638). **Files:** `src/reports/kr/re-ring-signature.ts`, `src/reports/kr/removals.ts` (each exports
`QUERY_VERSION`), `tests/reports/kr/re-ring-signature.test.ts`, `tests/reports/kr/removals.test.ts`. Fixtures A/B/C exactly as AC-23. The removals
query's columns are exactly AC-24's nine. "Added in this session" uses the latest `staff.signed_in` on that register before the removal. "Approving manager" comes from
`authority.approved` with `forEventId` = the removal's event id (the type is on `main` since `0010`, so the fixture writes it directly).
**§1 check:** none; nothing sends or writes these anywhere (D-608: sending is S-3). **Verifier smoke:** run both on fixture B and print the rows; R1 = 2 of 2,
R2 = 1 for the park re-ring. **DoR:** U-T1 on `main`. **READY after U-T1.**

### U-T7 · S-T3 measurement at a year's size (measure only). Size ≈ 150 test lines.
**spec-ref:** SPEC DoR item 7 (5); RESEARCH §6 S-T3; D-679. **File:** `tests/checkout/perf-open-orders.test.ts` (skipped by default; run with an
env flag, alone, on a quiet machine, D-435). **Pass:** `rebuildOpenOrders` < 2 s with ≈ 5 open among ≈ 110 k orders; re-ring per register-day
< 1 s. **On fail:** tech-lead inserts an index unit (an expression index on `(company_id, cash_register_id, (payload->>'orderId'))`) or a cache-table unit (grants + matrix)
**before U-T9** (D-644's reversal). **DoR:** U-T2 and U-T6 on `main`. **READY after those.**

### U-T8a · `order.line_void` grant (AC-26, AC-27). Size ≈ 350. **NOT READY.**
**spec-ref:** AC-26, AC-27, AC-22's gated clear, and AC-4/AC-25 if the answer gates resume or finalise. **Files:** `src/core/authority.ts` / `src/staff/authority.ts`
(append `order.line_void` to `AUTHORITY_ACTIONS` with bind `{orderId, orderLineId}`; lane staff's files, precedent D-510),
`src/checkout/order-session.ts` (a policy that accepts a grant; **one transaction, two events**: `authority.approved` with `event_id = grantId`
and `forEventId` = the removal's pre-minted id, plus `sale.line_removed`/`line_changed`, A5), `tests/checkout/line-void.test.ts`, the journal cross-check
test (AC-27). **§1 check: YES, a permission model.** It is built only to the human's D-592 answer, with security-architect's design review before assignment and a
security-rubric code review. **DoR:** the D-592 S-1 answer logged; U-A4a **and** U-A4b (the combined-request path, D-509) on `main`; U-T3b on `main`.

### U-T8b · the stuck-order exit (AC-19's gated exit). Not sized. **NOT READY.**
The shape (`order.tender_reversed` or a gated "close the remainder") is the D-592 answer's item 3. tech-lead plans it when the answer arrives.
**DoR:** the D-592 answer; U-A4a/U-A4b on `main`; U-T4 on `main`. Under D-648, V2 makes the Z independent of this unit. The order itself
still has no end without it.

### U-T9 · till API and server routes. Size ≈ 400. **NOT READY (awaits S-1, twice).**
**spec-ref:** AC-30 (route-table half), the server side of AC-31…AC-34. **Files:** `apps/till/shared/api.ts` + `dto.ts` (DTO parsers, strict),
`apps/till/server/routes.ts`, `apps/till/server/server.ts` (status map for the new codes), `tests/checkout/till-server/*`. **Routes the UI units
need, every one "await S-1" (D-421: each new till route is a new S-1; D-592: no open-order route before the answer; D-680):**

| Method | Path | Service call |
|---|---|---|
| GET | `/api/orders` | `openOrders()` |
| POST | `/api/orders/new` | `newOrder(op)` |
| POST | `/api/orders/park` | `park(op, label?)` (body `{label?}`) |
| POST | `/api/orders/:orderId/resume` | `resume(orderId, op)` |
| POST | `/api/order/legs` | `takeLeg(req, op)` (body = `TakeLegDto`, strict; a `pan` or any unknown key → `INVALID_TENDER`) |

Every route sits behind U-A7b's bearer middleware, the origin guard and the 127.0.0.1 literal. The existing `/api/order/*` routes keep their paths
and act on the active order. The route-table test pins that no correction, void, `recordCorrection`, `verifyEmployeePin` or `order.line_void` route
exists until U-T8a's own route is approved. **§1 check: YES, a new attack surface.** security-architect prepares **one** D-421 route-exposure ask for
exactly this table, **separate from the D-592 ask** (never bundled, D-680), when U-T9 is next. **Verifier smoke:** a real-browser
smoke (D-388): the web app on the real server parks, resumes and takes a leg with a real `Origin`. **DoR:** U-A7b on `main`; the D-592 answer; the D-421 route answer;
U-T3b and U-T4 on `main` (and U-T5 for the part target); U-T7 PASS or its follow-up unit on `main`; **D-648: either V2 is on `main` (U-T12 or item 7's lane) or
U-T8b is**. This is item 7's hand-off rule: no long-lived open orders on a till while the Z runs V1.

### U-T10a · till web: open orders, park, resume, switch (on the in-browser fake). Size ≈ 400.
**spec-ref:** AC-31, AC-3 (display), AC-5 (UI), D-a10 (no confirm modal), ≥ 44 px targets, header label. **Files:** `apps/till/web/src/ui/OpenOrders.tsx`
(new), `apps/till/web/src/ui/Till.tsx` (wire), `apps/till/web/src/api/fake.ts` (multi-order, implements the U-T0 `TillApi` additions),
`apps/till/web/e2e/open-orders.spec.ts` (fake mode). Danish strings from SPEC §4.6. **§1 check:** none; it runs on the in-browser fake, with no route (D-592
permits UI work on the fake). **Verifier smoke:** real browser at 1180 × 820 and 1024 × 768 on the fake: park → "Åbne ordrer" shows "Ordre 1" with line
count, total, minutes and parker; "Genoptag" by touch; no modal. **DoR:** U-T0 on `main`; **U-A7c on `main`** (it owns `Till.tsx` and `fake.ts` first).
**NOT READY** until U-A7c lands.

### U-T10b · till web: "Del regning" (even, by amount, by item [C]), "Betalt delvist", locked parts. Size ≈ 400.
**spec-ref:** AC-32 [C], AC-33, AC-19 (UI: "Betalt delvist", no clear), AC-11 (locked "Betalt · nr …"), AC-16 ("Tilbage at betale"), D-a11 (no tender preselected
on any leg), AC-20 (no reference field on any leg). **Files:** `apps/till/web/src/ui/Split.tsx` (new), `Tender.tsx` (the leg mode), `fake.ts` (legs and parts;
`evenShares` imported from `src/checkout/tendering.ts`, which stays pure), `apps/till/web/e2e/split.spec.ts` (fake mode). The web client mints `legId`/`partKey` as UUID v7.
**§1 check:** none (fake only). **Verifier smoke:** real browser, both viewports, on the fake: S2 (card then cash, one receipt with two payments + rounding) and [C] S1
(three receipts; a tap on a paid part shows "Denne del er betalt og kan ikke ændres"). **DoR:** U-T10a on `main`; U-T4's `evenShares` on `main`.

### U-T11 · phase e2e on the real server (AC-31…AC-34). Size ≈ 200 (e2e only).
**spec-ref:** AC-31, AC-32 [C], AC-33, **AC-34** (PROJECT §7 criterion 1, as worded: A signs in by PIN, takes an order, parks it; B signs in by PIN,
resumes, adds a line, splits by item [C] or evenly under the shrink rule, and closes it, all by touch). **Files:** `apps/till/web/e2e/open-orders-server.spec.ts`.
**§1 check:** none beyond U-T9. **Verifier:** runs it on the rendered artefact in a real browser (D-388), never on a re-read of tests. **DoR:** U-T9, U-T10b and U-A7c on `main`;
U-T8a on `main` if AC-34's path touches a gated action under the answer.

### U-T12 · item-7 integration: V2, AC-28 both variants, drawer gate on legs. Size ≈ 250.
**spec-ref:** AC-28 (A-5), item 7 AC-Z.46-V2, AC-Z.31 for legs, D-672 carried/held legs, H-3. **Files:** item 7's `generateZ` open-order check (switch V1 → V2:
refuse only `orders.some(o => o.active)`), item 7's drawer open/close snapshot (fill `carriedInCashLegs[]`/`heldCashLegs[]` from `listOpenOrders(...).orders[].legs`
where `paymentType = 'CASH'`), `src/checkout/tendering.ts` (the AC-Z.31 cash-leg check, if U-T4 could not wire it), `tests/checkout/open-orders-z.test.ts`. If item 7's lane is still open,
it may do the V2 switch itself. Either way the switch is logged under D-648. **§1 check:** none new. **Verifier smoke:** item 7's D-672 falsifier (3), run end to end: a 50,00 cash leg in session 1,
Z lists the order, finalised in session 2 for 30,00 more → both variances 0. **DoR:** item 7's Z and drawer units on `main`; U-T2 and U-T4 on `main`.

---

## 7. Binding notes from item 7 (hand-offs, all carried)

1. **D-673 / D-648:** item 6 adopts V2. A Z refuses only an active, un-parked order with lines and never parks it (A-5). Until V2 is on `main`, item 6 ships no route that lets a
   till hold a parked order (U-T9's DoR), unless AC-19's exit (U-T8b) is on `main`.
2. **Seam shape (D-649, item 7 D-652):** `listOpenOrders(db, { companyId, cashRegisterId }): Promise<OpenOrdersRead>`, the **object form**. It supersedes item 7's
   SPEC positional text, and item 7's RESEARCH froze the same. Field names equal item 7's Z payload (`openValueMinor`, `takenLegsMinor`). `latestStartedOrderId` gives item 7's
   interim "latest started unfinished order" cheaply, and under item 6 `orders[]` holds them all. U-T2 replaces item 7's interim body only.
3. **H-3:** each leg exposes `legEventId` and `legId` while open (`orders[].legs`), and after finalisation `legPaymentLinks(db, {companyId, saleEventId})` gives the
   `transaction_payment` row `(transactionId, paymentNr)` it became, by the frozen D-643 numbering rule.
4. **AC-Z.31:** item 6's cash `sale.tender_taken` legs fall under `requireDrawerSession` (U-T4, or U-T12, D-681).
5. **D-653 limit, stated:** with `requireDrawerSession` **off**, a cash leg taken outside any drawer session but finalised inside one is counted in the
   finalising session's expected cash and **never** in `cashOutsideSessionsMinor`. With it **on**, AC-Z.31 refuses such a leg, and the case cannot occur. CONTRACT §7.x (U-T0) states this.
6. **Lock order (D-684, item 7 D-650):** `sale.tender_taken` takes `consecutive_number_counter` `FOR UPDATE` (via `lockCompanyCounter`) first, then appends, in the same order as
   `finaliseSale` and the Z/drawer writes. So a Z's held-leg snapshot and a leg are totally ordered. `sale.started`, `line_added/changed/removed`, `parked`, `resumed` and
   `part_declared` **do not** take the lock. They move no money, and their only race with a Z is an order that becomes active just after the V2 check,
   which rolls into the next period. That is the specified behaviour.
7. **Migration:** item 7 takes `0012` (CHECK only). Item 6 is `0013` (D-677). Each is separate.
8. **G-Z1:** `sale.line_changed`/`sale.line_removed` (U-T3a) are the source item 7's `reportCorrLines` waits for.

---

## 8. AC → unit map (all 34 land; none deferred, eight are partly blocked)

| AC | Unit(s) | Blocked on |
|---|---|---|
| AC-1 | U-T3b (U-T2 read isolation) | U-A7a, AC-Z.31 |
| AC-2 | U-T3a | U-A7a, AC-Z.31 |
| AC-3 | U-T3b; display U-T10a | — |
| AC-4 | U-T3b | the D-592 answer may move it (U-T8a) |
| AC-5 | U-T3b; UI U-T10a | — |
| AC-6 (A-1) | S-T1 proof; U-T2; U-T3b (edits, park); U-T4 (taken leg); U-T5 [C] (paid and declared parts) | — |
| AC-7 | S-T1; U-T2; U-T4 (finalise after catalogue edits) | — |
| AC-8 | U-T3b, U-T4 | — |
| AC-9…AC-11 [C] | U-T5 (AC-11 UI: U-T10b) | — |
| AC-12 [C] (A-2) | S-T2; U-T4 (K2–K5); U-T5 (K1) | — |
| AC-13, AC-14 [C] | U-T5 | — |
| AC-15 | U-T4 (`evenShares`, order); U-T5 (on a part) | — |
| AC-16 | U-T4; UI U-T10b | — |
| AC-17 (A-3) | U-T4 | — |
| AC-18 | U-T4 | — |
| AC-19 | U-T4 (freeze); U-T5 (no re-partition); UI U-T10b; **exit U-T8b** | exit: the D-592 answer |
| AC-20 | U-T0 (shape); U-T4; U-T10b (no reference field) | — |
| AC-21 | U-T3b (park/resume/switch); U-T4 (S2, even, by amount); U-T5 (S1, by item) | — |
| AC-22 | U-T3b (clear rule); U-T5 (after paid parts); gate U-T8a | the gate: the D-592 answer |
| AC-23, AC-24 | U-T6 | — |
| AC-25 | U-T3b/U-T4 (to the recommendation); re-checked in U-T8a | the D-592 answer may move it |
| AC-26, AC-27 | **U-T8a**; fail-closed refusal half in U-T3a (D-647) | the D-592 answer; U-A4a/U-A4b |
| AC-28 (A-4, A-5) | U-T2 (read, day boundary); U-T12 (Z variants) | item 7's Z units |
| AC-29 | U-T0 (asserts); U-T1 + U-T1s (CHECK, `EVENT_TYPES`, mapping, `saft_event_type`) | lane saft's codes |
| AC-30 | U-T3a (source scan); U-T9 (route table) | — |
| AC-31 | U-T10a (fake); U-T11 (server) | U-A7c; U-T9's S-1s |
| AC-32 [C], AC-33 | U-T10b (fake); U-T11 (server) | U-T9's S-1s |
| AC-34 | U-T11 | U-A7c, U-T9 (two S-1 answers), maybe U-T8a |

**Item 7 AC-Z.31 interplay limit (D-653):** recorded in note 5 of §7 and in CONTRACT §7.x. It is not an item-6 AC, so it is not marked met or unmet here.
**Shrink rule (D-593/D-639, D-683):** cut means U-T5 is removed whole, along with U-T10b's by-item flow, AC-32, the part target in U-T0/U-T9, and S-T2's K1. U-T0 then
freezes five event types, and U-T1/U-T1s carry five. The tally has not run, so the default is **build C and report value as unretired**.

---

## 9. Phase verification (Definition of Done for item 6)

1. Every unit: independent code review (security rubric on U-T3a, U-T4, U-T8a, U-T9), a verifier smoke as listed, and a local PGlite gate. A PG leg
   is **PG17-unproven** while CI billing is down (D-224), and that is said in RUN.md, never reported as passed.
2. The phase is "done" only when U-T11 passes on the rendered till in a real browser at both viewports (D-388). Until U-T9's two S-1 answers arrive, item 6
   can at most be **"built in-process, not exposed"**.
3. The checkpoint says plainly: C3 survives a real till restart only once a stored till DB exists (A-1). KR1.1/KR1.2 are unmeasured (S-3). Value is unretired.
   The S-5 defaults are unanswered. AC-34's "splits the bill" is a stretch under the shrink rule (D-593). SAF-T row 15 `refID` and row 29 are re-routed to unscheduled.

---

## 10. Risks

1. **Three writers on `service.ts`** (U-A7a → item 7 AC-Z.31 → U-T3a). Mitigation: a hard DoR. The modules are split out, so U-T4/U-T5 touch `service.ts`
   only for one-line delegations.
2. **The D-592 S-1 answer moves ACs** (AC-4, AC-19, AC-22, AC-25, AC-26). Mitigation: the `OrderActionPolicy` seam (D-647) makes any answer a U-T8a change, not
   a rework. The in-process default fails closed.
3. **Two S-1 answers gate every route** (D-592 and the D-421 route ask). Item 6 can stall at "built, not exposed". The UI work proceeds on the fake meanwhile.
4. **Item 7 still on V1** would make any open order block a Z. Mitigation: U-T9's DoR (D-648); U-T12 performs the switch if item 7's lane does not.
5. **The C3 promise is test-only** until a stored till DB is approved (A-1, item 13).
6. **PG17-unproven** (D-224): the CHECK migration, the rebuild queries and the counter lock on legs are exactly where PGlite and PG17 could diverge.
7. **Memory (B-4/D-435):** no unit touches `tests/core/*`. U-T7 runs alone. Crash tests use one PGlite per file.
8. **A frozen no-leg part after a K3 crash** (D-642, medium confidence) is a usability wart. S-T2 shows it concretely, and product-designer reviews it at U-T10b.
9. **Lane saft availability** for U-T1s, a merge requirement. If saft is busy, U-T1 waits in the queue, but U-T2 and U-T6 can still build on U-T1's branch.
10. **`orderSeq` vs a server sequence column** (D-641, medium). If S-T1's clock-regression case shows `orderSeq` is not enough, the migration grows a column (one migration, before U-T1 freezes).
11. **Client-minted ids** (`legId`, `partKey`): a client never mints a fiscal id (`saleEventId` is server-side, D-676), so a forged key can at most collide with the client's own legs.
