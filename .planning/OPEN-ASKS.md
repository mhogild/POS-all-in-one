# OPEN-ASKS — the only things that genuinely need the owner

Rule (PROJECT.md § Pre-authorised): if it is not on this list, the team decides it on its own recommendation
and keeps building. Each line = one question, the default the team is already building on, and exactly where
to act. The watchdog prints this list into STATUS-now.md; the Agent Lobby shows it as the room's "needs you".

Format (owner note N-pfm5i, standing): every new question is written so the owner can decide from a phone —
**context** (2–3 lines: what, why now, what we checked), **options A/B** (each with what choosing it does),
**recommendation** (which one and how strongly), and **if nothing** (what the team does by default if unanswered,
with where it is logged). Example shape:

> - <question> · default taken: <X> · where: <file>
>   - context: …
>   - option A: … — …
>   - option B: … — …
>   - recommend: A, because …
>   - if nothing: we proceed with <X> and log it in DECISIONS.md as D-<n>.

(The example is quoted on purpose: the watchdog counts every line that starts with "- " as an open question.)

Nothing open since 2026-12-20. The owner's last four answers are D-1428 to D-1431 in DECISIONS.md.

- Which pricing model do we adopt for POS-all-in-one? · default taken: option B (0 kr core + 99 kr/md Pro) · where: `.planning/pricing/PRICING.md`
  - context: The market-critic plan (P2 item 10) requires a pricing model benchmarked against Zettle (1,95 % per sale, no monthly fee), SumUp (0,89 %), MobilePay (0,99 %) and Sitoo (≈1.400 kr/month subscription). We never take a cut of card sales — the café uses its own payment provider — so our price is purely for the software, and Danish compliance (SAF-T export, journal signing) is what free competitors lack. Nothing in the build depends on this pick until Milestone 2, so the default is safe.
  - option A: 0 kr core + 149 kr/md "Compliance+" — highest margin per café, but prices above the 99 kr/md Nets terminal anchor and may scare the price-sensitive single-café segment the owner interviews are measuring.
  - option B: 0 kr core + 99 kr/md Pro — undercuts every subscription competitor by >10× (Sitoo ≈16.800 kr/år), anchors just at Nets' cheapest terminal lease, keeps a recurring line for GA, free core maximizes adoption.
  - option C: 1.499 kr one-time + 49 kr/md updates — simplest to explain, no subscription fatigue, but no real recurring revenue and "buy once, never update" is bad for a compliance product.
  - recommend: B, because it is the only option that is simultaneously the cheapest to start (0 kr), visibly cheaper than every subscription (14× under Sitoo), and keeps recurring revenue; the compliance tier is exactly our differentiator.
  - if nothing: we proceed with B and log it in DECISIONS.md as D-1451's default; revisit at Milestone 2 when the revenue KR is un-cut.
