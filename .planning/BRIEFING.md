# Briefing — POS-all-in-one · updated 2026-12-04 ~16:35Z

**Morning overview.** Read top-down: what is being built now and why → what merged → what the lanes are doing → decisions you can still veto → open asks.
Full detail: `.planning/RUN.md` (rows + log), `.planning/DECISIONS.md` (D-1…D-1198, every entry lists the alternative not taken).

**See it live, 24/7 (no Telegram needed):**
- Dashboard: `http://192.168.0.109:8791/BRIEFING.md` and `…/STATUS-now.md` (auto-refreshed every 60s by the watchdog)
- Terminal: Herdr workspace `w8` (driver) has a **status pane** (`watch` on STATUS-now.md) and a **hermes pane** (trial)
- `systemctl --user status pos-watchdog clip-recv pos-dashboard` — all run even when no chat session is open (D-1197)

## NOW — what is being built, and why

```
item 6 "open orders / split bills" (wF lane)   WHY: core POS flow — open table, split & pay; contract 1.35.0 foundation merged (rows 79–81)
item 16 SAF-T statutory export   (wG lane)     WHY: GA blocker — Danish Tax (SKAT) requires a valid SAF-T file to approve the POS
```

Architecture in one breath: **event-sourced journal** (append-only, migrations 0001–0014) → **projections** (checkout/reports/till/day-end read models) → **typed contract** (`src/contract/types.ts`, `CONTRACT_VERSION 1.35.0`, 23 event types, pinned against `docs/CONTRACT.md` by a test) → **SAF-T export** for the tax authority. Why this shape: the journal makes refunds/corrections/audit provable (D-641/D-647/D-742 policy seam), and the contract pins every event so lanes can build in parallel without breaking each other.

## Where we are

```
main @ 9ec4d46 · contract 1.35.0 · migrations through 0014 · local-only then (no push, D-956; ended 2026-12-19, D-1291)
├─ item 7 (day-end)  ██████████ DONE for build — rows 63–78, U-D14 landed row 78
├─ item 6 (open orders) ██████░░░░ foundation DONE rows 79–81 (U-T0→U-T1→U-T2→U-T6); lane wF building U-T3a → U-T7 → … → U-T8c/U-T8b
└─ item 16 SAF-T export █████░░░░░ lane saft2 (wG) building writer gaps (basics branch exists) → XSD-valid export
```

## Merged (integration rows on local main)

| Row | Unit(s) | Contract | Gates (local) |
|---|---|---|---|
| 76 | U-A4b correction route + U-T8a grants | 1.33.0 | green, reviewer APPROVE 8/8 |
| 77 | U-D11 + U-D12 + U-D13 (one integration, D-754) | 1.33.0 | checkout 289/0 · reports 349/0 · acceptance 36+5skip |
| 78 | U-D14 drawer recovery (migration 0013) | **1.34.0** | db 218/0 · reports 359/0 · checkout 293/0 · till 62/0 |
| 79 | U-T0 open-orders contract stub + S-T1/S-T2 spikes | 1.34.0 | checkout/reports/db all EXIT=0 |
| 80 | U-T1 migration 0014 (6 open-order event types) | **1.35.0** (R-2 renumber at merge) | db/reports/checkout EXIT=0, checkout 318/0 |
| 81 | U-T2 projection + U-T6 KR instrument (one row, D-754) | 1.35.0 | checkout 325/0 · reports 328/0 |

CI legs not run for these rows (credential + billing, D-956/D-224) → **PG17-unproven**, stated on every row. CI runs again since 2026-12-19 (D-1291).

## Lanes (Herdr workspaces)

| Lane | State | Next |
|---|---|---|
| `item6` (wF) | building — `lane/item6-ut3a` branch exists (line-edits writer + policy seam) | U-T3a review/merge, then U-T7 (perf), U-T3b/U-T4b → U-T8c/U-T8b |
| `saft2` (wG) | building — `lane/saft2-basics` branch exists | basics rows → addresses → periods/vatCodeDetails → employees → XSD harness |

## Decisions you can still veto — reply with the D-id + your choice (e.g. "D-1195 no")

| ID | What we decided | Alternative not taken (full reasoning in DECISIONS.md) |
|---|---|---|
| D-1462 | Two new addresses on the till's local server for the kitchen screen: read the tickets, mark one as done. Any signed-in employee may use them, no manager PIN | manager PIN on "færdig"; no kitchen screen in the first release |
| D-1193 | Silent Telegram polls never pause the run; driver integrates autonomously under D-1128/D-1129 | halting all work until a human replies |
| D-1194 | Adopted your 4-point direction today (Hermes trial, clipboard bridge, this overview, 24/7) | — (your request) |
| D-1195 | Hermes v0.19.0 trial on your Mistral subscription (`custom:mistral`, key from env, never stored); model `mistral-medium-latest` because `mistral-large-latest` is rejected by Mistral's API for hermes's request shape (HTTP 400); runs in w8 `hermes` pane; **Vibe stays the driver** until you say switch | staying on Vibe only |
| D-1196 | Clipboard bridge: work-pc → `POST http://<server>:8787/clip` (header `X-Clip-Token`, token in `~/.config/clip-recv/token`) → server file `~/.clipboard/latest.txt`; in any pane type `cv` to paste it at the cursor (bracketed paste) | X11/ssh clipboard forwarding (server is headless, no DISPLAY/tmux) |
| D-1197 | True 24/7: `pos-watchdog.service` polls Telegram every 60s and logs real answers as D-entries even with no chat session open; dashboard on :8791; `enable-linger` set | cron @reboot only (no periodic poll) |
| D-1198 | This BRIEFING.md format as the single morning overview, served on :8791 + w8 status pane | Telegram-only status (you said it's unreliable) |

Older veto-able decisions: D-1185…D-1193 in the table above and in DECISIONS.md.

## Waiting on the human (asked ONLY if it becomes blocking — D-1190)

- [ ] softwareCompanyName · OCES3 certificate (S-2) · S5-*/U15 advisor bundle
- [x] CI billing fix · git credential refresh — both work again (seen 2026-12-19)
- [ ] open ask answers on Telegram: 24=7-B, 25=7-A, 26=6-A, 27=6-B, U-A4b, U-D14 (reply YES/NO/letter)

## New tooling on the server today (2026-12-04)

| Thing | Where | How to use |
|---|---|---|
| Hermes trial (Mistral subscription) | w8 pane `hermes`, config `~/.hermes/config.yaml` | just type in that pane; `hermes chat -q "…" --provider custom:mistral -m mistral-medium-latest` |
| Clipboard receiver | `clip-recv.service` :8787, logs `~/.config/clip-recv/requests.log` | work-pc: `curl -X POST -H "X-Clip-Token: $(cat ~/.config/clip-recv/token)" --data-binary @- http://<server>:8787/clip` |
| Paste in a pane | `cv` alias in ~/.bashrc → `~/bin/cv` | press ctrl+alt+v on work-pc, then type `cv` here |
| Watchdog (Telegram poll + status) | `pos-watchdog.service`, state `~/.config/pos-watchdog/` | answers auto-logged as D-entries; inbox of non-answers: `~/.config/pos-watchdog/inbox.log` |
| Dashboard | `pos-dashboard.service` :8791 | open `http://<server>:8791/BRIEFING.md` in a browser |

## How to reach the team

Telegram supervisor channel — **you only get a message when a true §1 stop blocks work** (one question, reply YES/NO/letter, D-1190/D-1192 card format). Everything else lives here, in DECISIONS.md/RUN.md, on the :8791 dashboard, and in the watchdog inbox — readable any morning without Telegram.
