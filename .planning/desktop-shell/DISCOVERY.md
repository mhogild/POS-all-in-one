# DISCOVERY: item 12, desktop shell + hardware (cash drawer, USB receipt printer, scanner)

**Level 2 artifact (opportunity).** Owner: product-manager (run by the driver keeper session).
**Written:** 2026-12-22 · **Branch:** `main` (planning-only session) · **Decision:** D-1475 ·
**Status:** asserted under ESCALATION §2 (no approval gate). A reviewer should check it before the
spec relies on it.

**Inputs read:** `ROADMAP.md` (item 12 row, M2 table) · `PROJECT.md` §3 (hardware scope line),
C4 (*web first, desktop shell later; hardware behind a device port from the start, browser-capable
driver first*), §7 · `docs/COMPLIANCE-MAP.md` J-23 (§ 64 nr. 10: a **printer function attached**
unless the customer pre-accepted digital delivery — deferred → item 12) · `docs/ARCHITECTURE.md`
(ports/drivers diagram: device port exists, `browser print` M1 driver, dashed `USB printer ·
drawer — later, desktop shell`) · `apps/till/web/src/ui/Receipts.tsx` (`window.print()` today) ·
`apps/till/server` (LISTEN_HOST `127.0.0.1`) · `BACKLOG.md` B-sku (*"the SKU is not searchable
anywhere yet — item 12 (scanner) is its first reader"*) · `.planning/STRATEGY.md` §2 (card-terminal
and offline deferred; no M2 hardware entry) · `.planning/market-critic/PLAN.md` (all rows DONE or
human-gated — this is the next ROADMAP-order item needing no human). Web: three searches opened
2026-12-22 (HID keyboard-wedge scanners; ESC/POS drawer-kick command `1B 70 00 19 FA` over USB;
WebUSB/WebSerial ESC/POS from Chromium; libraries `WebUSBReceiptPrinter`, `retail-print-kit`).

---

## 0. The honest starting position

- **No participant has touched any screen of ours** (KR1.1/KR1.2 unmeasured, owner interviews not
  run — S-3, the human's). Every claim about café hardware habits below is graded C or lower,
  per STRATEGY §0.
- **Item 12 carries a compliance tail the roadmap row understates:** `COMPLIANCE-MAP.md` J-23 —
  mombek. § 64 nr. 10 wants a printer function attached for receipts unless the customer
  pre-accepted digital delivery, and that half is currently deferred to this item. Item 12 is
  therefore partly a **GA-relevant compliance closure**, not only a convenience milestone. The
  digital-delivery pre-acceptance half remains unscheduled (J-23 §4) — flagged, not decided here.
- **No STRATEGY key result names hardware.** Item 12 borrows **KR1.1** (a scanner removes
  modifier tapping from the timed script) and traces to the **C4 constraint** and **J-23**.
  Stated as weak evidence, as item 8's discovery did.
- **The device port already exists** (ARCHITECTURE diagram: `DEV` with the M1 `browser print`
  driver), so this item is an implementation, not a redesign — the same shape as item 10's
  payment port (R3).

## 1. Framing

### 1.1 Opportunity assessment

| | |
|---|---|
| **Objective** | **O1** (counter speed — scanner shortens the timed order path, KR1.1) and **O2/O3 only via compliance**: J-23 closes § 64 nr. 10's printer-function expectation for a counter that prints receipts. |
| **Key result** | Borrows **KR1.1** (add scanner-driven orders to the scripted 10); traces to PROJECT C4 and COMPLIANCE-MAP J-23. Proposed learning KR: share of counter orders containing a scanned (barcode/SKU) line — measured in the same KR1.1 round, one extra tally column. |
| **Customer problem, in their words** | *"Jeg skal finde varen på skærmen hver gang"* — hunting for a variant in a grid instead of scanning it; and the drawer that doesn't open when the customer pays cash. |
| **Persona** | Mette's counter (STRATEGY §4): one shared device, peak queue; the owner on the same machine for admin. |

### 1.2 The prediction, written down now

| Number | Baseline | Prediction | Instrument |
|---|---|---|---|
| **KR1.1 with 2 scanned lines in the script** | Unknown (no scanner path exists) | Ratio ours ÷ own till **≤ 1.0**, no worse than the tap path | Same Playwright timing harness (`apps/till/web/e2e/kr-instrument.spec.ts`, D-1438), extended with a synthetic wedge burst |
| **J-23 closure** | Browser-print only | A USB ESC/POS print + drawer kick works from the shipped artifact | Device-port unit tests over a mock transport + one manual hardware smoke (hardware purchase is the owner's, S-3 — the code ships with the mock proven) |

## 2. Options

| Option | Shape | Verdict |
|---|---|---|
| **A — Full desktop shell (Electron) with main-process drivers** | New `apps/shell` wrapping the existing till web + admin in a kiosk window; Node-side USB/serial drivers (ESC/POS, drawer kick), auto-start, device permissions handled natively | Feasible but **heaviest**: ~100+ MB runtime, a second app to keep green, and WebKitGTK-class webviews would *not* do WebUSB — Electron's Chromium does, but then the web app could do it itself (option B), so the shell adds only kiosk/autostart |
| **B — No shell: WebUSB/WebSerial driver in the existing PWA** (C4's "browser-capable driver first", taken literally) | The device port gains an ESC/POS-over-WebUSB/WebSerial driver (printer + `1B 70 00 19 FA` drawer kick) and a keyboard-wedge listener for scanners; the till server already binds `127.0.0.1`, which Chromium treats as a **secure context**, so `navigator.usb`/`navigator.serial` are available; udev rule ships in docs | **Recommended core.** Commodity scanners are HID keyboard-wedge — zero drivers, they type the SKU into the focused field; printers/drawers are standard ESC/POS over USB. Proven in the wild by `WebUSBReceiptPrinter` / `retail-print-kit` (opened 2026-12-22). Weakness: a permission prompt per device per origin, and no kiosk/autostart |
| **C — Tauri or other system-webview shell** | Small binary, system WebKitGTK on Linux | **Rejected:** WebKitGTK has no WebUSB/WebSerial; device access would need a Rust command layer — a second codebase/language, violating C4's single-codebase rule |

## 3. Risk retirement (the four big risks)

- **Value** — *retired as far as discovery can:* J-23 gives item 12 a statutory tail (§ 64 nr. 10
  printer function), so it is not a nice-to-have; scanner value is plausible but unevidenced
  (grade C) and rides KR1.1's participant round (the human's, S-3).
- **Usability** — keyboard-wedge scanning is zero-install; WebUSB needs one grant per device per
  origin (acceptable at a fixed counter PC; the grant can be re-granted from a settings line).
- **Feasibility** — the port exists; ESC/POS + drawer-kick bytes are standard; WebUSB/WebSerial
  from a `127.0.0.1` origin works in Chromium; all drivers are mockable, so CI proves everything
  except the physical cable. The till server's `LISTEN_HOST 127.0.0.1` (asserted in the U-A7
  route unit) is what makes the secure-context claim — pinned by a test.
- **Viability** — commodity hardware (USB thermal printer + RJ11 drawer + wedge scanner ≈
  1.500–2.500 kr, grade B/C), no per-device licence, no vendor SDK needed (unlike items 10/11,
  which is exactly why item 12 is the no-human M2 item).

## 4. Narrowing

1. **USB only, one counter device.** Network printers, multi-station setups, and card terminals
   stay out (terminals are items 10/11 and human-gated on sandbox credentials).
2. **Scanner = HID keyboard wedge only** (no camera/serial-mode SDKs). The till gains a
   barcode/SKU lookup reader — B-sku's first reader (`POST`/lookup by SKU or barcode at the till).
3. **Printer/drawer driver behind the device port** with a mock transport in tests; a
   browser-print fallback stays the M1 driver. The shell (kiosk/autostart wrapper) is **optional
   and last** — only if option B's permission prompt proves clumsy in the owner session.
4. **Hardware purchase is the owner's (S-3)** — not needed to build or CI-verify; one manual
   hardware smoke is owed at first install, logged as a verify step in the PLAN.

## 5. Verdict: **VALIDATED, narrowed** — device-port USB drivers in the existing web app first (option B), optional thin shell last, USB-only single counter

Item 12 proceeds to `/spec` on this narrowing. It is the first M2 item that needs no human: no
credentials, no accounts, no purchase to build and prove in CI. SPEC must carry the KR1.1
scanner-script extension and the J-23 printer-function acceptance criterion, and PLAN must keep
the mock-transport proof as the CI gate with the physical smoke marked owner-assisted.

**Decisions:** D-1475 (this verdict + narrowing). **Next:** SPEC.md for item 12
(`.planning/desktop-shell/SPEC.md`), then RESEARCH/PLAN; no lane needed until the first build
unit exists.
