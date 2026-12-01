# Lane `dayend2` — item 7 phase 2: routes, UI, download, recovery (asks answered)

**Read first, in order:** `CLAUDE.md`, `.planning/LANES.md` (R-1…R-10 binding), `.planning/lanes/_COMMON.md`, `.planning/lanes/dayend/BRIEF.md` (phase-1 history + owned paths), `.planning/day-end-reporting/PLAN.md` §U-D11…U-D14, then this brief.
**Lane branch:** `lane/dayend2` — created 2026-12-01 from `main`. **Decision IDs:** **D-1130…D-1179** (append-only, on `lane/dayend2` only; D-1128/D-1129 are the driver's).
**Live state:** `.planning/lanes/dayend2/STATUS.md`.

## Mode: local-only (D-956)

No `git push` / `git fetch` / `gh`. Commit locally; driver integrates and moves local `main`; `git merge main` when told. Gates R-4a; READY lines say **"local-only mode, PG17-unproven"**. Node: `export PATH=/home/claude/.cache/node-v24.22.1/bin:$PATH`; own `npm ci` per worktree. 9 GiB / 4 cores: one test process at a time, `--no-file-parallelism`, wrap long runs in `timeout 600`. **Standing delegation (D-1129):** on any new §1 trigger, proceed on the team's documented recommendation, log it with the delegation source, and name it in STATUS *For the driver* (the driver briefs Telegram).

## What changed

The human answered the S-1 asks on Telegram 2026-12-01 (D-1128): **7-A = A** (all new till routes incl. the manager download), **7-B = GA** (no close-with-difference grant), **U-D14 = YES**. So:

- **U-D11 READY now** (PLAN §U-D11: was NOT READY on 7-A/7-B + U-D5b/U-D7b/U-D8b — all on `main` rows 56/63/65/69; merges only **with** U-D12 per D-754): till server routes — drawer open/close/count, X, Z, reads — loopback-only, bearer from PIN sign-in, manager role where the PLAN says so.
- **U-D12** after U-D11 on `main`: till web UI (open, X, close day, Z) + flip `requireDrawerSession` ON (AC-Z.31 goes live; U-D8b wired the literal `false`). Needs U-D8c's timing recorded (row 68) per D-854/D-932.
- **U-D13** after U-D11's plumbing: the manager download route (7-A option A included it).
- **U-D14**: design first (tech-lead section in PLAN §U-D14), then build the recovery command — manager-attributed corrective drawer event, append-only, reachable only from `drawer-state-inconsistent` (the approved envelope from the U-D14 ask).

## 7-B = GA note

No grant for close-with-difference. The two payload amendments D-667 asked for (`drawer.closed.xReportsInSession[]`, per-register standard float + `floatDeviationMinor`) are a PM/SPEC contract change — do NOT edit the SPEC or CONTRACT here; list them under STATUS *For the driver*.

## Owned paths (exclusive)

`src/day-end/**`, `src/reports/**`, `src/drawer/**`, `apps/till/**`, `tests/reports/**`, `tests/drawer/**`, `tests/day-end/**`, `tests/checkout/till-server/**`, `tests/acceptance/**`, `.planning/day-end-reporting/**`, `.planning/lanes/dayend2/**`, `.planning/DECISIONS.md` (your range). Contract bumps numbered at merge (next free minor on `main`: **1.33.0**); migrations next free: **`0013`** (then `tests/db/migrate.test.ts` + `docs/ERD.md`, R-2).

Coordination: lane `item6` builds the U-A4b correction route in `apps/till/server` — you own the drawer/X/Z/download routes there; keep your route files disjoint (e.g. `routes/day-end.ts` vs their `routes/correction.ts`), merge `main` before every gate, and flag overlaps in STATUS *For the driver*. Do NOT touch the correction route or `recordCorrection` callers (D-107 until U-A4b lands, then only per the approved envelope). Driver-only files (R-3) untouched.

## Gates & exit

R-4/R-4a per `_COMMON.md`: one review round norm, one verifier pass per READY head (a browser surface needs a real-browser smoke per D-388 — Chromium works now via `tools/env/chromium-libs.sh` + `docs/DEV-ENV.md`, headless shell is enough for the e2e pattern lane tille2e used). READY TO MERGE lines in STATUS.md with branch + sha + verdicts. 3 failed gate rounds → park (R-8). **Exit:** U-D11+U-D12 merged as one unit (D-754), U-D13 and U-D14 READY-or-merged, STATUS final.
