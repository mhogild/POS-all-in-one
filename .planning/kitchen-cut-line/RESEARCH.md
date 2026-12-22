# RESEARCH: item 8, kitchen ticket routing — same-device KDS overlay (option C)

**Level 2 artifact (phase 2b, read-only exploration + spikes).** Owner: tech-lead. **Written:** 2026-12-22 ·
**Branch:** `research/item8-kitchen` (from `main` @ `6d134d4`) · **Decision IDs:** D-1454 (range D-1454…D-1459
reserved for this phase; next free after D-1453) · **Input:** `.planning/kitchen-cut-line/SPEC.md` (AC-K.1…K.14,
§9's research handoff, on `main` @ `f996a9f`, D-1453) + `DISCOVERY.md` (VALIDATED, NARROWED, D-1330…D-1336).

Everything below was verified against `main` @ `6d134d4` by reading the code and running one spike; line
references are to that head.

---

## 1. S-K1 — the ticket-shape spike: RUN, PASSED

**Question (SPEC §9):** can the AC-K.1 ticket list be rebuilt from `journal_event` alone after a simulated
restart and diffed byte-identical against the in-memory projection?

**What ran:** a temporary vitest spike (deleted after the run; the shipped assertions land with the build
units) over the real harness (`tests/checkout/checkout-fixture.ts`): two open orders, three lines
(`Caffè latte` stor ×2 with a `Havre` option, `Espresso`, `Cappuccino` with `Havre`), then
`ticketsOf(rebuildOpenOrders(db, CTX))` compared across two consecutive rebuilds and against the live
service's `openOrders()` read. Result: **PASS** — the rebuilt ticket set is identical across re-rebuilds
(simulated restart), contains exactly one ticket per unsettled line, and agrees with the live read on
order ids and line counts. This extends the already-proven projection identity
(`tests/checkout/open-orders.test.ts:192` — "the rebuilt `OpenOrder[]` deep-equals the writer-held state";
`open-orders-restart.test.ts`) to the *ticket shape*.

**Findings that shape the build:**

1. **The feed is a pure read.** `rebuildOpenOrders(db, { companyId, cashRegisterId })`
   (`src/checkout/open-orders.ts:148`) reads only `journal_event`, `journal_transaction`,
   `transaction_payment`, `employee` — register-scoped by construction (foreign-register orders can never
   appear, so AC-K.8's "foreign register" refusal reduces to "unknown order" → 404). Tickets =
   `orders.flatMap(o => o.lines)` minus the done set (§2). No new stateful model — D-1332 honoured.
2. **Ordering correction, caught by the spike:** `addedSeq` is **per-order** (each order's `orderSeq`
   restarts at 1), so AC-K.1's "newest first by `addedSeq`" applies *within* an order; across orders the
   recency key is the order's `sale.started` event_id (UUID v7, D-788), which is exactly the order
   `rebuildOpenOrders` already returns (newest-started first). So: orders in returned order, lines within
   an order sorted by `addedSeq` desc. Never `occurred_at` (D-641). The SPEC's AC-K.1 wording stands; this
   note pins its reading.
3. **The just-finalised window needs no extra query.** Settled iff `journal_transaction.id =
   saleEventId` (F16): a whole-finalised order is absent from the rebuild, and a paid part's lines are
   removed from its order's open set — so AC-K.3's disappearance rule is exactly "what the projection
   returns, minus done". While an order is open (including between split legs) its unsettled lines are in
   the feed, which is the window criterion 5 needs (ticket reaches the kitchen *before* payment).
4. **The done set is one more predicate on the same table:**
   `SELECT payload->>'orderLineId' FROM journal_event WHERE company_id=$1 AND cash_register_id=$2 AND
   event_type='kitchen.ticket_done'` — a handful of rows per register per day, loaded at boot, updated in
   memory after each successful append. Rebuild-identical by construction.
5. **One-statement rule carries over (U-T7b):** the rebuild's `unfinished` CTE already picks the register's
   open orders before reading rows; the done query is a second small indexed read on the same snapshot. No
   table statistics exist on PGlite, and neither statement needs them.

## 2. The event type, migration and contract pins (AC-K.5…K.7)

All verified on `main` @ `6d134d4`:

| Pin | Location | What item 8 adds |
|---|---|---|
| Event-type CHECK (23 types today) | `db/migrations/0014…0016` pattern; next free **0017** (0016 = U-T14 variant SKU) | CHECK-only migration, `DROP CONSTRAINT IF EXISTS` ×2 + wider `ADD CONSTRAINT` with 24 names (0014's exact idiom; no row writes, triggers untouched) |
| `EVENT_TYPES` const (23 entries) | `src/contract/types.ts:152` | + `'kitchen.ticket_done'` → 24; `EventType` derives |
| Migration pins | `tests/db/migrate.test.ts` (applied lists, count `16n` → `17n`), `tests/db/role-separation.test.ts` (count) | add `0017_kitchen_ticket_done` + bump counts |
| Contract version | `src/contract/types.ts:346` `CONTRACT_VERSION = '1.35.0'` → **1.36.0**; `docs/CONTRACT.md` header + changelog + the version-match test | bump in the same integration as the migration (R-2) |
| Contract § | `docs/CONTRACT.md` §7.18 is the last §7.x | new §7.19 (UNNUMBERED until merge, R-2) documenting `kitchen.ticket_done` v1 payload |
| ERD | `docs/ERD.md` names every migration file (`tests/compliance/field-contract.test.ts` pins) | name `0017` |
| Export mapping pin | `tests/export/contract.test.ts:107`: `Object.keys(PENDING_ADVISOR_MAPPING.eventType).sort()` must equal `[...EVENT_TYPES].sort()` | **hard gate:** the mapping row `'kitchen.ticket_done': { predefinedBasicID: '13999', basicDesc: 'Kitchen ticket marked done' }` (`pendingAdvisor`, S5-34 interim default, D-1333) must land in the SAME commit as the EVENT_TYPES change, in `src/export/mapping-defaults.ts` (the only file allowed to name a `1xxxx` value) |
| Append path | `src/journal/repository.ts` `append()` — `saft_event_type` NOT NULL (F-9) holds the event-type name verbatim; `saft_predefined_basic_id` null (item 16 maps the pointer) | no change; the writer just passes the new type |
| Event-shape pattern | `src/checkout/events.ts` (`OPEN_ORDER_EVENT_TYPE`, assert builders) | new `KITCHEN_EVENT_TYPE = { ticketDone: 'kitchen.ticket_done' }` + `assertKitchenTicketDoneV1` payload check (schemaVersion 1; payload `{ orderId, orderLineId, orderSeq, registerId? }` — see PLAN U-K2) |
| Open-order-events migration test | `tests/checkout/open-order-events-migration.test.ts` pins `OPEN_ORDER_EVENT_TYPE` ↔ CHECK agreement | extend for the kitchen type |

Not transaction-bearing: `kitchen.ticket_done` carries no `transId`; `TRANSACTION_BEARING_EVENT_TYPES`
unchanged; replay materialises nothing from it (same as the drawer and open-order events).

## 3. The route and service layer (AC-K.1…K.4, K.7, K.8)

- **Route module pattern:** `apps/till/server/routes/day-end.ts` (195 lines) is the template — its own
  module exporting `kitchenRoutes(): Route[]`, spread into `ROUTES` in `apps/till/server/routes.ts`,
  disjoint from item 6/7 modules. Both routes `auth: 'bearer'`; server.ts resolves the token before
  content-type, idempotency or body (SA-5 (1)); POST idempotency fingerprint is server.ts's, so a double
  "Færdig" tap is also caught there — the service's own 409 is the semantic backstop (AC-K.4).
- **Strict body:** `object(body, ['orderId', 'orderLineId'])` + `LOWER_UUID` checks → 400 before any
  service call; unknown/malformed id → 404 via `id()`-style validation. Refusals journal nothing
  (AC-K.8; day-end's `call()`/`DayEndRefusal` mapping pattern, D-938).
- **Service:** a small `src/kitchen/service.ts` holding the done set (boot-loaded from the journal query
  in §1.4) + `tickets()` over `rebuildOpenOrders` (or the checkout service's in-memory `openOrders()`,
  which is journal-rebuilt at boot — U-T3b, and equals `listOpenOrders`; the route can take it from
  `checkout` directly, avoiding a second query path) + `markDone(orderId, orderLineId, operator)`:
  validate order exists in the current open set → line unsettled → not already done, else 404/409/409;
  then `deps.db.transaction(tx => append(tx, …))` (the `journal()` pattern at `src/checkout/service.ts:398`),
  in-memory done-set update only after commit. Payload v1: `{ schemaVersion: 1, orderId, orderLineId,
  orderSeq }`; register and operator come from the row's own columns (`cash_register_id`, `employee_id`).
- **Route-table pins:** `apps/till/server/routes.ts` header documents the whole API; adding the two
  kitchen routes is a review event (S-1 surface rule) — both are bearer reads/writes inside the existing
  tenancy boundary, same posture as U-T16's read-only route (security PROCEED e0b10bd): no auth-model
  change, no bind change, no new secret, D-107 untouched (a done tap is not a correction — SPEC §3).

## 4. The screen (AC-K.9…K.13)

- **Overlay pattern:** `apps/till/web/src/day-end/DayEnd.tsx` rendered from `Till.tsx:636`
  (`<DayEnd api={api} start={dayEnd} onDone={…}/>`), opened from header buttons (`Till.tsx:538-544`,
  `data-testid="dayend-open"` etc.). The KDS overlay is the same shape: a `kitchen/Kitchen.tsx` with a
  `data-testid="kds-open"` header button, cards per ticket, one `data-testid="kds-done-<orderLineId>"`
  "Færdig" button per card.
- **Idle opt-out (AC-K.12):** `useIdle(inTill, idleSeconds, …)` is wired in `App.tsx:45`. The KDS overlay
  lives inside `<Till>`, so the cleanest opt-out is a screen-local state in `Till` lifted to `App` (or a
  tiny context): while the overlay is open, the idle callback is suppressed — **display-only, never auth**
  (D-1335): the bearer session still expires server-side and any 401 still signs out; the opt-out only
  stops the *client* timer. Implementation: `useIdle(inTill && !kdsOpen, …)`.
- **Polling (AC-K.11):** fixed interval ≤ 5 s (`setInterval` in the overlay's `useEffect`, cleaned up on
  close) + re-fetch on `visibilitychange`/`focus`. The poll sends the bearer token; it does **not** keep
  the server session alive forever — that constraint (useIdle's comment) applies to the idle timer, and
  the server session refresher is separate; the overlay must not bypass the 401 handling in `http.ts`.
- **KR harness impact (SPEC §9, third item):** `apps/till/web/e2e/kr-instrument.spec.ts` (one
  `test()` driving 10 scripted orders) never opens the KDS overlay, so the ≤ 5 s poll cannot add latency
  to the measured first-tap → tender-confirmed leg — the 645/656 ms medians (D-1438) are undisturbed.
  Adding the 3 kitchen-bound scripted orders (SPEC §1 instrument) is a PLAN unit, not research.

## 5. Open items research does NOT close

- **S5-34 / S5-35** (advisor, S-5): interim defaults stand (journal the done action, 13999; no pro-forma
  duty). GA blockers only — SPEC §5/§6.
- **KR3.4 tally / shrink rule** (human's, S-3, D-1334): untouched.
- **Networked KDS** (second device): S-1, loopback-only bind (E8, D-437, TM-F1/F2) — out of M1 scope.
- **Zero kitchen code on `main`** (E4) — re-verified 2026-12-22: no `kitchen`/`KDS`/`ticket` identifiers
  under `src/`, `apps/`, `docs/` outside this planning dir.

## 6. Verdict

**Feasibility retired for option C.** The ticket feed is a pure read of the already-proven journal
projection (S-K1 spike PASS), the done action is one CHECK-only migration + one append + one mapping row
in the same integration, both routes fit the existing bearer route-table pattern, and the screen fits the
existing overlay + `useIdle` pattern. No new stateful model, no new attack surface, no schema beyond the
event-type CHECK. PLAN.md sequences the build.
