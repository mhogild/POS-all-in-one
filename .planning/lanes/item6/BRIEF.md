# Lane `item6` — item 6 unblock: U-A4b (correction route) + grant units U-T8a/U-T8c/U-T8b

**Read first, in order:** `CLAUDE.md`, `.planning/LANES.md` (R-1…R-10 binding), `.planning/lanes/_COMMON.md`, `.planning/open-tabs-split-bills/{SPEC,RESEARCH,PLAN}.md`, `.planning/staff-authority/PLAN-AUTH-UNITS.md`, then this brief.
**Lane branch:** `lane/item6` — created 2026-12-01 from `main`. **Decision IDs:** **D-1180…D-1229** (append-only, on `lane/item6` only).
**Live state:** `.planning/lanes/item6/STATUS.md`.

## Mode: local-only (D-956)

No `git push` / `git fetch` / `gh`. Commit locally; driver integrates; `git merge main` when told. Gates R-4a; READY lines say **"local-only mode, PG17-unproven"**. Node: `export PATH=/home/claude/.cache/node-v24.22.1/bin:$PATH`; own `npm ci`. 9 GiB / 4 cores: one test process at a time, `--no-file-parallelism`, `timeout 600` on long runs. **Standing delegation (D-1129):** new §1 triggers proceed on the team's documented recommendation, logged with the delegation source, named in STATUS *For the driver*.

## What changed

The human answered on Telegram 2026-12-01 (D-1128): **U-A4b = YES** (manager-approved correction route: loopback-only on the till server, manager AuthorityGrant checked in core, correction attributed to the approving manager + journalled, idempotency key replay-safe, no widening of D-421's transport conditions), **6-A = A** (open-order grant table: manager PIN on any value-lowering change to a foreign line, foreign = other adder or rung before the last park; "Ryd ordre" gated when the order holds one; resume/finalise/legs ungated; plus the park/resume/switch/split/leg/line-change routes), **6-B = A** (stuck-order exit = manager-gated close with the rest recorded unpaid, no money out; fallback C, never reversal B).

## Tasks, in order

1. **U-A4b plan + spec pass:** tech-lead writes the missing PLAN section for U-A4b (D-509) inside `.planning/staff-authority/PLAN-AUTH-UNITS.md` (or a new `PLAN-U-A4B.md` there); PM writes the refund/void/discount SPEC amendment in `.planning/open-tabs-split-bills/SPEC.md` (what a correction may touch, payment-type from checkout's list never a caller string — D-787 binding). security-architect confirms in writing that the route sits inside the approved envelope (D-1128) — that confirmation is a STATUS line, not a new ask.
2. **Build U-A4b** on `lane/item6-ua4b` off latest `main`: the correction route in `apps/till/server` (own file, e.g. `routes/correction.ts` — lane `dayend2` owns the drawer/X/Z/download route files; merge `main` before gates), the core grant check path, attribution, journalling, idempotency. D-107 tripwire lifts only for this reviewed route. Gates R-4a; verifier = real HTTP smoke against the loopback server (curl with hand-set Origin must 403 per D-388/D-421); READY TO MERGE line.
3. **U-T8a / U-T8c / U-T8b** per the item-6 PLAN (lines ~120, 480, 499, 504): the open-order grant units + the 6-B exit, now unblocked by 6-A/6-B=A and (for the exit) U-A4b on `main`. Build in that order; each its own branch + gates + READY line.
4. Item 6's full build waits for item 7 (D-591) — lane `dayend2` is doing U-D11…U-D14; coordinate via STATUS *For the driver*, do not build on its unmerged branches (R-6/R-7).

## Owned paths (exclusive)

`src/staff/**`, `src/checkout/**`, `src/core/**` (authority paths only), the U-A4b route files under `apps/till/server/**`, `tests/staff/**`, `tests/checkout/**`, `tests/core/**`, `.planning/open-tabs-split-bills/**`, `.planning/staff-authority/**`, `.planning/lanes/item6/**`, `.planning/DECISIONS.md` (your range). Do NOT touch `src/reports/**`, `src/drawer/**`, `src/day-end/**`, `apps/till/web/**` (dayend2's U-D12), driver-only files (R-3). Contract bumps at merge time (next free minor **1.33.0** — coordinate with dayend2 via STATUS if both need one; integrator numbers at merge). Migrations next free **`0013`**.

## Gates & exit

R-4/R-4a per `_COMMON.md`. 3 failed gate rounds → park (R-8). **Exit:** U-A4b merged, U-T8a/U-T8c/U-T8b READY-or-merged, STATUS final, and a *For the driver* note that item 6's build is unblocked once dayend2's units land.
