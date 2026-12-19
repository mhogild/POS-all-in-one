---
name: market-critic
description: Load when asked to review the product against market needs, user needs, or competitiveness — e.g. "review the product vs the market", "what does it need", "give it critics". Produces a grounded REVIEW.md (abstract + specific critics) and a PLAN.md of fixes under .planning/market-critic/.
---

# market-critic — review the product against the market

Run this review on demand. It is read-only against code: it writes only under
`.planning/market-critic/` (REVIEW.md, PLAN.md, evidence notes). Never edit
source, ROADMAP, or PROJECT.md from inside this skill — the plan it writes is a
proposal the team queues through the normal pipeline.

## 1. Gather evidence first (never review from memory)

Read, in this order, and cite file:line in every finding:

1. `PROJECT.md` — problem, target users, scope, non-goals, constraints (C1–C5).
2. `.planning/STRATEGY.md` — objectives, KRs, and its §0 "honest starting position" (customer contact, business model, instruments — check whether they are still zero).
3. `ROADMAP.md` — what is done, in flight, and the explicit "not done in outcome terms" notes.
4. `BACKLOG.md` — parked scope with open questions.
5. `apps/` — enumerate real surfaces: `apps/till/web/src/**` (screens), `apps/till/server/routes/**` (routes), `apps/catalogue-admin/**`, `apps/checkout-proto/**`. List actual pages/routes/functions, not intentions.
6. `docs/ARCHITECTURE.md`, `docs/CONTRACT.md`, `docs/SAFT-SUFFICIENCY.md` — architecture and compliance gaps.
7. `tests/` — which surfaces have tests; note e2e/PG17/instrumentation gaps.
8. GitHub: open issues (label `vibe`) and the 📊 report issue for promises made to the human; `gh api repos/mhogild/POS-all-in-one/pages` for the live preview.

## 2. Market frame (Danish SMB POS, hypothesis unless cited)

Compare against what the segment actually buys: cheap tablet POS (Zettle/SumUp — free hardware, per-transaction fee), mid-tier SaaS (Sitoo/Vend-style, ~300–800 kr/location/mo), legacy locked terminals. A compliance-first, offline-capable, fixed-price Danish till is differentiated **only if** the differentiators ship. Check each must-have and mark shipped / in-flight / missing:

- Card acquiring + MobilePay tender (C1 names MobilePay as expected)
- Offline-first selling (C3 — later milestone, must not be foreclosed)
- Day-end/Z-report and bookkeeper export (items 7/16)
- SAF-T export that passes the authority validator (item 16 — GA blocker)
- Speed of order entry at a queue (O1 — usability unproven, zero customer contact)
- Price/business model (PROJECT.md has none)
- Real-device proof: PG17, Playwright e2e, real OCES3 certificate

## 3. Produce the critics — two layers, both required

**Abstract (vision, segment, strategy):** Does the vision still fit the market? Is the
first segment right (café vs founder's retail ambition, D-89)? Is the strategy's
focus still the binding constraint? Is there a business model yet? State the single
biggest strategic risk in one sentence.

**Specific (pages, codes, functions):** For each surface in `apps/`, name what exists
and what a buyer would expect but is missing (e.g. park/resume, reprint receipt,
86-item, variants size×colour, refund/void UI, kitchen routing). For the server, name
routes and missing ones. For compliance, name the exact failing check
(`NO_RELATION_TO_BASICS_FOUND` etc.). Every specific finding gets: severity
(blocker / high / medium / low), evidence (file:line), and the roadmap item or
backlog entry that already owns it — or "unowned".

## 4. Verdict on market fit

One paragraph: how well will this satisfy the market *today*, what would make it
sellable, and the shortest path there. Be blunt about unproven claims (PG17, e2e,
KRs, customer contact).

## 5. Write the plan

Write `.planning/market-critic/PLAN.md`: ordered work items, each with owner-role,
depends-on, acceptance check, and whether it needs the human (S-1/S-2/S-3 asks go to
the supervisor channel, never decided inline). Mark which existing roadmap items
already cover a finding — do not duplicate them.

Output format: `REVIEW.md` (findings, §2–§4), then `PLAN.md`. Tell the user the
two file paths and the top 3 findings in the chat reply.
