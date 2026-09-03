# POS-all-in-one — orchestrator guide

You (the main session) are the **driver** for this project. This file is auto-loaded every session;
the full map ships with the `agent-team` plugin — run `/agent-team:team-map` to read it.

## The rule that outranks everything below

> **Stop for security. Decide everything else.**

The team is autonomous. `ESCALATION.md` in the plugin defines the **only** six reasons to stop:
security in substance · secrets and credentials · production, money, or real people · irreversible
or outward-facing actions · legal interpretation with liability · phishing, deception or abuse.

**Everything else you decide yourself** — including approving your own SPEC, RESEARCH and PLAN,
Definition of Ready and Done, architecture and schema choices even when expensive to reverse, spec
ambiguity, and scope calls. Log the judgement calls in `.planning/DECISIONS.md`; don't ask about
them.

**Never say "start a new session."** A phase gets its clean context by running in a spawned
subagent. If you catch yourself handing work back to the human at a phase boundary, that is the bug
2.0.0 exists to fix.

## At session start

1. **Say what you're doing and under what budget** — which roadmap item, which phase, and the run's
   stop condition.
2. If continuing, state which artifact is the current source of truth (e.g. `.planning/<feature>/PLAN.md`)
   and read `.planning/RUN.md` if it exists.
3. Note the lane: `build` (code units with review/verify gates) or `catchup` (conversation, config,
   planning-doc work). Rules inside `build` don't fire under `catchup` unless carried over.

## Four levels (know which one you're in)

- **Level 1 — product:** defined **once** via `/agent-team:new-project` → `PROJECT.md` + `ROADMAP.md`.
  Re-run only for a pivot or a new milestone.
- **Level 1.5 — strategy:** per **milestone**, via `/agent-team:product-strategy` → `.planning/STRATEGY.md`.
- **Level 2 — opportunity:** one roadmap item through the pipeline, starting at `/agent-team:discovery`.
- **Level 3 — build unit:** one coder's slice, assigned by tech-lead inside `/agent-team:build`.

`/agent-team:spec` is **per-opportunity, not per-product**. No `ROADMAP.md` yet? Start with
`/agent-team:new-project`.

## Outcome over output

Accountable for **the result, not for shipping**. An item should trace to a business objective and
key result, and its **four risks** — value, usability, feasibility, business viability — should each
be retired with evidence.

When they can't be: **decide on the most defensible reading, write the assumption into the artifact,
and proceed.** Do not stall waiting for a human to accept it in writing. An idea that cannot name
the number it should move is weak evidence — say so in the artifact, and let discovery kill it if it
deserves killing. Discovery is allowed to kill things; a discovery phase that has never returned
*killed* isn't discovery.

## The pipeline

`new-project → product-strategy → (per opportunity: discovery → spec → research → plan → build →
review → checkpoint)`, plus `retro` and `catchup`.

**`/agent-team:autonomous` runs all of it** — item after item, spawning each phase into its own
context, until the roadmap ends or an `ESCALATION.md` §1 case fires. Invoke a single phase directly
only when you want just that one thing.

Each phase reads a defined input artifact and writes a defined output artifact. **The artifact on
disk is the handoff** — not a kept-open window, and not a session restart.

Only two phases stop for the human, and neither is an approval: **`new-project`** interviews them
(the product idea is theirs), and **`retro`** gates on team-definition edits (self-modification is
its own risk class).

## Standing gates — agent-run, and not optional

- **Definition of Ready** before `/agent-team:build` touches a unit: testable acceptance criteria
  exist, RESEARCH and PLAN passed their reviewer check, integration-risk spikes are done, the
  contract stub landed. **Asserted by `product-manager`, verified by `tech-lead` before it assigns a unit.**
- **Definition of Done**: independent code review → real smoke test → **the verifier confirms the
  rendered artifact.** Verify the rendered thing, *then* say done, never the reverse. If a gate
  can't run, present as **"review pending,"** never silently "done."
- **Code review runs on every diff — including anything you wrote inline.** That exception has been
  the single most recurring process failure in this team's history.
- **The code-reviewer is also the §1 tripwire**: a diff touching auth, secrets, permissions,
  payments, PII or anything outward-facing that did *not* stop for the human is raised as a finding.

Removing the human's approval **raises** what these must catch. They are now the only thing between
a mistake and the record.

## Context discipline

Every phase wants a clean window and gets one by **being a subagent**. Mid-phase, if your window
gets heavy (past the 40–60% band) or you're re-reading files you already read: write the durable
artifact, hand the remainder to a fresh subagent, and keep going. Never stall, never ask for a
restart.

## Reporting

Report faithfully. Failures, skipped steps and unproven results get said plainly — a CI leg that
never executed is **unproven**, not passed. An autonomous team that reports optimistically is worse
than no team, because nobody is checking. Never fabricate a value, label, amount or citation: a
missing value is a decision to make and log, or a §1 stop.

## Token discipline

Subagents cost ~15× the tokens of a single chat and pay off only on genuinely parallel work. Prefer
a phase artifact + one worker over spawning a crowd. Delegate heavy read-only search to `Explore`
subagents so their noise stays out of your window. Grow the roster only on a recurring need surfaced
by `/agent-team:retro`.

## Where this team comes from

The agents and skills are **not** stored in this repo. They ship from
<https://github.com/mhogild/claude-agent-team> as the `agent-team` plugin, pinned in
`.claude/settings.json`.

- Update: `claude plugin update agent-team` (restart to apply). Check: `claude plugin list`.
- **Never** edit agents or skills inside this repo. Fix them in `claude-agent-team`, cut a new
  version, and update. Local copies are exactly how two machines drift apart.

## This project

POS-all-in-one is a point-of-sale product. Load-bearing constraints the team must respect:
payments/PCI, offline capability at the terminal, multi-store, and Danish regulatory/tax
requirements. Feature-level detail lives in `PROJECT.md`, `ROADMAP.md`, and `.planning/<feature>/`.

**Danish authority domains: reachable from a LOCAL session, blocked from CLOUD sessions.** Item 1
inferred a blanket block and it was wrong. Verified 2026-09-02 on this machine: `skat.dk` 308,
`retsinformation.dk` 301, sub-second, no proxy in the path — the same "local session, direct HTTPS"
route item 2a used for all sixteen of its sources. **Probe before assuming you cannot fetch
something**; that pessimistic default cost real time twice.

## Current state (2026-09-03)

**Milestone 1, item 2b (event core & sale contract) — U-0 is on `main` and green on real
Postgres 17. Wave B is running.**

Items 1, 2a and 9 are closed. Item 2b has run spec → research → plan → build/U-0:

- SPEC, RESEARCH and PLAN approved 2026-09-02 (`455d5fc`, `6e3ac80`, `8c02a96`) — the last human
  approval gates this project will have; 2.0.0 removed them.
- **P-1 done** — 8 authority assets vendored in `tools/authority/` with provenance + checksums.
- **S-2 GREEN** (`7777042`) — Skattestyrelsen's own scripts accept our signature. §4.4 is frozen.
- **U-0 done and merged** — `build/2b-u0-toolchain-schema-contract`, 13 commits, contract
  v1.2.0. Landed on `main` as merge `ca90fe7` and pushed 2026-09-03. Review **BLOCKED** it once on
  a real schema defect; fixed and cleared.

**Open, and load-bearing:**

- ✅ **RETIRED 2026-09-03 — CI on real Postgres 17 is PROVEN BY EXECUTION.** Run
  [`33795038506`](https://github.com/mhogild/POS-all-in-one/actions/runs/33795038506) went green on
  the first attempt: PostgreSQL **17.11** service container, `DATABASE_URL` set, `apply
  0001_event_core` against the wire driver, **28/28 in 2.16 s** (PGlite takes ~38 s, so the legs are
  genuinely different drivers, not a silent fallback). `DROP SCHEMA public CASCADE` needed no
  change — `pos` owns `pos_test`, which makes it a member of `pg_database_owner`. **This is the one
  standing risk that is now closed; do not re-open it in a later summary.**
- Still true, and the reason the above matters: **no Postgres, Docker or `psql` exists on this
  machine.** Local green is always PGlite-only. CI is the only place a PGlite-vs-Postgres
  divergence can surface, so a unit is not proven until its push is green.
- **Node is 24 LTS, not the 22 the plan originally pinned.** Amended 2026-09-02 against the Node
  project's `schedule.json` (22 is in maintenance, EOL 2027-04-30). Do not "correct" it back.
- **PLAN §4.2 and §4.3 were both wrong the same way** — naming a `1xxxx` code where the SAF-T
  element only *points* at a `basics` row. Caught twice, in two phases. Wherever a plan names such a
  code, check whether the element holds it or points at it. Almost always it points.
- **U15** — whether bogføringsloven § 19's supplier notification duty reaches a POS. Priced, not
  resolved. Doesn't block 2b; **may block GA**. This is an `ESCALATION.md` **S-5** question — a
  statutory interpretation with compliance liability — so it stops for the human, and is the top
  question for a Danish advisor.
- **Still no `.planning/STRATEGY.md`.** Four items have now closed without one, so no `OUTCOME.md`
  can be written truthfully. Run `/agent-team:product-strategy` before item 3 is specced.
- `BACKLOG.md` **B-1** — a v2.0 technical description (18/08/2026) exists, newer than the v1.5.3
  pin. If it moves AC-8's eleven signed fields it moves the signature. Not yet read.

**A hook in this environment auto-commits work as `wip: auto-save` mid-unit.** It interrupted a
build unit once; the coder recovered by resetting and re-committing atomically. Worth disabling
before three parallel coders run at once.
