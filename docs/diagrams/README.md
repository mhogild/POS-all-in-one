# Diagrams

Mermaid sources are the source of truth (they render on GitHub and diff in PRs); each
architecture diagram also has an interactive Archify page next to it for the owner
(Agent Lobby). Regenerate the HTML in the same PR as any change it describes.

| File | Shows | Interactive page |
|---|---|---|
| `architecture.mmd` | POS-all-in-one system, as built (event core, till server, ports, drivers) | `architecture.html` ← `architecture.archify.json` |
| `agent-team.mmd` | How the agent team works on this repo (keeper → driver → lanes → gates → main) | `agent-team.html` ← `agent-team.archify.json` |

Regenerate with (from the repo root):

```bash
node ~/.claude/skills/archify/archify/bin/archify.mjs finalize architecture \
  docs/diagrams/<name>.archify.json docs/diagrams/<name>.html \
  --repo-root . --quality showcase --json
```

Gates `validate` / `deliver` / `check` must pass; `browser-check` is skipped on machines
without Chrome (`libatk-1.0.so.0`) — say so, never claim it passed. Commit only the
`.mmd`, `.archify.json` and `.html`; receipts and `.archify/` are gitignored.
