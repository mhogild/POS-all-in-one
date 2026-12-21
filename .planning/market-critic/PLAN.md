# PLAN — fixes from market-critic REVIEW.md (2026-12-19)

Ordered by "shortest path to sellable". Findings cross-referenced to REVIEW.md.
Existing roadmap items are reused, not duplicated. Human-gated items are marked.

## P0 — unblock (this week)

| # | Action | Covers | Owner | Human needed? |
|---|---|---|---|---|
| 1 | Answer the 6 open asks (S-1/S-2 security, U-A4b, decision letters) via supervisor channel | A5 | human | **YES — S-1/S-2** |
| 2 | Run till Playwright e2e + PG17 leg (billing permitting); record verdict — **unit leg DONE: 77/77 vitest pass, typecheck green (214bec0).** **DONE 2026-12-19 @ 879dc97: CI green on PGlite and Postgres 17 (run 50527737010); till Playwright suite 33/33, headless Chromium, run locally (D-1402)** | S5 | verifier | no |
| 3 | Finish item 16 SAF-T writer (basics/periods/vatCodeDetails/addresses) + dev OCES3 signing path — **DONE 2026-12-19: lane saft2 units 1–5 (basics/address/periods-vat/employees/harness) merged rows 83–87, lane exit D-1286, lane records integrated to main @ f11fab3; residual gaps are exactly the human/advisor set (SOFTWARE_COMPANY_NAME, PAYMENT_PREDEFINED, FISCAL_YEAR/PERIODS when unseeded); real OCES3 path stays S-2 human** | S3 | coder lanes (rows 85–87 pattern) | no (dev-cert path done; real cert = S-2) |

## P1 — make the differentiator real (next)

| # | Action | Covers | Notes |
|---|---|---|---|
| 4 | Payment provider spike (Stripe Terminal vs Nets/Verifone vs MobilePay), end-to-end, behind payment port | S2, C2 | own risk-retiring milestone per C2 — **PARTLY DONE 2026-12-19 @ c9daaff: providers compared (Stripe Terminal first, Vibrant runner-up, D-1400) and the till-side crash and double-charge rules proven on our own simulator (`.planning/payment-terminal/SPIKE.md`). NOT end-to-end: no real provider called; the owner decided 2026-12-20 that live card work waits (D-1430); that half needs a sandbox account only the owner can open** |
| 5 | Catalogue variants (size×colour SKU) — unblocks retail ambition | S4, A3 | D-89 requirement — **DONE 2026-12-19 @ 8274f69 (unit fe79eac): the size×colour grid was already built in item 3 (REVIEW S4 was wrong); added the shop's own SKU per variant (migration `0016`) and a test selling one combination through `finaliseSale` (D-1410). Finding a variant by SKU or barcode at the till is not built; the scanner is item 12** |
| 6 | Till UX gaps: park/resume = item 6 (in flight), reprint receipt, 86-item, refund/void UI | S1 | items 6/8 own parts — **IN PROGRESS: U-T3b DONE 2026-12-19 @ 1111940: the till's core can hold many open orders, park, resume and switch, and rebuild them from the journal (D-1420). U-T4a DONE 2026-12-20 @ db6f00f: a part payment can be taken on an open order and is journalled before the next one (D-1421). U-T4b DONE 2026-12-20 @ 37a326a: the last payment closes the order as one sale that lists every payment (D-1422). No route or screen yet. U-T4c DONE 2026-12-20 @ f49de99: if staff take money for an order that is already sold, the till says what to do about it until the next order (D-1423). U-T8a DONE 2026-12-20 @ 8f3632d: the service accepts a manager's PIN for lowering or removing a colleague's line, and the removals report is corrected (D-1424). U-T12 DONE 2026-12-20 @ 2f5ae02: a Z runs while orders are parked; only an un-parked order with lines refuses it, and held cash at closes is counted once across periods (D-1425). U-T7b DONE 2026-12-20 @ a07cdba (row 97): open-orders read and re-ring report meet their year-size limits in SQL, no migration (D-1427). U-T9 DONE 2026-12-21 @ c3971d4 (row 98): the till's local server can list, park, resume and start orders and take part payments, and paying or clearing names the order on screen, so a late request cannot charge another customer's order (D-1434, D-1439); the route-table pin was fixed at 2637d59 after a red CI, then green on both legs (run 50713200095 unit, 50719947023 integrate). U-T10a DONE 2026-12-21 @ 89d4834 (row 99): the till web shows the open-orders screen (list, park, resume, new order) behind the capability gate, with Danish strings, L-7 header labels and the parker's name; review fixes for hooks order and parkedByName landed in the same unit (D-1440). U-T10b DONE 2026-12-21 @ 8aaf90c (row 100): the till web "Del regning" screen (even/by-amount/by-item UI, leg payments, the D-744 blocking notice) is proven in a real browser — the full till e2e suite is 50/50 in headless Chromium incl. 12 split tests; driver fixed the dialog-overlay CSS and e2e test isolation first (D-1443). Next: U-T11 (server e2e), then U-T8c/U-T8b. Reprint, 86-item and refund/void UI not started** |
| 7 | Real till build on Pages — **DONE 214bec0: /preview/till/ (fake-data mode, interactive), proto kept at /preview/app/** | S6 | docs/preview/till/ |

## P2 — prove value with the market (the actual kill-risk)

| # | Action | Covers | Human needed? |
|---|---|---|---|
| 8 | KR instrument: queue-speed + accuracy measurement on the till (O1), shipped in-product or as e2e timing — **DONE 2026-12-20 @ 4f570f2 (lane head 632975f, D-1438): Playwright e2e timing harness `apps/till/web/e2e/kr-instrument.spec.ts` runs 10 scripted counter orders against the real till server, measures first-tap → tender-confirmed and diffs every receipt; two consecutive green full-suite runs (36/36), median 645/656 ms, p90 723/674 ms, 0% discrepancy, 0 wrong tender; baseline in `.planning/kr-instrument/README.md`; CI green on both legs (run 50686368502 lane, integrate head 4f570f2). KR1.1 participant-baseline ratio stays the human's (S-3, D-1428)** | A6, S7 | no |
| 9 | 5 café + 3 retail owner interviews (screener/script/consent prepared by team) | A1, A3, O3 | **Owner decided 2026-12-20 (D-1428): the team prepares the screener, script and consent text and builds on heuristic findings meanwhile. OPEN: the kit is not written yet. The team contacts nobody (S-3)** |
| 10 | Pricing model: 2–3 price points benchmarked vs Zettle/SumUp/Sitoo; pick one | A2 | team drafts, human decides |

## Out of scope here (already roadmap-owned)

Item 6 open tabs/split bills, item 7 day-end/Z, item 8 kitchen routing, offline-first (C3 later milestone) — tracked on ROADMAP.md, not duplicated.
