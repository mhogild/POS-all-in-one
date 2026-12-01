# Lane `testfix` — live state

**Branch:** `lane/testfix` (local-only mode, D-956: no push/fetch/gh) · **Decisions:** D-1123…D-1172 · **Brief:** `BRIEF.md`

## Now

**Phase: reproduce + classify (B-backlog-failures).** `git merge main` no-op (already @ `9f94cbe`). Read CLAUDE.md, LANES.md, _COMMON.md, BRIEF.md, D-1122, BACKLOG B-backlog-failures. `npm ci` green in this worktree (node v24.22.1, npm 11.19.1). Reproduced every BACKLOG-listed red on `main` @ `9f94cbe`, targeted file, serial, `--no-file-parallelism`:

| BACKLOG item | On main now | Classification |
|---|---|---|
| `tests/acceptance/authority-script.test.ts` AC-7 ×5 | **5 failed** — `ModuleNotFoundError: No module named 'loguru'` from the vendored krypterings core (scripts run, deps missing; this box has python3 3.14 + `cryptography` but no `loguru`/`pandas`/`lxml`, no pip/ensurepip) | **test-outdated**: `availability()` probes archives + interpreter but not the import-path deps the driver needs; CI installs them (ci.yml), so extending the probe keeps CI strict (never false there) and makes a deps-less machine skip locally with the named reason, as the test's own header intends. Leg stays UNPROVEN locally, proven in CI history |
| `tests/staff/import-boundary` ×2 | **green (15/15)** — stale BACKLOG line (fixed at rows 53/57) | none |
| `tests/core/correction-refusals.test.ts` D-105 ×1 | **1 failed** — `every-refusal-the-contract-advertises-has-a-test`: untested+missing = `["denominations"]` | **test-outdated**: the §7.14 slice `indexOf('\n## ')` runs to `## 8.` and now swallows §7.17's drawer payload tables (U-D5b added `\| \`denominations\` \|` rows, contract 1.30.0). Bounding at the next `\n### ` gives advertised=24, untested=[], missing=[] (verified by replicating the test's regexes) |
| `tests/core/finalise-attribution.test.ts` S-U2 ×2 | **2 failed** — (a) correction leg of the ingress test: `counting.uses()` 13≠0 because `correct()` mints its grant on the counting db; (b) deactivated-employee correction: fixture `signIn` refuses the deactivated employee (`rejected`) before the correction is reached | **test-outdated**: pass the raw handle as `authorityDb` (the fixture's own doc says so); mint the grant while the employee is active, then deactivate, then correct — asserts the commit-time `employee-deactivated` refusal |
| `tests/export` append-only export-names ×1 | `file-name.test.ts` **green (11/11)** — stale; whole-dir run in flight to find the real one | tbd |
| `tests/journal/lint.test.ts` real-tree ×1 | **1 failed** — `filesScanned` 3≠2 in `src/journal` | **test-outdated**: `day-end-events.ts` was added by U-D1 (row 47); the CLI leg over the same tree passes (exit 0), so only the pin is stale → 3 |
| `tests/sync/verify-batch` ×2, `replay-interleaved`, `void-closure` | **all 4 suite-level FAIL** — `CorrectionError [authority-required]` / `FinaliseError [authority-required]` (void SALE) from U-A4a/U-A5b at the spikes' raw `recordCorrection`/void-`finaliseSale` calls | **test-outdated**: mint genuine grants via `tests/support/authority.ts` (`correctionGrant`/`saleVoidGrant`, both already exported from `tests/core/correction-fixture.ts`); never weaken D-107 — no route, no contract change |

No code regressions found so far — every red traces to an intended post-U-A4a/U-A5b/U-D5b behaviour change with an outdated test. Nothing flagged to the driver as a src bug.

## Done

- Setup: merge main, docs read, npm ci, serial repro of all BACKLOG items (logs under /tmp), classifications above (D-1123).

## READY TO MERGE

(none yet — units below in flight, one branch per cluster, local-only R-4a gates: typecheck + lint:append-only + failing file green + neighbour dir green)

| Unit branch | Cluster | Files | Status |
|---|---|---|---|
| `lane/testfix-journal-lint` | journal/lint pin | tests/journal/lint.test.ts | in flight |
| `lane/testfix-d105` | D-105 §7.14 slice | tests/core/correction-refusals.test.ts | in flight |
| `lane/testfix-su2` | S-U2 attribution ×2 | tests/core/finalise-attribution.test.ts | in flight |
| `lane/testfix-ac7` | AC-7 availability probe | tests/acceptance/authority-script.test.ts | in flight |
| `lane/testfix-spike-grants` | SP-3/sync/void-closure grants | tests/sync/verify-batch-fixtures.ts, tests/sync/verify-batch.test.ts, tests/offline/replay-interleaved.test.ts, tests/offline/void-closure.test.ts | in flight |

## For the driver

- BACKLOG B-backlog-failures: `import-boundary` ×2 and (apparently) the export append-only item are already green on `main` @ `9f94cbe` — propose striking them when the lane exits.
- AC-7 leg cannot execute on this machine (no pip, no loguru/pandas/lxml); green here means "skips locally, UNPROVEN locally" — it is proven in CI history (e.g. run 36750485869) and stays mandatory in CI via the extended probe.

## BLOCKED — needs human

(none)
