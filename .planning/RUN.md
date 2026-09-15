# RUN — autonomous run state

**Started:** 2026-09-15 · **Driver:** main session · **Lane:** build
**Budget / stop condition:** item 2b (event core & sale contract) closed and checkpointed — or an
`ESCALATION.md` §1 case — or any one unit failing its gates 3×. Not beyond 2b without asking.

## Current item: 2b — `.planning/event-core-sale-contract/PLAN.md` is the source of truth

| Step | State |
|---|---|
| U-0, U-1, U-2, U-3, U-5, U-6 | ✅ merged on `main` (as of `4291348`) |
| 1 · U-S1 schema follow-ups | 🟡 built — head `935cd72`, CI `35006908953` green both legs (606 pass, 42 todo). **Review + verify running in parallel.** F-4/5/6 routed out (D-84); D-52 resolved to U-4 (D-85) |
| 2 · U-4 event log / finalise / replay / projections / corrections | ⬜ |
| 3 · Phase verification V-1…V-8 | ⬜ |
| 4 · Checkpoint (CLAUDE.md current state, PLAN §7 diagram, worktree cleanup) | ⬜ |

## Standing run rules (carried from D-82)
- Every subagent works in **its own worktree**; never leaves a branch checked out in the main worktree.
- No `git push -q`. Read push output.

## Log
- 2026-09-15 — run resumed after a week idle (last commit 2026-09-08). State reconstructed from git.
