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
