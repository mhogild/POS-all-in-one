# Lane `staff` — item 5, staff & authority (employee data first, PIN design to the human)

**Read first:** `.planning/lanes/_COMMON.md` (especially **Build bias**). **Decision IDs:** D-450…D-499.

## Goal
ROADMAP item 5: *per-employee PIN on a shared tablet; every sale attributed; manager PIN gates voids,
refunds and discounts, each landing in the audit trail.* It unblocks items 6 and 7, saft's employees
unit (S-U-5, SAF-T F-6) and closes the D-107 S-1 tripwire.

## Scope, in this order
1. **Employee master data — build now.** Schema for employees carrying what SAF-T's `employee` needs
   (`docs/SAFT-SUFFICIENCY.md` F-6: `dateOfEntry`, `timeOfEntry`, `firstName`, `surName`, plus role),
   tenant-keyed (C5), with a grants block + `PRIVILEGE_MATRIX` entry (fail-closed PG leg), and an
   in-process API. A short SPEC/PLAN (one review each), then code. Test fixtures only — no real names.
   Tell the driver in STATUS when it is READY: saft's S-U-5 builds on it.
2. **Sale attribution** — every finalised sale carries the employee; coordinate with lane `checkout`
   through STATUS *For the driver* (the driver relays; do not edit their files). Build the column and the
   in-process parameter **only**. How a till chooses the employee belongs to the step-3 S-1 design; until it
   is approved, attribution comes from tests and fixtures only, is never presented as authenticated, and no
   till UI may set it.
3. **PIN & authority design** — RESEARCH + PLAN for PIN storage (hashing, attempt limits, lockout),
   manager-PIN gating, audit events, and how `recordCorrection` gets caller authorisation. This is
   **S-1 (auth, crypto)**: when the design is written and reviewed, put **one** question in STATUS
   BLOCKED (ESCALATION §4 format, recommendation included) and **do not build the PIN/authority code
   until the human answers.** Keep building 1–2 meanwhile.

## Boundaries
- No route (HTTP, IPC, UI, CLI) to `recordCorrection`, voids, refunds or discounts until the human has
  approved the design **and** the gating code is merged (D-107).
- No real employee data, ever, in fixtures or seeds (S-3). Never store a PIN in clear text, in logs or
  in the journal.
- Employment-law or GDPR interpretation (retention of former employees' data etc.) is **S-5**: write the
  question, build the recorded minimum. The data is PII — S-3 before any real record (D-196).

## Exit
Steps 1–2 merged via the driver and step 3 at the human's S-1 gate (or, once answered, built and merged),
`.planning/staff-authority/SUMMARY.md` written.
