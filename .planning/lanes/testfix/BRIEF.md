# Lane `testfix` — make the full local suite green on `main` (B-backlog-failures)

**Read first, in order:** `CLAUDE.md`, `.planning/LANES.md` (R-1…R-10 binding), `.planning/lanes/_COMMON.md`, then this brief.
**Lane branch:** `lane/testfix` — created 2026-12-01 from `main`. **Decision IDs:** **D-1123…D-1172** (append-only, on `lane/testfix` only, R-9; driver took D-1122).
**Your live state file:** `.planning/lanes/testfix/STATUS.md` (commit at every phase boundary).

## Mode: local-only (D-956)

No `git push` / `git fetch` / `gh`. Commit locally; the driver integrates and moves local `main`; `git merge main` when told. Gates R-4a; READY lines say **"local-only mode, PG17-unproven"**. Node: `export PATH=/home/claude/.cache/node-v24.22.1/bin:$PATH`; own `npm ci` per worktree. 9 GiB / 4 cores: one test process at a time, `--no-file-parallelism`.

## Goal

`main` @ `f79f3d7` has pre-existing red tests (BACKLOG **B-backlog-failures**, reproduced by lane `backlog`): `tests/staff/authority-script.test.ts` AC-7 ×5, `tests/staff/import-boundary` ×2, `tests/core/correction-refusals.test.ts` D-105 ×1, `tests/core/finalise-attribution.test.ts` S-U2 ×2, `tests/export` append-only export-names ×1, `tests/journal/lint` real-tree ×1, and SP-3/sync spikes calling `recordCorrection` without a grant (`authority-required`): `verify-batch` ×2, `replay-interleaved`, `void-closure`. P3 is fixed (row 71), so full-suite runs per directory now stay ≤ ~1.8 GB. **Make the full local suite green** — one failing file/cluster per unit branch `lane/testfix-<name>`.

## Method per failure

1. Reproduce on current `main` (targeted file, serial).
2. Classify: **test-outdated** (the behavior change was intended — e.g. U-A4a's authority gate now refuses raw `recordCorrection`; the spike must grant via the test fixture like other tests do, or assert the refusal) vs **code regression** (fix `src/`). Default expectation: after U-A4a/U-A5b the refusal is CORRECT; tests that relied on unauthenticated corrections are outdated — update them to grant first (see `tests/support/authority.ts` `ensureManager`/`ensureCredential`, now keyed on (company, id) per row 73). NEVER weaken the authority check itself (D-107), never expose `recordCorrection` on a route, no contract change.
3. Code regressions: small fix, own branch, and flag loudly in STATUS *For the driver* (a red-on-main src bug is a driver-level event).
4. Gate each unit: typecheck, lint:append-only, the failing file green + the neighboring suite dir green. Review per unit (one round norm).
5. Finish with a **full-suite run, one directory at a time**, and report the totals in STATUS.

## Owned paths

`tests/**`, `tools/**`, `src/**` (only for verified code regressions), `.planning/lanes/testfix/**`, `.planning/DECISIONS.md` (your range). Do NOT touch `apps/**`, driver-only files (R-3). No new routes, no CORS/host changes, no secrets.

## Exit

Full local suite green (or each remaining red item classified with a reason and a driver proposal in STATUS) + STATUS final. 3 failed gate rounds on one item → park it (R-8), take the next.
