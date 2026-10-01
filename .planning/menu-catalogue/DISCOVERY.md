# DISCOVERY — item 3 · Menu & catalogue admin

**Phase 1 artifact.** Written 2026-10-01 by the product trio (product-manager holding PM; designer and
tech-lead perspectives covered by the same subagent and labelled as such), lane `catalogue`, branch
`lane/catalogue`. Input: `.planning/STRATEGY.md` (KR1.3, §0, §4, §7) + ROADMAP item 3.
Decisions: **D-140…D-153** in `.planning/DECISIONS.md`.

**Verdict (detail in §9): RESHAPED — proceed to `/agent-team:spec`.** The problem is real and blocks
item 4; the shape of what item 3 delivers changes: domain model first, the admin is a localhost-only
instrument for KR1.3 rather than the shipping owner surface, and the scope is cut to the KR1.3 task.

---

## 0. Honest starting position (inherited, unchanged)

- **Zero customer contact** still (STRATEGY §0). Every statement below about what owners do is a
  hypothesis. This phase did **no** user contact — that is **S-3**, human-owned. It did desk research
  (competitor documentation, §5) and read the codebase (feasibility, §6).
- **The `proto` lane's "For catalogue" findings were not checked.** The instruction was to read
  `git show origin/main:.planning/checkout-prototype/FINDINGS.md` after `git fetch origin`. This
  subagent had **no shell**, so neither command ran; the file does not exist in this worktree. Per
  D-114's rule the shape is decided here as a logged assumption (**D-148**) and **must be re-checked at
  SPEC** by whoever has a shell.

---

## 1. Opportunity assessment (framing)

| Question | Answer |
|---|---|
| **1. Business objective / KR** | **O1 — counter staff serve a real queue without the till being the bottleneck**, via its guardrail **KR1.3 — owner self-service**: share of owner-operators who add one product with one modifier group and change one price, unaided, and see it at the till; and median minutes. Target **≥ 4 of 5, median ≤ 5 min** (STRATEGY §5; target confidence *low*, D-88 #5). Also enabling: item 4 cannot sell without a catalogue (ROADMAP: "Blocks 4"), and SAF-T `articles` (F-4), `artGroupID` and `ppu` are routed here. Secondary trace: `PROJECT.md` §7.4 (M1 success criterion: "the owner changed a price and added a menu item without developer help"). |
| **2. Expected key result — the prediction, written before the work** | First KR1.3 round (5 owners): **3–4 of 5 unaided, median 6–8 min** — i.e. we expect to **miss** the target slightly on round 1 and hit it on round 2. Predicted failure point: **configuring the modifier group's selection rule** (required? one or several?), then confusing *variant* (size) with *tilvalg* (modifier). Price change: predicted near-100 % success, < 1 min. Recorded so the session can prove this wrong. |
| **3. Customer problem, in their words (hypothesis)** | *"When the oat milk goes up, or we add a seasonal drink, I don't want to ring the till company or wait for my nephew — I want to do it myself at closing and see it on the till tomorrow morning."* And from the retail side (D-89): *"I get a T-shirt in four sizes and three colours; I need each one to be its own thing I can sell and count."* Neither quote is real. |
| **4. Target persona** | **The owner, as admin** — STRATEGY §4 "knowingly not served well yet": served at a **threshold, not an optimum**. The milestone's lead persona (Mette, the counter barista) is the *consumer* of the catalogue's shape: how she taps a modifier dictates what the catalogue must express (STRATEGY §7.1). |

### Risks ranked by likelihood of killing this

| Rank | Risk | Why it ranks here |
|---|---|---|
| 1 | **Usability** | The KR is a usability KR. Competitors all spend help-centre pages explaining "variations vs modifiers" and min/max rules (§5) — evidence that this is where owners get lost. |
| 2 | **Business viability (compliance)** | VAT class per item, price-change journalling and receipt immutability touch the signed record. A wrong call is permanent (I4). |
| 3 | **Feasibility** | Low: the 2b core already takes the line as a caller-supplied snapshot (§6). Residual: line-level `artGroupID`/`ppu`, priced-modifier representation. |
| 4 | **Value** | Low *as a question of whether to build*: there is nothing to sell without a catalogue. High only if read as "is self-service a reason to switch" — which is not this item's claim. |

---

## 2. Ideation — solutions considered

Two independent axes: the **data model shape** and the **admin surface**.

### 2.1 Data model shape

| Option | Description | Verdict |
|---|---|---|
| **M-A · Flat products only** ("what if we just…") | Every size is its own product; a modifier is a separate product tapped after the drink. No variant or modifier concept at all. | **Rejected.** Cheapest, but fails KR1.3's literal task ("one modifier group"), explodes the till grid (3 sizes × N drinks), and is exactly the workaround café owners call *"not how humans order"* on Shopify POS, which lacks native modifiers (§5, W-4). |
| **M-B · Product + variant axes + reusable modifier groups** | A **product** belongs to a **category**. It has **0..3 option axes** (e.g. *Størrelse*; or *Størrelse* × *Farve*); each **variant** is one combination with its own **absolute price**, own **artID**, own VAT class (defaulting to the product's). **Modifier groups** (*tilvalgsgrupper*) are reusable across products, carry a **selection rule (min, max)**, and contain **options** with a price delta ≥ 0. | **Chosen (D-141).** The convergent industry shape — Square (variations + modifier sets with required/min/max), Lightspeed K (modifier groups, min/max 1–99), Zettle (≤ 3 options, ≤ 100 variants), Shopify (3 options) (§5). Represents both the café case and D-89's retail grid (size × colour, SKU per variant) with one model. |
| **M-C · Modifiers only** | No variants: size is a required single-select modifier group with price deltas. | **Rejected.** Elegant for cafés, but a modifier combination has **no article identity** — no SKU, no `artID` of its own, nothing to count — so it cannot represent D-89's retail grid, and every size-priced drink becomes "base price + delta" arithmetic for the owner. Kept as a *presentation* option: the till may show sizes like a modifier sheet whatever the data says; that is `proto`'s finding to make. |
| **M-D · Generic attribute/EAV** | Products with arbitrary key/value attributes and price rules. | **Rejected.** Maximum flexibility, maximum owner confusion, and price derivation becomes a rules engine — the opposite of a threshold persona. |

### 2.2 Admin surface

| Option | Description | Verdict |
|---|---|---|
| **S-A · Seed file in the repo** | Owner (or we) edit a JSON/YAML file; a loader imports it. | **Rejected as the owner surface** — "unaided" is impossible for the persona. **Kept** as the dev/test fixture path (a 30–60 item café menu is needed by tests and by the KR1.3 session anyway). |
| **S-B · CLI** | `catalogue add-product …` | **Rejected.** Fails the persona outright; no owner will use it. |
| **S-C · Localhost web admin under `apps/catalogue-admin/`** | Danish-language, tablet/laptop web UI bound to `127.0.0.1` only, never deployed or tunnelled, over a `src/catalogue/` domain service. Includes a **read-only till preview** (the category/product grid as the till will lay it out; no sale, no journal). | **Chosen (D-142, D-151).** The only option that can measure KR1.3. Honest limit: it is **the instrument and the M1 surface, not the shipping owner admin** — a network-reachable admin needs auth, which is item 5 and is **S-1**. |
| **S-D · Admin inside the till app** | Catalogue editing behind a menu on the till itself. | **Rejected for now.** Puts catalogue writes on the shared, network-attached device with no auth (C6, no PIN until item 5) — that is the S-1 shape. Revisit after item 5. |

---

## 3. Prototype — what was built at what fidelity, and why

**Nothing was built**, deliberately. The riskiest open question (usability of modifier-group setup)
needs a real owner, which is S-3; a prototype tested on no one retires nothing. The cheapest artifacts
that *did* retire risk were: (a) **reading the 2b code** for the snapshot question (§6 — a feasibility
"spike by reading", conclusive because the API takes no catalogue reference at all), and (b) **desk
research** on how incumbents model the same thing (§5). The usability instrument is designed in §8 for
the human to run against the first built admin; per the brief it is **not** a build precondition.

---

## 4. The four risks

### 4.1 Value — **accepted** (owner: product-manager) · D-153

- **Evidence:** there is nothing to sell without a catalogue — item 4 is blocked on it (ROADMAP). Every
  incumbent opened ships owner self-service catalogue editing (§5); its *absence* is a documented
  reason to abandon a POS (Shopify thread, §5 W-4). So self-service is **table stakes**: failing it is
  a churn cause; succeeding at it wins nobody over.
- **What is not claimed:** that catalogue admin is a reason to switch tills (I1's weakest assumption).
  It is not, and no number here says so.
- **Consequence for scope:** build to the **threshold** STRATEGY §4 sets, not to delight. Anything not
  needed for KR1.3's task or for item 4 to sell is out (§7).
- **Baseline still owed:** "How do you change a price today — yourself, a vendor ticket, or never?"
  is asked in the KR1.3 session (§8) and timed where self-service.

### 4.2 Usability — **open; designed against, measured later** (owner: product-designer perspective)

Design assumptions to be tested by §8, each a hypothesis:

| # | Assumption | Design response |
|---|---|---|
| UA-1 | Owners do not think in "min/max". | Present the selection rule as three plain-language presets — **"Vælg præcis én"** (1/1), **"Vælg op til N"** (0/N), **"Valgfri, så mange de vil"** (0/∞) — with raw min/max only behind "Avanceret". (Square and Lightspeed both expose raw counts; both need help pages to explain them, §5.) |
| UA-2 | "Variant" vs "tilvalg" is the main confusion. | A new product starts with **no variants and one price**. Sizes are added via an explicit "Tilføj størrelser/varianter" step that turns the single price into a per-variant price table. Tilvalg (modifier groups) are attached in a separate, visibly different section. Terms: *Kategori, Vare, Variant, Tilvalgsgruppe, Tilvalg, Pris, Moms*. |
| UA-3 | Reusing a group ("Mælk" on every coffee) is what owners want, but creating one inline is what they'll try first. | Create-inline-then-reuse: a group created while editing a product is saved as reusable and offered on the next product. |
| UA-4 | Owners do not know or want to choose VAT. | Default **Moms 25 %**, preselected; the alternative is visible but not prompted (I5, D-144). No VAT configuration screen. |
| UA-5 | "Did it work?" is answered by seeing it where staff will. | The till preview is one tap from the saved product. "Sees it at the till" is part of the KR task. |
| UA-6 | Price changes take effect for the next sale, never for a sale in progress or a past receipt. | State it once on the price field ("Gælder fra næste salg"). Technically guaranteed (§6). |

**Not retired.** The protocol in §8 is the instrument. Until it runs, KR1.3 is **unmeasured** and the
item cannot claim it moved.

### 4.3 Feasibility — **retired by reading the code**, with named residues (owner: tech-lead perspective)

**The load-bearing question — can a finalised sale snapshot price and VAT so receipts never depend on
mutable catalogue rows? — is answered YES, by construction, in 2b:**

- `finaliseSale` takes each line **as caller input**: `lineId`, `lineType`, `description`, `artId`,
  `qnt`, `lineAmntInMinor`, `lineAmntExMinor`, and a full **`TaxRuleV1`** (`label`,
  `rateBasisPoints`, optional `vatCode`) — `src/core/finalise.ts` `AcceptedLine`, `src/core/tax.ts`.
  Nothing in finalisation, replay or rendering looks anything up; `tax.ts`: *"Nothing in this module —
  and nothing downstream of it — ever looks a rate up at read time."* V-7 proved a byte-identical
  re-render after a 25 % → 20 % change.
- So the catalogue is a **pure upstream source**: item 4's till reads the catalogue, builds the line
  snapshot, and hands it to `finaliseSale`. The catalogue never appears in the journal path.
- **What item 3 must add to keep it that way (D-143):** an import-boundary test that nothing under
  `src/core/`, `src/journal/`, `src/receipt/` imports `src/catalogue/` — the C7/AC-3 guarantee is
  currently true by absence, and absence is what a later unit erodes.

Other checks:

| Concern | Finding | Decision |
|---|---|---|
| **Tenant key (C5)** | The tenant is `company` (`company_id uuid`, CVR-unique) on every 2b table (`db/migrations/0001_event_core.sql`). | Every catalogue table carries `company_id NOT NULL` (**D-149**). |
| **Per-store overrides (item 14)** | `location` exists under `company`. | Prices keyed so a location-scoped override row can be added later **without migrating existing rows**; nothing location-scoped is exposed in M1 (**D-149**). Exact shape: RESEARCH. |
| **`artID` stability** | `art_id` lands on immutable journal lines; SAF-T `articles` (F-4, item 3's) is keyed by it; type `IdentificationString36`. | `artID` ≤ 36 chars, **immutable once used on a finalised line and never reused** for a different article (**D-143**). |
| **Line-level amounts (CONTRACT §7.11)** | Finalisation refuses per-unit-rounded-then-multiplied lines. | Catalogue stores **VAT-inclusive** prices as `bigint` minor units (**D-145**); item 4 derives `lineAmntEx` at line level. Catalogue never stores an ex-VAT price. |
| **`artGroupID`, `ppu`, `articles`** | Routed to item 3 by 2b (SAFT-SUFFICIENCY rows 4, 10; F-4). `sale.finalised` payload v1 is **closed** — adding line fields is payload v2 + `transaction_line` columns + contract bump. | Item 3 owns the **source data** (category id → `artGroupID`, unit price → `ppu`, article master → `articles`). **Who lands the line columns** (item 3 vs item 4) is a RESEARCH/PLAN call, leaning item 4 because it writes lines (**D-152**). |
| **Priced modifier in the journal** (STRATEGY §7.2) | `ctLine` has no modifier element. | Deferred to RESEARCH as directed; leaning **own `ctLine` with its own `artID`** (refunds join on `lineId`, D-107 #1, so a refundable extra wants its own line). The **catalogue model is neutral** to the choice (**D-147**). |
| **Migrations (LANES R-2)** | First schema change after 2b; `saft` waits on it. | First schema unit small (core catalogue tables only), READY early. PLAN sizes it. |
| **Journal-path isolation (J-14, J-16)** | Catalogue tables are master data, not journal data. | Not added to the protected set; no catalogue write path touches a journal table; catalogue holds no transaction data (J-16). |

**Residues (not blockers):** the modifier-line representation (RESEARCH), the line-column owner
(PLAN), price-change journalling (S-5, §4.4).

### 4.4 Business viability — **retired for cost/security/support; compliance questions routed to S-5** (owner: product-manager)

| Dimension | Assessment |
|---|---|
| **Cost to serve** | None external. No new vendor, no hosting (localhost). |
| **Security** | **Admin binds `127.0.0.1` only; never deployed, never tunnelled.** No auth exists until item 5, so **any design that makes catalogue writes reachable over a network is S-1** — stop and ask. The till preview is read-only. **Nothing in item 3 may expose `recordCorrection`** by any route (D-107) — the admin has no sale, refund or correction function at all. |
| **Support** | Self-service *reduces* support load — the point of the KR. |
| **Compliance — VAT class set** | Only **already-recorded** interpretations are used: SAF-T standard VAT codes **`1` = 25 %, `0` = 0 %** (2a `CONFIRMATIONS.md` §4, I5). The catalogue offers exactly these two classes, **25 % default**; the owner picking one per product/variant is **data entry** (BRIEF). Modifier options inherit their product's class (**D-144**). No rate editing by owners. |
| **Compliance — receipts** | Editing the catalogue never changes an issued receipt (C7): guaranteed by §4.3. |
| **Compliance — price change event** | SAF-T's event code list includes *price change* (2a §4). Whether item 3 **must** journal it is **not established** and is **not decided here** (STRATEGY §7.3). Catalogue keeps its own append-only price history so either answer is cheap (**D-146**). |

**S-5 questions (stop for the human; listed, not decided — item 3 builds on with the recorded classes):**

- **Q-S5-1 · Which goods, if any, a café or small shop may record at 0 % (code `0`), and how that line
  must be labelled** ("Moms 0 %" vs "momsfri"). The catalogue offers the class; it gives **no** guidance
  on which goods qualify, because that guidance is a legal reading.
- **Q-S5-2 · Must a catalogue price change be journalled** as a SAF-T *price change* event (code list
  §2.5, basicType 13) under momsbekendtgørelsen § 64 / the technical description? If yes, it needs an
  eleventh `journal_event` type — a migration and contract bump (CONTRACT §4: "adding an eleventh type
  is a migration, on purpose").
- **Q-S5-3 · May a priced modifier take a different VAT class from its parent product** (e.g. a 0 %
  item sold as an add-on to a 25 % one)? Item 3 assumes **no** (inherit) and offers no override.

These belong in the same advisor contact as U15 and KR2.3 (STRATEGY §8). None blocks the build: the
build uses only the recorded classes, inherits on modifiers, and keeps price history.

---

## 5. Desk research — how incumbents model this

**Opened (WebFetch, 2026-10-01):**

| # | Source | What it says (as read) |
|---|---|---|
| W-1 | Square, *Modifiers and categories with Square for Restaurants* — <https://squareup.com/help/au/en/article/6426-modifiers-and-categories-with-square-for-restaurants> | Items have **variations** ("different forms of the item that are fixed, like small or large size") and **modifier sets** ("customisation options during the sale of an item, like adding cheese"). Modifiers can be **required**, with a **minimum** > 1, and a **maximum** when more than one is allowed. Modifier prices may be positive or negative. Nesting up to 3 levels. |
| W-2 | Zettle, *Setting up VAT rates* — <https://www.zettle.com/gb/help/articles/0741238-setting-up-vat-rates> | A **default VAT rate** applies to future products; **per-product override** in product details; bulk change. Says nothing about past sales. |
| W-3 | Lightspeed K-Series, *Understanding modifiers and modifier groups* — <https://k-series-support.lightspeedhq.com/hc/articles/51623634913051> | "Selection is required" → set **minimum and maximum, 1–99**. Modifiers are zero-cost by default; a price is set per modifier **within a group**. Modifiers/groups **cannot be deleted, only archived**. |
| W-4 | Shopify Community, *How can I add modifiers to POS systems for better cafe usage?* (2023-04 → 2024-10) — <https://community.shopify.com/t/how-can-i-add-modifiers-to-pos-systems-for-better-cafe-usage/209346> | Shopify POS has **no native modifiers**; cafés use variants (capped) or third-party apps; *"…is not how humans order"*; one owner: *"we just can't take it anymore."* |

**Search-result summaries only (not opened; used for corroboration, no figure relied on):**
Zettle product library — up to **3 options, 100 variants** per product (izettle.com/gb/help/articles/1165263);
Shopify — 3 options per product, variant cap raised from 100 to 2,048 in Oct 2025 (third-party blogs);
Lightspeed K-Series variants "appear under the same product button" (k-series-support article
1260804656389 — **404 when fetched**); SumUp POS Lite — variants and order options added in the web
profile, synced to the tablet (sumup.com/en-ie product page); Revolut POS Danish help — *produktvariationer*
vs *modifikationer* (**403 when fetched**). **Flatpay and onlinePOS:** no catalogue-admin documentation
found by search; nothing is claimed about how they model it.

**What the research supports:**
1. **Variants and modifiers are distinct concepts in every café-capable incumbent** (W-1, W-3) and
   their absence breaks cafés (W-4) → M-B over M-A/M-C.
2. **Selection rules are min/max everywhere**, and every vendor needs help text to explain them → UA-1.
3. **≤ 3 option axes** is the convergent cap for retail grids (Zettle, Shopify) → M-B's 0..3 axes.
4. **Default VAT + per-item override** is the standard pattern (W-2) → D-144.
5. **Archive, don't delete** (W-3) — consistent with our artID-immutability need → D-143.

---

## 6. Chosen option (summary)

**M-B + S-C.** A `src/catalogue/` domain (categories; products with 0..3 option axes; variants with
absolute VAT-inclusive prices, own immutable `artID`, VAT class from the two recorded codes defaulting
to 25 %; reusable modifier groups with min/max shown as plain-language presets, options priced as
deltas ≥ 0 that inherit the product's VAT class; append-only price history; `company_id` on every row;
archive not delete), consumed by item 4 as a **snapshot source only** — nothing on the journal path
imports it. A Danish-language **localhost-only** admin under `apps/catalogue-admin/` with a read-only
till preview, which is the KR1.3 instrument and the M1 owner surface; a network-reachable admin waits
for item 5 and is S-1.

---

## 7. Scope cut (D-150)

**In (for SPEC to turn into ACs):** categories (ordering); products; variants on 0..3 axes (UI for the
café single-axis case first-class; the retail multi-axis grid representable and creatable, polish
optional); modifier groups + options with presets; price edit with history; VAT class (2 recorded
codes, 25 % default); archive; read-only till preview; a seeded realistic café menu (30–60 items) as
fixture; catalogue read API for item 4; `articles` source data.

**Out (named so they don't creep in):** images; scheduled/happy-hour pricing; multiple menus; stock and
86'ing; bulk import/export; per-store prices (item 14 — not precluded); negative-priced modifiers
("uden mælk −5 kr"); nested modifier groups; combos/bundles; discounts (item 5); VAT configuration;
any network-reachable surface; any sale, refund or correction function.

---

## 8. The KR1.3 instrument — usability-session protocol (for the human to run)

**Status: designed, not run. Running it is S-3 (contacting real people) — human-owned.** It is **not**
a precondition for building item 3; it is how item 3's outcome gets measured. Run against the first
built admin; re-run the "at the till" leg once item 4's till exists.

**Participants.** 5 owner-operators of Danish single-location counter-service cafés (STRATEGY §4),
**plus ≥ 1 small-shop owner** (D-89) reported **separately**. Screener: makes menu/price changes today
(any method); has not seen this product; not an IT professional. Reuse the 2 owner-operators already
recruited for the checkout prototype (STRATEGY §6) where possible.

**Setup.** Facilitator's laptop running the localhost admin + till preview (nothing reachable off the
laptop). Pre-seeded café menu ("Café Prøve") with categories *Varme drikke, Kolde drikke, Kage, Frokost*.
Screen + audio recording **only with consent**; no names or identifiers stored in `.planning/` (D-118 #7
standard: consent wording is a draft for the human to approve). Danish UI, Danish task cards.

**Baseline (before tasks, 3 min).** "Sidst I ændrede en pris — hvordan gjorde I? (selv / ringede til
leverandøren / har aldrig gjort det)". "Hvor lang tid tog det?" If self-service and they can show it on
their own system, time it.

**Tasks (read from a card; timer starts on "go", stops when the participant says it is visible at the
till preview):**

| Task | Card text (draft) | Success = |
|---|---|---|
| **T1** | "Tilføj en *Chai latte* under *Varme drikke* til 42 kr. Kunden skal vælge mælk: sødmælk (gratis), havre (+5 kr) eller soja (+5 kr) — præcis én." | Product in the right category, price 42,00, Moms 25 %, group with exactly those 3 options at 0/5/5 and rule 1/1, visible in preview. |
| **T2** | "Cappuccino stiger fra 38 til 40 kr fra i morgen. Ret prisen." | Price 40,00 on the right product (all its variants if it has sizes — the card's café has one size, to keep T2 about price), visible in preview. |
| **T3** | "Vis mig, at baristaen kan se begge dele nu." | Participant navigates to both in the preview unprompted. |
| *T4 (shop participant only, secondary)* | "Tilføj en T-shirt i S, M, L og farverne sort og hvid, 199 kr." | 6 variants, each with its own article id, visible. |

**Unaided** = the facilitator only repeats the card. **Hint ladder** (any rung = *aided*, recorded which):
(1) "Hvor ville du lede efter det?" (2) points at the screen region (3) does the step. **Abandon** at 10 min
per task.

**Measures.** Per participant: unaided Y/N for T1+T2+T3 combined (the KR's unit); time for T1+T2+T3
combined (KR median); per-task errors against the key (wrong price, wrong rule, wrong category, VAT
changed from default); the step where the first hesitation > 10 s occurred; one post-task question —
"Hvad sker der med de kvitteringer I allerede har udstedt, når I ændrer prisen?" (checks UA-6).

**Pass rule (KR1.3).** **≥ 4 of 5 unaided, median ≤ 5 min.** Compare against the §1 prediction
(3–4/5, 6–8 min). Shop participant reported separately and not counted in the 5.

**Output.** `.planning/menu-catalogue/KR1.3-SESSIONS.md`: anonymised per-participant rows, the coded
failure steps, and whether UA-1…UA-6 held. A miss → a redesign unit, not a re-target.

---

## 9. Verdict — **RESHAPED** (proceed to SPEC) · D-140

**Not killed:** the problem is real and blocking — item 4 cannot sell without it, F-4's `articles` and
the `artGroupID`/`ppu` gaps are routed here, and `PROJECT.md` §7.4 is an M1 exit criterion.

**Not simply "validated":** two of the four risks are not retired with evidence — usability is open
(instrument designed, not run; S-3), and value is *accepted* as table stakes rather than evidenced. And
the item as written ("owner … unaided") silently assumes an owner-reachable admin, which today can only
be localhost (S-1 otherwise). So the shape changes:

1. **Domain model first.** The first build unit is the small schema + `src/catalogue/` service, READY
   early so `saft` can follow (LANES §5) and item 4 can open.
2. **The admin is a localhost instrument and the M1 surface, not the shipping owner admin.** The
   network-reachable version waits for item 5 and is an S-1 stop when it comes.
3. **Scope cut to the KR1.3 task + what item 4 needs** (§7).
4. **Three compliance questions go to the human as S-5** (§4.4) and do not block the build.

| Risk | Status | Owner |
|---|---|---|
| Value | **Accepted** — necessity, threshold not delight (D-153) | product-manager |
| Usability | **Open** — designed against UA-1…6, measured by §8 (S-3, human) | product-designer |
| Feasibility | **Retired** by code reading; residues to RESEARCH/PLAN (D-143, D-147, D-152) | tech-lead |
| Business viability | **Retired** for cost/security/support; compliance via recorded classes only, three S-5 questions listed (D-144, D-146) | product-manager |

## 10. Exit gate (asserted by the trio, for reviewer verification)

| Gate item | Asserted | Where |
|---|---|---|
| Opportunity assessment written, traced to an objective and KR | ✅ | §1 — O1 / KR1.3 |
| Prediction recorded before the work | ✅ | §1 row 2 |
| More than one solution considered, rejections recorded | ✅ | §2 (4 model options, 4 surface options) |
| Prototype at a fidelity justified by risk | ✅ — none built, with the reason | §3 |
| All four risks retired-with-evidence or explicitly accepted with a named owner | ✅ — usability is **open with an instrument**, stated as such rather than claimed | §4, §9 |
| S-trigger questions written, not decided | ✅ | §4.4 Q-S5-1…3 |
| Verdict recorded | ✅ RESHAPED | §9 |
| Not done, said plainly | `proto` FINDINGS.md **not checked** (no shell) — D-148, re-check at SPEC | §0 |
