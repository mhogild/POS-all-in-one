# FINDINGS.md: checkout prototype, heuristic usability pass

> **HEURISTIC — agent walkthrough, NOT participant evidence. KR1.1 and KR1.2 remain unproven until real baristas run SESSION-KIT.md.**
>
> No barista, proxy or human used the till for this file. An agent drove a headless browser along
> the *known* correct path. Tap counts are a floor, not a measurement of people. Times come from a
> stated model, not a stopwatch. No number in this file may be reported as a KR1.1 ratio, a KR1.2
> rate, or a UQ-2 result.

**Author:** agent heuristic pass, 2026-10-01. **Build examined:** `apps/checkout-proto` at `534b341`
(worktree `proto-u1-verify`), served by `npm run preview` on 127.0.0.1:4174 only, and stopped
afterwards. **Inputs:** `DISCOVERY.md` §2–§7, `SESSION-KIT.md` §4–§8, `STRATEGY.md` §3 (I4, I7), §5
(KR1.1, KR1.2), §6 (UQ-1, UQ-2) and §7.

---

## 1. Method

| Step | What was done | Tooling |
|---|---|---|
| Walkthrough | All 12 block-1 orders (`O1 O2 O3 O4 E1 O5 O6 O7 O8 E2 O9 O10`) in **one session per variant**: A as `P97`, B as `P98` (odd and even codes, so counterbalancing preselects the variant). Viewport 1180 × 820. Each order used the **minimal correct tap path** I could find (§2.1), driven by `data-log-id` selectors. | Playwright 1.63 Chromium (the app's own devDependency), script `scratchpad/walk.mjs` |
| E1 / E2 | E1: the original order was entered, then corrected at the cue point, then tender and finalise. E2: finalise the original, then (a) tap a locked line, (b) open and close the void mock, (c) tap Næste ordre, tap ◀ on the facilitator strip, and ring a full corrected sale. | same |
| Scoring | Each session's log was exported through the facilitator menu (⋯ → Eksportér log) and run through `npm run score`. Tap counts were also recounted from the raw log (zones `tabs, grid, column, basket, tender, finalise`, reset at `order.started`). | `scripts/score-cli.ts` |
| Time model | KLM-style estimate per order (§2.2). | `scratchpad/klm.mjs` |
| Accessibility | axe-core (`@axe-core/playwright` 4.13, tags wcag2a/aa, wcag21a/aa, wcag22aa, best-practice) on the start screen, the empty till, the open sheet or rail, ready-to-finalise, locked, and the void mock. Bounding boxes of every interactive element were measured. All 28 configurable items were opened to check that the option column never scrolls. Computed contrast was checked for key text. Every state was run at **1180 × 820 and 1024 × 768** in both variants. | `scratchpad/a11y.mjs`, `trunc.mjs`, `shots2.mjs` |
| Design | I reviewed about 25 screenshots: the sheet, the rail, Frokost at 1024, Kage at 1024, the locked state, the toast and the void mock. | screenshots in the session scratchpad `walk/` and `a11y/` (untracked) |

**What this method cannot see:** listening and recall, hesitation, mis-taps, wrong mental models,
reading the order card, the real tablet's latency and touch accuracy, and fatigue across 22 orders.
Those are the things the participant round exists to measure.

---

## 2. Results

### 2.1 Tap counts and time-on-task, per order × variant (1180 × 820)

The tap count runs from the first tap to **Afslut salg**, inclusive. That is the interval KR1.1
counts (DISCOVERY §6.3). Every count below was re-derived from the exported log and matched the
driver's own count exactly.

| Order | What makes it hard | **A taps** | A est. s (range) | **B taps** | B est. s (range) | B ÷ A time |
|---|---|---:|---|---:|---|---:|
| O1 | single item, default size | **4** | 1.7 (1.3–2.3) | **3** | 1.2 (0.9–1.6) | 0.71 |
| O2 | size + milk | **6** | 3.5 (2.6–4.5) | **4** | 2.1 (1.6–2.8) | 0.60 |
| O3 | qty 2, 2 categories, size | **9** | 5.8 (4.2–7.6) | **6** | 3.9 (2.9–5.1) | 0.67 |
| O4 | 3 modifiers on one line | **7** | 4.4 (3.2–5.7) | **6** | 3.9 (2.9–5.0) | 0.89 |
| O5 | removal "uden tomat", 2 categories | **8** | 5.8 (4.2–7.5) | **7** | 5.3 (3.8–6.9) | 0.91 |
| O6 | two of the same with different mods, qty 2 | **10** | 6.5 (4.6–8.4) | **8** | 5.7 (4.1–7.4) | 0.88 |
| O7 | size + milk + syrup, 2 sized items | **10** | 7.3 (5.2–9.4) | **7** | 5.8 (4.2–7.5) | 0.79 |
| O8 | qty 3 + topping, splash, 2 bread add-ons, 3 categories | **16** | 11.2 (8.0–14.5) | **13** | 9.9 (7.1–12.8) | 0.88 |
| O9 | 3 items, 2 with one modifier | **11** | 7.7 (5.5–10.0) | **8** | 6.2 (4.4–8.0) | 0.81 |
| O10 | non-size variant + removal + 2 colas | **12** | 9.6 (6.8–12.4) | **9** | 7.9 (5.6–10.2) | 0.82 |
| **O1–O10 total** | | **93** | 63.5 | **71** | 51.9 | 0.82 |
| **O1–O10 median** (KR1.1-style) | | **9.5** | **6.15** (4.40–8.00) | **7** | **5.50** (3.95–7.15) | 0.89 |
| E1 (incl. correction) | change before finalising | 13 | 9.0 (6.5–11.8) | 10 | 7.7 (5.6–10.1) | 0.86 |
| E2 first sale | | 7 | 4.6 (3.3–6.0) | 5 | 3.2 (2.3–4.2) | 0.70 |
| E2 re-ring | after Næste ordre | 8 | 5.8 (4.2–7.5) | 6 | 4.6 (3.3–6.0) | 0.79 |

**Where the 22-tap gap (93 vs 71) comes from:** **18** are Variant A's `Tilføj` commit taps, one per
item that has any option group. **4** are A's size or filling chips (O2, O3, O7, O10), which B absorbs
into the tile's segment. B never needs more taps than A on any order. The modifier taps themselves
(milk, shot, syrup, "Uden …") are **identical** in both variants.

- **Largest relative gain for B:** orders where most of the cost is "pick a size, commit" (O2 −33 %
  taps, O3 −33 %, O7 −30 %, O9/O10 −25 %).
- **Smallest gain:** a single line with several modifiers (O4 7 → 6) and removals (O5 8 → 7). The
  only difference there is the one Tilføj.
- **A pays for D-a5 (no fast path):** 4 of the 18 Tilføj taps confirm a sheet the barista did not
  change (O1 cappuccino, O6 first latte, O7 appelsinjuice, O9 espresso).
- **Sensitivity to spoken order.** The paths above re-order items to avoid a tab switch (O3 filter
  first, O8 americano first, because Kaffe is preselected). A barista who enters items in the order
  they are spoken pays **+1 tab tap on O3 and O8 in both variants**. The medians then become **A 10,
  B 7**.

### 2.2 The time model (stated assumptions)

This is a KLM-style sum of operators (Card, Moran & Newell, *The Keystroke-Level Model for User
Performance Time with Interactive Systems*, CACM 23(7), 1980; pointing time follows Fitts' law, so
large, near targets are cheap). KLM's own constants are for keyboard and mouse: P ≈ 1.1 s and
M ≈ 1.35 s. Touch-specific KLM extensions exist (Holleis et al., CHI 2007). **The constants below are
my assumptions** for a *skilled* barista on large targets. They are not calibrated against any
measurement.

| Operator | Applies to | Mid (low–high), s |
|---|---|---|
| Tap, including pointing at a target ≥ 48 px | every tap | 0.30 (0.25–0.35) |
| Locate an item tile (visual search and decision) | tile | +0.9 (0.6–1.2) |
| Locate a tile, then pick a segment inside it (B) | segment | +1.1 (0.75–1.45) |
| Locate a chip in the option column | chip | +0.6 (0.4–0.8) |
| Category switch (locate the tab; re-scanning the grid is in the next tile) | tab | +0.5 (0.3–0.7) |
| Commit or save button in a fixed position (A) | Tilføj, Gem | +0.2 (0.1–0.3) |
| Stepper, first press / repeat press | qty | +0.4 (0.3–0.6) / 0.2 total |
| Locate an existing basket line | line | +0.6 (0.4–0.8) |
| Tender / Afslut salg | | +0.4 / +0.2 |

**The first tap counts as t = 0**, because KR1.1's interval starts there. All search before the first
tap is outside the interval. The model **excludes** listening, recall, hesitation, verification
glances, error recovery and device latency. Real first-use times will be a **multiple** of these
figures. The model is only good for **comparing A with B on the same path**, never for comparing
against an own-till baseline. B's segment operator carries a 0.2 s premium, because finding the
right half of a tile is harder than finding the tile. Even with that premium, B comes out about 11 %
faster at the median and about 18 % faster in total.

### 2.3 Scoring check (the correct path must give 0 discrepancies)

| Log | Orders scored | withDiscrepancy | discrepancyRate | wrongTender | missing / unlabelled | E2 behaviour code |
|---|---:|---:|---:|---:|---|---|
| `session-P97-A-b1-20261001T2123.json` | 12 | **0** | 0 | 0 | 0 / 0 | `void-and-rering`, `laterSaleMatchesChanged: true` |
| `session-P98-B-b1-20261001T2123.json` | 12 | **0** | 0 | 0 | 0 / 0 | `void-and-rering`, `laterSaleMatchesChanged: true` |

- **0 discrepancies on every order in both variants, so no scorer bug was found.** The scorer
  canonicalised these cases correctly:
  - two qty-1 brownie lines against the key's qty 2 (O6);
  - implicit defaults against explicit ones;
  - E1 scored against its *changed* order;
  - E2 scored against the original, with the re-ring correctly found under the re-applied E2 label.
- `preFinalCorrections` = 1 for E1 in each variant (A `line.updated`, B a `line.qty_changed`
  decrement). This is the expected heuristic count.
- `durationMs` values in the score (A median 338 ms, B 247 ms) are **robot speed** and meaningless
  as KR1.1. I list them only to show that the interval is computed.
- **Logging is consistent.** A logged 140 taps, B 111. There were 13 `sale.finalised` events each,
  1 `tap.blocked` with its toast (the locked-line tap), 1 `voidmock.opened`/`closed` pair, and 1
  `facilitator.label_set`. There were no console errors and no page errors.

### 2.4 Error paths (UQ-2)

**E1, a change before finalising** ("one of the two cappuccinos becomes a lille chai"):

| | Correction taps beyond the original order | Path |
|---|---:|---|
| A, entered as qty 2 | **3** (line → − → Gem), then 3 to add the chai | The sheet opens in edit mode. Note that while the sheet shows `1`, the basket line still says `2 × Cappuccino 90,00 kr` until Gem. Two truths are on screen at once. |
| B, entered as qty 2 | **2** (line → −), then 2 to add the chai | Applies at once. The line and total update in the same frame. |
| Either variant, entered as two separate lines | 2 (line → Fjern linje) | |

There is **no "swap item" affordance**, so a change of product is always remove-and-add. That is
fine, and both variants handle it in 2–3 taps. Pre-finalisation edits carry no warning or
confirmation, as I4 intends.

**E2, a change right after finalising.**

- **What the locked state communicates** (verified in both variants):
  - a dark slate header with 🔒 **"Salg nr. 1010"** and a **"Registreret"** chip;
  - a lock glyph on every line;
  - **"Betalt: Kort"**;
  - the bordered box **"Registreret — kan ikke ændres."** with the leader-void sentence;
  - a large green **Næste ordre** and an outline **Annullér salg (kræver leder)**.
- **Blocked taps give feedback:**
  - A grid tap shows *"Salget er afsluttet. Tryk “Næste ordre” …"*.
  - A line tap shows *"Salg nr. 1010 er registreret og kan ikke ændres."*.
  - Both toasts run for 2.5 s at the bottom centre of the **grid**, about 400 px from a finger on the
    basket.
- **The void mock** has a dashed amber border and a "PROTOTYPE · IKKE FORBUNDET" badge, and one
  button, **Luk**, which is focused on open. It states that the sale is not deleted, that a void
  entry is visible to the revisor, and that you then re-ring. The sale was unchanged after Luk.
- **The in-app fix after E2:**
  - void mock: 2 taps (it changes nothing);
  - then Næste ordre, plus a full re-ring of **8 taps (A) or 6 (B)**.

  The re-ring needs a **tab switch to "Te & varmt"** for the chai. My first scripted path forgot it
  and the driver timed out, which is a small hint that "the chai is on another tab" costs a search at
  a stressful moment.

**Risks of misreading permanence.** D-a10 bets that there is no confirm dialog. Each of these is a
hypothesis:

1. **"Afslut salg · 124,00 kr" reads as *charge the customer*, not *write to the record*.** The amount
   in the label primes payment. On their own tills, baristas link "done" to the card terminal, which
   can be declined and retried. Permanence copy appears only *after* the act, apart from the 15 px
   grey hint under the button. That hint is likely to go banner-blind by about order 3.
2. **The void button on the locked screen may teach "mistakes are fixable here".** It is the second
   most prominent control, directly under Næste ordre. A participant who opens it and reads "Der sker
   intet med salget" may conclude that nothing happened and the void is trivial. The consequence (a
   visible void entry plus leader approval) sits in paragraph 2.
3. **"Registreret" is a weak word.** It is accurate, but in everyday Danish it can read as "noted"
   rather than "final and numbered". The sale number carries more meaning than the chip does.
4. **The toast location separates cause and message.** A tap on the basket produces a toast over the
   grid.
5. **The real risk the prototype cannot show is behaviour (d):** "just make the chai". The record then
   says cappuccino and the till offers no prompt. That is correct for a prototype, but it is exactly
   the outcome the owner pays for (I4).

**Against Nielsen's heuristics (brief):**

| Heuristic | Verdict |
|---|---|
| Visibility of system status | **Good** before finalising: live total, the button label states what is missing ("Vælg betaling"), and the tender ✓. **Good** after: the locked state is unmistakable. **Weak in A while the sheet is open:** a tap on a dimmed tile, a tender or Afslut is **silently ignored** (only `tap.blocked` is logged). I verified there is no toast and no pulse. The basket total also excludes the item being configured. |
| Error prevention | No preselected tender (D-a11) and a disabled Afslut until a tender is chosen. Both are good. There is no undo after "Fjern linje" or "Ryd ordre", which costs little before finalising. In A edit mode, "Fjern linje" sits next to Annullér and Gem (3 buttons in 252–276 px), which makes a near-miss plausible. |
| Recognition over recall | Strong. All options are visible as chips, no option column scrolls (28/28 items, both viewports), and "Uden …" is spelled out on the chip and the line. **B's weakness:** chips act on the *selected* line, which is shown only by a highlight in the basket. Two "Caffe latte" lines (O6) are told apart only by that highlight; the rail header says just "Caffe latte". |
| User control and freedom | Free before finalising (edit, qty, remove, Ryd ordre). After finalising it is deliberately constrained, with the void explained. No confirm dialog, as D-a10 decides. |

### 2.5 Accessibility and touch targets

**axe-core:**

- **0 critical and 0 serious violations** in all 21 scans: 2 variants × 2 viewports × 5 states, plus
  the start screen.
- **Moderate (best-practice only):**
  - `page-has-heading-one` on every till state;
  - `landmark-one-main` and `region` (6 nodes) on the start screen.
- **Incomplete (axe could not decide):** `color-contrast` on dimmed or overlapping elements, which I
  checked by hand below, and `aria-prohibited-attr` (1 node: `aria-label` on the `.panel` div, which
  has no role).

**Touch targets** (minimum measured width × height, in px):

| Element | Target | 1180 × 820 | 1024 × 768 | Pass |
|---|---|---|---|---|
| Any interactive element | ≥ 44 × 44 | min 44 × 44 (facilitator ◀ ▶ ⋯); **0 elements under 44** | same, **0 under 44** | ✔ |
| Item tiles (A; plain tiles in B) | ≥ 56, ≈ 138 × 146 at 1024 | 172 × 165 | 137 × 152 | ✔ |
| B tile upper area (above the segments) | ≥ 56 | 170 × 107 | 135 × 94 | ✔ |
| B segments | ≥ 48 tall (spec: 56 px band) | 73 × 50 | **56 × 50** (toast: 56 × 54) | ✔ ≥ 48, but **under the 56 px the spec describes** |
| Chips | ≥ 48 tall | 82 × 48 | 74 × 48 | ✔ (exactly at the limit) |
| Steppers | ≥ 44 | 48 × 48 | 48 × 48 | ✔ |
| Sheet footer (A) / rail Fjern linje (B) | ≥ 44 | 90 × 64 / 258 × 48 | 90 × 64 / 234 × 48 | ✔ |
| Category tabs | ≥ 44 | 131 × 64 | 110 × 64 | ✔ |
| Basket lines | 64 | 338 × 64 | 310 × 64 | ✔ |
| Tender buttons | ≥ 64 | 102 × 64 | 93 × 64 | ✔ |
| Afslut salg / Næste ordre | ≥ 72 | 318 × 72 | 290 × 72 | ✔ |
| Annullér salg (kræver leder) | 56 | 318 × 56 | 290 × 56 | ✔ |
| Ryd ordre (text button) | 44 | 98 × 44 | 98 × 44 | ✔ |

There was **no page scroll** in any category at either viewport, with 18 lines in the basket, with
the sheet or rail open, or in the locked state.

**Contrast** (computed from styles; WCAG ratio):

| Text | Ratio | Notes |
|---|---:|---|
| Tile labels, line labels, totals, tabs, tenders | 17.4 : 1 | ink #141B22 on white, or the reverse |
| Tile prices, line detail, chip deltas, group headings, permanence hint | 7.4–8.4 : 1 | #444F5A. **Group headings are 13 px** |
| B segment label / price | 15.9 / 7.7 : 1 | on #F6F5F1 |
| Afslut salg, enabled | 9.4 : 1 | white on #12503F |
| Afslut salg, disabled ("Vælg betaling") | 5.8 : 1 | #444F5A on #D9D7D0 |
| Locked header, "Registreret" chip, sale number | 13.3 : 1 | white on #22313F |
| Lock message box | 15.9 : 1 | |
| Facilitator "Ordre O4" | **4.9 : 1** | 13 px. The lowest value; facilitator-only text |

**Everything passes AA, and most of it is AAA.** Dimmed (40 %) states are intentionally low and are
inert.

**Colour-only signalling:** none found on a meaningful state.

- Selected chips and tenders carry a ✓ glyph plus a fill.
- Removal chips say "Uden …" and turn dark red when selected.
- The selected B line has an outline and a 4 px bar as well as the tint.
- The locked state has a lock glyph and words.
- Category colour (tile strip, tab top, line bar) is redundant decoration.

**Label legibility defect (must-fix):** `.tile-label` uses `overflow-wrap: anywhere` with no
hyphenation. Danish compounds therefore **break mid-word**:

- **At 1024 × 768:** "Blåbærmuffi / n", "Gulerodskag / e", "Chokoladeco / okie", "Havregrynsk / ugle",
  "Kardemommesn / urre", "Rugbrødsbolle", "Appelsinjuice", "Hjemmelavet". Sandwich names are cut to
  "Sandwich kylling &…", "Sandwich serrano &…", "Sandwich avocado &…", so the second ingredient is
  lost. The B rail header truncates too ("Sandwich kylling…").
- **At 1180 × 820:** "Kardemommesn / urre". Two sandwich names are ellipsised.
- **B "Toast" segments at 1024** are 56 px wide and wrap to "Skinke / & ost / 55". It fits, but it is
  cramped against the border.

---

## 3. Design critique

**What works.**

- The palette is calm and warm: an off-white ground, near-black ink, one deep green for commit
  actions, and muted category accents. Nothing flashes. It reads as a working tool, not a marketing
  demo.
- The basket column has the right hierarchy: a 28 px total, a full-width commit button, and tenders
  directly above it.
- The locked state is the strongest screen in the app. The slate band, lock, number and persistent
  box make the moment of permanence visible without a dialog. It is the right shape for the D-a10
  bet.
- "Uden …" chips in dark red are unambiguous.

**Problems, by priority.**

1. **Mid-word label breaks** (§2.5). On a till, a tile name is the primary recognition cue, and
   "Gulerodskag / e" reads as a bug at arm's length. This is the one defect that makes it look like a
   demo rather than a till.
2. **The space budget is upside down.**
   - Tiles are about 70 % empty, with the label top-left and the price bottom-left.
   - Meanwhile the **decision-dense option column is cramped**: 276 px wide, chips at 82 × 48 with
     15 px labels, and **group headings at 13 px in uppercase grey**. The smallest text on the till
     sits exactly where the barista must read fastest.
   - Better: about 320–340 px for the option column (tiles can lose 15–20 px of width and still
     exceed 150 px), group headings at 15 px, and the tile label at 19–20 px. The tile has room for
     it.
3. **Variant A gives no feedback for blocked taps** while the sheet is open (§2.4). Dimming alone does
   not tell a barista that Tilføj is pending. A first-use participant who taps the next tile and
   gets nothing will read the till as frozen. That contaminates KR1.1 with a defect rather than the
   pattern.
4. **The B default segment looks selected.** "Lille" has a heavy outline and "Stor" a light fill.
   That reads as a toggle that is already on, which invites "tap Stor, then tap the tile" (two lines)
   or hesitation. The segments should look equal, with the default shown only by being first or
   carrying a small dot.
5. **In B the rail does not say which line it is editing.** The header "Caffe latte 52,00 kr" is the
   same for both O6 lattes. Something like "Linje 2 · Caffe latte" would help, or a connector from the
   highlighted line. In A, edit mode shows `Antal 1` while the basket still shows `2 ×`, which is
   fine for configure-then-commit but worth noting in sessions.
6. **The empty option column is a dashed box** in both variants. In B it carries the hint "Tryk på en
   linje for at ændre den". Dashed borders read as a wireframe or drop zone. A solid quiet panel, or
   the hint inside a normal panel, would read as a till.
7. **Facilitator controls are in the participant's eye line.** "Ordre O6 ◀ ▶ ⋯" sits top-right, and
   a participant mis-tap silently re-labels the interval, which corrupts data. Move them behind a
   long-press, or into ⋯ only.
8. **The toast lands far from the tap.** A toast caused by a basket tap appears over the grid. A toast
   anchored to the basket column would be closer to the finger.
9. **The selected-chip ✓ is tiny** and jammed into the chip's top-left corner. As a non-colour cue it
   could be larger, or sit inline before the label.
10. **The A edit footer puts three buttons in about 260 px.** "Fjern linje" wraps to two lines next to
    Annullér and Gem. Option: put Fjern linje on its own row above, as B's rail does.

---

## 4. Hypotheses for round 1 (labelled: predictions, not findings)

- **H1. B is faster on the median order.** The model gives about 11 % at the median and 18 % in
  total, and B has 22 fewer taps over O1–O10. The predicted ordering: B wins most on sized drinks with
  0–1 modifiers (O1, O2, O3, O7, E2) and multi-item orders of default items (O9, O10). The gap is
  smallest on single lines with several modifiers (O4) and removals (O5). *Settles with:* `durationMs`
  per order in block 1 and block 2, within subject.
- **H2. A may be more accurate on first use than B,** which would erode B's speed edge on KR1.2. The
  failure modes predicted for B are:
  - (a) a modifier tapped after the next item was added, so it lands on the wrong line (O7: adding
    appelsin before vanilje, which leaves the rail on the juice);
  - (b) O6 entered as qty 2 and then Soja, so both lattes become soja. A has the same trap via the
    sheet stepper, but B's rail stepper sits beside the chips.

  *Settles with:* KR1.2 `modifier` discrepancies per variant, and video of the hands.
- **H3. A's silent block costs time on first use.** Prediction: at least 2 of 7 participants tap a
  dimmed tile at least once before discovering Tilføj, visible as `tap.blocked {reason:'sheet-open'}`
  in the logs. If it is fixed before the round (see must-fix), the hypothesis becomes "pulse is
  noticed".
- **H4. The size-segment pattern transfers from incumbents** (many tablet tills put size on the
  tile). Learning in block 2 may favour whichever variant comes second. That is a counterbalancing
  question with n = 7 (4 A-first, 3 B-first), so it is not settleable statistically, only by
  direction.
- **H5 (UQ-2). Most participants will describe the consequence correctly when asked** (the locked
  screen and void mock are explicit), **but E2 behaviour will skew to (d) "just make it" or (c) a
  difference sale.** Reading the copy is not the same as acting on it at queue pace. Main risks only
  participants can settle:
  - whether "Afslut salg · 124,00 kr" is understood as *payment* rather than *permanent record*;
  - whether the always-present permanence hint is read after order 3;
  - whether the void button normalises voids.
- **H6.** Owner-operators will open the void mock more often than staff, and dwell longer.

---

## 5. Recommended changes before round 1

None of these changes the A/B difference under test. They remove defects that would otherwise be
measured as the pattern.

**Status (D-130):** the must-fix items below are being addressed in **U-P1 before READY**. B's size
segments **measure 50 px tall against the spec's 56 px** band (DISCOVERY §4.3). That still clears
the 48 px floor, but it is a spec deviation that U-P1 must either fix or log.

**Post-pass note (D-132):** after this pass, variant B's Toast segments were given a compact 13 px label
so they fit at 1024 × 768. Variant A shows the same options at full size, so read **O10** A-vs-B with that
asymmetry in mind.

**Must-fix**

1. **Stop mid-word breaks in tile labels.** Pick one:
   - display-only soft hyphens for long compounds, as is already done for chips via `SOFT`, e.g.
     "Blåbær·muffin", "Gulerods·kage", "Kardemomme·snurre", "Chokolade·cookie", "Havregryns·kugle",
     "Rugbrøds·bolle", "Appelsin·juice";
   - or `hyphens: auto` with `lang="da"` (support for Danish in Chromium on the session tablet is
     unverified);
   - or a 16 px label at 1024.

   Also shorten the three sandwich tile labels on the tile only (e.g. "Kylling & pesto",
   "Serrano & mozz.", "Avocado & hummus" under the Frokost tab). Re-run AC-P16/P17 at 1024.
2. **Give A's blocked taps visible feedback.** When the sheet is open, a tap on the grid, a tender or
   Afslut pulses the **Tilføj** button (≤ 150 ms, AC-P20) and can show a short toast near the sheet,
   e.g. "Tryk Tilføj eller Annullér". Without it, a first-use stall measures a defect, not the
   pattern.
3. **Get the facilitator re-label controls out of the participant's reach.** Use a long-press on
   "Ordre O4", or ◀ ▶ inside the ⋯ menu. A participant mis-tap silently corrupts KR1.1 grouping.
4. **Make B's segments neutral.** The default should look like the other segment, not selected.
   Otherwise B is tested with a misleading affordance.

**Nice-to-have**

- Widen the option column to about 320 px and raise group headings to 15 px. Also consider a 19–20 px
  tile label at 1180.
- Make the rail header name the line, e.g. "Linje 2 · Caffe latte".
- Anchor toasts to the column the tap came from.
- In A's edit footer, give Fjern linje its own row.
- Replace the dashed empty-column box with a solid quiet panel.
- Move the selected-chip ✓ inline and enlarge it.
- Fix the axe best-practice items: a visually hidden `h1` on the till, `<main>` on the start screen,
  and role="region" on `.panel` or drop its `aria-label`.
- Bring B segment height to the specified 56 px if the tile allows.
- **Do not add** a confirm dialog or a hold-to-finalise. D-a10 is the bet under test, and changing it
  now would leave UQ-2 testing nothing.

---

## For catalogue

This is the shape the item-3 catalogue lane should adopt. It is derived from DISCOVERY §2.2–§2.3 (the
46-item, 20-group model that passed scoring with 0 discrepancies in both variants) and from what this
walkthrough showed. **Status: the catalogue proceeds on logged assumptions and revisits after UQ-1
(D-114).** Items marked **[pending UQ-1]** may change with round-1 evidence. Items marked **[stable]**
held under both interaction patterns.

### Model

- **[stable] One option-group model** with `kind: 'variant' | 'modifier'`.
  - A *variant* chooses which product it is (size, toast filling; for retail, size × colour). It is
    always `required`, `single`, with exactly one default.
  - A *modifier* says how the product is made.
- **[stable] Selection rules per group:**
  - `select: single | multi`, `required`, `defaultOptionIds`, `minSelect` / `maxSelect`.
  - A required single group has one default and cannot be cleared.
  - An optional single group has no default, and tapping the selected option clears it.
  - A multi group starts empty, and a tap at max is refused.
  - The till showed "· maks. 2" from `maxSelect`. Keep `maxSelect` explicit, not inferred.
- **[stable] Money in integer øre.**
  - `basePriceOre` is the price **with all defaults selected**, including moms.
  - `priceDeltaOre` is per option.
  - Unit price = base + Σ selected deltas. AC-P21 held in every sale here.
- **[stable] Removal groups** are ordinary `multi` modifier groups with delta 0 and a
  `presentation: 'removal'` flag. The till renders them "Uden <option>" on both chip and line, so a
  removal can never read as an addition. Removal options are **item-specific**: DISCOVERY needed 5
  separate `no_*` groups. Model them as per-item groups, or derive them from an ingredient list.
  Don't force reuse.
- **[stable] Flat syrup options** (vanilje / karamel / hasselnød as options of one `syrup` multi
  group), with **no nested choices**. Nothing in the 12 orders needed nesting. A nested choice would
  break the "every option is one chip tap" property that both variants rely on.
- **[stable] Group reuse across items.**
  - `milk` is used by 12 items, and `extra`, `syrup` and `temp` similarly.
  - Groups are catalogue-level objects referenced by id.
  - An item may **override** a reused group's default, max, or hidden options without cloning it.
- **[stable] Group order = tap order.** Per item, `groupIds` order is the order chips render in A's
  sheet and B's rail, top to bottom. Convention: variant groups first, then milk → extras → syrup →
  temperature, and removals before add-ons for food. The walkthrough's minimal paths always tapped
  top-down. Spoken orders also put size first ("en stor latte med havre").

### What the till needs from the catalogue to render

| Need | Why (observed) |
|---|---|
| `shortLabel` per **item**, **≤ 14 characters** on the tile, plus optional soft-hyphen hints (`Blåbær\u00admuffin`) | At 1024 × 768 the tile text box is about 100 px. Labels over about 12 characters at 17 px break mid-word or ellipsise, and the three sandwiches lose their distinguishing ingredient. `label` stays the full name for the receipt and line. |
| `shortLabel` per **option**, ≤ 12 characters | Chips are 74–82 px wide. "Laktosefri" and "Ekstra shot" already need soft hyphens or 2 lines. |
| `sort` on category, item (within category), group (within item) and option (within group) | Grid position must be **stable** (tile positions identical across variants and sessions). Display order is data, not alphabetical. |
| **≤ 12 items per category** (enforced or warned) | The 3 × 4 grid must never scroll. The largest category has 10. |
| Category `colourToken` (a named token, not a hex value) | Tile strip, tab top and line bar. It is decoration only, and the till never relies on it alone. |
| **Which group is "the" inline size variant**: `inlineVariantGroupId` on the item, or `presentation: 'size'` on the group, at most one per item | B renders exactly **one** variant group as tile segments. With two variant groups (retail size × colour) only one can go inline, and the other goes to the rail. **[pending UQ-1]**: needed only if B wins. |
| Variant option label + **resolved price per variant** (base + delta) | B segments show "Lille 47 · Stor 57", so the till must compute or receive whole-krone prices per segment. |
| `available` flag on item and option | Not exercised (86'ing is out of the prototype). Cheap to carry now, and it lets the till grey a tile or chip later. |
| `vatRate` as data (25 % default, I5) | No VAT-configuration UI. |

### TypeScript sketch

```ts
type Ore = number;                       // integer øre, incl. moms. 4700 = 47,00 kr
type Id = string;                        // stable ASCII, never reused for a different thing

interface Category {
  id: Id; label: string; shortLabel?: string;   // tab label ≤ 12 chars ("Kage & snacks" wraps at 1024)
  sort: number; colourToken: string;            // e.g. 'cat.coffee', resolved by the till theme
}

interface Option {
  id: Id;                                // unique within its group
  label: string;                         // full: "Ekstra shot"
  shortLabel?: string;                   // chip: ≤ 12 chars, may contain \u00ad
  priceDeltaOre: Ore;                    // 0 allowed; negative allowed only if the SPEC says so
  sort: number;
  available?: boolean;                   // default true (86'ing) — assumption, see open questions
}

interface OptionGroup {
  id: Id;
  label: string;                         // header: "Mælk", "Uden"
  kind: 'variant' | 'modifier';
  presentation?: 'size' | 'removal' | 'default';  // 'removal' ⇒ rendered "Uden <option>"
  select: 'single' | 'multi';
  required: boolean;                     // variant ⇒ required && single
  defaultOptionIds: Id[];                // required ⇒ exactly 1; optional ⇒ []
  minSelect: number;                     // 0 for optional, 1 for required single
  maxSelect: number;                     // 1 for single; explicit for multi
  options: Option[];
}

interface ItemGroupRef {
  groupId: Id;
  sort: number;                          // render/tap order within the item
  override?: {                           // reuse without cloning
    defaultOptionIds?: Id[];
    maxSelect?: number;
    hiddenOptionIds?: Id[];
    priceDeltaOre?: Record<Id, Ore>;     // per-item delta, e.g. Stor +5 on black coffee vs +10 on milk drinks
  };
}

interface Item {
  id: Id;
  label: string;                         // receipt / basket line: "Sandwich kylling & pesto"
  shortLabel?: string;                   // tile: ≤ 14 chars, e.g. "Kylling & pesto"
  categoryId: Id; sort: number;
  basePriceOre: Ore;                     // price with every default selected
  vatRatePct: 25 | 0;                    // I5: data, 25 default
  groups: ItemGroupRef[];                // variant groups first by convention
  inlineVariantGroupId?: Id;             // the ONE variant rendered as tile segments (B) [pending UQ-1]
  available?: boolean;
}

// A sale line references the catalogue but snapshots what was sold (C7: catalogue edits never
// change an issued receipt).
interface LineChoice { [groupId: Id]: Id[] }   // canonical: sorted ids, required groups filled
```

`ItemGroupRef.override.priceDeltaOre` replaces DISCOVERY's three cloned size groups (`size_milk` +10,
`size_black` +5, `size_juice` +10) with one `size` group and per-item deltas. That is
**an assumption** and needs a SPEC decision (open question 2).

### Open questions the catalogue SPEC must decide

| # | Question | Default assumption until decided | Pending UQ-1? |
|---|---|---|---|
| 1 | **Two sizes or three?** D-a3 took Lille/Stor from one indie source. Chains use three. | Allow N options in a variant group, and ship menus with 2. **Coupling:** with 3 segments, B's segments at 1024 shrink to about 37 px wide, **below the 44 px minimum**, so 3 sizes would force a tile or layout change if B wins. | **Yes** |
| 2 | **Per-variant modifier pricing.** Is an extra shot +10 in both sizes, or more in Stor? Does Stor cost the same delta on every item? | The option delta is fixed per group, with **per-item** override (sketch above). There is no per-variant × modifier price matrix until someone asks for one. | No (pricing), but log it |
| 3 | **Availability / 86'ing.** STRATEGY §7.7 puts stock/86'ing out of item 3. | Carry an `available` flag in the schema (cheap, and the till can grey it later). Build no admin UI for it in item 3. | No |
| 4 | **Nested choices** (e.g. "sirup → which flavour" as a second step, "mælk → varm/kold"). | **No nesting.** Use flat options in one group. Revisit only if a participant asks for a flavour list longer than the column can hold. | Partly |
| 5 | **Removal modelling:** per-item `Uden` groups, or derived from an ingredient list? | Per-item groups, as DISCOVERY did. The ingredient list is an admin convenience, decided by the KR1.3 owner session. | No |
| 6 | **Multiple variant groups** (retail size × colour, D-89) and a SKU per variant combination. | The model allows several `kind: 'variant'` groups. Only `inlineVariantGroupId` goes on the tile. A SKU or `artID` per combination is a §7.2 / SAF-T question for tech-lead. | Inline part: yes |
| 7 | **Where a priced modifier lives in the signed journal** (STRATEGY §7.2: its own `ctLine` with an `artID`, or folded into the parent line). | Not decided here. It shapes the receipt line text the till shows (e.g. "Caffe latte · Stor · Havre"). Tech-lead research for item 3. | No |
| 8 | **Do price changes need a journal event?** (§7.3) | Not established. Answering it may need legal interpretation. That is an **S-5 stop** if it comes to that, not a team call. | No |
| 9 | **Fast path for items whose groups are all optional** (espresso, croissant, sandwiches): should a tile tap add at defaults in A? D-a5 says no. | The catalogue needs no flag for it. If wanted, the till derives it from "no required non-default choice". | **Yes** |

---

## Appendix: reproducibility

- **Scripts** (session scratchpad, untracked): `walk.mjs` (the 12 orders × 2 variants), `klm.mjs`
  (the time model), `a11y.mjs` (axe, target sizes, overflow, contrast), `trunc.mjs` and `shots2.mjs`
  (label truncation, Frokost at 1024, A blocked-tap feedback).
- **Logs:** `session-P97-A-b1-20261001T2123.json` and `session-P98-B-b1-20261001T2123.json`,
  produced with agent codes P97 and P98. These are **not** participant or proxy codes. Discard them
  before the round, and never pool them with session data.
- **Not run:**
  - a real tablet (touch latency, finger occlusion, glare);
  - Danish `hyphens: auto` support on the session device;
  - block 2 (same paths as block 1, permuted; only the order changes);
  - block 0 practice;
  - Variant A/B at 1024 for the full 12-order walk (1024 was covered for a11y, targets, overflow and
    labels only).
