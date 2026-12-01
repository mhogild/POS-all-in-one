# STATUS — lane `item6` (U-A4b correction route + U-T8a/U-T8c/U-T8b)

**Branch:** `lane/item6` @ `bf87b8f` (= local `main`; not behind — no merge needed at open) · **Worktree:**
`../POS-all-in-one-worktrees/lane-item6` · **Brief:** `.planning/lanes/item6/BRIEF.md` · **Decision IDs:**
D-1180…D-1229 (append-only on `lane/item6`) · **Mode:** local-only (D-956) — no `git push`/`fetch`/`gh`; gates
R-4a; READY lines say **"local-only mode, PG17-unproven"**. Node via
`PATH=/home/claude/.cache/node-v24.22.1/bin:…`; own `npm ci` (done). One test process at a time, `timeout 600`
on long runs.

## Now

U-A4b **built and committed** on `lane/item6-ua4b` @ `41cee8c` (off `main` @ `bf87b8f`; `main` had not moved at
gate time). Full local PGlite gate running per-directory in the background; READY line below once it's green.
Next: U-T8a / U-T8c / U-T8b per the item-6 PLAN (6-A/6-B = A per D-1128).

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

## READY TO MERGE

- **U-A4b** — branch `lane/item6-ua4b` @ `41cee8c`; planning branch `lane/item6` @ `d8f1f7f` carries the decisions
  (D-1180…D-1182) + PLAN/SPEC. Gates R-4a, **local-only mode, PG17-unproven**: typecheck ✓, lint:append-only ✓,
  targeted suites ✓ (listed in Done), verifier real-HTTP smoke ✓ (listed in Done), full local PGlite gate
  per-directory **running** (result appended here when done); review: self-review PASS, independent pass pending.
  CI not run (billing outage, D-224) — PG17-unproven. Contract block UNNUMBERED, PENDING R-2 (next minor 1.33.0
  at merge; coordinate with dayend2). No migration.

## For the driver

- File-ownership split on `apps/till/server` is working as agreed (D-1130): item6 owns the U-A4b route file
  `apps/till/server/routes/correction.ts` (+ one-line wiring in `routes.ts`/`server.ts`/`boot.ts`); dayend2 owns
  the drawer/X/Z/download route files. Both lanes merge `main` before gates — expect `boot.ts`/`routes.ts`
  contact at integration; resolve by keeping both wirings.
- U-A4b's diff amends two pin files lane staff owns — `tests/till/server/scan.test.ts` and
  `tests/till/server/session-routes.test.ts` — to an **exact allow-list** for `POST /api/corrections`, because
  D-107 lifts only for this reviewed route (D-1181). Lane staff is closed; flagging at integration.
- Contract: U-A4b carries an **UNNUMBERED, PENDING R-2** block; next free minor **1.33.0** — coordinate with
  dayend2 if it also needs one; the integrator numbers at merge. No migration (next free `0013` is item 6's
  U-T1's, untouched by this lane until then).
- Item 6's full build still waits for item 7 (D-591) — lane `dayend2` is doing U-D11…U-D14. This lane does
  **not** build on dayend2's unmerged branches (R-6/R-7); coordination only via this STATUS.

## BLOCKED — needs human

(none — D-1128 answered U-A4b/6-A/6-B; D-1129 standing delegation covers new §1 triggers on the team's documented
recommendation, logged with the delegation source)
