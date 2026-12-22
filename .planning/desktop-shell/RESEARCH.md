# RESEARCH: item 12, desktop shell + hardware — USB ESC/POS printer + drawer kick + keyboard-wedge scanner in the existing till PWA

**Level 2 artifact (phase 2b, read-only exploration).** Owner: tech-lead (run by the driver keeper session).
**Written:** 2026-12-22 · **Branch:** `main` (planning-only session) · **Decision IDs:** D-1477 (range D-1477…D-1480
reserved for this phase; next free after D-1476) · **Input:** `.planning/desktop-shell/SPEC.md` (AC-D.1…AC-D.11,
on `main` @ e0fb616, D-1476) + `DISCOVERY.md` (VALIDATED, NARROWED, D-1475).

Everything below was verified against `main` @ e0fb616 by reading the code. Line references are to that head.

---

## 1. The server lookup half (AC-D.1/AC-D.2) is a pure read of existing tables

- **No lookup-by-SKU function exists yet** — `src/catalogue/products.ts` has `setVariantSku` (:1111),
  `archiveVariant`/`restoreVariant` (:1034/:1043), price/VAT history, but no reader by `sku`. U-H1 adds one
  query: `catalogue_variant WHERE company_id=$1 AND sku=$2 AND archived_at IS NULL`, joined to
  `catalogue_product` (`archived_at IS NULL`, carries `available`, `name`, `vat_code`) — the tenancy rule is
  `company_id` on both tables, so a foreign-tenant code is simply no row → 404, same as every other route.
- **`normaliseSku` throws, it does not return null, on a bad code** (`src/catalogue/sku.ts:16`): `INVALID_SKU`
  for charset/length violations, `null` only for the empty string. AC-D.1's "empty or over-length → 400" is
  therefore: empty string → 400 without touching the DB; a `CatalogueError('INVALID_SKU')` from
  `normaliseSku` → 400. A well-formed but unknown code → 404 with a Danish support string. Three distinct
  outcomes, three tests.
- **Availability is a product flag** (`catalogue_product.available`, `setProductAvailable` :1194, U-T14's
  86-item). AC-D.2 needs no new query — the lookup response carries `available` from the product row and the
  till web refuses with the existing `PRODUCT_UNAVAILABLE` string (`src/checkout/errors.ts`), exactly as the
  U-T14 tile path does.
- **The route fits the existing pattern with zero new surface class:** `apps/till/server/routes.ts` exports
  `ROUTES` (:203, frozen, pinned entry-for-entry by `tests/checkout/till-server/server.test.ts`), route modules
  live in `apps/till/server/routes/` (`kitchen.ts` is the template: bearer, register-scoped, read-only where
  possible). AC-D.1 adds **one** `GET /api/catalogue/lookup` entry + one route module + the pin entry — the
  same integration shape as U-K3, which merged clean. Header comment of `routes.ts` must gain one line
  (adding a route there is a review event; the pin test is updated in the same unit). Read-only: zero journal
  rows, zero writes — the day-end refusal pattern (D-938).
- **DTO lives in the shared contract:** `apps/till/web/shared/api.ts` (imported by both server and web, e.g.
  `ReceiptLinesDto` from U-T16), so server and web cannot drift on the lookup response shape.

## 2. The device-port half (AC-D.4…AC-D.9) is client-side only — with one real toolchain finding

- **`navigator.usb` / `navigator.serial` are NOT in TypeScript's DOM lib.** Root `package.json` and
  `apps/till/web/package.json` carry no `@types/w3c-web-usb` / web-serial types, and
  `apps/till/web/tsconfig.json` uses `lib: ["ES2023", "DOM", "DOM.Iterable"]`. So U-H2 must ship a **local
  ambient declaration** (`apps/till/web/src/device/webusb.d.ts` or a `src/device/usb-types.d.ts`) covering
  exactly the surface used — `navigator.usb.getDevices/requestDevice`, `USBDevice.open/close/selectConfiguration/
  claimInterface/transferOut`, `navigator.serial.getPorts/requestPort`, `SerialPort.open/readable/writable` —
  and nothing more. Do NOT add the `@types/w3c-*` packages: an unpinned third-party type package over the
  security-critical call surface is exactly the F-5 pattern from D-26 (unpinned deps silently changing what a
  gate accepts). A hand-written minimal declaration is pinned by our own tests.
- **Secure context:** `apps/till/server/server.ts:52` declares `LISTEN_HOST = '127.0.0.1'` as a plain literal,
  AST-pinned by `tests/catalogue/admin/server.test.ts` and the till server's own pin. Chromium treats
  `http://127.0.0.1` as a secure context, so `navigator.usb` exists there — AC-D.6's guard is
  `typeof navigator.usb !== 'undefined'`, and the AST pin on the literal is what makes the claim true. No bind
  change, no test weakens.
- **ESC/POS bytes (AC-D.5), pinned exactly:** initialise `1B 40` (`ESC @`), receipt text as UTF-8 with `0A` line
  feeds, full cut `1D 56 42 00` (`GS V 66 0`), drawer kick `1B 70 00 19 FA` (`ESC p 0 25 250`) on the printer's
  RJ11 pass-through — the same channel, one `transferOut` per command group. The `mockTransport` records
  every `transferOut` buffer; the unit test pins the concatenated byte sequence for a known receipt and for a
  drawer kick, byte-for-byte. (Byte constants cross-checked against the ESC/POS references opened in discovery,
  D-1475.)
- **Where the port lives:** SPEC says new `src/device/`. That is fine for the *port interface + drivers* as
  long as an **import-boundary test** pins that only `apps/till/web` imports `src/device` (the n1-guard pattern
  from D-796/D-867 that keeps `src/staff` out of `apps/` except reviewed exceptions — here the reviewed
  exception is the reverse direction: `src/device` is browser-only and must never be imported by
  `apps/till/server` or any `src/` service module, so no Node code path can ever reach a USB handle).
- **Call-site discipline (AC-D.4):** `Receipts.tsx:249-250` is the only `window.print()` today
  (`data-testid="receipt-print"`); the post-sale receipt screen reuses the same component. Rerouting it through
  `port.print(receiptText)` plus the cash-tender hook in `Tender.tsx` (the confirmed-cash branch around
  :31-34/:102) are the only two call sites. An import-boundary test pins that no other file calls
  `window.print` directly.
- **Drawer-kick timing (AC-D.9):** the hook goes on the *confirmed cash tender* path — after the sale is
  journalled (journal-first rule), once per finalised cash sale, never per payment leg, never on card/manual,
  and a drawer failure never fails the sale (console + Danish notice line only).

## 3. The scanner half (AC-D.3) is a DOM listener, not a driver

- Keyboard-wedge scanners are HID keyboards: they emit ordinary `keydown` events plus a terminating Enter. The
  listener (new `apps/till/web/src/ui/useScanListener.ts` or inside `Till.tsx`) accumulates `key.length === 1`
  characters, resets on any non-printable key, and fires only on Enter with buffer length ≥ 3 **and** event
  target not `input`/`textarea`/`select`/`contentEditable` — so the PIN pad (`PinPad.tsx`) and every form
  field are never mistaken for a scan (SPEC §6.2 collision rule).
- On fire it calls the new `api.lookup(code)`; on hit `api.addLine({ productId, variantId, quantity: 1 })`
  through the existing path (`apps/till/web/src/api/http.ts:58`, `Till.tsx` addLine call sites); on miss a
  Danish error line ("ingen vare med den kode") and nothing is added. The API layer is dual: `http.ts` for
  the real server, `fake.ts` for the `/preview/till/` fake-data mode (U-K… preview pattern) — both gain
  `lookup`, keeping preview mode honest.
- **e2e proof (AC-D.3, V):** `apps/till/web/e2e/scanner.spec.ts` dispatches a synthetic wedge burst
  (`page.keyboard.type('SKU-1')` + Enter — Playwright produces exactly the HID event stream) on the order
  screen in both viewports, asserts the line appears, and a miss burst asserts the error line and no line.

## 4. KR harness extension (AC-D.10/AC-D.11)

- `apps/till/web/e2e/kr-instrument.spec.ts:297` is the single 13-order timing test (10 baseline + 3
  kitchen-bound). AC-D.10 adds a scripted variant with 2 wedge-scanned lines per order via
  `page.keyboard.type`, reporting scan-path vs tap-path median/p90 in the same JSON report. The exit gate
  AC-D.11 is a real-browser test in `scanner.spec.ts` (or `hardware.spec.ts`): ring → finalise cash → mock
  transport saw receipt bytes + exactly one `1B 70 00 19 FA` → Kvitteringer reprint on demand. The mock
  transport in e2e is the same `mockTransport` the unit tests use, injected via a `window.__posDeviceMock`
  hook the device module checks when present (test-only seam, documented; never present in production).

## 5. Spike plan (runs inside the first build unit, per SPEC's handoff)

**S-D1 — transport spike (RUNS FIRST inside U-H2, result recorded in its review):** a temporary vitest over
the real module graph proving (a) the ambient WebUSB declaration compiles against the real call sites,
(b) `mockTransport` captures `ESC @ … GS V 66 0` byte-identical to the pinned constant, (c) the secure-context
guard reports unavailable when `navigator.usb` is absent (jsdom default) and available when stubbed, and
(d) the import-boundary test refuses `apps/till/server` → `src/device`. PASS criteria are those four; the
shipped assertions stay with U-H2 (deleted temporary copy), same pattern as S-K1 (D-1454).

## 6. What is deliberately NOT researched here

Physical hardware behaviour (cable, real printer) — owner-assisted smoke at first install, S-3, recorded as a
PLAN verify step, never a CI gate (D-1475 narrowing #5). Kiosk shell — out of SPEC §4. Card terminals — items
10/11, human-gated.
