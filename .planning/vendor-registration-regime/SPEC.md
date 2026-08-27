# SPEC — Vendor & registration regime (roadmap item 9)

**Level 2 · Roadmap item 9 · Resequenced 2026-08-27 to run before item 2b.** Phase: `/agent-team:spec`.
**Written:** 2026-08-27 · **Status:** ✅ approved 2026-08-27 (human, in session)
**Inputs:** `.planning/danish-compliance-research/RESEARCH.md` (§1 split of duty, §10 U6, §11 risk 1) ·
`.planning/compliance-confirmation-pass/CONFIRMATIONS.md` (§6 certificate reality check, §10 U6) ·
`.planning/danish-compliance-research/SPEC.md` §6 (the carried recommendation that created this item)
**Output:** `.planning/vendor-registration-regime/FINDINGS.md`

> **The question in one line.** *May we lawfully sell this software to a Danish café, what falls on
> us as supplier versus the café as operator, and whose signing certificate do we build against?*

---

## 0. Outcome trace, and why discovery is skipped

**No `STRATEGY.md` exists yet**, so this item cannot trace to a key result. That is a real gap,
named rather than papered over, and it is recorded in `ROADMAP.md`'s header and `CLAUDE.md`.

**Discovery is skipped, justified:** this is a **compliance obligation and a product-existence
question**, not a feature with a value risk. There is no user to test and no solution space to
ideate — nobody is going to prototype their way to whether Danish law licenses POS vendors. This is
exactly the "no value risk: compliance obligation" skip the `spec` skill's step 0 allows.

**The four risks, stated honestly:**

| Risk | Status |
|---|---|
| Value | **Not applicable.** No feature is being built. |
| Usability | **Not applicable.** No user-facing surface. |
| Feasibility | **Retired** by items 1 + 2a to an unusual standard (16 primary documents). |
| **Business viability** | ⚠️ **This item is the risk.** It is the last unretired one in Milestone 1, and the only one that can invalidate the milestone rather than delay it. |

## 1. Problem, and why now

Item 1 deliberately scoped the vendor question **out** in order to unblock the schema, and said so
in writing at the time (`danish-compliance-research/SPEC.md` §6): *"can this software legally be
sold to a Danish café, and what falls on us versus the operator?" is a product-existence question,
and the honest place for it is a roadmap item of its own, not silence.* This item is that promise
being kept.

**Why now, ahead of 2b:** momsbekendtgørelsen § 64 nr. 1 requires the journal to be signed with an
OCES certificate identifying *"den erhvervsdrivende **eller leverandøren**"* — the trader **or the
supplier**. Item 2a confirmed a single supplier certificate covering many cafés is permissible, and
that supplier-or-trader is an either/or, never both. **That choice is an input to 2b's contract, not
a consequence of it.** Freezing the event schema before deciding whose key signs it is the wrong
order, and it is cheap to fix today and expensive to fix after the freeze.

**The asymmetry that makes this urgent.** Even if no vendor licensing exists, a POS that cannot
produce a § 64-conforming journal is **unsellable into the only sector we target** — buying it would
put the café in breach. The risk is not mainly "may we sell it"; it is "would buying it harm our
customer." Both are business viability, and both are answered here.

## 2. Acceptance criteria

Each is testable by reading the finished `FINDINGS.md`. Grades use item 1's scale (**A** = verbatim
statutory/authority text quoted; **B** = authority guidance; **C** = secondary).

1. **The searched-for negative is established, not assumed.** A recorded search of the vendor-facing
   surface — Skattestyrelsen supplier pages, the supplier FAQ, Erhvervsstyrelsen, and the statutory
   chain — for any obligation to **register, certify, license, notify or be approved** as a supplier
   of a digital sales registration system. The finding must state *what was searched and where*, so
   "we found nothing" is distinguishable from "we looked and there is nothing." A negative finding
   is a valid and expected result; it must be graded and sourced like any other.
2. **The supplier/operator split is enumerated**, obligation by obligation, in a table: which duties
   in momsloven § 55 c–e and momsbekendtgørelsen § 64 attach to the **erhvervsdrivende**, which to
   the **leverandør**, and which are joint or ambiguous. § 64 nr. 1's *"eller leverandøren"* must be
   addressed explicitly.
3. **U6 is closed to a decision, not merely narrowed.** 2a established that one supplier VOCES
   certificate across many cafés is *permissible*. This pass must produce a **recommended
   certificate model** — supplier-held or trader-held — with the trade-offs written down, including
   the guideline's recommendation of the trader's own certificate for offline solutions not
   cloud-connected to the supplier, and what that implies for Milestone 3 (U7).
4. **The key-custody obligation is stated to implementable depth.** What "the private key is the
   supplier's unique knowledge, properly protected in the software environment" actually requires of
   a multi-tenant cloud service: key storage, access control, rotation, revocation, and what happens
   to a café's journal continuity if our certificate expires or is revoked.
5. **The OCES3 VOCES acquisition path is documented** — issuer, prerequisites (CVR, identity
   verification), cost, lead time, and whether a **test certificate** exists for development. Item
   1's §11 risk 1 requires an end-to-end spike; this pass establishes whether that spike is even
   procurable, and at what cost and delay.
6. **Consequences of non-compliance are recorded** — what the operator faces, and what (if anything)
   the supplier faces. This is what makes the risk concrete rather than abstract.
7. **A verdict on item 2b is written**, in one of exactly these forms:
   - **clear to proceed** — 2b may freeze the contract, with the certificate model named; or
   - **clear with conditions** — enumerated, each one checkable at 2b's spec gate; or
   - **blocked** — with the specific obligation that blocks it and what would unblock it.
8. **Remaining unknowns are listed** with cost to close and whether each blocks 2b. An empty
   unknowns section is a review failure, per item 1's convention.
9. **Every source is recorded** with URL, date read, and retrieval method — the discipline item 2a
   introduced to close U0. Unreachable sources are named individually with what they would have
   settled, never silently dropped.
10. **No code.** As with items 1 and 2a.

## 3. Out of scope

- **Any code**, and **2b's design.** This pass decides the certificate *model*; it does not choose
  tables, types or module boundaries.
- **Actually procuring a certificate.** Documenting the path is in scope; buying one is not.
- **The signing implementation spike** (item 1 §11 risk 1) — it belongs to 2b or its own unit, and
  needs the certificate decision this pass produces.
- **U2** (exact branchekoder / turnover basis) — affects *whether a given café* is bound. Adjacent,
  and worth capturing opportunistically if the sources surface it, but not a criterion.
- **U7** (offline chaining) and **U8** (§ 55 d integration duty) — tracked, not reopened here beyond
  criterion 3's Milestone 3 implication.
- **Re-running items 1 or 2a.** Findings already graded **A** are inputs, not targets.
- **Legal advice.** See §5.

## 4. Open questions for the human

None blocking. Two worth your awareness, neither of which changes the research:

- **If the answer is "trader-held certificates,"** the product acquires a per-café onboarding step
  (each café obtains its own VOCES and entrusts us with it), which is a materially different
  product. The research should surface this rather than assume the supplier-held path just because
  2a showed it is permitted.
- **A registration regime, if one is found**, may have a lead time that affects Milestone 1's exit.
  Better discovered now than at launch.

## 5. What this pass is not

**Engineering input with citations, not a compliance ruling** — the standing caveat from item 1's
SPEC §3, restated. Item 1 already flagged **external professional sign-off** as a pre-launch gate.
This pass should *sharpen the question for a Danish advisor*, not replace one. Where the sources are
genuinely ambiguous, say so and price the ambiguity; do not resolve it by inference and present the
result as settled.

## 6. Execution note — run this locally

⚠️ **Danish authority domains are blocked from cloud sessions.** Item 2a proved they are reachable
from a local session on the human's own Windows machine with no agent proxy in the path. Run
`/agent-team:research` for this item **locally**, or apply
`.planning/compliance-confirmation-pass/SPEC.md` §6 first if it must run in the cloud.

## 7. Exit gate (Definition of Ready → `/agent-team:research`)

- [x] Outcome trace attempted; the `STRATEGY.md` gap named rather than faked (§0)
- [x] Discovery skip justified in writing — compliance obligation, no value risk (§0)
- [x] Four risks stated; business viability identified as the one this item retires (§0)
- [x] Acceptance criteria testable and written the way the verifier will check them (§2)
- [x] Out of scope stated (§3)
- [x] Open questions raised, none blocking (§4)
- [x] Named integration risk flagged — certificate acquisition, item 1 §11 risk 1 (§2 criterion 5)
- [x] Execution constraint recorded — run locally (§6)
- [x] **Human approves this spec** — approved 2026-08-27; `/agent-team:research` started on that approval
