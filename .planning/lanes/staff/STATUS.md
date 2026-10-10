# Lane `staff` — STATUS

**Lane:** item 5, staff & authority · **Branch:** `lane/staff` (off `main` `ae2360f`) · **D-range:** D-450…D-499

## Now
- **S-U1a** (employee columns `0009`, grants, immutability trigger, R-2 drag): coder building on
  `lane/staff-u1a` (off `origin/main` `ae2360f`).
- Next, pipelined from S-U1a's head: **S-U1b** (`src/staff` in-process API) and **S-U2** (sale attribution
  required + validated in the finalise path).
- Step 3 **AUTH-DESIGN** (S-1): reviewed (READY-AFTER-FIXES → fix pass READY-FOR-HUMAN). **Waiting for
  the human — see BLOCKED. No PIN/authority code until answered.**

## Done
- 2026-10-10 lane opened; `npm ci` in worktree (no junction, R-10).
- `fa810bc` SPEC + PLAN (steps 1–2) + AUTH-DESIGN draft. Plan review: PASS-WITH-FIXES, no blockers.
- `7774eba` plan amendments (D-463…D-466) + decisions D-450…D-466 logged.
- `bb4ff88` + wording nits: AUTH-DESIGN fixed for review B1–B2, S1–S6; fix pass READY-FOR-HUMAN.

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
- **S-5 questions for the human / Danish advisor** (not blocking the lane; built minimum = record, never
  delete): (1) does journalling staff sign-in/out and approvals need employee notice under GDPR art. 88 /
  Danish practice? (2) retention of a former employee's name and entry date — bogføringsloven 5 years vs
  GDPR minimisation (D-462); (3) do SAF-T Cash Register rules / BEK 1435/2023 *require* recording log-in/out
  (13003/13004) or void/refund approval? Also: is SAF-T `dateOfEntry` the POS registration date (our
  reading, D-450) or the hire date? Details: `.planning/staff-authority/AUTH-DESIGN.md` §9. Suggest adding
  them to the advisor list next to U15.

## BLOCKED — needs human
### S-1 · Approve the PIN & manager-authority design? (asked 2026-10-10)
Full text a human can decide from: **`.planning/staff-authority/AUTH-DESIGN.md` §0** (no code to read).
- **What we want to do / what changes:** staff tap their name and type a 4–6 digit PIN (managers 6); the
  till keeps that person as operator until 60 s idle / someone else taps / "lock". Refunds, voids, discounts,
  role changes and deactivations need a manager's PIN **for that one action** (single-use approval, 60 s).
  PINs are stored only as scrypt hashes keyed by a secret ("pepper") held outside the database. Wrong PINs
  cause escalating waits (1/5/15/30 min, never permanent; a manager can clear). Every sign-in/out,
  approval, lock and role change is a journal event (SAF-T 13003/13004/13999); no PIN material ever in the
  journal or logs. The first manager is created by a command-line tool on the server only.
- **Why:** item 5's goal, and it closes the D-107 tripwire (today `recordCorrection` records a refund for
  any caller). Name-then-PIN avoids PIN-uniqueness leaks and allows per-person guess limits.
- **What we are NOT doing:** no network exposure (checkout's separate S-1), no offline PIN check (item 13),
  no passwords/cards/biometrics, no real employees, no production key custody (S-2, asked before deployment).
- **If wrong:** a shoulder-surfed manager PIN lets a colleague approve refunds as that manager — visible in
  the journal, not prevented. Staff can make a manager wait up to 30 min by mistyping on purpose. ~100
  guesses/employee/night (≈1 % per night for a 4-digit staff PIN). Stealing the whole server (DB + pepper)
  recovers all PINs. No server → nobody signs in (already true in M1).
- **Alternative not taken:** PIN-only login (unique PINs leak colleagues' PINs, no per-person limits); PIN on
  every sale (too slow, KR1.1); permanent lockout (lets staff lock out every manager).
- **Recommendation:** **yes** to the design as a whole — strong on name-then-PIN, pepper, one-use approval;
  moderate on 60 s sticky operator and allowing self-approval (both settings).
- **On yes:** units U-A1…U-A7 (§8), ≈ a day each, security-rubric review + verifier each; U-A4 (closes
  D-107) merges only with/after U-A5 (role changes gated). **On no:** nothing in §8 is built; tell us which
  part to revise and we ask again.
- **Meanwhile:** steps 1–2 (employee master data, sale attribution as a plain in-process parameter) keep
  building.
