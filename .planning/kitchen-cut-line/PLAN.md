# PLAN: item 8, kitchen ticket routing — same-device KDS overlay (option C)

**Level 2 artifact (phase 3).** Owner: tech-lead. **Written:** 2026-12-22 · **Branch:**
`research/item8-kitchen` (from `main` @ `6d134d4`) · **Decision IDs:** D-1454…D-1459 · **Inputs:**
`SPEC.md` (AC-K.1…K.14, on `main` @ `f996a9f`) + `RESEARCH.md` (this branch; S-K1 spike PASS) +
`DISCOVERY.md` (VALIDATED, NARROWED). **Contract today:** 1.35.0, migration 0016 — item 8 takes
**0017 + 1.36.0**, renumber at integration per LANES R-2 if another lane lands first.

**Shape of the build (option C, D-1331…D-1336):** one event type, one read route, one write route, one
overlay screen. Six units, strictly ordered — U-K1 touches the shared migration/contract pins and must
integrate **alone**; U-K2…U-K6 build on it. Concurrency: the server chain (U-K1→U-K3) and the web chain
(U-K4→U-K5) touch disjoint files after U-K3 freezes the DTOs, so at most **2 lanes** (RAM budget, LANES §6).

**CI commands for every unit** (root): `npm run typecheck && npm test` (vitest, both legs run in CI on
push — Postgres 17 leg green since D-1436), plus `apps/till/web`: `npm run typecheck` + `npm test` there,
plus the full Playwright suite in headless Chromium for UI units (deliberately out of CI, D-1443 — run it
locally, it is the real gate). Gates per LANES R-4: independent code-reviewer on the diff, verifier smoke
of the rendered till, CI green on both legs for the exact head.

---

## U-K1 — event type, migration 0017, contract 1.36.0 (schema unit; integrates ALONE)

**Owns:** `db/migrations/0017_kitchen_ticket_done.sql` (drafted number; renumber per R-2),
`src/contract/types.ts` (`EVENT_TYPES` +24th entry, `CONTRACT_VERSION` 1.36.0), `src/checkout/events.ts`
(`KITCHEN_EVENT_TYPE` + `assertKitchenTicketDoneV1`), `src/export/mapping-defaults.ts` (the 13999
pendingAdvisor row — **same commit**, `tests/export/contract.test.ts:107` hard-requires it),
`docs/CONTRACT.md` (header 1.36.0 + changelog + new §7.19 UNNUMBERED-pending-R-2 for the v1 payload),
`docs/ERD.md`, `tests/db/migrate.test.ts` (both applied lists + count 17n), `tests/db/role-separation.test.ts`
(count), `tests/checkout/open-order-events-migration.test.ts` (extended pin), new
`tests/checkout/kitchen-event-migration.test.ts` pinning EVENT_TYPES ↔ CHECK ↔ migration agreement.

**Frozen contract:** `kitchen.ticket_done` v1 payload = `{ orderId: uuid, orderLineId: uuid, orderSeq: int ≥ 1 }`
(the schema version lives on the journal row, `schema_version` 1, not in the payload — as shipped by
`assertKitchenTicketDoneV1`). Not transaction-bearing (no `transId`; `TRANSACTION_BEARING_EVENT_TYPES`
unchanged). Migration is CHECK-only, 0014's exact idiom: `DROP CONSTRAINT IF EXISTS` (generated + explicit
name) then wider `ADD CONSTRAINT` with all 24 names; no row writes, `0003`'s triggers untouched, same file
on PGlite and Postgres 17.

**ACs:** AC-K.5, AC-K.6, AC-K.7 (event-name half). **Tests:** migration applies on both legs; a
`kitchen.ticket_done` append is accepted and replayed with nothing materialised; malformed payload refused
by the assert before append.

## U-K2 — kitchen service (core, no routes)

**Owns:** new `src/kitchen/` (`service.ts`, `types.ts`, `index.ts`), `tests/kitchen/`. Depends on U-K1.

**Frozen contract:**
```ts
interface KitchenTicket { orderId, orderLineId, label: string | null, artId, description,
  quantity: number, options: readonly string[] /* descriptions */, addedBy, addedSeq, registerId }
class KitchenError extends Error { code: 'UNKNOWN_ORDER' | 'LINE_SETTLED' | 'ALREADY_DONE' | 'NOT_SIGNED_IN' }
createKitchenService(deps: { db, clock, ctx: TillContext, sessions: OperatorSessionRegistry }): {
  ready(): Promise<void>;                     // boot-loads the done set from journal_event
  tickets(): Promise<readonly KitchenTicket[]>; // rebuildOpenOrders(ctx) minus done, per RESEARCH §1
  markDone(orderId, orderLineId, operator: OperatorContext): Promise<{ eventId }>;
}
```
`markDone` first derives attribution from `attributionFrom(sessions, operator, {companyId, cashRegisterId})`
ONLY (an ended, idle, foreign or look-alike context → `NOT_SIGNED_IN`, before any read or append; the S-1
pattern of `src/checkout/service.ts` `operatorOf`). It then validates against the current open set (unknown
order → `UNKNOWN_ORDER` 404; an order that has since been **finalised** → `LINE_SETTLED` 409, AC-K.3; line
settled, paid by a part, or absent → `LINE_SETTLED` 409; already done → `ALREADY_DONE` 409), then appends in its own transaction
(`journal()` pattern, `src/checkout/service.ts:398`) and updates the in-memory done set **after commit**.
Refusals throw before any append — zero journal rows (AC-K.8).

**ACs:** AC-K.2, AC-K.3 (feed half), AC-K.4 (service half), AC-K.8. **Tests:** `tests/kitchen/service.test.ts`
— feed reflects line_added/changed/removed on next read; rebuild-identical after re-`ready()` (S-K1
pattern); done is a permanent per-line filter across finalisation; all four refusals write nothing
(snapshot witness); second done is ALREADY_DONE, no second event; idempotent replay.

**Running contract:** `markDone` is check-then-append, not atomic by itself — the service must run on the
register's shared serial runner. `tickets()` must be called after `ready()`.

## U-K3 — the two bearer routes + DTOs (server) — **DONE 2026-12-22, on `main` @ d5a60fc (D-1462 build, D-1463 integrate; CI 51002900028 + 51013060743 both legs green)**

**Owns:** `apps/till/server/routes/kitchen.ts`, `apps/till/server/shared/api.ts` (frozen
`KitchenTicketsDto` / `KitchenTicketDoneDto`), `apps/till/server/routes.ts` (spread + header comment),
`apps/till/server/server.ts` (wire the service at boot on the shared runner, like `dayEnd`), route-table
pin tests (`tests/checkout/till-server/` pattern). Depends on U-K2.

**Frozen routes:** `GET /api/kitchen/tickets` → `{ tickets: KitchenTicketsDto[] }` ·
`POST /api/kitchen/tickets/done` body exactly `{ orderId, orderLineId }` (400 otherwise) →
`{ eventId }` · both `auth: 'bearer'`. Error mapping like day-end's `DayEndRefusal`: 404/409 + Danish
support strings. **ACs:** AC-K.1, AC-K.3 (409 on settled), AC-K.4 (route half), AC-K.7 (route-table pins:
both routes present bearer; a test pins the exact 24-entry `EVENT_TYPES` set and refuses an
`auth: 'none'` kitchen route), AC-K.8. **Tests:** route tests over real HTTP (8/8 pattern of U-T8c):
register scoping, strict body, refusals, idempotent double-tap (server fingerprint + service 409); **must add a test that two CONCURRENT done calls
(`Promise.all`) give exactly one `kitchen.ticket_done` event and one 409 `ALREADY_DONE`** (proves the service
runs on the shared serial runner; U-K2's check-then-append depends on it). U-K3 maps `NOT_SIGNED_IN` like the
checkout routes do, wires `sessions` into the service, and passes the bearer's `OperatorContext` to `markDone`.

**As built (D-1462):** (1) the shared runner is a dep of the service (`KitchenDeps.serial`, as the checkout and drawer
services take it), so "one step at a time" holds inside the service and not only by how it is called. (2) The ticket on
the wire has `addedByName` (the tile name), **not** `addedBy`: like `GET /api/orders`, no employee id leaves. (3) It also
has `addedAt` (ISO, the journal's `occurred_at` of the line's `sale.line_added`). (4) The DTOs are in
`apps/till/shared/api.ts` (`KitchenTicketDto`, `KitchenTicketsDto`, `KitchenTicketDoneRequestDto`,
`KitchenTicketDoneDto`). (5) `UNKNOWN_ORDER` answers 404 `ORDER_NOT_ON_REGISTER`, the same bytes as the order routes.

**Three things to settle before U-K4 is built** (found while building U-K3, D-1462) — **ALL SETTLED 2026-12-22 (D-1465…D-1467):**
(a) **D-1465 (product-manager): no retention window** — a whole-finalised (paid) order's tickets leave the feed at
finalisation, exactly as AC-K.3/AC-K.14 pin; criterion 5 is met by the ≤5 s poll while the order is open.
(b) **D-1466 (security-architect): no PIN on overlay close** — instead `GET /api/kitchen/tickets` gets a validate-only
bearer mode that does not refresh the session, so an open kitchen screen no longer extends sign-in; the existing
idle sign-out closes the till as before (restrictive direction only, D-107 untouched).
(c) **D-1467 (tech-lead, measured): cache the `rebuildOpenOrders` result in `src/kitchen/service.ts`, keyed by the
register's journal event count (cheap index-only count per poll); rebuild only when the count changed — appends are
serialized on the shared runner, so count change is the exact invalidation signal. `markDone` always rebuilds fresh.
Re-measure with `tests/checkout/perf-open-orders.test.ts`'s seed (`PERF_S_T3=1`) in U-K4's test set.

## U-K4 — the KDS overlay (till web) — **DONE 2026-12-22, on `main` @ 57c19a4 (D-1468): `apps/till/web/src/kitchen/Kitchen.tsx` polls `GET /api/kitchen/tickets` every 5 s + on `visibilitychange`, one card per unsettled line (qty, description, modifiers, order label, added-by name, minutes-since-added from the journal's `addedAt`), "Færdig" POSTs done and clears the card on success / keeps it with the Danish error on refusal, close needs no PIN; header button `data-testid="kds-open"`; `App.tsx` opts the idle timer out while the overlay is open (display-only, AC-K.12). The two settled pre-points shipped in the same unit: the poll route is `validateOnly` (D-1466 — new `validateOperator` in `src/staff/session.ts`, `TillAuth.resolveNoRefresh`, wired in `server.ts`) and the feed caches the open-orders rebuild keyed by journal event count (D-1467 — `src/kitchen/service.ts`, `markDone` rebuilds fresh and invalidates). Gates: typecheck both apps green, targeted vitest 80/80 (incl. the D-1466 fake-clock idle test and the D-1467 cache-cost pin), till-web vitest 107/107, real-browser smoke in headless Chromium both viewports, CI both legs green on unit head 51036017057 and integrate head 51048035426.**

**Owns:** `apps/till/web/src/kitchen/Kitchen.tsx` (+ `copy` strings), `apps/till/web/src/ui/Till.tsx`
(header button `data-testid="kds-open"`, overlay mount), `apps/till/web/src/ui/App.tsx` (idle opt-out:
`useIdle(inTill && !kdsOpen, …)` — lifted state; display-only, 401 handling untouched), the web api
client method in `shared/api.ts` + `api/http.ts`. Depends on U-K3's frozen DTOs.

**ACs:** AC-K.9…AC-K.13 (V). Card: big type, description, quantity, modifier descriptions, order label,
added-by display name (resolve via the existing parkedBy-name pattern from `/api/orders`), minutes-since
added (from the line's addedSeq order time — the journal event's `occurred_at` is not in the DTO, so
minutes-since = client clock vs. the feed's per-ticket `addedAt` — **add `addedAt` (ISO) to the U-K3 DTO
now** so the card reads journal time, not the client clock). Poll ≤ 5 s + on `visibilitychange` to
visible. **Also carries the settled pre-points (D-1465…D-1467):** the poll route's validate-only bearer mode
(D-1466, `apps/till/server/`) and the journal-count-keyed rebuild cache in `src/kitchen/service.ts` (D-1467).
visible; new line appears without reload; "Færdig" → POST done → card leaves on success, stays + Danish
error line on refusal; no confirm modal, no layout shift (item-4 must-fixes); Danish strings, L-7 header
labels, both viewports.

## U-K5 — e2e + KR instrument extension — **DONE 2026-12-22, on `main` @ fb73a2d (D-1469): `apps/till/web/e2e/kitchen.spec.ts` (3 tests: AC-K.9…K.13 at both viewports — overlay lists open-order lines as cards with qty/options/label/added-by/minutes, poll adds a new line ≤ 5 s, Færdig clears on success, a refused tap keeps the card + shows the server's Danish 409 text, a paid order's tickets leave the feed at finalisation; plus the AC-K.12 idle test proving the client sign-out is opted out while the overlay is open and fires again after close) and `kr-instrument.spec.ts` extended to 13 orders (10 baseline + 3 kitchen-bound, overlay closed during the timed leg per RESEARCH §4). Gates: till-web typecheck + vitest 107/107, full Playwright suite 76/78 in headless Chromium (the 2 failures are the pre-existing U-T4c `toBeInViewport` flake, reproduced on a clean `main` worktree — D-1469), kitchen.spec 3/3, KR 1/1 with median 663 ms / p90 678 ms / 0% discrepancy / 0 wrong tender against the 645/656 ms baseline (D-1438); CI both legs green on unit head 51073800259 and integrate head 51088121029.**

**Owns:** `apps/till/web/e2e/kitchen.spec.ts`, `apps/till/web/e2e/kr-instrument.spec.ts` (add 3
kitchen-bound scripted orders to the timed leg). Depends on U-K4.

**ACs:** AC-K.9…K.13 proven in headless Chromium both viewports; full till suite green (the suite is the
real gate — out of CI by design, D-1443). KR harness stays green with the 3 added orders; medians reported
against the 645/656 ms baseline (D-1438); RESEARCH §4: the poll never runs during the timed leg.

## U-K6 — exit-gate verification (AC-K.14) — **DONE 2026-12-22 (D-1470)**

**Owns:** nothing in code — the verifier's real-browser run: ring 3 scripted orders incl. modifiers on
the real till server, open the KDS overlay, all unsettled lines visible; finalise one order → its lines
leave the feed; Færdig clears one (D-388). Recorded in the item's OUTCOME.md at checkpoint.

**Verdict 2026-12-22 (main @ 70b17fe, headless Chromium 153 via `~/.cache/pos-chromium-libs/env.sh`, real
till server `apps/till/server/e2e-main.ts` on 127.0.0.1):** `kitchen.spec.ts` **3/3 green** — both SPEC §4.7
viewports (1180×820, 1024×768) ran the AC-K.14 scenario end to end (2 lines incl. a Havre modifier on a
parked order + 1 line on the active order → 3 cards visible with qty/label/added-by; poll adds a new
line ≤ 5 s; refused Færdig keeps the card and shows the Danish 409; live Færdig clears one; finalising the
active order empties the feed) plus the AC-K.12 idle opt-out test. Full till Playwright suite on the same
run: **76 passed / 2 failed** — the 2 failures are the known pre-existing U-T4c `toBeInViewport` flake
(`tender.spec.ts:209`, viewport ratio 0.27, reproduced on clean `main` in D-1469), not kitchen-related.
AC-K.14 **VERIFIED**. Evidence in `.planning/kitchen-cut-line/OUTCOME.md`.

---

## Integration order and collision surface

1. **U-K1 alone** (migration + contract bump integrate solo per R-2/D-213).
2. U-K2 → U-K3 (server chain; shared files: `routes.ts`, `server.ts`, `shared/api.ts` — serialized).
3. U-K4 after U-K3's DTO freeze; U-K4 and U-K2/U-K3 touch disjoint files (`apps/till/web/**` vs
   `src/kitchen/**`, `apps/till/server/**`), so 2 lanes max.
4. U-K5 last (needs the UI); U-K6 is verification, no code.

**Shared-file pins every unit must re-grep** (R-2): `tests/db/migrate.test.ts`, `tests/db/role-separation.test.ts`,
`docs/ERD.md`, `docs/CONTRACT.md` (header, changelog, § numbers), `src/contract/types.ts`,
`tests/export/contract.test.ts`, `tests/compliance/*`, route-table pins. **Driver-only files** (R-3) stay
with the driver: ROADMAP.md, LANES.md, RUN.md.

## Out of scope (SPEC §4, unchanged)

Networked second-tablet KDS (S-1, TM-F1/F2) · printers · per-category routing config · multi-station /
bump / timers / colour ageing · manager PIN on the done tap · tender data on tickets · any change to
PROJECT §7 criterion 5.
