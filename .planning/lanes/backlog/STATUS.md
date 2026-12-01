# Lane `backlog` — live state

**Branch:** `lane/backlog` (local-only mode, D-956: no push/fetch/gh) · **Decisions:** D-1117…D-1166 · **Brief:** `BRIEF.md`

## Now

P3 — root-cause the PGlite test-memory growth (D-435, BACKLOG B-4 "Heavy core test files"). Baseline: every `migratedDb()`/`freshTestDb()` call pushes a new PGlite WASM instance into `opened[]` (`tests/support/db-handles.ts`) and instances are only closed in `afterAll(closeAll)` — so a 21-test file holds 21 live WASM Postgres instances. Measuring baseline peak RSS on the five heavy files first (one test process at a time, 9 GiB shared), then fixing and re-measuring.

## Done

- 2026-12-01: `git merge main` — no-op, `main` already @ `ef13a7d` (= lane head); `BRIEF.md` + D-1117 present. Read `CLAUDE.md`, `.planning/LANES.md`, `.planning/lanes/_COMMON.md`, `BRIEF.md`, D-1117, D-435, BACKLOG B-4.
- 2026-12-01: `npm ci` in this worktree (PATH node-v24.22.1), `tsc --noEmit` green.

## READY TO MERGE

(none yet — local-only mode, PG17-unproven; each unit gets a READY line here with branch + sha + verdicts per R-4a)

## For the driver

- (none yet)

## BLOCKED — needs human

(none)
