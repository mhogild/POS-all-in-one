# Lane `dayend2` — live state (item 7 phase 2: U-D11/U-D12/U-D13/U-D14)

**Branch:** `lane/dayend2` @ `bf87b8f` · **Mode:** local-only (D-956: no push/fetch/gh; gates are R-4a = review + verifier + local PGlite, every merge PG17-unproven) · **Decisions:** D-1130…D-1179 · **Brief:** `BRIEF-PHASE2.md` (7-A=A, 7-B=GA, U-D14=YES per D-1128)

## Now

Lane opened 2026-12-01. Setup: `main` @ `bf87b8f` == lane head (0/0, nothing to merge); `npm ci` done in the lane worktree (node v24.22.1). Starting U-D11 on `lane/dayend2-ud11` off `main`; U-D12 pipelined in parallel on `lane/dayend2-ud12` (D-754: the two merge as ONE integration). Then U-D13 (off the U-D11 head), then U-D14 (design in PLAN §U-D14, then build).

## Done

- (setup) context read: CLAUDE.md, LANES.md, _COMMON.md, BRIEF-PHASE2.md, PLAN §U-D11…U-D14, S1-ASKS.md (7-A/7-B text + binding conditions), SPEC §5.1/§6.8/§6.9/§6.11, D-1128/D-1129/D-1130

## READY TO MERGE

- (none yet)

## For the driver

- 7-B = GA (D-1128): the two payload amendments D-667 asked for (`drawer.closed.xReportsInSession[]` is already IN payload v1 — see `src/drawer/types.ts` P-2/D-719; `floatDeviationMinor` on open/Z likewise present via D-720) — what remains for the PM/SPEC pass is only the **per-register standard float as a configured value** (currently `standardFloatMinor: null` in the till boot, AC-Z.54 host-only) and any SPEC wording. No SPEC/CONTRACT edit made here.
- Cross-lane: `lane/item6` owns `apps/till/server/routes/correction.ts`; dayend2 owns `apps/till/server/routes/day-end.ts` (+ `z-download.ts` for U-D13). Both lanes edit `apps/till/server/routes.ts` (one spread line each) and `server.ts` (BaseInput/error mapping vs correction error mapping) — integrate sequentially, merge local `main` between.
- U-D11 and U-D12 both touch `apps/till/server/boot.ts` (U-D11 wires drawer/reports services + serial; U-D12 flips `requireDrawerSession` to `true`) and `tests/checkout/till-server/drawer-settings-surface.test.ts` (route assertion vs boot-literal assertion). They integrate as one unit (D-754), so the driver resolves those hunks at integration.

## BLOCKED — needs human

- (none)
