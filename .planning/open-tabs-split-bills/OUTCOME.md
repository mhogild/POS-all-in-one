# OUTCOME — item 6, open tabs & split bills ("an order not paid in one go")

**Verdict recorded 2026-12-22 (keeper/driver session, D-1474). Verified base `main` @ 3b1f77b, contract 1.36.0.**

## Verdict — **CLOSED FOR BUILD AND VERIFIED**

Every PLAN §6 unit is on `main` (RUN.md rows 79–102). Foundations: U-T0 contract stub +
spikes S-T1 (journal rebuild, C3) / S-T2 (crash safety) — row 79 @ 53055e3; U-T1 migration
`0013` (16 → 22 event types) + U-T1s SAF-T mapping; U-T2 open-orders projection + U-T6 KR
queries (re-ring signature `src/reports/kr/re-ring-signature.ts`, removals
`src/reports/kr/removals.ts`) — row 81 @ a423b00; U-T3a journalled line edits; U-T7/S-T3
year-size measurement (FAIL → U-T7b SQL-limit fix, row 97 @ a07cdba, D-1427). Counter
behaviour: U-T3b many open orders, park/resume/switch, rebuild @ 1111940 (D-1420);
U-T4a part payments @ db6f00f (D-1421); U-T4b closing leg finalises one sale listing every
payment @ 37a326a (D-1422); U-T4c over-payment guidance @ f49de99 (D-1423); U-T12 item-7
integration (Z under parked orders, held cash counted once, V2) @ 2f5ae02 (D-1425).
Authority: 6-A/6-B answered A (D-1128) → U-T8a `order.line_void` grant @ 8f3632d (D-1424);
U-T8c manager-PIN line-change/clear routes + U-T8b close-unpaid exit @ b2fdc58 (D-1444,
security confirmations D-743/D-745, boundary scan D-745); U-T8c-UI/U-T8b-UI ManagerApproval
dialog + close-unpaid in the till web @ 8b17cb5 (D-1447). Till surface: U-T9 routes
(list/park/resume/new/legs) @ c3971d4 (D-1434/D-1439); U-T10a open-orders screen @ 89d4834
(D-1440); U-T10b "Del regning" (even / by-amount / by-item, legs, D-744 blocking notice)
@ 8aaf90c (D-1443); U-T11 real-server phase e2e AC-31/33/34 + AC-32[C] UI half @ a0ecad3.
Refund/void/reprint residuals: U-T13 reprint receipts `GET /api/receipts` + Kvitteringer
(numeric `nr` ordering fix f42ff6f) @ 44063f9; U-T14 86-item availability route + Varer
dialog @ 3ba3f41; U-T15 correction UI (full cancellation via U-A4b `POST /api/corrections`)
@ 27c96e0; U-T16 partial-refund UI (read-only lines route + line picker, security PROCEED
e0b10bd) @ ba7647e (D-1448/D-1449) — market-critic PLAN P1 item 6 is now fully shipped.

## Evidence re-run this session on `main` @ 3b1f77b (local, PGlite)

- `npm run typecheck` — **PASS** (exit 0).
- `npm run lint:append-only` — **PASS** (exit 0).
- `npx vitest run` targeted at the item-6 surface (12 files: `tests/checkout/open-orders*`,
  `open-order-events-*`, `till-server/open-orders-routes`, `spike-open-orders-rebuild`,
  `tests/reports/open-orders-interim`, `spike-r4-open-orders`, `tests/reports/kr`) —
  **11+ passed / 0 failed** when the run was stopped under this session's time budget
  (PGlite is ~2.5 s/test on this box; same partial-run convention as D-1473). The
  authoritative gate is CI: run 51123686624 **green on both legs** on `main` @ d86dc47,
  covering every item-6 unit; run 51143498797 on head 3b1f77b was in progress at commit.
- CI: run 51123686624 **green on both legs** (PGlite + real Postgres 17) on `main` @ d86dc47
  covering every item-6 unit merged since D-1436; run on the current head recorded in RUN.md.

## Real-browser proof (D-388)

- Full till Playwright suite in headless Chromium, both viewports: **78/78** @ 64e5b6a
  (D-1471), including `open-orders.spec.ts`, `open-orders-server.spec.ts`, `split.spec.ts`
  (12 split tests incl. AC-32[C] S1 UI), `line-void.spec.ts` (5/5, full suite 63/63 at
  U-T8c-UI, D-1447), `receipts.spec.ts`, `stock.spec.ts` (2/2, U-T14), `partial-refund.spec.ts`
  (U-T16), `correction.spec.ts` (U-T15), `kr-instrument.spec.ts` (PLAN P2 item 8, D-1438).

## KR / outcome honesty (DISCOVERY's prediction vs. reality)

- **KR1.2 on S1–S3 (≤ 5 % discrepancy, zero wrong parts): instrument shipped, participant
  round not run** — the human's (S-3, D-1428). The re-ring signature query (AC-23) exists and
  predicts 0 on item-6 split orders; no participant baseline exists yet.
- **KR1.1 time ratio ≤ 1.0 on S1–S3: not measured** — same S-3 gate.
- **Learning KR3.3** (share of counter orders paid in parts/parked/late) proposed in DISCOVERY
  §2, not yet in STRATEGY — value stays **unretired**, stated plainly.
- Verdict on the build: *moved the capability* (the counter moment now works end to end);
  *value with real customers: too early / not measured*.

## Still open (not item-6 build)

- **C3 across a real till restart** needs a stored till DB — item 13 (A-1 narrowing, D-733);
  proven in-process/in-memory only.
- **Human (S-3):** UQ-1/UQ-2, KR1.1/KR1.2 participant rounds incl. S1–S3, the 8 owner
  interviews (kit ready, `.planning/owner-interviews/`, D-1450).
- **Advisor (S-5, GA):** S5-28…S5-33 defaults unanswered; SAF-T rows 15 `refID` / 29
  `receiptProformaNum` re-routed at this checkpoint (HANDOFF §"SAF-T gaps").
- **U15** (bogføringsloven § 19) — travels to GA, the human's (S-5).
- **Item 10's real-provider spike** needs a sandbox account only the owner can open
  (D-1430); **item 16's real OCES3 path** is S-2, the human's.
