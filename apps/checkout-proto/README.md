# checkout-proto — clickable checkout prototype (lane `proto`, unit U-P1)

A tablet-first till prototype for the usability sessions in
`.planning/checkout-prototype/DISCOVERY.md`. It answers **UQ-1** and **UQ-2** (KR1.1 / KR1.2) and
nothing else.

- **Throwaway evidence, not item 4.** Nothing in the repo's `src/` may import this folder, and this
  folder imports nothing outside itself (a test enforces it). Delete or archive it once the session
  round closes (D-a19). Promoting any of it to production is a decision that has to be logged.
- **The void is a mock.** "Annullér salg (kræver leder)" opens a dialog with one button, **Luk**. It
  changes nothing and is wired to nothing (D-107, S-1).
- **Nothing leaves the device.** No network calls, no web fonts, no analytics. The session log lives
  in `localStorage` and is exported as a file download.
- **No participant identifiers.** The participant code (`P` + two digits) is the only participant
  field and the only text input in the app. The log records viewport, pixel ratio, touch and platform,
  never the browser's identification string.

## Run it

Node 24, from this folder:

```sh
npm ci
npm run dev        # http://127.0.0.1:5174  (Vite dev server)
# or the production build:
npm run build
npm run preview    # http://127.0.0.1:4174
```

Both servers bind to **127.0.0.1 only** with `strictPort: true`; they refuse to start if the port is
taken rather than moving elsewhere. This config never exposes the app on a network. Putting it on a
tablet over a LAN is a step the human takes in their own session (see `SESSION-KIT.md`); there is no
deploy, tunnel or public URL.

Design target: tablet landscape **1180 × 820** and **1024 × 768**, no page scroll.

## Run a session

1. Open `/` (optionally prefilled: `/?p=P03&v=B&b=1`; the parameters prefill, they never skip the form).
2. Enter the **Deltagerkode** (`P01`–`P99`), pick **Blok** (0 = practice, unscored; 1; 2) and
   **Variant**. For blocks 1 and 2 the variant is preselected from the counterbalancing rule (odd code:
   A then B; even: B then A). Tap **Start session**.
3. The top-right corner is the facilitator's. `Ordre O4` (small, grey, read-only) shows the current
   order label. **⋯** opens the facilitator menu: a row **Ordre O4 ◀ ▶** that re-labels the current
   interval (e.g. back to E2 for a re-ring, §5.5), then **Eksportér log (JSON)** and **Afslut session**.
   ◀ ▶ sit inside the menu, not on the bar, so a participant cannot mis-tap them; the menu stays open
   while you press ◀ ▶ and closes on Escape or a tap outside it. All of it logs as zone `facilitator`.
   Because ◀ ▶ re-label the *whole* current interval, a ◀ ▶ tap while a finalised sale is on screen
   moves **that sale** to the new label: use it only to correct that sale's label. To skip an order,
   tap **Næste ordre** first, *then* open **⋯** and tap ▶.
4. The participant works the till; **Næste ordre** (after each finalised sale) starts the next interval.

## Export a log

- **⋯ → Eksportér log (JSON)** at any time, or **Afslut session → Eksportér log (JSON)** at the end.
- The file is named `session-P03-A-b1-20261001T1012.json` (local time at Start).
- The log is autosaved to `localStorage` (`checkout-proto.log.current`) after every event. If the tab
  is reloaded or closed before an export, the start screen offers **Eksportér forrige session**.
  Starting a new session overwrites it, so export first.

## Score a log

```sh
npm run score -- path/to/session-P03-A-b1-20261001T1012.json [more.json ...]
```

Prints the `ScoreResult` JSON of DISCOVERY.md §6.4: per-order discrepancies (`item`, `variant`,
`modifier`, `quantity`, `tender`), `durationMs` (first qualifying tap → Afslut salg), the E2 behaviour
code, and the summary (`discrepancyRate` = KR1.2, `medianDurationMsTypical` = KR1.1 numerator over
O1–O10, `wrongTender`). Block 0 (practice) logs are refused. `preFinalCorrections` is a **heuristic**
count. A walkthrough by an agent or the team is heuristic evidence and is never a KR1.1/KR1.2 result.

## Tests

```sh
npm run typecheck
npm test           # Vitest: catalogue, script key, logger, engine, scorer, rendered UI, boundaries, CLI
npm run test:e2e   # Playwright (Chromium) against `vite preview` on 127.0.0.1:4174
```

First run of the browser suite needs `npx playwright install chromium`. `e2e/look.spec.ts` writes
screenshots of the key states to `e2e-screens/` (git-ignored) for a visual check.

## Layout of the code

| Path | What |
|---|---|
| `src/catalogue/menu.ts` | The 46 items / 20 option groups of §2, as typed data (øre, incl. moms) |
| `src/catalogue/pricing.ts` | Defaults, §2.2 selection rules, canonical form, prices, `62,00 kr` formatting |
| `src/script/key.json` | The 12 scripted orders and both block sequences (§3) |
| `src/till/engine.ts` | Till behaviour for A and B, finalisation, void mock, all semantic log events |
| `src/log/` | Session log types (§6.1–6.2), logger (seq/t/firstTapT), localStorage + download |
| `src/scoring/score.ts` | `score(log, key, catalogue)` (§6.4) |
| `src/ui/` | React screens: start, till (shared layout + A sheet / B rail), end |
| `src/copy.ts` | All Danish copy. §5 strings are verbatim; `(proto)` marks copy DISCOVERY.md did not give |

## Deviations from DISCOVERY.md (and why)

- **Variant A: an open sheet also blocks the basket** (tender, Ryd ordre, Afslut, line taps), logged as
  `tap.blocked {reason:'sheet-open'}` with zones `tender`/`basket`/`finalise`/`basket-line`. §4.2 only
  names grid and tabs; without this, a tender + Afslut while configuring would finalise a sale and
  silently drop the item being configured.
- **Tap zone `other`.** A raw pointerdown on no zone (the gaps between panels) is logged with zone
  `other`, target `none`. It never counts as a KR1.1 first tap.
- **Column widths 276 / 252 px** (§4.1 says ≈ 264 / 240) so that three chips per row fit Danish labels
  at 15 px; tiles measure 172 × 165 (1180 × 820) and 137 × 152 (1024 × 768).
- **Basket lines wrap** instead of truncating, so every modifier stays readable; lines grow past 64 px
  when needed. Chip labels get display-only soft hyphens (`Laktose-fri`) for the same reason.
- **`ScoreResult.notes`** is an added field carrying the heuristic / evidence caveats.
- **Facilitator ◀ ▶ clamp** to the sequence; at the end of the sequence `Næste ordre` gives label
  `null` (scored as unlabelled).
- **Re-labelling rewrites the current interval.** ◀ ▶ give every event since the interval's
  `order.started` the new label, including a sale already finalised in it (so an O6 rung under O5 is
  fixed live, even in the locked state). The `facilitator.label_set` event keeps from/to as the audit
  trail, and the rewritten log is what is autosaved. The scorer applies the same rule when reading a
  log: an interval with a `label_set` takes the last one's `to`; an interval without one keeps each
  event's own label, so labels edited by hand still count. Logs from 534b341 (before the rewrite) are
  corrected this way. A re-label after a sale in the same interval adds a line to `notes`.
- **E2 coding window.** `blockedEditTaps` counts only taps on a locked basket line (§3 (a));
  grid/tab taps on the locked screen are `blockedOtherTaps`. Both, and the void-mock opens, count only
  between the first E2 sale and the finalisation of the next E2 sale, so a void opened on the re-ring
  cannot make it `void-and-rering`.
- **`quantity` discrepancies** are one per item, with total expected/actual counts. `extraSales` is
  counted for typical labels only (§6.4 step 7); further E2 sales are `e2.laterSales`.
- **`PROTO_E2E_PORT`** overrides the e2e preview port (default 4174) so the suite can run while
  another worktree holds 4174; it is still 127.0.0.1 with `strictPort`.
- **Variant A never blocks silently.** A tap the open sheet blocks shows the toast "Tryk Tilføj eller
  Annullér først." (logged `toast.shown {id:'sheet-open'}`) and pulses Tilføj / Annullér for 150 ms —
  only for taps blocked by the sheet that is open now; the counter resets on every sheet open, so a
  later sheet never replays the pulse (identical stimulus for every participant).
  Toasts sit over the item grid so they never cover the option column or the basket.
- **Tile labels never break mid-word.** `hyphens: manual` with display-only soft hyphens for Danish
  compounds (`src/ui/parts.tsx`); Chrome's automatic hyphenation was tried and broke words wrongly
  (`jordb-ær`). A label that needs a 3rd line drops from 17 to 15 px. Four items have a display-only
  `tileLabel` because even 15 px needs 3 lines at 1024 × 768: Kyllingesandwich, Serranosandwich,
  Avocadosandwich, Smoothie jordbær-banan. Ids, canonical labels, prices, basket lines and scoring
  are unchanged.
- **Variant B segments are exactly 56 px** (§4.3) and never grow out of their tile. The default
  segment is drawn like the others, with a small dot before its price ("• 55") as its "standard"
  marker, so it does not read as already selected. Variant groups whose option labels are longer than
  Lille / Stor (Toast: "Skinke & ost" / "Ost & tomat") use a compact 13 px segment layout that wraps
  between words; option ids and labels in logs and on the basket line are unchanged.
- **Variant A edit footer:** Fjern linje has its own full-width row above Annullér / Gem. To keep every
  option visible at 1024 × 768 without widening the column, edit mode uses a more compact footer
  (44 px stepper and Fjern linje, 56 px Annullér / Gem) and tighter group headers. Add mode is unchanged.
- **Variant B rail header** names the line: "Linje 2 · Caffe latte" (position in the basket).

## Copy not given by DISCOVERY.md (marked `(proto)` in `src/copy.ts`)

Empty basket "Tryk på en vare for at starte.", the multi-group cap " · maks. N", start-screen title,
code help text, block caption "0 · Øvelse", the schedule line, the recovery note, the end screen, the
sheet-open toast "Tryk Tilføj eller Annullér først.", the rail title "Linje N · …", the four tile
labels above, and aria-labels (Færre / Flere, Ordrelabel tilbage / frem, Ret ordrelabel, Mere).
Review them with the session kit.
