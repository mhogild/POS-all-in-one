# Lane `checkout` — item 4, order entry & checkout (the sellable slice)

**Read first:** `.planning/lanes/_COMMON.md` (especially **Build bias**). **Decision IDs:** D-400…D-449.

## Goal
ROADMAP item 4: *a staff member builds an order, takes a cash or manually-confirmed card tender, and
gets a compliant receipt.* ⭐ The first point the product does its job. Traces to **KR1.1 / KR1.2**
(`.planning/STRATEGY.md`).

## Scope — compressed pipeline, then build
Discovery is largely done: the checkout prototype (`apps/checkout-proto/`,
`.planning/checkout-prototype/DISCOVERY.md` + `FINDINGS.md`) and the item-4 hand-off
(`.planning/menu-catalogue/RECONCILE-PROTO.md` §9 + `.planning/menu-catalogue/SUMMARY.md` §6).
Write **one** `.planning/checkout/SPEC.md` (discovery verdict + acceptance criteria) and **one**
`PLAN.md` (units, contract deltas), each checked once by a reviewer subagent, then **build**.
Target: first build unit coding within the lane's first working session.

- Build on the 2b event core (`src/core/`, `docs/CONTRACT.md` v1.11.0) and the catalogue's till view /
  `listArticles` (`src/catalogue/`). A sale snapshots price and tax rule on the line; never read mutable
  catalogue rows at receipt time.
- **Payment port (C2):** cash and a *manually-confirmed* card tender (staff confirm the external terminal
  approved it). Shape the port so item 10's terminal is an implementation, not a redesign.
- Receipt: deterministic, from the journal (2b), with every field the compliance map requires.
- Till UI under `apps/` (reuse what the prototype proved; do not edit `apps/checkout-proto/` — it is the
  record of the prototype). Real-browser smoke before READY (D-388).
- Suggested unit order (yours to change): checkout service in-process (order → sale → tender →
  finalise → receipt) with tests → payment port + manual card → till UI on the service → wiring.

## Boundaries
- **No real money, terminal or provider** — item 10 and S-3. "Card" here records a tender confirmed on
  a separate device; no card data (PAN etc.) is ever entered or stored.
- **Nothing exposes `recordCorrection`, voids, refunds or discounts** (D-107 — S-1 until item 5).
- **Network exposure is S-1.** In-process services and tests need no question. Before any unit makes
  sale writes reachable over HTTP (even 127.0.0.1), write one S-1 question in STATUS.md BLOCKED (§4
  format; recommend the catalogue-admin pattern the human approved as S-1-A: 127.0.0.1 bind, Origin
  guard, CSP, no deploy/tunnel) and keep building everything else meanwhile.
- Never deploy or tunnel anything. No real participants or customers (S-3).
- **Employee attribution** on a sale is lane `staff`'s in-process parameter; until item 5's S-1 design is
  approved, no till UI chooses or sets the employee and nothing presents it as authenticated.
- A new reading of a Danish receipt or VAT rule is **S-5**: write the question, build on recorded readings.

## Exit
Item 4's acceptance criteria met, merged via the driver, `.planning/checkout/SUMMARY.md` written.
