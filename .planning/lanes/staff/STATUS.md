# Lane `staff` — STATUS

**Lane:** item 5, staff & authority · **Branch:** `lane/staff` (off `main` `ae2360f`) · **D-range:** D-450…D-499

## Now
- **S-U2** (attribution required + validated in finalise) building on `lane/staff-u2` from S-U1a's head.
- **S-U1b** (`src/staff` employee API) building on `lane/staff-u1b` from S-U1a's head + U-A1.
- Next: U-A2 (credential table + 4 event types + SAF-T mapping + locks), stacked after S-U1a.
- Step 3 **approved by the human (D-467)** — building U-A1…U-A7 (AUTH-DESIGN §8), each with a
  security-rubric review + verifier. **U-A4 (closes D-107) merges only with/after U-A5.** No route to
  `recordCorrection`/voids/refunds/discounts until U-A4+U-A5 are merged (D-107 boundary still stands).

## Done
- 2026-10-10 lane opened; `npm ci` in worktree (no junction, R-10).
- `fa810bc` SPEC + PLAN (steps 1–2) + AUTH-DESIGN draft. Plan review: PASS-WITH-FIXES, no blockers.
- `7774eba` plan amendments (D-463…D-466) + decisions D-450…D-466 logged.
- `bb4ff88` + wording nits: AUTH-DESIGN fixed for review B1–B2, S1–S6; fix pass READY-FOR-HUMAN.

## READY TO MERGE
- **S-U1a — employee master data** (migration **`0009`**, contract **1.14.0** — both numbered at merge, R-2).
  Branch `lane/staff-u1a`, head **`1a79695`** (includes `origin/main` `81f9eba`). Decisions on `lane/staff`
  (D-450…D-466, D-485…D-488). **Touches migrations + contract → integrates alone.**
  - Review: **PASS** (no blockers/should-fix). Nits deferred: role-separation 7d deactivates the shared employee
    (S-U2 handles it), a redundant assertion, two test temp dirs not cleaned up.
  - Verify: **VERIFIED on PGlite** — real driver + `migrate()`: 0009 applied, CHECK refusals 23514/23502,
    trigger refuses emp_id/created_at/company_id/name and moving/clearing `deactivated_at` (P0001), re-stamp
    no-op, re-migrate no-op, a DB already holding employees refuses 0009 and rolls back whole, persists across
    reopen (file-backed).
  - CI: **none (D-224)** — R-4a: full `npx vitest run` green at `4d61b8a` (94 files, 2299 passed, 50 PG-only
    skipped); after the `81f9eba` merge `tests/db` + `tests/compliance` + `tests/journal` green and typecheck
    clean (coder, reviewer). **PG17-unproven:** AC-3 column-level grant refusals (42501) and the D-464 guard.
- **U-A1 — PIN hashing module** (no schema, no contract change; new files only: `src/staff/pin.ts`, `pepper.ts`,
  `index.ts`, `tests/staff/pin.test.ts`, `tools/staff/pin-timing-spike.ts`). Branch `lane/staff-ua1`, head
  **`26adf4f`** (includes `origin/main` `c5054a5`). Decisions on `lane/staff` (D-467…D-484), head `14f71cc`.
  - Review: security rubric, PASS-WITH-FIXES → fix-diff pass **PASS** (one test-comment nit deferred).
  - Verify: **VERIFIED** — real-module smoke (hash/verify, row swap, cross-company, wrong pepper, policy,
    tampered params refused in ≤0.1 ms, 64-char cap, no PIN in 18 errors, prod refuses dev pepper; verify
    ≈127 ms vs dummy ≈124 ms on a dev laptop).
  - CI: **none (D-224 outage)** — R-4a: local `tests/staff/pin.test.ts` 31/31 + `npm run typecheck` clean (coder,
    reviewer, verifier each ran it). Full suite not run (new files only, nothing imports them). PG17 n/a (no SQL).
  - Disjoint from every other open unit; batchable (D-213). Till-hardware timing still unmeasured.
  - Note: S-U1b will add exports to `src/staff/index.ts` — it builds on main after U-A1 merges, or merges it in.

## For the driver
- **CLAUDE.md `staff` row is stale** — proposed: "item 5 — staff & authority | S-1 PIN/authority design
  **approved by the human 2026-10-10 (D-467)**; building S-U1a/S-U1b/S-U2 (employee data, attribution) and
  U-A1…U-A7 (PIN & manager authority); U-A4 (closes D-107) merges only with/after U-A5; pepper custody S-2".
- `lane/staff` merged `origin/main` `c5054a5` (`1addb12`). Open unit branches merge it at their next safe point.
- **Relay to lane `checkout`** (PLAN §6), effective once S-U2 merges:
  1. `finaliseSale` **requires** `employeeId` (an `employee.id`) and an `empId` equal to that employee's
     `emp_id`; the employee must be active and in the same company, else refusal `employee-required` /
     `employee-not-found` / `employee-deactivated` / `emp-id-mismatch`, before a number is drawn.
  2. Give the checkout service an explicit in-process `employeeId` parameter; resolve `empId` via
     `getEmployee(db, companyId, employeeId)` from `src/staff` (S-U1b) or take both from the caller.
     **Do not** pick the employee in a till UI, a request body, or a "first employee" default — until the
     step-3 S-1 design is approved, attribution comes from tests/fixtures only and is never shown as a
     logged-in user.
  3. After S-U1a merges, every `INSERT INTO employee` needs `first_name, sur_name` (NOT NULL) — synthetic
     names only.
- **Lane `saft`: S-U1a is READY** — S-U-5 (export reads `first_name`, `sur_name`, `created_at` → `dateOfEntry`/
  `timeOfEntry` in Europe/Copenhagen, D-450) can build once it merges. F-6 stays open until then.
- S-U1a touches migrations + contract version → integrates alone (R-5).
- **S-5 questions for the human / Danish advisor** (not blocking the lane; built minimum = record, never
  delete): (1) does journalling staff sign-in/out and approvals need employee notice under GDPR art. 88 /
  Danish practice? (2) retention of a former employee's name and entry date — bogføringsloven 5 years vs
  GDPR minimisation (D-462); (3) do SAF-T Cash Register rules / BEK 1435/2023 *require* recording log-in/out
  (13003/13004) or void/refund approval? Also: is SAF-T `dateOfEntry` the POS registration date (our
  reading, D-450) or the hire date? Details: `.planning/staff-authority/AUTH-DESIGN.md` §9. Suggest adding
  them to the advisor list next to U15.

## BLOCKED — needs human
_none._ The S-1 PIN & authority question was **answered YES by the human on 2026-10-10** (relayed by the
driver; D-467): as designed, including the 60 s sticky operator and flagged self-approval. Production pepper/key
custody stays **S-2**, asked before any deployment.
