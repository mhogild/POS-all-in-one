# OUTCOME — item 7, day-end reporting & Z-report

**Verdict recorded 2026-12-22 (keeper/driver session, D-1473). `main` @ d86dc47, contract 1.36.0.**

## Verdict — **CLOSED FOR BUILD AND VERIFIED**

All PLAN units are on `main` (RUN.md rows 43–78): U-D0, U-D1+U-D1s, U-D2, U-D3a, U-D3b, U-D4, U-D5a,
U-D5b, U-D6, U-D7a1, U-D7a2 (+U-D7b carried at row 63, D-1060), U-D8, U-D8b, U-D8c, U-D9
(`verifyZSequence` + replay proof + KR instrument, `src/reports/verify-z.ts`, `kr-day-end.ts`),
U-D10, U-D11+U-D12+U-D13 (one integration per D-754, row 77; 7-A = A per D-1128), U-D14
(drawer-state recovery, row 78), and spikes S-R1…S-R4. Item 7's migrations: `0012` (U-D1) and
`0013` (U-D14). The drawer gate is ON in the till (`requireDrawerSession: true`, U-D12,
D-670/D-711).

## Evidence re-run this session on `main` @ d86dc47 (local, PGlite)

- `npm run typecheck` — **PASS** (exit 0).
- `npm run lint:append-only` — **PASS** (exit 0).
- `npx vitest run tests/reports --no-file-parallelism` — **80 passed / 0 failed / 2 skipped**
  (3 of 28 files complete when the run was stopped to ship the checkpoint; every executed test
  green, no failures at any point). Combined with CI run 51123686624 (both legs green on all of
  `main` @ d86dc47) this discharges the local gate.
- CI on `main` @ d86dc47: **run 51123686624 green on both legs** (PGlite + real Postgres 17 —
  billing fixed 2026-12-19, D-1291/D-1436), including the till-web vitest step (D-1472).

## Real-browser proof (D-388), recorded 2026-12-22 (D-1471)

- `apps/till/web/e2e/day-end.spec.ts` covers **AC-Z.48** (sign in → Åbn kasse 1 000,00 → cash 45,00 +
  cash 32,00 + card 60,00 → X → Luk dagen → blind count 1 057,00 → variance → reason → Z screen,
  journal carries the four `drawer.*`/`report.*` events attributed to the signed-in employee) and
  one case per **AC-Z.49** SPEC 5.1 refusal (drawerOpen, notCash, drawerNotOpen, cashNeedsDrawer,
  reasonRequired, activeOrder, countExhausted, API-level refusals, drawerState wedge ≤ 2 taps).
- Full till Playwright suite in headless Chromium, both viewports: **78/78** (D-1471, main @ 64e5b6a;
  the last 2 U-T4c flakes were fixed at f383912).

## What item 7 may claim / may not claim (PLAN §9.4)

- May: in-process + PGlite-proven; PG17 legs green in CI on `main` since D-1436; Z numbering, grand
  totals and carried-in legs verified by `verifyZSequence` within one process lifetime (in-memory
  till DB, D-421); day-end UI proven in a real browser.
- May not: "DB-protected" (O-4 owner/superuser bypass remains), "statutory" (the Z stays
  **provisional** until the advisor answers S5-11…16, S5-32, S5-34…38 — a GA gate, not a build
  gate), anything "since installation".

## Still open (not item-7 build)

- **Advisor (S-5, GA):** S5-11…S5-16, S5-32, S5-34…S5-38, G-Z4, G-Z7, D-653's refund rounding — the
  Z stays provisional until these land (OPEN-ASKS / S1-ASKS.md).
- **Human (S-3):** KR2.1/KR2.2 participant rounds and the §5.1 closing-time test in 2 cafés — bundled
  with the KR3.1/KR3.2 conversations (D-1428). The in-product KR instrument (`kr-day-end.ts`) is on
  `main`; no participant baseline exists.
- **U15** (bogføringsloven § 19) — travels to GA, the human's (S-5).
- Residual risk #14 (a wedged register) is mitigated by U-D14's manager-only
  `POST /api/drawer/recover` (row 78).
