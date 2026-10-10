# Lane `checkout` — STATUS

**Item 4 — order entry & checkout.** Branch `lane/checkout` off `main` `ae2360f`. Decision IDs D-400…D-449.

## Now
- 2026-10-10 — lane opened. `npm ci` in own worktree (real `node_modules`, no junction — R-10).
- SPEC (`.planning/checkout/SPEC.md`, product-manager) and PLAN research/draft (`.planning/checkout/PLAN.md`,
  tech-lead) running in parallel; each gets one reviewer check, then U-K1 (in-process checkout service) starts.

## Done
- —

## READY TO MERGE
- —

## For the driver
- —

## BLOCKED — needs human

### S-1 · Q1 — may the till's browser UI finalise sales through a local HTTP route?
- **What I want to do:** in the last checkout unit ("wiring"), run a small local server for the new till
  (`apps/till/`) so the browser page can call the in-process checkout service: build an order, take a cash or
  manually-confirmed card tender, finalise the sale (which writes to the journal and allocates a receipt number),
  and show the receipt. This is the first time *sale writes* are reachable over HTTP at all.
- **Why:** the till is a browser UI; without a route it can only run against a fake. Item 4's exit (a staff
  member sells and gets a receipt) needs the real thing end to end.
- **What I am NOT doing:** no route to corrections, voids, refunds or discounts (D-107); no employee
  selection or login (item 5); no card data; no deploy, tunnel, or binding to anything but 127.0.0.1; no
  real money or terminal (item 10).
- **If this is wrong:** anything able to reach the port on that machine could write sales into the journal
  (fake sales that are append-only and signed, so they could not be quietly removed — only corrected later
  under item 5). A malicious web page in the same browser is the realistic attacker; the Origin guard + CSP
  are what stop it (D-388: a hand-set-Origin curl passing is not proof; a real-browser smoke is required).
- **Alternative not taken:** ship the till as an in-process desktop shell (Electron/Tauri) with no HTTP at all —
  a stack decision far bigger than item 4, and the catalogue admin already set the local-HTTP pattern.
- **Recommendation:** approve the **S-1-A pattern** you approved for the catalogue admin (D-168): bind
  127.0.0.1 only, Origin guard, strict CSP, no deploy/tunnel, sale endpoints only, unauthenticated until
  item 5 — same as the admin.
- **On yes:** the wiring unit builds it, with a real-browser smoke (D-388) before READY. **On no:** the till
  stays on its in-process fake; item 4 cannot exit until another way to reach the service is chosen.
- **Meanwhile:** the checkout service, the payment port and the till UI (on a fake service) are all built and
  reviewed; only the wiring unit waits.
