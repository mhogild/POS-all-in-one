# Lane `checkout` — STATUS

**Item 4 — order entry & checkout.** Branch `lane/checkout` off `main` `ae2360f`. Decision IDs D-400…D-449.

## Now — RESUME HERE (session restart requested by the driver, 2026-10-11)
`main` d24d289 is merged into `lane/checkout`, `-k3a`, `-k4b`, `-k6`. Decisions D-400…D-430. Per-unit state and the
exact next step:

1. **U-K3a** (order session + pre-final events, `lane/checkout-k3a` @ **418085a**, worktree `checkout-k3a`):
   review **PASS** (round PASS-with-fixes → fixes 61eae98 → diff pass PASS; rulings D-427). Tests 114/114
   tests/checkout, tsc, lint. **Next: one verifier pass** (real PGlite smoke: build an order through the service,
   check sale.started{orderId,saleEventId}/line_added/discontinued rows, caps, partial-failure, clear semantics, no
   fixture employee) → then READY TO MERGE. Integrates after U-K2 (already on main). Touches docs/CONTRACT.md (§7.x
   placeholder → number at merge).
2. **U-K3b** (finalise/receipt/boundary scan/AC-7, PLAN §3): **not started.** Build from U-K3a's head in a new
   worktree `checkout-k3b`. Carry: review nit — assert `sale.started.saleEventId` equals the finalised sale's
   `eventId`; D-422 caps; tender pointers render as "Kontant (CASH)" on the receipt (existing renderer) — decide
   whether the label should drop the pointer.
3. **U-K4b** (tender/locked/receipt UI on the fake, `lane/checkout-k4b`, worktree `checkout-k4b`): review
   PASS-with-fixes (D-428, D-429); **fixes 1,3–9 were being applied by the coder at restart time — check
   `git log origin/lane/checkout-k4b` for a fix commit after fb6fbe8.** If present: diff-only review of it, then one
   real-browser verifier pass (D-388) → READY. If absent: re-send the fixes (list in D-429 + this review: TEST-FIXTURE
   clerk; seam gated by `VITE_TILL_TEST_SEAM`; focus to "Næste ordre" on lock and to first tile after; one persistent
   live region announcing lock + change; "Kort afvist" honours `blocked`; comment display-only re-sum; heading
   "SIGNATUR"; header note on missing Trans-id/transType rows).
4. **U-K6** (artGroupID/ppu, payload v2, migration **0010**, contract **1.16.0**; `lane/checkout-k6` @ **33bd18e**,
   worktree `checkout-k6`): review PASS-with-fixes (D-430). **Next: send fixes** — (1) `ppu-mismatch` in
   `acceptRecordedLine` (bigint micros, require qnt when ppu set, CONTRACT + test); (2) `schema-version-mismatch` in
   replay `prepare` + I-4 read-back + test; (4) stale pins: ERD 0010 note "1.15.0"→"1.16.0", CONTRACT :313/:1054/:1569
   "§7.x"→**§7.15**; nits: ppu wording "numerically equal" (or require 6 decimals at ingress), cap integer part at 18
   digits for ppu and qnt. Then diff-only review → verifier (v1/v2 replay + a real sale's ppu/artGroupID rows) →
   READY, integrates **alone**.
5. Then: U-K5a (signer + dev boot; PLAN conditions 1–9; dedicated security review) → U-K5b (HTTP, D-421; also delete
   the `__TILL_FIXTURE__` seam; HTTP-retry dedup for line_added) → item-4 SUMMARY.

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
- **Lane `saft` (from U-K6):** emit `ctLine/artGroupID` + `ppu` from the new `transaction_line` columns and the
  basics type-04 rows `artGroupID` points at; correction lines carry NULL for both (D-430 (8)); re-check D-414's
  inclusive `ppu` reading when emitting.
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
