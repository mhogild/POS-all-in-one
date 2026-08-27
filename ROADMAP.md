# ROADMAP.md — POS-all-in-one

**Level 1 artifact.** Derived from `PROJECT.md` (do not edit one without re-deriving the other).
Owner: product-manager; kept true by solution-lead at every `/checkpoint`.
**Written:** 2026-08-15 · **Status:** ✅ ordering signed off 2026-08-16

Each item below is one future **opportunity** — a bounded Level-2 slice that runs the full pipeline
`/discovery → /spec → /research → /plan → /build → /review → /checkpoint`. **Never spec more than one
item at a time.**

> **⚠ Team v1.2 (2026-08-27) added two gates upstream of this list.** An item may not reach `/spec`
> until it traces to an objective + key result in `.planning/STRATEGY.md` and its `DISCOVERY.md`
> verdict is *validated* (or the human accepts the open risks in writing). **`STRATEGY.md` does not
> exist yet**, so no item below currently traces to a measurable result. Items 1, 2a and 2b are
> compliance/feasibility work whose risk was retired by items 1+2a; items **3, 4 and 6** are the
> ones where value and usability are genuinely untested.

> **Numbers are IDs, not sequence positions** (since 2026-08-27). The running order is carried by
> the ▶ marker and the diagram below, not by the column. **Item 9 was resequenced to run before
> 2b** — it depends on nothing, it reads the same authority sources item 2a just proved reachable
> from a local session, and its certificate-model answer is an **input** to 2b's contract rather
> than a consequence of it. Freezing the schema before deciding whose key signs it is the wrong
> order. Its ID stays 9 so every existing cross-reference keeps resolving.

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
| **2a** | ✅ **Compliance confirmation pass** — **DONE, approved 2026-08-27** | Closes **U0/U1/U3/U4** — all four **closed**. Needs 1. **Blocks 2b.** | ✅ Sources opened directly for the first time in this project (16 primary documents, each with URL, date read and retrieval method); § 64 enumerated; SAF-T pinned at **v1.5.3**; the correction question answered both ways. `FIELD-CONTRACT.md` revised in place, §0 caveat **lifted**, §A grown **17 → 27 rows**. Verdict written: **the event contract may freeze**, on four conditions. **No code**, as specified. ✅ **Approved by the human 2026-08-27 — item 2b is open.** `.planning/compliance-confirmation-pass/CONFIRMATIONS.md` (§13 exit gate) + `SUMMARY.md`. |
| **9** | ▶ **Vendor & registration regime — may we legally sell this?** — **RUNS NEXT (resequenced 2026-08-27)** | Nothing. **Must complete before Milestone 1 exits.** | Whether the POS *software* must itself be registered, certified or approved in Denmark, and how obligations split between us as supplier and the café as operator. Includes the **OCES3 VOCES certificate custody** question (U6) — one supplier certificate across all cafés, or one per CVR. **Narrowed at checkpoint 2026-08-22:** a single supplier certificate covering many cafés **is permissible**, and supplier-or-trader is an either/or, never both; what remains is our choice and the key-custody design. **Added at checkpoint 2026-08-16** on the recommendation carried in item 1's SPEC §6. ⚠️ Reads the same authority sources as 2a — **run it locally**, or apply `.planning/compliance-confirmation-pass/SPEC.md` §6 first if it runs in the cloud. |
| **2b** | ▶ **Event core & sale contract** — **next up, not yet spec'd** | **R2**. 2a's approval ✅ **granted 2026-08-27**. Blocks everything below. | Append-only event log with client-generated IDs, idempotent replay, projection rebuild, money-as-integer and per-line tax rule. **Plus, as confirmed by 2a:** per-transaction signature chained per **(company, cash register)**, consecutive number unique per **CVR** (*two different keys*), payment method, X/Z-report and clock-adjustment events, staff identity, store/location key. Proven by replaying a stream to byte-identical projections **and** by verifying an unbroken signature trail. The frozen contract every later unit builds against — checked against `FIELD-CONTRACT.md` §G, now **27 rows**. **Scope set by decisions D1–D3** (2a spec §4), with **D1 narrowed to OCES3 VOCES** and **D3's rationale re-based** on bogføringsloven § 22 — both ratifiable at 2b's own spec gate. |
| **3** | **Menu & catalogue admin** | Needs 2b. Blocks 4 (nothing to sell without it). | Owner creates categories, products, modifiers/variants, prices and a VAT class per item, unaided. |
| **4** | **Order entry & checkout — the sellable slice** | Needs 2b, 3. Exercises the payment port (C2). | A staff member builds an order, takes a cash or manually-confirmed card tender, and gets a compliant receipt. ⭐ **First point the product does its job.** |
| **5** | **Staff PIN & authority** | Needs 2b, 4. | Per-employee PIN on a shared tablet; every sale attributed; manager PIN gates voids, refunds and discounts, each landing in the audit trail. |
| **6** | **Open tabs & split bills** | Needs 4, 5 (splits and voids need authority). | A tab stays open across time and staff; splits by item or evenly; the defining café behaviour works end to end. |
| **7** | **Day-end reporting & Z-report** | Needs 4, 5. Reads projections from 2b. | Shift open/close, cash count with variance against the drawer, takings by tender and VAT rate, bookkeeper export. |
| **8** | **Kitchen ticket routing** | Needs 4, 6. **The cut-line (R4).** | Ordered items reach a kitchen surface. If the milestone must shorten, this is what moves out — it is the only item a café can work around with paper for a while. |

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
| 13 | **Offline-first operation** | The capability most POS systems handle badly, and the reason C3's tax was paid in item 2. Keep selling with no network; reconcile on reconnect with zero double-charges and zero lost sales. Expensive, and *only* affordable because the core was shaped for it. ⚠️ **Known threat, unchanged by item 2a:** an offline register cannot chain its signatures onto a sequence it cannot observe, and the chain is scoped per **(company, cash register)** with the number unique per **CVR** — the *number*, not the chain, is the harder one offline (`RESEARCH.md` U7). |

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
    M1_1["✅ 1 · Compliance<br/>research (R1 retired)"]:::done --> M1_2A["✅ 2a · Confirmation pass<br/>U0/U1/U3/U4 closed<br/>approved 2026-08-27"]:::done --> M1_9["▶ 9 · Vendor regime<br/>may we sell it?"]:::here --> M1_2B["2b · Event core (R2)"] --> M1_3["3 · Menu admin"] --> M1_4["⭐ 4 · Checkout"]
    M1_4 --> M1_5["5 · Staff PIN"] --> M1_6["6 · Tabs & splits"] --> M1_7["7 · Day-end"] --> M1_8["8 · Kitchen<br/>(cut-line)"]
    M1_8 --> M2["M2 · Real payments<br/>10–12"] --> M3["M3 · Offline-first<br/>13"] --> M4["M4 · Multi-store<br/>14–15"]

    classDef here fill:#2d6a4f,stroke:#95d5b2,stroke-width:3px,color:#ffffff
    classDef done fill:#1b4332,stroke:#52b788,stroke-width:2px,color:#d8f3dc
```

### ▶ You are here

**Milestone 1, item 9 — Vendor & registration regime, running now.** Item 2a's exit gate was
**approved by the human on 2026-08-27**, which opened 2b; item 9 was resequenced ahead of it the
same day for the reason in the note above. Items 1 and 2a are closed. Still no application code:
the repository holds the Level-1 artifacts, item 1's research, and item 2a's spec + confirmations.

**Read `.planning/compliance-confirmation-pass/SUMMARY.md` first if you are picking this up cold.**

> ### ✅ The egress blocker is gone — and the fix was not the one in the spec
>
> 2a's spec was written around a two-minute cloud-environment change. **That change was never
> applied and remains untested.** This pass instead ran **locally on the human's own Windows
> machine**, where there is no agent proxy in the path at all, and simply fetched the sources.
>
> **The cloud `Default` environment's network access is still unverified.** Item 9 reads the same
> authority domains and will hit the original wall if it runs in the cloud. Either run it locally
> too, or apply `.planning/compliance-confirmation-pass/SPEC.md` §6 first — it is still the
> procedure, just no longer on the critical path.

**What 2a settled** (detail in `CONFIRMATIONS.md`; five schema-affecting deltas in §9):

| | Item 1 believed | Confirmed against the source |
|---|---|---|
| **U0** | Nothing had been read directly | **Closed.** 16 primary documents opened, each recorded with URL, date and retrieval method; the one unreachable source named individually and shown to matter to nothing |
| **U1** | § 64 of BEK 808/2015 | **Closed — and the citation was wrong.** The provision is § 64 of **BEK nr 1435 af 29/11/2023**; its 15 numbered requirements are real, and §A was missing **ten** of them |
| **U3** | Pin SAF-T v1.3.0 | **Closed at v1.5.3** (three minor versions newer), signature guideline **v1.5.2**, code list **v1.3.0**. `cashtransaction` is unchanged across the range, so no obligation moved |
| **U4** | Might mandate a correction→original reference | **Closed, both halves.** A transaction-type code **is** required; an explicit reference to the original **is not**, at any published version. The column becomes a **product call** for 2b, not an obligation |

**The one that hurts:** **T-03** — *"printable in clear text without processing, calculation or
adjustment"* — **does not exist in current law**, and it was decision **D3**'s sole stated basis.
D3 (persist the rendered receipt) still looks right and is re-based on bogføringsloven § 22 plus
§ 64 nr. 10–11, but **the justification in 2a's spec §4 must not be carried into 2b unamended**.

**Four conditions ride into 2b** (`CONFIRMATIONS.md` §11): build to the corrected **27-row** §A,
not 17 · honour the **two scopes** (number per CVR, chain per (company, register)) · D1's dev-key
signer isn't done until it **validates against Skattestyrelsen's script**, reproducing the
double-hash construction · re-base D3's rationale.

**Next command:** run **item 9** — `.planning/vendor-registration-regime/SPEC.md` is written and
awaiting approval; then a **fresh session** for `/agent-team:research`. ⚠️ **Run it locally** — it
reads the same Danish authority domains that are blocked from cloud sessions. **2b's spec follows
item 9**, seeded with `PROJECT.md` (§5 C3, C5, C7; §6 R2), `docs/ARCHITECTURE.md`,
`FIELD-CONTRACT.md` as revised, and `CONFIRMATIONS.md`.

> **Two upstream gates are knowingly waived for 2b, and only for 2b.** Team v1.2 requires a
> `STRATEGY.md` trace and a validated `DISCOVERY.md` before `/spec`. 2b is the compliance-constrained
> core whose feasibility risk was retired to an unusual standard by items 1 + 2a, and whose shape is
> dictated by § 64 rather than by a product choice — running discovery on it would be ceremony.
> **This waiver does not extend to items 3, 4 or 6**, where value and usability are genuinely
> untested and discovery is the point.

## Roadmap hygiene

- solution-lead re-checks this file against git reality at every `/checkpoint` and moves the ▶
  marker. A roadmap that disagrees with git is the failure the checkpoint exists to catch.
- Re-run `/new-project` only for a pivot or a new milestone — not to reorder items within one.
