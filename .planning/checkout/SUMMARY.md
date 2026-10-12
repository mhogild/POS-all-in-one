# SUMMARY: item 4 · Order entry & checkout (the sellable slice)

**Phase 6 artifact (checkpoint).** Written 2026-10-12 by solution-lead, lane `checkout`, branch `lane/checkout`
(= `main` 61beeb2 + planning docs). ROADMAP item 4: *a staff member builds an order, takes a cash or
manually-confirmed card tender, and gets a compliant receipt.* Traces to **KR1.1 / KR1.2** (`.planning/STRATEGY.md`).
Decision IDs D-400…D-440 (lane), driver D-230, D-233, D-236, D-237. Sources: `.planning/lanes/checkout/BRIEF.md`,
`SPEC.md`, `PLAN.md`, `.planning/lanes/checkout/STATUS.md` (live truth — it wins over this file if they disagree).

## Item-4 exit (BRIEF: "ACs met, merged via the driver, SUMMARY.md written")

| Exit condition | Holds? |
|---|---|
| Item 4's ACs met | **Not yet in full.** 10 of 13 met on PGlite; AC-11 waits on U-K5b's verifier; AC-13 waits on U-K6's merge and five heavy test files (§3). |
| Merged via the driver | **Partly.** U-K1, U-K2, U-K3a, U-K3b, U-K4a, U-K4b on `main`. U-K5a and U-K6 READY; U-K5b in verification. |
| SUMMARY.md written | Yes (this file). **Re-checkpoint when U-K5a, U-K5b and U-K6 land** — update §2/§3 and the exit table. |

Item 4 is **not "ready to sell to a café"** (SPEC §1): production still needs item 10 (terminal, J-15), item 12
(printer, J-23), a real OCES3 certificate, O-4, U15 and Q-S5-1…3.

## 1. What item 4 delivers

The sellable slice, end to end (code: `src/checkout/`, `apps/till/`):

1. **Catalogue till view → order session.** `getTillView` (item 3) feeds the service; one open order per register,
   held in memory (D-411). Sale `eventId`/`transId` minted at order creation and reused by every finalise attempt (D-412).
2. **Pricing snapshot** (U-K1, pure). Each line copies description, `artId`, unit price and `taxRule` when added;
   finalise and receipt never read catalogue rows (C7). Option lines per D-160, description = `receiptName`;
   multiply first, round once at line level (§7.11).
3. **Pre-finalisation journalling** (U-K3a): `sale.started`, `sale.line_added`, `sale.discontinued` (D-406, D-415,
   D-427; CONTRACT §7.15). Quantity edits/removals before payment are *not* journalled (S-5 Q4).
4. **Payment port** (U-K2): `PaymentPort` → `approved`/`declined` + optional external reference (D-404).
   **Cash:** due rounded **down** to 50 øre, forgiven øre recorded as a `CASH_ROUNDING` tender (D-402, D-424); given
   and change shown, never stored (D-403). **Manual card:** staff confirm a separate terminal approved it; no card
   data fields, no reference, no text input (AC-6). Item 10's terminal is a third implementation of the same port.
5. **`finaliseSale` → signed receipt** (U-K3b): idempotent finalise (one sale, one `nr`), deterministic receipt
   bytes from the journal; seller name + CVR (address deferred, D-420); "Ekspedient: TEST-FIXTURE" (D-405, D-436).
6. **Till web UI** (U-K4a/U-K4b): React + Vite in `apps/till/web` (D-416), Variant A (D-401), Danish, FINDINGS
   must-fixes 1–2, no tender preselected, locked state until "Næste ordre" with a 700 ms guard (D-432).
7. **Signer + dev boot** (U-K5a): first shipped `FinalisationSigner` adapter (`src/checkout/signer.ts`); in-process
   boot with an in-memory PGlite and a throwaway in-memory dev key/cert ("DEV – not for production"), refused unless
   `NODE_ENV` is development/test/unset (D-418, D-437).
8. **127.0.0.1 HTTP server** (U-K5b, `apps/till/server/`): serves the built UI and `/api/*` under the human's S-1
   answer (D-421): hard-coded 127.0.0.1, Origin guard, strict CSP/headers, no correction/refund/void/discount
   routes, generic error DTOs (D-436 (3)), never deployed or tunnelled.
9. **`artGroupID` + `ppu` on `transaction_line`**, sale payload v2 (U-K6, D-407, D-414, D-430).

**Explicitly NOT in item 4:** no real terminal, provider or money (item 10, S-3); no corrections, voids, refunds or
discounts (D-107 — S-1 until item 5); no employee login, selection or authentication (item 5; fixture `empId`);
no deploy, tunnel or LAN exposure; no persistent DB (in-memory PGlite dev boot only); no split tenders/tabs (item 6),
printing (item 12), Z-reports (item 7), offline sync (item 13), training-mode UI, or business-buyer invoice (R-07/R-08).

## 2. Units

All review and verify gates below were run by independent agents. CI is down (D-224), so every merge rode the local
PGlite gate: **PG17-unproven** for all of them.

| Unit | Concern | Branch @ head | On `main` / state | Review | Verify |
|---|---|---|---|---|---|
| U-K1 | pricing + line snapshot (pure) | `lane/checkout-k1` @ d1acfdd | `main` 81f9eba (D-230) | PASS (round + fixes, D-422) | VERIFIED, PGlite via real till view + `finaliseSale` |
| U-K2 | PaymentPort: cash round-down, manual card | `lane/checkout-k2` @ 2061261 | `main` d24d289 (batch-4, D-233) | PASS (D-424) | VERIFIED, PGlite (47,25 → CASH 47,00 + rounding 0,25) |
| U-K3a | order session + pre-final events (spike S-K1) | `lane/checkout-k3a` @ 5b77ab2 | `main` 17ac581 (batch-6, D-236; §7.15) | PASS (D-427) | VERIFIED, PGlite via real service |
| U-K3b | finalise, next, receipt, AC-10 scan | `lane/checkout-k3b` @ 2eac18c | `main` 61beeb2 (batch-7, D-237) | PASS (D-431, D-434) | VERIFIED, PGlite via real service |
| U-K4a | till UI order entry, on in-browser fake | `lane/checkout-k4a` @ 9bc1845 | `main` d24d289 (batch-4) | PASS (D-425) | VERIFIED, real Chromium 1180×820 + 1024×768 |
| U-K4b | till UI tender, locked state, receipt (fake) | `lane/checkout-k4b` @ edb55e4 | `main` 61beeb2 (batch-7, D-237) | PASS (D-429, D-428) | round 1 **NOT VERIFIED** (double tap, D-432) → re-verify **VERIFIED** |
| U-K5a | signer adapter + in-process dev boot | `lane/checkout-k5a` @ 2d5881b | **READY TO MERGE** | security review PASS, no STOP (D-437) | VERIFIED, fresh tsx process |
| U-K5b | HTTP wiring, 127.0.0.1 (S-1 gate, D-421) | `lane/checkout-k5b` @ fbd80eb (main merge 11c8ba9 since) | **verification in progress** | security review PASS, nits being applied | **pending** — real-browser verifier (D-388) |
| U-K6 | `artGroupID` + `ppu`, payload v2 (integrates alone) | `lane/checkout-k6` @ 33c90e0 | **READY TO MERGE** — renumber to migration 0011 / contract 1.18.0 / next CONTRACT §7 | PASS (D-430) | VERIFIED on PGlite; **5 heavy core files unproven** (D-439) |

Web tests (`apps/till/web`) are not in CI; the driver runs them at integration until billing returns.

## 3. Acceptance traceability (SPEC AC-1…AC-13)

| AC | Unit(s) | Evidence | Status |
|---|---|---|---|
| AC-1 one SALE, lines, Σ tenders = header | U-K3b (+U-K1) | U-K3b verifier: 4-line SALE via real service | met-on-PGlite-only |
| AC-2 snapshot, byte-identical re-render | U-K3b | `tests/checkout` receipt test; U-K3b verify | met-on-PGlite-only |
| AC-3 line-level amounts, `receiptName` | U-K1, U-K3b | U-K1 verifier end-to-end through `finaliseSale` | met-on-PGlite-only |
| AC-4 sparse tuple / untouched 1/1 refused | U-K1, U-K4a | U-K1 tests; U-K4a browser verify (UI disables) | met-on-PGlite-only |
| AC-5 cash round-down, change not persisted | U-K2, U-K3b | U-K2 verifier 47,25 → 47,00 + 0,25 | met-on-PGlite-only |
| AC-6 manual card, no card data, no input | U-K2, U-K3b, U-K4b | type-shape test; declined draws no number; U-K4b DOM | met-on-PGlite-only |
| AC-7 idempotent finalise | U-K3b, U-K5b | U-K3b sequential/concurrent tests; double POST in U-K5b | met-on-PGlite-only (HTTP half with U-K5b) |
| AC-8 J-01/J-05 pre-final events | U-K3a | U-K3a verifier via real service | met-on-PGlite-only |
| AC-9 receipt R-fields | U-K3b | U-K3b receipt test on 3-line, 2-modifier fixture | met-on-PGlite-only (address per D-420) |
| AC-10 no correction/void path | U-K3b, U-K4b, U-K5b | import scan, DOM scan, route table (server.test) | met for scan + DOM; route-table half rides U-K5b |
| AC-11 (B) O2 + O8, cash + card, real browser over HTTP | U-K5b | coder's smoke passed; **verifier pass pending** | **unproven** until U-K5b's verifier reports |
| AC-12 (B) must-fixes 1–2, D-a11/D-a12 | U-K4a, U-K4b (re-run in U-K5b) | U-K4a/U-K4b real-Chromium verify at both viewports | met (on the fake; re-run over HTTP with U-K5b) |
| AC-13 payload v2, v1 replays, grants | U-K6 | U-K6 verifier on PGlite; ~45 files pass | **unproven** — not merged; 5 heavy core files left to the driver (D-439); PG17 grants unproven |

## 4. Outcome

- **KR1.1 / KR1.2: built, unmeasured.** The instrument is the journal (D-409: `started_at` → `finalised_at`;
  lines/tenders vs SESSION-KIT's key). Measuring needs real-barista sessions on a **disposable, non-production
  dataset** (sales carry `trainingId = false`) — **S-3 Q5, the human's.** Nothing here claims a KR moved.
- **UQ-1 / UQ-2 still open.** Usability rests on heuristic and agent evidence only; no participant has used the till.
  D-401 (Variant A) and D-432 (700 ms guard) are the calls those sessions are most likely to revise.

## 5. Open questions and known gaps

| Item | What | Owner |
|---|---|---|
| S-5 Q2 | Cash rounding: is round-down enough, or symmetric with a round-up VAT treatment? Interim D-402. | Human / Danish advisor |
| S-5 Q3 | Must a kassebon show the seller address? Interim name + CVR (D-420); fix = address snapshot in payload. | Human / Danish advisor (with U15) |
| S-5 Q4 | Does § 64 nr. 1 reach pre-finalisation edits? Interim D-406; fix = new event type (migration). | Human / Danish advisor (with U15) |
| D-434 (C) | Post-commit non-Finalise error → retry calls the payment port again. Harmless for manual card; double-charge risk for a real terminal. Item 10's port must be idempotent on `saleEventId`. | Item 10 (driver: BACKLOG line) |
| D-435 / D-439 | Pre-existing test memory growth: `tests/core/finalise.test.ts` > 4 GB on `main`'s own code; finalise-ingress, finalise-signing-key, correction, offline/replay-interleaved similar. Likely PGlite not closed per test. | Driver (runs them at integration; leak fix unassigned) |
| D-224 | Every item-4 merge is **PG17-unproven** (incl. U-K6 grants). Re-run CI on `main` when billing is fixed. | Human (billing, S-3) → driver |
| D-437 | Deferred LOW hardening: residual bypasses in the source scans (env/import scans prove less than a type system would). | Lane / next security pass |
| Polish | FINDINGS nice-to-haves, quick-cash denominations + keypad, "line N" label, colour tokens; modifier→drink journal link (hand-off (f)). | Backlog (product-manager) |
| Lane `saft` | `basics` rows for `CASH`, `CARD_MANUAL`, `CASH_ROUNDING`, `lineType` `article` (D-413); emit `ctLine/artGroupID` + `ppu` from U-K6 columns and basics type-04 rows; correction lines carry NULL for both (D-430 (8)). | Lane `saft` |
| D-414 | `ppu` read as VAT-inclusive unit price as sold — re-check when `saft` first emits it. | Lane `saft` / advisor |
| CI step | Add `npm ci --prefix apps/till/web && npm test --prefix apps/till/web` when billing returns. | Driver |

## 6. Process lessons (what the next lane should copy)

- **Per-lane test-memory gate, scaled to the file** (D-433 → D-438): one test process per lane, per file,
  `--maxWorkers=1`; light files start at ≥ 2 GB free / 1.5 GB cap, heavy core files at ≥ 7 GB / 5.5 GB. A uniform
  3.5 GB gate stalled all lane testing **~13 h** — and the root cause was a **locale-decimal parse bug**: the gate
  script read Windows' "3,02" GB as an integer, effectively demanding ≥ 4 GB. Parse the locale decimal or use
  `FreePhysicalMemory` in KB as an integer. An agent waiting > 30 min on a gate reports instead of waiting silently.
- **Scope process checks to your lane** (`pos-worktrees.checkout-`, forward slashes included) — a machine-wide
  "any vitest running?" check idled three coders ~35 min on other lanes' runs.
- **Kill only PIDs you started, never by pattern** — a U-K6 cleanup killed two `bash.exe` processes by command-line
  pattern, possibly another agent's shells.
- **Rate-limit kills** (2026-10-10, HTTP 429): two coders died mid-unit; both had committed, so nothing was lost.
  Commit early and often.
- **The verifier earned its keep** (D-432): green tests and a PASS review missed that a double tap on "Afslut salg"
  skipped the locked state; only the real-browser verifier found it. Keep the real-browser gate (D-388) on every UI unit.

## 7. Decisions index (D-400…D-440)

⚠ = low confidence (medium-low or below) · $ = expensive to reverse (medium or more once real sales exist).

- D-400 Item 4 discovery verdict (validated with assumptions)
- D-401 Till pattern = Variant A ⚠ $ (medium-low; UI-only reversal)
- D-402 Cash rounding: down only, as a tender ⚠ (S-5 Q2)
- D-403 Cash given and change not persisted
- D-404 PaymentPort shape; manual card $ (the port is a seam)
- D-405 Fixture employee; training flag false
- D-406 Pre-finalisation journalling $ (pre-answer edit history unrecoverable)
- D-407 `artGroupID`/`ppu` as the last unit
- D-408 `apps/till` is new; the prototype is copied, not promoted
- D-409 KR instrument = the journal
- D-410 Item 4 unit split
- D-411 Order state server-side, one open order per register, in memory $
- D-412 Sale `eventId`/`transId` minted at order creation, reused by every finalise attempt
- D-413 `paymentType` pointers `CASH`/`CARD_MANUAL`/`CASH_ROUNDING`; `lineType` `article`; predefined basic NULL
- D-414 `ppu` is the VAT-inclusive unit price as sold ⚠ $ (payload v2 rows permanent)
- D-415 Pre-finalisation event payloads v1 $ (events permanent)
- D-416 Till UI = React + Vite in `apps/till/web`, Node server in `apps/till/server` $ (UI only)
- D-417 Import the admin's `guard()` instead of copying it
- D-418 First shipped `FinalisationSigner` in `src/checkout/signer.ts`; ephemeral in-memory dev key
- D-419 Line mechanics
- D-420 Seller address not snapshotted until S-5 Q3
- D-421 S-1 Q1 answered YES (human): local server may record sales under S-1-A conditions until item 5
- D-422 U-K1 deviations from the PLAN stub; order-level line cap handed to U-K3a
- D-423 U-K2's `PaymentError` replaced by `CheckoutError`
- D-424 Cash due under 50 øre records only the rounding tender
- D-425 U-K4a accepted over the unit-size target; copy and scan-scoping calls
- D-426 Sheet price preview is display-only; order-line semantics in `TillApi`
- D-427 `sale.started` names the sale; `clear` discontinues any started order; pre-final `employee_id` NULL $ (once real events exist)
- D-428 U-K4b widens the dev server's `fs.allow` by two exact files
- D-429 U-K4b review rulings: fake receipt clerk, build-time test seam, `fs.allow` widening
- D-430 U-K6: payload v2 global; validators split by version; `ppu × qnt` in core; version check on replay $ (rests on D-414 ⚠)
- D-431 U-K3b review rulings: finalise edge cases, `next`/`receipt` semantics
- D-432 "Næste ordre" ignores activation for 700 ms after lock (heuristic; sessions may tune)
- D-433 Test-memory gate: 3 GB cap, ≥ 3.5 GB free (amended by D-438)
- D-434 `next()` may leave a recorded order; "recorded, receipt unavailable" UI; item-10 retry gap
- D-435 Heavy core test files: pre-existing memory growth on `main`
- D-436 U-K5a calls: boot `empId` TEST-FIXTURE, second dev-only `tests/` importer, generic HTTP error mapping
- D-437 U-K5a security rulings: env allowlist, scan robustness, dev-cert lifetime
- D-438 Test-memory gate scaled to the file (amends D-433)
- D-439 U-K6's five heavy test files left to the driver (human direction)
- D-440 Till UI: FINALISE_REFUSED keeps "not completed" (amends D-434 (B))

## 8. How to resume (read in order)

1. `.planning/lanes/checkout/STATUS.md` — live unit state and the driver's merge order.
2. This file, then `.planning/checkout/SPEC.md` (§4 ACs, §5 questions) and `PLAN.md` (§3 units, §7 AC map).
3. `.planning/DECISIONS.md` D-400…D-440. Next action: U-K5b verifier → READY; driver merges U-K5a, U-K5b, then U-K6
   alone (after staff U-A2a/U-A2b and S-U2) and runs its five heavy files; then re-checkpoint this file.
