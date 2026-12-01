# Lane `dayend2` — live state (item 7 phase 2: U-D11/U-D12/U-D13/U-D14)

**Branch:** `lane/dayend2` @ `bf87b8f` · **Mode:** local-only (D-956: no push/fetch/gh; gates are R-4a = review + verifier + local PGlite, every merge PG17-unproven) · **Decisions:** D-1130…D-1179 · **Brief:** `BRIEF-PHASE2.md` (7-A=A, 7-B=GA, U-D14=YES per D-1128)

## Now

U-D14 build on `lane/dayend2-ud14` (off the U-D13 head): design landed in PLAN §U-D14 (D-1132, committed `90ee4f4` on `lane/dayend2`). Independent review of U-D11/U-D12/U-D13 diffs running as child `dayend2-review`.

## Done

- (setup) `main` @ `bf87b8f` == lane head (nothing to merge); `npm ci` per worktree; context read (CLAUDE.md, LANES.md, _COMMON.md, BRIEF-PHASE2.md, PLAN §U-D11…U-D14, S1-ASKS.md, SPEC §5.1/§6.8/§6.9/§6.11, D-1128/D-1129/D-1130)
- **U-D11** built + committed `d8bf9d4` on `lane/dayend2-ud11` (off `main`): 7 day-end routes in `apps/till/server/routes/day-end.ts`, boot wires drawer/reports on the shared serial, DayEndRefusal mapping, DTOs appended in shared/api.ts. Gates: tsc clean; `tests/checkout/till-server/` 40/40 local PGlite; full `tests/checkout/` green in the wide run (0 failures; run hit the 600 s cap inside tests/reports, which U-D11 does not touch — no src/ files changed). PG17-unproven (R-4a, D-956)
- **U-D12** built + committed `cd3aa53` on `lane/dayend2-ud12` (branched off the U-D11 head, same-lane pipelining): web day-end UI (blind count, variance, reason, X/Z with provisional banner), TillApi/http/fake, boot `requireDrawerSession: true` (one literal, D-670), gate-ON test fixes, e2e `day-end.spec.ts`. Gates (child `dayend2-ud12`): tsc clean; till-server 40/40; boot+session-routes 73/73; web typecheck clean, web tests 77/77, build ok; **Playwright real headless Chromium 33/33** (24 pre-existing + 9 new), AC-Z.48 day flow + journal read + AC-Z.49 cases. PG17-unproven; web tests not in CI
- **U-D13** built + committed `ead735d` on `lane/dayend2-ud13` (off the U-D11 head): `GET /api/reports/summary` (manager-only, role before any query, strict date/range, bytes = in-process string, CSV attachment + no-store, ordered before `/api/reports/:eventId`), RawReply plumbing in server.ts, AC-Z.52 scan extended. Gates: tsc clean; till-server + reports-boundary 54/54 local PGlite. PG17-unproven
- **U-D14 design** in PLAN §U-D14 + D-1132 (`90ee4f4`): `drawer.state_corrected` (migration 0013, contract 1.33.0 at merge), waive-pre-C semantics + `maxSessionSeq`, manager-only `recoverState` + `POST /api/drawer/recover`
- Decisions logged: D-1131 (U-D11 layout), D-1132 (U-D14 design)

## READY TO MERGE

- **U-D11 + U-D12 as ONE integration (D-754):** `lane/dayend2-ud11` @ `d8bf9d4` + `lane/dayend2-ud12` @ `cd3aa53` (ud12 contains the ud11 head; integrate ud12's head, it carries both). Local-only, PG17-unproven. Verdicts: review = child `dayend2-review` in flight (this line updated when it reports); verify = Playwright 33/33 real-browser on ud12 (includes U-D11's routes as the smoke, D-754); local PGlite till-server 40/40 + wide checkout green. Known integration hunks (same unit, driver resolves): `boot.ts` (U-D11 services vs U-D12 flip), `drawer-settings-surface.test.ts`, `shared/api.ts` (appended DTOs vs in-place TillApi edit).
- **U-D13:** `lane/dayend2-ud13` @ `ead735d` (parent = ud11 head `d8bf9d4`). Local-only, PG17-unproven. Review in flight; local PGlite 54/54. READY after the review verdict lands.
- **U-D14:** building on `lane/dayend2-ud14`.

## For the driver

- U-D14 UI follow-up: a manager-only "Gendan kasse" entry on the wedge (support-message) screen — the route exists after U-D14, the button does not (D-908 keeps the screen retry-free)
- 7-B = GA (D-1128): the two payload amendments D-667 asked for (`drawer.closed.xReportsInSession[]` is already IN payload v1 — see `src/drawer/types.ts` P-2/D-719; `floatDeviationMinor` on open/Z likewise present via D-720) — what remains for the PM/SPEC pass is only the **per-register standard float as a configured value** (currently `standardFloatMinor: null` in the till boot, AC-Z.54 host-only) and any SPEC wording. No SPEC/CONTRACT edit made here.
- Cross-lane: `lane/item6` owns `apps/till/server/routes/correction.ts`; dayend2 owns `apps/till/server/routes/day-end.ts` (+ `z-download.ts` for U-D13). Both lanes edit `apps/till/server/routes.ts` (one spread line each) and `server.ts` (BaseInput/error mapping vs correction error mapping) — integrate sequentially, merge local `main` between.
- U-D11 and U-D12 both touch `apps/till/server/boot.ts` (U-D11 wires drawer/reports services + serial; U-D12 flips `requireDrawerSession` to `true`) and `tests/checkout/till-server/drawer-settings-surface.test.ts` (route assertion vs boot-literal assertion). They integrate as one unit (D-754), so the driver resolves those hunks at integration.

## BLOCKED — needs human

- (none)
