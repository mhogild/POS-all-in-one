# Lane `staff` — unit U-A5b (+ U-A4a merged in) — handoff note and reviewer brief

**Branch:** `lane/staff-ua5b` (off `origin/main` `4655d1f`, with `origin/lane/staff-ua4` merged in: U-A4a, D-478 says they merge together).
Decisions **D-524…D-532** (D-530…D-532 are the review fixes) are appended to `.planning/DECISIONS.md` here (breaks R-9; the lane lead should check the IDs are still free).
**Contract: UNNUMBERED, PENDING R-2** — one marked block in `docs/CONTRACT.md` after the U-A4a paragraph. **No migration** (pos_app already has
`SELECT, INSERT, DELETE` + column `UPDATE` on `employee_credential`, and column `UPDATE (first_name, sur_name, role, deactivated_at)` on `employee`).
`package.json` gains one script (`staff:bootstrap`) — shared file, R-2.

## What it is
| File | What |
|---|---|
| `src/staff/manage.ts` (new) | `changeEmployeeRole`, `deactivateEmployee` (moved + new signature), `startPinReset`, `setOwnPin`, `changeOwnPin`, `clearEmployeeLock`; the `staff.manage` grant spend; `last-manager`; D-516 `endSessionsForEmployee` calls |
| `src/staff/employees.ts` | `updateEmployee` refuses `role` (`authority-required`); `deactivateEmployee` removed |
| `src/staff/pin-attempts.ts` | the ungated `clearLock` deleted; `lockCredentialRow` / `appendAccountChanged` exported `@internal` (not barrel) |
| `src/staff/cli.ts`, `cli-main.ts` (new) | host-only bootstrap/recover wrapper; **inert until S-2** (no pepper source) |
| `src/staff/errors.ts`, `index.ts` | `authority-required` code; barrel exports the lifecycle (NOT bootstrap/cli) |
| tests | `manage.test.ts` (33), `cli.test.ts`, `n1-guard.test.ts`, `import-boundary.test.ts` (+1, allows `src/core/authority.ts`), S-U1b tests adapted (`support/fixture-deactivate.ts`), U-A2b `clearLock` tests moved to `manage.test.ts`, one typecheck fix in `tests/core/authority-gate.test.ts` (post-merge: `employeeId: null`) |

U-A4a merge: four textual conflicts (CONTRACT order paragraph, `replay.test.ts` event count 13 + `assertTransactionPayload`, `correction-order`/`correction-refusals` tests where S-U2's other-company employee and U-A4a's manager/grant both apply). Resolved by keeping both; the `authority-gate.test.ts` typecheck fix is the only code touch.

## HARD S-1 position (nothing crossed)
- `recordCorrection`: no route/IPC/UI/CLI reaches it. `n1-guard.test.ts` also bans importing it from `apps/` and `tools/`. In code it requires a grant from `authoriseAction` (manager PIN), spent at A-1 (U-A4a, `tests/core/authority-gate.test.ts`).
- `verifyEmployeePin`, `signIn`, `resolveOperator`, `signOut`, `authoriseAction`, `changeOwnPin`: unexposed, N-1 test. The §2.2 throttle (D-499) is **not built**; `changeOwnPin` is another guess surface (counters apply) and is therefore also unexposed.
- Catalogue admin untouched (still 127.0.0.1, unauthenticated until a separate decision).
- No PIN/pepper/key/token in logs, argv, events, errors (greps in `manage.test.ts`, `cli.test.ts`). Pepper custody S-2 open: `cli-main.ts` always throws `PepperSourceNotConfiguredError`; **the real command cannot run yet** and a test pins that it reads no key file / pepper variable.
- Real staff data: none (synthetic `Test…` names only).

## Reviewer — check these (security rubric, §1 tripwire)
1. **Grant spend** (`manage.ts` `grantAtIngress` / `spendInTx`) against `finalise.ts` `spendAuthority`: reads the private `snapshotOf`, not the object's mutable fields; action, company, `forEventId`, exact `bind` equality; expiry on the server clock; approver re-read after the manager row locks; single use through `event_id = grantId`; rollback removes the approval on any later refusal (tests `refuses an expired grant, a revoked approver and a reused grant`).
2. **Self-escalation**: a staff member cannot obtain a `staff.manage` grant (`authoriseAction` → `not-a-manager`), and `updateEmployee` cannot set a role. Is there any other writer of `employee.role` / `deactivated_at`? (`n1-guard` asserts only `manage.ts` in `src/`.) `createEmployee({role:'manager'})` is still ungated and in-process (D-527 b) — **decide whether that needs a gate before merge**; it creates a manager with no credential, who can approve nothing until a host-side bootstrap/recover or a gated reset gives them a PIN.
3. **D-516 gate**: both setters call `endSessionsForEmployee` after commit; read U-A3's ordering (revocation recorded before flush). Is the same-process window between commit and the call acceptable (D-529)?
4. **last-manager** and the lock order (employee rows `FOR UPDATE` by id, then credential): PGlite cannot show a race; Postgres behaviour is **PG17-unproven**. Look for an inversion with `verifyEmployeePin` (credential first, employee read without lock) and `signIn`.
5. **Promotion path**: verifier dropped, `must_set`, 10-minute window; `setOwnPin` hashes with the employee's CURRENT role (managers: six digits) and re-checks the role under lock.
6. **`setOwnPin` has no grant** (window = authority). Confirm that matches §6.1 and that a stale window cannot be reused (`setup_expires_at` cleared on set; reset replaces it).
7. **CLI**: refusal order (argv → TTY → `DATABASE_URL` local → pepper → DB open → usable-manager check → prompt); `assertLocalDatabaseUrl` edge cases (`?host=`, `hostaddr`, IPv6, a hostname that merely starts with `localhost`); no echo of argv values; `readSecret` raw-mode loop in `cli-main.ts` is **not run by any test** (needs a real TTY) — read it; a `bootstrap --create-manager` that creates a row and then loses the race in `bootstrap.ts` leaves a manager without a PIN (harmless: no credential, no authority).
8. **Import boundaries**: `src/staff` may import only `src/core/authority.ts` (which imports nothing); `cli.ts` is the sole importer of `bootstrap.ts`; nothing under `apps/`/`tools/` imports the banned names (AST test, shown RED on planted sources).
9. **Duplication**: `spendInTx` repeats `finalise.ts` A-1's approval append. A change to the `authority.approved` payload must touch both (flagged in D-524).
10. Removed `clearLock`: confirm nothing else called it (`git grep clearLock` is empty outside comments).

## NOT done / unproven (said plainly)
- **PG17-unproven** (D-224): every test ran on PGlite only. The `FOR UPDATE` lock order, `pos_app` privilege path for the new statements (`SELECT … FOR UPDATE` on `employee`, `UPDATE employee SET role`, credential INSERT/UPDATE, journal INSERT) and concurrency are argued, not run. `employees-pos-app.test.ts` (PG-only) no longer covers the `role` UPDATE or `deactivateEmployee`'s real statement path as `pos_app`; `manage.test.ts` does on the PG leg, unrun.
- Not run: the full `npx vitest run` suite and `npm run lint:append-only` (small machine, one file at a time). Run on the files this unit touched are listed in the report; the driver's integrate leg must run the whole suite.
- **No reactivation; `createEmployee` ungated; name edits ungated; no HTTP/IPC/UI; no per-register throttle; no `findRecordedTransaction` / approval-token registry (U-A4b); no UI (U-A6/U-A7).**
- The CLI has never run against a real TTY or Postgres; it cannot until S-2 supplies a pepper source.
- Contract text is unnumbered; no migration number claimed.

## Review-fix delta (second commit set; reviewer: look at these only)
- **Merged `origin/main` (561f868)** cleanly. Decisions renumbered D-517…D-522 → **D-524…D-529**; new **D-530, D-531, D-532**.
- **D-530** `createEmployee` refuses `role: 'manager'` (`authority-required`); `src/staff/host-create.ts` `createManagerOnHost` is the CLI's only creation path (sole importer `cli.ts`, with `bootstrap.ts`; N-1 and import-boundary tests cover `src/`, `apps/`, `tools/`, `db/`). D-527(b) text corrected.
- **N-1 banned list** now also: `setOwnPin`, `startPinReset`, `clearEmployeeLock`, `changeEmployeeRole`, `deactivateEmployee`, `createManagerOnHost`, each with a planted RED case.
- **D-531** `verifyEmployeePinAt` locks the employee row (`FOR NO KEY UPDATE`) before the credential; source-order tripwire. Check: does `FOR NO KEY UPDATE` + the `pos_app` UPDATE column grant hold on PG17, and is `signIn`'s path (calls verify) still free of inversion? **PG17-unproven; no 40P01 retry.**
- **D-532** `endSessionsAfterCommit` swallows a post-COMMIT flush failure; test with failing journal inserts. AST tripwire updated to the helper.
- `authority-gate.test.ts`: new field-by-field comparison of core A-1's approval event and `manage.ts`'s.
