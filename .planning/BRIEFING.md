# Briefing — POS-all-in-one · updated 2026-12-01 ~17:45Z

Short, visual status for the human. Full detail: `.planning/RUN.md` (rows + log), `.planning/DECISIONS.md` (D-1…D-1188), Telegram mirror of each milestone.

## Where we are

```
main @ 1e47b5f · contract 1.34.0 · migrations through 0013 · local-only (no push, D-956)
├─ item 7 (day-end)  ██████████ DONE for build — rows 63–78, U-D14 landed row 78
├─ item 6 (open orders) ███░░░░░░░ U-A4b + U-T8a merged (row 76); lane item6 re-tasked: foundation → U-T8c/U-T8b
└─ saft / export        █████░░░░░ earlier rows merged; S5-*/U15 advisor bundle waiting on the human
```

## Merged this session

| Row | Unit(s) | Contract | Gates (local) |
|---|---|---|---|
| 76 | U-A4b correction route + U-T8a grants | 1.33.0 | green, reviewer APPROVE 8/8 |
| 77 | U-D11 + U-D12 + U-D13 (one integration, D-754) | 1.33.0 | checkout 289/0 · reports 349/0 · acceptance 36+5skip |
| 78 | U-D14 drawer recovery (migration 0013) | **1.34.0** | db 218/0 · reports 359/0 · checkout 293/0 · till 62/0 · acceptance 36+5skip |

CI legs not run (credential + billing, D-956/D-224) → **PG17-unproven**, stated on every row.

## Lanes (Herdr)

| Lane | State | Next |
|---|---|---|
| `dayend2` (wE) | **closed** ~15:50Z — all units merged, STATUS final @ e99ac21 | — |
| `item6` (wF) | **building** — U-T0, S-T1/S-T2, U-T1 (migration 0014), U-T2, U-T6 READY on lane branches | next: integration rows, then U-T7 → U-T8c → U-T8b |
| `saft2` (wG) | **opened** ~17:40Z (D-1191) | item 16 SAF-T writer: basics rows, addresses, periods, vatCodeDetails, employee children → XSD-valid export |

## Decisions made under the standing delegation (D-1129 — "do what you recommend")

| ID | One-liner |
|---|---|
| D-1185 | Row 77 integrated by driver inline after integrator child died on API 520 |
| D-1186 | Row 78: 5 merge conflicts resolved keeping row-77 pins + U-D14 route; contract 1.34.0 |
| D-1187 | item6 lane decision ids reallocated to D-1230…D-1279 |
| D-1188 | Human asked for this visual briefing + short readable Telegram texts (2026-12-01) |

## Waiting on the human (asked ONLY if it becomes blocking — D-1190)

- [ ] softwareCompanyName · OCES3 certificate (S-2) · S5-*/U15 advisor bundle
- [ ] CI billing fix · git credential refresh (unblocks push + CI, reverses D-956 cheaply)

## How to reach the team

Telegram supervisor channel (window from 2026-11-30 23:40Z). **You only get a message when a true §1 stop blocks work — one question, reply YES/NO/letter (D-1190).** Status lives here and in DECISIONS.md/RUN.md; nothing else is sent.
