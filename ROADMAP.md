# ROADMAP.md — POS-all-in-one

**Level 1 artifact.** Derived from `PROJECT.md` (do not edit one without re-deriving the other).
Owner: product-owner; kept true by solution-lead at every `/checkpoint`.
**Written:** 2026-08-15 · **Status:** ✅ ordering signed off 2026-08-16

Each item below is one future `/spec` target — a bounded Level-2 slice that runs the full pipeline
`/spec → /research → /plan → /build → /review → /checkpoint`. **Never spec more than one item at a
time.**

## Ordering principle

Sequenced by **dependency and risk**, not by feature appeal. The two rules that produced this order:

1. **Retire a named risk before building on it.** R1 (Danish compliance) constrains the event
   schema, so it comes before the schema. R2 (the event core) is what everything reads from, so it
   comes before every feature.
2. **Reach a sellable slice early.** Item 4 is the first point where a café could take money for a
   coffee. Items 5–7 are elaborations on a working till, in descending order of how badly a real
   café needs them.

---

## Milestone 1 — a real café can run a real day

| # | Feature | Retires / depends on | Done when |
|---|---------|----------------------|-----------|
| **1** | ✅ **Danish compliance research spike** — **DONE 2026-08-16** | **R1 retired.** | ✅ Findings written up and human-approved: `.planning/danish-compliance-research/RESEARCH.md` + `FIELD-CONTRACT.md`. **No code**, as specified. **Headline: append-only alone does not satisfy Danish tamper-evidence — signing + chaining is mandated.** Four confirmations (U0/U1/U3/U4) carried into item 2's entry conditions. |
| **2a** | 🆕 **Compliance confirmation pass** | Closes **U0/U1/U3/U4**. Needs 1. **Blocks 2b.** | The four confirmations item 1's verdict made entry conditions, done against **sources actually opened**: momsbekendtgørelsen § 64 enumerated, the SAF-T Cash Register element list at a pinned version, and whether a correction must reference the original transaction number (**decides a column**). `FIELD-CONTRACT.md` revised in place; a verdict on 2b written. **No code.** Spec: `.planning/compliance-confirmation-pass/SPEC.md`. ⚠️ **Blocked on egress** — see the note below. |
| **2b** | **Event core & sale contract** | **R2**. Needs 2a. Blocks everything below. | Append-only event log with client-generated IDs, idempotent replay, projection rebuild, money-as-integer and per-line tax rule. **Plus, from item 1:** per-transaction signature chained per (CVR, cash register), per-register consecutive number, staff identity, store/location key. Proven by replaying a stream to byte-identical projections **and** by verifying an unbroken signature trail. The frozen contract every later unit builds against — checked against `FIELD-CONTRACT.md` §G. **Scope set by decisions D1–D3** in 2a's spec §4: signing port + dev key · SAF-T sufficiency proof (not the writer) · rendered receipt persisted. |
| **3** | **Menu & catalogue admin** | Needs 2b. Blocks 4 (nothing to sell without it). | Owner creates categories, products, modifiers/variants, prices and a VAT class per item, unaided. |
| **4** | **Order entry & checkout — the sellable slice** | Needs 2b, 3. Exercises the payment port (C2). | A staff member builds an order, takes a cash or manually-confirmed card tender, and gets a compliant receipt. ⭐ **First point the product does its job.** |
| **5** | **Staff PIN & authority** | Needs 2b, 4. | Per-employee PIN on a shared tablet; every sale attributed; manager PIN gates voids, refunds and discounts, each landing in the audit trail. |
| **6** | **Open tabs & split bills** | Needs 4, 5 (splits and voids need authority). | A tab stays open across time and staff; splits by item or evenly; the defining café behaviour works end to end. |
| **7** | **Day-end reporting & Z-report** | Needs 4, 5. Reads projections from 2b. | Shift open/close, cash count with variance against the drawer, takings by tender and VAT rate, bookkeeper export. |
| **8** | **Kitchen ticket routing** | Needs 4, 6. **The cut-line (R4).** | Ordered items reach a kitchen surface. If the milestone must shorten, this is what moves out — it is the only item a café can work around with paper for a while. |
| **9** | 🆕 **Vendor & registration regime — may we legally sell this?** | Nothing. **Must complete before Milestone 1 exits.** | Whether the POS *software* must itself be registered, certified or approved in Denmark, and how obligations split between us as supplier and the café as operator. Includes the **OCES/eIDAS certificate custody** question (`RESEARCH.md` U6) — one supplier certificate across all cafés, or one per CVR. **Added at checkpoint 2026-08-16** on the recommendation carried in item 1's SPEC §6. |

**Milestone 1 exits** when PROJECT.md §7's five criteria pass on a real rendered artifact — not
when the last item merges — **and** item 9 has answered whether we may sell it.

## Milestone 2 — real money

| # | Feature | Why here |
|---|---------|----------|
| 10 | **Payment terminal integration** (provider chosen at spec time) | **R3.** Starts with a real end-to-end spike *before* anything depends on it, per the Definition of Ready. The payment port from item 4 is what makes this an implementation rather than a redesign. **Also carries momsloven § 55 d** — the duty to integrate digital payment solutions into the registration system (`RESEARCH.md` §8.2, U8). |
| 11 | **MobilePay tender** | Expected in the Danish market (C1); slots into the same port. |
| 12 | **Desktop shell + hardware** | Cash drawer, USB receipt printer, scanner — the device port's second driver (C4). Wraps the existing web client; no second codebase. |

## Milestone 3 — the differentiator

| # | Feature | Why here |
|---|---------|----------|
| 13 | **Offline-first operation** | The capability most POS systems handle badly, and the reason C3's tax was paid in item 2. Keep selling with no network; reconcile on reconnect with zero double-charges and zero lost sales. Expensive, and *only* affordable because the core was shaped for it. ⚠️ **New known threat from item 1:** an offline register cannot chain its signatures onto a sequence it cannot observe (`RESEARCH.md` U7). |

## Milestone 4 — beyond one café

| # | Feature | Why here |
|---|---------|----------|
| 14 | **Multi-store** | Central catalogue, per-store reporting, cross-store roles. Cheap-ish only because C5 carried the tenant key from the first migration — **independently confirmed** by the mandated SAF-T export shape, which nests `company → location → cash register → transaction`. |
| 15 | **Retail-depth inventory** | Stock counts, purchase orders, supplier management — the pivot toward the secondary user in PROJECT.md §2. |

Anything in PROJECT.md §4 (non-goals) stays off this roadmap until PROJECT.md itself changes.

---

## Where we are

```mermaid
flowchart LR
    M1_1["✅ 1 · Compliance<br/>research (R1 retired)"]:::done --> M1_2A["▶ 2a · Confirmation<br/>pass (U0/U1/U3/U4)"]:::here --> M1_2B["2b · Event core (R2)"] --> M1_3["3 · Menu admin"] --> M1_4["⭐ 4 · Checkout"]
    M1_4 --> M1_5["5 · Staff PIN"] --> M1_6["6 · Tabs & splits"] --> M1_7["7 · Day-end"] --> M1_8["8 · Kitchen<br/>(cut-line)"]
    M1_8 --> M1_9["9 · Vendor regime<br/>before M1 exits"] --> M2["M2 · Real payments<br/>10–12"] --> M3["M3 · Offline-first<br/>13"] --> M4["M4 · Multi-store<br/>14–15"]

    classDef here fill:#2d6a4f,stroke:#95d5b2,stroke-width:3px,color:#ffffff
    classDef done fill:#1b4332,stroke:#52b788,stroke-width:2px,color:#d8f3dc
```

### ▶ You are here

**Milestone 1, item 2a — Compliance confirmation pass.** Item 1 closed 2026-08-16; **R1 is
retired**. Still no application code: the repository holds the agent team, the Level-1 artifacts,
item 1's research output, and item 2a's spec.

**Item 2 was split on 2026-08-16.** Item 1's approved verdict was *"these specific unknowns must
resolve first"*, and approving the research did **not** waive it. Rather than carry four blockers
inside the build item, the confirmation work is now its own item (**2a**) that produces no code, and
the event core (**2b**) is spec'd only once 2a lands. What 2a must close:

| | | |
|---|---|---|
| **U0** | Nothing in `RESEARCH.md` was read directly — this environment's egress proxy blocked every authority and law-mirror domain | Unblock egress, or open the ~20 URLs in `RESEARCH.md` §12 |
| **U1** | Full enumeration of momsbekendtgørelsen **§ 64** | One document read |
| **U3** | SAF-T Cash Register element list, at a pinned version | Two PDFs read |
| **U4** | Whether a correction must reference the original transaction number — **decides a column** | One code list read |

This is a **verification pass on named documents, not a re-run of `/research`** — an afternoon with
reachable sources. Then 2b freezes against `FIELD-CONTRACT.md` §G.

> ### ⚠️ 2a is blocked on egress — diagnosed, with a two-minute fix
>
> Re-verified 2026-08-16: `curl` gets **403 on the CONNECT tunnel** and `WebFetch` returns
> `EGRESS_BLOCKED` for `skat.dk`, `info.skat.dk`, `retsinformation.dk` and `elov.dk`.
>
> **But item 1's diagnosis was wrong.** It inferred a blanket egress policy; in fact
> `api.github.com`, `pypi.org` and `registry.npmjs.org` all return `200`. Sessions run in the
> **`Default` cloud environment at network access `Trusted`** — an Anthropic-curated allowlist of
> package registries, GitHub and cloud SDKs. The Danish authority domains were never *denied*;
> they were never *listed*. **The fix is additive and belongs to the human:** set the environment
> to **Custom**, add the domain list, and keep the default package-manager list checked.
> **Exact procedure: `.planning/compliance-confirmation-pass/SPEC.md` §6.**
>
> Two consequences worth holding onto:
> - The change applies to **new sessions only**, so 2a's `/research` runs in a **fresh session
>   started afterwards** — which the workflow wants anyway.
> - It **also unblocks item 9**, which reads the same sources.
>
> **This is the critical path for Milestone 1.** Nothing below item 2b can start until it clears.

**Next command:** approve `.planning/compliance-confirmation-pass/SPEC.md` (and answer its §6 egress
question), then start a **fresh session** and run `/research` for *Compliance confirmation pass*.
Item 2b's `/spec` comes after that — its inputs will be `PROJECT.md` (§5 C3, C5, C7; §6 R2),
`docs/ARCHITECTURE.md`, `FIELD-CONTRACT.md` as revised, and 2a's `CONFIRMATIONS.md`.

## Roadmap hygiene

- solution-lead re-checks this file against git reality at every `/checkpoint` and moves the ▶
  marker. A roadmap that disagrees with git is the failure the checkpoint exists to catch.
- Re-run `/new-project` only for a pivot or a new milestone — not to reorder items within one.
