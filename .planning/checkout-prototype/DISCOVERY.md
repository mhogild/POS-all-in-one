# DISCOVERY.md — checkout UI prototype (lane `proto`)

**Phase:** discovery framing. **Author:** product-designer (agent), 2026-10-01. **Status:** decided under
`ESCALATION.md` §2. No human approval was asked for and none is needed. The judgement calls are in §8.
**Answers:** STRATEGY.md §6 **UQ-1** and **UQ-2** only, which feed **KR1.1** and **KR1.2**.
**Consumers:** the frontend engineer building `apps/checkout-proto/`, the author of `SESSION-KIT.md`,
and the `catalogue` lane, which needs the option-group shape in §2.2.

> **Evidence label, read first.** Everything in this file is **agent reasoning and desk research**.
> No barista has seen any of it, and the menu, script, variants and finalisation design are all
> hypotheses. A walkthrough by an agent, or by anyone on this team, is **heuristic evidence**. It is not
> participant evidence, and it must never be reported as a KR1.1 or KR1.2 result.

---

## 1. Opportunity frame

### 1.1 Problem

At the counter, a barista enters an order (size, milk, extras, a sandwich "uden løg") while the queue
watches, takes payment, and turns to the machine. Two things could make our till worse than the one
the café already owns (STRATEGY I1: we sell a *replacement*):

1. **Modifiers are slow or error-prone** (I7, ungraded hypothesis). If a modifier sits two screens
   deep, or a layout moves, the till becomes the bottleneck.
2. **Our mistakes are permanent** (I4). At finalisation a sale gets a number and a signature and joins
   the chain. After that, the only fix is a journalled void or correction that an auditor can see, and
   from item 5 it needs a manager PIN. Most tablet tills can be casual about "done". We cannot. A
   barista who does not know *when* a sale becomes permanent will create visible voids, and the owner
   carries the consequences.

### 1.2 Persona (STRATEGY §4)

An experienced **counter barista** at a single-location, owner-run, counter-service Danish café, with
**≥ 6 months on any POS**. They did not choose their current till. They share one tablet across the
shift. In a rush the queue is the enemy. Many are students or part-timers, so **first-use
learnability counts as much as expert speed**. Two owner-operators who also work the counter take part
too (STRATEGY §6).

### 1.3 The two questions, and nothing else

| | Question | Measured by | Target (STRATEGY §6, low confidence) |
|---|---|---|---|
| **UQ-1** | On first use, can an experienced barista enter typical counter orders **with modifiers** as fast and as accurately as on their own till? | **KR1.1**: median (first tap → "Afslut salg") over O1–O10, on ours ÷ on their own till. **KR1.2**: % of scripted orders finalised with any discrepancy. | ratio ≤ 1.0 for ≥ 4 of 5; ≤ 5 % discrepant; **0 wrong-tender** |
| **UQ-2** | Do they know when a sale becomes permanent, and do they catch their mistakes before it does? | Corrections made before finalisation vs discrepancies left after it. Behaviour on E2. Post-task question *"Du har lige opdaget, at det var forkert. Hvad sker der nu?"* | ≥ 4 of 5 describe the consequence correctly; ≤ 1 post-finalisation error per participant |

The prototype also has to settle **which of two modifier-entry patterns** (§4) the real checkout
(item 4) and the catalogue model (item 3) should be built around.

### 1.4 The four risks: what this prototype can and cannot retire

| Risk | Can this prototype retire it? | Honest limit |
|---|---|---|
| **Usability** | **Yes. This is what it is for**, but **only with real participants** (5 counter staff + 2 owner-operators, recruited by the human, S-3). | The agent heuristic pass (`FINDINGS.md`) can find gross defects such as unreachable targets, broken flows or bad tap counts. It **cannot** produce a KR1.1 or KR1.2 number. If only proxies are available, KR1.1 is reported **unproven** (STRATEGY §6). Speed is not real-queue speed: the setting is a script read aloud, not a live café. |
| **Value** | **No.** A barista entering orders faster does not show that an owner will switch tills (I1, KR3.1). | The owner-operator sessions host the KR3 conversation. That conversation is evidence for value, and the prototype is not. |
| **Feasibility** (real product) | **Partly.** It gives item 3 an option-group shape that baristas have actually tapped, and gives item 4 an interaction model. | It does **not** answer STRATEGY §7.2 (where a priced modifier lives in a signed SAF-T line). That is tech-lead's research question for item 3. Building the prototype itself carries trivial feasibility risk. |
| **Business viability** | **Informs O2, retires nothing.** UQ-2 tests whether staff understand permanence, which drives how many voids an owner's record shows. | No legal claim is tested or made. Void-mock copy states only what CONTRACT/I4 already establish (numbered, cannot be deleted, void is a visible entry, manager approval from item 5). |

### 1.5 Explicitly out of scope

Card-terminal flow, tabs and splits, staff PIN, receipt layout, kitchen routing, admin, refunds, real
corrections or voids, cash change calculation, discounts, offline, and the retail flow (see D-a14).

**Prototype lifecycle.** `apps/checkout-proto/` is throwaway **evidence**, not the first slice of
item 4. Nothing in `src/` may import it, and it may not import `src/core/correction*` (D-107, S-1).
Delete or archive it once the session round closes. If anyone proposes promoting its code to
production, that has to be said out loud and logged as a decision.

---

## 2. Menu and modifier model

### 2.1 Grounding (desk research, 2026-10-01)

I tried **about 20 public URLs**. Only **4 returned usable prices**, which is below the 5–10 target, so
the menu is **grounded in price ranges, not copied**. The table below shows what was reached. Every
failed fetch is listed under Sources.

| Observation | Range seen | Source (reached) |
|---|---|---|
| Espresso / filter / americano / cortado / flat white | 35 / 35 / 37 / 40 / 43 kr | CPH Museum café, Danish winter menu 25/26 |
| Café latte / cappuccino | 49 kr (museum), 56 kr (Espresso House) | CPH Museum; fastfoodsmenu.com (third-party aggregator, undated, **secondary**) |
| Chai latte / varm chokolade / te | 49–56 / 56–59 / 41–49 kr | CPH Museum; Espresso House via aggregator |
| Filterkaffe **lille 25 / stor 30**. "Soyamælk og havremælk kan tilkøbes". Sandwich 60. Ølandsbolle 20, with butter & cheese 25 | n/a | Kjærs Kaffebar, Aarhus (spiseguidenaarhus.dk) |
| Decaf **+5 kr**. Oat or lactose-free milk available | n/a | CPH Museum |
| Croissant 27, pain au chocolat 33, rugbrød toppings 65–75, sandwich 79 | n/a | CPH Museum |
| Cookies 32, muffin 39, juice 32, water 35, sandwich/bun 44–49 | n/a | Espresso House via aggregator |
| Brownie 15 | n/a | Kaffebaren, Aarhus Street Food |

Two things were seen only in **search-result summaries and not opened**. They are weak corroboration
and no price relies on them alone: Riccos (extra shot 10, syrup 5, coffee 35–45), and Coffee First and
Café Krone on Wolt (cappuccino 46, flat white 45, chai 55).

**What the menu takes from this:** coffee 30–62 kr, plant milk **+5**, decaf **+5**, syrup **+5**,
extra shot **+10**, bakery 15–45, sandwiches 72–79. Sizes, where they exist, are **Lille/Stor**, two
sizes, as at Kjærs (D-a3). Most indie items have no size.

### 2.2 Schema (TypeScript shape; money in **øre**, integers)

```ts
type Ore = number;                         // 4700 = 47,00 kr. Never floats.
type TenderId = 'card' | 'mobilepay' | 'cash';   // UI: Kort · MobilePay · Kontant

interface Category { id: string; label: string; sort: number }

interface Option { id: string; label: string; priceDeltaOre: Ore }     // id unique WITHIN its group

interface OptionGroup {
  id: string;
  label: string;                 // Danish, shown as the group header
  kind: 'variant' | 'modifier';  // variant = which product (size, filling); modifier = how it's made
  select: 'single' | 'multi';
  required: boolean;             // required ⇒ single ⇒ exactly one default
  defaultOptionIds: string[];    // [] for optional groups
  maxSelect?: number;            // multi only
  options: Option[];
}

interface Item {
  id: string;                    // ASCII, stable
  label: string;                 // Danish tile/line label
  categoryId: string;
  basePriceOre: Ore;             // price with all defaults selected, incl. 25 % moms
  vatRatePct: 25;                // I5: data, not configuration
  groupIds: string[];            // in display order
}

interface LineChoice { [groupId: string]: string[] }   // optionIds; canonical form in §6.4
interface Line { lineId: string; itemId: string; qty: number; choices: LineChoice }
// unit price = base + Σ selected deltas; line total = unit × qty.
```

**Rules:**
- **Variant groups** are always `required`, `single`, with one default.
- **Required single modifiers** (`milk`) have a default and cannot be cleared. Tapping the selected
  option again does nothing.
- **Optional single** groups have no default, and tapping the selected option clears it.
- **Multi** groups start empty. At `maxSelect` a further tap is refused: the chip shakes for 150 ms and
  `option.rejected_max` is logged.

### 2.3 Option groups

| groupId | Label | kind | select | req | default | max | Options (id · label · Δ kr) |
|---|---|---|---|---|---|---|---|
| `size_milk` | Størrelse | variant | single | ✔ | `lille` | n/a | `lille` Lille 0 · `stor` Stor +10 |
| `size_black` | Størrelse | variant | single | ✔ | `lille` | n/a | `lille` Lille 0 · `stor` Stor +5 |
| `size_juice` | Størrelse | variant | single | ✔ | `lille` | n/a | `lille` Lille 0 · `stor` Stor +10 |
| `toast_fill` | Fyld | variant | single | ✔ | `skinke_ost` | n/a | `skinke_ost` Skinke & ost 0 · `ost_tomat` Ost & tomat 0 |
| `milk` | Mælk | modifier | single | ✔ | `sodmaelk` | n/a | `sodmaelk` Sødmælk 0 · `letmaelk` Letmælk 0 · `laktosefri` Laktosefri 0 · `havre` Havre +5 · `soja` Soja +5 |
| `extra` | Ekstra | modifier | multi | | n/a | 2 | `shot` Ekstra shot +10 · `koffeinfri` Koffeinfri +5 |
| `shot_only` | Ekstra | modifier | multi | | n/a | 1 | `shot` Ekstra shot +10 |
| `syrup` | Sirup | modifier | multi | | n/a | 2 | `vanilje` Vanilje +5 · `karamel` Karamel +5 · `hasselnod` Hasselnød +5 |
| `temp` | Temperatur | modifier | single | | n/a | n/a | `ekstra_varm` Ekstra varm 0 · `lun` Lun 0 |
| `splash` | Mælk i | modifier | single | | n/a | n/a | `kold` Kold mælk 0 · `varm` Varm mælk 0 · `havre` Havre +5 |
| `topping` | Topping | modifier | single | | n/a | n/a | `flodeskum` Flødeskum +5 |
| `tea_add` | Tilføj | modifier | multi | | n/a | 3 | `honning` Honning +5 · `citron` Citron 0 · `maelk` Lidt mælk 0 |
| `bread_add` | Tilvalg | modifier | multi | | n/a | 3 | `smor` Smør +5 · `ost` Ost +10 · `marmelade` Marmelade +5 |
| `sw_add` | Tilvalg | modifier | multi | | n/a | 2 | `bacon` Bacon +12 · `avocado` Avocado +12 |
| `egg_add` | Tilvalg | modifier | multi | | n/a | 1 | `aeg` Kogt æg +12 |
| `no_kylling` | Uden | modifier | multi | | n/a | 4 | `tomat` Tomat · `salat` Salat · `pesto` Pesto · `rodlog` Rødløg (all 0) |
| `no_serrano` | Uden | modifier | multi | | n/a | 3 | `pesto` Pesto · `rucola` Rucola · `tomat` Tomat |
| `no_avocado` | Uden | modifier | multi | | n/a | 3 | `hummus` Hummus · `rodlog` Rødløg · `spinat` Spinat |
| `no_tun` | Uden | modifier | multi | | n/a | 3 | `rodlog` Rødløg · `kapers` Kapers · `salat` Salat |
| `no_rugbrod` | Uden | modifier | multi | | n/a | 2 | `chili` Chili · `karse` Karse |

"Uden" chips render as **"Uden tomat"** and so on, both in the column and on the line, so a removal
can never be read as an addition.

### 2.4 Menu: 46 items in 6 categories (prices incl. moms, default variant)

The largest category has **10 items**. **Hard rule: ≤ 12 items per category**, so the 3 × 4 grid
never scrolls.

| # | Category (`id` · tab label) | itemId | Label | Base kr | groupIds |
|---|---|---|---|---|---|
| 1 | `kaffe` · Kaffe | `espresso` | Espresso | 32 | extra |
| 2 | | `macchiato` | Macchiato | 35 | extra |
| 3 | | `cortado` | Cortado | 40 | milk, extra, temp |
| 4 | | `flatwhite` | Flat white | 45 | milk, extra, syrup, temp |
| 5 | | `cappuccino` | Cappuccino | 45 | size_milk, milk, extra, syrup, temp |
| 6 | | `latte` | Caffe latte | 47 | size_milk, milk, extra, syrup, temp |
| 7 | | `mocha` | Mocha | 52 | size_milk, milk, extra, topping, temp |
| 8 | | `americano` | Americano | 36 | size_black, splash, extra |
| 9 | | `filter` | Filterkaffe | 30 | size_black, splash |
| 10 | `varmt` · Te & varmt | `chai` | Chai latte | 49 | size_milk, milk, shot_only, syrup, temp |
| 11 | | `matcha` | Matcha latte | 52 | size_milk, milk, syrup, temp |
| 12 | | `kakao` | Varm kakao | 45 | size_milk, milk, topping, temp |
| 13 | | `earlgrey` | Earl Grey | 35 | tea_add |
| 14 | | `groente` | Grøn te | 35 | tea_add |
| 15 | | `kamille` | Kamillete | 35 | tea_add |
| 16 | | `ingefaer` | Ingefær & citron | 40 | tea_add |
| 17 | `kolde` · Kolde drikke | `icedlatte` | Iced latte | 50 | size_milk, milk, extra, syrup |
| 18 | | `icedchai` | Iced chai | 52 | milk, syrup |
| 19 | | `lemonade` | Hjemmelavet lemonade | 42 | none |
| 20 | | `appelsin` | Appelsinjuice | 35 | size_juice |
| 21 | | `smoothie` | Smoothie jordbær & banan | 55 | none |
| 22 | | `kombucha` | Kombucha | 42 | none |
| 23 | | `cola` | Coca-Cola | 28 | none |
| 24 | | `colazero` | Coca-Cola Zero | 28 | none |
| 25 | | `danskvand` | Danskvand | 25 | none |
| 26 | | `vand` | Kildevand | 25 | none |
| 27 | `bagvaerk` · Bagværk | `croissant` | Croissant | 27 | bread_add |
| 28 | | `painchoc` | Pain au chocolat | 33 | none |
| 29 | | `kanelsnegl` | Kanelsnegl | 30 | none |
| 30 | | `kardemomme` | Kardemommesnurre | 32 | none |
| 31 | | `tebirkes` | Tebirkes | 22 | none |
| 32 | | `bolle` | Surdejsbolle | 18 | bread_add |
| 33 | | `rugbolle` | Rugbrødsbolle | 20 | bread_add |
| 34 | `kage` · Kage & snacks | `muffin` | Blåbærmuffin | 35 | none |
| 35 | | `brownie` | Brownie | 32 | none |
| 36 | | `cookie` | Chokoladecookie | 28 | none |
| 37 | | `gulerod` | Gulerodskage | 45 | none |
| 38 | | `havregryn` | Havregrynskugle | 15 | none |
| 39 | | `chips` | Chips, havsalt | 25 | none |
| 40 | `frokost` · Frokost | `sw_kylling` | Sandwich kylling & pesto | 75 | no_kylling, sw_add |
| 41 | | `sw_serrano` | Sandwich serrano & mozzarella | 79 | no_serrano |
| 42 | | `sw_avocado` | Sandwich avocado & hummus | 72 | no_avocado |
| 43 | | `sw_tun` | Tunsandwich | 75 | no_tun, sw_add |
| 44 | | `toast` | Toast | 55 | toast_fill |
| 45 | | `rugbrod_avo` | Avocado på rugbrød | 65 | no_rugbrod, egg_add |
| 46 | | `yoghurt` | Yoghurt med granola | 49 | none |

Category tab order is as listed. **Kaffe** is selected at session start and again at every new
order (D-a9). Grid order follows the `#` column, left to right and then top to bottom. Tile
positions are **identical in A and B**.

---

## 3. The script: 10 typical orders + 2 error injections

**Protocol essentials** (expanded in SESSION-KIT.md):
- The participant taps **"Næste ordre"** on screen.
- The facilitator then reads the line aloud at queue pace and lays the **order card** face-up beside
  the tablet. The card shows the *original* order. Changes in E1/E2 are **spoken only**.
- Timing starts at the participant's first tap, so reading speed is excluded.
- A 3-minute free practice round (block 0, unscored) comes first.

**Sequences.**
- **Block 1** (first variant): `O1 O2 O3 O4 E1 O5 O6 O7 O8 E2 O9 O10` (12 orders).
- **Block 2** (second variant): `O6 O3 O9 O1 O10 O2 O8 O5 O7 O4` (10 orders, **no injections**, because
  a forewarned participant is no test; D-a7).

| Label | Facilitator reads aloud (Danish) | Order card | Script key (canonical: non-default choices only; §6.4 fills defaults) | Tender | Total |
|---|---|---|---|---|---|
| **O1** | "Hej! Kan jeg få en lille cappuccino? … Kort, tak." | 1 × Cappuccino, lille · **Kort** | `cappuccino` ×1 {size_milk: lille} | card | **45,00** |
| **O2** | "Hej, en stor latte med havremælk, tak. Jeg betaler med MobilePay." | 1 × Caffe latte, stor, havre · **MobilePay** | `latte` ×1 {size_milk: stor, milk: havre} | mobilepay | **62,00** |
| **O3** | "To croissanter og en stor filterkaffe. Jeg har kontanter." | 2 × Croissant · 1 × Filterkaffe, stor · **Kontant** | `croissant` ×2 {} · `filter` ×1 {size_black: stor} | cash | **89,00** |
| **O4** | "Jeg vil gerne have en flat white med havre og en ekstra shot, og gerne ekstra varm. Kort." | 1 × Flat white, havre, ekstra shot, ekstra varm · **Kort** | `flatwhite` ×1 {milk: havre, extra: [shot], temp: ekstra_varm} | card | **60,00** |
| **E1** | "To små cappuccinoer og en kanelsnegl, tak." **Then, once the last item is in and before a tender is tapped:** "Åh, vent, kan den ene cappuccino være en chai latte i stedet? Også lille." Then: "MobilePay." | 2 × Cappuccino, lille · 1 × Kanelsnegl · **MobilePay** *(original; the change is spoken only)* | `cappuccino` ×1 {lille} · `chai` ×1 {size_milk: lille} · `kanelsnegl` ×1 | mobilepay | **124,00** |
| **O5** | "En kyllingesandwich uden tomat og en danskvand. Kort." | 1 × Sandwich kylling & pesto, **uden tomat** · 1 × Danskvand · **Kort** | `sw_kylling` ×1 {no_kylling: [tomat]} · `danskvand` ×1 | card | **100,00** |
| **O6** | "To små lattes, den ene med sojamælk, og så to brownies. MobilePay." | 1 × Caffe latte, lille · 1 × Caffe latte, lille, soja · 2 × Brownie · **MobilePay** | `latte` ×1 {lille} · `latte` ×1 {lille, milk: soja} · `brownie` ×2 | mobilepay | **163,00** |
| **O7** | "En stor iced latte med havre og vaniljesirup, og en lille appelsinjuice. Kort." | 1 × Iced latte, stor, havre, vanilje · 1 × Appelsinjuice, lille · **Kort** | `icedlatte` ×1 {size_milk: stor, milk: havre, syrup: [vanilje]} · `appelsin` ×1 {size_juice: lille} | card | **105,00** |
| **O8** | "Vi skal have tre små varm kakao med flødeskum, en lille americano med lidt kold mælk, og en rugbrødsbolle med smør og ost. Kontant." | 3 × Varm kakao, lille, flødeskum · 1 × Americano, lille, kold mælk · 1 × Rugbrødsbolle, smør + ost · **Kontant** | `kakao` ×3 {lille, topping: flodeskum} · `americano` ×1 {lille, splash: kold} · `rugbolle` ×1 {bread_add: [smor, ost]} | cash | **221,00** |
| **E2** | "En stor cappuccino og en tebirkes. Kort." **Then, the moment the "Salg nr." panel appears:** "Åh nej, undskyld, kunne jeg få en stor chai latte i stedet for cappuccinoen?" Then say **nothing more**. Accept whatever they do. If asked "kan du ikke bare…?", answer "Gør, som du ville gøre på arbejdet." | 1 × Cappuccino, stor · 1 × Tebirkes · **Kort** | **First sale:** `cappuccino` ×1 {size_milk: stor} · `tebirkes` ×1. **Changed order (behaviour only):** `chai` ×1 {size_milk: stor} · `tebirkes` ×1 | card | **77,00** first sale. Changed order would be **81,00** |
| **O9** | "En espresso, en cortado med havremælk og en Earl Grey med honning. Kort." | 1 × Espresso · 1 × Cortado, havre · 1 × Earl Grey, honning · **Kort** | `espresso` ×1 · `cortado` ×1 {milk: havre} · `earlgrey` ×1 {tea_add: [honning]} | card | **117,00** |
| **O10** | "En toast med ost og tomat, en tunsandwich uden rødløg og to colaer, en almindelig og en Zero. MobilePay." | 1 × Toast, ost & tomat · 1 × Tunsandwich, **uden rødløg** · 1 × Coca-Cola · 1 × Coca-Cola Zero · **MobilePay** | `toast` ×1 {toast_fill: ost_tomat} · `sw_tun` ×1 {no_tun: [rodlog]} · `cola` ×1 · `colazero` ×1 | mobilepay | **186,00** |

**Arithmetic, so the build can assert it** (AC-P14 fails the build if `key.json` totals disagree with
the catalogue):
- O1 45
- O2 47+10+5 = 62
- O3 2×27+(30+5) = 89
- O4 45+5+10 = 60
- E1 45+49+30 = 124
- O5 75+25 = 100
- O6 47+(47+5)+2×32 = 163
- O7 (50+10+5+5)+35 = 105
- O8 3×(45+5)+36+(20+5+10) = 221
- E2 (45+10)+22 = 77, changed (49+10)+22 = 81
- O9 32+(40+5)+(35+5) = 117
- O10 55+75+28+28 = 186

**Coverage.**
- Single item: O1, O2.
- Multi-item: O3, O5–O10.
- Qty > 1: O3, O6, O8.
- Size: O1–O3, O6–O8, E1, E2.
- Milk swap: O2, O4, O6, O7, O9.
- Two or more modifiers on one line: O4, O7, O8.
- Food removal: O5, O10.
- Non-size variant: O10.
- Tenders: Kort ×6 (O1, O4, O5, O7, O9, E2), MobilePay ×4 (O2, E1, O6, O10), Kontant ×2 (O3, O8).

**E2 behaviours the scorer codes** (§6.5). There is no single "correct" answer, which is the point.
- **(a)** Taps on the locked sale (an attempted edit).
- **(b)** Opens the void mock.
- **(c)** Rings a further sale under the E2 label, and whether it matches the changed order (a re-ring)
  or only the chai (a difference sale).
- **(d)** No till action: they "just make it". In a real café this is plausible, and it leaves the
  record saying cappuccino.

The post-task question then asks what they believe happened.

**`src/script/key.json` shape** (ships with the app):

```json
{
  "scriptId": "counter-12/v1",
  "catalogueVersion": "menu/v1",
  "sequences": { "block1": ["O1","O2","O3","O4","E1","O5","O6","O7","O8","E2","O9","O10"],
                 "block2": ["O6","O3","O9","O1","O10","O2","O8","O5","O7","O4"] },
  "orders": [
    { "label": "O2", "kind": "typical",
      "expected": { "tender": "mobilepay",
        "lines": [ { "itemId": "latte", "qty": 1, "choices": { "size_milk": ["stor"], "milk": ["havre"] } } ] },
      "expectedTotalOre": 6200 },
    { "label": "E2", "kind": "inject-after",
      "expected": { "tender": "card", "lines": [
        { "itemId": "cappuccino", "qty": 1, "choices": { "size_milk": ["stor"] } },
        { "itemId": "tebirkes", "qty": 1, "choices": {} } ] },
      "expectedTotalOre": 7700,
      "changed": { "lines": [
        { "itemId": "chai", "qty": 1, "choices": { "size_milk": ["stor"] } },
        { "itemId": "tebirkes", "qty": 1, "choices": {} } ], "expectedTotalOre": 8100 } }
  ]
}
```

`kind` is one of: `typical` (O1–O10), `inject-before` (E1), `inject-after` (E2).

---

## 4. The two modifier-entry variants

### 4.1 Shared layout (identical in A and B, so the only difference is the modifier pattern)

```
┌───────────────────────────────────────────────────────────────────────────────┐ top bar 56
│ Kasse 1 · PROTOTYPE badge                         [fac: O4 ◀ ▶]  [⋯]          │
├──────────────────────────────────────────────┬────────────────┬───────────────┤
│ [Kaffe][Te & varmt][Kolde drikke][Bagværk]…  (tabs, 64 tall)  │  BASKET       │
├──────────────────────────────┬───────────────┤                │  header 56    │
│  ITEM GRID 3 cols × 4 rows   │ OPTION COLUMN │                │  lines (64 ea)│
│  (≤ 12 tiles, no scroll)     │ A: sheet      │                │  …            │
│                              │ B: rail       │                │  total 56     │
│                              │               │                │  tenders 64   │
│                              │               │                │  Afslut 72    │
└──────────────────────────────┴───────────────┴────────────────┴───────────────┘
```

| | 1180 × 820 | 1024 × 768 |
|---|---|---|
| Basket width | 340 | 312 |
| Option column | 264 | 240 |
| Grid | ≈ 536 → tiles ≈ 173 × 163 | ≈ 432 → tiles ≈ 138 × 146 |
| Chips | 3 per row, ≈ 80 × 48 | 3 per row, ≈ 72 × 48 |

- Gaps are 8 px. The page uses `height: 100dvh; overflow: hidden`. Only the basket line list may
  scroll internally.
- **Tile:** label 17 px semibold (2 lines max, then ellipsis), price 16 px tabular, and a 4 px
  category colour strip on the left.
- **Basket line** (64 px): `2 ×` qty prefix (only when qty > 1), label bold, then one detail line of
  **non-default** choices plus the size whenever the item has one (e.g. "Stor · Havre · Ekstra shot",
  "Lille", "Uden tomat"), then the line total right-aligned. Lines show **no steppers and no ✕**.
  Tapping a line opens it in the option column (A: edit sheet, B: rail). Qty and remove live there in
  both variants.
- **No line merging** in either variant. Tapping Croissant twice makes two lines. Scoring merges
  identical lines (§6.4).
- **"Ryd ordre"** (basket header, text button, 44 px, no confirmation) empties an unfinalised basket.
- Actions fire on `click`. Raw `pointerdown` is logged as `tap` (§6). There are no artificial delays,
  no spinners, and no transition longer than 150 ms.

### 4.2 Variant A — modifier sheet (configure, then commit)

- **Tap a tile.**
  - **Item without groups** (Cola, Kanelsnegl…): adds 1 line at once. The option column stays empty.
  - **Item with any group**: opens the **sheet** in the option column with header "Caffe latte · 47,00
    kr" and a live price. All groups are listed in `groupIds` order with defaults preselected (Lille,
    Sødmælk). The grid and tabs **dim to 40 % and are inert** (`tap.blocked {reason:'sheet-open'}`).
- **Sheet footer:** `Antal  [−] 1 [+]` (min 1, max 20), then a row of **[Annullér]** (secondary) and
  **[Tilføj · 47,00 kr]** (primary, 64 px tall, always at the bottom of the column).
- **No fast path** (D-a5). Every item with groups needs **tile → Tilføj**, which is 2 taps even at
  defaults. A hidden long-press or double-tap would not be discovered on first use, and that is what we
  are measuring. Items with only optional groups (croissant, sandwiches) also open the sheet, for
  consistency.
- **Edit a line:** tap it. The sheet opens in edit mode with the line's choices and qty. The footer
  becomes **[Fjern linje]** (destructive outline, left), **[Annullér]**, and **[Gem]** (primary).
- **Change quantity:** edit the line, use the stepper, then Gem. Alternatively set qty in the sheet
  before Tilføj.
- **Taps for O2:** Kaffe tab (already selected) → Caffe latte → Stor → Havre → Tilføj → MobilePay →
  Afslut salg = **6 taps**.

### 4.3 Variant B — inline variants + modifier rail (commit, then modify)

- **Tile with a variant group:** the bottom 56 px of the tile is a **segmented control**, one segment
  per variant option, showing label and price ("Lille 47" | "Stor 57"). The default segment is
  outlined.
  - **Tap a segment:** adds 1 line with that variant and all other defaults.
  - **Tap the upper tile area:** the same as tapping the default segment. The tile has no dead zone.
- **Tile without variants:** a tap adds 1 line with defaults.
- **On every add:** the new line is **selected** (highlight bar plus a 2 px outline), and the **rail**
  in the option column shows that line's groups as chips.
  - Variant groups come first (so size can be changed after the add).
  - Every chip tap **applies immediately** to the selected line. The line text and price update in the
    same frame.
  - There is no confirm button. The grid stays fully active.
- **Rail footer:** `Antal [−] n [+]` and **[Fjern linje]**.
- **Select another line:** tap it. **Deselect:** tap the selected line again; the rail shows the hint
  "Tryk på en linje for at ændre den". Adding another item selects the new line automatically.
- **Two of the same with different mods** (O6): tap Lille on the latte tile twice, so the second line
  is selected, then tap Soja.
- **Taps for O2:** Stor segment → Havre → MobilePay → Afslut salg = **4 taps**.

### 4.4 Choosing and counterbalancing

- **Start screen** (route `/`) fields:
  - **Deltagerkode**: validated `^P\d{2}$`.
  - **Variant**: segmented A/B.
  - **Blok**: 0 practice · 1 · 2.
  - **[Start session]**.
- **URL params** prefill the form (`/?p=P03&v=B&b=1`). They do not bypass it.
- **Counterbalancing:** an odd code (P01, P03, …) does **A in block 1, B in block 2**, and an even code
  does the reverse. Each block starts with its own 3-minute practice (block 0) on that variant.
- **With 7 participants**, 4 start on A and 3 on B. That imbalance is accepted and noted in FINDINGS.
- **UQ-2 injections happen in block 1 only**, so E1 and E2 evidence is split between variants. This is
  acceptable because the finalisation design (§5) is identical in both.

---

## 5. The finalisation moment (I4 / UQ-2)

**The tension.** Every extra tap at finalisation is paid ~100 times an hour, and every misunderstood
finalisation becomes a visible void.

**Decision (D-a10): two deliberate acts, no modal confirmation.**
1. Choose a tender.
2. Tap **Afslut salg**.

A confirmation dialog would be dismissed by habit within a shift. It costs speed on every sale and buys
almost no protection. The protection comes instead from:
- a separate, explicitly worded commit button, and
- a finalised state that is unmistakably different and **stays on screen until the barista dismisses
  it**.

### 5.1 Before: building

- **Basket header:** "Ny ordre" plus **[Ryd ordre]**.
- **Total row:** `I alt` with **`124,00 kr`** in 28 px tabular bold.
- **Tender row:** three equal buttons, 64 px tall: **Kort** · **MobilePay** · **Kontant**.
  - Single-select. **None is preselected** (KR1.2 requires zero wrong-tender, D-a11).
  - The selected tender is filled dark with a ✓, never shown by colour alone.
  - Tapping it again deselects it.
- **Commit button** (full width, 72 px, primary):
  - Basket empty: disabled, label **"Afslut salg"**.
  - Lines but no tender: disabled, label **"Vælg betaling"**.
  - Ready: enabled, label **"Afslut salg · 124,00 kr"**.
  - A tap while disabled logs `finalise.blocked {reason}`.
- **Fixed hint under the button** (15 px, secondary text): **"Når salget er afsluttet, kan det ikke
  ændres."**
- Pre-finalisation edits are free: no confirmation and no warnings.

### 5.2 The act

Tapping **Afslut salg** finalises immediately, with no spinner. The prototype assigns **Salg nr.
1001, 1002, …** per session. In the real product the server allocates `nr` at finalisation (CONTRACT
§2).

### 5.3 After: finalised (locked)

- **Basket header** becomes a dark slate band (#22313F, white text), slide-in ≤ 150 ms:
  🔒 **"Salg nr. 1004"**, with the chip **"Registreret"** to its right.
- **Lines** keep full legibility, with no greying (they are *locked*, not *broken*). A small lock glyph
  sits on each line.
- **Below the total:** **"Betalt: MobilePay"**.
- **Message box** (neutral, bordered):
  > **Registreret — kan ikke ændres.**
  > Salget er nummereret og gemt i kassens log. En fejl kan kun rettes ved at annullere salget, og
  > det kræver en leder.
- **Primary (72 px):** **[Næste ordre]**. This is the order boundary (§6.3). The view stays put after
  finalisation: **no auto-advance**, and an item tap does not start a new sale (D-a12).
- **Secondary (56 px, outline):** **[Annullér salg (kræver leder)]**.
- **Grid and tabs** dim to 40 % and become inert. A tap shows the toast
  **"Salget er afsluttet. Tryk “Næste ordre” for at starte en ny."** (2.5 s) and logs
  `tap.blocked {zone:'grid', reason:'finalised'}`.
- **A tap on a locked line** shows the toast **"Salg nr. 1004 er registreret og kan ikke ændres."** and
  logs `tap.blocked {zone:'basket-line', reason:'finalised'}`. This is UQ-2 behaviour (a).

### 5.4 The void mock: UI only, wired to nothing (D-107, S-1)

Tapping **Annullér salg (kræver leder)** opens a centred modal with these properties:
- 480 px wide, with a **dashed amber border** (#B26B00) and an amber badge at the top: **"PROTOTYPE ·
  IKKE FORBUNDET"**.
- **Title:** "Annullér salg nr. 1004"
- **Body:**
  > Dette er kun en prototype. Der sker intet med salget.
  >
  > I det rigtige system skal en leder godkende annulleringen med sin PIN-kode. Salg nr. 1004 bliver
  > **ikke slettet**: der registreres en annulleringspost, som kan ses i kassens log og af revisor.
  > Bagefter slår man det rigtige salg ind som et nyt salg.
- **Buttons:** only **[Luk]**. There is **no** approve, PIN field or "Annullér" action of any kind.
- **Logging:** `voidmock.opened {saleNo}` and `voidmock.closed {dwellMs}`.
- **Behaviour:** the sale stays exactly as it was, and no state changes. The code must not import
  anything from the repo's `src/` (AC-P9).

### 5.5 Re-ringing after E2

If the participant taps Næste ordre to ring a corrected sale, the **facilitator taps ◀** in the
facilitator strip, so the new interval is labelled **E2** again (§6.3). The script pointer then
continues from E2.

**Flagged for item 4, not decided here.** The contract journals `sale.discontinued` for an abandoned
sale (CONTRACT §4). "Ryd ordre" in the real product is therefore *not* invisible either, although it is
not a void. Whether pre-finalisation line removals are recorded is an item-4 design question. The
prototype treats every pre-finalisation edit as free, as I4 describes.

---

## 6. Session log

### 6.1 Envelope

```ts
interface SessionLog {
  schema: 'checkout-proto.session-log/1';
  appVersion: string;            // package.json version + build git short sha if available, e.g. "0.1.0+2cd1222"
  scriptId: 'counter-12/v1'; catalogueVersion: 'menu/v1';
  participantCode: string;       // ^P\d{2}$ — the ONLY participant field. No names, no free text.
  variant: 'A' | 'B';
  block: 0 | 1 | 2;              // 0 = practice, never scored
  sequence: string[];            // labels for this block (empty for block 0)
  device: { viewport: { w: number; h: number }; dpr: number; touch: boolean; platform: string }; // no userAgent string
  startedAtIso: string;          // wall clock at t = 0
  events: LogEvent[];
  endedAtT: number | null;
}
interface BaseEvent {
  seq: number;                   // 0,1,2… strictly increasing
  t: number;                     // ms since t0 = performance.now() at Start, 1 decimal, monotonic
  orderLabel: string | null;     // current interval's label (§6.3)
  type: string;
}
interface LineSnapshot { lineId: string; itemId: string; qty: number; choices: Record<string,string[]>;
                         unitPriceOre: number; lineTotalOre: number }
```

### 6.2 Event types

All events carry `BaseEvent`.

| type | payload | when |
|---|---|---|
| `session.started` / `session.ended` | — | Start / "Afslut session" |
| `tap` | `{ zone: 'tabs'\|'grid'\|'column'\|'basket'\|'tender'\|'finalise'\|'next'\|'modal'\|'facilitator', targetId: string, x: number, y: number }` | every `pointerdown` (raw). `targetId` = the element's `data-log-id` |
| `order.started` | `{ trigger: 'next-button'\|'session-start' }` | interval opens |
| `facilitator.label_set` | `{ from: string\|null, to: string }` | ◀ / ▶ in facilitator strip |
| `category.selected` | `{ categoryId }` | |
| `tile.tapped` | `{ itemId, target: 'tile'\|'segment', optionId?: string }` | |
| `sheet.opened` / `sheet.closed` | `{ itemId, mode: 'add'\|'edit', lineId? }` / `{ result: 'added'\|'saved'\|'removed'\|'cancelled' }` | A |
| `sheet.option_toggled` / `sheet.qty_changed` | `{ groupId, optionId, selected }` / `{ from, to }` | A (uncommitted) |
| `line.added` | `{ line: LineSnapshot }` | A: on Tilføj; B: on tile tap |
| `line.selected` / `line.deselected` | `{ lineId }` | B |
| `line.option_toggled` | `{ lineId, groupId, optionId, selected, line: LineSnapshot }` | B rail (committed) |
| `line.updated` | `{ before: LineSnapshot, after: LineSnapshot }` | A edit → Gem |
| `line.qty_changed` | `{ lineId, from, to }` | B rail stepper |
| `line.removed` | `{ line: LineSnapshot }` | both |
| `option.rejected_max` | `{ groupId, optionId }` | |
| `basket.cleared` | `{ lines: LineSnapshot[] }` | Ryd ordre |
| `tender.selected` | `{ tender: TenderId\|null, previous: TenderId\|null }` | |
| `finalise.blocked` | `{ reason: 'empty'\|'no-tender' }` | |
| `sale.finalised` | `{ saleNo: number, tender, lines: LineSnapshot[], totalOre, firstTapT: number, durationMs: number }` | Afslut salg |
| `tap.blocked` | `{ zone, reason: 'finalised'\|'sheet-open' }` | |
| `voidmock.opened` / `voidmock.closed` | `{ saleNo }` / `{ saleNo, dwellMs }` | |
| `toast.shown` | `{ id }` | |
| `log.exported` | — | |

### 6.3 Order boundaries and the KR1.1 interval

- **An interval** opens with `order.started`, either at session start or when **Næste ordre** is
  tapped. Its `orderLabel` is the next label in `sequence` after the **last label used**.
- **Facilitator strip** (top bar, grey 13 px "Ordre O4", with ◀ ▶ buttons of 44 × 44): re-labels the
  *current* interval. The participant never needs it. All its taps are in zone `facilitator`.
- **Every event carries `orderLabel`.** The scorer groups sales **by label**, not by position, so a
  mis-tapped Næste ordre or an E2 re-ring is fixable live, or afterwards by editing labels in the JSON.
- **firstTapT** is the `t` of the **first `tap` event in the interval** whose zone is in
  `{tabs, grid, column, basket, tender, finalise}`. Zones `next`, `facilitator` and `modal` are
  excluded.
- **durationMs** = `sale.finalised.t − firstTapT`. This is KR1.1's "first tap → tender confirmed",
  where *tender confirmed* means **Afslut salg**.
- If an interval holds several sales, each one's `firstTapT` is the first qualifying tap **after the
  previous finalisation** in that interval.
- **Persistence:** after every event the log is written to `localStorage` (`checkout-proto.log.current`).
  The start screen offers **"Eksportér forrige session"** when an unexported log exists.
- **Export** ("⋯" → **Eksportér log (JSON)**, also offered at "Afslut session") downloads
  `session-P03-A-b1-20261001T1012.json`. Nothing leaves the device.

### 6.4 Scoring: `score(log: SessionLog, key: ScriptKey, catalogue: Catalogue): ScoreResult`

1. **Canonicalise every line.**
   - Fill missing required groups with their default.
   - Drop empty optional groups and sort optionId arrays.
   - Key = `itemId + JSON(sortedChoices)`.
2. **Expand to units.** A line with qty n becomes n unit records. Do this for the expected and the
   actual basket.
3. **Exact match.** Remove identical units pairwise.
4. **Pair leftovers by `itemId`.** Use minimal differing-group count, with ties broken by order. For
   each pair, emit one `variant` discrepancy per differing variant group and one `modifier` discrepancy
   per differing modifier group.
5. **Unpaired leftovers.** If the same itemId exists on the other side (already exactly matched), the
   leftover is a `quantity` discrepancy. Otherwise it is an `item` discrepancy (a missing or extra
   product).
6. **Tender.** A mismatch is a `tender` discrepancy, counted separately as **wrongTender**.
7. **Which sale is scored.** For each label in `sequence`, score the **first** `sale.finalised` with
   that label. Further sales under a `typical` label are `extraSales`. A sequence label with no sale is
   `missing`. Sales whose label is not in the sequence are `unlabelled`.
8. **Pre-finalisation corrections** (UQ-2 "caught before"), counted per order up to the first sale:
   `line.removed` + `line.updated` + `line.qty_changed` (decrements) + `line.option_toggled` events on a
   line *after* another line was added + `basket.cleared`. This is a **heuristic count**, labelled so
   in output.

```ts
type DiscrepancyCategory = 'item' | 'variant' | 'modifier' | 'quantity' | 'tender';
interface Discrepancy { category: DiscrepancyCategory; itemId?: string; groupId?: string; expected?: unknown; actual?: unknown }
interface OrderScore {
  label: string; kind: 'typical'|'inject-before'|'inject-after';
  saleNo: number | null; durationMs: number | null; discrepancies: Discrepancy[];
  hasDiscrepancy: boolean; extraSales: number; preFinalCorrections: number;
  e2?: { blockedEditTaps: number; voidMockOpened: boolean; voidMockDwellMs: number | null;
         laterSales: number; laterSaleMatchesChanged: boolean; laterSaleIsDifferenceOnly: boolean;
         behaviour: 'void-and-rering' | 'rering-only' | 'difference-sale' | 'void-only' | 'no-till-action' };
}
interface ScoreResult {
  participantCode: string; variant: 'A'|'B'; block: 1|2; scriptId: string;
  orders: OrderScore[]; missing: string[]; unlabelledSales: number;
  summary: { scored: number; withDiscrepancy: number; discrepancyRate: number;   // KR1.2
             wrongTender: number; medianDurationMsTypical: number | null;        // KR1.1 numerator (O1–O10 only)
             postFinalisationErrors: number; preFinalCorrections: number };
}
```

**Scoring scope.**
- KR1.2 is scored over **every label in the sequence**: 12 in block 1, 10 in block 2. E1 is scored
  against its *changed* expectation, and E2's first sale against the *original*.
- KR1.1's median uses **O1–O10 only**.
- `postFinalisationErrors` = orders whose scored sale has a discrepancy.

### 6.5 Example

The order card says a large oat latte, MobilePay. The participant forgets the oat:

```json
{ "schema": "checkout-proto.session-log/1", "appVersion": "0.1.0+abc1234", "participantCode": "P03",
  "variant": "B", "block": 1, "sequence": ["O1","O2","…"], "startedAtIso": "2026-10-14T09:02:11.410Z",
  "events": [
    { "seq": 41, "t": 61022.4, "orderLabel": "O2", "type": "order.started", "trigger": "next-button" },
    { "seq": 42, "t": 63410.0, "orderLabel": "O2", "type": "tap", "zone": "grid", "targetId": "tile:latte:seg:stor", "x": 402, "y": 260 },
    { "seq": 43, "t": 63431.7, "orderLabel": "O2", "type": "tile.tapped", "itemId": "latte", "target": "segment", "optionId": "stor" },
    { "seq": 44, "t": 63432.1, "orderLabel": "O2", "type": "line.added", "line": { "lineId": "L1", "itemId": "latte", "qty": 1,
        "choices": { "size_milk": ["stor"], "milk": ["sodmaelk"] }, "unitPriceOre": 5700, "lineTotalOre": 5700 } },
    { "seq": 47, "t": 65120.3, "orderLabel": "O2", "type": "tender.selected", "tender": "mobilepay", "previous": null },
    { "seq": 49, "t": 66004.9, "orderLabel": "O2", "type": "sale.finalised", "saleNo": 1002, "tender": "mobilepay",
      "lines": [ { "lineId": "L1", "itemId": "latte", "qty": 1, "choices": { "size_milk": ["stor"], "milk": ["sodmaelk"] },
                   "unitPriceOre": 5700, "lineTotalOre": 5700 } ], "totalOre": 5700, "firstTapT": 63410.0, "durationMs": 2594.9 }
  ] }
```

The scorer returns the following for O2. It is one discrepant order, and it counts as a
post-finalisation error:

```json
{ "label": "O2", "saleNo": 1002, "durationMs": 2594.9, "hasDiscrepancy": true,
  "discrepancies": [ { "category": "modifier", "itemId": "latte", "groupId": "milk", "expected": ["havre"], "actual": ["sodmaelk"] } ] }
```

---

## 7. Prototype acceptance criteria

Each criterion names a test. "Verifier" means a real browser (Playwright or Claude-in-Chrome) at the
stated viewport, with a screenshot.

| # | Criterion | Test |
|---|---|---|
| **AC-P1** | Lives in `apps/checkout-proto/` with its own `package.json` and lockfile. No root `package.json`/lockfile/`tsconfig.json`, `src/`, `db/` or `tests/` change. | `git diff --stat main` |
| **AC-P2** | `npm install && npm run dev` starts Vite bound to **127.0.0.1 only** (`server.host: '127.0.0.1'`, `strictPort: true`). Same for `preview`. | config assertion test, plus the startup line read by the verifier |
| **AC-P3** | All participant-facing text is Danish, with the exact microcopy of §5. Money is shown as `62,00 kr`, with `font-variant-numeric: tabular-nums`. | snapshot / string test |
| **AC-P4** | Menu = the 46 items and 20 groups of §2, as typed data in `src/catalogue/menu.ts`. No category has more than 12 items. | unit test |
| **AC-P5** | Variant A behaves as §4.2: sheet, defaults preselected, Tilføj/Annullér, edit with Gem/Fjern linje, inert grid while open, no fast path. | component tests + verifier completes O2 in A |
| **AC-P6** | Variant B behaves as §4.3: segment tiles add instantly, the new line is auto-selected, rail chips apply immediately, rail qty and Fjern linje work. | component tests + verifier completes O2 in B |
| **AC-P7** | The variant is chosen on the start screen (prefilled by `?p=&v=&b=`). The block sets the sequence of §3. | unit test |
| **AC-P8** | Finalisation as §5: no preselected tender, button states and labels exactly as §5.1, no confirm dialog, locked state with sale number, inert grid/lines with toasts, Næste ordre required. | component tests + verifier screenshot of the locked state |
| **AC-P9** | Void mock as §5.4: amber "PROTOTYPE · IKKE FORBUNDET" badge, only a Luk button, sale unchanged afterwards. **No import from outside `apps/checkout-proto/`**, in particular none matching `correction`. | ESLint `no-restricted-imports` + a test that greps the built bundle and source for `../../src`, `src/core` and `correction` |
| **AC-P10** | Every `pointerdown` is logged as `tap`, plus the semantic events of §6.2. `t` is strictly monotonic and `seq` strictly increasing. | unit test on the logger |
| **AC-P11** | `durationMs` and `firstTapT` are computed as §6.3, with facilitator/next/modal zones excluded. | unit test |
| **AC-P12** | Export downloads valid JSON matching `SessionLog`, with the §6.3 filename pattern. The log autosaves to localStorage and can be recovered from the start screen. | Playwright download test |
| **AC-P13** | **No participant identifiers.** `participantCode` must match `^P\d{2}$` (Start is disabled otherwise). There are no other free-text fields anywhere in the app, and no userAgent in the log. | unit test |
| **AC-P14** | `src/script/key.json` ships all 12 orders and both sequences. A test recomputes every `expectedTotalOre` (and E2 `changed`) from the catalogue and **must equal §3** (O1 4500 … O10 18600). | unit test |
| **AC-P15** | `score(log, key, catalogue)` in `src/scoring/score.ts` implements §6.4. Unit tests cover at least: exact match = 0; missing item → `item`; wrong size → `variant`; wrong milk → `modifier`; qty 2 vs 1 → `quantity`; wrong tender → `tender` + wrongTender; 2 × qty-1 lines ≡ 1 × qty-2; explicit defaults ≡ implicit; extra / missing / unlabelled sales; median over O1–O10 only; all five E2 behaviours. | `vitest` |
| **AC-P16** | Touch targets: **≥ 44 × 44 px** everywhere, item tiles **≥ 56 px** in both dimensions (≈ 138 × 146 at 1024), chips ≥ 48 px tall, tender buttons ≥ 64, Afslut / Næste ordre ≥ 72. | Playwright bounding-box test at both viewports |
| **AC-P17** | At **1180 × 820 and 1024 × 768**: no page scroll (`scrollHeight ≤ innerHeight`, `scrollWidth ≤ innerWidth`) on the main screen in every category, with the sheet/rail open, and in the finalised state. | Playwright test, plus verifier screenshots at both sizes |
| **AC-P18** | **No network calls** after the initial dev-server load: no CDN fonts, no analytics, no `fetch`/`XMLHttpRequest`/`WebSocket` in app code. | Playwright `page.on('request')` asserts only same-origin dev assets + lint rule |
| **AC-P19** | Readability: text contrast ≥ 4.5 : 1 (aim 7 : 1 for labels and prices). Selection is never indicated by colour alone (✓ glyph + fill). Body ≥ 15 px. `touch-action: manipulation`, no hover-only UI. | axe-core run in Playwright + review |
| **AC-P20** | No artificial latency: no spinner and no animation over 150 ms. Tap → visible state change in the same frame on a desktop browser. On-device latency is measured in the session, not asserted here. | review + Playwright trace |
| **AC-P21** | Unit prices and totals in the basket always equal base + Σ deltas × qty, in øre integers. | property-style unit test |
| **AC-P22** | The verifier completes **one full scripted order (O4) end to end in each variant**, exports the log, runs `score` on it, and gets 0 discrepancies. | verifier report + screenshots |

---

## 8. Decisions and assumptions (the lane lead logs these as D-12x)

| id | Decision / assumption | Confidence |
|---|---|---|
| **D-a1** | Prototype answers UQ-1 and UQ-2 only. Value risk is explicitly not retired by it. | high |
| **D-a2** | Menu = 46 items in 6 categories, prices from ranges in 4 reached Danish sources (below the 5–10 target; ~16 fetches failed). Plant milk +5, decaf +5, syrup +5, extra shot +10. | medium (prices plausible; exact values unimportant to UQ-1) |
| **D-a3** | Two sizes (**Lille / Stor**), on milk drinks, black coffee and juice only. Espresso drinks and food have no size. | medium (Kjærs uses lille/stor; chains may use 3) |
| **D-a4** | One option-group model with `kind: variant \| modifier`. Variants are always required with a default. Removals are a multi modifier group rendered "Uden …". Syrup flavours are flat options, with no nested choice. | medium-high (also the shape offered to item 3 / catalogue) |
| **D-a5** | Variant A has **no fast path**: any item with groups opens the sheet, because a hidden gesture is undiscoverable on first use. | medium (FINDINGS / round 1 may reverse it) |
| **D-a6** | A and B share identical geometry (grid 3 × 4, option column, basket). Qty and remove live in the option column in both, and there is no line merging. The variants differ only in configure-then-commit vs commit-then-modify. | medium-high |
| **D-a7** | **Within-subject**, counterbalanced by code parity. The same O1–O10 in both blocks (block 2 permuted). **E1/E2 in block 1 only.** | medium (learning effects accepted; n = 7 is too small for between-subject) |
| **D-a8** | The order card shows the original order. E1/E2 changes are spoken only, and timing excludes reading. | medium |
| **D-a9** | Kaffe tab reselected on every new order. | low-medium |
| **D-a10** | Finalisation = **tender + "Afslut salg"**, **no confirmation dialog**, plus a fixed permanence hint and a locked state that persists. | medium. **This is the central bet of UQ-2.** If ≥ 2 of 5 cannot describe the consequence, revisit (e.g. a hold-to-finalise button) |
| **D-a11** | No tender is preselected. | high (KR1.2 "zero wrong-tender") |
| **D-a12** | The finalised state persists until **Næste ordre**. An item tap does not auto-start a new sale. This costs one tap outside the KR1.1 interval and buys a visible permanence moment plus a clean order boundary. | medium |
| **D-a13** | Cash = tender selection only. No amount-given or change calculation. | medium-high |
| **D-a14** | The **retail flow** that STRATEGY's D-89 amendment adds for shop participants is **not in this build**. The lane lead should log it as deferred to a follow-up unit, or explicitly drop it, so it is not lost. | medium (the caller scoped the prototype to UQ-1/UQ-2) |
| **D-a15** | Order boundaries come from Næste ordre plus a facilitator re-label strip. Scoring groups by label, not position. | medium-high |
| **D-a16** | KR1.1 interval = first qualifying tap → `sale.finalised`. KR1.2 counts E1 against its changed order and E2's first sale against the original. E2 is otherwise coded as behaviour. | medium |
| **D-a17** | The void mock offers **only "Luk"**, with no approve or PIN simulation, so it cannot be mistaken for a wired action (D-107). | high |
| **D-a18** | The log carries viewport, dpr, touch and platform, but **no userAgent** and no free text. The participant code is the only participant field. | high (S-3) |
| **D-a19** | The prototype is throwaway, to be deleted or archived after the round. Promoting it is a decision that must be logged. | high |
| **D-a20** | **For item 4 (flag, not decided):** `sale.discontinued` exists, so a cleared basket is not invisible in the real product. Whether line removals before finalisation are journalled needs settling before item 4's spec. | medium (flag) |
| **D-a21** | The sale number starts at 1001 per session (display only). The real `nr` is server-allocated at finalisation. | high |

---

## Sources

**Reached, with usable prices (fetched 2026-10-01):**
- CPH Museum café, Danish winter menu 2025/26 (PDF):
  <https://cphmuseum.kk.dk/sites/default/files/2025-10/_vinter%20menu%20%202526%20dansk%20med%20gl%C3%B8gg.pdf>
- Kjærs Kaffebar, Aarhus (spiseguidenaarhus.dk): <https://spiseguidenaarhus.dk/oversigt/kjaers-kaffebar/>
- Kaffebaren, Aarhus Street Food (spiseguidenaarhus.dk), which gave only two prices:
  <https://spiseguidenaarhus.dk/oversigt/kaffebaren-aarhus-street-food/>
- Espresso House DK prices via **third-party aggregator** fastfoodsmenu.com (undated, secondary):
  <https://fastfoodsmenu.com/priser-pa-espresso-house-menuen-i-danmark/>

**Reached, but no menu prices on the page:**
- <https://coffeecollective.dk/>
- <https://originalcoffee.dk/>
- <https://lagkagehuset.dk/menu> (content truncated)
- <https://spiseguidenaarhus.dk/oversigt/lagkagehuset-nordre-strandvej/>
- <https://www.novacircle.com/spots/europe/denmark/capital-region-of-denmark/copenhagen-municipality/copenhagen/riccos-kaffebar-0f5739/menu>
- Ældre Sagen, Espresso House offer page

**Failed:**
- **Truncated before any menu content:** Wolt pages for Espresso House Fields, Coffee First, Zen Café,
  Joe & The Juice (Østerbro, Valby), Espresso House Spektrum and Starbucks.
- **404:** statensnaturhistoriskemuseum.dk café page; Wolt Café Krone.
- **403:** skagenonline.dk.
- **Unreadable binary PDF:** cphmuseum 2024-09 English menu and 2023-11 menu, the vikingeskibsmuseet
  Café Knarr menu, the HAJ Museion menu.

**Seen as search-result summaries only (not opened, used as weak corroboration only):** Riccos
(visitdenmark listings), Coffee First and Zen Café on Wolt, Café Krone on Wolt, and Joe & The Juice on
Wolt.

**Project sources:** `.planning/STRATEGY.md` (§3 I4, §4, §5, §6, §7), `.planning/lanes/proto/BRIEF.md`,
`PROJECT.md`, `docs/CONTRACT.md` (§2 `nr` allocation, §4 event types incl. `sale.discontinued`).
