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
| **driver** | integration, merge queue, ROADMAP/RUN/CLAUDE.md | this file | everything not owned above | D-113…D-119, D-210…D-299 |

**Second ranges (D-218, 2026-10-04 — first ranges exhausted):** `saft` **D-300…D-349** · `catalogue` **D-350…D-399**.

**Third wave (D-227, 2026-10-10):** `catalogue` closed at BRIEF exit (item 3 closed for build). New lanes:

| Lane | Scope | First deliverable | Owns (exclusively) | Decision IDs |
|---|---|---|---|---|
| **`checkout`** | Item 4 — order entry & checkout (`lanes/checkout/BRIEF.md`) | `SPEC.md` + `PLAN.md`, then the in-process checkout service | `.planning/checkout/**`, new `src/checkout/**`, `tests/checkout/**`, new `apps/till/**` | D-400…D-449 |
| **`staff`** | Item 5 — employees, attribution, PIN design to the human (`lanes/staff/BRIEF.md`) | employee master-data unit | `.planning/staff-authority/**`, new `src/staff/**`, `tests/staff/**` | D-450…D-499 |
| **`saft`** (phase 3) | continuity refusal, `cashTransLineDescr`, Z-report core (`lanes/saft/BRIEF-PHASE3.md`) | J-15 refusal unit | as before + `.planning/z-report/**`, `src/reports/**`, `tests/reports/**` | D-313…D-349 |

Shared files (`src/core/**`, `docs/CONTRACT.md`, migrations, root `package.json`) follow R-2: changes are numbered at
merge time and integrate alone. Sale attribution (staff ↔ checkout) is coordinated through STATUS *For the driver*.

---

## 3. Rules every lane follows

**R-1 · Branches — no history rewriting, anywhere.** Work on `lane/<name>` or `lane/<name>-<unit>` (not `lane/<name>/<unit>` — git cannot hold both
`refs/heads/lane/<name>` and a `lane/<name>/…` directory; lane o4 found this, D-182).
Push only to `lane/*`, always as `git push origin <your-branch>` (no refspecs, no `+`, no `--force*`).
**Never push `main`, never merge into `main`, never rebase a pushed branch.** To pick up a newer
`main`, **merge** it in: `git fetch origin && git merge origin/main`. Read `git push` output; never `-q`.
Lane sessions are launched with deny rules that enforce this (D-116 as amended by D-118).

**R-2 · Shared files are serialized, not forbidden.** A lane *may* change a shared file (migrations,
`types.ts`, `CONTRACT.md`, `ERD.md`, `COMPLIANCE-MAP.md`, root `package.json`) when its work truly
needs it, but:
- **Migrations are numbered at merge time.** Name a new one with the next free number on the `main`
  you branched from; when the driver integrates you (R-5), it renumbers to the next free number and updates
  `tests/db/migrate.test.ts`. Never edit an applied migration.
- **Contract bumps are numbered at merge time** the same way (minor bump on the then-current `main`).
- **One open schema-touching branch per lane.** Keep schema changes in small units so integration is cheap.
- **What a migration or contract renumber drags along** (all pinned by tests): `tests/db/migrate.test.ts`
  (applied list ~:207-220 and its `count`, `EXPECTED_TABLES` ~:46, the version assertion ~:641);
  `docs/ERD.md` (every migration file must be named there — `tests/compliance/field-contract.test.ts`
  ~:580 — plus every table/column); `docs/CONTRACT.md` header, changelog and **§ numbers** (two lanes
  both adding §7.15 collide — number new sections at merge time too); `src/contract/types.ts`
  `CONTRACT_VERSION`; `tests/compliance/saft-sufficiency.test.ts` + `docs/SAFT-SUFFICIENCY.md` probes
  (e.g. `f6-employee-missing-children`) flip when columns appear — update them in the same unit;
  `.github/workflows/*` is shared — a lane that adds a CI step says so in STATUS.md.

**R-3 · Driver-only files.** `ROADMAP.md`, `.planning/RUN.md`, `CLAUDE.md`, `README.md`, this file.
Lanes propose changes in their `STATUS.md` under *For the driver*. **`BACKLOG.md` is driver-only
too** (it is edited in place, so a union merge would hide conflicts) — propose backlog entries in
STATUS.md. `.planning/DECISIONS.md` is append-only and merged with git's `union` driver
(`.gitattributes`): append at the end, use **only your reserved decision IDs**, **never edit an existing
entry** (supersede it with a new one). Union hides in-place edits instead of conflicting, so the driver
checks every merge (R-5).

**R-4 · Gates are unchanged and lane-run.** Definition of Ready before a unit builds; independent
`entelechy:code-reviewer` on every diff; `entelechy:verifier` smoke test of the real artifact;
CI green on **both legs** for the exact head. A lane is **"READY TO MERGE"** only when all four hold
— write that line in `STATUS.md` with the branch, head sha, CI run id and review/verify verdicts.

**R-4a · CI outage mode (D-224).** If GitHub Actions cannot run (e.g. billing), units go READY on review +
verifier + a local PGlite run, stating the last real CI head if any; the driver integrates on a local PGlite
gate and marks the merge **PG17-unproven** until CI on `main` is green again.

**R-5 · Merge queue (driver).** The driver integrates one READY branch at a time, never rewriting history:
1. Branch `integrate/<lane>-<n>` off `origin/main`; `git merge --no-ff` the READY head into it, **and the
   lane's planning branch `lane/<lane>`** — a unit branch usually lacks the lane's DECISIONS/PLAN entries
   that justify it, and `main` must never carry code without its decisions (D-212).
2. Renumber migrations / contract version / CONTRACT § numbers per R-2; resolve conflicts.
3. Check the union merge **on the integration branch itself**: `git diff origin/main -- .planning/DECISIONS.md`
   (run on `integrate/*`, after every merge) has **no removed lines**, and every `## D-<n>` heading is
   unique. (Diffing a lane head instead passed vacuously once — D-212.) A duplicate heading usually means
   union kept the **same** entry twice (a lane's unit and planning branches appended it at different
   points): confirm the copies are identical, delete the later copy, and record it (D-217). Two
   *different* entries sharing an ID go back to the lane.
4. **Independent `entelechy:code-reviewer` on the driver's own integration edits** (renumbering,
   conflict resolution) — reviewed like anyone's diff.
5. Push `integrate/*`; CI green on both legs for that exact head.
6. Fast-forward `main` to it (`git push origin integrate/<lane>-<n>:main` is a fast-forward, never
   forced); tell the other lanes `main` moved so they merge it in.
If integration changed behaviour (not just numbering), the branch goes back to its lane for re-review
and re-verify.
**Batching (D-213):** several READY units may share one `integrate/batch-<n>` branch **only if their
non-`.planning/` file sets are disjoint** (`git diff --name-only origin/main...<head>`), so a CI failure
still points at exactly one unit. Anything touching migrations or the contract version integrates alone.

**R-6 · Escalation stays ESCALATION.md.** Stop for S-1…S-6 only — halt the affected unit, write the
§4-format question to `STATUS.md` under **BLOCKED — needs human**, keep everything else in the lane
moving. Standing tripwires: **D-107** (no route to `recordCorrection` before item 5), **D-108** (never
call the journal "DB-protected" until O-4 actually lands), **U15/B-1** (S-5, the human's).

**R-7 · Cross-lane dependencies go through `main`.** A lane never builds on another lane's unmerged
branch. If it needs something, it says so in `STATUS.md` and the driver sequences the merge.

**R-8 · Budget.** A lane stops its current unit and reports after **3 failed gate rounds** on it, and
pauses at the end of each pipeline phase to update `STATUS.md` (it does not wait for permission
to continue — it continues).

**R-9 · Decisions live on the planning branch only (D-220).** Append a decision to `DECISIONS.md` on
`lane/<lane>` — **not also** on a unit branch. Writing the same entry on both makes git's union merge
keep two copies (D-160…D-168 and D-300…D-307 both arrived twice). A unit branch that needs to cite a
decision cites its ID.

**R-10 · Never link into another worktree's `node_modules` (D-220).** On Windows, `git worktree remove`
deletes *through* a junction. Give each worktree its own `npm ci`; if a junction exists, remove the
link alone (`cmd /c rmdir <junction>`) before `git worktree remove`. (Found and repaired by lane saft, J-10.)

---

## 4. Running it (driver)

- Topology: workspace `POS-all-in-one` (driver) + one Herdr worktree workspace per lane.
- Start: `herdr agent start <lane> --kind claude --pane <root pane> -- --permission-mode auto
  --allowedTools <commit, lane push, npm ci/install> --disallowedTools <any push naming main, a refspec
  `:`, `+`, `--force*` or `-f`>` (exact launcher: D-119). Push exactly `git push origin <branch>` or
  `git push -u origin <branch>` — nothing after the branch name is allowed, and branch names must not
  contain `main`,
  then `herdr agent prompt <lane> "Read .planning/lanes/<lane>/BRIEF.md and execute it."`
- Watch: `herdr agent list`, `herdr agent read <lane>`, the lanes' `STATUS.md` on their branches.
- A lane that shows `blocked` is at a permission or question dialog: the driver reads it and
  surfaces it to the human — it does not answer approval dialogs on the human's behalf.
- Close a lane: driver merges its last READY branch, then `herdr worktree remove`.
- **Recommended to the human (not done by the team — repository settings are outward-facing, S-4):**
  GitHub branch protection on `main` (no force-push, no deletion). The lane deny rules are the
  in-session guard; branch protection would be the server-side one.

## 5. Sequencing that still holds across lanes

- `proto` findings feed `catalogue`'s **SPEC** (modifiers/variants shape, UQ-1). `catalogue` runs
  discovery and research now; if its SPEC is ready before `proto` reports, it proceeds on a logged
  assumption and revisits (D-114).
- Item 4 opens as a new lane when `catalogue`'s first build unit merges.
- `saft` stays schema-free until `catalogue`'s first migration merges (company/location address and
  `basics` are schema; sequence them after, not alongside).
- `o4`'s trigger migration merges as soon as it is READY — it is the smallest schema change and
  everyone else merges it in.

---

## 6. Fourth wave (D-957, 2026-11-30) — resume as Herdr lanes, local-only mode

Machine: **9 GiB RAM / 4 cores** → budget `min(floor((9−3)/2.5), 4−1) = `**2 lanes** (driver holds the third slot).
Two lanes opened:

| Lane | Scope | Branch / worktree | Brief | Decision IDs |
|---|---|---|---|---|
| `dayend` | item 7 build continuation — adopt U-D7a2/U-D7b/U-D9/U-D8/U-D8b/U-D8c branches, then next READY units | `lane/dayend` @ `c0534e0` · `../POS-all-in-one-worktrees/lane-dayend` | `.planning/lanes/dayend/BRIEF.md` | D-960…D-1009 |
| `saft` | item 16 phase 4 — remaining named export gaps, `basics` rows (D-413, O-20) | `lane/saft` @ `main` · `../POS-all-in-one-worktrees/lane-saft` | `.planning/lanes/saft/BRIEF-PHASE4.md` | D-1010…D-1059 — **closed 2026-11-30 at exit criteria** (saft-p4basics merged row 64; rest waits on the human); workspace removed, branch kept (D-1061) |
| `tille2e` | till Playwright e2e proof gap (B-K5b/D-440): run the suite for real, integrate `fix/till-e2e-triage` + `verify/till-e2e` | `lane/tille2e` @ `main` · `../POS-all-in-one-worktrees/lane-tille2e` | `.planning/lanes/tille2e/BRIEF.md` | D-1062…D-1111 — opened 2026-11-30 (D-1061); **closed at exit, row 67 merged 2026-11-30** |
| `backlog` | P3 PGlite memory leak + queued BACKLOG nits | `lane/backlog` @ `main` · `../POS-all-in-one-worktrees/lane-backlog` | `.planning/lanes/backlog/BRIEF.md` | D-1117…D-1166 — opened 2026-12-01 (D-1117); **closed at exit, rows 71–74 merged 2026-12-01 (D-1121)** |
| `testfix` | make the full local suite green on `main` (B-backlog-failures) | `lane/testfix` @ `main` · `../POS-all-in-one-worktrees/lane-testfix` | `.planning/lanes/testfix/BRIEF.md` | D-1123…D-1172 — **opened 2026-12-01 (D-1122)** |
| `dayend2` | item 7 phase 2: U-D11/U-D12/U-D13 routes+UI+download, U-D14 recovery (7-A=A, U-D14=YES, D-1128) | `lane/dayend2` @ `main` · `../POS-all-in-one-worktrees/lane-dayend2` | `.planning/lanes/dayend2/BRIEF-PHASE2.md` | D-1130…D-1179 — **opened 2026-12-01 (D-1130); CLOSED 2026-12-01 ~15:50Z after rows 77/78 — all four units merged to main @ 7f68830 (contract 1.34.0), STATUS final @ e99ac21, workspace wE removed** |
| `item6` | U-A4b correction route (YES, D-1128) + U-T8a/U-T8c/U-T8b grants (6-A/6-B=A) | `lane/item6` @ `main` · `../POS-all-in-one-worktrees/lane-item6` | `.planning/lanes/item6/BRIEF.md` | D-1180…D-1229 → **reallocated D-1230…D-1279 (D-1187)** — opened 2026-12-01 (D-1130); U-A4b+U-T8a merged row 76; **re-tasked 2026-12-01 ~15:45Z: item-6 foundation then U-T8c/U-T8b** |
| `saft2` | item 16 SAF-T writer gaps: basics rows (D-413), company/location address, periods, vatCodeDetails, employee children; XSD v1.0.4 validation | `lane/saft2` @ `main` · `../POS-all-in-one-worktrees/lane-saft2` | `.planning/lanes/saft2/BRIEF.md` | D-1280…D-1329 — **opened 2026-12-01 ~17:40Z (D-1191, human: "build more vast")** |

**ENDED 2026-12-19 (D-1291): pushes and CI work again, so R-4 and R-5 apply as written: push the branch, and merge on CI green on
both legs. Exception: the `pos-integrator` service still merges a unit into local `main` within minutes of its READY line,
without CI, so write READY only after CI is green on the unit's head. The text below is history.**

**Local-only mode (D-956, 2026-11-30):** the GitHub credential on this machine is invalid (`git ls-remote
origin` → auth failed, `gh auth status` fails), so **push / fetch / CI are suspended**. Lanes commit on local
branches; the driver integrates and fast-forwards **local** `main`; gates are R-4a (review + verifier + local
PGlite) and every merge is labelled **PG17-unproven**. Lanes must not run `git push` / `git fetch` / `gh`.
Reported to the human once (2026-11-30). When the credential is refreshed, pushes resume with no other change.
`origin/*` remote-tracking refs are stale — lanes merge local `main`.
