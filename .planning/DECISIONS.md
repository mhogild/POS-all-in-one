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

## D-4 · Assign wave B straight from `PLAN.md` §6 rather than spawning a tech-lead to re-derive it
**Date:** 2026-09-03 · **Phase:** build · **Would once have been:** a human gate
**Decided:** The driver verified the Definition of Ready itself and assigned U-1, U-2 and U-3
directly from `PLAN.md` §6, instead of spawning a `tech-lead` subagent to decompose work that is
already decomposed.
**Because:** DoR is satisfied and checkable on disk — SPEC approved (`455d5fc`), RESEARCH reviewed
(`6e3ac80`), PLAN approved (`8c02a96`), spikes S-1 (P-1 vendoring) and S-2 (signature, GREEN) both
closed, and the contract stub landed as U-0 at v1.2.0 and is now green on real Postgres. PLAN §6 is
*already the tech-lead's assignment artifact*: it names each unit's exhaustive ownership list, the
contract it may not change, its must-nots, and its verification criteria. `WORKFLOW.md`'s roster
discipline says not to spawn a subagent where a phase artifact plus one worker will do, and a
tech-lead here would have re-read the plan to reproduce the plan.
**Alternative not taken:** Spawning `tech-lead` for the assignment. ~15× the tokens to restate a
document that is already precise, and a second interpretation layer between the plan and the coders
— which is where contract drift comes from.
**Reversal cost:** Cheap — the units are independent and re-assignable.
**Confidence:** high.

## D-5 · Let each coder push its own branch to `origin` to get a CI verdict
**Date:** 2026-09-03 · **Phase:** build · **Would once have been:** S-4 (outward-facing)
**Decided:** Each wave-B coder pushes its own `build/2b-*` branch and iterates until CI is green.
Merging to `main` stays with the driver, after review and verification.
**Because:** There is no Postgres, Docker or `psql` on this machine, so **local green is PGlite-only
and CI is the only place a PGlite-vs-Postgres divergence can surface at all.** Without a branch
push, three units would reach the review gate with the same unproven status U-0 carried for a day.
The repository is **private** and the human authorised pushing for this run, which is the case
`skills/github-flow` names as ordinary work rather than a live S-4. A branch push is additive and
reversible; the merge to `main` is the outward-facing step, and that is the one I kept.
**Alternative not taken:** Batching all three units into one push at the end. It would collapse
three independent CI signals into one confounded run, and a red would not say which unit broke it.
**Reversal cost:** Cheap — delete the remote branch.
**Confidence:** high.

## D-6 · Build U-2's mandated crypto as ordinary work, not as an S-1 stop
**Date:** 2026-09-03 · **Phase:** build · **Would once have been:** arguably S-1
**Decided:** U-2 implements the signing construction without stopping for the human, under three
named tripwires that *do* stop: needing real key material or a real OCES3 certificate, persisting a
private key anywhere, or concluding the frozen §4.4 construction is wrong and must change.
**Because:** `ESCALATION.md` S-1 covers *crypto choices*, and U-2 makes none. The construction is
dictated by Skattestyrelsen, frozen in `PLAN.md` §4.4, and already verified end-to-end against the
authority's **own** validation scripts by spike S-2 (GREEN, `7777042`). §1's own narrowing principle
applies: applying an interpretation already made is ordinary work. Keys are generated in memory per
test run and never written to disk, so no credential exists to expose.
**Alternative not taken:** Stopping and asking before any signing code. It would halt the critical
path of the entire item to re-confirm a construction an authority already published and a spike
already proved, and `ESCALATION.md` §4 forbids re-asking what is settled.
**Reversal cost:** Cheap for the code; **expensive if wrong about the boundary** — a signing defect
reaching production would sit in a 5-year statutory record. Mitigated by the named tripwires and by
the code-reviewer's standing role as the §1 tripwire on U-2's diff specifically.
**Confidence:** medium. What would change my mind: any need for real key material, or any pressure
to alter the §4.4 construction. Either converts this to a stop immediately.

## D-7 · Note U15 and keep going, rather than waiting on it
**Date:** 2026-09-03 · **Phase:** build · **Would once have been:** deferred to the human mid-run
**Decided:** U15 — whether bogføringsloven § 19's supplier notification duty reaches a POS — stays
**open and unresolved**, is recorded as the human's S-5 question, and blocks nothing in item 2b.
**Because:** It is a statutory *interpretation* with compliance liability, which is exactly
`ESCALATION.md` S-5 and exactly what the team must not decide for itself. But S-5 means "the human
decides", not "the run halts": nothing in 2b's seven units depends on the answer. The human has
already said it is theirs and that it does not block 2b.
**Alternative not taken:** Blocking the run until it is answered. It would stall seven units on a
question none of them reads.
**Reversal cost:** n/a — nothing was built on either reading.
**Confidence:** high that it does not block 2b. **It may still block GA**, and it stays the top
question for a Danish advisor.
