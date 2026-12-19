# PROJECT.md — POS-all-in-one

**Level 1 artifact** (the whole product, defined once). Owner: product-manager.
**Status:** ✅ signed off 2026-08-16 · **Written:** 2026-08-15 · **Supersedes:** nothing (first definition)

This document decides *what the product is*. `ROADMAP.md` decides *in what order it gets built*.
Neither designs nor builds anything — each roadmap item flows down through
`/discovery → /spec → /research → /plan → /build → /review → /checkpoint` as its own bounded
slice, under a milestone `STRATEGY.md`.

---

## 1. Problem, and why now

A Danish café or small restaurant today runs on a POS that is either (a) a cheap tablet app that
takes money but leaves the owner doing bookkeeping by hand, or (b) an expensive vendor terminal
with a locked-down contract, per-terminal licence fees, and integrations the owner cannot change.
Both leave the same gap: **the till and the books are separate systems**, so every day ends with
someone re-typing numbers.

Two things make now the moment:

1. **Regulation turned the till into a bookkeeping instrument.** Danish rules oblige cafés and
   restaurants to run a *digital sales registration system* with a tamper-evident electronic
   journal, and the Bookkeeping Act pushes businesses toward digital, exportable, auditable
   records. A POS that produces a clean audit trail and a bookkeeper-ready export is no longer a
   nice-to-have — it is the legal shape of the product.
   *(Exact obligations are a named research target — see §6 Risks. Nothing in this document should
   be treated as a compliance ruling until that research lands.)*
2. **The parts got cheap.** Payment terminals, tablets and cloud hosting are commodity. What is
   still scarce is a system that keeps selling when the network drops and still reconciles
   correctly afterwards — the failure every operator has a story about.

## 2. Who it is for

**Primary user (the MVP is designed around this one):** a Danish café or small restaurant,
counter or table service, one location, 2–10 staff on shared tablets.

| User | Job to be done | Success looks like |
|------|----------------|--------------------|
| **Barista / server** (primary) | Take an order at speed, keep a table's tab open, split the bill at the end, get the kitchen the ticket | Never waits on the screen; never blocked by a colleague on the same tablet |
| **Shift lead / manager** | Void or discount with authority, close the day, count the cash drawer | The day closes in minutes and the numbers agree with the drawer |
| **Owner** | Know yesterday's takings; hand the bookkeeper something correct | Exports the period and stops re-typing numbers |
| **Bookkeeper / auditor** (indirect) | Reconstruct what was sold and what was corrected | Every sale, void and correction is recoverable in sequence |

**Secondary, later:** small retail; multi-store operators. Explicitly **not** designed for in
milestone 1 — see §4.

> **The founder's intent, stated 2026-09-15, outranks the ordering above:** this product is **not
> only for cafés**. A central hope is to help **small, local shops and stores, such as independent
> clothing brands**. Cafés stay the *first* segment in milestone 1 (D-89), because the event core was
> built for the regulated branches. Small retail is a **first-class target the product must grow
> into**, not an afterthought:
> - Catalogue design (item 3) must not close the door on retail variants (size × colour, SKU per variant).
> - Discovery conversations include shop owners from now on, so evidence rather than habit decides
>   which segment leads.
> See `.planning/DECISIONS.md` D-89.

## 3. In scope — the capabilities that define the product

Ordered by when they matter, not by size. Milestone 1 membership is set by `ROADMAP.md`.

- **Order entry & checkout** — build an order, take payment, produce a compliant receipt.
- **Menu & catalogue administration** — products, categories, prices, modifiers/variants, VAT class
  per item. Owner-editable without a support ticket.
- **Open tabs & split bills** — hold a table's order open across time and multiple staff; split by
  item or evenly at payment. The defining café/restaurant behaviour.
- **Kitchen ticket routing** — send ordered items to a kitchen surface (display and/or printer).
- **Staff identity & authority** — per-employee PIN on a shared tablet; every sale attributed;
  manager PIN gates voids, refunds and discounts.
- **Day-end reporting** — shift open/close, cash count, takings by tender and VAT rate, variance
  against the drawer; export for the bookkeeper.
- **Audit trail** — an append-only, tamper-evident record of every sale, void and correction, in
  unbroken sequence. Not a feature bolted on later; the spine the above hang from. **Tamper-evidence
  is a signed, chained record — not append-only storage alone** (see the correction in §5 C3).
- **Offline-first operation** *(later milestone, protected from day one)* — keep selling with no
  network and reconcile on reconnect. See §5.

## 4. Non-goals — what this product is deliberately not

Naming these is the point of this document; each one is a thing we will be tempted to build.

- **Not a payment service provider.** The product will never store or transmit raw card data. Card
  payments go through a certified terminal or provider; we stay out of PCI-DSS scope by design.
  A payment we cannot delegate is a payment we do not accept.
- **Not multi-store, in milestone 1.** One store, one register set. Central catalogue, cross-store
  pricing and consolidated reporting are a later milestone — but the data model must not assume
  a single store forever (see §5).
- **Not a full ERP / accounting package.** We produce a correct, exportable record. We do not do
  double-entry ledgers, payroll, or supplier invoicing. We integrate with the bookkeeper's tool;
  we do not replace it.
- **Not table-plan / floor-management software** in milestone 1. Tabs are named, not drawn on a
  floor plan.
- **Not a customer-facing ordering product** (QR self-order, delivery-platform integration,
  loyalty/CRM). Adjacent and plausible; out of the first product.
- **Not retail-depth inventory.** No purchase orders, stock takes or supplier management in
  milestone 1. Café-grade stock (86'ing an item) only, and only where the roadmap says so.
- **Not certified on any market other than Denmark** at first release.

## 5. Key constraints — the decisions the roadmap must respect

**C1 — Denmark first.** 25% moms with reduced/zero cases handled as data not code; Danish receipt
content requirements; the digital sales-registration and bookkeeping obligations of §1. MobilePay
is an expected tender in this market and must fit the tender model even before it is implemented.

**C2 — Payments are pluggable, and start unintegrated.** Milestone 1 records cash and
manually-confirmed card tenders behind a **payment port**; no terminal SDK ships in it. A real
provider (Stripe Terminal, Nets/Verifone/Viva) arrives later as its own risk-retiring milestone
with an end-to-end spike before anything depends on it. *Consequence to accept honestly:* until
that lands, the product is not yet a complete till for a real café — it is a correct one.

**C3 — Online-only in milestone 1; offline-first is a funded later milestone, and milestone 1 must
not foreclose it.** This is the one constraint with teeth, because retrofitting offline into a
CRUD-shaped system is a rewrite. Milestone 1 therefore pays a small, specific tax up front:

- a sale is written as an **append-only event**, never an in-place mutable row;
- every event carries a **client-generated identifier** and is **idempotent on replay**;
- totals, tabs and reports are **projections** derived from that event stream;
- no server-generated autoincrement is load-bearing in business logic.

That is the same shape the audit trail of §3 requires, and it is the architectural centre of the
product.

> **⚠️ Corrected at checkpoint 2026-08-22 (items 1 + 2a).** This paragraph used to end *"one design
> decision satisfies both the Danish e-journal obligation and the future offline sync."* **It does
> not.** Append-only buys the *immutability* half; momsbekendtgørelsen **§ 64** (BEK nr 1435 af
> 29/11/2023, read directly by item 2a) separately mandates a **digital signature per transaction,
> RSA-SHA512-3072 under an OCES3 VOCES certificate, chained onto the previous transaction's
> signature** per (company, cash register), with the consecutive number unique per CVR. The offline
> sync claim stands; the compliance claim was wrong and is the reason risk R1 was funded as roadmap
> item 1. See `docs/ARCHITECTURE.md` and
> `.planning/compliance-confirmation-pass/CONFIRMATIONS.md`.

**C4 — Web first, desktop shell later.** A tablet-first responsive web app (installable as a PWA)
is the single codebase. Hardware that a browser cannot reach — cash drawer, USB receipt printer,
some card terminals — waits for the desktop shell milestone. Hardware access is therefore behind a
**device port** from the start, with a browser-capable driver first.

**C5 — Multi-tenant-shaped data, single-store behaviour.** Rows carry a store/tenant key from the
first migration even though milestone 1 exposes exactly one store. Adding the column later is a
migration across every table; carrying it now is free.

**C6 — Shared-device reality.** One tablet, many staff, no logout ritual. Authority is per-action
(PIN), not per-session. Never design a flow that assumes the device belongs to one person.

**C7 — Money is never a float.** Minor units as integers, currency explicit, rounding rules stated
once and tested. Tax computed per line with the rule recorded on the line, so a historical receipt
can always be re-derived.

## 6. Named risks — retire these early, in this order

The roadmap sequences by these, not by feature appeal.

| # | Risk | Why it is load-bearing | How it gets retired |
|---|------|------------------------|---------------------|
| **R1** | **Danish compliance is under-specified.** We do not yet know exactly what the sales-registration and e-journal rules oblige — journal contents, receipt fields, export format, retention. | It constrains the event schema, which everything else is built on. Discovering it after the schema ships is the expensive path. | A dedicated compliance research item **before** the first schema is frozen. Primary sources (SKAT / Erhvervsstyrelsen), written into `RESEARCH.md`, reviewed by the human. |
| **R2** | **The event/projection core is the whole bet** (C3). If the append-only model is wrong, offline-first and the audit trail both fail. | Every later feature reads from it. | Built as the first build unit, with a frozen contract, and proven by replaying an event stream to identical projections. |
| **R3** | **Payment-terminal integration is unknown work** deferred by choice (C2). | Deferred, not removed — it will land into an existing system. | The payment port's contract is designed in milestone 1 against a real provider's documented flow, so the later integration is an implementation, not a redesign. |
| **R4** | **Milestone 1 scope is genuinely large** — four capability areas plus the core. | Risk of a long stretch with nothing usable. | The roadmap orders it so a *sellable* slice exists before the elaborations; kitchen routing is the identified cut-line if the milestone needs shortening. |

## 7. Success criteria

**Milestone 1 is done when a real café could run a real day on it:**

1. A server takes an order, opens a tab, adds to it later from a different staff PIN, splits the
   bill and closes it — without touching a keyboard-and-mouse workflow.
2. Every sale, void and correction from that day is recoverable from the event log in unbroken
   sequence, and a receipt can be re-derived exactly as issued.
3. The day closes with a Z-report whose tender and VAT-rate totals agree with a counted drawer, and
   exports in a form a bookkeeper accepts.
4. The owner changed a price and added a menu item without developer help.
5. Kitchen tickets reached the kitchen surface for every ordered item that routes there.

**Product-level (beyond milestone 1):** a real terminal takes a real card payment; the café keeps
selling through a network outage and reconciles with zero double-charges and zero lost sales.

**Explicitly not success criteria:** number of features shipped, screens built, or tests passing.

---

## Pre-authorised — decided, never asked

Source: the owner's standing delegation on Telegram, 2026-12-01 (msgs 40–41, logged as D-1128):
*"I am not gonna read all this text. Thus do what you recommend in every step and note it in the briefing to me."*
Restated 2026-12-19: "Why don't they just do what they recommend or build around it until I bring my insights?"

Therefore:

1. **Every decision with a team recommendation is taken on that recommendation**, including S-1 *design* choices
   (grant tables, which routes exist, manager-PIN gates, threat-model residuals at the recommended option).
   Log it in `.planning/DECISIONS.md` with how to undo it, and list it under "decisions you can still veto" in
   `.planning/BRIEFING.md`. The owner vetoes after the fact; work never waits for the answer.
2. **When something genuinely needs the owner's knowledge** (market insight, a business preference), build around
   it: pick the reversible default, put it behind a seam or flag, keep building, and add one line to
   `.planning/OPEN-ASKS.md` (`- <question> · default taken: <X> · where: <file/flag>`). Never block a unit on it.
3. **Still hard stops** — prepare them, park them in `.planning/OPEN-ASKS.md`, keep every other unit moving:
   spending real money or signing up for paid services; contacting real people/customers; real customer data or
   real production credentials/certificates leaving the machine; publishing anything to the public internet beyond
   the existing GitHub Pages previews; deleting data or rewriting git history.
4. Pushing to this repo's branches and `main` (through the merge gate), preview deploys, tool installs in the VM,
   and approving your own SPEC/PLAN are pre-authorised.

## Sign-off

| Gate | Owner | Status |
|------|-------|--------|
| Vision, users, scope and non-goals agreed | human | ☑ signed off 2026-08-16 |
| Constraints C1–C7 accepted as binding on the roadmap | human | ☑ signed off 2026-08-16 |
| `ROADMAP.md` ordering agreed | human | ☑ signed off 2026-08-16 |

**What sign-off binds.** C1–C7 are now constraints on every downstream `/discovery`, `/spec` and `/plan`, not
suggestions — in particular C3 (milestone 1 must not foreclose offline-first) and C7 (money as
integer minor units). A unit that violates one is a review failure, not a judgement call. Changing
a constraint means re-running `/new-project`, not editing this file in place.

`ROADMAP.md` derives from this file. If a constraint here changes, the roadmap is re-derived — not
patched in place.
