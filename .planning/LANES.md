# LANES — parallel delivery on POS-all-in-one

**Written:** 2026-10-01 · **Owner:** driver (the integrator session) · **Supersedes:** the single-run
model in `RUN.md` (which is now the driver's index of lanes, not one item's run log).
**Why:** human direction 2026-10-01 — *"create lanes on different parts of this project so that we
can iterate much faster"*, run with Herdr. Item 2b is closed (`730d59d`).

---

## 1. Research — what can actually run in parallel

The roadmap is a dependency chain: **3 → 4 → 5 → 6/7 → 8**, with M1 exit gated on **O-4** and GA on
**item 16** + **U15**. Running chain items in parallel *builds* would mean building on unmerged,
unreviewed contracts — the integration risk the team exists to avoid. So lanes are cut along the
work that is **genuinely independent of the chain**, plus the chain's head:

| Candidate | Depends on | Touches | Verdict |
|---|---|---|---|
| Checkout UI prototype | nothing (human-directed, 2026-09-15) | new `apps/` dir only | ✅ **Lane `proto`** |
| Item 3 — menu & catalogue | 2b ✅ | schema (migration), contract | ✅ **Lane `catalogue`** — head of the chain |
| O-4 — DB-level journal immutability | 2b ✅ | migration (triggers), `src/journal/`, lint | ✅ **Lane `o4`** — blocks M1 exit, independent of features |
| Item 16 — SAF-T writer | 2b ✅; data from 3/5 for full export | `tools/`, export module, later schema | ✅ **Lane `saft`** — research/plan + schema-free units now |
| Item 4 — checkout | 3 | everything | ❌ waits for `catalogue` + `proto` findings |
| Item 5 — staff PIN | 4 | auth — **S-1 in substance** | ❌ not yet; it will stop for the human anyway |
| U15 / v2.0 re-pin | the human / an advisor | — | ❌ S-5, the human's. Not a lane. |

### Conflict surface (mapped 2026-10-01)

1. **Migrations** — `db/migrations/NNNN_*.sql`, applied in sorted order, sha256-checksummed.
   `tests/db/migrate.test.ts` pins the **exact applied list** and `EXPECTED_TABLES`;
   `tests/compliance/field-contract.test.ts` pins `docs/ERD.md` against the schema. Any two lanes
   adding a migration conflict, guaranteed.
2. **Contract version** — `docs/CONTRACT.md` header, `src/contract/types.ts` `CONTRACT_VERSION`, a test
   asserting they match. Two bumps conflict.
3. **`.planning/DECISIONS.md`** — every lane would race for D-113.
4. **Status files** — `ROADMAP.md`, `RUN.md`, `CLAUDE.md`, `README.md`, `BACKLOG.md`.
5. **Root `package.json` / lockfile** — shared.
6. **CI** — `push: ['**']` → every `lane/*` push gets the full PGlite + Postgres 17 run. Good: CI is
   the only Postgres on this program (no local Postgres).

---

## 2. The lanes

Each lane = one **Herdr worktree workspace** (`herdr worktree create`) at
`../pos-worktrees/lane-<name>` on branch `lane/<name>`, hosting one **Claude lane lead** (agent name
= lane name) that runs the agent-team pipeline for its scope, spawning its own subagents
(coder/reviewer/verifier) in their own worktrees. Its brief is `.planning/lanes/<name>/BRIEF.md`; its
live state is `.planning/lanes/<name>/STATUS.md` (the lane owns that file; nobody else edits it).

| Lane | Scope | First deliverable | Owns (exclusively) | Decision IDs |
|---|---|---|---|---|
| **`proto`** | Checkout UI prototype → UQ-1/UQ-2, KR1.1/KR1.2 | clickable prototype + `FINDINGS.md` | `apps/checkout-proto/**`, `.planning/checkout-prototype/**` | D-120…D-139 |
| **`catalogue`** | Item 3, from `/discovery` through `/build` | `DISCOVERY.md` verdict | `.planning/menu-catalogue/**`, new `src/catalogue/**`, `tests/catalogue/**` | D-140…D-169 |
| **`o4`** | SPEC O-4 — DB-level journal immutability | `RESEARCH.md` + `PLAN.md`, then trigger unit | `.planning/journal-immutability/**`, `src/journal/**`, `tools/lint/**`, `tests/journal/**` | D-170…D-189 |
| **`saft`** | Item 16 — SAF-T writer: research, plan, schema-free units | `RESEARCH.md` + `PLAN.md`, then XSD-validation harness | `.planning/saft-export/**`, new `src/export/**`, `tests/export/**` | D-190…D-209 |
| **driver** | integration, merge queue, ROADMAP/RUN/CLAUDE.md | this file | everything not owned above | D-113…D-119, D-210+ |

---

## 3. Rules every lane follows

**R-1 · Branches.** Work on `lane/<name>` or `lane/<name>/<unit>`. Push only to `lane/*`. **Never push
`main`, never merge into `main`, never force-push.** Read `git push` output; never `-q`.

**R-2 · Shared files are serialized, not forbidden.** A lane *may* change a shared file (migrations,
`types.ts`, `CONTRACT.md`, `ERD.md`, `COMPLIANCE-MAP.md`, root `package.json`) when its work truly
needs it, but:
- **Migrations are numbered at merge time.** Name a new one with the next free number on the `main`
  you branched from; when the merge queue rebases you, renumber to the next free number then and update
  `tests/db/migrate.test.ts`. Never edit an applied migration.
- **Contract bumps are numbered at merge time** the same way (minor bump on the then-current `main`).
- **One open schema-touching branch per lane.** Keep schema changes in small units so a rebase is cheap.

**R-3 · Driver-only files.** `ROADMAP.md`, `.planning/RUN.md`, `CLAUDE.md`, `README.md`, this file.
Lanes propose changes in their `STATUS.md` under *For the driver*. `BACKLOG.md` and
`.planning/DECISIONS.md` are append-only and merged with git's `union` driver (`.gitattributes`):
append at the end, use **only your reserved decision IDs**, never rewrite an existing entry.

**R-4 · Gates are unchanged and lane-run.** Definition of Ready before a unit builds; independent
`agent-team:code-reviewer` on every diff; `agent-team:verifier` smoke test of the real artifact;
CI green on **both legs** for the exact head. A lane is **"READY TO MERGE"** only when all four hold
— write that line in `STATUS.md` with the branch, head sha, CI run id and review/verify verdicts.

**R-5 · Merge queue (driver).** The driver merges one READY branch at a time: rebase onto `main`,
renumber migrations/contract per R-2, re-run CI on the rebased head, `--no-ff` merge, push `main`,
announce to the other lanes so they rebase. A rebase that changes behaviour sends the branch back to
its lane for re-review.

**R-6 · Escalation stays ESCALATION.md.** Stop for S-1…S-6 only — halt the affected unit, write the
§4-format question to `STATUS.md` under **BLOCKED — needs human**, keep everything else in the lane
moving. Standing tripwires: **D-107** (no route to `recordCorrection` before item 5), **D-108** (never
call the journal "DB-protected" until O-4 actually lands), **U15/B-1** (S-5, the human's).

**R-7 · Cross-lane dependencies go through `main`.** A lane never builds on another lane's unmerged
branch. If it needs something, it says so in `STATUS.md` and the driver sequences the merge.

**R-8 · Budget.** A lane stops its current unit and reports after **3 failed gate rounds** on it, and
pauses at the end of each pipeline phase to update `STATUS.md` (it does not wait for permission
to continue — it continues).

---

## 4. Running it (driver)

- Topology: workspace `POS-all-in-one` (driver) + one Herdr worktree workspace per lane.
- Start: `herdr agent start <lane> --kind claude --pane <root pane> -- --permission-mode auto
  --allowedTools "Bash(git commit:*)" "Bash(git push -u origin lane/*)" "Bash(git push origin lane/*)" ...`,
  then `herdr agent prompt <lane> "Read .planning/lanes/<lane>/BRIEF.md and execute it."`
- Watch: `herdr agent list`, `herdr agent read <lane>`, the lanes' `STATUS.md` on their branches.
- A lane that shows `blocked` is at a permission or question dialog: the driver reads it and
  surfaces it to the human — it does not answer approval dialogs on the human's behalf.
- Close a lane: driver merges its last READY branch, then `herdr worktree remove`.

## 5. Sequencing that still holds across lanes

- `proto` findings feed `catalogue`'s **SPEC** (modifiers/variants shape, UQ-1). `catalogue` runs
  discovery and research now; if its SPEC is ready before `proto` reports, it proceeds on a logged
  assumption and revisits (D-114).
- Item 4 opens as a new lane when `catalogue`'s first build unit merges.
- `saft` stays schema-free until `catalogue`'s first migration merges (company/location address and
  `basics` are schema; sequence them after, not alongside).
- `o4`'s trigger migration merges as soon as it is READY — it is the smallest schema change and
  everyone else rebases over it.
