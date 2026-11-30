# Lane `dayend` — item 7 (day-end reporting & Z-report), build continuation

**Read first, in order:** `CLAUDE.md`, `.planning/LANES.md` (R-1…R-10 are binding), `.planning/lanes/_COMMON.md`, then this brief.
**Lane branch:** `lane/dayend` — created 2026-11-30 at `c0534e0`, which already contains the U-D7a2 + U-D7b chain (it is `lane/dayend-ud9`'s head). **Decision IDs:** **D-960…D-1009** (append-only, on `lane/dayend` only, R-9).
**Your live state file:** `.planning/lanes/dayend/STATUS.md` (commit it at every phase boundary).

## Mode: local-only (D-956)

GitHub credentials on this machine are invalid (`gh auth status` fails; `git ls-remote origin` → "Invalid username or token"), so **push, fetch and CI are unavailable**. Do **not** run `git push`, `git fetch` or `gh` commands — they fail and burn turns. Commit on your lane branches **locally**; the driver integrates and moves local `main`. When the driver says "`main` moved", run `git merge main` (the local ref), never `git fetch origin`. Gates run under **R-4a**: independent code-reviewer + verifier smoke + local PGlite gate; every READY line says **"local-only mode, PG17-unproven"** (no CI run id exists).

## Goal

Finish item 7's in-process core: bring the in-flight units below to READY TO MERGE and hand them to the driver, then build the next READY units per `.planning/day-end-reporting/PLAN.md` §5–§6. Item 7 is the roadmap's ▶ head (builds before item 6, D-591).

## In-flight branches to adopt (local branches; worktrees already exist under `.claude/worktrees/`)

| Branch | Head | Unit | State / next gate |
|---|---|---|---|
| `lane/dayend-ud7a2` | `020e452` | U-D7a2 grand totals + X/Z payload builders (D-921…D-926; review nits fixed `235f60b`) | READY after U-D7a1 (on `main`, row 62). Needs verifier pass + local gate → READY. Name the contract minor **1.31.0**; it owes the CONTRACT line "`ZReportErrorCode` gains `period-state-inconsistent`" (row-62 log). |
| `lane/dayend-ud7b` (chain inside `lane/dayend-ud9`) | `022a2cd` | U-D7b `generateX`/`generateZ` writers (D-939…D-945; review pass done, D-938) | READY after U-D7a2 on `main`. |
| `lane/dayend-ud9` | `c0534e0` | U-D9 `verifyZSequence` + replay proof + KR instrument | READY after U-D7b on `main` + S-R2 PASS (S-R2 on `main`, row 60). |
| `lane/dayend-ud8` | `ecb3b3b` | U-D8 AC-Z.31 cash gate, checkout half (D-901…D-905) | Stale base (34 behind `main`) → `git merge main` first. **Merges alone** (touches `src/checkout/**`). |
| `lane/dayend-ud8c` | `064eaa7` | U-D8c cheaper drawer-state read + bounded assembly read (D-947…D-951) | READY after U-D8 + U-D7a1 on `main`; **must land before U-D12**. |
| `lane/dayend-ud8b` (new) | — | U-D8b AC-Z.31 `apps/` half | READY after U-D8 on `main`. |

## Owned paths (exclusive)

`.planning/day-end-reporting/**`, `.planning/lanes/dayend/**`, `src/reports/**`, `src/drawer/**`, `src/day-end/**`, `src/checkout/**` (U-D8 only), `apps/till/**` (U-D8b and later till units only), `tests/reports/**`, `tests/drawer/**`, `tests/day-end/**`, `tests/checkout/**` (U-D8 tests only), `docs/CONTRACT.md` + `src/contract/types.ts` only via a minor numbered at merge time (next free on `main`: **1.31.0**), a migration only if needed (next free: **`0013`**; then also `tests/db/migrate.test.ts` + `docs/ERD.md`, R-2).

Do NOT touch: `src/export/**`, `tools/**`, `tests/export/**`, `.planning/saft-export/**` (lane `saft`), `src/journal/**` (read-only imports only), driver-only files (R-3: `ROADMAP.md`, `RUN.md`, `CLAUDE.md`, `README.md`, `BACKLOG.md`, `LANES.md` — propose under STATUS *For the driver*).

## Hard stops — do not build

- **U-D11 / U-D12 / U-D13 stay NOT READY**: they need the human's answers to S-1 asks 24–27 (Telegram, open since 2026-10-31 — drawer/X/Z/download routes). Do not expose any of those routes.
- **U-D14** needs a new S-1 ask and is not designed — do not build.
- **D-107 tripwire**: no route may expose `recordCorrection` (until U-A4b, unplanned).
- Item 6 (tabs/splits) is not this lane.

## Gates, budget, exit

R-4/R-4a per `_COMMON.md`: one review round is the norm (fix diff gets a short diff-only re-check), one verifier pass per READY head, READY TO MERGE line in STATUS.md with branch + head sha + review/verify verdicts + "local-only, PG17-unproven". Machine has **9 GiB / 4 cores**: one test process at a time, targeted vitest files while iterating, no dev servers left running. After 3 failed gate rounds on one unit, park it (R-8) and take the next. **Exit:** when U-D7a2, U-D7b, U-D9, U-D8, U-D8b, U-D8c are all READY/merged/in-flight with STATUS current and no other PLAN unit is READY (U-D11…U-D14 are not), write STATUS and stop.
