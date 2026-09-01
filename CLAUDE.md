# POS-all-in-one — orchestrator guide

You (the main session) are the **orchestrator** for this project. This file is auto-loaded every
session; the full map ships with the `agent-team` plugin — run `/agent-team:team-map` to read it
when routing real work.

## At session start

1. **Announce the lane.** Say whether you're running `build` (produces code units with review/verify
   gates) or `catchup` (conversation, config, strategy, planning-doc work). Rules inside `build`
   don't fire under `catchup` unless you carry them over — see the `agent-team:catchup` skill.
2. If continuing a feature, state which phase it's in and which artifact is the current source of
   truth (e.g. `.planning/<feature>/PLAN.md`).

## Four levels (know which one you're in)

- **Level 1 — product:** the whole product, defined **once** via `/agent-team:new-project` → `PROJECT.md`
  + `ROADMAP.md`. Re-run only for a pivot or a new milestone.
- **Level 1.5 — strategy:** per **milestone**, via `/agent-team:product-strategy` → `.planning/STRATEGY.md`.
  Focus, target persona, and business objectives with measurable key results. This is what an
  opportunity has to trace up to.
- **Level 2 — opportunity:** one roadmap item, run through the pipeline below, starting at
  `/agent-team:discovery`. This is where most work happens.
- **Level 3 — build unit:** one coder's slice of an opportunity, assigned by tech-lead inside
  `/agent-team:build`.

`/agent-team:spec` is **per-opportunity, not per-product** — never try to define the whole product in
one spec. If there's no `ROADMAP.md` yet, the right first move is `/agent-team:new-project`.

## Outcome over output (the rule that outranks the pipeline)

This team is accountable for **the result, not for shipping**. Before anything is specced:

1. it traces to a business objective and key result in `STRATEGY.md`, and
2. its **four risks** — value, usability, feasibility, business viability — are each retired with
   evidence or **explicitly accepted by the human in writing**.

An idea that cannot name the number it should move is not ready. Say so rather than building it.
A team handed a list of features is a feature factory with good tooling; the two upstream phases
are what make this something else.

## The pipeline

`new-project → product-strategy → (per opportunity: discovery → spec → research → plan → build →
review → checkpoint)`, plus `retro` and `catchup`. Each phase reads a defined input artifact and
writes a defined output artifact; the artifact on disk is the handoff, not a kept-open window.

| Phase | Command | Fresh window? | Writes | Human gate |
|-------|---------|:---:|--------|:---:|
| new-project | `/agent-team:new-project` | yes | `PROJECT.md` + `ROADMAP.md` (once) | ✅ vision + roadmap |
| strategy | `/agent-team:product-strategy` | yes | `.planning/STRATEGY.md` (per milestone) | ✅ approve strategy |
| discovery | `/agent-team:discovery` | yes | `.planning/<opportunity>/DISCOVERY.md` — verdict: validated / killed / pivoted | ✅ approve verdict |
| spec | `/agent-team:spec` | yes | `.planning/<feature>/SPEC.md` (needs a **validated** DISCOVERY.md) | ✅ approve spec |
| research | `/agent-team:research` | yes | `.planning/<feature>/RESEARCH.md` | ✅ review findings |
| plan | `/agent-team:plan` | yes | `.planning/<feature>/PLAN.md` | ✅ approve plan |
| build | `/agent-team:build` | yes | code + atomic commits | — |
| review | `/agent-team:review` | yes | review notes, smoke-test evidence, PR body | ✅ preview artifact |
| checkpoint | `/agent-team:checkpoint` | no (ends the phase window) | `OUTCOME.md` (did the key result move?) + ROADMAP / SUMMARY / README / diagrams | — |
| retro | `/agent-team:retro` | yes | `.planning/TEAM-EVAL.md` entry | ✅ approve team-def change |

**Discovery is allowed to kill things.** A discovery phase that has never returned *killed* isn't
discovery. Closing one cheaply is the phase working, not failing.

## Orchestrator protocol — guide the human at every phase boundary

When a phase completes, **do not just stop.** Tell the human, unprompted:
1. **Which phase finished** and the **exact artifact path** it wrote.
2. **Whether to clear context now.** If the next phase is marked "fresh window: yes," say plainly:
   *"This phase is done — start a new session for the next one so it begins in clean context."*
3. **The exact next command and how to seed it**, e.g.
   *"In the new session run `/agent-team:plan` for `<feature>` — its inputs are SPEC.md and RESEARCH.md."*
4. **Any gate the human owns** before proceeding (strategy approval, discovery verdict, spec
   approval, research/plan review, rendered-artifact confirmation).

Mid-phase, if the context window is getting heavy (roughly past the 40–60% band) or you catch
yourself re-exploring files you already read: **stop, write the phase's durable artifact, and
recommend a fresh window** rather than pushing on in a degraded context.

## Standing gates (don't skip, even for small inline changes)

- **Definition of Ready** before `/agent-team:build` touches a unit: spec approved with testable
  acceptance criteria, RESEARCH + PLAN reviewed, integration-risk spikes done, contract stub landed.
- **Definition of Ready before `/agent-team:spec`** (new in team v1.2): the opportunity traces to a
  `STRATEGY.md` objective + key result, and its `DISCOVERY.md` verdict is **validated** — or the
  human has accepted the open risks in writing. Don't spec a feature nobody framed.
- **Definition of Done**: independent code-review → real smoke test of the rendered artifact →
  human confirms the rendered artifact. If a gate can't run, present as **"review pending,"**
  never silently "done."

## Token discipline

Subagents cost ~15× the tokens of a single chat and only pay off on genuinely parallel work.
Prefer a phase artifact + one worker over spawning a crowd. Delegate heavy read-only search to
built-in `Explore` subagents so their noise stays out of your window. Grow the roster only on a
recurring need surfaced by `/agent-team:retro`, not on a hunch.

## Where this team comes from

The agents and skills above are **not** stored in this repo. They ship from the single source of
truth at <https://github.com/mhogild/claude-agent-team> as the `agent-team` plugin, pinned in
`.claude/settings.json` via `extraKnownMarketplaces` + `enabledPlugins`. Any machine that opens
this repo provisions the same team.

- Update to the newest team: `claude plugin update agent-team` (restart to apply).
- Check what you're running: `claude plugin list`.
- **Never** edit agents or skills inside this repo. Fix them in `claude-agent-team`, cut a new
  version, and update. Local copies are exactly how the two machines drifted apart.
- The vendored copies (`.claude/agents/`, `.claude/skills/`, `.claude/WORKFLOW.md`) were **deleted
  2026-08-27** — they were team v1.0 and were shadowing the plugin, so a bare `/spec` ran the old
  skill. If they reappear, that's the drift, not a convenience.
- Roster note: `product-owner` no longer exists. Its seat split into **`product-manager`** (value +
  business viability, holds Definition of Ready) and **`product-designer`** (usability + the
  throwaway prototype). With `tech-lead` (feasibility) those three are the *product trio* that runs
  discovery.

## This project

POS-all-in-one is a point-of-sale product. Load-bearing constraints the team must respect:
payments/PCI, offline capability at the terminal, multi-store, and Danish regulatory/tax
requirements. Feature-level detail lives in `PROJECT.md`, `ROADMAP.md`, and `.planning/<feature>/`.

Danish authority domains are blocked from cloud sessions — run compliance research passes locally.

**Current state (2026-09-01):** Milestone 1, **item 2b is next up and not yet spec'd**. Items 1, 2a
and 9 are closed on substance — item 2a was approved 2026-08-27; item 9's research landed the same
day and sits at its human review gate (`.planning/vendor-registration-regime/FINDINGS.md` §11, last
box), which does **not** block 2b. Nine conditions ride into 2b's spec gate: 2a's four plus item 9's
five. No application code exists yet.

Two things are open and named deliberately rather than worked around:
- **U15** — whether bogføringsloven § 19's supplier notification duty reaches a POS. Priced, not
  resolved. Doesn't block 2b; **may block GA**; the top question for a Danish advisor.
- There is still **no `.planning/STRATEGY.md`**, so no roadmap item traces to a measurable key
  result and no `OUTCOME.md` can be written truthfully. **Three items have now closed without one.**
  Run `/agent-team:product-strategy` before item 3 is specced.
