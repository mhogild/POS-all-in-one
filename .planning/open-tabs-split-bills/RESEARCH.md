# RESEARCH: item 6, an order that is not paid in one go

**Author:** tech-lead, 2026-10-31 · **Branch:** `research/open-tabs` (from `spec/open-tabs` @ `1b81d24`, with `main`
@ `271366e` merged in, so it reflects current code) · **Input:** `SPEC.md` (AC-1…AC-34) in this folder ·
**Decisions:** D-640…D-645 (`.planning/DECISIONS.md`; D-645 and the D-640/D-641 edits from the research review, 2026-10-31) · **Status:** asserted under ESCALATION §2. A reviewer checks it
before PLAN relies on it.
**Method:** read-only. Two `Explore` sweeps, plus direct reads of the files that carry the most weight. No code was
changed and no tests were run. Paths are relative to the repo root, and line numbers are against this branch's head.
**Not answered here, by design:** D-592 (S-1, which actions need a grant: security-architect) and S5-28…S5-33
(the advisor). Wherever a fact touches one of them, this document names the dependency and does not decide it.

---

## 1. The order session and finalise path, as built

| # | Fact | Where |
|---|---|---|
| F1 | **One order per *service instance*, not a map keyed by register.** `createCheckoutService(deps, ctx)` closes over one `let order = fresh()`. "One per register" (D-411) holds only because one instance serves one register. Calls are serialised through one promise chain (`serial()`). | `src/checkout/service.ts:122-139` |
| F2 | `fresh()` mints two UUID v7 values. The first becomes both `saleEventId` and `saleTransId`; the second becomes `orderId`. No DB counter is involved. The uuidv7 counter state is module-global and monotone only within the process. | `service.ts:124-130`, `src/checkout/ids.ts:17-53` |
| F3 | `recorded` is set to `true` straight after `finaliseSale` returns. It locks the order (`ORDER_LOCKED`) and only `next()` leaves it. D-434 (C): if `finaliseSale` commits and then throws something that is not a `FinaliseError` (a dropped connection, say), `recorded` stays `false`, and a retry **calls the payment port again**. Item 10's terminal must be idempotent on `saleEventId`. | `service.ts:105,152,226,268,368`; `DECISIONS.md` D-434 |
| F4 | `clear()` writes `sale.discontinued {orderId, orderLineCount, totalInclMinor}` only if `sale.started` was written, then calls `fresh()`. | `service.ts:352-363`, `src/checkout/events.ts:48,87` |
| F5 | **`updateLine` and `removeLine` journal nothing (D-406).** A quantity-only change keeps the snapshot. A variant or option change **re-snapshots from the current till view** under the same `orderLineId`. | `service.ts:333-350`; `src/checkout/pricing.ts:152-166` |
| F6 | **The operator is fixed at boot, not per request.** `TillContext {companyId, locationId, cashRegisterId, empId, employeeId}` is bound once. Every event gets `employee_id = ctx.employeeId`, and every payment gets `empId = ctx.empId` through `toFinalisePayments(legs, ctx.empId)`. The dev boot sets one synthetic employee. **D-579 (U-A7a)** plans to remove `employeeId`/`empId` from `TillContext` and pass an `OperatorContext` to every mutating method. | `service.ts:60-66,193,249-259`; `apps/till/server/boot.ts:59-75`; `DECISIONS.md` D-579 |
| F7 | **The till DB is in-memory, and no restart test can be built against it.** `createPGliteDriver()` takes no arguments, so no `dataDir` can be given. The boot mints random company, register and location ids every time. A type test and a source scan pin both facts. D-421 (the human's S-1-A answer) allows the local till server **only with an in-memory DB**: *"Any widening (… a stored DB …) is a **new** S-1 question."* | `src/db/pglite.ts:58`; `boot.ts:1-16,52-58`; `tests/checkout/till-boot.test.ts:152`; `tests/checkout/till-server/scan.test.ts:30`; `DECISIONS.md:5157` |
| F8 | §7.15 payloads: `sale.started {orderId, saleEventId}`; `sale.line_added` (full snapshot: `orderLineId, productId, variantId, artId, description, qnt "N.000000", unitPriceInclMinor, lineAmntInMinor, lineAmntExMinor, taxRule, options[{optionId, artId, description, deltaInclMinor, lineAmntInMinor, lineAmntExMinor}]`); and `sale.discontinued`. All asserts are strict. Each event gets a new `eventId` and its own transaction, with `saftEventType` = the type name and the predefined code null. | `events.ts:23-168`; `service.ts:186-202`; `docs/CONTRACT.md:1756-1777` |
| F9 | **`sale.line_added` v1 cannot rebuild a finalisable line.** `OrderLine` carries `artGroupId`, which reaches `transaction_line` (U-K6, D-161), and option `groupId`. **Neither is in the payload.** `toFinaliseLines` needs `artGroupId` on the variant line. | `src/checkout/types.ts:28-47`; `pricing.ts:177-222`; `events.ts:39-46,118-121` |
| F10 | **The journal has no recording sequence.** Reads order by `occurred_at ASC, event_id ASC`. `recorded_at` is a server stamp the caller cannot set. A clock that steps back between two events on one order (the reason `system.clock_adjusted` exists) would reorder them. | `src/journal/repository.ts:200-208`; `db/migrations/0001_event_core.sql:138-141` |
| F11 | `finaliseSale` takes **all tenders in one call**, in one DB transaction. Inside that transaction: an idempotency pre-check, then allocate `nr`, sign, render, append, lines, payments and projections. There is no partial-payment state in core. Σ tenders = header exactly, and Σ line incl/ex = header exactly. | `src/core/finalise.ts:13-16,1222-1248,1788-1800`; `src/core/money.ts:205-222`; `CONTRACT.md:1250-1302` |
| F12 | **Idempotency on `eventId`:** a repeat returns the stored row with `replayed: true` and draws no number. For a SALE it does not compare the body; the checkout service checks the total and line count itself. **`nr` is allocated inside the transaction, so a failure before commit draws no number.** | `finalise.ts:1796-1797,1678-1780`; `service.ts:269-278` |
| F13 | **Each payment's `empId` is free text (≤ 36 chars) and core does not check it.** Only the header's `employeeId`/`empId` pair is checked (exists, active, `emp_id` matches). So a different taker per payment needs **no core change**, only a different mapping in the service. `employee.emp_id` is immutable (D-463), so an `employee_id → emp_id` lookup at finalise time is stable. | `finalise.ts:623-635,1177,1458-1497,2153`; `db/migrations/0009_employee_master_data.sql:58-61,95` |
| F14 | **A rounding-only close is accepted.** Core knows nothing about `CASH_ROUNDING`. It checks only Σ tenders = header, with `amount_minor >= 0`. The cash port already returns `[CASH_ROUNDING]` alone for a due under 50 øre (D-424). So SPEC AC-17's fallback `CASH_LEG_ZERO` is **not needed**: no such refusal exists, and the D-639 fallback lapses. **The PLAN drops that sentence from AC-17.** Example: 10,25 paid as card 10,00, then a closing cash leg → card 10,00 + rounding 0,25 balances. | `finalise.ts:1239-1247`; `src/checkout/payment.ts:104-114`; `DECISIONS.md` D-424 |
| F15 | **Replay** re-appends every event verbatim (pass 1). It materialises only `TRANSACTION_BEARING_EVENT_TYPES = ['sale.finalised', 'correction.recorded']` (pass 2). `journal_transaction.started_at` replays as NULL (D-427). **Nothing reads pre-finalisation events back into an order**; the only readers are the writer, the export and one spike test. `BACKLOG.md:160` names "open order persisted across restart" as owed to items 6/7. | `src/core/replay.ts:38-51,89,214-217,594-635`; `tests/checkout/spike-prefinal-events.test.ts:180-204` |
| F16 | An order or part is **settled** if and only if a `journal_transaction` with `id = saleEventId` exists (`journal_transaction.id` = the event id). | `CONTRACT.md:1316`; `finalise.ts:1796` |

**What a rebuild needs that the journal lacks today:** (a) line edits and removals (F5); (b) `artGroupId` and option
`groupId` (F9); (c) an order-local sequence that does not depend on the wall clock (F10); (d) park, resume and labels;
(e) taken legs; (f) declared parts and their ids. Everything else is already recoverable from `journal_event`
columns and payloads: `orderId`, `saleEventId` (= `saleTransId`), `startedAt` (from the `sale.started`
`occurred_at`), the register, the adder (`employee_id`), and the line snapshot (F8).

## 2. Event-type plumbing (sizing the migration)

| # | Fact | Where |
|---|---|---|
| P1 | `EVENT_TYPES` has 14 names and `EventType` is derived from it. `CONTRACT_VERSION = '1.22.0'`, and a test asserts it matches the header of `docs/CONTRACT.md`. `SAFT_PREDEFINED_BASIC_ID` is **not** extended for new types (D-498). | `src/contract/types.ts:139-156,179,321` |
| P2 | The event type is constrained by a **CHECK, not an enum**: `journal_event_event_type_chk`, re-created in full by `0010` (which drops both its own name and the auto-generated name from `0001`). A new type means one migration that drops the CHECK and re-adds it with the full list. | `db/migrations/0010_employee_credential_and_auth_events.sql:89-122` |
| P3 | **Pins that move with a new type or migration:** `tests/db/employee-credential.test.ts:290` (`toHaveLength(14)`) and `:311-335` (one CHECK); `tests/db/migrate.test.ts:261,281,285` (applied lists, `toBe(11n)`); `tests/db/role-separation.test.ts:642`; `tests/export/contract.test.ts:97` (mapping keys = `EVENT_TYPES`). The renumber checklist is in the header of `0008`. The latest migration is `0011`, and **`0012` is free on every branch checked** (lanes saft-next, staff-ua2c, staff-ua5b, staff-next, spec/day-end, integrate/saft-uo1a). | listed paths; `git ls-tree` |
| P4 | **No new relation is needed** if open orders are a pure projection (D-644). That means no grants block and no `PRIVILEGE_MATRIX` entry. If a cache table is ever added, it needs both, because the matrix is fail-closed. | `tests/db/role-separation.test.ts:49-53,263`; grants pattern `0010:130-146` |
| P5 | `saft_event_type` is NOT NULL (`0008`). Every writer stores the **type name** as the pointer. The code lives on a `basics` row emitted per pointer from `PENDING_ADVISOR_MAPPING.eventType`, and an unmapped type is the gap `S5_MAPPING`. The three §7.15 types map to `13999` today, **each on its own row** (`basicID` is unique across types). | `src/export/mapping-defaults.ts:42-63`; `src/export/assemble.ts:844-869` |
| P6 | **F-7:** pre-finalisation events are exported but marked incomplete when `employee_id` is NULL and no `systemEmpId` is set. **The code is right; the docs are stale.** `service.ts:193` writes the D-438 dev employee, pinned by `tests/checkout/session.test.ts:260`. CONTRACT §7.15 (`CONTRACT.md:1774-1775`, "NULL until lane staff lands") has been stale since S-U2, and D-427 (3) was superseded by D-438. A CONTRACT erratum is queued for the integrator (§8). Item 6's types require `employee_id` (AC-29), so they add nothing to F-7. | `src/export/assemble.ts:875-878`; `src/export/types.ts:34` |
| P7 | **Collision.** Item 7's SPEC (`spec/day-end` @ `5ff1590`) adds `drawer.opened`/`drawer.closed` in its own migration (14 → 16, AC-Z.43, "next free number at READY"). Item 7 builds first (D-591). Item 6's migration then rebases onto 16 and lands at **22** with six new types. The two must never be merged into one migration across lanes. | `git show 5ff1590:.planning/day-end-reporting/SPEC.md` :379-380, :530 |
| P8 | **Item 7's Z needs item 6's events.** Item 7's `eventReport` map shows `reportCorrLines` as gap **G-Z1**: "line changes and removals before finalisation are not journalled (D-406); item 6 adds them". `sale.line_changed`/`sale.line_removed` are its source. | `5ff1590` SPEC :568 |

**Migration size:** one file (`0012` or later), with the CHECK only and no table, plus five or six test pins, the
`mapping-defaults` entries (lane saft owns the `basics` codes: a merge dependency, AC-29) and a minor CONTRACT bump.

## 3. Several payments on one sale

| # | Fact | Where |
|---|---|---|
| T1 | `PaymentPort<R>.tender(request, {dueInclMinor, currency, saleEventId})` returns approved legs or declined. **Both ports are pure**: they touch no DB, have no side effects and are keyed on nothing. `saleEventId` is documented as item 10's terminal idempotency key, but nothing uses it yet. The file is FROZEN (U-K2). | `src/checkout/payment.ts:1-48` |
| T2 | **The cash port can serve legs as it is,** if it is handed `dueInclMinor` = the leg amount. A non-closing cash leg that is a multiple of 50 øre yields one `CASH` leg. A closing cash leg (due = what remains) yields `CASH` + `CASH_ROUNDING`, or `CASH_ROUNDING` alone (D-612, D-424). The manual card port returns one `CARD_MANUAL` leg for exactly the due, or declined. | `payment.ts:96-134` |
| T3 | **What multi-leg changes:** (a) `TenderContext.dueInclMinor` is documented as "the order total, the signed header", so for a leg it must mean "the amount this leg covers". (b) There is no per-leg key: two legs of one sale share `saleEventId`, so item 10's terminal needs `(saleEventId, legId)`. (c) `toFinalisePayments(legs, empId)` stamps one `empId` on every payment, so it needs per-leg takers. (d) `nr` is `'1'…'n'` in array order, and the taken legs must come first, in the order they were taken. | `payment.ts:28-32,164-177` |
| T4 | The till server's idempotency (an `Idempotency-Key` header and a sha256 fingerprint, `IDEMPOTENCY_MAX = 256`) is **memory-only**. A leg retried after a restart is not deduplicated by the HTTP layer. | `apps/till/server/server.ts:130-149,181-191`; `BACKLOG.md:150` |

## 4. Operator attribution and authority

| # | Fact | Where |
|---|---|---|
| A1 | `OperatorContext {companyId, cashRegisterId, employeeId, empId, role}` is branded. `resolveOperator` checks the token, idle and register, and refreshes activity. `attributionFrom(registry, ctx, expected)` returns `{employeeId, empId}` or throws `session-ended` / `context-mismatch`. Sessions are memory-only (a restart signs everyone out) and **one per register**: a second sign-in ends the first (`switched`). **Nothing in `src/checkout` calls `attributionFrom` yet.** | `src/staff/session.ts:1-35,63-72,361,428-452` |
| A2 | The rule the brief cites as the server-owned clock is **D-499 (g)** ("`now` is server-owned"). D-499 (h) is the throttle gate: no route, IPC, UI or CLI may expose `signIn`/`verifyEmployeePin` before U-A2c. | `DECISIONS.md:5775`; `session.ts:21,33` |
| A3 | **Park and resume by another employee needs no new mechanism.** Each event takes `employee_id` from that call's `OperatorContext` (after U-A7a). Earlier `line_added` events keep their adder. The predicate "added in the current operator session" is decidable from the journal: the line's `line_added.employee_id` equals the operator, and the line was added after that operator's latest `staff.signed_in` on this register. The D-615 alternative, "added before the order was last parked", is also decidable from the journal using `orderSeq`. Which predicate applies is the S-1 answer, not ours. | derived from A1 and §1 |
| A4 | `lane/staff-ua5b` @ `c468f60` (not on main): `AUTHORITY_ACTIONS` is a frozen closed list (`correction.full_cancellation`, `correction.partial_refund`, `sale.void`, `sale.discount` (reserved), `staff.manage`), and its comment reads "Items 6 and 7 extend it". `AuthorityGrant` carries `grantId` (which becomes the approval's `event_id`), `action`, `forEventId`, `bind`, the approver and requester, `selfApproved`, and a 60 s TTL. `acceptBind` needs a bind shape per action. | `git show lane/staff-ua5b:src/core/authority.ts:20-55`; `…:src/staff/authority.ts:60-110` |
| A5 | **What `order.line_void` would need:** (1) append it to `AUTHORITY_ACTIONS`; (2) a bind shape, for example `{orderId, orderLineId}`; (3) **a new spend path outside `finaliseSale`**, because the core gate only maps the correction and void actions, following the `src/staff/manage.ts:154-187` pattern; (4) **one transaction holding two events**, `authority.approved` (`event_id = grantId`, `forEventId` = the removal's pre-minted event id) and `sale.line_removed`. Today `journal()` in the checkout service writes one event per transaction (F8), so this is new. | `lane/staff-ua5b`; `service.ts:186-202` |
| A6 | Status: **U-A2c** (the per-register throttle) is on `lane/staff-ua2c`, not main. **U-A7** is split into U-A7a (checkout attribution, edits `src/checkout/service.ts`), U-A7b (session routes), U-A7c (web) and U-A7d (approval dialog, NOT READY). The chain is U-A2c → U-A6 ∥ U-A7a → U-A7b → U-A7c (D-584). **U-A4a** (grant brand, core gate, closes D-107) and **U-A5b** (`staff.manage`) are on `lane/staff-ua5b`, not main. | `DECISIONS.md` D-579…D-584, D-581, D-599 |

## 5. Till UI and server surfaces that change

| # | Fact | Where |
|---|---|---|
| S1 | Web UI: `Till.tsx` (359 lines; order entry, basket, wiring), `Tender.tsx` (120; nothing preselected, cash "Præcist"/"Modtaget", a card confirmation), `Final.tsx` (115; the locked state, no void, refund or discount), plus `Basket.tsx`, `Sheet.tsx`, `parts.tsx`. **The in-browser fake** (`apps/till/web/src/api/fake.ts`) holds one order and must become multi-order. The web package's tests are not in CI. | `apps/till/web/src/ui/*`, `src/api/fake.ts:3` |
| S2 | `apps/till/shared/api.ts` (`TillApi`: `view, order, addLine, updateLine, removeLine, clear, finalise, next`; `OrderDto` with status `open|finalised`) and `dto.ts` (`toOrderDto`, `toTenderRequest`, strict parsing). Item 6 adds multi-order DTOs, park/resume, part and leg calls. | `apps/till/shared/api.ts:94-103`; `dto.ts:16-72` |
| S3 | Nine routes (`routes.ts:83-115`), strict bodies (`:41-80`), 127.0.0.1 hard-coded, an origin guard, and an `Idempotency-Key` with a fingerprint and a 409 on reuse. The header says a new route is a review event. | `apps/till/server/routes.ts`; `server.ts:42,153,181-191,224-235` |
| S4 | **D-421:** the S-1-A conditions hold until item 5's authentication, and widening any of them is a new S-1. **D-592/D-636:** no open-order route ships before the human's answer. D-581: U-A7b's route-table test pins that no correction route exists. So **every item-6 route waits on two things: the S-1 answer and U-A7b.** | `DECISIONS.md:5157`, D-592, D-636, D-581 |

## 6. Spike designs (not executed)

Both spikes are **test-only files** under `tests/checkout/`, not `tests/core/` (see the memory note in §7). Each uses
one in-process PGlite and closes it in `afterAll`.

**How the spikes write event types that do not exist yet (D-645).** `journal_event_event_type_chk` admits only
the 14 current types (`0010:89-122`). `JournalEventInput.eventType` is typed from `EVENT_TYPES`
(`src/journal/repository.ts:69`). `pos_app` cannot alter the table on PG. So after `migrate`, each spike **drops and
re-creates the CHECK in its own test DB** with the 20 candidate names. That is test-only DDL; on PGlite the test
connection is the single superuser. The spike casts the candidate type names locally (`as EventType`) at its own
`append` calls. **Each spike runs on the PGlite leg only and skips when `DATABASE_URL` is set** (precedent:
`tests/sync/verify-batch-rebuild.test.ts:31-35`). The real CHECK and its PG17 proof belong to the build's migration
unit. The spikes therefore do **not** wait for that unit. Each carries
its candidate payload asserts and the rebuild prototype inside the test file. No `src/` change. "Restart" means
D-640: drop the service instance and every in-memory structure, then construct a new one over the **same**
`DbDriver`. A real process kill is impossible on an in-memory DB (F7).

### S-T1: journal rebuild of open orders (C3). Size: 1 day

**Records**, via `append` with the candidate v1/v2 shapes (D-641), for one register:
1. Order A: `sale.started` → `line_added`×3 (v2, including a qty-3 line with an option) → `line_changed` (qty 3 → 2,
   full snapshot) → `line_removed` (one line).
2. Order B: `sale.started` → `line_added`×2 → `sale.parked {label:'4'}` by employee E1 → `sale.resumed` by E2 →
   `line_added` by E2.
3. Order C: `line_added`×2 → `sale.part_declared {saleEventId: P1, lines}` → real `finaliseSale(P1, …)` (the paid
   part) → `sale.part_declared {P2}` → `sale.tender_taken {P2, legId, CARD_MANUAL, 500}`, with an undeclared sibling
   line left open.
4. Order D: `line_added` → `sale.tender_taken` against the order's own `saleEventId` (an even split, one leg taken).
5. Order E: started, then discontinued (must **not** appear). Order F: finalised whole (must **not** appear).
6. A clock-regression case: one order whose `line_changed` has an **earlier** `occurred_at` than its `line_added`.

Between writing and rebuilding, **rename the variant, change its price and change its tax class** (AC-7).

**Replay function shape** (the prototype becomes `src/checkout/open-orders.ts` in build):
```ts
rebuildOpenOrders(db: Db, q: { companyId: string; cashRegisterId: string }): Promise<readonly OpenOrder[]>
// OpenOrder = { orderId, saleEventId, startedAt, label|null, parked, seq,
//   lines: OpenLine[] (OrderLine + addedBy + addedSeq), parts: DeclaredPart[] (saleEventId, lines, legs),
//   legs: TakenLeg[] (order-level), paidParts: { saleEventId, transactionId, nr }[] }
listOpenOrders(db, q) => { count, openInclMinor, takenMinor, orders: summary[] }   // AC-28, derived from the rebuild
```
It reads only `journal_event` (the register's pre-finalisation types), `journal_transaction` (settled iff
`id = saleEventId`, F16) and `employee.emp_id` (immutable, F13). It never reads the catalogue. It applies events per
order **by `orderSeq`** (D-641), not by `occurred_at`.

**C3 proof criterion (pass/fail):** (1) the rebuilt `OpenOrder[]` **deep-equals** the state the writer held: lines,
snapshots, amounts, labels, part status, taken legs and `addedBy`; (2) E and F are absent; (3) finalising the rebuilt
order C's remainder and order A whole after the catalogue edits gives payload lines equal to the add-time snapshot,
and the receipt re-derives byte-identically (AC-7, R-10); (4) the clock-regression order rebuilds correctly by
`orderSeq`, and a variant ordered by `occurred_at` is shown to fail, which proves D-641 is needed; (5) a v1
`line_added` on an open order is refused with a named error (D-641).

### S-T2: crash safety across several payments. Size: 1 day

**Mechanism:** a fault-injecting `DbDriver` wrapper (precedent: `tests/checkout/session.test.ts:179-205`) and a
counting spy on each `PaymentPort`. After each kill: restart (D-640), rebuild, assert, then retry the same request.

| Kill point (AC-12, AC-18) | Injected how | PGlite state left | Assert after rebuild and retry |
|---|---|---|---|
| K1 after `sale.part_declared` commits | throw from the next `transaction()` call | part_declared row; no leg; no transaction | the part's lines are frozen to it; the retry reuses its `saleEventId` |
| K2 after a non-closing `sale.tender_taken` commits, before the UI is answered | throw after the commit resolves | + tender_taken row | the leg survives; **a retry with the same `legId` writes nothing and the port is not called again** (D-643) |
| K3 closing leg approved by the port, `finaliseSale` fails before commit | throw inside the finalise transaction → rollback | as K2; **the counter is unchanged** (allocate is inside the transaction, F12) | no sale; the closing leg is untaken; staff re-confirm; the next sale's `nr` has no gap |
| K4 `finaliseSale` commits, then a throw (D-434 (C)) | wrap the transaction so it commits and then rejects | + `journal_transaction`, `transaction_payment`×N, `sale.finalised`, receipt | the part is settled; **a retry finds the transaction before calling the port** (port count unchanged) and returns `replayed: true` with the same `nr` |
| K5 the service returned and the response was lost | drop the return value | as K4 | as K4 |

**Invariant (all points):** every order line is on exactly one of {a finalised sale, open on the order, a declared
part}, never two and never none. Σ over settled parts of `lineAmntIn` + open = the order's inclusive total. Also in
S-T2: AC-17's rounding-only close (10,25 = card 10,00 + closing cash → `CASH_ROUNDING` 25 alone) finalises (F14);
each payment's `empId` = its taker; the header's `empId` = the finaliser.

### S-T3 (optional, measure only): journal at a year's size. Size: 0.5 day

Seed a synthetic register-year in PGlite, about 300 orders a day for 365 days (≈ 110 k orders, ≈ 600 k events), on a
quiet machine following the D-435 rule. Time `rebuildOpenOrders` (with only about 5 orders actually open) and the
re-ring and removals queries (SPEC DoR item 5). Pass: rebuild < 2 s; re-ring per register-day < 1 s. If either fails,
the PLAN adds a derived cache table (D-644 reverses at the cost of a grants block and a matrix entry) or an expression
index on `(company_id, cash_register_id, (payload->>'orderId'))`.

## 7. Risks and unknowns for the plan

1. **Two units rewrite `src/checkout/service.ts` (F6, A6).** U-A7a (lane staff) changes every mutator's signature.
   Item 6 turns the single order into many and journals edits. They must be **sequenced: U-A7a first.** Item 6
   service units build on `main` after U-A7a merges, or the PLAN states the merge order explicitly. Building item 6 on
   the boot-time `TillContext` and porting later means rework across every AC that names "the operator". The service
   should also be split: `open-orders.ts` (pure rebuild), `order-session.ts` (many orders), `tendering.ts` (legs).
   At 377 lines today, it would roughly triple in one file.
2. **Memory (D-435, B-4).** `tests/core/finalise.test.ts` and four other heavy files grow past 4 GB, probably from
   unclosed PGlite instances. Item 6 must not add to `tests/core/*`. New tests go under `tests/checkout/`, with one
   PGlite per file, closed. Any unit that touches `finaliseSale` ingress inherits the heavy-file run rule
   (one at a time, ≥ 7 GB free, a 5.5 GB cap). Item 6 needs **no core change** (F13, F14), so it should not trigger
   that rule.
3. **The shrink rule (D-593, D-639).** Cut, it removes the split-by-item unit, `sale.part_declared` (five types
   instead of six), the `DeclaredPart` branch of the rebuild, and S-T2's K1. It keeps S-T1, S-T2 K2…K5, the legs unit,
   park/resume and the queries. If the tally has not run when build starts, build everything (SPEC §4.7).
4. **Item 7 interplay (D-606 vs AC-28).** Item 7 builds first with **V1 (refuse)** as its default (spec/day-end
   AC-Z.46-V1). Under V1, once item 6 ships, any parked order blocks that register's Z, and an AC-19 walked-out payer
   blocks it **indefinitely** until the S-1 exit exists. Item 7's "checkout seam" must be a **DB-level function
   `(db, companyId, cashRegisterId)`**, not a call on the service instance (F1). **Item 7's SPEC already took this**
   (`spec/day-end` @ `5ff1590`, SPEC :344, :411: "the open-orders read is DB-level, over the journal"). `listOpenOrders`
   from S-T1 is the drop-in.
5. **Waits:** U-A7a gates the service units' attribution. U-A2c + U-A7b + the D-592 answer gate every route and the
   browser ACs (AC-31…AC-34). U-A4a + the D-592 answer gate AC-26/AC-27 (`order.line_void`). Lane saft gates AC-29's
   `basics` codes (merge dependency). U-A5b gates U-A7a's merge (D-579).
6. **The C3 promise in production is not real until the till DB is stored (F7, D-640).** Item 6 proves rebuild from
   the journal. Open orders actually surviving a till power cut need a stored database, which is a new S-1 under
   D-421 and belongs to item 13's territory. The checkpoint must say this plainly.
7. **PG17-unproven** while CI billing is down (D-224). The CHECK migration and the rebuild queries are exactly where
   a PGlite/PG divergence would show.

## 8. What the plan may assume

- Core needs **no change**: N payments, per-payment `empId`, rounding-only close and idempotent replay on `eventId`
  all exist (F11…F14).
- `PaymentPort` implementations are reused unchanged, handed the leg amount as `dueInclMinor`. Only `TenderContext`
  gains `legId` and its doc comment changes (D-643).
- The event set is the SPEC's six (five under the shrink rule), not merged, plus `sale.line_added` **v2** (D-641).
  One migration, CHECK only, no new relation (D-644).
- Open orders are a pure projection (`rebuildOpenOrders`). `listOpenOrders` is derived from it and is item 7's seam.
- Per-part ids follow D-642; leg idempotency follows D-643.
- The KR instrument files are `src/reports/kr/re-ring-signature.ts` and `src/reports/kr/removals.ts`, each with a
  `QUERY_VERSION` constant (D-644).
- AC-6/AC-12's "restart" is a service-instance restart over the same driver (D-640). **The PLAN amends SPEC AC-6/AC-12
  (SPEC.md:162 "stop the server process", :190 "Kill the process"), or records this reading in its AC map, before
  build.**
- **The PLAN drops AC-17's `CASH_LEG_ZERO` sentence** (F14): a rounding-only close is accepted, so the D-639 fallback
  lapses.
- The spikes widen the event-type CHECK in their own test DB only, on the PGlite leg (D-645). They do not wait for the
  migration unit.
- **CONTRACT erratum, queued for the integrator:** §7.15 (`docs/CONTRACT.md:1774-1775`) still says pre-finalisation
  `employee_id` is "NULL until lane staff lands". That is stale since S-U2 and D-438 (P6).

## 9. What nobody knows yet

- **D-592 (S-1):** which actions are gated, which predicate decides "someone else's line", the exit for a stuck
  order, whether "Ryd ordre" is gated. AC-4, AC-19, AC-22, AC-25 and AC-26 may move.
- **S5-28…S5-33 and inherited Q2/Q4 (advisor):** whether a split part's start and link are right, whether one
  receipt for N payers is lawful, whether park/resume are § 64 actions, whether taken legs are takings at Z.
- **Whether a stored till DB will be approved** (a new S-1 under D-421), and with what durability PGlite gives on a
  real power cut. That is not item 6's to spike, but the C3 promise rests on it.
- **The cost at a year's size** until S-T3 runs.
- **Whether item 7 adopts V2.** Until it does, item 6 ships into a Z that refuses on any open order.
- **How item 10's terminal keys a leg** (`(saleEventId, legId)` is assumed). The real terminal SDK is unknown.
