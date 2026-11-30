# Lane `tille2e` — live state

**Branch:** `lane/tille2e` · **Decisions:** D-1062…D-1111 (append-only, this branch only, R-9) · **Mode:** local-only (D-956 — no push/fetch/gh; driver integrates and moves local `main`).
**Brief:** `.planning/lanes/tille2e/BRIEF.md` · **Goal:** close the till Playwright e2e proof gap (B-K5b / D-440): run the full suite for real in Chromium, integrate `fix/till-e2e-triage` @ `956f090` + `verify/till-e2e` @ `814e5cb`, add AC-11's O8 sale, run the till vitest suite, report.

## Now

2026-11-30 — Environment up per `docs/DEV-ENV.md` + `tools/env/chromium-libs.sh` (merged from `verify/till-e2e` @ `814e5cb` as `32beab0`): root `npm ci` (67 pkgs) + `apps/till/web` `npm ci` (158 pkgs) done with node v24.22.1; 14 debs unpacked to `~/.cache/pos-chromium-libs` (SHA256-verified against apt), `ldd` self-check clean, Playwright 1.63.0 / chromium-1243 headless shell launches (smoke OK). Baseline full Playwright suite (22 tests, 1 worker, `TILL_E2E_PORT=4393`, headless, list reporter) running against unpatched `main` @ `67f6b88` — recording which cases fail before the triage fixes merge.

## Done

- `git merge main` (fast-forward to `67f6b88`: row 65 U-D8 + D-1112/D-1113 renumber + this BRIEF) — local-only, no push (D-956).
- `git merge verify/till-e2e` @ `814e5cb` → `32beab0`: `docs/DEV-ENV.md` + `tools/env/chromium-libs.sh` (no-root PREFIX recipe). Clean, no conflicts.
- Chromium env: `tools/env/chromium-libs.sh` → `~/.cache/pos-chromium-libs` (14 pkgs, verified); `source env.sh` in a subshell only; `npx playwright --version` = 1.63.0 inside `apps/till/web`; headless launch smoke PASS.

## READY TO MERGE

(none yet — local-only mode, PG17-unproven; READY lines land after the post-triage suite run)

## For the driver

- Parked-branch integration is happening directly on `lane/tille2e` (BRIEF allows "merge them into your unit branch after merging `main` in"): `verify/till-e2e` merged as `32beab0`; `fix/till-e2e-triage` @ `956f090` next (brings `tender.spec.ts` + `styles.css` fixes + D-952…D-954 — no ID collision with `main`, verified).
- BACKLOG B-4 proof-gap lines (B-K5b 5 cases + AC-11 O8 + till-web vitest) get their checkboxes via this lane's results — propose the B-4 edit in the final STATUS.

## BLOCKED — needs human

(none)
