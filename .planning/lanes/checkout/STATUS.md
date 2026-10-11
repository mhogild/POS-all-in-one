# Lane `checkout` — STATUS

**Item 4 — order entry & checkout.** Branch `lane/checkout` off `main` `ae2360f`. Decision IDs D-400…D-449.

## Now
- 2026-10-11 — resumed after the driver's restart (human's local settings). `main` 66f48b5 merged into `lane/checkout`,
  `-k3a` (5b77ab2), `-k4b` (bb9a46e), `-k6` (42dd08b); it adds only `tests/offline/**` + `CLAUDE.md`, so no re-pass of
  any gate. Decisions D-400…D-430.
- **U-K3a**: READY TO MERGE (below).
- **U-K3b** (finalise/receipt/AC-7): **built**, `lane/checkout-k3b` @ **490fb36** (from U-K3a head; worktree
  `checkout-k3b`; +647/−21). `service.ts` finalise/next/receipt + tests finalise 10, receipt 3, boundary 12 (AC-10 AST +
  transitive scan of src/checkout + apps/till, planted-import cases), session 25; all tests/checkout files, import-boundary
  42, journal lint 12, correction-refusals 32, tsc, lint — per file, `--maxWorkers=1`, PGlite only. Covers AC-1, 2, 3, 5,
  6, 7, 9, 10 + the `saleEventId` = sale eventId nit. Coder calls to rule on in review: `next()` on an open order →
  ORDER_NOT_FINALISED; `receipt()` for another company → `undefined`; finalise checks register tenancy only and reads no
  catalogue data; RECEIPT_MISSING untested; receipt still prints "Kontant (CASH)" (renderer untouched — decide in
  review whether the label should drop the pointer; a renderer change is shared `src/receipt`).
  **Next (after restart): code review → one verifier pass (real PGlite: order → cash/card finalise → receipt; double
  finalise; decline; catalogue change → identical bytes) → READY** (after U-K3a integrates).
- **U-K4b** (tender/locked/receipt UI on fake) @ bb9a46e: fix-pass review **PASS**; real-browser verifier **NOT VERIFIED**
  (gate failure 1/3, R-8). Defect: a double-tap / double-click on "Afslut salg" (80–600 ms, touch and mouse, both
  viewports) lands the 2nd tap on "Næste ordre", which renders where the commit button was (1024: commit y≈650–722,
  next y≈677–749) and takes focus → the locked state, change ("Byttepenge") and receipt are skipped; one sale is used,
  but the cashier never sees the change, and D-403 means it is stored nowhere. Breaks SPEC "change shown" + D-a12.
  Everything else PASSED (cash 53,00/given 60 → change 7,00; card approve/decline, no text inputs; rounding 47,25 →
  47,00 + 0,25, change 3,00; 0,25 → rounding-only receipt; no void wording; axe 0 everywhere; no scroll; no console
  errors; loopback only; default build has no seam).
  **Next (after restart): fix** — ignore activation of "Næste ordre" for ~600–800 ms after it mounts (and/or place it
  away from the commit button's hit area), with a Playwright regression test that double-taps at 80/250/600 ms via
  `touchscreen.tap` and asserts the locked state + change remain; → diff-only review → re-run only the double-tap +
  locked-state smoke steps in a real browser (verifier) → READY.
- **U-K6** (artGroupID/ppu, payload v2, migration 0010, contract 1.16.0): review fixes **landed at `f6ec2bf`**
  (42dd08b..f6ec2bf: `ppu-mismatch` via shared `amount6Micros`, 10^10 factor; `schema-version-mismatch` in replay +
  I-4 read-back; §7.x → **§7.15** (main's last is §7.14); ERD 1.16.0; "numerically equal"; 18-digit cap for qnt/ppu,
  incl. correction qnt). **Tests UNPROVEN beyond `tests/core/payload-v2.test.ts` 11/11 + tsc + lint** — the per-file
  runs did not complete (memory incident). **Next (after restart): per-file runs, `--maxWorkers=1`, one at a time:**
  tests/core/{finalise,events,finalise-ingress,finalise-idempotency,correction,correction-replay,correction-refusals}
  + replay test(s), tests/acceptance/replay.test.ts, tests/db/{migrate,role-separation}.test.ts, then tests/receipt,
  tests/compliance, tests/checkout, tests/catalogue file by file (abort and report any file > 1.5 GB — leak check)
  → diff-only review of 42dd08b..f6ec2bf → verifier → READY, integrates **alone** (§7.15 vs U-K3a's §7.x: see For
  the driver).
- **RESUME ORDER after restart:** (1) U-K4b double-tap fix → diff review → re-run double-tap + locked smoke;
  (2) U-K6 per-file test runs → diff review → verifier; (3) U-K3b review → verifier; (4) then U-K5a signer + dev boot
  (PLAN conditions 1–9, dedicated security review) → U-K5b HTTP (D-421; delete the `__TILL_FIXTURE__` seam; HTTP-retry
  dedup for line_added) → item-4 SUMMARY. Memory: tests per file, `--maxWorkers=1`, one lane test process at a time
  (check pattern `pos-worktrees.checkout-`).

## Done
- **U-K1** pricing + line snapshot (pure) — `lane/checkout-k1` @ d1acfdd → `main` 81f9eba (D-230, PG17-unproven).
- **U-K2** payment port (pure) — `lane/checkout-k2` @ 2061261 → `main` d24d289 (batch-4, D-233, PG17-unproven).
- **U-K4a** till web UI, order entry on the fake — `lane/checkout-k4a` @ 9bc1845 → `main` d24d289 (batch-4; web tests
  run by the driver at integration until CI returns).

## READY TO MERGE
- **U-K3a — checkout order session + pre-finalisation events (S-K1 spike)** · branch `lane/checkout-k3a` @ **5b77ab2**
  (reviewed head 418085a + merge of `main` 66f48b5 = tests/offline + CLAUDE.md only) · planning branch `lane/checkout`
  (D-406, D-411, D-412, D-415, D-422, D-423, D-424, D-427).
  - Files: new `src/checkout/{events,service,index}.ts`, `tests/checkout/{session,spike-prefinal-events}.test.ts`;
    `src/checkout/payment.ts` + its test (D-423: `PaymentError` → `CheckoutError`, deleted outright); **shared:
    `docs/CONTRACT.md` new "§7.x Pre-finalisation event payloads v1" (number at merge; no version bump)**. No migration,
    `src/core`, package or tsconfig change.
  - Review: **PASS** (round PASS-with-fixes → fixes 61eae98 → diff pass PASS; rulings D-427).
  - Verify: **VERIFIED** on PGlite through the real service: started{orderId,saleEventId(UUIDv7)} + line_added (full
    snapshot, 20-option line) with `employee_id` NULL and no employee row created; update/remove not journalled;
    clear → discontinued {count, total} / never-started clear writes nothing; emptied-then-cleared → count 0; caps
    (61st line; 1 008 > 999 journal lines; cap on update) refused with no writes; injected 2nd-transaction failure →
    order unchanged, retry writes one started; TENANT_MISMATCH with no writes; finalise/next/receipt not implemented;
    168-event stream replays byte-identically into an empty store.
  - Tests: tests/checkout 114/114, import-boundary 42/42, journal/lint 12/12, correction-refusals 32/32, db/migrate
    29/29, tsc + lint clean. Full local suite not run (memory). CI: none → **R-4a, PG17-unproven**.

## For the driver
- **Possible leak in an existing test:** `tests/core/correction-refusals.test.ts` (not touched by this lane) peaks at
  ~3.6 GB when run alone with `--maxWorkers=1` (U-K3b coder, 2026-10-11); `tests/core` as a directory reached ~3.5 GB.
  Likely PGlite instances not closed between tests. Worth a look before the machine runs several lanes' suites at once.
- **CONTRACT § collision inside this lane:** U-K3a (READY, "§7.x Pre-finalisation event payloads v1") and U-K6 (in
  progress, its new § provisionally written as §7.15) both add a §7 section. Whichever integrates first takes §7.15;
  the other is renumbered at merge (R-2). Suggested order: U-K3a now, U-K6 later and alone.
- **Web tests (`apps/till/web`) are not in CI** — driver runs them at integration until billing returns (d24d289).
  Proposed CI step when it does: `npm ci --prefix apps/till/web && npm test --prefix apps/till/web` (vitest;
  Playwright stays a local/verifier smoke). Shared `.github/workflows/*` — the driver's call.
- **Lane `saft`:** the till writes `paymentType` pointers `CASH`, `CARD_MANUAL`, `CASH_ROUNDING` and `lineType`
  `article` with no SAF-T code (D-413); the export needs `basics` rows mapping them (12xxx / 05). See PLAN §8.
- **Lane `saft` (from U-K6):** emit `ctLine/artGroupID` + `ppu` from the new `transaction_line` columns and the
  basics type-04 rows `artGroupID` points at; correction lines carry NULL for both (D-430 (8)); re-check D-414's
  inclusive `ppu` reading when emitting.
- **U-K6 will integrate alone** (migration 0010 + contract 1.16.0 as of `main` d24d289; renumber at merge if main moves).
- **Resource incident 2026-10-11 (driver note):** U-K6's `vitest run tests/core` reached ~3.5 GB and the machine fell to
  0.7 GB free; I killed it (free back to ~1.9 GB). Also found: my lane-scoped "is a checkout test running?" check
  missed vitest worker processes (their command lines use forward slashes), so U-K3b's and U-K6's runs overlapped.
  Now: tests per file, `--maxWorkers=1`, check pattern `pos-worktrees.checkout-`. Whether `tests/core` leaks (e.g.
  PGlite instances not closed) is an open question — the coder reports any single file > 1.5 GB.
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
