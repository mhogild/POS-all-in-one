# SUMMARY: item 5, staff PIN & authority (lane `staff`)

**Written** 2026-11-01 by solution-lead, from git on `origin/main` `cf50bcb` (contract 1.30.0, migrations through `0012`).
**Status: CLOSED FOR BUILD, not done in outcome terms.** Every READY unit of `PLAN-AUTH-UNITS.md` and of the earlier
`PLAN.md` / `AUTH-DESIGN.md` is on `main`. Nothing was proven on Postgres 17, the Playwright e2e for the till has never run,
the browser proof is two headless-shell smokes with notes, and no real person, PIN or key is involved anywhere.

**Resume from:** this file, then `SPEC.md` (steps 1-2), `AUTH-DESIGN.md` (steps 3, human-approved), `PLAN-AUTH-UNITS.md`
(U-A2c...U-A7), `OUTCOME.md`, then `docs/ARCHITECTURE.md` -> "As built - staff and authority". Per-unit gate records:
`.planning/RUN.md` rows below. Verifier notes (session scratch, not in the repo): `verify-staff-ua*.md`.

## 1. What shipped (all on `main`; merge-queue row from `.planning/RUN.md`)
Hashes in the Row column are the integration tips or merge commits RUN.md records for that row (rows 18, 19, 22 cite the integration commit; row 57's `5dbff01` is the `--no-ff` merge commit of `lane/staff-ua7c`), not unit heads.
| Unit | What | Row | Contract / migration |
|---|---|---|---|
| S-U1a | Employee master data: names, `role` label, one-way deactivation, column-level `UPDATE` grant | 18 (`b98f353`) | 1.15.0 / `0009` |
| U-A1 | PIN hashing (scrypt + pepper), no caller | 19 (`d24d289`) | - |
| S-U1b | In-process employee API (tenant-isolated, never deletes) | 22 (`61beeb2`) | - |
| U-A2a | `employee_credential` + four auth journal event types (13999 SAF-T mapping pending the advisor) | 23 | 1.17.0 / `0010` |
| U-A2b | `verifyEmployeePin` with escalating locks (stacked on U-A2a) | 23 | 1.17.0 |
| S-U2 | Sale attribution: `employeeId` required, checked against the signed `empId` | 24 | 1.18.0 |
| U-A5a | Bootstrap / recover cores (unwired, D-512) | 29 | - |
| U-A3 | Operator sessions (register-bound, idle, switch) | 30 | 1.21.0 |
| U-A2c | Per-register PIN throttle; **D-499 (h) retired** | 35 | 1.23.0 |
| U-A4a | `AuthorityGrant` + core A-1 gate on corrections | 42 | 1.24.0 |
| U-A5b | `staff.manage` lifecycle, last-manager rule, D-516 session end, inert host bootstrap CLI | 42 | 1.24.0 |
| U-A7a | Checkout attributes from the signed-in operator (`OperatorContext`); D-516 F-1 fallback kept beside U-A5b | 44 | 1.26.0 |
| U-A6 | Catalogue admin behind manager sign-in (D-168's "until item 5" expiry met) | 46 | no change |
| U-A7b | Till session routes: public tiles + PIN sign-in, bearer sessions, sign-out (13 routes in all) | 57 (`5dbff01` merge, ff from `integrate/staff-ua7bc`) | no change |
| U-A7c | Till web UI: tiles, PIN pad, switch, lock, idle return; `TEST-FIXTURE` employee removed (D-867) | 57 | no change |

Related, not item 5's: row 53 repaired `tests/export` fixtures broken by U-A4a's grant fixture (D-890...D-892). Row 21 saft
S-U-5 put employee names into the export (closes F-6; real staff data still waits on S-3).

## 2. Acceptance criteria
No test was re-run for this checkpoint. Verdicts come from the RUN.md gate records and the verifier notes. Every row is
PG17-unproven (CI billing outage since 2026-10-09, D-224).

### 2.1 SPEC.md (steps 1-2), 14 ACs
| AC | Verdict | Note |
|---|---|---|
| 1, 2 | met | S-U1a, row 18 |
| 3 | **met with notes** | `pos_app` grant block and `PRIVILEGE_MATRIX` entry proven on PGlite only; the PG leg never ran |
| 4 | met | F-6 probe removed; the export side closed by saft S-U-5 (row 21) |
| 5, 6, 7, 8 | met | S-U1b, row 22 |
| 9 | met | boundary test; since U-A7b the guard (`import-boundary`, `n1-guard`) also covers `apps/` |
| 10 | met | S-U2, row 24 |
| 11 | **met with notes** | cross-tenant answer and the attribution `SELECT` as `pos_app` unproven on real Postgres |
| 12, 13 | met | replay does not re-judge history; payment `empId` limitation is in CONTRACT |
| 14 | met | synthetic names only (`Test`/`Medarbejder-...`, dev tiles `Anna D.`/`Bo D.`/`Leder D.`) |

**Tally: 12 met, 2 with notes (AC-3, AC-11), 0 unmet.**

### 2.2 PLAN-AUTH-UNITS.md (steps 3+), per unit
| Unit | ACs | Verdict |
|---|---|---|
| U-A2c | 12 | met on the local PGlite gate; ACs 3/5/9 (the D-499 (h) test) green on the integrated head (row 35, D-582). Verifier VERIFIED-WITH-NOTES |
| U-A6 | 14 | met except **AC 7 (15 min / 8 h expiry) unproven in a browser** (`e2e-main.ts` has no clock; unit tests only), AC 9 403 page, the lock's journal event (AC 5 second half), Chrome save-password UI, product/option-group pages in the headless shell (row 46) |
| U-A7a | 6 | met on PGlite; verifier exercised the 9-route API in real Chromium, web UI not exercised (row 44) |
| U-A7b | 12 | **met with notes.** Unit gate (row 57): `tests/till/server/session-routes` 44/44, `scan` 17/17. Route smoke 18/18 PASS in a headless Chromium (`console-smoke.js`), plus manual rows incl. foreign-origin 403 (D-388). 60 s production idle not waited (15 s test value used) |
| U-A7c | 8 | **ACs 1-7 are written as Playwright e2e and did not run.** The only proof is the CDP walk (tiles, masked pad, wrong PIN, lock at the 5th, switch keeps the order, idle return, no storage/cookie/URL leak, bearer only on `/api/`, Enter re-smoke at `32e2db1`). AC 8 (unit tests) green: `apps/till/web` session 17, http 7, ui 10 |

Not on any AC list but built: U-A4a/U-A5b (PLAN.md / AUTH-DESIGN s.4-5 units) both reviewed PASS after a fix pass, verifier
VERIFIED-WITH-NOTES on PGlite.

## 3. What was NOT proven
- **Postgres 17: nothing.** `0009`/`0010` grants, `FOR UPDATE` concurrency in the credential lock, the attribution
  `SELECT` as `pos_app` and cross-tenant answers ran on PGlite only. Re-run CI on `main` the day billing returns; `0009`,
  `0010` grants and `role-separation` first.
- **Playwright e2e for the till: NOT RUN** (Chromium lacks `libatk-1.0.so.0` on this machine). The U-A7c e2e ACs 1-7 have no
  automated proof; the two headless-shell smokes are all there is, and they are VERIFIED-WITH-NOTES.
- **Cash tender in a real browser** (opening the cash panel froze the headless shell's renderer; environment, not shown to be an
  app bug), **headed Chrome**, touch emulation / 1180x820, **a11y (axe), keyboard-only pad use**, the **60 s production idle**
  (15 s test value), that the PIN appears only in request bodies (bodies not captured), journal events for till sign-in/out in
  a browser. U-A6: expiry in a browser.
- **`apps/till/web` tests are not in CI** (carried from item 4).
- **Real keys and people: none.** The pepper, the dev manager PIN and every tile are synthetic and in memory (S-2, S-3).

## 4. KR instrument
SPEC s.1 names **no KR instrument for this item**: "no number moves here on its own. This is an enabler" for KR2.1 / KR2.3
(F-6 at the schema level) and for items 6 and 7. AUTH-DESIGN s.2 names one trade-off number, **KR1.1 checkout speed**,
against the 60 s sticky-operator default (15-300 s setting). Neither is measured: the per-sale cost of the PIN pad and the
idle rule has been seen only in headless-shell smokes. A real-owner/barista session is the human's (S-3). Verdict for
OUTCOME.md: **never instrumented** (see `OUTCOME.md`; this is the item's own gap, not the checkpoint's).

## 5. Open asks (the human's) and what they block
- **S-2 - pepper / key custody.** The pepper is a dev pepper in memory; where a real one lives is unanswered. Blocks any
  deployment or real PIN.
- **S-3 - real staff data.** Names, PINs and the first real record wait on the human; so does any KR round.
- **AUTH-DESIGN s.9 S-5 questions** (retention/erasure of names, GDPR vs bogforingsloven) - for the Danish advisor.
- **Item 7/6 S-1 asks (Telegram 24-27)** are not item 5's, but U-A7d-style routes and the item-6 line-change grant depend on them.

## 6. Parked, and why (each is an unchecked box in `ROADMAP.md`)
- **U-A7d approval-dialog write path - NOT READY** (PLAN-AUTH-UNITS s.4.4): needs U-A4b on `main`, a new S-1, and a refund/void SPEC.
- **U-A4b** (manager-approval write surface): **no PLAN section** (D-509). Until it lands D-107 stays a merge-queue tripwire
  (closed in code by U-A4a + U-A5b, row 42).
- **M-1 staff-creation gate** (D-737): no route may expose employee creation until it needs a grant. Standing gate, not a defect.
- **L-1 / L-2** (D-740, U-A4a/U-A5b review lows) deferred.
- **BACKLOG I-1**: admin sessions (`apps/catalogue-admin/auth.ts`) are not ended when their manager is deactivated or changes role.
- **D-915**: the paper receipt prints the employee number (`Ekspedient: <empId>`), not a display name. A product call, reversal cheap.
- Remove the D-516 F-1 fallback in `src/checkout/service.ts`: U-A7b kept it (D-690 left removal to it); still there.

## 7. Decisions to look at
Low-confidence or expensive-to-reverse, by number: **D-229** (human S-1 approval of the PIN/authority design, D-467 for the
design itself - the design rows D-468...D-478); **D-499** (a)-(g) (`verifyEmployeePin` exposure rules, still binding);
**D-516** (session end on deactivation, fallback); **D-737** (the creation gate); **D-796** (n1-guard `ALLOWED_IN_FILE`
exceptions for host-only minting; widening is S-1); **D-867** (dev staff seeded NODE_ENV-gated; `auth.ts`/`dev-staff.ts` are
the only reviewed exceptions); **D-883/D-900** (U-A7b+U-A7c merged together; integrator gate). D-927...D-930 (this
checkpoint) are in `DECISIONS.md`. Id ranges used by the lane (overlapping on purpose, see STATUS.md): D-450...D-499 (first range), D-500...D-549 (second; D-500...D-510 U-A3, D-515, D-524...D-532 U-A4a/U-A5b, D-535...D-539 U-A2c), D-685...D-694, D-736...D-740, D-796, D-867...D-872, D-884...D-889.
