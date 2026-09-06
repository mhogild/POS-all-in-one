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
> exist yet**, so no item below currently traces to a measurable result. Items 1, 2a, 9 and 2b are
> compliance/feasibility/viability work whose risk was retired by items 1, 2a and 9; items **3, 4
> and 6** are the ones where value and usability are genuinely untested. **Three items have now
> closed without a key result** — see "▶ You are here"; run `/agent-team:product-strategy` before
> item 3 is specced.

> **Numbers are IDs, not sequence positions** (since 2026-08-27). The running order is carried by
> the ▶ marker and the diagram below, not by the column. **Item 9 ran before 2b** — it depended on
> nothing, it read the same authority sources item 2a proved reachable from a local session, and
> its certificate-model answer was an **input** to 2b's contract rather than a consequence of it.
> Freezing the schema before deciding whose key signs it would have been the wrong order. ✅ **The
> resequence paid**: item 9 closed U6 to a decision that 2b now builds against, and added a
> per-tenant certificate condition that would have cost a migration to retrofit. Its ID stays 9 so
> every existing cross-reference keeps resolving.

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
| **9** | ✅ **Vendor & registration regime — may we legally sell this?** — **RESEARCH DONE 2026-08-27** · ⏳ **at its human gate** | Retires the last **business-viability** risk in Milestone 1. Depends on nothing. | ✅ **Yes — we may sell it.** No authority licenses, approves or registers POS suppliers under the VAT rules, and Skattestyrelsen states it affirmatively (*"Skattestyrelsen godkender ikke disse"*), established by a **recorded search**, grade **A**. **U6 closed to a decision:** supplier-held **OCES3 VOCES**, certificate subject modelled **per-tenant** — the driver is blast radius (guideline v1.5.2 §3.5 obliges market withdrawal on key compromise), not cost (a certificate is 20 kr). Verdict on 2b: **clear with conditions** (five). ⚠️ **But the negative is narrower than the question** — **bogføringsloven § 19** imposes a real pre-market notification duty on suppliers of digital *bookkeeping* systems, and whether a POS is caught is genuinely ambiguous. **Priced, not resolved: U15.** **No code**, as specified. `.planning/vendor-registration-regime/FINDINGS.md` (§7 verdict, §8 unknowns) + `SUMMARY.md`. |
| **2b** | ▶ **Event core & sale contract** — **RUNS NEXT, not yet spec'd** | **R2**. 2a's approval ✅ **granted 2026-08-27**; item 9's verdict ✅ **clear with conditions 2026-08-27**. Blocks everything below. | Append-only event log with client-generated IDs, idempotent replay, projection rebuild, money-as-integer and per-line tax rule. **Plus, as confirmed by 2a:** per-transaction signature chained per **(company, cash register)**, consecutive number unique per **CVR** (*two different keys*), payment method, X/Z-report and clock-adjustment events, staff identity, store/location key. Proven by replaying a stream to byte-identical projections **and** by verifying an unbroken signature trail. The frozen contract every later unit builds against — checked against `FIELD-CONTRACT.md` §G, now **27 rows**. **Scope set by decisions D1–D3** (2a spec §4), with **D1 narrowed to OCES3 VOCES** and **D3's rationale re-based** on bogføringsloven § 22 — both ratifiable at 2b's own spec gate. **Nine conditions ride in: 2a's four + item 9's five** (see "▶ You are here"). |
| **3** | **Menu & catalogue admin** | Needs 2b. Blocks 4 (nothing to sell without it). | Owner creates categories, products, modifiers/variants, prices and a VAT class per item, unaided. |
| **4** | **Order entry & checkout — the sellable slice** | Needs 2b, 3. Exercises the payment port (C2). | A staff member builds an order, takes a cash or manually-confirmed card tender, and gets a compliant receipt. ⭐ **First point the product does its job.** |
| **5** | **Staff PIN & authority** | Needs 2b, 4. | Per-employee PIN on a shared tablet; every sale attributed; manager PIN gates voids, refunds and discounts, each landing in the audit trail. |
| **6** | **Open tabs & split bills** | Needs 4, 5 (splits and voids need authority). | A tab stays open across time and staff; splits by item or evenly; the defining café behaviour works end to end. |
| **7** | **Day-end reporting & Z-report** | Needs 4, 5. Reads projections from 2b. | Shift open/close, cash count with variance against the drawer, takings by tender and VAT rate, bookkeeper export. |
| **8** | **Kitchen ticket routing** | Needs 4, 6. **The cut-line (R4).** | Ordered items reach a kitchen surface. If the milestone must shorten, this is what moves out — it is the only item a café can work around with paper for a while. |

**Milestone 1 exits** when PROJECT.md §7's five criteria pass on a real rendered artifact — not
when the last item merges. ✅ Item 9 has answered whether we may sell it: **yes**. ⚠️ **One residue
travels to GA rather than to milestone exit — U15** (bogføringsloven § 19). It cannot delay the
build; it can invalidate go-to-market. Close it with an advisor before GA, not before item 2b.

## Milestone 2 — real money

| # | Feature | Why here |
|---|---------|----------|
| 10 | **Payment terminal integration** (provider chosen at spec time) | **R3.** Starts with a real end-to-end spike *before* anything depends on it, per the Definition of Ready. The payment port from item 4 is what makes this an implementation rather than a redesign. **Also carries momsloven § 55 d** — the duty to integrate digital payment solutions into the registration system (`RESEARCH.md` §8.2, U8). |
| 11 | **MobilePay tender** | Expected in the Danish market (C1); slots into the same port. |
| 12 | **Desktop shell + hardware** | Cash drawer, USB receipt printer, scanner — the device port's second driver (C4). Wraps the existing web client; no second codebase. |
| **16** | **SAF-T Cash Register export — the statutory writer (E-10)** ⚠️ **GA blocker** | **ADDED 2026-09-06 (D-64).** This item did not exist, and unit U-6 of item 2b discovered it: `docs/SAFT-SUFFICIENCY.md` routes findings *"→ E-10"* and **E-10 had no roadmap item at all**, so every one of those routes pointed at nothing. Item 7's *"bookkeeper export"* is a **different artifact** (E-08 says so explicitly) — this is the authority-facing standard file the Danish rules require on demand.<br><br>**Why here and not in Milestone 1:** 2b deliberately ships a **sufficiency proof, not the writer**, and the writer cannot be built until the data it must emit exists. U-6's findings **F-4, F-5, F-6** establish that the mandated `company → location → cash register → transaction` hierarchy **cannot be exported today**: `company` and `location` carry no address and no `taxRegistrationCountry`; there is no `basics`, `periods` or `vatCodeDetails`; and `employee` cannot produce its four mandatory children (`dateOfEntry`, `timeOfEntry`, `firstName`, `surName`).<br><br>**Done when:** a generated export validates against **XSD v1.0.4** from `tools/authority/saf-t.zip`, and every mandatory element in `docs/SAFT-SUFFICIENCY.md` is emitted from real data rather than declared a gap. **Must precede GA**, not first sale. |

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
    M1_1["✅ 1 · Compliance<br/>research (R1 retired)"]:::done --> M1_2A["✅ 2a · Confirmation pass<br/>U0/U1/U3/U4 closed<br/>approved 2026-08-27"]:::done --> M1_9["✅ 9 · Vendor regime<br/>yes, we may sell it<br/>U6 closed · ⏳ human gate"]:::done --> M1_2B["▶ 2b · Event core (R2)<br/>9 conditions ride in"]:::here --> M1_3["3 · Menu admin"] --> M1_4["⭐ 4 · Checkout"]
    M1_4 --> M1_5["5 · Staff PIN"] --> M1_6["6 · Tabs & splits"] --> M1_7["7 · Day-end"] --> M1_8["8 · Kitchen<br/>(cut-line)"]
    M1_8 --> M2["M2 · Real payments<br/>10–12"] --> M3["M3 · Offline-first<br/>13"] --> M4["M4 · Multi-store<br/>14–15"]
    M1_9 -.->|"⚠️ U15 · bogføringsloven § 19<br/>does not block the build"| GA{{"GA gate<br/>advisor sign-off"}}:::risk

    classDef here fill:#2d6a4f,stroke:#95d5b2,stroke-width:3px,color:#ffffff
    classDef done fill:#1b4332,stroke:#52b788,stroke-width:2px,color:#d8f3dc
    classDef risk fill:#5c2c06,stroke:#e9a23b,stroke-width:2px,color:#ffe8c2
```

### ▶ You are here

**Milestone 1, item 2b — Event core & sale contract, next up and not yet spec'd.** Item 9's
research landed 2026-08-27 and answered the product-existence question: **yes, we may lawfully sell
this to a Danish café.** Items 1, 2a and 9 are closed on substance; item 9's *human review gate* is
still open but does not block 2b. Still no application code — the repository holds the Level-1
artifacts and three research passes.

**Read `.planning/vendor-registration-regime/SUMMARY.md` first if you are picking this up cold**,
then `.planning/compliance-confirmation-pass/SUMMARY.md`.

> ### ⏳ One gate is open, and it is the human's
>
> `.planning/vendor-registration-regime/FINDINGS.md` §11's last box — **human reviews these
> findings** — is unticked. This project records approvals as their own commit (`c16407c` for item
> 1, `7099d05` for item 2a); no such commit exists for item 9.
>
> **It does not block item 2b.** Item 9's verdict is *clear with conditions*, and 2b's own spec gate
> is where those conditions get checked. What the gate blocks is treating **U15** as settled.

**What item 9 settled** (detail in `FINDINGS.md`; the verdict is §7, the unknowns §8):

| | Before | After the search |
|---|---|---|
| **May we sell it?** | Unknown — item 1 scoped it out deliberately | ✅ **Yes.** No authority licenses, approves or registers POS suppliers under the VAT rules. Skattestyrelsen says so affirmatively — *"Skattestyrelsen godkender ikke disse"* — rather than leaving it to inference. The ISAE 3000 erklæring is **opt-in**; the verification script is disclaimed as an approval three times over. Grade **A**, from a **recorded** search |
| **U6 — whose certificate?** | Narrowed only: a supplier certificate is *permissible* | ✅ **Closed to a decision.** **Supplier-held OCES3 VOCES**, subject modelled **per-tenant**. The cost argument is dead (20 kr a certificate); the driver is **blast radius** — guideline v1.5.2 §3.5 obliges the supplier to rectify or **withdraw the system from the market** on key compromise, which under a shared certificate is fleet-wide by construction |
| **Who pays if it's wrong?** | Assumed asymmetric | ✅ **Confirmed, and the right way round.** Penalties land on the **operator** (momsloven §§ 77, 81; momsbekendtgørelsen § 140) — ≥1.000 kr/day plus criminal fines — and on us, **nothing**. The binding risk was never *"may we sell it"*; it is **"would buying it harm our customer"** |
| **The signing spike** (item 1 §11 risk 1) | Unknown whether even procurable | ✅ **Unblocked.** Free MitID Erhverv integration test environment, **20 kr** for a real certificate, no lead-time barrier |

> ### ⚠️ The one that travels to GA: **U15**
>
> The negative is **narrower than the question**. Searching the *supplier-facing surface* finds
> nothing. Searching *Danish law* finds **bogføringsloven § 19** — a real pre-market notification
> duty to Erhvervsstyrelsen, a public register, and a continuing conformance duty under § 20.
> Whether a POS is caught is **genuinely ambiguous**: § 2 nr. 6's definition of a *digitalt
> bogføringssystem* fits a multi-tenant cloud POS **literally**, while § 15's e-invoicing and
> standardkontoplan content, and BEK 97/2023's narrower verb *"bogføre"*, point away.
>
> **Priced, not resolved by inference** — the standing caveat doing real work. It does **not** block
> 2b. It **may block GA**. It is the highest-value question for a Danish advisor.
>
> **Consequence worth naming:** `PROJECT.md` §4's *"not a full ERP / accounting package"* was
> written as scope discipline and is now the **main argument that § 19 does not reach us**. That
> line is **compliance-load-bearing from today** — widening scope toward bookkeeping is no longer
> only a product decision.

**Nine conditions ride into 2b — 2a's four, plus item 9's five.** Each checkable at 2b's spec gate:

*From 2a* (`CONFIRMATIONS.md` §11) — build to the corrected **27-row** §A, not 17 · honour the
**two scopes** (number per CVR, chain per (company, register)) · the dev-key signer isn't done until
it **validates against Skattestyrelsen's script** · re-base D3's rationale.

*From 9* (`FINDINGS.md` §7) — **① certificate subject is per-tenant configuration, never a global
constant** (*the one with a real migration cost if skipped*) · **② don't collapse the two
identities**: the certificate is **us**, `companyIdent` is the **café's CVR** · **③ `keyVersion` is
load-bearing** and chain segments must stay representable across 3-year certificate expiry inside a
5-year retention window (**U16**) · **④ validate against script v1.0.9 of 12/06/2026** — this
*replaces* 2a's condition-3 wording, which predates the update · **⑤ carry 2a's four unchanged.**

> ### ⚠️ Still no `STRATEGY.md` — third consecutive item closed without one
>
> Items 1, 2a and 9 have each closed with **no business objective and no key result** to trace to,
> so no `OUTCOME.md` can say anything true about any of them. Compliance work survives that; items
> **3, 4 and 6** will not. **Run `/agent-team:product-strategy` before Milestone 1 exits** — and
> before item 3 is specced, not after.

**Next command:** the human reviews `FINDINGS.md`, then a **fresh session** for
`/agent-team:spec` on item **2b**, seeded with `PROJECT.md` (§5 C3, C5, C7; §6 R2),
`docs/ARCHITECTURE.md`, `FIELD-CONTRACT.md` as revised (27 rows), `CONFIRMATIONS.md`, and
`vendor-registration-regime/FINDINGS.md` §7.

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
