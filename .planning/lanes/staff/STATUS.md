# Lane `staff` — STATUS

**Lane:** item 5, staff & authority · **Branch:** `lane/staff` (off `main` `ae2360f`) · **D-range:** D-450…D-499

## Now
- **S-U1a** (employee columns `0009`, grants, immutability trigger, R-2 drag): coder building on
  `lane/staff-u1a` (off `origin/main` `ae2360f`).
- Next, pipelined from S-U1a's head: **S-U1b** (`src/staff` in-process API) and **S-U2** (sale attribution
  required + validated in the finalise path).
- Step 3 **AUTH-DESIGN** (S-1): reviewed once (READY-AFTER-FIXES: manager-lockout DoS, ungated role
  escalation, grant transport, offline sign-in, fail-closed non-SALE kinds); fixes in progress. Then the
  fix diff gets a short reviewer pass and the question goes to BLOCKED below. **No PIN/authority code.**

## Done
- 2026-10-10 lane opened; `npm ci` in worktree (no junction, R-10).
- `fa810bc` SPEC + PLAN (steps 1–2) + AUTH-DESIGN draft. Plan review: PASS-WITH-FIXES, no blockers.
- `7774eba` plan amendments (D-463…D-466) + decisions D-450…D-466 logged.

## READY TO MERGE
_none yet_

## For the driver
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
- **Lane `saft`:** S-U-5 can build on S-U1a's columns once it merges (I'll flag READY here).
- S-U1a touches migrations + contract version → integrates alone (R-5).

## BLOCKED — needs human
_none yet (the S-1 PIN/authority question lands here after its review fixes)_
