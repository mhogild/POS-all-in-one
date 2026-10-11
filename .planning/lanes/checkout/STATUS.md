# Lane `checkout` — STATUS

**Item 4 — order entry & checkout.** Branch `lane/checkout` off `main` `ae2360f`. Decision IDs D-400…D-449.

## Now
- `main` d24d289 (batch-4: U-K2 + U-K4a merged) merged into `lane/checkout`, `-k3a`, `-k4b`. Decisions D-400…D-429.
- **2026-10-10 ~14:30–15:00: two coders (U-K3a, U-K6) were killed by an account rate limit (HTTP 429, "session
  limit"); both had committed. Resumed after the reset.**
- **U-K3a** order session + events: review fixes (D-427) at 61eae98, head 418085a (114/114 tests/checkout, tsc, lint)
  — diff-only review pass running. Then the same coder builds **U-K3b** (finalise/receipt).
- **U-K4b** tender/locked/receipt UI (fake): `lane/checkout-k4b` @ fb6fbe8 — review PASS-with-fixes (D-429) — fixes
  being applied. Carries the deferred U-K4a S4 remainder (e7722f5, confirmed closed by review). F8 widened (D-428).
- **U-K6** artGroupID/ppu, payload v2 (shared; integrates alone): `lane/checkout-k6` @ ca7a34f — conflicts with main
  (staff took migration 0009 + contract 1.15.0) → coder renumbering to **0010 / 1.16.0**.
- Next: U-K3b → U-K5a signer + dev boot → U-K5b HTTP (D-421).

## Done
- **U-K1** pricing + line snapshot (pure) — `lane/checkout-k1` @ d1acfdd → `main` 81f9eba (D-230, PG17-unproven).
- **U-K2** payment port (pure) — `lane/checkout-k2` @ 2061261 → `main` d24d289 (batch-4, D-233, PG17-unproven).
- **U-K4a** till web UI, order entry on the fake — `lane/checkout-k4a` @ 9bc1845 → `main` d24d289 (batch-4; web tests
  run by the driver at integration until CI returns).

## READY TO MERGE
- —

## For the driver
- **Web tests (`apps/till/web`) are not in CI** — driver runs them at integration until billing returns (d24d289).
  Proposed CI step when it does: `npm ci --prefix apps/till/web && npm test --prefix apps/till/web` (vitest;
  Playwright stays a local/verifier smoke). Shared `.github/workflows/*` — the driver's call.
- **Lane `saft`:** the till writes `paymentType` pointers `CASH`, `CARD_MANUAL`, `CASH_ROUNDING` and `lineType`
  `article` with no SAF-T code (D-413); the export needs `basics` rows mapping them (12xxx / 05). See PLAN §8.
- **U-K6 will integrate alone** (migration 0010 + contract 1.16.0 as of `main` d24d289; renumber at merge if main moves).
- Process note: for ~35 min three checkout coders waited on a machine-wide "any vitest running?" check I wrote, which
  matched other lanes' runs; now scoped to `pos-worktrees\checkout-*`. If other lanes copy the one-process rule,
  scope it the same way.

## BLOCKED — needs human

### ~~S-1 · Q1~~ — ANSWERED YES (human, 2026-10-10, via driver) → D-421
Till local server may record sales under S-1-A conditions (127.0.0.1 hard-coded, origin guard, strict headers,
no correction/refund/void/discount routes, in-memory DB, throwaway in-memory dev key, never deploy/tunnel) until
item 5 adds authentication. Any widening is a new question. Full question text: PLAN §4.

**On the advisor/human list (interims stand, nothing in the lane waits):**

### S-5 · Q2 — cash rounding: is rounding down only enough, and what VAT does a round-up carry?
- **What we do now:** a cash total is rounded **down** to the nearest 50 øre; the forgiven øre are recorded as a
  separate "rounding" tender (CONTRACT §7.8). Card is never rounded. This needs no VAT reading and always favours
  the customer (D-402).
- **The question:** does Danish practice require *symmetric* rounding (also up), and if so, what VAT treatment does
  a round-up line carry? CONTRACT §7.8 left this to item 4 "with a source" — we have no recorded source.
- **If our interim is wrong:** the café gives away up to 49 øre on some cash sales; no customer is overcharged.
- **Recommendation:** keep round-down until a Danish advisor answers; it is additive to change later.
- **Meanwhile:** nothing waits on it.

### S-5 · Q3 — must a cash receipt (kassebon) show the seller's address?
- **What we do now:** the receipt prints seller name + CVR, under the FIELD-CONTRACT relaxation that a kassebon
  may show "either the name or the CVR" (D-420). The address exists in the master data (`0006`) but only as a
  current row outside the signed sale, so printing it reproducibly needs a snapshot into the sale.
- **The question:** does that relaxation also relieve the address, or must every kassebon carry it?
- **If our interim is wrong:** receipts lack a mandatory field; fix = snapshot the address onto the sale (a payload
  change) from that point on — earlier receipts cannot gain it.
- **Recommendation:** ask the advisor alongside U15. **Meanwhile:** nothing waits on it.

### S-5 · Q4 — does bogføringsloven § 64 nr. 1 ("every action") reach line edits before a sale is finalised?
- **What we do now:** we journal sale started, line added and sale discontinued (J-01's recorded reading,
  D-406). Changing a quantity or removing a line before payment is not journalled as its own event.
- **If our interim is wrong:** pre-payment edit history from before the answer cannot be recovered; fix = a new
  event type (a migration).
- **Recommendation:** ask the advisor alongside U15. **Meanwhile:** nothing waits on it.

### S-3 · Q5 — KR1.1/KR1.2 need real-barista sessions (yours)
- Built-till rounds with real baristas, plus the unrun prototype round (UQ-1/UQ-2). Must run on a disposable,
  non-production dataset only (sales are recorded with `trainingId = false`). Nothing in the lane waits on it;
  the KRs stay "built, unmeasured" until then.
