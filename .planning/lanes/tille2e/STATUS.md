# Lane `tille2e` — live state

**Branch:** `lane/tille2e` · **Decisions:** D-1062…D-1111 (append-only, this branch only, R-9) · **Mode:** local-only (D-956 — no push/fetch/gh; driver integrates and moves local `main`).
**Brief:** `.planning/lanes/tille2e/BRIEF.md` · **Goal:** close the till Playwright e2e proof gap (B-K5b / D-440): run the full suite for real in Chromium, integrate `fix/till-e2e-triage` @ `956f090` + `verify/till-e2e` @ `814e5cb`, add AC-11's O8 sale, run the till vitest suite, report.

## Now

2026-11-30 — **BRIEF exit reached.** Full Playwright suite green for real: baseline on unpatched `main` @ `67f6b88` = 19 passed / 3 failed of 22 (exactly D-952's overflow + D-953's double-tap ×2); after merging `fix/till-e2e-triage` and adding the O8 case: **24 passed / 0 failed (4.2 min)**, headless Chrome for Testing 153.0.8010.12 (chromium-1243, Playwright 1.63.0), port 4393. Till vitest: 7 files / 61 tests / 0 failed. Report: `.planning/lanes/tille2e/E2E-REPORT.md`. No processes left running.

## Done

- `git merge main` → fast-forward to `67f6b88` (row 65 U-D8 + D-1112/D-1113 renumber + BRIEF). No push (D-956).
- `npm ci` root (67 pkgs) + `apps/till/web` (158 pkgs), node v24.22.1.
- `git merge verify/till-e2e` @ `814e5cb` → `32beab0` (`docs/DEV-ENV.md` + `tools/env/chromium-libs.sh`, no-root PREFIX recipe; reviewed version wins over the fix branch's older copies).
- Chromium env up: `tools/env/chromium-libs.sh` → `~/.cache/pos-chromium-libs` (14 debs, SHA256-verified vs apt, `ldd` self-check clean, fonts DejaVu+Liberation with aliases); `npx playwright --version` 1.63.0 in `apps/till/web` with the prefix; headless launch smoke PASS.
- Baseline full suite on `67f6b88` (private port 4393, subshell env): 19/22 — failures recorded (`order-entry:102 @1024x768` "Tilføj · 38,00 kr overflows"; `tender:84` double-tap @1180x820 + @1024x768 `toBeFocused` inactive).
- `git merge fix/till-e2e-triage` @ `956f090` → `28f7638` (`tender.spec.ts` + `styles.css` + D-952…D-954; no D-heading collision).
- O8 sale added to `e2e/server.spec.ts` → `350f250`: AC-11 (B-4) O8 — 3 × Caffè latte, Stor + Havre + Vaniljesirup (modifiers across Størrelse/Mælk/Ekstra = 3 categories), qty 3, cash 200 → change 26,00 kr; receipt on screen === stored `rendered_receipt`, contains `3 stk`/`Havre`/`Vaniljesirup`/`Kontant (CASH) 174,00`, 40-col fit. Typecheck exit 0.
- Final full suite on `350f250`: **24/24 passed (4.2 min)** — all 5 B-K5b cases proven (overflow @1024×768 ✓, 40-col receipt fit ×2 ✓, double-tap focus ×2 ✓) + O8 ×2 ✓.
- Till vitest `npm test --prefix apps/till/web` (no Chromium env leaked): **7 files / 61 passed / 0 failed (19.9s)**.
- D-1062 (execution mechanics) + D-1063 (results) appended to DECISIONS.md.

## READY TO MERGE

- **`lane/tille2e` @ `HEAD` (see `git log`; latest commits `32beab0`, `28f7638`, `350f250`, plus STATUS/report/D-commits)** — local-only mode, PG17-unproven (D-956/D-224: no push/CI possible; last real CI head unknown since the billing outage). Content: `docs/DEV-ENV.md`, `tools/env/chromium-libs.sh`, `apps/till/web/e2e/server.spec.ts` (+O8), `apps/till/web/e2e/tender.spec.ts` + `apps/till/web/src/styles.css` (via merged `fix/till-e2e-triage` @ `956f090`), D-952…D-954, `.planning/lanes/tille2e/{BRIEF,STATUS,E2E-REPORT}.md`, D-1062/D-1063.
  - Gates on the head: till-web `tsc` exit 0 ✅ · Playwright full suite **24/24** (headless Chromium 153, both viewports, port 4393) ✅ · till-web vitest **61/61** ✅ · CI **not run (local-only, PG17-unproven)** ⚠️ · review: self-reviewed lane diff; independent code-reviewer pass still owed at integration (R-4) — diff is small and touches only `apps/till/web/**`, `tools/env/**`, `docs/DEV-ENV.md`, `.planning/**`.
  - Verdict: the e2e proof gap (B-K5b/D-440) is **closed on the real artifact**: 5 previously unproven cases + AC-11's O8 now run green in a real browser. Caveats in E2E-REPORT.md (emulated touch, no headed run, kiosk fonts unmeasured).

## For the driver

- Merge `lane/tille2e` into local `main` (fast-forward); propose BACKLOG B-4 checkbox updates from E2E-REPORT.md: B-K5b's 5 cases re-run green with the full font recipe (monospace alias = Liberation Mono); AC-11 O8 added to the e2e; `apps/till/web` vitest run locally 61/61 (CI line for it remains the driver's call).
- Note for CLAUDE.md checkout/staff rows: "U-K5b real-browser smoke PARTIAL, 5 of 15 e2e cases unproven (D-440)" and "the till's Playwright e2e NOT RUN (Chromium lacks libatk-1.0.so.0)" are now superseded — the suite ran green 24/24 on 2026-11-30 (PG17-unproven, local-only).
- `fix/till-e2e-triage` and `verify/till-e2e` are now fully contained in `lane/tille2e`; the parked branches can be deleted once merged (deleting merged local branches is fine, S-4).

## BLOCKED — needs human

(none)
