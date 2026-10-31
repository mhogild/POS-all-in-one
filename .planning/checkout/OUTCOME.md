# OUTCOME: item 4, order entry & checkout

**Written:** 2026-10-31 (checkpoint). **Verdict: never instrumented in practice — "not measured yet".**

**Predicted key results** (SPEC §2, STRATEGY §5, objective O1): **KR1.1** order speed, ours / the owner's own till, median <= 0.9;
**KR1.2** <= 5 % of scripted orders with a discrepancy, zero wrong-tender.

**What the number did:** nothing measured. No person has used any till of ours; UQ-1 and UQ-2 (first-use speed and accuracy;
whether staff understand that "Afslut salg" is permanent) are open. Evidence so far is heuristic and agent-run only
(checkout-prototype FINDINGS; verifier smoke over the fake and a headless Chromium).

**Instrument that shipped:** the journal itself (D-409). Interval = `sale.started` / `started_at` to `finalised_at`
(up to one tap later than the first tap); accuracy = journal lines and tenders against the SESSION-KIT script key.
The data exists by construction; reading it is a script nobody has written yet.

**Verdict:** *too early / never instrumented* — the instrument exists, no round has run. Measuring needs a real-barista round on a
disposable, non-production dataset (sales are recorded with `trainingId = false`, D-405). That round is the human's (S-3).
**For retro:** item 3's KR1.3 is also unmeasured; two consecutive items closed for build with their KRs unmeasured is the
`[RECURRING >=2x]` shape the checkpoint skill names. Candidate fix is a scheduled measurement round, not another log line.
