# STATUS — lane `proto`

## Now
U-P1 gate **round 4** (`lane/proto-u1`, worktree `pos-worktrees/proto-u1`): builder fixing round-3 findings —
review BLOCK M-1 (variant A pulse replays on every later sheet), ⋯ menu ARIA (NIT), verifier FAIL (variant B
Toast tile segments clipped at 1024×768). Then: review + verify round 4 → push → CI both legs → READY TO MERGE.
R-8 budget: **1 of 3** failed gate rounds used on U-P1 (round 3). Rounds 1–2 passed (approve-with-nits / PASS).

## Done
- Discovery: `.planning/checkout-prototype/DISCOVERY.md` (46-item menu, 10+2 order script + key, variants A/B,
  finalisation design, log schema, AC-P1…P22) — D-122…D-125.
- Session kit: `.planning/checkout-prototype/SESSION-KIT.md` (screener, consent DRAFT for the human, protocol,
  printable cards, scoring sheet, tablet/LAN instructions for the human) — D-126, D-127.
- Heuristic pass: `.planning/checkout-prototype/FINDINGS.md` — **heuristic, not participant evidence**; includes
  **"For catalogue"** (option-group model + TS sketch + 9 open questions). Tap medians O1–O10: A 9.5, B 7.
- U-P1 build `apps/checkout-proto/` (Vite + React + TS, D-120): rounds 1–2 review APPROVE WITH NITS (all closed),
  verify PASS at `d85073d`; CI `36914415936` green both legs (PGlite + Postgres 17) at `d85073d`.
  Pre-round-1 polish folded in (D-130), deviations logged (D-128, D-129, D-131).

## READY TO MERGE
(none yet — U-P1 in gate round 4)

## For the driver
- **Item 4 SPEC must settle** whether pre-finalisation removals / cleared baskets are journalled
  (`sale.discontinued` exists in CONTRACT §4; the prototype treats them as free) — D-125.
- **Retail flow** (STRATEGY D-89 amendment) deferred out of prototype round 1 — D-124. Suggested BACKLOG line:
  "retail catalogue + script for the checkout prototype (deferred, D-124)".
- **catalogue lane:** read FINDINGS.md "For catalogue" now (D-114 — proceed on logged assumptions; items marked
  [pending UQ-1] revisit after round 1).
- Unit branches are `lane/proto-u1` (git refuses `lane/proto/u1` alongside `lane/proto`) — matches D-212 naming.
- The prototype's own tests (vitest + Playwright) are **not** in root CI (D-120); they run in the lane's verifier
  gate. A CI job for `apps/checkout-proto` is the driver's call if the prototype outlives round 1.

## BLOCKED — needs human
(nothing blocked. Note for the human, not a block: running real participant sessions, recruiting, and approving
the consent DRAFT in SESSION-KIT.md are theirs — S-3.)
