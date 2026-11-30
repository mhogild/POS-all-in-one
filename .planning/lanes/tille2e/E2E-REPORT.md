# tille2e — verifier report: the till's Playwright e2e, run for real (B-K5b / D-440)

**Date:** 2026-11-30 · **Lane:** `tille2e` @ `lane/tille2e` (local-only mode, D-956 — no push/fetch/gh; PG17-unproven, R-4a)
**Artifact under test:** the built till web app (`apps/till/web`, `vite build` + `tsc --noEmit`) served by the REAL till server `apps/till/server/e2e-main.ts` (`NODE_ENV=test`, in-memory dev boot, synthetic PINs only — no real staff data, S-3-safe) on **127.0.0.1 only** (`TILL_E2E_PORT=4393`, private per D-954; the config starts/stops the server itself).

## Environment (how Chromium was brought up, no root)

- Node v24.22.1, npm 11.19.1. `npm ci` at repo root (67 pkgs) and in `apps/till/web` (158 pkgs — its own package, not a workspace).
- `tools/env/chromium-libs.sh` (from `verify/till-e2e` @ `814e5cb`) → 14 debs `apt-get download`ed, **SHA256-verified against apt's records**, unpacked with `dpkg-deb -x` into `~/.cache/pos-chromium-libs/root`; `env.sh` sets `LD_LIBRARY_PATH` + `FONTCONFIG_FILE` (DejaVu + Liberation fonts with Courier New/Arial aliases). Sourced in a **subshell only**, never in npm/vitest shells. `ldd` self-check: headless shell has all libraries.
- Browser: Playwright **1.63.0**, **chromium-1243 headless shell = Google Chrome for Testing 153.0.8010.12**, already in `~/.cache/ms-playwright` (revision matches @playwright/test). Launch smoke PASS.
- **Mode: headless** (`chromium.launch({ headless: true })` via the config's default project). Headed Chrome not run (the recipe's headed libs — libcups2/libcairo2/libpango — are deliberately not in the script; the e2e suite only needs the headless shell).
- One test process at a time (9 GiB shared with lane dayend): single `npx playwright test` (config `workers: 1`, `fullyParallel: false`), then `vitest run` after it finished. No dev/e2e server left running (port 4393 free after the runs).

## Results — full suite, final head `350f250` (+ merges `32beab0`, `28f7638`)

**24 passed / 0 failed (4.2 min)**, list reporter, per-test timings:

| # | Case | Result |
|---|---|---|
| 1 | order-entry: every category and every sheet @ 1180×820 | ✓ 19.1s |
| 2 | order-entry: blocked tap feedback; O2 rings @ 1180×820 | ✓ 11.8s |
| 3 | order-entry: every category and every sheet @ **1024×768** (was the Tilføj-overflow failure) | ✓ 20.6s |
| 4 | order-entry: blocked tap feedback; O2 rings @ 1024×768 | ✓ 7.7s |
| 5 | server: AC-11 O2 cash+change then manual card over HTTP @ 1180×820 | ✓ 8.3s |
| 6 | server: **AC-11 (B-4) O8 — qty 3, modifiers across 3 categories, cash @ 1180×820 (NEW)** | ✓ 6.3s |
| 7 | server: AC-11 O2 + card @ 1024×768 | ✓ 9.6s |
| 8 | server: **AC-11 (B-4) O8 @ 1024×768 (NEW)** | ✓ 6.8s |
| 9 | server: a page on another origin cannot write to the till (403s, no CORS) | ✓ 5.9s |
| 10–16 | sign-in: tiles/PIN/keyboard, AC 1/2 operator switch, AC 3 idle sign-out (ZERO requests), 401 source of truth, Lås, AC 4 lockout | ✓ 4.9/1.3/7.8/18.5/5.3/2.8/5.2s |
| 17 | tender: cash change, locked state, receipt (40-col fit) @ 1180×820 | ✓ 8.1s |
| 18 | tender: **double tap on Afslut @ 1180×820 (was failing)** — 8 rounds incl. the real guard-window tap on "Næste ordre" | ✓ 20.9s |
| 19 | tender: manual card decline→approve @ 1180×820 | ✓ 7.9s |
| 20 | tender: selected tab legible with sheet open @ 1180×820 | ✓ 2.8s |
| 21 | tender: cash @ 1024×768 (40-col receipt fit ✓) | ✓ 8.3s |
| 22 | tender: **double tap @ 1024×768 (was failing)** | ✓ 20.6s |
| 23 | tender: manual card @ 1024×768 | ✓ 6.3s |
| 24 | tender: tab legibility @ 1024×768 | ✓ 3.4s |

The previously unproven 5 cases (B-K5b) are now all proven: Tilføj overflow @1024×768 (#3, fixed by D-952's CSS), 40-column receipt fit ×2 (#17, #21 — the Liberation-font recipe fixed the font-dependent one), double-tap focus ×2 (#18, #22, fixed by D-953's corrected expectations + a real guard-window round). AC-11's missing O8 sale is in (#6, #8): 3 × Caffè latte, Stor + Havre + Vaniljesirup = modifiers across 3 categories (Størrelse/Mælk/Ekstra), qty 3 via the sheet stepper, 174,00 kr cash with 26,00 kr change; basket line, total, locked state, sale number, on-screen receipt === stored `rendered_receipt` (`/api/receipts/:transactionId`), receipt contains `3 stk`, `Havre`, `Vaniljesirup`, `Kontant (CASH) 174,00`, and the 40-col fit check.

## Baseline (same machine, unpatched `main` @ `67f6b88`, before the triage merge)

**19 passed / 3 failed of 22 (3.4 min)** — the 3 failures are exactly the triage's diagnosis: `order-entry:102 @1024x768` ("Tilføj · 38,00 kr overflows", D-952) and `tender:84` double-tap @ both viewports (`expect(getByTestId('next')).toBeFocused()` received inactive on the first "touch 80 ms" round, D-953). So the fix pass is attributable: baseline 3 failures → final 0, suite grew 22 → 24 with O8.

## Till vitest (B-4 line: not in CI)

`npm test --prefix apps/till/web` (vitest, jsdom; run WITHOUT the Chromium env): **7 test files / 61 tests passed / 0 failed (19.9s)** — includes `tests/build.test.ts`: the production build carries neither the fixture seam nor the in-browser fake.

## Gates on this head

- `apps/till/web` typecheck (`tsc --noEmit -p tsconfig.json`): exit 0 (also runs inside the e2e webServer build — both runs built green).
- Playwright full suite: 24/24 (above). Till vitest: 61/61 (above).
- CI: **not run — GitHub credential invalid, local-only mode (D-956); PG17-unproven (D-224 billing outage stands)**. Root repo vitest untouched by this lane's diff (`apps/till/web/**`, `tools/env/**`, `docs/DEV-ENV.md`, `.planning/**` only).

## Caveats (honest)

- Touch is Playwright-emulated (`hasTouch`), not real touch hardware; no screen reader run.
- Headed Chrome not run; 60 s production idle unproven (the e2e server idles at 15 s by design, U-A7c AC 3 covers the 15 s path).
- axe runs in order-entry (both viewports now pass, so axe @1024×768 is proven) and tender.
- The kiosk's real fonts remain unmeasured (D-952's medium confidence): the CSS fix makes the add button never narrower than its one-line label under any fallback font, verified on this machine's DejaVu/Liberation set.
- Screenshots land in `apps/till/web/e2e-screens/` (gitignored); traces only on failure (none in the final run).
