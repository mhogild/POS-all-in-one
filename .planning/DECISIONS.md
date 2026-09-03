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

---

# Wave B · U-3 (consecutive number allocator)

Reported by the U-3 coder, appended verbatim in substance. Review verdict recorded at the end of
the block.

## D-8 · The allocator creates a company's counter row lazily, on first allocation
**Date:** 2026-09-03 · **Phase:** build/U-3 · **Would once have been:** a human gate
**Decided:** `SELECT … FOR UPDATE`; on a miss, `INSERT … ON CONFLICT (company_id) DO NOTHING`, then
`UPDATE … RETURNING`. The INSERT happens inside the caller's transaction.
**Because:** `0001_event_core.sql` gives `next_value` a `DEFAULT 1` but inserts no rows, and
**neither `PLAN.md` §4.5, §6 U-3, nor `docs/CONTRACT.md` §7.6 assigns the INSERT to anyone.** Doing
it in the caller's transaction preserves the gap-free property through cold start — a rolled-back
first finalisation takes the row with it and the series still begins at 1. The FK to `company (id)`
means an unknown company is refused rather than silently opening a series.
**Alternative not taken:** Require the row to pre-exist and throw otherwise, pushing the INSERT onto
U-4 or onto company onboarding.
**Reversal cost:** Cheap — one statement and one branch.
**Confidence:** high on correctness, **medium that this is where the team wants the responsibility
to sit.** If onboarding should own it, that is a small change confined to this module.

## D-9 · The concrete allocator returns a branded `ConsecutiveNumber`, while the frozen port keeps `Promise<string>`
**Date:** 2026-09-03 · **Phase:** build/U-3 · **Would once have been:** a human gate
**Decided:** `CounterNumberAllocator extends NumberAllocator` with a narrowed return type. The frozen
port file in `PLAN.md` §4.5 is transcribed verbatim and left unmodified.
**Because:** `RESEARCH.md` §1 names collapsing `event_id` / `trans_id` / `nr` as the most likely
error in the whole item, and U-4 is the unit that would make it. A branded type is the cheapest
standing guard. Narrowing a return type is assignable, so the frozen signature does not move.
**Alternative not taken:** Changing `NumberAllocator` itself to return `ConsecutiveNumber` — an edit
to a frozen signature, which a coder may not make unilaterally.
**Reversal cost:** Cheap.
**Confidence:** high.
**Surfaced a real inconsistency between two frozen artifacts:** §4.5 types `nr` as `string` while
U-0's frozen `src/contract/types.ts` defines a branded `ConsecutiveNumber` for exactly that value.
Worth deciding **once**, across all of §4.5's ports, rather than per unit — see D-11.

## D-10 · The concurrency assertion is leg-conditional, and prints the measured figure
**Date:** 2026-09-03 · **Phase:** build/U-3 · **Would once have been:** a human gate
**Decided:** Assert **≥2** concurrently-open transactions on Postgres and **exactly 1** on PGlite,
and `console.log` the measured number so the CI log carries evidence rather than a verdict.
**Because:** PGlite is single-connection and physically cannot run two transactions at once, so one
uniform assertion would be either vacuous or permanently failing. The PGlite `toBe(1)` is
deliberate: if PGlite ever gains real concurrency, that test **should** fail, because it changes
what a local green run means.
**Alternative not taken:** Skip the test on PGlite, or assert nothing about concurrency — both hide
the asymmetry instead of recording it.
**Reversal cost:** Cheap.
**Confidence:** high.
**Evidence produced (CI run `33797413314`):** `driver=pglite … max concurrently-open transactions=1`
· `driver=postgres … workers=8 allocations=96 max concurrently-open transactions=8`. Eight
transactions genuinely open at once on Postgres 17, serialised into a gap-free 1..96 by `FOR UPDATE`
and nothing else. **That is real evidence for P-D6**, and it is the first of its kind in this repo.
**Near miss worth keeping:** the coder's first instrumentation measured *inside* the critical
section, where by construction only one transaction can ever be. It would have reported "1" on
Postgres too, and the unit would have been reported as unproven when it was not.

## D-11 · Project convention: §4.5 ports declare the base type; concrete implementations narrow to the branded type
**Date:** 2026-09-03 · **Phase:** build (driver) · **Would once have been:** a human gate
**Decided:** Adopt what U-3 did as the rule for **all** of `PLAN.md` §4.5's ports, rather than
amending §4.5 mid-wave. The frozen port signatures stay as written; each concrete implementation
may narrow its return to the branded type from `src/contract/types.ts`. **U-4 must consume the
branded types**, because U-4 is the unit that would collapse the three identifiers.
**Because:** `PLAN.md` §4.5 types `nr` as `string` while U-0's frozen `src/contract/types.ts`
defines a branded `ConsecutiveNumber` for the same value — a real inconsistency between two frozen
artifacts, surfaced by U-3. Narrowing is assignable, so it buys the type safety without moving a
frozen signature. Amending §4.5 right now would change a contract **while U-2 is mid-flight against
it**, which is exactly the drift the freeze exists to prevent.
**Alternative not taken:** Amend §4.5 to carry branded types on every port. Cleaner as an end state,
and it should happen at the next contract version bump — but not as a live edit under three
concurrent coders.
**Reversal cost:** One contract version bump plus a mechanical signature edit. Cheap now, and
cheaper than it looks later because the branded types already exist.
**Confidence:** high.

## D-12 · Correct `RESEARCH.md` §2 rather than leave it contradicting the PLAN on advisory locks
**Date:** 2026-09-03 · **Phase:** build (driver) · **Would once have been:** a human gate
**Decided:** Struck the advisory-lock variant from `RESEARCH.md` §2's recommended-option row and
annotated *why*, and annotated `PLAN.md` §6 U-3's fourth verification to say it is provable on the
Postgres leg only.
**Because:** U-3 found `RESEARCH.md` §2 offering "or a per-CVR advisory lock" as an acceptable
variant of the winning option, while PLAN P-D6 and §6 U-3 forbid advisory locks outright. RESEARCH
was not wrong about correctness — `pg_advisory_xact_lock` does release on rollback — it was wrong
about **portability** under P-D2. Left alone, a future reader would restore the forbidden thing
citing RESEARCH. Separately, PLAN read as though a local green run discharged the concurrency
verification; it does not, and now says so.
**Alternative not taken:** Leave both as-is and rely on the PLAN winning by precedence. That is how
the `payment_code` error survived two phases — this project has already been bitten twice by a
stale line nobody corrected.
**Reversal cost:** Cheap.
**Confidence:** high.

### U-3 review verdict — **PASS WITH FINDINGS** (2026-09-03)

Independent code review of `build/2b-u3-numbering`. No defect in gap-freeness, uniqueness or
per-CVR scope. Five findings, none blocking; the reviewer independently confirmed all five of the
coder's self-reported risk areas rather than taking them on trust.

**What the review proved rather than argued:**
- The cold-start race is **not** a race. `ON CONFLICT DO NOTHING` does not skip a conflicting
  *in-progress* tuple — Postgres' unique pre-check waits on the inserter's speculative token, then
  on its xid, then retries. The loser blocks until the winner's transaction ends, so both paths land
  on exactly one row, locked. And it is empirically exercised: the concurrency test starts from a
  **cold** counter, so its eight workers race precisely on the first allocation.
- The concurrency gauge is in the right place (transaction open, before the row lock), and
  `onClose` decrements inside the callback before COMMIT, making the measurement a **lower bound** —
  conservative in the correct direction.
- AC-5's demonstration is **discriminating**: register A gets `[1,3,…,19]`, B gets `[2,4,…,20]`. A
  per-register allocator cannot reach that assertion; it would hand B `nr=1` and die on
  `UNIQUE (company_id, nr)`.
- Ownership clean: three files, 649 insertions, **zero deletions**. No merge hazard for U-1 or U-2.

**Findings carried forward:** A (LOW — the anti-sequence guard reads the schema without ever calling
`allocate`, so it cannot catch the regression it names) · B (LOW — unfiltered
`information_schema.sequences` query) · C (**MEDIUM — see D-13**) · D (LOW — undocumented dependency
on READ COMMITTED; fails loud, cannot gap) · E (LOW — the port docstring warns about the wrong
transaction but not about allocating twice in one finalisation, which **would** leave a permanent
gap in a statutory series with no constraint and no test to notice — U-4 is the consumer that could
make this mistake).

**§1 tripwire:** no missed stop. S-5 was considered and correctly declined — the statutory reading
(one gap-free series per CVR spanning registers) was ratified upstream in SPEC AC-5 / PLAN P-D6 /
CONTRACT §7.6 on 2026-09-02, and this diff implements it without introducing a new interpretation.

## D-13 · Fix the unguarded `DROP SCHEMA public CASCADE` once, as its own reviewed unit, after wave B merges
**Date:** 2026-09-03 · **Phase:** build (driver) · **Would once have been:** arguably S-3
**Decided:** Not an S-3 stop, and not a hot-fix mid-wave. Scheduled as **U-S1**, a dedicated unit
run immediately after wave B integrates and **before U-4**, converting every copy to one guarded
shared helper in a single reviewed diff.
**Because:** The U-3 reviewer raised this under S-3 without asserting a missed stop, and I agree with
both halves. It is real: `npm test` with `DATABASE_URL` pointing at a live database destroys the
whole `public` schema — including `journal_event` and `journal_transaction`, a record this product
must retain **five years** — with no confirmation and no environment check. But it is not a §1 stop:
**no production database exists for this product** (2b is the first application code in the
repository), no production code path is added, and the destructive action requires an operator to
aim `DATABASE_URL` at a real database and run a test suite. It is a defect to fix, not a decision
the human must make.
It is also **spreading**: a count across the three worktrees found **8 copies**, inherited from
U-0's `tests/db/migrate.test.ts` — 2 in U-1, 4 in U-2, 3 in U-3. U-4 and wave D would add more.
**Alternative not taken:** Patch it on `main` right now. It would fix one copy while three coders
are actively writing seven more against a base that no longer matches, and would need a second pass
anyway. Fixing every copy once, after they land, is one diff instead of two and leaves no copy
behind.
**Reversal cost:** Cheap.
**Confidence:** high that it is not a §1 stop; high that it must be fixed before U-4.
**The guard to build:** refuse to run unless the target database name matches a test pattern, or
unless an explicit opt-in variable is set. Fail loudly, never silently skip.
