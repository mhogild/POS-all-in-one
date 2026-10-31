# Lane `checkout` — STATUS

**Item 4 — order entry & checkout.** Branch `lane/checkout` off `main` `ae2360f`. Decision IDs D-400…D-449.

## Now
- `main` 61beeb2 (batch-7: U-K3b + U-K4b) merged into `lane/checkout`; unit branches merge it next. Decisions D-400…D-437 + D-554 (the lane's D-438), plus D-556/D-557 (the lane's D-439/D-440, renumbered at integration, RUN row 34).
- **READY TO MERGE:** U-K5a (`2d5881b`; its base U-K3b is now on main) and U-K6 (`33c90e0` reviewed/verified; `b09c982`
  after merging main 61beeb2 — batch-7 touched none of U-K6's files, but U-K3b's service now calls U-K6's finaliseSale, so
  tests/checkout finalise/receipt/session are being re-run on b09c982; payload-v2 timed out 2/11 at 30 s under load
  (1.1 GB free, 3.4 GB peak) → one re-run with a 120 s timeout at ≥ 5 GB free; driver's order: after staff
  U-A2a+U-A2b (0010 / 1.17.0) and S-U2 → U-K6 becomes **migration 0011 / contract 1.18.0 / CONTRACT §7.x next free**,
  renumbered at merge or by the lane on request; its 5 heavy core files are the driver's to run, D-556).
- **U-K5b** (HTTP wiring, D-421) @ `fbd80eb`: built — server.test 15, scan.test 7, web http 7 + tender/ui/fake/config/build,
  root + web tsc, lint; coder's real-browser smoke on 127.0.0.1 passed (cash + card through HTTP to the journal, foreign
  origin refused 403) → dedicated security review **PASS** (no STOP / blocker / should-fix; every D-421 condition holds)
  → nits + main merge being applied → short fix check → one real-browser verifier pass (D-388) → READY. D-557 recorded.
- Then the item-4 SUMMARY (`.planning/checkout/SUMMARY.md`).
- Memory: tests per file, `--maxWorkers=1`, one checkout test process at a time; gate per file (**D-554**, the lane's D-438 renumbered): light files
  at ≥ 2 GB free / 1.5 GB cap, heavy core files at ≥ 7 GB / 5.5 GB cap (D-435). Kill only PIDs you started, never by
  pattern.

## Done
- **U-K3b** checkout service finalise/next/receipt (`2eac18c`) and **U-K4b** till tender/locked/receipt UI (`edb55e4`) → `main`
  61beeb2 (batch-7, D-237; PG17-unproven).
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
    own finalise.test.ts > 4 GB, D-435). **Human decision D-556: the driver runs these five at integration** (the lane's
    high-cap attempt is cancelled). tsc + lint clean. CI: none → **R-4a, PG17-unproven** (grants unproven on real Postgres).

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
- **U-K6 will integrate alone**, after staff U-A2a+U-A2b and S-U2 (driver order): migration **0011**, contract **1.18.0**, next
  free CONTRACT §7 number — renumber at merge, or tell the lane and it will renumber on its branch.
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

## CLOSED FOR BUILD (checkpoint 2026-10-31, solution-lead)

Lane `checkout` is closed for build. Every PLAN unit (U-K1, U-K2, U-K3a, U-K3b, U-K4a, U-K4b, U-K5a, U-K5b, U-K6) and the
D-441/D-442 cleanup (`lane/checkout-next` `b23bc49`) are on `main` (checked against `git log`; `git log main..lane/checkout-next`
is empty). The unit-by-unit gate records above are the history; the **record of what shipped, what was not proven and the hand-off
to items 5/6/7** is `.planning/checkout/SUMMARY.md`; the KR record is `.planning/checkout/OUTCOME.md`.

Corrections to the entries above, from the driver's merge rows in `.planning/RUN.md`: U-K6 merged as **migration `0011`,
contract 1.19.0** (not `0010`/1.17.0 as written under READY TO MERGE); U-K3a landed in batch-6 as contract 1.16.0.
Still open and not this lane's to close: PG17 proof (billing, D-224), the 5 failing e2e cases (D-440), UQ-1/UQ-2 and the KR round
(the human's, S-3), S-5 Q2/Q3/Q4. Follow-ups: `BACKLOG.md` -> *B-4*. Decisions D-437 and this lane's own D-438 (test-memory gate)
exist only on `origin/lane/checkout` (see D-561). *Integrator, RUN row 32: D-437 appended to `main`; the lane's D-438 is now D-554.*
*Integrator, RUN row 34 (driver correction): the lane planning branch `origin/lane/checkout` (`a1e370c`) is now merged; its D-439/D-440 are D-556/D-557 on `main`. This file's body above is the lane's 2026-10-12 version, which supersedes `lane/checkout-next`'s 2026-10-11 body; the D-440 cited in the paragraph above is `main`'s (driver, U-K5b e2e).*
