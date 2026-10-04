# STATUS — lane `proto`

## Now
**Lane exit reached — stopped.** BRIEF exit met: prototype READY TO MERGE, `SESSION-KIT.md` + `FINDINGS.md`
written, "For catalogue" section in `FINDINGS.md`. Nothing in flight. The lane resumes only if the driver reports
an integration problem, or after the human's round-1 sessions (round-2 changes would be a new unit).

## Done
- Discovery: `.planning/checkout-prototype/DISCOVERY.md` (46-item menu, 10+2 order script + key, variants A/B,
  finalisation design, log schema, AC-P1…P22) — D-122…D-125.
- Session kit: `.planning/checkout-prototype/SESSION-KIT.md` (screener, consent DRAFT for the human, protocol,
  printable cards, scoring sheet, tablet/LAN instructions for the human) — D-126, D-127.
- Heuristic pass: `.planning/checkout-prototype/FINDINGS.md` — **heuristic, not participant evidence**; includes
  **"For catalogue"** (option-group model + TS sketch + 9 open questions). Tap medians O1–O10: A 9.5, B 7.
- U-P1 build `apps/checkout-proto/` (Vite + React + TS, D-120). Gate history:
  r1 review APPROVE w/ nits + verify PASS (`534b341`); r2 both pass + CI `36914415936` (`d85073d`);
  pre-round-1 polish folded in (D-130); r3 review **BLOCK** (variant A pulse replayed on every later sheet) +
  verify **FAIL** (variant B Toast segments clipped at 1024) at `d346d53`; r4 all pass at `ad01fb4`.
  Deviations and judgement calls logged D-128…D-132.
- Gate worktrees `pos-worktrees/proto-u1-{review,verify,verify2}` hold untracked evidence screenshots; safe to
  `git worktree remove --force` after the merge. `pos-worktrees/proto-u1` is the unit's build worktree.

## READY TO MERGE
- **U-P1 — checkout prototype** · unit branch **`lane/proto-u1`** · head **`ad01fb4`**
  (`ad01fb4cbde8da13fc14d9c8f4f31b00ec9a0102`) · planning head: the **`lane/proto`** head carrying this STATUS
  (adds D-132 + a FINDINGS note + this STATUS on top of what `ad01fb4` already carries; planning-only).
  - **CI `36920429615`** green on **both legs** at `ad01fb4` (PGlite 39/39 files, Postgres 17 39/39 files).
    Root CI does not run the app's own tests (D-120); those ran in the verifier gate: vitest 120/120 at `ad01fb4`.
  - **Review: APPROVE WITH NITS** (round 4; the LOW is logged as D-132, the NIT is in D-132's revisit note).
  - **Verify: PASS** (round 4, headless Chromium at 1180×820 and 1024×768: O4 in A and B scored 0 discrepancies;
    relabel after sale; blocked-tap feedback without replay; ⋯ dialog; void mock only "Luk"; no page scroll;
    requests only to 127.0.0.1).
  - R-8: 1 failed gate round (r3) of 3.
  - Scope: adds `apps/checkout-proto/**` and `.planning/checkout-prototype/**`, plus lane STATUS and DECISIONS
    D-120…D-132. **No migration, no contract bump, no root package/lockfile/tsconfig/CI change.**
    `git diff origin/main ad01fb4 -- . ':!apps' ':!.planning'` is empty.
  - Tripwires: D-107 honoured (no import outside the app, nothing `correction`; the void is a labelled UI-only
    mock with only "Luk"). S-4 honoured (Vite binds 127.0.0.1 with strictPort; no deploy or tunnel). S-3 honoured
    (participant code `^P\d{2}$` only, no userAgent, no free text).

## For the driver
- **Next for the human (S-3, not the team's):** recruit 5 baristas + 2 owner-operators, approve or adapt the consent
  DRAFT, and run round 1 per `SESSION-KIT.md`. KR1.1, KR1.2 and UQ-2 stay **unproven** until then; FINDINGS.md is
  heuristic only. Suggested ROADMAP "You are here" line: "Checkout prototype built (U-P1); round-1 participant
  sessions pending (human)."
- **Item 4 SPEC must settle** whether pre-finalisation removals and cleared baskets are journalled
  (`sale.discontinued` exists in CONTRACT §4; the prototype treats them as free) — D-125.
- **Retail flow** (STRATEGY D-89 amendment) is deferred out of prototype round 1 — D-124. Suggested BACKLOG line:
  "retail catalogue + script for the checkout prototype (deferred, D-124)".
- **catalogue lane:** read FINDINGS.md "For catalogue" now (D-114: proceed on logged assumptions; items marked
  [pending UQ-1] get revisited after round 1). Also D-131 (`shortLabel` need).
- Unit branches are named `lane/proto-u1`, because git refuses `lane/proto/u1` alongside `lane/proto`. This matches
  D-212 naming.
- The prototype's own tests (vitest + Playwright) are **not** in root CI (D-120); they run in the lane's verifier
  gate. A CI job for `apps/checkout-proto` is the driver's call if the prototype outlives round 1.
- **Low-confidence or expensive-to-reverse decisions for the human's review batch:** D-123 (no confirm dialog at
  finalisation: the UQ-2 bet, low-medium); D-126 (scoring thresholds, medium); D-132 (13 px Toast segments in B,
  medium). None is expensive to reverse.

## BLOCKED — needs human
Nothing is blocked. Not a block, but the human's: running real participant sessions, recruiting, and approving the
consent DRAFT in SESSION-KIT.md (S-3).
