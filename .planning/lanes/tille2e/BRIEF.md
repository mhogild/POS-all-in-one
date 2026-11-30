# Lane `tille2e` — close the till Playwright e2e proof gap (B-K5b / D-440)

**Read first, in order:** `CLAUDE.md`, `.planning/LANES.md` (R-1…R-10 binding), `.planning/lanes/_COMMON.md`, then this brief.
**Lane branch:** `lane/tille2e` — created 2026-11-30 from `main`. **Decision IDs:** **D-1062…D-1111** (append-only, on `lane/tille2e` only, R-9; driver took D-1061).
**Your live state file:** `.planning/lanes/tille2e/STATUS.md` (commit at every phase boundary).

## Mode: local-only (D-956)

GitHub credential invalid → **no `git push` / `git fetch` / `gh`**. Commit locally; the driver integrates and moves local `main`. When told "`main` moved", `git merge main`. Gates are R-4a; READY lines say **"local-only mode, PG17-unproven"**. Node: `export PATH=/home/claude/.cache/node-v24.22.1/bin:$PATH` (npm not on default PATH). Each worktree its own `npm ci`.

## Goal

Items 4 and 5 closed for build but their real-browser proof is incomplete: the till's **Playwright e2e suite has never run** (Chromium lacked `libatk-1.0.so.0`; BACKLOG B-K5b, D-440 — 5 of 15 e2e cases unproven: Tilføj overflow, 40-col receipt fit ×2, double-tap focus ×2; plus AC-11's O8 sale missing from the e2e). Close that gap on the real artifact.

## Starting points (parked branches, both local, ~28 behind `main`)

- `fix/till-e2e-triage` @ `956f090` — fixes for the failing cases + triage notes (D-952…D-954): double-tap focus expectation matches the locked layout + guard-window round; sheet add button min-width at 1024×768.
- `verify/till-e2e` @ `814e5cb` — `docs/DEV-ENV.md` + `tools/env/chromium-libs.sh`: the **no-root recipe** for Chromium's shared libs (download verified .debs, extract to a local `PREFIX`, `LD_LIBRARY_PATH` in a subshell) + how to run the suite.
- Merge `main` into both (or merge them into your unit branch after merging `main` in) — merge, never rebase.

## Tasks, in order

1. Bring the environment up per `docs/DEV-ENV.md` / `tools/env/chromium-libs.sh` (network to the Ubuntu archive works; no root). Confirm `npx playwright --version` runs inside `apps/till/web` with the libs prefix.
2. Integrate the triage fixes, then **run the full Playwright suite** in `apps/till/web` (config: `apps/till/web/playwright.config.ts`, tests in `apps/till/web/e2e/`). Record exactly which of the 15 cases pass/fail.
3. Fix any still-failing case (the triage branch expected to have fixed most; the double-tap focus case has a known explanation — D-440). Add the missing **O8 sale** (qty 3, modifiers across 3 categories) to the e2e per AC-11 (BACKLOG B-4).
4. Run the till **vitest** suite too (`npm test --prefix apps/till/web`) — it is not in CI (BACKLOG B-4 line).
5. Write the results into a verifier-style report: real browser, headed/headless, every case, timings. READY TO MERGE lines in STATUS.md for each branch with head sha + verdicts.

## Owned paths (exclusive)

`.planning/lanes/tille2e/**`, `apps/till/web/**`, `tools/env/**`, `docs/DEV-ENV.md`, `.planning/checkout/**` is **NOT** yours (propose via STATUS *For the driver*).

Do NOT touch: `src/checkout/**`, `src/reports/**`, `src/drawer/**`, `src/day-end/**`, `apps/till/server/**` (lane `dayend`'s U-D8b will touch `apps/till/**` later — coordinate through STATUS *For the driver*, and merge `main` into your branch before every gate so conflicts surface early), `src/export/**`, driver-only files (R-3).

## Hard stops

- The till server stays **loopback-only, 127.0.0.1, no CORS, strict headers** (D-229/D-421): widening any of them is a new **S-1** — stop and write it under BLOCKED — needs human.
- **D-107**: no route may expose `recordCorrection`.
- No real staff data / no real people in tests (S-3) — fixtures only.
- If Chromium cannot be made to run even with the deb-prefix recipe, do not fake it: integrate the triage fixes + docs as a docs/test branch, mark the suite **"not run — environment"** in STATUS, and report.

## Budget & exit

9 GiB / 4 cores shared with the driver and lane `dayend`: one test process at a time, no dev servers left running. 3 failed gate rounds on one item → park it (R-8). **Exit:** suite run (or honestly blocked) + triage fixes integrated + STATUS final.
