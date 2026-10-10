# Lane `checkout` — STATUS

**Item 4 — order entry & checkout.** Branch `lane/checkout` off `main` `ae2360f`. Decision IDs D-400…D-449.

## Now
- SPEC PASS (223cbc2). PLAN PASS (6236697, ba2732f). Decisions D-400…D-426. S-1 Q1 answered YES (D-421).
- `main` 81f9eba (contract 1.13.0) merged into `lane/checkout` and the open unit branches.
- **U-K2**: READY TO MERGE (below).
- **U-K4a** till UI order entry (fake): `lane/checkout-k4a` @ 9e9ee8e — review **PASS** (round + fix pass); **verifier
  running** (own real-browser smoke). Deferred to U-K4b's first commit: S4 remainder (edit-while-busy can leave the
  sheet open → duplicate add) + a reduced-motion nit.
- **S-K1 spike: PASS** (pre-final events replay byte-identically; export emits 13999 basics, no refusal; NULL
  employee → existing gap F-7). **U-K3a** order session + events: `lane/checkout-k3a` @ 6574784 — **in review**.
- **U-K4b** tender/locked/receipt UI (fake): coding on `lane/checkout-k4b` (from U-K4a head).
- **U-K6** artGroupID/ppu, payload v2, migration 0009 (shared; integrates alone): coding on `lane/checkout-k6`.
- Next: U-K3b (finalise/receipt) after U-K3a review → U-K5a signer + dev boot → U-K5b HTTP (D-421).

## Done
- **U-K1** pricing + line snapshot (pure) — `lane/checkout-k1` @ d1acfdd, merged to `main` 81f9eba (D-230, PG17-unproven).

## READY TO MERGE
- **U-K2 — PaymentPort: cash with 50-øre round-down, manual card (pure)** · branch `lane/checkout-k2` @ **d07e1dd**
  (U-K2 commits + a merge of `main` 81f9eba) · planning branch `lane/checkout` (D-413, D-423, D-424).
  - Files: `src/checkout/payment.ts`, `tests/checkout/payment.test.ts`, `tests/checkout/payment.typecheck.ts` — new
    only; no shared file, migration, contract or package change. Disjoint from U-K1 on `main`.
  - Review: **PASS** (one round PASS-with-fixes → fix 133aa64 → diff-only pass PASS). One nit deferred to U-K3a (a test
    for the `hasOwn` branch). Note: this head still has U-K2's local `PaymentError`; U-K3a replaces it with
    `CheckoutError` (D-423) — integrate U-K2 first.
  - Verify: **VERIFIED** on PGlite through the real till view + real `finaliseSale` + receipt: 47,25 → CASH 47,00 +
    CASH_ROUNDING 0,25, change 3,00 display-only and found nowhere in any table/payload/receipt; exact 42,00 → one
    leg; 0,49 → only the rounding leg, no "Kontant"; underpayment refused with no writes; manual card approved
    (unrounded, no reference) and declined (no writes, no number consumed); smuggled `pan`/extra keys refused
    without echoing values.
  - Tests: `tests/checkout` 82/82 (with U-K1's), `tsc` clean, `lint:append-only` clean. **Full local suite not run**
    (memory). CI: none (billing) → **R-4a, PG17-unproven**.

## For the driver
- **Web tests are not in CI.** `apps/till/web` is its own package (D-416); CI runs only the root suite. Proposed CI step
  (when billing returns): `npm ci --prefix apps/till/web && npm test --prefix apps/till/web` (vitest; Playwright stays
  a local/verifier smoke). Shared `.github/workflows/*` — the driver's call.
- **Lane `saft`:** the till writes `paymentType` pointers `CASH`, `CARD_MANUAL`, `CASH_ROUNDING` and `lineType`
  `article` with no SAF-T code (D-413); the export needs `basics` rows mapping them (12xxx / 05). See PLAN §8.
- Process note: for ~35 min three checkout coders waited on a machine-wide "any vitest running?" check I wrote, which
  matched other lanes' runs; now scoped to `pos-worktrees\checkout-*`. If other lanes copy the one-process rule, scope
  it the same way.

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
