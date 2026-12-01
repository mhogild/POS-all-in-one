# STATUS — lane `item6` (U-A4b correction route + U-T8a/U-T8c/U-T8b)

**Branch:** `lane/item6` @ `bf87b8f` (= local `main`; not behind — no merge needed at open) · **Worktree:**
`../POS-all-in-one-worktrees/lane-item6` · **Brief:** `.planning/lanes/item6/BRIEF.md` · **Decision IDs:**
D-1180…D-1229 (append-only on `lane/item6`) · **Mode:** local-only (D-956) — no `git push`/`fetch`/`gh`; gates
R-4a; READY lines say **"local-only mode, PG17-unproven"**. Node via
`PATH=/home/claude/.cache/node-v24.22.1/bin:…`; own `npm ci` (done). One test process at a time, `timeout 600`
on long runs.

## Now

Phase 1 (U-A4b plan + spec pass) **done** — see Done. Building **U-A4b** on `lane/item6-ua4b` per
`.planning/staff-authority/PLAN-U-A4B.md`.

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
- 2026-12-01 — **U-A4b plan + spec pass (D-509 discharged, D-1180/D-1181):**
  `.planning/staff-authority/PLAN-U-A4B.md` (new: frozen route/DTO/service contract, ACs, reviewer checklist,
  verifier smoke, DoR) · `.planning/open-tabs-split-bills/SPEC.md` §4.8 + §3 Out amendment (AC-35…AC-39,
  refund/void/discount scope: correction route yes; void/discount/dialog still no) · DECISIONS D-1180, D-1181
  appended · this STATUS.md created.

## READY TO MERGE

(none yet)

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
