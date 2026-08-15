# Agent-team reconstruction — provenance

> **Update 2026-08-15 — the team has since been redesigned, not just reconstructed.**
> On top of the reconstruction described below, a deliberate pipeline + roster redesign was
> applied (phase skills `spec`/`research`/`plan`/`review`/`checkpoint`, new `product-owner` and
> `frontend-engineer` agents, `team-evaluator`+`agent-retro` merged into `retro`, a permissions
> `settings.json`, and `.claude/WORKFLOW.md` as the map). That work is **forward-looking design,
> not evidence-attested reconstruction** — the `[attested]`/`[inferred]` tags below apply only to
> the original reconstructed content. See `docs/team-changelog.md` for the redesign rationale.
> When the real work-PC bundle (`agent-resources-20260813.bundle`) is recovered, reconcile it
> against this redesign rather than blindly overwriting.



This `.claude/` folder is a **reconstruction**, not a recovery. The original files
(`~/.claude/agents/*.md`, `~/.claude/skills/*/SKILL.md`, `~/.claude/settings.json`) lived only
on a work PC that was unreachable when this was built (traveling, no remote access), and the
one GitHub backup attempt (`mhogild/agent-resources`) never got past a root commit — confirmed
by the team's own `dashboard/.planning/TEAM-EVAL.md` (episode 2026-08-13) and
`dashboard/.planning/SESSION-2026-08-13.md`, which also records a verified local bundle,
`~/backups/agent-resources-20260813.bundle`, sitting on that same work PC.

**When you regain access to the work PC, that bundle is the real thing — use it, and treat
everything in this folder as disposable scaffolding to be overwritten.** `git clone
agent-resources-20260813.bundle agent-resources` unpacks it anywhere.

## What's here until then

Built entirely from two source repos already in your possession:
`nordstern-dev/ai-projektkatalog`'s `docs/team-changelog.md`, `.planning/TEAM-EVAL.md`,
`dashboard/.planning/TEAM-EVAL.md`, and `dashboard/.planning/SESSION-2026-08-13.md` — the
team's own black-box recorder, kept specifically so its reasoning would survive even if the
global config didn't.

Each file below is marked per-section:
- **[attested]** — a rule, wording, or fact directly quoted or closely paraphrased from a
  logged episode or changelog entry, with the source cited.
- **[inferred]** — plausible content filling a gap the evidence implies but doesn't spell out
  (e.g. a role clearly exists and did things, but its full file was never quoted). Written to be
  consistent with everything attested, but treat it as a first draft, not ground truth.

## Roster and skill list this was built from

Roles: `tech-lead`, `solution-lead`, `coder`, `verifier`, `code-reviewer`, `team-evaluator`,
`agent-retro`, plus the orchestrator (the main session itself, not a subagent file).
Skills: `build` (entry point), `team-review` (the self-correcting loop), `catchup` (lighter
non-build lane), `code-review-rubric`, `verify-changes`, `github-flow` (added 2026-08-13).

## Known gaps (not reconstructed — evidence didn't cover them)

- `product-designer` role: mentioned as having flagged a UX issue once; nothing about its
  process was ever quoted, so it's omitted rather than invented wholesale.
- `sprint-delivery` and `spec-state`, `diagrams` skills: referenced by name/behavior but never
  quoted at file/section level; folded as short subsections into `build/SKILL.md` instead of
  invented as standalone files.
- `settings.json`'s actual permission patterns: only the shape ("three tiers: allow/ask/deny,
  shape-matched patterns, global") is known, not the real entries — not reconstructed at all;
  you'll rebuild this by using Claude Code normally and approving/denying prompts, or by copying
  it from the work PC later.
