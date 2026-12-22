# SPEC: item 12, desktop shell + hardware — USB ESC/POS printer + drawer kick + keyboard-wedge scanner, in the existing till PWA (option B)

**Author:** product-manager, 2026-12-22 · **Branch:** `main` (planning-only session) ·
**Decision IDs:** D-1476 (this SPEC), building on D-1475 (discovery) · **Advisor questions:** none new; S5 set unchanged.
**Inputs:** `.planning/desktop-shell/DISCOVERY.md` (verdict **VALIDATED, narrowed**, D-1475, on `main` @ 8664072);
`ROADMAP.md` item 12 row + M2 table; `PROJECT.md` §3, C4 (*web first, hardware behind a device port from the start,
browser-capable driver first*); `docs/COMPLIANCE-MAP.md` J-23 (§ 64 nr. 10 printer function, deferred → item 12),
J-24 (receipt printable on demand — *printing* is item 12), J-26 (cash drawer; float half unscheduled);
`docs/ARCHITECTURE.md` (device port exists as a diagram node with the M1 `browser print` driver; no device code under
`src/` yet); `apps/till/server/server.ts:52` (`LISTEN_HOST = '127.0.0.1'` literal, pinned by AST tests in
`tests/catalogue/admin/server.test.ts` and the till server's own pin); `apps/till/web/src/ui/Receipts.tsx:250`
(`window.print()` on `data-testid="receipt-print"`); `src/catalogue/sku.ts` + `src/catalogue/products.ts:1111`
(`catalogue_variant.sku`, migration `0016`, `normaliseSku` uppercases + CHECK charset, `setVariantSku`);
`apps/till/server/routes.ts` (pinned route table, bearer model, route-module pattern `routes/kitchen.ts`);
`apps/till/web/src/ui/Till.tsx:521,716` (`api.addLine` with `productId`/`variantId`); `src/checkout/errors.ts`
(`PRODUCT_UNAVAILABLE` from U-T14); `apps/till/web/e2e/kr-instrument.spec.ts` (D-1438); `docs/CONTRACT.md` v1.36.0.
**Next:** `/research` (tech-lead) — the WebUSB/WebSerial transport spike in PLAN §9. **Status:** asserted under
ESCALATION §2; no approval gate. A reviewer checks it before research relies on it.

This SPEC is **one opportunity**: *"counter hardware works from the shipped web app — scan a code to add the line,
print the receipt on the attached printer, kick the cash drawer on a cash sale — with no shell, no second codebase,
USB-only, one counter device."* It is not a kiosk shell, not a network printer, not a card terminal (§4).

**AC numbering:** new series **AC-D.1…AC-D.12** (no earlier item-12 ACs exist). Tags: **(T)** proven by an in-process
test · **(V)** proven by the verifier on the rendered till in a real browser (D-388) · **[B]** blocked on a named
dependency (§7).

---

## 1. Trace: objective, key result, instrument, discovery verdict

| | |
|---|---|
| **Objective** | **O1** — counter speed: a scanner removes variant-hunting taps from the timed order path (PROJECT §2, STRATEGY O1). Secondary: **J-23/J-24 compliance closure** — § 64 nr. 10 wants a printer function attached for receipts (unless digital delivery was pre-accepted — that half is unscheduled, COMPLIANCE-MAP §4) and nr. 11 wants the receipt printable on demand; both land here. |
| **Key result** | **KR1.1** extended: the scripted 10 orders gain scanned (wedge-burst) lines; ratio ours ÷ own tap-path **≤ 1.0** on the same harness. Plus the learning KR proposed in DISCOVERY §1.1: share of counter orders containing a scanned line — tallied in the human's KR1.1 participant round (S-3, not ours). |
| **Instrument** | (a) `apps/till/web/e2e/kr-instrument.spec.ts` extended with a synthetic wedge burst (AC-D.11); (b) device-port unit tests over a mock transport pinning the exact ESC/POS bytes (AC-D.5); (c) the verifier's real-browser pass (AC-D.3, AC-D.8, AC-D.9). |
| **Discovery verdict** | **VALIDATED, narrowed** (D-1475): option B — ESC/POS-over-WebUSB/WebSerial driver + keyboard-wedge listener **inside the existing PWA** (`127.0.0.1` is a Chromium secure context, so `navigator.usb`/`navigator.serial` exist); USB-only, single counter; Tauri rejected (WebKitGTK has no WebUSB — second codebase, violates C4); thin kiosk shell optional and last (out of this SPEC, §4). This SPEC does not reopen it. |

## 2. Problem and why now

*"Jeg skal finde varen på skærmen hver gang"* — today the only way to add a variant is hunting the grid (B-sku:
the SKU is not searchable anywhere yet; item 12's scanner is its first reader), the receipt prints via
`window.print()` to whatever the OS picks (no attached printer function, J-23 open), and the cash drawer does not
open on a cash sale (J-26 deferred here). Why now: it is the first M2 item that needs **no human** — no sandbox
account (item 10), no certificate (item 16), no purchase to build and CI-prove (hardware purchase is the owner's,
S-3; CI proves the drivers over a mock transport). The device port it plugs into already exists as the architecture's
DEV node, so this is an implementation, not a redesign — the same shape as item 10's payment port.

## 3. Acceptance criteria

**Scanner reader — server lookup.**

- **AC-D.1 (T)** `GET /api/catalogue/lookup?code=<code>` — `auth: 'bearer'`, added to the pinned route table in
  `apps/till/server/routes.ts` (route-module pattern of `routes/kitchen.ts`). The code is normalised exactly like
  `normaliseSku` (`src/catalogue/sku.ts`: trim, uppercase, charset/length CHECK) — **barcode and SKU are the same
  field** (`catalogue_variant.sku`); that is the resolved reading of DISCOVERY §4.2. Returns the active (non-archived)
  variant's `{ variantId, productId, description, priceMinor, vatCode, available }` plus the product's open option
  groups, or **404** with a Danish support string when no active variant holds the code. Read-only: zero journal
  rows, zero writes (day-end refusal pattern, D-938). Empty or over-length `code` → 400. Foreign-tenant code → 404
  (tenancy rule, same as every other route).
- **AC-D.2 (T)** A lookup hit respects availability: a variant whose product is Udsolgt (U-T14) returns
  `available: false` and the till refuses to add it with the existing `PRODUCT_UNAVAILABLE` string — the scanner is a
  reader, not a bypass.

**Scanner reader — till web.**

- **AC-D.3 (V)** A global keydown listener in the till app accumulates printable characters; a burst terminated by
  **Enter** (the wedge suffix) with length ≥ 3, captured when the event target is **not** an `input`/`textarea`/
  `select` (so manual typing in the PIN pad or any field is never mistaken for a scan — resolved collision rule, §6.2),
  triggers AC-D.1. On hit the line is added through the existing `api.addLine` path (Till.tsx:521/716) with quantity 1
  and the product's default options; on miss a Danish error line shows ("ingen vare med den kode") and nothing is
  added. Proven in a real browser by dispatching a synthetic wedge burst (keydown sequence ending in Enter) on the
  order screen, both viewports; the till e2e suite gains `scanner.spec.ts`.

**Device port — printer + drawer.**

- **AC-D.4 (T)** A device port interface (new `src/device/` module, exported only through named exports like
  `src/catalogue/`'s boundary rule): `print(receiptText: string): Promise<void>` and `openDrawer(): Promise<void>`.
  Two drivers implement it: `browserPrint` (the M1 behaviour — `window.print()` — stays the default and the fallback)
  and `escpos` (USB, §6.3). The till web selects the driver from a settings line (AC-D.7); every call site goes through
  the port, never the driver — pinned by an import-boundary test.
- **AC-D.5 (T)** The `escpos` driver emits the pinned byte sequence over its transport: initialise (`ESC @`), the
  receipt's lines as UTF-8 text with `LF`, cut (`GS V 66 0`… standard full cut), and for the drawer the kick
  **`ESC p 0 25 250` (`1B 70 00 19 FA`)** on the printer's RJ11 pass-through (the standard wiring — resolved, §6.3).
  A `mockTransport` records bytes; a unit test pins the exact sequence for a known receipt and a drawer kick.
- **AC-D.6 (T)** Secure-context guard: the `escpos` driver only initialises when `navigator.usb` (or
  `navigator.serial`) exists — i.e. on the `127.0.0.1` origin in Chromium; anywhere else it reports unavailable and the
  port falls back to `browserPrint`. A test pins that `apps/till/server/server.ts` declares
  `export const LISTEN_HOST = '127.0.0.1'` as a plain literal (the AST pin pattern already used in
  `tests/catalogue/admin/server.test.ts`), because that literal is what makes the secure-context claim true.
- **AC-D.7 (V)** A "Hardware" line in the till web (settings area, Danish strings, both viewports) lists paired USB
  devices via `navigator.usb.requestDevice`/`getDevices` (one grant per device per origin — accepted, DISCOVERY §3),
  shows the selected printer, and offers "Udskriv via browser" (fallback) vs "Udskriv via USB-printer". Selection
  persists in the PWA's local storage only — no server state, no secret.
- **AC-D.8 (V)** The Kvitteringer screen's print button (`Receipts.tsx`, `data-testid="receipt-print"`) calls
  `port.print(receiptText)`: with the USB printer selected the bytes go to the device (e2e with the mock transport
  proves the call path and the byte stream); with fallback it is today's `window.print()`. Same for the post-sale
  receipt screen. J-24's "printable on demand" is this button on the attached printer.
- **AC-D.9 (V)** On a confirmed **cash** tender (Tender.tsx cash path) with the drawer enabled, the port calls
  `openDrawer()` once per sale (never per payment leg — one kick per finalised cash sale), and never on card/manual.
  Failure to open the drawer never fails the sale (logged to console, Danish notice line) — the sale is journalled
  regardless (journal-first rule).

**KR instrument + exit gate.**

- **AC-D.10 (T)** `apps/till/web/e2e/kr-instrument.spec.ts` gains a scripted variant with 2 wedge-scanned lines per
  order; the harness reports scan-path vs tap-path median/p90 alongside the existing numbers, and writes them to its
  JSON report. (The KR1.1 participant ratio itself stays the human's, S-3.)
- **AC-D.11 (V)** **Exit gate — J-23/J-24 on the rendered artifact:** in a real browser, ring an order, finalise with
  cash, and verify on the mock transport that (a) the receipt bytes went to the USB printer and (b) one drawer kick
  fired; then open Kvitteringer and reprint on demand (AC-D.8). CI proves the driver over the mock transport; **one
  physical smoke on real hardware is owed at first install and is owner-assisted** (hardware purchase S-3 — recorded as
  a verify step in the PLAN, not a CI gate).

## 4. Out of scope (this SPEC)

Kiosk/Electron/Tauri shell (option A/C — rejected/optional-last per D-1475) · network printers and multi-station setups ·
card terminals (items 10/11, human-gated on sandbox credentials) · camera or serial-mode scanner SDKs (wedge only) ·
the float/vekselkasse coin-and-note breakdown (J-26 half — unscheduled, COMPLIANCE-MAP §4) · J-23's digital-delivery
pre-acceptance half (unscheduled) · hardware purchase itself (S-3, the owner's) · any change to the route table's
S-1 surface (no correction route, D-107 untouched) · any bind change (`LISTEN_HOST` stays literal 127.0.0.1).

## 5. Compliance and security posture

- J-23 (§ 64 nr. 10): this SPEC closes the *attached printer function* half on the shipped artifact (AC-D.11); the
  digital-delivery pre-acceptance half stays unscheduled and is flagged in COMPLIANCE-MAP §4 — not decided here.
  J-24 (nr. 11): print-on-demand = AC-D.8. J-26 (nr. 14): drawer kick = AC-D.9; float breakdown stays open.
- Security: the USB grant is per-device per-origin and re-grantable from the settings line; no new server route beyond
  the read-only AC-D.1 (bearer, tenancy-scoped, zero journal writes — same posture as U-T16's read-only lines route,
  security PROCEED e0b10bd). No secret, no key, no new bind, no new event type — **no migration, no contract bump**
  (the scanner reads existing `catalogue_variant.sku`; the device port is client-side). D-107 untouched.
- PII: a scanned code is a product code, not customer data; lookup responses carry product fields only.

## 6. Open questions (load-bearing ones resolved; the rest stated)

1. **Barcode vs SKU (resolved):** one code field — `catalogue_variant.sku`; the scanner's barcode *is* the SKU,
   normalised identically (AC-D.1). No second barcode column (reversal: cheap, one query).
2. **Wedge vs manual typing (resolved):** the scan listener only fires on Enter-terminated bursts of length ≥ 3 whose
   target is not a form field (AC-D.3). A staff member typing a SKU into a search field is unaffected.
3. **USB transport (resolved, most defensible reading):** WebUSB first (thermal printers expose a USB interface),
   WebSerial as fallback for serial-wired printers/drawers; both behind the one port and the one mock transport
   (AC-D.4/AC-D.5). If neither exists, fallback to browser print (AC-D.6).
4. **Drawer wiring (resolved):** kick via the printer's RJ11 pass-through (`1B 70 00 19 FA` on the same channel) —
   the standard ESC/POS wiring; a standalone serial drawer is out of scope (USB-only narrowing).
5. **KR1.1 participant ratio:** the human's (S-3) — the harness extension (AC-D.10) is ours, the barista round is not.

## 7. Dependencies and integration risks

| Dependency / risk | State on `main` | Handling |
|---|---|---|
| `catalogue_variant.sku` + `normaliseSku` (migration `0016`, U-T14) | ✅ on `main` | AC-D.1 reads it; no migration needed |
| Pinned route table + bearer model (`routes.ts`) | ✅ 26 pinned routes | AC-D.1 adds one read-only bearer route; route-table pin updated in the same unit |
| `LISTEN_HOST` literal + AST pin | ✅ `server.ts:52` + tests | AC-D.6 cites the pin; no change |
| `window.print()` receipt button | ✅ `Receipts.tsx:250` | AC-D.8 reroutes it through the port |
| Cash tender path | ✅ `Tender.tsx` | AC-D.9 hooks the confirmed-cash branch |
| KR timing harness | ✅ `kr-instrument.spec.ts` (D-1438) | AC-D.10 extends the script only |
| Mock-transport proof in CI | ⚠️ new pattern | AC-D.5 — jsdom/happy-dom unit tests, no hardware in CI (D-1475 narrowing #5) |
| Physical hardware smoke | ❌ owner-assisted (S-3) | PLAN verify step at first install, not a CI gate |

---

## 8. Definition of Ready — asserted item by item (verified by tech-lead at assignment)

- ✅ Traces to O1 + KR1.1 with the named instrument (harness extension AC-D.10) and to J-23/J-24/J-26 via COMPLIANCE-MAP.
- ✅ DISCOVERY verdict *validated* (D-1475), narrowing carried verbatim into §4.
- ✅ Four risks retired/accepted: value (J-23 statutory tail; scanner value grade C, accepted, rides S-3 round),
  usability (zero-install wedge; one grant per device, accepted), feasibility (port exists, ESC/POS standard, mockable —
  AC-D.5), viability (commodity hardware ≈ 1.500–2.500 kr, no licence, no vendor SDK).
- ✅ ACs numbered, testable, tagged (T)/(V), exit gate named (AC-D.11).
- ✅ Out of scope stated (§4); dependencies and integration risks named (§7).
- ⚠️ **Integration risk named:** the device port is client-side only — no migration, no contract bump, one read-only
  bearer route; the only shared-file touch is the route table pin, which integrates like U-K3's did.
