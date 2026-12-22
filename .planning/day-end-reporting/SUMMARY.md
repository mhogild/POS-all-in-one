# SUMMARY — item 7, day-end reporting & Z-report

**Checkpoint 2026-12-22 (D-1473). `main` @ d86dc47, contract 1.36.0. Verdict: CLOSED FOR BUILD AND
VERIFIED — see OUTCOME.md.**

## What shipped (all on `main`)

Drawer sessions per register (open with float/denominations, blind count, variance + reason, close),
journalled `drawer.opened`/`drawer.closed`/`report.x_generated`/`report.z_generated`; X at any time,
Z at close over the period since the previous Z, with grand totals and Z-number sequencing verified
by `verifyZSequence` (U-D9); the AC-Z.31 cash gate (`DRAWER_NOT_OPEN`, U-D8/U-D8b/U-D8c, gate ON in
the till); the till web day-end UI (Åbn kasse / X-rapport / Luk dagen / Z, U-D12); till server routes
(U-D11); the manager's day/range summary download (U-D13); drawer-state recovery
(`drawer.state_corrected`, manager-only, U-D14); the KR instrument `src/reports/kr-day-end.ts`.
35 SPEC ACs (AC-Z.20…AC-Z.54): met — AC-Z.48/49 in a real browser (day-end.spec.ts, full suite 78/78,
D-1471), AC-Z.47-GB deferred pending 7-B (= GA per D-1128), AC-Z.45 PARTIAL until docs-10's CONTRACT
table (D-856) — carried, non-blocking.

## Records

- DISCOVERY (VALIDATED, narrowed, D-600) · SPEC (35 ACs, `f47919b`) · RESEARCH · PLAN (units
  U-D0…U-D14, spikes S-R1…S-R4) · OUTCOME.md (this checkpoint's verdict + evidence).
- RUN.md rows 43–78; DECISIONS D-600…D-609, D-1128 (7-A/7-B/U-D14 answers), D-1473 (this checkpoint).

## Open after this checkpoint

Advisor S5 questions (GA, Z provisional) · KR2.x participant rounds (S-3, human) · U15 (S-5, human) ·
O-4's owner/superuser bypass (Milestone-1 exit blocker, separate lane).
