# Lane `staff` — STATUS

**Lane:** item 5, staff & authority · **Branch:** `lane/staff` · **D-range:** D-450…D-499 (exhausted) · **second range D-500…D-549** (used through D-532 by U-A4a/U-A5b in the peer session; D-535…D-539 U-A2c; D-540…D-549 free — driver correction, RUN row 34) · **main last merged:** `66f48b5`

## Now — resume here after restart
- **2026-10-31 (integrator, integrate/docs-5):** D-700 (driver, 19:50Z): the peer session has been silent since 19:25Z, so the driver session took over the gates for U-A4a/U-A5b — independent security review running on `lane/staff-ua5b` @ `c468f60`; verify and integrate follow if the peer is still silent when it lands (contract 1.24.0 per D-660, unless U-A7a integrates first). If the peer resumes, whichever integration lands second re-merges `main`.
- **2026-10-31 (integrator, integrate/staff-ua2c):** U-A2c merged (row 35); D-499 (h) retires only when ACs 3/5/9 are green on the integrated head — they were green on the integrated head (PGlite, PG17-unproven; RUN.md row 35 log), so **D-499 (h) is retired**; D-499 (a)–(g) stay. Contract 1.23.0; U-A4a/U-A5b renumber to 1.24.0 (D-660).
- **2026-10-31 (driver, integrate/docs-2):** next units are planned in `.planning/staff-authority/PLAN-AUTH-UNITS.md` (U-A2c → U-A6 / U-A7a → U-A7b → U-A7c; U-A7d NOT READY; security-architect §8 amendments binding, D-595…D-599). U-A2c is in build on `lane/staff-ua2c` with decision ids **D-535…D-539** (D-555); the lane keeps D-540…D-549. The numbered notes below are older.
1. ~~S-U2~~ READY (below). Old note: **S-U2** (sale attribution, `lane/staff-u2`) — built by its coder at `247d6b2` (full suite green there). The
   lane lead merged `origin/main` `d24d289` and split its contract change into its own **"Changed in 1.16.0"**
   entry (`CONTRACT_VERSION = '1.16.0'`); typecheck clean after the merge; pushed head **`f70fcb0`**. **The full suite after the
   merge was started but its result was not captured before the restart — re-run it (`npx vitest run`, one process).** **Next:** one review (security rubric — attribution sits on the D-107 boundary) that
   includes the lead's merge/renumber edits → verifier (PLAN §4 smoke on a real PGlite DB) → READY. Check that
   S-U2 handled `tests/db/role-separation.test.ts` 7d, which deactivates the shared employee (S-U1a review nit 1).
2. ~~S-U1b~~ READY (below). Old note: **S-U1b** (employee API, `lane/staff-u1b`, head **`b13926d`**, includes main `d24d289`) — built; `tests/staff`
   83/83 + typecheck clean after the merge. **Next:** review → verifier → READY. Log the coder's proposed decisions
   as D-489…D-492:
   - (1) keep the frozen `updateEmployee`/`deactivateEmployee` signatures; U-A5 adds the grant as a trailing
     parameter; both carry "ungated until U-A5" doc comments.
   - (2) `listEmployees` uses `ORDER BY emp_id COLLATE "C"`.
   - (3) a malformed id gives `invalid-uuid`; an unknown company lists empty.
   - (4) names refuse lone surrogates; `empId` refuses NUL.
3. ~~U-A2~~ split (D-493): U-A2a and U-A2b READY (below). Old note: **U-A2** (not started) — off the latest `origin/main`:
   - the `employee_credential` table + grants + `PRIVILEGE_MATRIX` (moved here by D-479)
   - the 4 new event types, with their SAF-T mapping and two distinct 13999 `basics` rows (coordinate with `saft`)
   - `verifyPin` with escalating locks (D-471), and the lock/unlock events

   It is the lane's only schema branch; S-U2 and S-U1b have no migration. Then U-A3…U-A7 per AUTH-DESIGN §8.
   **U-A4 merges only with or after U-A5.**

## Done
- 2026-10-10 lane opened; `npm ci` per worktree (no junction, R-10).
- SPEC + PLAN (steps 1–2): plan review PASS-WITH-FIXES, amended; D-450…D-466 logged.
- AUTH-DESIGN (S-1): review → fixes → READY-FOR-HUMAN. **The human approved it 2026-10-10 (D-467)**; the
  design rows are logged as D-468…D-478; D-479 moved the credential table into U-A2.
- **U-A1 PIN hashing module — merged to main in batch-4 (`d24d289`, D-233).** D-480…D-484.
- **S-U1a employee master data — merged to main as migration `0009`, contract 1.15.0 (`b98f353`, D-232).**
  PG17-unproven (D-224). D-485…D-488.

## Decisions formerly pending — now logged as D-500…D-509 (U-A3 → READY)
**U-A3 gate state** (`lane/staff-ua3` head **`34fd404`**, stacked on U-A2b `00f477a`, no migration, a "U-A3"
paragraph under CONTRACT 1.17.0):
- Review: security rubric, PASS-WITH-FIXES → fix-diff pass **PASS on code**. Nit deferred: no test for the
  "context from another registry" refusal.
- Verify: **VERIFIED on PGlite** (sign-in/out events without token/PIN; register binding; switch; idle; role_changed and
  deactivated end every register's session; forged context refused; empId from the DB; no token, digest or PIN in 94
  columns).
- Local: `session.test.ts` 20/20 in 65 s run alone by the lane lead; typecheck clean. The reviewer's one slow run
  with 2 failures was memory thrash. `tests/staff` 65/65 (coder). PG17-unproven.
- Decisions logged: **D-500…D-504**. **U-A3 is READY TO MERGE** (stacked on U-A2b; integrate after it).

U-A3 (`lane/staff-ua3`) judgement calls, accepted by the lane lead and checked by review:
- (a) tokens are looked up in a Map keyed by SHA-256(token); the raw token is never stored
- (b) sign-in uses two transactions (PIN check, then sign-outs plus `signed_in`); the session is registered only after commit
- (c) sessions end in memory first; their events are queued and retried
- (d) idle is checked lazily; idle sign-outs are written at the next activity or sweep, timestamped at the idle instant
- (e) the idle setting is per company and kept in memory. Values outside 15–300 s are **refused (`invalid-input`), not clamped**; refusing is the safer, explicit behaviour (verifier step 5)
- (f) sign-ins are serialised per register; a sign-in racing a deactivation is refused and journalled
- (g) `attributionFrom(registry, ctx, expected)` refuses ended, idle (and ends it), look-alike, other-registry and
  company/register-mismatched contexts
- (j) a token presented on the wrong register ends its session, journalled `signed_out` reason `locked`
- (h) the test clock is set in the registry factory and is not in the barrel
- (i) **`role_changed` added as a sign-out reason.** It is additive to the human-approved §5 payload and consistent
  with §3; not a §1 stop.
- **Gates recorded by the review:**
  - U-A7 (transport) must wire a `sweepOperatorSessions` timer.
  - Exposing the idle setting needs a `staff.manage` gate and a settings table. Until then it reverts to 60 s on restart.
- **S-5 addition for the advisor:** idle sign-outs (13004) queued at shutdown are lost. Does a gap in log-out events
  matter for SAF-T completeness?

**U-A4a** (`lane/staff-ua4`, stacked on U-A3; manager `AuthorityGrant` + core gate — **closes D-107 in code, but
merges only with or after U-A5, D-478**). Built at `321ebd9`. Fixture/test fallout is being fixed (offline replay,
reports, export: corrections now need real grants). Then review, then verify. Pending decisions, accepted by the lane
lead and still to be reviewed:
- (a) core holds the grant brand and a one-shot issuer that `src/staff` claims (F-2 pattern); core checks against a
  private snapshot taken at issue, never the grant's own fields
- (b) a single `authority-mismatch` code, with `field` naming the failed binding
- (c) a grant passed with a plain sale is refused, not ignored
- (d) `bind` is `{ correctsTransactionId }` for corrections and `{}` for voids
- (e) A-1 runs after `resolveBody`, so a correction refused by policy writes nothing
- (f) the approver is re-read `FOR SHARE`
- (g) the approval's `occurred_at` is the grant's `issuedAt`
- (h) `requestedBy` is checked before the PIN, so a dead context costs no attempt
- (i) authorise results are `rejected` / `locked` / `not-a-manager`
- (j) `already-used` is reachable only by a void race's loser at A-1
- (k) test grants go through real `signIn` + `authoriseActionAt`; `src/` has no forging path

**Moved to U-A4b:** the cross-check that every correction has an `authority.approved` event (§5); the
combined-request service path; the approval-token registry; `findRecordedTransaction`.

## READY TO MERGE
- **U-A3 — operator sessions on a shared tablet** (`src/staff/session.ts`, barrel; `tests/staff/session.test.ts`; a "U-A3"
  paragraph under CONTRACT 1.17.0, no extra bump, no migration). Branch `lane/staff-ua3`, head **`34fd404`**,
  **stacked on U-A2b — integrate after it** (it will need U-A2b's merged head merged in; I'll do that once U-A2a/b land).
  Review PASS-WITH-FIXES → fix pass PASS; **VERIFIED on PGlite**; decisions D-500…D-504. PG17-unproven. No route
  (D-499 h: the §2.2 throttle gates any exposure of sign-in).
- **U-A2b — `verifyEmployeePin` with escalating locks + lock/unlock events** (`src/staff/pin-attempts.ts`, a small
  `pin.ts` addition, barrel; `tests/staff/pin-attempts.test.ts`; a "U-A2b" paragraph under the 1.17.0 CONTRACT entry,
  **no extra bump**, no migration). Branch `lane/staff-ua2b`, head **`63e47c9`** (merges U-A2a
  `b2dea2a`; the lane lead resolved a `src/staff/index.ts` barrel conflict as the union of both export blocks, short
  review **PASS**; `pin-attempts` 14/14 + typecheck clean after it). **Stacked on U-A2a**
  (`lane/staff-ua2` `15869f9`) — **integrate after U-A2a, or together with it.** Decisions: D-471, D-482, D-496, D-499.
  - Review: security rubric, PASS-WITH-FIXES → fix-diff pass **PASS** (`now` is server-owned — exported functions take
    no clock; the decisions logged as D-499; the concurrency claim cited: PG leg = `pg.Pool`).
  - Verify: **VERIFIED on PGlite** at `00f477a`: correct → ok; the 5th wrong → `locked` (+1 min), then 5/15/30/30 min;
    a locked attempt refused in ~7 ms without scrypt and not counted; success resets count + lock; unknown /
    deactivated / must_set → the same `rejected`, equal cost (~200 ms vs ~200 ms wrong PIN), not counted; unknown
    register refused before counting (10× → nothing); unavailable pepper throws, not counted; a passed `now` ignored;
    lock events carry `saft_event_type`, no PIN/hash/length; no PIN in 94 text/json/bytea columns.
  - CI: **none (D-224)**. R-4a: `tests/staff` 45/45 + typecheck + append-only lint. **PG17-unproven:** real
    concurrency (`FOR UPDATE` across two tills).
  - **Gate (D-499 h):** the §2.2 per-register throttle is not built; no route/IPC/UI may expose `verifyEmployeePin`
    until it is. `clearLock` is not exported until U-A5.
    *(Integrator note 2026-11-01, merge-queue row 42: superseded. D-499 (h) retired at row 35 (D-582) — exposure only
    through a reviewed route unit meeting PLAN-AUTH-UNITS §5; `clearLock`/`clearLockAt` were removed in contract 1.24.0
    (U-A5b, D-740) and the manager's lock clear is the grant-gated `clearEmployeeLock`.)*
- **U-A2a — `employee_credential` table + 4 auth journal event types + SAF-T mapping** (migration **`0010`**, contract
  **1.17.0** — both numbered at merge; S-U2 also writes 1.17.0, so whichever integrates second renumbers. **Touches
  migrations + contract → integrates alone.**) Branch `lane/staff-ua2`, head **`b2dea2a`** (includes `origin/main` **`61beeb2`**; the merge was clean.
  Batch-7 touched only checkout/till and S-U1b's `src/staff` files, none of which U-A2a calls, so the verify pass
  carries over). Decisions on `lane/staff`: D-467…D-479, D-493, D-494, D-496…D-498.
  - **Outside the lane's own files:** `src/export/mapping-defaults.ts` (lane saft's, six lines, D-494).
  - Review: security rubric, PASS-WITH-FIXES → fix-diff pass **PASS** (full-structure regex CHECK on
    `pin_credential`; column-level UPDATE excluding `employee_id`/`company_id`; header comment). Residual, stated
    in the migration: a PIN dressed in the full encoded shape still passes the CHECK — the application is the guard.
  - Verify: **VERIFIED on PGlite** at `15869f9` — real `migrate()`: a real `hashNewPin` credential accepted;
    `$pos-pin$1234`/empty/garbage/plaintext refused (23514); tenant FK 23503; state CHECKs hold; the four new
    types are appended via the real `append()`, an unknown type is refused, a missing `saft_event_type` is refused;
    real `readSaftSnapshot`+`assembleSaft` maps them to 13003, 13004 and two distinct 13999 `basics` rows with
    unique basicIDs; no PIN in any of 271 columns; persists across a file-backed reopen.
  - CI: **none (D-224)**. R-4a: `tests/db` 215 passed + 6 skipped, `tests/compliance`, `tests/export` 502,
    `tests/journal` 423 at `34db916`; after the fixes, employee-credential 13, role-separation 113 + 6 skipped,
    migrate 29, assemble 91, contract 24, field-contract 75, typecheck clean. **PG17-unproven:** the pos_app
    grants block (skipped on PGlite) and the D-464 guard. One unexplained run: `tests/core/finalise.test.ts` had
    2 timeouts right after `tests/db` under memory pressure, and passed 20/20 alone (the diff doesn't touch it).
- **S-U2 — sale attribution in the finalise path** (no migration; contract **1.18.0** per the driver — numbered
  at merge; **touches the contract → integrates alone**). Branch `lane/staff-u2`, head **`e896bc4`** (includes
  `origin/main` **`61beeb2`**). **Since `166497d`:** main's checkout U-K3b now calls `finaliseSale` with a nullable
  `employeeId`. S-U2's branch refuses a null employee in `src/checkout/service.ts` with `FINALISE_REFUSED` **before
  `assertTenancy`/`tender`** (no money moves, never defaulted), and checkout's test fixture now attributes the employee
  `migratedDb` already seeds. **This edits lane checkout's file (R-7); please tell them.** Security pass **PASS**; the
  verifier re-ran the checkout path: **VERIFIED** (attributed sale has `employee_id` set; null employee refused with
  zero port calls, unchanged counter and transactions). `tests/checkout` 144/144, finalise-attribution 9/9, typecheck
  and append-only lint clean. Decisions on `lane/staff`: D-458…D-466.
  - Review: security rubric, PASS-WITH-FIXES → fix-diff pass **PASS** (fixes: AC-12 replay-after-deactivation
    test; 1.15.0 history line restored; renumber to 1.17.0 consistent, no § collision with checkout's §7.15).
  - Verify: **VERIFIED on PGlite** at `166497d` — the verifier's own scenarios on real `migrate()`: valid sale
    attributed; `employee-required` / `employee-not-found` (cross-company is identical to unknown) /
    `employee-deactivated` / `emp-id-mismatch` (names neither value) each refused with **no number burnt**; retry
    after deactivation replays nr=1; `recordCorrection` gets the same checks; journal replay into a fresh DB succeeds
    after deactivation.
  - CI: **none (D-224)**. R-4a: targeted runs — finalise/correction/attribution/order/ingress files, `replay.test`,
    `export/read.test`, `tests/checkout` 114/114, `migrate.test`, and typecheck all clean. `tests/core` as a
    folder had one 60 s `beforeEach` timeout under memory pressure (`correction.test.ts`); passes 10/10 alone.
    **Full suite not re-run after the merges (memory; driver's wide gate).** PG17-unproven: role-separation 7d's
    dedicated deactivated row.
  - **Breaking (intended):** `employeeId` is required on `finaliseSale`/`recordCorrection`. Main's checkout code
    still typechecks; the checkout narrowing is done on this branch (above).
- **S-U1b — in-process employee API** (`src/staff/employees.ts`, `errors.ts`, barrel additions; `tests/staff/*`;
  no migration, **no contract change**). Branch `lane/staff-u1b`, head **`7dc6cd1`** (includes `origin/main`
  `17ac581`). Decisions on `lane/staff`: D-489…D-492, D-495.
  - Review: PASS-WITH-FIXES → fix-diff pass **PASS** (fixes: a pos_app PG-leg case, no DB `detail`/PII in
    errors, Unicode Cf refused, unknown patch keys refused). Nit deferred: connection errors read "SQLSTATE
    unknown"; the mapped name message always says "1..50".
  - Verify: **VERIFIED on PGlite** at `5e1a1da` (real `migrate()` + barrel: tenant isolation, no-hint
    cross-company, validation before the DB, emp_id uniqueness per company, one-way deactivation, forced DB errors
    carry no PII). The `17ac581` merge touches no file the unit calls (only checkout/export/offline); no re-run.
  - CI: **none (D-224)**. R-4a: `tests/staff` 94 passed + 1 skipped, typecheck clean after the merge.
    **PG17-unproven:** the pos_app case `tests/staff/employees-pos-app.test.ts` (skipped on PGlite).
  - Disjoint from other open units' non-`.planning` files (batchable, D-213).

## For the driver
- **Memory (2026-10-12):** 0.7 GB free of 15.6. None of the ~20 node processes (4.6 GB) is this lane's; the large
  ones are `checkout-k5b` (vitest/playwright/tsx), `saft-uo2` (vitest) and the main repo's dev servers
  (catalogue-admin, checkout-proto vite). U-A4a's fixture run (`tests/offline/replay-interleaved.test.ts`) was
  killed for low memory. I'm holding staff test runs until memory frees; meanwhile the U-A4a security review
  reads code without running tests.
- **Settings slip, already reverted:** `ed2b86f` accidentally committed the human's local `.claude/settings.json`
  edit (the removed `git push` ask rule) via `git commit -a`. `0bdf497` reverts it, so the net diff of the two is
  zero and `lane/staff` carries no settings change. The local file is back to skip-worktree. When integrating
  `lane/staff`, confirm `git diff origin/main -- .claude/settings.json` is empty. From now on the lane lead stages
  files explicitly.
- **Lane `saft`:** U-A2a (`lane/staff-ua2`) edits your `src/export/mapping-defaults.ts` (four auth event types
  → 13003/13004/13999×2 with distinct `basics` rows, D-494). `docs/SAFT-SUFFICIENCY.md` §7 does not list them yet.
- **CLAUDE.md's `staff` row is stale.** Proposed text: "item 5 — staff & authority | S-1 PIN/authority design
  **approved by the human 2026-10-10 (D-467)**; on main: employee master data (`0009`, 1.15.0) + PIN hashing
  module (U-A1); building S-U2 attribution, S-U1b staff API, then U-A2…U-A7; U-A4 (closes D-107) merges only
  with/after U-A5; pepper custody is S-2".
- **Relay to lane `checkout`** — this takes effect once S-U2 merges (numbered 1.16.0 at merge):
  - `finaliseSale` and `recordCorrection` **require** `employeeId` (an `employee.id`), plus an `empId` equal to
    that employee's `emp_id`.
  - The employee must be active and belong to the same company. Otherwise the sale is refused before a number is
    drawn, with one of `employee-required`, `employee-not-found`, `employee-deactivated` or `emp-id-mismatch`.
  - Pass an explicit in-process `employeeId`, and resolve `empId` with `getEmployee` from `src/staff` (S-U1b).
  - **Do not** pick the employee in a till UI, take it from a request body, or default it. Until U-A3's operator
    context exists, attribution comes from tests and fixtures only and is never shown as a logged-in user.
  - Main's checkout code typechecks against the required field on S-U2's branch.
  - **From the S-U2 security review — for lane checkout's open branches `lane/checkout-k3a`/`k3b`:**
    `src/checkout/service.ts:65,229` passes a **nullable `employeeId` taken from config**. On main (`17ac581`) it reaches only journal `append`
    (nullable), so main still typechecks with S-U2. **U-K3b, which adds the `finaliseSale` call, must narrow it
    to non-null** — S-U2 (1.17.0 at merge) requires it. When fixing it: (a) **no default, config fallback or "first
    employee"**. Use an explicit in-process parameter until U-A3's operator context exists (D-107/D-477).
    (b) Their own tenancy check at `service.ts:157-161` (`SELECT company_id FROM employee WHERE id::text = $1`,
    with no company filter, and a message saying "not an employee of company X") reveals that an employee exists
    in another company. Drop it, since S-U2's I-5 check already refuses cross-company employees with a no-hint
    `employee-not-found`, or filter on `company_id` and match that behaviour.
- **Lane `saft`:** S-U1a is on main, so S-U-5 (the employee export: `first_name`, `sur_name`, and `created_at` as
  `dateOfEntry`/`timeOfEntry` in Europe/Copenhagen, D-450) can build now. U-A2 will need a SAF-T mapping for
  four new event types; I'll coordinate it through this file.
- **S-5 questions for the human / Danish advisor** — not blocking; meanwhile we record everything and delete
  nothing:
  1. Does journalling staff sign-in/out and approvals need an employee notice (GDPR art. 88 / Danish practice)?
  2. How long must a former employee's data be kept: bogføringsloven's 5 years vs GDPR minimisation (D-462)?
  3. Do the SAF-T Cash Register rules or BEK 1435/2023 *require* recording log-in/out or approvals?
  4. Is SAF-T `dateOfEntry` the POS registration date (D-450) or the hire date?

  Details are in AUTH-DESIGN §9.

## BLOCKED — needs human
_none._ S-1 PIN & authority was **answered YES on 2026-10-10 (D-467)**. Production pepper/key custody remains
**S-2**, to be asked before any deployment.

## CLOSED FOR BUILD (checkpoint 2026-11-01, solution-lead)

Lane `staff` is closed for build. Every READY unit is on `main` (checked against `git log --first-parent origin/main` `cf50bcb`):
S-U1a, U-A1, S-U1b, U-A2a, U-A2b, S-U2, U-A5a, U-A3, U-A2c, U-A4a, U-A5b, U-A7a, U-A6, U-A7b, U-A7c (RUN rows 18, 19, 22-24, 29,
30, 35, 42, 44, 46, 57). The "Now - resume here" section above is **history**: it predates rows 35-57 and is kept as the record of
how the gates ran. The record of what shipped, what was not proven and what is parked is `.planning/staff-authority/SUMMARY.md`; the KR
record is `OUTCOME.md`. Decisions: D-927...D-930 for this checkpoint.

Still open and not this lane's to close: PG17 proof (billing, D-224); Playwright e2e for the till (NOT RUN, Chromium lacks
`libatk-1.0.so.0`); S-2 pepper/key custody; S-3 real staff data and any KR round; AUTH-DESIGN s.9 S-5 questions. Parked: U-A7d (NOT READY),
U-A4b (no PLAN section, D-509), M-1 (D-737), L-1/L-2 (D-740), BACKLOG I-1, the D-516 F-1 fallback removal. Lane branches `lane/staff-*` are
merged; nothing is ahead of `main`.
