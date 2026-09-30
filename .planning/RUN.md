# RUN — autonomous run state

**Started:** 2026-09-15 · **Driver:** main session · **Lane:** build
**Budget / stop condition:** item 2b (event core & sale contract) closed and checkpointed — or an
`ESCALATION.md` §1 case — or any one unit failing its gates 3×. Not beyond 2b without asking.

## Current item: 2b — `.planning/event-core-sale-contract/PLAN.md` is the source of truth

| Step | State |
|---|---|
| U-0, U-1, U-2, U-3, U-5, U-6 | ✅ merged on `main` (as of `4291348`) |
| 1 · U-S1 schema follow-ups | ✅ **MERGED `a71b588` 2026-09-22.** Review BLOCKED twice (R-1…R-8, then N-1 HIGH + N-2…N-4), CLEARED round 3. Verifier VERIFIED at `c3f62fa` (CI `35757331542`): 20/20 destructive-reset attacks refused incl. catalog shadowing, non-vacuous control. Contract **1.3.0**, migration `0002`. Decisions D-83, D-84, D-86, D-87, D-91, D-92, D-94 |
| 2a · U-4a money, tax, **spike S-3** | ✅ **MERGED `95fccda` 2026-09-23.** Review CLEARED (5 findings, 1 fixed pre-merge); verifier VERIFIED (CI `35905489074`). S-3 GREEN — D-95. Mutants 14, M13 survives by design (D-97) |
| 2b · U-4b finalise | ✅ **MERGED `67e3c1a` 2026-09-27.** Review BLOCKED once (6 findings; HIGH = cross-tenant idempotency leak, D-99), then CLEARED twice. Verifier VERIFIED (CI `36299892459`): tenant boundary, 11 signed fields re-derived, 12 concurrent finalisations peak 10 on PG17, TZ/DST byte-identical. Contract **1.4.0**. D-98…D-103 |
| 2c · U-4c replay & projections | ✅ **MERGED `58f87ca` 2026-09-27.** Review CLEARED (4 findings, all fixed); verifier **VERIFIED** (CI `36322453026`) with its own hand-typed expected dump. Contract **1.5.0**. AC-2 proven except `D`-subtracts → D-106 |
| 2d · U-4d corrections | ✅ **MERGED `2cd1222` 2026-09-30.** Review: R1 CLEARED (F-1…F-5 fixed), R2 BLOCKED on F-6 (series gap via joined tx handle → root `DbDriver` required), R3 CLEARED. Verifier VERIFIED 5/5 on final head (CI `36745714290`): D subtracts (hand-typed, dump `513e4591d5c9a1a6`), V-1/V-3 over corrections, PG17 lock wait observed + sequential control, refusals write nothing, authority 14/14. D-106 gate retired. Contract **1.6.0**. D-107 |
| — checkpoint carry-over | S-5 check before re-pinning to v2.0 (no effective date published) — raised by R2 review |
| — | (superseded by D-93: U-4 splits into U-4a…U-4d, rows above) |
| 3 · Phase verification V-1…V-8 | ⬜ |
| 4 · Checkpoint (CLAUDE.md current state, PLAN §7 diagram, worktree cleanup) | ⬜ |

## Running in parallel with 2b (no dependency on 2b code)
| Track | State |
|---|---|
| B-1 · read SAF-T technical description v2.0 → `B1-V20-DELTA.md` | ✅ NO IMPACT ON 2b (D-90); vendoring reviewed clean in U-S1 R2 |
| `/product-strategy` → `.planning/STRATEGY.md` | ✅ adopted (D-88); retail made first-class on founder's intent (D-89) |
| U-4 readiness brief → `U4-BRIEF.md` | 🟡 running (tech-lead) |

## Queued after 2b (human direction, 2026-09-15)
- **Checkout UI prototype**, pulled forward from item 4's discovery. Runs straight after 2b's
  checkpoint, before item 3. The human asked for this; it is not a driver decision.

## Standing run rules (carried from D-82)
- Every subagent works in **its own worktree**; never leaves a branch checked out in the main worktree.
- No `git push -q`. Read push output.

## Log
- 2026-09-30 — U-4d merged; all 2b build units on `main`. Phase verification V-1…V-8 next. Carry to item 7: a correction counts +1 in `transactionCount` (§7.12 silent) — verifier observation.
- 2026-09-15 — run resumed after a week idle (last commit 2026-09-08). State reconstructed from git.
