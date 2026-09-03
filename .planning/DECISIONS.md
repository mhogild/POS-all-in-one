# DECISIONS — decisions the team took itself

**Append-only.** One entry per judgement call that a reasonable person might once have escalated to
the human, per `ESCALATION.md` §3. Nothing here was asked about; everything here is reviewable
after the fact.

The end-of-run report names every **low**-confidence and every **expensive**-to-reverse entry by
number. That batch is the human's review surface.

Opened 2026-09-03, at the start of the first fully autonomous run (agent-team 2.0.0). Decisions
taken before that date live in `PLAN.md` §2 as P-D1…P-D10 and are not restated here.

---

## D-1 · Remove the `Stop` hook that auto-committed and auto-pushed every turn
**Date:** 2026-09-03 · **Phase:** build (pre-flight) · **Would once have been:** a human gate
**Decided:** Deleted the `hooks.Stop` block from `C:\Users\magnu\.claude\settings.json`. The command
was `git add -A && git diff --cached --quiet || (git commit -m "wip: auto-save" && git push)`. A
backup of the original file is in the session scratchpad.
**Because:** The human asked for it directly, and it is more dangerous than its description: it did
not only commit, it **pushed**. `origin/main` was sitting at `f66ec8c wip: auto-save` because of it.
With three parallel worktrees about to run, a blind `git add -A` at every turn boundary would sweep
unrelated units' files into each other's commits — which is exactly how it interrupted a build unit
in the previous session.
**Alternative not taken:** Narrowing the hook to commit-without-push, or matching it to a path. Both
keep a blind `git add -A` in the loop during parallel work, which is the actual hazard.
**Reversal cost:** Cheap — restore the block from the scratchpad backup, or re-add four lines.
**Confidence:** high.
**Residue:** Claude Code snapshots hooks at session start, so the hook may still fire for the
current session until it restarts. Mitigated by keeping worktrees **outside** the repository
directory, where `git add -A` cannot reach them.

## D-2 · Land U-0 on `main` with a `--no-ff` merge commit, and push
**Date:** 2026-09-03 · **Phase:** build · **Would once have been:** S-4 (outward-facing)
**Decided:** Merged `build/2b-u0-toolchain-schema-contract` (13 commits) into `main` with
`--no-ff`, and pushed to `origin`. Merge commit `ca90fe7`.
**Because:** The human authorised the merge and the push explicitly for this run, so
`ESCALATION.md` §4's "never re-ask something already approved in this run" applies and this is not
a live S-4. The repository is **private**, which is the case `skills/github-flow` calls ordinary
work. `--no-ff` rather than fast-forward because U-0 is a unit boundary that later waves branch
from; a merge commit keeps that boundary legible in `git log` once six more units land.
**Alternative not taken:** Fast-forward, for linear history. Cheaper to read now, but it erases the
wave structure the plan is organised around.
**Reversal cost:** Cheap locally; the push is not cheaply reversible on the remote and would need a
force-push, which is its own S-4. Treated as one-way.
**Confidence:** high.

## D-3 · Treat the Postgres 17 risk as retired on one green CI run
**Date:** 2026-09-03 · **Phase:** build · **Would once have been:** a human gate
**Decided:** Marked the standing "CI on real Postgres 17 is UNPROVEN BY EXECUTION" risk **closed**
in `CLAUDE.md`, on the strength of run `33795038506`.
**Because:** Checked that the green was not vacuous before believing it — the log shows a real
PostgreSQL **17.11** service container, `DATABASE_URL` actually set on the step, `apply
0001_event_core` executing against the wire driver, and 28/28 tests running in **2.16 s** against
Postgres versus ~38 s on PGlite. A silent fallback to PGlite would have shown the PGlite timing.
The predicted `DROP SCHEMA public CASCADE` failure did not occur: the official image creates
`pos_test` owned by `pos`, so `pos` is a member of `pg_database_owner` and may drop the public
schema.
**Alternative not taken:** Waiting for several green runs before retiring the risk. The risk as
written was "has never executed", and one honest execution answers exactly that. A flake would show
up on the next push anyway, since CI runs on every branch.
**Reversal cost:** Cheap — re-open the line in `CLAUDE.md` if a later run contradicts it.
**Confidence:** high.
