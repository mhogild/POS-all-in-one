# OUTCOME — item 8, kitchen ticket routing (cut-line R4)

**Verdict recorded 2026-12-22 (keeper/driver session, D-1470). `main` @ 70b17fe, contract 1.36.0.**

## Exit-gate verification U-K6 / AC-K.14 — **VERIFIED**

AC-K.14 (SPEC §AC, PROJECT §7 criterion 5): for every ordered item that routes to the kitchen (in M1 every
item routes — no routing config, D-1336), a ticket reached the kitchen surface — verified in a **real
browser** against the **real till server** (`apps/till/server/e2e-main.ts`, in-memory dev boot on
127.0.0.1:4319, NODE_ENV=test synthetic staff only; headless Chromium 153 via
`~/.cache/pos-chromium-libs/env.sh`):

- `npx playwright test e2e/kitchen.spec.ts` → **3/3 passed** (1.6 min):
  - viewport 1180×820: AC-K.14 scenario green (19.0 s) — 2 lines incl. a modifier on a parked order + 1
    line on the active order → 3 KDS cards visible (qty, order label, added-by, minutes-since, options);
    a line added while the overlay is open appears on the next ≤ 5 s poll (AC-K.11); a refused "Færdig"
    (409 ALREADY_DONE) keeps the card and shows the server's Danish error; a live "Færdig" clears one
    card (AC-K.10); finalising the active order removes its remaining ticket and empties the feed
    (D-1465 / AC-K.3 / AC-K.14).
  - viewport 1024×768: same scenario green (18.4 s).
  - AC-K.12 idle opt-out: sign-out does not fire while the overlay is open, fires again after close (36.6 s).
- Full till Playwright suite, same run: **76 passed / 2 failed** (9.8 min). The 2 failures are
  `e2e/tender.spec.ts:209` U-T4c `toBeInViewport` (viewport ratio 0.27) — the known pre-existing flake on
  this machine, reproduced on a clean `main` worktree in D-1469; unrelated to item 8.

## Unit ledger

| Unit | Verdict | Where |
|---|---|---|
| U-K1 migration `0017` + contract 1.36.0 + `kitchen.ticket_done` | DONE 2026-12-22 (D-1460) | main |
| U-K2 kitchen service core `src/kitchen/` | DONE 2026-12-22 (D-1461) | main |
| U-K3 bearer routes `GET /api/kitchen/tickets`, `POST /api/kitchen/tickets/done` | DONE 2026-12-22 @ d5a60fc (D-1462/D-1463) | main |
| U-K4 KDS overlay in till web (+ pre-points D-1465…D-1467) | DONE 2026-12-22 @ 57c19a4 (D-1468) | main |
| U-K5 e2e `kitchen.spec.ts` + KR harness 3 kitchen-bound orders | DONE 2026-12-22 @ fb73a2d (D-1469) | main |
| U-K6 AC-K.14 exit-gate verify (real browser, no code) | **VERIFIED 2026-12-22 (D-1470)** — this file | — |

## Still open (not item-8 build)

- Networked/multi-station KDS, printer — deferred behind S-1 (DISCOVERY option C, SPEC §4).
- KR1.1 participant-baseline ratio — the human's (S-3, D-1428); the in-product KR harness
  (`.planning/kr-instrument/`) is green: 13 orders, median ~663 ms vs the 645/656 ms baseline.
- The 2 U-T4c e2e flakes (`tender.spec.ts:209`) — pre-existing on `main`, tracked since D-1469; not an
  item-8 defect.
