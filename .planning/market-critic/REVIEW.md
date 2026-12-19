# REVIEW — product vs market needs (market-critic run, 2026-12-19)

Evidence: PROJECT.md, .planning/STRATEGY.md, ROADMAP.md, BACKLOG.md, apps/, docs/, tests/,
GitHub issues #1–#5. Market frame: Danish SMB POS (hypothesis, no customer contact yet — STRATEGY §0).

## 1. Abstract critics — vision, segment, strategy

| # | Finding | Severity | Evidence |
|---|---|---|---|
| A1 | **Zero customer contact in ~4 months.** Every claim about baristas/owners is a hypothesis; O3 (value risk) is the one most likely to kill the product and is untouched. Recruiting real users is S-3 — human-owned. | blocker (strategic) | STRATEGY.md §0 |
| A2 | **No business model.** No price, no channel, no cost-to-serve → no revenue KR can be truthful. A compliance-first till needs a price point vs Zettle/SumUp (free hw, per-tx fee) and Sitoo/Vend (~300–800 kr/loc/mo). | blocker (viability) | PROJECT.md (no pricing), STRATEGY §2 cut list |
| A3 | **Founder's retail ambition (D-89) vs café-first data.** Clothing retail needs variant SKUs (size×colour); catalogue must not foreclose. Unverified which segment leads — needs shop-owner evidence, not habit. | high | PROJECT.md §2 note, D-89 |
| A4 | **Differentiator is compliance + offline + fixed price — but only the compliance half is real so far.** Offline is a later milestone (C3), price doesn't exist (A2). Until then the product competes as "correct but incomplete" (C2 admits this). | high | PROJECT.md C2/C3 |
| A5 | **6 decisions waiting on the human** (incl. S-1/S-2 security asks, U-A4b) — the pipeline is partly stalled on the owner, not the team. | high | STATUS-now.md "open asks" |
| A6 | **No KR instrument shipped** — nothing measures whether the till is actually fast/accurate in a queue (O1). | high | staff-authority SUMMARY, item 5 "no KR instrument" |

## 2. Specific critics — pages, routes, functions

| # | Finding | Severity | Evidence |
|---|---|---|---|
| S1 | **Till web has 5 screens only**: sign-in tiles, PinPad, till view (Basket/Sheet/Final), DayEnd, ReportView. Missing for a real café: park/resume & open tabs (item 6, in flight), reprint receipt, 86-item, order search/history, refund/void UI (manager gate exists in core; check UI), kitchen routing (item 8). | blocker for M1 | apps/till/web/src/ui/ |
| S2 | **Server routes**: 13 routes incl. correction.ts, day-end.ts, z-download.ts — but no card/MobilePay tender route (payment port only: cash + manual card). A real till needs a provider spike (Stripe Terminal / Nets / MobilePay) before GA. | blocker for GA | PROJECT.md C2; apps/till/server/routes/ |
| S3 | **SAF-T export fails the authority value check** (`NO_RELATION_TO_BASICS_FOUND` / `WRONG_PREDEFINED_BASIC_USED`) until item 16 emits basics/periods/vatCodeDetails + address fields. GA blocker. Real OCES3 VOCES path unproven (dev cert only). | blocker (GA) | ROADMAP item 16, docs/SAFT-SUFFICIENCY.md |
| S4 | **Admin surface**: catalogue-admin exists (products, categories, VAT class) but no variant support (size×colour) — blocks the retail ambition (A3). | high | apps/catalogue-admin/, D-89 |
| S5 | **Unproven at real scale**: PG17 never run (billing outage, D-224), till Playwright e2e never run, browser proof = 2 headless smokes. | high | ROADMAP items 4/5 "not done in outcome terms" |
| S6 | **Preview is static-only for the real till**; the interactive preview serves the throwaway checkout-proto, not apps/till. The till itself has no public/live demo. | medium | apps/checkout-proto README ("throwaway"), Pages deploy 975dd5c |
| S7 | **No analytics/instrumentation anywhere** — no way to measure O1 (queue speed) or KR1.1/KR1.2. | high | A6 |
| S8 | Danish copy exists (copy.ts, text-da tests) — good; but no English fallback strategy if retail/export expands. | low | apps/till/web/src/copy.ts |

## 3. Verdict — will it satisfy the market today?

Not yet sellable, honestly: the audit spine is genuinely strong (signed, chained,
validator-passing signatures), but the product a café would buy on Monday — card/MobilePay
payment, offline resilience, finished SAF-T export, proven-on-PG17 till with e2e — is
exactly the unfinished part. Shortest path to sellable: unblock the human decisions (A5),
land item 16 + OCES3, run the missing e2e/PG17 legs, put the *real till* (not the proto) in
the preview, instrument O1, and get 5 real café owners in front of it (human S-3).
