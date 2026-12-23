# PLAN: item 12, desktop shell + hardware — USB ESC/POS printer + drawer kick + keyboard-wedge scanner in the existing till PWA (option B)

**Level 2 artifact (phase 3).** Owner: tech-lead. **Written:** 2026-12-22 · **Branch:** `main`
(planning-only session) · **Decision IDs:** D-1477…D-1480 · **Inputs:** `SPEC.md` (AC-D.1…AC-D.11, on `main`
@ e0fb616, D-1476) + `RESEARCH.md` (this session, D-1477; facts verified against `main` @ e0fb616) +
`DISCOVERY.md` (VALIDATED, NARROWED, D-1475). **Contract today:** 1.36.0, migration `0017` — item 12 takes
**NO migration, NO contract bump** (SPEC §5: the scanner reads existing `catalogue_variant.sku`; the device
port is client-side). The only shared-file touch is **one route-table pin entry** (U-H1), which integrates like
U-K3's did.

**Shape of the build:** six units, strictly ordered where they share files. Server chain U-H1 alone first
(route-table pin); then the client chains. Concurrency: at most **2 lanes** (RAM budget, LANES §6) — U-H2
(device port) and U-H1 can run in parallel (disjoint files: U-H1 touches `apps/till/server/**` + one pin test;
U-H2 touches `src/device/**` + `apps/till/web/src/device/**` is NOT used — port lives in `src/device` per SPEC,
imported only by the web app). U-H3 (scanner listener) needs U-H1's route + U-H2's port absent — actually needs only
U-H1's `api.lookup`; U-H4/U-H5 need U-H2; U-H6 needs all.

**CI commands for every unit** (root): `npm run typecheck && npm test` (vitest; both legs run in CI on push —
Postgres 17 leg green since D-1436), plus `apps/till/web`: `npm run typecheck` + `npm test`, plus the full
Playwright suite in headless Chromium for UI units (run locally — the real gate, D-1443). Gates per LANES R-4:
independent code-reviewer on the diff, verifier smoke of the rendered till, CI green on both legs for the
exact head. Lane rules R-1…R-10 apply (branch `lane/item12-*`, never push main, DECISIONS append-only on the
lane planning branch).

---

**U-H1 DONE 2026-12-22 @ c1b5f99** (lane/item12-uh1 @ 031416f, CI 51177206153 + integrate 51185955325 green both legs; the two scattered exact pins — session-routes route allow-list, scan file set — amended at 031416f after red CI 51167399707, D-1482).

## U-H1 — read-only catalogue lookup route `GET /api/catalogue/lookup?code=` (server; AC-D.1, AC-D.2)

**Owns:** `apps/till/server/routes/catalogue-lookup.ts` (new; `routes/kitchen.ts` is the template), one entry in
`ROUTES` (`apps/till/server/routes.ts:203`) + one line in its header comment, `apps/till/web/shared/api.ts`
(new `LookupDto`), `apps/till/web/src/api/http.ts` + `apps/till/web/src/api/fake.ts` (`lookup`), the route-table
pin in `tests/checkout/till-server/server.test.ts`, new `tests/checkout/till-server/catalogue-lookup.test.ts`.

**Frozen contract:** `GET /api/catalogue/lookup?code=<code>`, `auth: 'bearer'`, register-scoped via the live
`OperatorContext` (company/tenant from the session, never from the query). `code` is normalised with
`normaliseSku` (`src/catalogue/sku.ts`): empty → 400; `CatalogueError('INVALID_SKU')` → 400; well-formed but
unknown or archived variant or archived product → 404 with Danish support string. Hit → 200
`{ variantId, productId, description, priceMinor, vatCode, available, optionGroups }` (the product's open
modifier groups, shape per `src/catalogue/modifiers.ts` / `till-view.ts`). Read-only: zero journal rows, zero
writes. Route-table pin gains exactly one entry.

**ACs:** AC-D.1, AC-D.2 (hit with `available: false` is returned as data; the till refuses client-side with
`PRODUCT_UNAVAILABLE` — that half lands in U-H3). **Tests:** 400 empty / 400 bad charset / 404 unknown /
404 foreign-tenant / 200 hit with correct fields / archived variant → 404 / Udsolgt product → 200 with
`available: false` / pin test updated in the same commit. Both CI legs.

**U-H2 DONE 2026-12-22 @ 52d79f1** (lane/item12-uh2 @ 239edf0, CI 51162946565 + integrate 51177357387 green both legs; `src/device/` port + ESC/POS + browserPrint + mock transport, 34 device tests).

## U-H2 — the device port: `src/device/` + `escpos` driver + `browserPrint` fallback (client-side; AC-D.4…AC-D.6)

**Runs spike S-D1 first** (RESEARCH §5): four PASS criteria recorded in the unit's review; temporary spike
deleted, shipped assertions stay.

**Owns:** new `src/device/` (`types.ts` — the port, `drivers/browser-print.ts`, `drivers/escpos.ts`,
`drivers/mock-transport.ts`, `usb-types.d.ts` — the minimal ambient WebUSB/WebSerial declaration, `index.ts`
named exports only), `tests/device/` (byte-pinned ESC/POS tests over `mockTransport`, secure-context guard
test, port-selection test), import-boundary test pinning that **only `apps/till/web` imports `src/device`**
and that `apps/till/server` + all other `src/` modules do not (the reviewed exception to the n1-guard,
D-796/D-867 pattern), AST pin that `apps/till/server/server.ts` still declares the literal
`LISTEN_HOST = '127.0.0.1'`.

**Frozen contract:**
```ts
interface DevicePort {
  print(receiptText: string): Promise<void>;   // browserPrint fallback always available
  openDrawer(): Promise<void>;
  available(): Promise<{ usb: boolean }>;      // false when navigator.usb/serial absent → fallback
  listPaired(): Promise<PairedDevice[]>;        // navigator.usb.getDevices + serial.getPorts
  requestPrinter(): Promise<PairedDevice | null>;
}
// escpos driver bytes: ESC @ (1B 40), UTF-8 lines + LF (0A), full cut GS V 66 0 (1D 56 42 00),
// drawer kick ESC p 0 25 250 (1B 70 00 19 FA) — one transferOut per command group, order pinned.
```
`browserPrint` implements `print` via the existing `window.print()`; `openDrawer` is a no-op resolved promise
(the M1 behaviour). Driver selection is a setting (U-H4 persists it); every call site goes through the port —
pinned by the boundary test plus a grep-pin that `window.print` appears only inside `drivers/browser-print.ts`.

**ACs:** AC-D.4, AC-D.5, AC-D.6. **Tests:** exact byte sequence for a known receipt; exact kick bytes; guard
reports unavailable without `navigator.usb`; boundary tests. jsdom — no hardware in CI (D-1475 #5).

## U-H3 — keyboard-wedge scan listener in the till web (AC-D.3, AC-D.2 client half)

**U-H3 DONE 2026-12-22 @ 43c4003** (lane/item12-uh3 @ fff2aef, lane CI 51203338718 + integrate CI green both legs, D-1483; `useScanListener.ts` + Till.tsx wiring + 2 COPY strings + `e2e/scanner.spec.ts` 8/8 both viewports, full till suite 86/86 locally; typecheck root+till-web green, till-web vitest 108/108).

**Depends on U-H1** (api.lookup). **Owns:** new `apps/till/web/src/ui/useScanListener.ts` (accumulate printable
keys, reset on non-printable, fire on Enter with length ≥ 3 and non-form target), wiring in `Till.tsx` (on
hit: `api.lookup` → `api.addLine({ productId, variantId, quantity: 1 })`; on miss: Danish error line
"ingen vare med den kode"; on `available: false`: the existing `PRODUCT_UNAVAILABLE` string, nothing added),
`apps/till/web/e2e/scanner.spec.ts` (synthetic wedge burst via `page.keyboard.type` + Enter, hit and miss, both
viewports; PIN-pad non-interference case: burst while an input is focused does NOT trigger).

**ACs:** AC-D.3, AC-D.2. **Gates:** full Playwright suite locally (real gate), CI both legs.

## U-H4 — "Hardware" settings line + print-through-port reroute (AC-D.7, AC-D.8)

**U-H4 DONE 2026-12-23 @ 4f57877** (lane/item12-uh4 @ 656b3f2, lane CI 51227906552 + integrate CI 51239226201 green both legs, D-1484): `src/device-port.ts` port selector (localStorage-only choice, e2e `window.__posDeviceMock` hook) + `ui/Hardware.tsx` settings screen behind `hardware-open` + `Receipts.tsx` print button rerouted to `port.print` + overlay CSS; e2e/receipts.spec.ts 8/8 both viewports (mock byte stream ESC @ … GS V 66 0, window.print fallback, settings persistence), full till suite 92/92 locally, root vitest 207 files / 3984 tests green locally.

**Depends on U-H2.** **Owns:** new settings section in the till web (Danish strings, both viewports) listing
paired devices via `port.listPaired()` + `port.requestPrinter()` (per-origin grant, re-grantable), the
"Udskriv via browser" / "Udskriv via USB-printer" choice persisted in localStorage only (no server state, no
secret), and the reroute of `Receipts.tsx:249-250` (`data-testid="receipt-print"`) from `window.print()` to
`port.print(receiptText)` with fallback when no USB printer is selected. `e2e/receipts.spec.ts` extended:
with the mock selected (`window.__posDeviceMock`), the print button drives the mock transport's byte stream;
with fallback, `window.print` fires (spy).

**ACs:** AC-D.7, AC-D.8. **Gates:** Playwright locally both viewports, CI both legs.

## U-H5 — drawer kick on confirmed cash tender (AC-D.9)

**U-H5 DONE 2026-12-23 @ 425daea** (lane/item12-uh5 @ 8985588, lane CI 51249899406 + integrate CI 51260710912 green both legs, D-1484): `Till.tsx` finalise fires one `port.openDrawer()` per finalised **cash** sale after journalling (never per leg, never card; failure = console + Danish toast, never fails the sale); e2e/tender.spec.ts U-H5 case 2/2 both viewports — mock transport sees exactly one `1B 70 00 19 FA` per cash sale and none on card.

**Depends on U-H2.** **Owns:** the hook in the confirmed-cash branch of the tender/finalise flow
(`Tender.tsx` :31-34/:102 area + wherever finalise confirms): after the sale is journalled, if method is
cash and a drawer-capable driver is selected, `port.openDrawer()` once per finalised cash sale — never per
payment leg, never on card/manual, failure logged + Danish notice line and never failing the sale
(journal-first rule). `e2e/tender.spec.ts` (or a case in `scanner.spec.ts`) with the mock transport: cash
finalise → exactly one `1B 70 00 19 FA`; card finalise → none; split cash legs → one kick at finalisation.

**ACs:** AC-D.9. **Gates:** Playwright locally, CI both legs.

## U-H6 — KR harness extension + exit gate (AC-D.10, AC-D.11)

**Depends on U-H1…U-H5.** **Owns:** `apps/till/web/e2e/kr-instrument.spec.ts` gains the 2-wedge-lines-per-order
scripted variant (scan-path vs tap-path median/p90 in the JSON report); `e2e/hardware.spec.ts` = the AC-D.11
exit gate in a real browser: ring → finalise cash → mock transport saw receipt bytes AND exactly one drawer
kick → Kvitteringer reprint on demand (AC-D.8 again). Verifier runs the gate headless both viewports and records
the verdict; the one physical hardware smoke at first install is an owner-assisted verify step (S-3), logged
here, never a CI gate.

**ACs:** AC-D.10, AC-D.11 (exit gate). **Gates:** full suite locally, CI both legs, verifier smoke.

---

## §9. Transport spike (the SPEC's named handoff)

**S-D1** runs first inside U-H2 per RESEARCH §5: (a) ambient WebUSB/WebSerial declaration compiles against the
real call sites; (b) mock transport captures `1B 40 … 1D 56 42 00` byte-identical to the pinned constant;
(c) secure-context guard flips correctly with/without `navigator.usb`; (d) import-boundary test refuses
`apps/till/server` → `src/device`. PASS = all four; result recorded in U-H2's review verdict (D-1454 pattern).

## §10. Out of scope (carried from SPEC §4)

Kiosk/Electron/Tauri shell · network printers / multi-station · card terminals (items 10/11, human-gated) ·
camera/serial scanner SDKs (wedge only) · float/vekselkasse breakdown (J-26 half) · J-23 digital-delivery half ·
hardware purchase (S-3, owner) · any route-table change beyond the one U-H1 entry (D-107 untouched) · any bind
change (`LISTEN_HOST` stays the literal `127.0.0.1`).

## §11. Integration order

1. **U-H1 and U-H2 in parallel** (disjoint file sets; U-H1 is the only shared-file touch and integrates alone
   first if both are READY — route-table pin conflicts are cheap but serialise per R-2).
2. U-H3, U-H4, U-H5 (U-H4/U-H5 both touch the web app but disjoint files: settings+Receipts vs Tender — may
   run in parallel after U-H2; U-H3 after U-H1).
3. U-H6 last (exit gate).
