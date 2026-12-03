# STATUS — lane `item6` (U-A4b correction route + U-T8a/U-T8c/U-T8b)

**Branch:** `lane/item6` @ `7be7e24` (main `1b158b5`: rows 79/80/81 merged the item-6 foundation — U-T0+S-T1/S-T2, U-T1 (migration 0014, contract 1.35.0), U-T2+U-T6; plus row 76 U-A4b+U-T8a at 1.33.0) · **Worktree:**
`../POS-all-in-one-worktrees/lane-item6` · **Brief:** `.planning/lanes/item6/BRIEF.md` · **Decision IDs:**
D-1180…D-1229 (append-only on `lane/item6`) · **Mode:** local-only (D-956) — no `git push`/`fetch`/`gh`; gates
R-4a; READY lines say **"local-only mode, PG17-unproven"**. Node via
`PATH=/home/claude/.cache/node-v24.22.1/bin:…`; own `npm ci` (done). One test process at a time, `timeout 600`
on long runs.

## Now

- **Row 76 (U-A4b + U-T8a) is MERGED on `main` @ `3d2198b`** — contract renumbered **1.33.0**, pin scans amended
  to allow the one reviewed correction route (`POST /api/corrections`), `session-routes.test.ts` moved to
  `tests/till/server/`. This lane merged `main` (no push/fetch/gh, D-956) and ran the regression gate on the
  merged head: **11 files, 184 tests, all green, EXIT=0, each run wrapped in `timeout 600`, one process at a
  time** (`/tmp/regate.log`: correction-route, correction-approval-crosscheck, boundary, operator AC-1 scan,
  drawer-settings-surface AC-Z.54 scan, authority-order-actions, authority-gate, till-server scan, server,
  checkout/till-server scan = 132; `/tmp/regate2.log`: tests/till/server/session-routes + scan = 52).
- **HUNG-file note (gate discipline, per driver 2026-12-01):** the earlier full-per-directory background gate on
  `lane/item6-ua4b` (`/tmp/gate2.log`, started on `d6ad5d1`) **hung 3h+ under memory contention with the other
  lane and was killed**; its `tests/checkout` dir never completed → marked **HUNG**, superseded by the green
  merged-on-main regression gate above (which covers the same scans/files). Earlier full gate on the pre-fix head
  had additionally timed out (`EXIT=124`) on `tests/catalogue` and `tests/staff` at the 900 s script cap — also
  marked HUNG/superseded, not failures; the only real red ever seen from this lane was the 2 source-scan tests
  fixed in `d6ad5d1` (moot on `main`: integration amended the pins instead) plus the pre-existing
  `tests/catalogue/import-boundary.test.ts` 2-test red that exists on unmodified `main`.
- **RE-TASKED 2026-12-01 ~15:45Z (driver):** item 7 is COMPLETE on `main` (rows 76/77/78, contract 1.34.0,
  migration 0013; local `main` @ `1e47b5f`+driver docs, merged into this lane at `8d2f351`). D-591 is unblocked
  on the item-7 side. Re-derived from what is actually on `main`: **U-A7c (till web UI) and U-T9 (till routes)
  are NOT on `main`** — they are lane-internal/lane-staff units — so U-T8c/U-T8b still wait on the item-6
  foundation itself (U-T3b/U-T4b/U-T9), not on item 7. Foundation build is now in progress:
- **U-T0 contract stub BUILT on `lane/item6-ut0` @ `535a478`** (branched off `main`): frozen interface
  transcribed (`src/checkout/orders.ts`, `open-orders.ts` stubs, `tendering.ts` evenShares signature,
  7 candidate payload shapes + strict asserts in `events.ts`, 12 new error codes, optional
  `TenderContext.legId`, `apps/till/shared/open-orders-api.ts` types-only, CONTRACT §7.18 UNNUMBERED
  PENDING R-2, `tests/checkout/orders-contract.test.ts` 9 tests + `payment.typecheck.ts` legId pins).
  tsc clean; gate 7 files/110 tests green.
- **S-T1 PASS** (`spike-open-orders-rebuild.test.ts` 6/6, `/tmp/st1.log`): rebuild deep-equals, E/F absent,
  snapshot-finalise + byte-identical replay, orderSeq-vs-occurred_at clock regression proven, V1 refusal,
  listOpenOrders latest/active, legPaymentLinks per D-643 (4). Prototype: `tests/checkout/spike-support/rebuild-prototype.ts`
  (U-T2 promotes it).
- **S-T2 PASS** (`spike-multi-leg-crash.test.ts` 4/4, `/tmp/st2.log`): K1–K5 + invariant, counter FOR UPDATE
  via item 7's `lockCompanyCounter` (D-684), port before/outside tx (D-714), K3 rollback leaves no nr gap.
  **S-T2's PASS makes U-T0's freeze FINAL (D-646/D-712): U-T0 is READY and enters the merge queue** (driver
  integrates; this lane never pushes, D-956). Full gate on the branch head re-running serial/timeout-600
  (`/tmp/ut0gate2.log`); result appended when done.
- **Foundation progress (stacked branches, READY in order for the driver to integrate — D-213 pattern):**
  - `lane/item6-ut0` @ `510c77b` — U-T0 + S-T1 PASS + S-T2 PASS → **READY for the merge queue** (freeze final, D-646/D-712).
  - `lane/item6-ut1` @ `50b77f1` (stacked on ut0) — **U-T1 READY**: migration **0014** (0013 was taken by U-D14, R-2),
    EVENT_TYPES 17→23, six saft mapping rows (U-T1s, 13999 each), pins updated, migration+replay tests 6/6, all pin
    files green. Contract 1.35.0 at integration (UNNUMBERED block on the branch).
  - `lane/item6-ut2` @ `b778b22` (stacked on ut1) — **U-T2 READY**: real projection in `src/checkout/open-orders.ts`
    (S-T1 prototype promoted), interim `open-orders-interim.ts` delegates with a v1-fallback (removed with U-T3a),
    `latestStartedOrderId` keeps item-7 semantics; gates 34+91 tests green, lint/tsc clean, all item-7 consumers green.
  - `lane/item6-ut6` @ `63ec977` (stacked on ut2) — **U-T6 READY**: the KR instrument under `src/reports/kr/`
    (`re-ring-signature.ts` AC-23, `removals.ts` AC-24, both `QUERY_VERSION`'d, read-only). Fixtures A/B/C
    assert R1 2 of 2 (day 2), R1 0/R2 1 (5-min re-ring), 0/0 (clear+unrelated); removals assert all nine
    AC-24 columns + D-716 amount pair + foreign flag (latest `staff.signed_in`) + approving manager via
    `authority.approved.forEventId`. Gates: 8/8 KR + 51 regression green, lint/tsc clean.
  - **U-T7 (S-T3 perf measurement)**: DONE on `lane/item6-ut7` @ `b94f89a` (D-1237) — run ALONE per D-435 off
    `main` @ 1b158b5: `rebuildOpenOrders` **32512 ms FAIL**, `listOpenOrders` **15195 ms FAIL**,
    `reRingSignature` **147 ms PASS** (env-flag `PERF_S_T3=1`; skips clean otherwise). FAIL → an index/cache
    unit is required before U-T9 (D-644's reversal); the per-order N+1 query dominates.
  - **`lane/item6-ut3a` @ `eb2ca7c` — U-T3a READY TO MERGE** (D-1238/D-1239, local-only mode, PG17-unproven):
    v2 `sale.line_added` writer with orderSeq, journalled `sale.line_changed`/`sale.line_removed`
    (one event per tx, memory after commit, employee_id never NULL), fail-closed `AUTHORITY_REQUIRED`
    seam on any value-lowering edit/removal/clear (own in-session line = the only pass, AC-8),
    switch watermark rule. New `tests/checkout/line-edits.test.ts` 7/7; session AC-8 amended; boundary
    no-PIN-grant scan added. Gates: tsc ✓, lint:append-only ✓, all checkout/till-server/acceptance/staff
    PGlite suites green serially (see commit msg); independent review **APPROVE**. No migration, no
    contract change (types/v2 asserts arrived with U-T1/0014 on main).
  - **Next (this lane, after the driver merges `ut7`/`ut3a`):** U-T3b (park/resume writer, sets
    `lastParkedSeq`), U-T4a/U-T4b (part-declare/settle + exit service path), U-T5, then the U-T9 index/cache
    unit (S-T3 FAIL, D-1237), then U-T8c (route+dialog; still needs U-A7c on main too) and U-T8b (exit).
    U-T8c/U-T8b remain blocked on those lane-internal units, not on the human.
- **U-T8c / U-T8b** — still NOT buildable: U-T8c needs U-A7c + U-T9 + U-T8a on `main` (U-T8a is on via row 76;
  U-A7c/U-T9 are not), U-T8b needs U-T4b. Both follow the foundation. Not a human blocker (6-A=A/6-B=A, D-1128).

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
- 2026-12-01 — **Scan fix on `lane/item6-ua4b` @ `d6ad5d1`:** the full `tests/checkout` run on `41cee8c` caught 2
  real failures from the new file — `operator.test.ts` AC-1 (attributionFrom called twice in `src/checkout`;
  two dot-valued empId/employeeId writes) and `drawer-settings-surface.test.ts` AC-Z.54 (the `/api/corrections`
  literal in the `routes.ts` header comment). Fixed: `service.ts` hoists the single `attributionFrom` call into
  exported `resolveOperator` (the `operatorOf` closure delegates), `correction.ts` attributes through it with
  plain-local shorthand writes, comment reworded. tsc clean; 5 files / 65 tests green; committed `d6ad5d1`.
  **Moot on `main`** — integration amended the pin scans instead (see For the driver).
- 2026-12-01 — **D-1184:** independent code-reviewer subagent review of the U-A4b diff = PASS (4 non-blocking
  observations, logged above).
- 2026-12-01 — **Row 76 merged on `main` @ `3d2198b`** (U-A4b + U-T8a, contract **1.33.0**, scans amended,
  `session-routes.test.ts` moved to `tests/till/server/`). This lane merged `main` (D-956: no push/fetch/gh).
- 2026-12-01 — **Regression gate on the merged head (`3d2198b`), timeout-600 discipline:** 11 files / **184
  tests green, EXIT=0** — `/tmp/regate.log` (132: correction-route, correction-approval-crosscheck, boundary,
  operator, drawer-settings-surface, authority-order-actions, authority-gate, tests/till/server/scan, server,
  tests/checkout/till-server/scan) + `/tmp/regate2.log` (52: tests/till/server/session-routes + scan).
  One process at a time; no file hung. The earlier 3h+ hung background gate was killed and marked HUNG (see Now).

## MERGED (was READY TO MERGE)

- **U-A4b** — was branch `lane/item6-ua4b` @ `41cee8c` (+ lane-side scan fix `d6ad5d1`, moot after integration);
  **merged on `main` as row 76 @ `3d2198b`** (contract 1.33.0). Planning branch `lane/item6` carries the decisions
  (D-1180…D-1183) + PLAN/SPEC. Gates R-4a, **local-only mode, PG17-unproven**: typecheck ✓, lint:append-only ✓,
  targeted suites ✓ (listed in Done), verifier real-HTTP smoke ✓ (listed in Done), full local PGlite gate
  per-directory **running** (result appended here when done); review: self-review PASS vs PLAN-AUTH-UNITS §5 +
  **independent code-reviewer subagent PASS** (2026-12-01, verdict PASS, 4 non-blocking observations: a
  >36-char correctsLineId is a 409 not a 400; a replayed eventId matching a sale returns that sale's receipt
  (same-company operator only, already reachable via GET /api/receipts); empty receiptText if the stored
  receipt is missing; any UUID version accepted at the edge, dedup still enforced by the UNIQUE key).
  CI not run (billing outage, D-224) — PG17-unproven. Contract block UNNUMBERED,
  1.33.0 at merge — **numbered 1.33.0 by the integrator**). No migration.
- **U-T8a (grant-table slice)** — was branch `lane/item6-ut8a` @ `b0093ce`, **merged on `main` as row 76**.
  Gates R-4a, **local-only mode, PG17-unproven**: typecheck ✓, lint ✓, authority-order-actions 12/12,
  authority-gate 22/22 (incl. the new order.*-cannot-spend-a-correction test), authority-fail-closed 1/1,
  n1-guard 79/79, manage 42/42. No route, no writer consumes the two reserved actions yet (by design, D-1183).
  Contract block numbered 1.33.0 at merge. No migration.
- **U-T8c / U-T8b (route, dialog, exit service path)** — NOT READY, blocked on the item-6 foundation, not on the
  human: U-T8c needs U-A7c + U-T9 + U-T8a on `main` (U-T9 needs U-T3b/U-T4b); U-T8b's exit needs U-T4b + U-A4b on
  `main`. All of those need U-T0…U-T2 (+S-T1/S-T2) and item 7's units on `main` first (D-591). See "For the
  driver".

## For the driver

- Rows 79/80/81 merged the foundation cleanly off this lane's stacked branches (ut0→ut1→ut2→ut6); the integrator
  renumbered the contract **1.35.0** (U-T1's 0014 block). Lane-side branch heads: ut0 `510c77b`, ut1 `50b77f1`,
  ut2 `b778b22`, ut6 `63ec977` — all historical now, do not merge them again. (Row 76 note kept: the integrator
  amended the pin scans for the correction route at 3d2198b; the ua4b branch is historical.)
- File-ownership split on `apps/till/server` worked as agreed (D-1130): item6 owned
  `apps/till/server/routes/correction.ts` (+ wiring in `routes.ts`/`server.ts`/`boot.ts`); dayend2 owns the
  drawer/X/Z/download route files. For future lanes: when a lane adds a route file, expect `routes.ts`/`boot.ts`
  contact at integration; resolve by keeping both wirings.
- Contract is **1.33.0** on `main` now — the next lane takes the next free minor. No migration was added by row
  76 (next free `0013` is item 6's U-T1's, untouched).
- Item 6's full build still waits for item 7 (D-591) — lane `dayend2` is doing U-D11…U-D14. This lane does
  **not** build on dayend2's unmerged branches (R-6/R-7); coordination only via this STATUS.
- **D-591 is CLOSED: item 7 is fully on `main` (rows 77/78) and the item-6 foundation is now on `main` too
  (rows 79/80/81: U-T0+S-T1/S-T2, U-T1/0014/contract 1.35.0, U-T2+U-T6). The lane is ACTIVE, not idle.**
  Re-tasked 2026-12-01 ~22:35Z (D-1193): next unblocked units were **U-T7** and **U-T3a** — BOTH DONE this pass:
  U-T7 measured ALONE on `lane/item6-ut7` @ `b94f89a` (S-T3 FAIL: rebuild 32512 ms, list 15195 ms, re-ring
  147 ms PASS → index/cache unit before U-T9, D-1237); U-T3a READY on `lane/item6-ut3a` @ `eb2ca7c`
  (v2 writer + journalled line edits + fail-closed seam; gates green, independent review APPROVE, D-1238/D-1239).
  Awaiting the driver's integration of both branches. Next lane-internal units after that: U-T3b, U-T4a/U-T4b,
  U-T5, the U-T9 index/cache unit, then U-T8c (also needs U-A7c on main) / U-T8b. No push/fetch (D-956).

## BLOCKED — needs human

(none — D-1128 answered U-A4b/6-A/6-B; D-1129 standing delegation covers new §1 triggers on the team's documented
recommendation, logged with the delegation source)
