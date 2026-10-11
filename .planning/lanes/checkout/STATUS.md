# Lane `checkout` — STATUS

**Item 4 — order entry & checkout.** Branch `lane/checkout` off `main` `ae2360f`. Decision IDs D-400…D-449.

## Now
- `main` 17ac581 (batch-6) in `lane/checkout` and every open unit branch. Decisions D-400…D-433.
- **U-K3b** (finalise/next/receipt) @ `2eac18c`: review **PASS** (round PASS-with-fixes → fixes → logic re-review PASS;
  D-431, D-434) → **verifier running**. U-K5b brief must include D-434 (B): RECEIPT_MISSING / ORDER_LOCKED-on-finalise /
  FINALISE_REFUSED-after-tender → "registreret, kvittering ikke tilgængelig, tryk Næste ordre", change carried from tender.
- **U-K5a** (signer adapter + dev boot): coding on `lane/checkout-k5a` (from U-K3b 2eac18c); PLAN stop conditions 1–9
  are acceptance tests; dedicated security review after.
- **U-K6** @ `33c90e0` (renumbered **§7.16 / contract 1.17.0**, batch-6 merged, migration stays 0010): passes in
  ~45 files (checkout, export ×17, receipt, compliance, acceptance/replay, db/migrate, role-separation, part of core),
  **10 core files unproven** (killed by my too-low 1.5 GB cap) — re-running under D-433 (3 GB cap, ≥ 3.5 GB free).
  Then diff review of 42dd08b..33c90e0 → verifier → READY (integrates alone).
- **U-K4b**: READY TO MERGE (below). Deferred polish (→ U-K5b): during the 700 ms guard "Næste ordre" uses the generic
  aria-disabled grey (~1.4:1, WCAG-exempt for inactive controls) — give the guard its own reduced-emphasis primary style.
- **U-K3b**: review PASS-with-fixes (D-431) → fixes in progress (RECEIPT_MISSING locks; replay total check;
  version-aware reprint; transitive name scan) → diff review → verifier.
- **U-K6**: merging batch-6, renumbering to §7.16 / 1.17.0, then per-file test runs.
- **U-K3a**: merged to `main` (batch-6, its section = CONTRACT **§7.15**, contract 1.16.0).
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
  (2) U-K6: merge `origin/main` (once batch-6 is pushed), renumber its section **§7.15 → §7.16** and its contract bump **1.16.0 → 1.17.0** (U-K3a took both at batch-6), migration stays 0010 unless main took it; then per-file test runs → diff review → verifier; (3) U-K3b review → verifier; (4) then U-K5a signer + dev boot
  (PLAN conditions 1–9, dedicated security review) → U-K5b HTTP (D-421; delete the `__TILL_FIXTURE__` seam; HTTP-retry
  dedup for line_added) → item-4 SUMMARY. Memory: tests per file, `--maxWorkers=1`, one lane test process at a time
  (check pattern `pos-worktrees.checkout-`).

## Done
- **U-K3a** order session + pre-final events — `lane/checkout-k3a` @ 5b77ab2 → `main` 17ac581 (batch-6, D-236; CONTRACT §7.15; PG17-unproven).
- **U-K1** pricing + line snapshot (pure) — `lane/checkout-k1` @ d1acfdd → `main` 81f9eba (D-230, PG17-unproven).
- **U-K2** payment port (pure) — `lane/checkout-k2` @ 2061261 → `main` d24d289 (batch-4, D-233, PG17-unproven).
- **U-K4a** till web UI, order entry on the fake — `lane/checkout-k4a` @ 9bc1845 → `main` d24d289 (batch-4; web tests
  run by the driver at integration until CI returns).

## READY TO MERGE
- **U-K4b — till web UI: tender panel, locked state, receipt, on the in-browser fake** · branch `lane/checkout-k4b` @
  **edb55e4** (U-K4a base + U-K2 + fixes + merges of `main` up to 17ac581) · planning branch `lane/checkout` (D-424,
  D-425, D-428, D-429, D-432).
  - Files: `apps/till/**` only (new Tender.tsx, Final.tsx, api/receipt.ts; fake finalise/next/receipt on the real U-K2
    port; first commit e7722f5 closes U-K4a's deferred S4 remainder). `fs.allow` widened by two exact files (D-428).
  - Review: **PASS** — round 1 PASS-with-fixes → fixes 3844666 → diff pass PASS; verifier-driven fix d1aa1b0 (D-432,
    700 ms guard on "Næste ordre") → diff pass PASS.
  - Verify: round 1 **NOT VERIFIED** (double-tap on "Afslut salg" skipped the locked state; gate failure 1/3) — everything
    else passed then (cash 53,00/given 60 → change 7,00; card approve/decline with no text inputs; 47,25 → 47,00 +
    0,25 rounding; 0,25 → rounding-only receipt; no void wording; axe 0; no scroll; loopback only; default build
    without the test seam). Re-verify after the fix: **VERIFIED** — 16/16 double activations (touch 80/250/600 ms,
    mouse, dblclick, Enter×2, both viewports) keep locked state + change + receipt + live text + focus, one sale each;
    single tap after the window → new order, focus first tile; card regression OK; axe 0; no console errors.
  - Tests: web vitest (tender 12, ui 10, + fake/build/config), Playwright tender 8 + order-entry 4, web + root tsc clean.
    **Web tests not in CI** (driver runs them at integration). No DB code.

## For the driver
- **Item 10 (card terminal) must know D-434 (C):** a post-commit non-Finalise error leaves the order unrecorded and a
  retry calls the payment port again; harmless for the manual card port, a double-charge risk for a real terminal —
  make that port idempotent on `saleEventId`. Propose a BACKLOG line for item 10.
- **Possible leak in an existing test:** `tests/core/correction-refusals.test.ts` (not touched by this lane) peaks at
  ~3.6 GB when run alone with `--maxWorkers=1` (U-K3b coder, 2026-10-11); `tests/core` as a directory reached ~3.5 GB.
  Likely PGlite instances not closed between tests. Worth a look before the machine runs several lanes' suites at once.
- ~~CONTRACT § collision~~ resolved: U-K3a took §7.15 at batch-6; U-K6 renumbers to §7.16 / contract 1.17.0.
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
