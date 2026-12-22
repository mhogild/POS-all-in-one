# PRICING — draft for market-critic PLAN P2 item 10 (covers A2)

**Written:** 2026-12-22 · **Status:** DECIDED BY THE OWNER 2026-12-22 (D-1464): no paid pricing until the product has been tested a lot more — 0 kr for everything until the owner-interview (P2 item 9) and KR1.1/KR1.2 barista rounds have run; the pick is then revisited. Options A/B/C below stay as benchmarked reference only.

Benchmarks searched 2026-12-22 (public price pages / comparisons; treat as directional, re-check at decision time):

## 1. What the Danish market charges today

| Provider | Model | Per transaction | Monthly | Hardware | Source (2026-12-22) |
|---|---|---|---|---|---|
| **Zettle (PayPal POS)** | pay-as-you-go | 1,95 % (EØS-kort) | 0 kr | Reader fra 199 kr (1.), 599 kr ekstra; Store Kit fra 3.899 kr | zettle.com/dk/priser, kortlogo.dk |
| **SumUp** | pay-as-you-go | 0,89 % (alle kort) | 0 kr | terminal-leje inkl./køb | help.sumup.com/da-DK, sumup.com/da-dk |
| **MobilePay Erhverv** | pay-as-you-go | 0,99 % | 0 kr | 0 kr (egen telefon) | denmarkguide.dk, clientflow.nu |
| **Nets (terminal + indløsning)** | lease + acquiring | Dankort max 0,46 %; Visa/MC fra 0,99 % (+ evt. 0,50 kr fast); "Alt-i-én" fast 1 % alle kort | terminal fra 99 kr/md + abonn. 0–199 kr/md | leje | netsdenmark.shop, payments.nets.eu |
| **Sitoo (cloud POS)** | subscription | inkl. i abonnement | fra ca. 200 USD/md ≈ **1.400 kr/md** | ofte leje/inkl. | getapp.com, capterra.com |

**Pattern:** the market splits into *pay-per-transaction* (0,89–1,95 %, no fixed cost — wins at low
volume) and *subscription POS* (Sitoo ≈ 1.400 kr/md — wins at high volume, and is what a
compliance-heavy café actually pays for today). Nets sits in between: 99–299 kr/md fixed **plus**
per-transaction acquiring.

**Our position:** POS-all-in-one is self-hosted, Danish-compliance-native (SAF-T export, journal
signing) and takes **no** acquiring margin — card payments go through the café's own provider
(Zettle/SumUp/Nets/MobilePay), so our pricing is purely for the software.

## 2. Proposed price points (2–3, as PLAN requires)

| | Option A — Free core, paid compliance | **Option B — Free core + 99 kr/md Pro (recommended)** | Option C — One-time license |
|---|---|---|---|
| Price | 0 kr core · 149 kr/md Compliance+ | **0 kr core · 99 kr/md Pro** | 1.499 kr once · 49 kr/md updates/support |
| What's in the paid tier | SAF-T auto-export + OCES3 signing help, backup, updates | same, priced below every subscription competitor | everything, forever |
| Year-1 cost at 1 café | 0 or 1.788 kr | 0 or **1.188 kr** | 1.499 + 588 = 2.087 kr |
| vs Sitoo (~16.800 kr/år) | 10× cheaper | 14× cheaper | 8× cheaper |
| vs Zettle/SumUp at 100.000 kr/md card sales | 0 % either way (we never take a cut) — tie, decided by compliance | same | same |
| Risk | two tiers to support; free tier may suffice | 99 kr/md is a real commitment for a 1-person café; may read as "yet another subscription" | no recurring revenue; updates goodwill only |
| Adoption read | fastest possible; compliance sells itself later | clear upgrade path, price anchored just under Nets' cheapest lease (99 kr/md) | simplest to explain, no subscription fatigue |

## 3. Recommendation

**Option B (0 kr core + 99 kr/md Pro).** Rationale:
1. Undercuts every subscription competitor by >10× while keeping a recurring line for the day
   GA matters (STRATEGY cut the revenue KR for M1 — this keeps it honest for M2).
2. Anchors against Nets' 99 kr/md terminal lease — the number a Danish café owner already knows.
3. Free core maximizes the adoption the owner-interview round (P2 item 9) is measuring; Pro
   monetizes exactly the compliance work (item 16 SAF-T, signing) that free competitors lack.
4. No per-transaction cut, ever — that is the differentiator vs Zettle/SumUp and costs us nothing
   because acquiring is the café's own provider's business (payment-terminal SPIKE, D-1400).

**Not chosen:** A (149 kr Compliance+ prices the compliance tier above the anchor, scares the
price-sensitive segment the interviews target); C (one-time kills the recurring line and invites
"buy once, never update" — bad for a compliance product).

## 4. What the owner decided (2026-12-22, D-1464)

**Free for now: nothing is charged until the product has been tested a lot more.** The question was
asked in OPEN-ASKS.md (team recommendation: B); the owner answered in the Agent Lobby that they will
not pay for anything before much more testing, so no option A/B/C is activated. Revisit the pick
after the testing rounds (owner interviews, KR1.1/KR1.2 with real baristas) have actually run —
until then the whole product is 0 kr. Nothing in the product build depends on this until Milestone 2
(STRATEGY §revenue KR stays cut).
