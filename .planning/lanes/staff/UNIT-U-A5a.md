# Lane `staff` — unit U-A5a (bootstrap / recover cores) — handoff note

**Branch:** `lane/staff-next` (off `origin/main` `bc85ccc`). **Not** `STATUS.md`: the lane lead owns that file on
`lane/staff` and a second edit would conflict; fold this note into it. Decisions D-511…D-514 are appended to
`.planning/DECISIONS.md` here, which breaks R-9 (decisions live on `lane/staff` only) — the lane lead should check
the IDs are still free (STATUS said "used through D-510") and drop one copy at integration.

## What it is
`src/staff/bootstrap.ts` — `bootstrapManagerPin` / `recoverManagerPin` (AUTH-DESIGN §6.3). `tests/staff/bootstrap.test.ts`.
No migration. No contract change (no contract text to number). No change to any existing file except `DECISIONS.md`.

## Why not the whole of U-A5 (D-511)
The `staff.manage` gate needs U-A4a's grant and U-A3's operator context; neither is on `main`. **U-A5b** (to build
after both land): gate `updateEmployee` role / `deactivateEmployee` (+ reactivate) on a `staff.manage` grant, `last-manager`
refusal, PIN reset + self-set window, own-PIN change, export `clearLock` behind the gate, the CLI wrapper (needs a DB
open + pepper source; pepper custody is S-2), `package.json` script `staff:bootstrap` (shared file, R-2).
Until U-A5b: S-U1b's setters stay ungated, `clearLock` stays unexported, **D-107 is NOT closed, and U-A4a must not merge**.

## For the reviewer — check these
1. Barrel: `git grep -n "staff/bootstrap" -- src apps tools` finds no importer (there should be none yet).
2. `setManagerPin`: the `FOR UPDATE` over active managers happens before the "manager-exists" read; target must be inside
   that locked set (no promotion path); `not-a-manager` vs `unknown-employee` leak nothing across companies.
3. Hash is computed before the transaction; a policy refusal or pepper failure writes nothing (tested).
4. Recover overwrites an active manager's PIN with no PIN of the old one — by design (host root of trust, §6.3). Confirm
   you accept that no caller exists, and that the CLI unit must refuse non-TTY / non-local use.
5. Event: one row, subject as `employee_id`, no PIN material (test greps events and an error message).
6. Test-only `…At` variants take a clock; the public functions take none.

## Unproven
PGlite only (**PG17-unproven**, D-224). The concurrency test cannot fail on PGlite (one connection serialises): the
`FOR UPDATE` serialisation and the `pos_app` privilege path (INSERT/UPDATE on `employee_credential`, `SELECT … FOR UPDATE`
on `employee`, which needs UPDATE on some column — `pos_app` has column UPDATE on `employee`) are argued, not run on Postgres.
Mutation check done locally: disabling the manager-exists guard and the manager-role hash both fail 4 tests.
