# Lane `testfix` — live state

**Branch:** `lane/testfix` (local-only mode, D-956: no push/fetch/gh) · **Decisions:** D-1123…D-1125 used so far (range D-1123…D-1172) · **Brief:** `BRIEF.md`

## Now

**Phase: units merged into `lane/testfix` (@ f6256fa), full-suite run one directory at a time in flight.** All five clusters reproduced on `main` @ `9f94cbe`, classified (D-1123), fixed on one unit branch each, gated per unit (typecheck + lint:append-only + failing file green + neighbour dir green, local PGlite, R-4a, PG17-unproven). No code regression except one verified contract regression (D-1124). D-107 never weakened: grants go through `tests/support/authority.ts` fixtures; the `authority-required` refusal stays pinned by `tests/core/authority-gate.test.ts:163`; no route, no contract change.

## Done

- Reproduce + classify (D-1123): AC-7 ×5 = missing python deps (`loguru`/`pandas`/`lxml`, no pip on this box); D-105 ×1 = §7.14 slice swallowing §7.17's `denominations` rows; S-U2 ×2 = grant fixture on the counting db / sign-in refusing the deactivated employee; journal/lint ×1 = stale pin (3rd file since U-D1) **plus** `append-only.test.ts` export-naming pin broken by U-D2's helper exports (found via full tests/journal run, not in the BACKLOG list); verify-batch ×2 + replay-interleaved + void-closure = suite-level `authority-required`. `import-boundary` and all of `tests/export` (530 tests) were already green on `main` — stale BACKLOG lines.
- Unit branches (all merged into `lane/testfix` @ f6256fa):
  - `lane/testfix-journal-lint` @ d69a3f7 — D-1124: `NR_DESC`/`nrRangeSql`/`compareNr` moved to new `src/numbering/nr-order.ts` (restores the repository append*/read* pin), importers updated; lint pin 2→3. Gates: tests/journal 426✓, tests/numbering 12✓, tests/reports 348✓ (covers drawer import), typecheck+lint ✓.
  - `lane/testfix-d105` @ 770a1d3 — §7.14 slice bounded at next `### ` (advertised=24, all tested, all thrown). Gate: tests/core 211✓ + only known su2-cluster red.
  - `lane/testfix-su2` @ de036fe — correction leg mints grant on the raw handle; deactivated-correction test grants while active, then deactivates. Gate: tests/core 212✓ + only known d105-cluster red.
  - `lane/testfix-ac7` @ c7317c0 — `availability()` probes `import cryptography, loguru, pandas, lxml`; deps-less machine skips locally with named reason (UNPROVEN locally), CI still runs the leg (ci.yml installs the pins). Gate: tests/acceptance 36✓+5skip, tests/signing 70✓.
  - `lane/testfix-spike-grants` @ 6116d36 — D-1125: genuine grants in the 3 spikes; fixture manager provisioned (`ensureManager` on roots, `empIds` 9001 in spike master data); minted non-transaction event ids normalised in cross-run journalState/XML comparisons. Gates: tests/sync 45/45✓, tests/offline green (replay-interleaved 9✓+1skip, void-closure✓).
- Decisions D-1123…D-1125 appended to `.planning/DECISIONS.md`.

## READY TO MERGE

Local-only mode (D-956) → R-4a gates: review + local PGlite, **PG17-unproven**. No rendered artifact (test/fixture/src-helper changes only); the verifier gate is the targeted vitest runs above plus the full-suite run below.

| Unit branch | Head | Local PGlite gate | Decision |
|---|---|---|---|
| `lane/testfix-journal-lint` | d69a3f7 | journal 426, numbering 12, reports 348; typecheck+lint green | D-1124 |
| `lane/testfix-d105` | 770a1d3 | tests/core green except su2-cluster red | D-1123 |
| `lane/testfix-su2` | de036fe | tests/core green except d105-cluster red | D-1123 |
| `lane/testfix-ac7` | c7317c0 | acceptance 36+5skip, signing 70 | D-1123 |
| `lane/testfix-spike-grants` | 6116d36 | sync 45, offline green | D-1125 |

`lane/testfix` @ f6256fa carries all five (disjoint file sets, clean merge). Full-suite totals: see "Full-suite run" below.

## Full-suite run (one directory at a time, serial)

(running — totals appended at phase boundary)

## For the driver

- BACKLOG B-backlog-failures: propose striking `import-boundary` ×2 and the `tests/export` item — both green on `main` @ `9f94cbe` before this lane (rows 53/57/72). Remaining items all fixed by the units above; propose striking the whole entry once these merge.
- AC-7 leg cannot execute on this machine (no pip; no loguru/pandas/lxml) — green here = local skip with named reason; UNPROVEN locally, proven in CI history, still mandatory in CI via the extended probe.
- One `src/` change in the lane (D-1124, helper move, zero behaviour change, pinned by byte-equality tests) — no red-on-main `src/` bug found, nothing driver-level to flag.

## BLOCKED — needs human

(none)
