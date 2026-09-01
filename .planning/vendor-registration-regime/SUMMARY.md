# SUMMARY — item 9 · Vendor & registration regime

**Checkpoint artifact.** Written 2026-09-01 by the checkpoint pass that closed item 9's research.
**Read this first** if you are picking the project up cold; then `FINDINGS.md` for the detail
(§7 is the verdict, §8 the unknowns), and `SPEC.md` for what was asked.

---

## What happened

Roadmap item 9 ran `/spec → /research → /checkpoint` (no `/discovery`, no `/plan`, no `/build` —
it answers a product-existence question, not a feature; the discovery skip is justified in
`SPEC.md` §0).

| Phase | Artifact | Status |
|---|---|---|
| `/spec` | `SPEC.md` | ✅ approved 2026-08-27 (human, in session) |
| `/research` | `FINDINGS.md` (454 lines) | ✅ written 2026-08-27 · ⏳ **awaiting human review** |
| `/checkpoint` | this file + ROADMAP / ARCHITECTURE / README updates | ✅ 2026-09-01 |

**Commits:** `e1cefc5` (spec + resequence) · `4d94f23` (the artifacts, committed by an auto-save
hook before a message could be written) · `ce95d90` (the message that belongs to them) · plus this
checkpoint.

> ### ⏳ Item 9 is **not** done — one gate remains, and it is the human's
>
> `FINDINGS.md` §11's final box is unticked: **human reviews these findings.** The project records
> approvals as their own commit (item 1's was `c16407c`; item 2a's was `7099d05`). No such commit
> exists for item 9. Until it does, this phase is **review pending**, not done.
>
> Unlike item 2a, this gate does **not** block the next item. Item 9's verdict on 2b is *clear with
> conditions*, and 2b's own spec gate is where those conditions get checked. What the gate does
> block is treating **U15** as settled.

## The answer, in one line

**Yes, we may lawfully sell this software to a Danish café.** No authority licenses, approves or
registers POS suppliers under the VAT rules, and Skattestyrelsen says so affirmatively rather than
leaving it to inference: *"Skattestyrelsen godkender ikke disse."* The ISAE 3000 erklæring is
opt-in; the verification script is disclaimed as an approval in three separate places. Grade **A**,
and established by a **recorded search** — the negative was searched for, not assumed, which was
acceptance criterion 1.

## The five things that matter

1. **⚠️ The negative is narrower than the question, and that is the finding.** Searching the
   *supplier-facing surface* finds nothing. Searching *Danish law* finds **bogføringsloven § 19** —
   a genuine pre-market notification duty to Erhvervsstyrelsen, a public register, and a continuing
   conformance obligation under § 20. Whether a POS is caught is genuinely ambiguous: § 2 nr. 6's
   definition of a *digitalt bogføringssystem* fits a multi-tenant cloud POS **literally**, while
   § 15's e-invoicing and standardkontoplan content, and BEK 97/2023's narrower verb *"bogføre"*,
   point away. Per `SPEC.md` §5 this is **priced, not resolved by inference**. Tracked as **U15**.
   It does not block 2b; **it may block GA**; it is the single highest-value advisor question.

2. **PROJECT.md's non-goals became compliance-load-bearing.** *"Not a full ERP / accounting
   package"* (§4) was written as scope discipline. It is now the main argument that § 19 does not
   reach us. Widening scope toward bookkeeping is no longer only a product decision.

3. **U6 is closed to a decision: supplier-held OCES3 VOCES, modelled per-tenant.** The cost
   argument turned out to be dead — an organisationscertifikat is **20 kr**, so "one certificate is
   cheaper than many" decides nothing. The real driver is **blast radius**: guideline v1.5.2 §3.5
   obliges the supplier to rectify or withdraw the system from the market on key compromise, which
   under a shared certificate is fleet-wide by construction. Modelling the certificate subject as
   per-tenant configuration is what keeps Milestone 3's offline path — where Skattestyrelsen
   recommends the *trader's own* certificate — a config change rather than a fleet-wide re-signing
   migration.

4. **The asymmetry `SPEC.md` §1 predicted is confirmed, and it is the right way round.** Penalties
   land on the **operator**, not on us (momsloven §§ 77, 81; momsbekendtgørelsen § 140): a café
   running a non-conforming system faces ≥1.000 kr/day and criminal fines, while we face no
   statutory penalty at all. The binding risk was never "may we sell it" — it is **"would buying it
   harm our customer"**. That is why § 64 conformance sits ahead of features.

5. **The item 1 §11 risk-1 spike is procurable and unblocked** — a free MitID Erhverv integration
   test environment exists, a real certificate costs 20 kr, and there is no lead-time barrier
   (**U18** is only the absence of a published SLA). § 64 nr. 1–15 is now in the record **verbatim**
   for the first time, and **U2** was partially closed opportunistically: § 65's branchekoder are
   captured.

## Verdict on item 2b: ✅ clear with conditions

2b may freeze the event contract. **Five conditions**, each checkable at 2b's own spec gate, and
they sit **alongside** item 2a's four rather than replacing them:

1. **Certificate subject is per-tenant configuration, not a constant.** The signing port resolves
   certificate + key per `(company, cash register)`; in Milestone 1 every lookup returns the
   supplier certificate. No `SUPPLIER_CERT` global. *The one condition with a real migration cost
   if skipped.*
2. **Do not collapse the two identities.** The certificate identifies **us** (the leverandør); the
   signed string's `companyIdent` is the **café's CVR**. Two values, two meanings, one signature.
3. **`keyVersion` is load-bearing, and chain segments must be representable.** Certificates expire
   every 3 years inside a 5-year retention window, so 2b must not assume one unbroken chain per
   `(company, register)` for all time. Resolving the semantics is **U16**, not 2b's job — but the
   schema must not foreclose it.
4. **Validate against script v1.0.9 (12/06/2026)**, plus the separate krypterings-verifikations-
   script for the double-hash construction. This **replaces** 2a's condition 3 wording, which
   predates the update.
5. **Carry 2a's four conditions unchanged** — corrected 27-row §A, D-04's two scopes, the signing
   spike's acceptance test, D3's re-based rationale.

## Unknowns carried forward

| ID | Blocks 2b? | Note |
|---|---|---|
| **U15** — bogføringsloven § 19 reach | **No** — ⚠️ **may block GA** | Written enquiry to Erhvervsstyrelsen **plus** the Danish advisor. Days to weeks. **Close this first.** |
| **U16** — journal continuity across certificate expiry / rotation / revocation | No | Query `digital.salg@sktst.dk`. 2b must keep segment boundaries representable (condition 3). |
| **U17** — what V-10 §3.2's *"industry agreement"* is | No | Supplier-held keeps the key with us, so the sharing prohibition is not engaged. |
| **U14** — which bekendtgørelse rewrote § 65 (eff. 01/01/2025) | No | **Citation hygiene**: 2b must not cite "BEK 1435/2023 § 64" as *the* consolidated text without it. |
| **U18** — certificate issuance lead time | No | 20 kr, self-service; the spike is unblocked either way. |
| **U7 / U8** | No | Carried. U7 is now **sharper**: the certificate model is the fork, and per-tenant is what keeps Milestone 3 cheap. |

## Outcome trace — honestly, there isn't one

`.planning/STRATEGY.md` **still does not exist**, so item 9 traces to no business objective and no
key result, and no `OUTCOME.md` can be written for it that would say anything true. This is now the
**third consecutive opportunity** (1, 2a, 9) closed without a number it was meant to move.

Per the checkpoint standard, that recurrence is raised with the human rather than logged again:
**run `/agent-team:product-strategy` before Milestone 1 exits.** Items 3, 4 and 6 are where value
and usability are genuinely untested, and they are the ones a missing strategy will actually hurt.

## Where this leaves the project

Still **no application code**. The repository holds the Level-1 artifacts and three completed
research passes. Milestone 1's last unretired business-viability risk is retired, with **U15**
named as the residue that could still invalidate the milestone at GA rather than delay it.

**Next:** the human reviews `FINDINGS.md`, then a **fresh session** for `/agent-team:spec` on item
**2b** — seeded with `PROJECT.md` (§5 C3, C5, C7; §6 R2), `docs/ARCHITECTURE.md`,
`FIELD-CONTRACT.md` as revised (27 rows), `CONFIRMATIONS.md`, and this item's `FINDINGS.md` §7.
