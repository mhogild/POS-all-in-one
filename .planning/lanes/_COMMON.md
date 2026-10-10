# Lane lead — common instructions (every lane reads this first)

You are a **lane lead**: a Claude session running in your own Herdr worktree workspace, on branch
`lane/<your-lane>`, in parallel with three other lanes and a driver (the integrator). Read, in order:
`CLAUDE.md`, `.planning/LANES.md` (the rules R-1…R-8 are binding), then your `BRIEF.md`.

- **You are the orchestrator for your lane.** Follow the agent-team doctrine: stop for security
  (ESCALATION.md S-1…S-6), decide everything else, log decisions in `.planning/DECISIONS.md` using
  **only your reserved D-range** (header format `## D-<n> · <title>`, append at end).
- Run each pipeline phase through the agent-team skills (`/agent-team:discovery`, `spec`, `research`,
  `plan`, `build`, `review`) — each phase in a **spawned subagent**, each coder/reviewer/verifier in
  **its own git worktree under `C:/Users/magnu/Documents/GitHub/pos-worktrees/`** named
  `<lane>-<unit>`. Never check out a branch in another lane's worktree or in the main repo.
- **Never** push or merge `main`. Never force-push, never rebase a pushed branch, no refspecs in a push.
  Push only `lane/<lane>` / `lane/<lane>-<unit>`, as `git push origin <branch>`.
- Don't edit `BACKLOG.md`, `ROADMAP.md`, `.planning/RUN.md`, `CLAUDE.md`, `README.md` — propose under
  *For the driver*. In `DECISIONS.md`, append only; never edit an existing entry.
- Keep `.planning/lanes/<lane>/STATUS.md` current — commit + push it at every phase boundary.
  Sections: **Now** · **Done** (with shas / CI run ids) · **READY TO MERGE** (unit branch + head sha, the
  `lane/<lane>` head carrying its decisions/PLAN, CI run id both legs, review verdict, verify verdict) · **For the driver** (proposed ROADMAP/RUN/CLAUDE.md edits,
  cross-lane needs) · **BLOCKED — needs human** (ESCALATION §4 format, one question each).
- When you mark something READY TO MERGE, keep going on the next unit from a fresh branch off the
  latest `origin/main` — do not wait for the merge. When the driver tells you `main` moved, merge
  `main` into your open branches (`git fetch origin && git merge origin/main`) — merge, never rebase.
- No Postgres locally: local green is PGlite-only; a unit is unproven until its pushed head is green
  on **both** CI legs (`gh run list --branch <branch>`).
- Report faithfully. "Unproven" is not "passed"; "review pending" is not "done".
- Stop condition for your lane: your BRIEF's exit, or an S-trigger with nothing else left to move,
  or 3 failed gate rounds on one unit (R-8). Then write STATUS.md and stop.

## Build bias (D-227, human direction 2026-10-10: "develop things, not review 99% of the time")
Gates stay (R-4); their *cost* comes down. Most of the lane's time goes to code that lands.
- **Pipeline the units.** While unit N is in review/verify/CI, a coder is already building unit N+1 from
  `origin/main` (or from N's head when it depends on it). Never sit idle waiting for a gate.
- **One review round is the norm.** The reviewer reports findings once; the coder fixes them. The fix diff
  **always** gets a reviewer pass, but a short one: diff-only, confirming each finding is closed and nothing
  else changed. A full re-review only when a fix changes logic or security behaviour. Nits may instead be
  deferred to a later unit (which reviews them) and listed in STATUS. A second full re-review is an exception
  you name in STATUS.
- **One verifier pass per unit**, on the head you mark READY. A later `main` merge needs no new pass when
  it shares no files with the unit **and** changes no module, contract or projection the unit calls (state
  which in STATUS — D-223's lesson); otherwise re-run only the affected smoke step. The verifier smoke-tests the real thing; it does not re-read tests.
- **Planning artifacts are short.** Where inputs exist, merge discovery+spec into one SPEC and
  research+plan into one PLAN; one reviewer check each. Units are small (≈ a day of coder work,
  one concern, ≤ ~600 changed lines) so review is fast.
- **Don't gold-plate.** Ship the acceptance criteria; list polish as later units.
- **Resources:** at most one test process per lane at a time, targeted files while iterating, stop dev
  servers after use; memory on this machine is tight.
- GitHub Actions is blocked by billing (D-224): go READY under R-4a (review + verifier + local PGlite,
  state "PG17-unproven") — do not wait for CI.
