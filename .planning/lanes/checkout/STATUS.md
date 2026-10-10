# Lane `checkout` — STATUS

**Item 4 — order entry & checkout.** Branch `lane/checkout` off `main` `ae2360f`. Decision IDs D-400…D-449.

## Now
- 2026-10-10 — lane opened. `npm ci` in own worktree (real `node_modules`, no junction — R-10).
- SPEC PASS (223cbc2). PLAN PASS (fix passes 6236697, ba2732f). Decisions D-400…D-421 appended (D-421 = S-1 Q1 YES).
- **U-K1**: READY TO MERGE (below).
- **U-K2** payment port (pure): review PASS-with-fixes (D-424 + nits) — fixes being applied on `lane/checkout-k2`.
- **S-K1 spike + U-K3a** (pre-sale events, order session): coding on `lane/checkout-k3a` (= K1 + K2 merged, e212a78).
- Next: S-K1 spike → U-K3a/U-K3b service, U-K4a/b till UI on fake, U-K5a signer + dev boot, U-K5b HTTP (unblocked by D-421), U-K6 schema.

## Done
- —

## READY TO MERGE
- **U-K1 — pricing + line snapshot (pure)** · branch `lane/checkout-k1` @ **d1acfdd** (base `ae2360f`) · planning
  branch `lane/checkout` (SPEC, PLAN, D-400…D-424) — merge both (R-5/D-212).
  - Files: 7 new under `src/checkout/` + `tests/checkout/` only (types, errors, pricing, ids + 3 test files). No
    shared file, migration, contract or package change.
  - Review: **PASS** (one round PASS-with-fixes → fixes c6477d3..d1acfdd → diff-only pass PASS). Deviations: D-422.
  - Verify: **VERIFIED** — end-to-end on PGlite through the real catalogue till view and real `finaliseSale`:
    8-line order (multi-axis variant, delta/zero-delta/removal options, 50 × 9,99 → ex 39 960), Σ lines = header
    (91050/72840), receipt byte-identical + `verifyStoredReceipt` intact after rename/price/tax-class changes,
    UNKNOWN_VARIANT / INVALID_SELECTION / OPTION_UNAVAILABLE against the real view.
  - Tests: `tests/checkout` 36/36, `tsc` clean, `lint:append-only` clean, import-boundary 42/42, journal lint
    34/34. **Full local suite not run** (memory). CI: none (billing, D-224) → **R-4a, PG17-unproven**.

## For the driver
- —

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
