# Team changelog

The in-repo record of *why* the agent team is shaped the way it is. Every team-definition change
(agents/skills) gets a dated entry here: the target file, the change, and the reasoning. New
entries go on top.

---

## 2026-08-15 — Pipeline + roster redesign (human-directed, not a graduated retro finding)

A deliberate restructuring requested by the human, grounded in current context-engineering
guidance (Anthropic "Effective context engineering for AI agents," Sept 2025; the multi-agent
research post; ACE-FCA; GitHub Spec Kit). Not a `retro` graduation — logged here for the record.

**Why:** the team was strong on delivery discipline but had (a) no explicit phase structure to
manage the context window, (b) no owner for requirements/spec, (c) no frontend specialist, and (d)
a two-file self-improvement loop heavier than a solo-run team needs.

**Changes:**
- **Added phase pipeline** as skills — `spec`, `research`, `plan`, `review`, `checkpoint` — each a
  fresh-context-window phase with a defined input/output artifact. `build` retagged as the
  *implement* phase. Rationale: phases exist to compact low-signal work into small durable
  artifacts and restart clean; human review is placed at the highest-leverage points (spec,
  research, plan). See `.claude/WORKFLOW.md` (new — the phase map / context-window guide).
- **Added `agents/product-owner.md`** — owns spec, testable acceptance criteria, backlog, and the
  Definition of Ready gate. Fills the known-gap `product-designer`/requirements role.
- **Added `agents/frontend-engineer.md`** — a `coder` specialised for UI (design-system,
  accessibility, responsive, honest states). Inherits all of `coder.md`'s discipline.
- **Merged `team-evaluator` + `agent-retro` → `agents/retro.md`**, and `team-review` skill →
  `skills/retro/SKILL.md`. The read-only-critic vs editor split was belt-and-suspenders for a
  solo team where every team-def change is human-gated anyway; the two internal steps (score, then
  fix only on ≥2× + explicit approval) preserve what the split protected. Deleted the two old
  agent files and the old skill dir.
- **Added a spec-fidelity lens** to the retro rubric's `intent` dimension and a `spec-ref` on every
  build unit, so "done" is measured against acceptance criteria, not just a passing smoke test.
- **Edited** `tech-lead.md` (phase awareness + Definition of Ready + spec-ref), `build/SKILL.md`
  (place-in-pipeline header), `solution-lead.md` (boundary with product-owner; checkpoint is now
  a phase skill).
- **Added `.claude/settings.json`** — three-tier permissions (allow read-only + safe edits; ask on
  installs/push/network; deny destructive + secret-file reads) with `defaultMode: acceptEdits`, to
  cut approval friction without opening security/secret surfaces. Promote to `~/.claude/settings.json`
  to apply globally.

**Deliberately deferred:** a dedicated security/PCI specialist (folded into ordinary review for
now; revisit when payments work actually starts) and a standalone researcher agent (research runs
as a skill delegating to built-in `Explore` subagents).
