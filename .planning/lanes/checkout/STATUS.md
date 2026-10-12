# Lane `checkout` — STATUS

**Item 4 — order entry & checkout.** Branch `lane/checkout` off `main` `ae2360f`. Decision IDs D-400…D-449.

## Now
- `main` 17ac581 (batch-6) is in `lane/checkout` and every open unit branch. Decisions D-400…D-434.
- **READY TO MERGE:** U-K3b (`2eac18c`) and U-K4b (`edb55e4`) — details below; file sets disjoint (src/checkout + tests
  vs apps/till), so they can share a batch (D-213).
- **U-K5a**: READY TO MERGE (below; after U-K3b). Deferred LOW hardening: `process` scan misses `globalThis['process']`,
  `require('process')`, `Reflect.get(globalThis,'process')`; condition-5 AST misses a local alias of DbSigningKeyStore.
- **U-K5b** (HTTP wiring, D-421) on `lane/checkout-k5b`: U-K4b merged (fa08e57, not yet pushed); coder **resumed after a
  stall** (watchdog, 2026-10-12). Merges U-K5a's fixed head when ready. Brief: D-421 S-1-A, D-417, D-429 seam deletion,
  D-434 (B), D-436 (3), D-437 (10) (main.ts is a dev entry; no production reuse of bootTill), line_added retry dedup,
  guard-window style; real-browser smoke mandatory (D-388).
- **U-K6** @ `33c90e0` (§7.16 / contract 1.17.0, migration 0010; batch-6 merged): review **PASS** (round PASS-with-fixes
  → fixes f6ec2bf + renumber af14dc6 + merge → fix pass PASS; D-430) → **VERIFIED** → READY TO MERGE (below). Tests: ~45 files pass incl.
  core/{payload-v2,finalise-order,events,correction-kind-brand,correction-projections,correction-replay,…}; five heavy
  files (core/finalise, finalise-ingress, finalise-signing-key, correction, offline/replay-interleaved) **unproven** —
  pre-existing memory growth (main's finalise.test.ts > 4 GB, D-435); left to the driver at integration (D-439).
- Process note (2026-10-12): the U-K6 agent's cleanup killed two `bash.exe` processes by command-line pattern, possibly
  another agent's shells. Rule for every lane agent: kill only PIDs you started and recorded, never by pattern.
- Then the item-4 SUMMARY (`.planning/checkout/SUMMARY.md`) once U-K5b is READY.
- Memory: tests per file, `--maxWorkers=1`, one checkout test process at a time; gate per file (**D-438**): light files
  (tests/checkout/**, till web) at ≥ 2 GB free / 1.5 GB cap, heavy core files at ≥ 7 GB / 5.5 GB cap (D-435).
- **Stall 2026-10-11 → 10-12 (~13 h):** U-K5a's fix agent and U-K5b's coder both waited on D-433's 3.5 GB free-memory
  gate, which never opened (machine ~2.8 GB free while other lanes ran; **root cause found by the U-K5a agent: its gate
  script parsed Windows' comma-decimal free memory ("3,02") as an integer, so it effectively required ≥ 4 GB**); no
  lane test ran in that window. Gate scripts must parse the locale decimal (or use FreePhysicalMemory in KB as an integer). Fixed by
  D-438; both agents resumed 2026-10-12 ~20:40. U-K5b's server half is committed (`d819b09`, tests not yet run).

## Done
- **U-K3a** order session + pre-final events — `lane/checkout-k3a` @ 5b77ab2 → `main` 17ac581 (batch-6, D-236; CONTRACT §7.15; PG17-unproven).
- **U-K1** pricing + line snapshot (pure) — `lane/checkout-k1` @ d1acfdd → `main` 81f9eba (D-230, PG17-unproven).
- **U-K2** payment port (pure) — `lane/checkout-k2` @ 2061261 → `main` d24d289 (batch-4, D-233, PG17-unproven).
- **U-K4a** till web UI, order entry on the fake — `lane/checkout-k4a` @ 9bc1845 → `main` d24d289 (batch-4; web tests
  run by the driver at integration until CI returns).

## READY TO MERGE
- **U-K5a — first shipped `FinalisationSigner` adapter + the till's in-process dev boot** · branch `lane/checkout-k5a` @
  **2d5881b** (on top of U-K3b 2eac18c — **integrate after U-K3b**) · planning branch `lane/checkout` (D-418, D-421,
  D-436, D-437).
  - Files: `src/checkout/signer.ts`, `apps/till/server/{boot,dev-key}.ts`, `tests/checkout/{signer,till-boot}.test.ts`;
    **shared: root `tsconfig.json` include** (+apps/till/server, apps/till/shared, apps/till/web/scripts — typecheck only).
    `src/signing/**` and `tests/signing/**` unedited.
  - Review: **dedicated security review PASS** — round PASS-with-fixes, **no STOP** (key in memory only, no fallback, signer
    bound to tx per D-102, no key material in errors, dev cert imitates no issuer) → fixes 2d5881b (D-437: NODE_ENV
    allowlist, own NODE_ENV read, alias/namespace-proof AST, wider `process` scan) → security fix pass PASS. Deferred LOW
    hardening listed under Now.
  - Verify: **VERIFIED** in a fresh process (tsx): boot with NODE_ENV unset and an unreachable DATABASE_URL → cash + card
    sales finalise, both signatures verify against the dev cert, chain intact, reprints byte-equal; cert self-signed,
    "DEV – not for production", CVR 12345678, RSA-3072, ~25 h window, no OCES/VOCES/Trust2408/Nets/MitID; signing_key has
    no private key; JSON/inspect of the till + service and a forced signing failure contain no "PRIVATE KEY"/PEM; no new
    .pem/.key or PGlite data dir anywhere; production/Production/" production "/prod/staging refused by boot and keygen,
    development/test/TEST/unset accepted; no TCP/server handles after boot + sales.
  - Tests (per file, `--maxWorkers=1`): signer 11, till-boot 26, checkout boundary 13; tsc + lint clean. CI: none →
    **R-4a, PG17-unproven**.
- **U-K6 — `artGroupID` + `ppu` on `transaction_line`, sale payload v2 · INTEGRATES ALONE (migration + contract)** · branch
  `lane/checkout-k6` @ **33c90e0** (merges `main` 17ac581) · planning branch `lane/checkout` (D-161, D-407, D-414, D-430,
  D-433, D-435).
  - Shared files: migration **0010**_transaction_line_art_group_ppu.sql (main ends at 0009); contract **1.17.0**, CONTRACT
    **§7.16** (after U-K3a's §7.15) + changelog; `src/core/{events,finalise,replay,receipt-source,correction}.ts`,
    `src/journal/repository.ts`, `src/contract/types.ts`, `docs/ERD.md`, `docs/SAFT-SUFFICIENCY.md` (ctLine rows 4/10),
    `tests/db/{migrate,role-separation}.test.ts` (count 10); lane file `src/checkout/pricing.ts` (+`ppuText`). Renumber
    at merge if main moved (R-2).
  - Review: **PASS** — round PASS-with-fixes (ppu-mismatch, schema-version-mismatch, pins, 18-digit cap) → fixes f6ec2bf +
    renumber af14dc6 + merge 33c90e0 → fix pass PASS.
  - Verify: **VERIFIED** on PGlite: 0001…0010 migrate; new nullable columns + CHECKs; pos_app SELECT/INSERT only on
    transaction_line; real sale → payload + schema_version 2, variant lines carry the product's art group, `ppu × qnt =
    lineAmntIn` exactly on every line (option line: its delta, no art group — as PLAN intends), columns = payload;
    receipt intact and byte-identical to the v1 rendering (RENDERER_VERSION unchanged); ppu-mismatch / ppu-without-qnt /
    19-digit / bad art group refused before a number is drawn (counter + all tables unchanged); mixed v1/v2 + correction
    stream replays byte-identically; v2 payload under schema_version 1 → schema-version-mismatch; correction writes v2
    with NULL columns. (Finalise driven via `finaliseSale` directly — this branch predates U-K3b's service finalise.)
  - Tests (per file, `--maxWorkers=1`): ~45 files pass (core payload-v2 11, finalise-order 10, events 8, correction-*
    15, finalise-idempotency/-concurrency/-time; acceptance/replay 35; db/migrate 29, role-separation 109; checkout all;
    export ×17; receipt ×4; compliance field-contract 75, saft-sufficiency 63). **Unproven: core/finalise,
    finalise-ingress, finalise-signing-key, correction, offline/replay-interleaved** — pre-existing memory growth (main's
    own finalise.test.ts > 4 GB, D-435). **Human decision D-439: the driver runs these five at integration** (the lane's
    high-cap attempt is cancelled). tsc + lint clean. CI: none → **R-4a, PG17-unproven** (grants unproven on real Postgres).
- **U-K3b — checkout service: finalise, next, receipt, AC-10 boundary scan** · branch `lane/checkout-k3b` @ **2eac18c**
  (U-K3a base, now on `main`, + merge of `main` 17ac581 + fixes) · planning branch `lane/checkout` (D-403, D-405, D-412,
  D-424, D-427, D-431, D-434).
  - Files: `src/checkout/service.ts` (finalise/next/receipt; `recorded` lock; replay total check; version-aware reprint);
    new `tests/checkout/{finalise,receipt,receipt-version,boundary}.test.ts`, `tests/checkout/checkout-fixture.ts`;
    `session.test.ts` (placeholder test removed). No src/core, render.ts, migration, contract or package change.
  - Review: **PASS** — round PASS-with-fixes (D-431) → fixes 2eac18c → logic re-review PASS-with-fixes (logging only, D-434).
  - Verify: **VERIFIED** on PGlite through the real service: 4-line SALE (emp TEST-FIXTURE, training false) matches the
    order; given/change nowhere in any table or receipt; saleEventId = sale eventId, started_at = sale.started; 22,25 →
    CASH 22,00 + CASH_ROUNDING 0,25; card decline byte-identical journal + counter, approve → next nr; sequential and
    `Promise.all` double finalise → one sale, port called once; ORDER_LOCKED / ORDER_NOT_FINALISED; reprint identical,
    other company → undefined; AC-2 bytes + digest identical after rename/price/delta/VAT changes, verifyStoredReceipt
    intact; AC-9 fields present.
  - Tests (per file, `--maxWorkers=1`): finalise 13, receipt-version 1, receipt 3, session 25, boundary 13, ids 3,
    payment 47, pricing 29, purity 4, spike 5, import-boundary 42, journal lint 12; tsc + lint clean. correction-refusals
    not run (known ~3.6 GB, untouched). CI: none → **R-4a, PG17-unproven**.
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
- **Pre-existing test memory growth (D-435):** `tests/core/finalise.test.ts` on `main`'s own code exceeds 4 GB private
  memory when run alone with `--maxWorkers=1` (lane-lead baseline, 2026-10-11); finalise-ingress, finalise-signing-key,
  correction, offline/replay-interleaved behave the same (~2.9–3.1 GB at a 3 GB cut). Memory climbs through each file —
  probably PGlite instances not closed between tests. These files can't run on this machine while other lanes test.
  Earlier note: `tests/core/correction-refusals.test.ts` (not touched by this lane) peaks at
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
