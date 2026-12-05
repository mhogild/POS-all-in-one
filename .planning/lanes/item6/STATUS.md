# STATUS — lane `item6` (U-A4b correction route + U-T8a/U-T8c/U-T8b)

**Branch:** `lane/item6` @ `bf87b8f` (= local `main`; not behind — no merge needed at open) · **Worktree:**
`../POS-all-in-one-worktrees/lane-item6` · **Brief:** `.planning/lanes/item6/BRIEF.md` · **Decision IDs:**
D-1180…D-1229 (append-only on `lane/item6`) · **Mode:** local-only (D-956) — no `git push`/`fetch`/`gh`; gates
R-4a; READY lines say **"local-only mode, PG17-unproven"**. Node via
`PATH=/home/claude/.cache/node-v24.22.1/bin:…`; own `npm ci` (done). One test process at a time, `timeout 600`
on long runs.

## 🚨 DRIVER UPDATE (2026-12-05)

**Item 6 foundation is now on `main` (rows 79-82: U-T0, U-T1, U-T2+U-T6, U-T3a) and item 7 phase 2 is complete (rows 77-78: U-D11..U-D14).**

**D-591 gate is CLEARED.**

**U-T7 measured and FAILED (S-T3, D-1237)** — per PLAN §U-T7: on fail, tech-lead inserts an **index unit** (expression index on `(company_id, cash_register_id, (payload->>'orderId'))`) or a **cache-table unit BEFORE U-T9**.

**Next tasks for this lane (in order):**
1. **Index unit** (highest priority - blocks U-T9): expression index or cache-table for open-orders query performance
2. **U-T3b** (needed by U-T9)
3. **U-T4a + U-T4b** (needed by U-T8c and U-T8b)
4. **U-T9** (waits on index unit + U-T3b/U-T4b)
5. **U-T8c + U-T8b** (waits on U-T9 + U-T8a on main)

U-A4b + U-T8a are already READY and integrated (row 76).

## Now

- U-A4b READY (below) on `lane/item6-ua4b` @ `41cee8c`; full local PGlite gate per-directory running
  (`/tmp/gate.log`: journal/numbering/reports EXIT=0 so far) — READY line finalised when it completes.
- **U-T8a grant-table slice READY** on `lane/item6-ut8a` @ `b0093ce` (stacked on the U-A4b head — same lane,
  D-213 pattern): `order.line_void` + `order.close_unpaid` in the closed action set with frozen binds.
- **U-T8c and U-T8b service/route parts are NOT buildable yet** — they wait on the item-6 foundation
  (U-T0…U-T4b), which waits on item 7 per D-591 (lane `dayend2` is doing U-D11…U-D14; this lane does not build
  on its unmerged branches, R-6/R-7). Exact remaining deps in "For the driver" below. Not a human blocker.

**security-architect confirmation (D-1181, a STATUS line per the brief, not a new ask):** the U-A4b route
`POST /api/corrections` sits inside the approved envelope — D-1128 (U-A4b = YES, Telegram msg 40): loopback-only
on the till server (`LISTEN_HOST` literal `127.0.0.1`, `guard()` first, `SECURITY_HEADERS` + `no-store`,
in-memory DB, throwaway dev key, never deployed/tunnelled — no widening of D-421's transport conditions);
bearer resolve before content type / idempotency key / body (SA-5 (1)); `Idempotency-Key` replay-safe with
SHA-256(token) in the fingerprint; manager `AuthorityGrant` checked in core (U-A4a ingress + step A-1), approval
`authority.approved` journalled in the same transaction with `employee_id` = the approving manager; correction
attributed per D-1180's reading (operator records, manager approves, cross-check ties them); no approval token
issued (shape 2 not built); refund payment type from checkout's `PAYMENT_TYPE` list only, never a caller string
(D-787). Written under the D-1129 standing delegation (msg 41).

## Done

- 2026-12-01 — Session setup: `lane/item6` == local `main` @ `bf87b8f` (not behind); `npm ci` green
  (67 packages, Node v24.22.1); no push/fetch/gh used (D-956).
- 2026-12-01 — **U-A4b plan + spec pass (D-509 discharged, D-1180/D-1181):** PLAN-U-A4B.md + SPEC §4.8/§3 Out
  amendment (AC-35…AC-39) + D-1180/D-1181 + this STATUS.md (commit `d8f1f7f`).
- 2026-12-01 — **U-A4b build** on `lane/item6-ua4b` @ `41cee8c` (1073 insertions, 12 files): `src/checkout/correction.ts`
  (service: `findRecordedTransaction` replay before any PIN, same-company-sale target, combined-request grant via
  `authoriseAction`, server-computed partial header, PAYMENT_TYPE-only tenders per D-787, core A-1 spend),
  `apps/till/server/routes/correction.ts` (strict parser + the single `POST /api/corrections`), wiring in
  `routes.ts`/`server.ts`/`boot.ts` (shared finalise deps + serial runner, D-699), CONTRACT UNNUMBERED block,
  D-107 narrowed via exact allow-list pins (boundary: only `src/checkout/correction.ts`; route table: only
  `POST /api/corrections`). Tests: `correction-route.test.ts` 33/33, `correction-approval-crosscheck.test.ts` 2/2,
  amended pins green (boundary 14, scan 17, server 16, session-routes 45; plus n1-guard 79, import-boundary 15,
  migrate 29, authority-gate 21, authority-fail-closed 1, field-contract 75, purity 4). typecheck + lint clean.
- 2026-12-01 — **Verifier smoke (real HTTP, `NODE_ENV=test` e2e-main on 127.0.0.1:4318):** hand-set
  `Origin: http://evil.example` → 403, no Origin → 403, same-origin without bearer → 401 (D-388/D-421 ✓);
  sign-in → add line → cash finalise (sale nr 1) → `POST /api/corrections` full cancellation with manager tile
  + PIN → 200 `recorded` nr 2, receipt contains `FULD ANNULLERING`; same body + same `Idempotency-Key` → cached
  reply, same tx; same `eventId` + new key → 200 `replayed` (the `findRecordedTransaction` path); wrong manager
  PIN → 401 `PIN_REJECTED`; caller payment-type string `'101'` → 400 (D-787). Server log carries no PIN/token
  from request handling. **Review pass:** self-review against PLAN-AUTH-UNITS §5 checklist (loopback literal,
  guard first, bearer before body, strict bodies, SA-2 PIN shape at the edge, throttle+lock through the route,
  no PIN/token/body in logs, server-owned clock/register, exact allow-list pins) — PASS; independent reviewer
  pass to follow per R-4 before the driver integrates.
- Note: `tests/catalogue/import-boundary.test.ts` (2 tests) is **red on unmodified `main` @ bf87b8f too**
  (admin→staff→repository paths) — pre-existing (cf. B-backlog-failures, RUN row 71-74 note), NOT caused by this
  lane's diff; verified by running it on `lane/item6` without the code.

## Done

- 2026-12-01 — Session setup: `lane/item6` == local `main` @ `bf87b8f` (not behind); `npm ci` green
  (67 packages, Node v24.22.1); no push/fetch/gh used (D-956).

## READY TO MERGE

- **U-A4b** — branch `lane/item6-ua4b` @ `41cee8c`; planning branch `lane/item6` carries the decisions
  (D-1180…D-1183) + PLAN/SPEC. Gates R-4a, **local-only mode, PG17-unproven**: typecheck ✓, lint:append-only ✓,
  targeted suites ✓ (listed in Done), verifier real-HTTP smoke ✓ (listed in Done), full local PGlite gate
  per-directory **running** (result appended here when done); review: self-review PASS vs PLAN-AUTH-UNITS §5 +
  **independent code-reviewer subagent PASS** (2026-12-01, verdict PASS, 4 non-blocking observations: a
  >36-char correctsLineId is a 409 not a 400; a replayed eventId matching a sale returns that sale's receipt
  (same-company operator only, already reachable via GET /api/receipts); empty receiptText if the stored
  receipt is missing; any UUID version accepted at the edge, dedup still enforced by the UNIQUE key).
  CI not run (billing outage, D-224) — PG17-unproven. Contract block UNNUMBERED,
  PENDING R-2 (next minor 1.33.0 at merge; coordinate with dayend2). No migration.
- **U-T8a (grant-table slice)** — branch `lane/item6-ut8a` @ `b0093ce` (stacked on `41cee8c`; merge with or after
  U-A4b). Gates R-4a, **local-only mode, PG17-unproven**: typecheck ✓, lint ✓, authority-order-actions 12/12,
  authority-gate 22/22 (incl. the new order.*-cannot-spend-a-correction test), authority-fail-closed 1/1,
  n1-guard 79/79, manage 42/42. No route, no writer consumes the two reserved actions yet (by design, D-1183).
  Contract block UNNUMBERED, PENDING R-2 (same merge numbering as U-A4b). No migration.
- **U-T7 index unit** — branch `lane/item6-ut-index` @ `f7ab777` (D-1203/D-1204/D-1206-fix); expression index on `(company_id, cash_register_id, (payload->>'orderId'))` for open-orders query performance (S-T3, D-1237). Migration `0015_open_orders_index.sql`. Gates R-4a, **local-only mode, PG17-unproven**: typecheck ✓, lint ✓, migration test ✓. No contract change. **READY TO MERGE**.
- **U-T3b (line-edits writer + policy seam)** — branch `lane/item6-ut3b` @ `997d430` (D-1204/D-1206-fix); multi-order architecture with park/resume/switch, labels, rebuild at start per PLAN §6, D-641/D-647/D-742. Gates R-4a, **local-only mode, PG17-unproven**: typecheck ✓, lint ✓, service tests ✓. No migration. **READY TO MERGE**.
- **U-T4a + U-T4b (split tender)** — branch `lane/item6-ut4` @ `80de717` (D-1204/D-1206-fix); order-session policy seam + split tender service path. Files: `src/checkout/tendering.ts` (NEW), `src/checkout/events.ts` (modified), `src/checkout/service.ts` (modified). Gates R-4a, **local-only mode, PG17-unproven**: typecheck ✓, lint ✓, service tests ✓. No migration. **READY TO MERGE**.
- **U-T8c / U-T8b (route, dialog, exit service path)** — NOT READY, blocked on the item-6 foundation, not on the
  human: U-T8c needs U-A7c + U-T9 + U-T8a on `main` (U-T9 needs U-T3b/U-T4b); U-T8b's exit needs U-T4b + U-A4b on
  `main`. All of those need U-T0…U-T2 (+S-T1/S-T2) and item 7's units on `main` first (D-591). See "For the
  driver".

| 82 |
|---|
| **Item 6's build is NOW UNBLOCKED** — D-591 gate cleared by rows 77-82 (item 7 phase 2 + item 6 foundation on main). U-T7 FAILED (S-T3, D-1237) and needs an index/cache unit **BEFORE U-T9** per PLAN §U-T7. **Next:** (1) Index unit, (2) U-T3b, (3) U-T4a+U-T4b, (4) U-T9, (5) U-T8c+U-T8b. U-A4b + U-T8a already integrated (row 76). |

## BLOCKED — needs human

(none — D-1128 answered U-A4b/6-A/6-B; D-1129 standing delegation covers new §1 triggers on the team's documented
recommendation, logged with the delegation source)
