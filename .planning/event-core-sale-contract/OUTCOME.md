# OUTCOME — item 2b · Event core & sale contract

**Appended at the item-2b checkpoint, 2026-09-30.** Per `/agent-team:checkpoint`: record whether it
worked, not only what shipped.

## The key result

2b was specced on 2026-09-02, **before** `.planning/STRATEGY.md` existed (adopted 2026-09-15, D-88),
so it made **no prediction** and has **no `DISCOVERY.md`** — both gates were knowingly waived for 2b
alone (ROADMAP, SPEC §0). The closest key result, mapped after the fact:

| | |
|---|---|
| **Objective** | **O2** — an owner who adopts it takes on no compliance exposure |
| **Key result** | **KR2.1** — % of finalised transactions in one realistic synthetic trading day (≥ 500 transactions: sales, voids, corrections, X and Z) that verify against Skattestyrelsen's script v1.0.9 with an unbroken chain. Target **100 %, 0 chain breaks** |
| **Number predicted** | None — 2b predated the KR. STRATEGY's baseline for it was "fixtures only" |
| **What the number did** | **Not measured.** The strongest evidence so far is phase verification: V-2 (v1.0.9 whole pipeline, *Signature check OK*; 16/16 authority cores), V-3 (both chains unbroken from `"0"`), V-1 (byte-identical replay over a two-tenant, three-register stream with corrections). That is a multi-register fixture stream, **not** a 500-transaction trading day with voids and X/Z events — those event writers are items 4 and 7 |
| **Verdict** | **Too early to tell** |

## What this is not

- **Not "moved it".** KR2.1's instrument (the authority script over a scripted day's journal, in CI)
  cannot run until items 4 and 7 can produce that day.
- **Not "never instrumented".** The instrument exists and is vendored (`tools/authority/`), and 2b's
  phase harness runs it; only the input stream is missing.

## Flag for `/agent-team:retro`

**[RECURRING ≥2×] candidate — items closing with no key result.** Items **1, 2a, 9 and 2b** all closed
without a prediction to check. For 1, 2a and 9 no strategy existed at all; for 2b the strategy
arrived mid-build. STRATEGY.md now exists, so the pattern should stop here — if the checkout
prototype or item 3 closes without a predicted number, that is the retro finding.
