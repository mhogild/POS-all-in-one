# SPEC — Item 2b · Event core & sale contract

**Level 2 artifact · roadmap item 2b · phase `/spec`.** Owner: product-manager.
**Written:** 2026-09-02 · **Status:** ⏳ awaiting human approval (§7)
**Retires:** `PROJECT.md` **R2** — *the event/projection core is the whole bet.*
**Inputs:** `PROJECT.md` §5 (C3, C5, C7) §6 (R2) · `docs/ARCHITECTURE.md` (open questions 1–3, 6, 8, 9) ·
`FIELD-CONTRACT.md` as revised (**27 rows**) · `CONFIRMATIONS.md` §6, §11 ·
`vendor-registration-regime/FINDINGS.md` §7–§8.

> **What this document is.** The agreement on *what* item 2b must produce and how it will be checked.
> It does not choose tables, types, module boundaries or a stack — that is `/plan`'s job in a later
> window. Where it names a value (the `;`-joined string, the literal `0` seed), that value is an
> **interop constant published by Skattestyrelsen**, not a design decision.

---

## 0. Outcome trace, and the two gates knowingly waived

**No `STRATEGY.md` exists, so this item traces to no business objective and no key result.**
That is recorded, not hidden. `ROADMAP.md` waives both team-v1.2 upstream gates **for 2b and only
for 2b**, and this spec adopts that waiver verbatim:

| Gate | Status for 2b | Why |
|---|---|---|
| Traces to an objective + key result in `STRATEGY.md` | ⚠️ **Waived** | `STRATEGY.md` does not exist. 2b is compliance-constrained core whose shape is dictated by momsbekendtgørelsen § 64, not by a product bet. There is no number it is trying to move. |
| `DISCOVERY.md` verdict is *validated* | ⚠️ **Waived — discovery skipped** | Value risk is nil (the alternative to a compliant journal is an unsellable product); feasibility risk was retired to an unusual standard by items 1 + 2a; viability risk was retired by item 9. Running discovery here would be ceremony. |

> ⚠️ **The waiver expires with this item.** Items **3, 4 and 6** have genuinely untested value and
> usability. `/agent-team:product-strategy` must run **before item 3 is specced** — this is the
> fourth consecutive item closing without a key result, and compliance work is the last kind that
> survives it.

**Four-risk position at this gate:** value ⚠️ *accepted by the human in writing* (above) ·
usability **n/a** — 2b renders no user surface · feasibility ✅ *retired with evidence* (items 1 + 2a,
27 obligations at grade A/B against primary sources) · business viability ✅ *retired with evidence*
(item 9 — no authority licenses or registers POS suppliers; grade A, recorded search). **U15**
(bogføringsloven § 19) is priced and travels to **GA**, not to this gate.

---

## 1. Problem, and why now

Every later item in Milestone 1 reads from one thing. Item 3 writes a catalogue that item 4 sells
from; items 5–8 attribute, correct, total and route those sales; Milestone 3's offline-first bet is
payable *only* because the sale was shaped as a replayable event from the first migration. **If the
core is wrong, all of them are wrong, and the fix is a rewrite rather than a patch.**

From the café owner's side, the thing being bought here is not a feature — it is the ability to hand
an auditor an unbroken, verifiable record of every action their till took, and to get five years of
it back on demand. Items 1, 2a and 9 established that Danish law does not accept an append-only
database as that record: § 64 mandates a **specific mechanism** — a per-transaction RSA-SHA512-3072
signature under an OCES3 VOCES certificate, chained onto the previous transaction's signature.
Penalties for getting it wrong land on **the café**, not on us (momsloven §§ 77, 81 — ≥1.000 kr/day
plus criminal fines). *Selling a café a POS whose journal does not verify is the one failure mode in
this product that damages the customer rather than us.*

**Why now:** the three questions that could have moved the schema are all answered, and none of them
is answerable more cheaply later. Freezing now costs one careful pass; freezing wrong costs a
migration across every table plus a re-signing of history that **cannot be re-signed** — a chain,
once broken, is broken.

---

## 2. Decisions ratified at this gate

Items 2a and 9 deferred five calls to this document. All five are now made.

| # | Decision | Ratified as |
|---|---|---|
| **D1** | **Signing port + dev key.** 2b builds the real chain mechanics — signature, previous-signature, per-CVR consecutive number, finalisation ordering — behind a signing port, with a self-signed **RSA-SHA512-3072** dev key as the Milestone-1 driver. | ✅ **As amended.** Driver target is **OCES3 VOCES**, not "OCES or eIDAS-equivalent" (J-12's eIDAS clause is withdrawn). The port resolves certificate + key **per `(company, cash register)`** — no global constant. A real certificate arrives as a **second driver**, not a rewrite. |
| **D2** | **SAF-T sufficiency proof, not the writer.** A field→element mapping over `company → location → cash register → cash transaction`, with a pending/failing test per unmapped element. | ✅ **As written.** The XML writer, schema validation and file naming (E-10) ship as their own later item. Under-building stays *visible*, which is the whole purpose of R1. |
| **D3** | **Persist the rendered receipt** alongside the events, covered by the transaction signature. | ✅ **As re-based.** Its original justification (T-03) is **withdrawn — that provision does not exist in current law**. The decision stands on **bogføringsloven § 22** (deliverable in a recognised format on demand, regardless of how stored), **§ 64 nr. 10–11** (printable on demand, positive/negative distinguished) and **C7 / R-10** (re-derivable exactly as issued). |
| **C-05** | Whether a correction carries an explicit reference to the transaction it corrects. | ✅ **Yes — as a product decision, and it must be documented as one.** SAF-T requires it at **no** published version through v1.5.3; `refID` is not a correction pointer. We carry it because C-04's full-vs-partial VAT distinction and J-24's positive/negative rule must both be derivable, and because adding it after the freeze is a migration. **It may never be described as a compliance requirement, nor its absence as a gap.** |
| **J-14** | How much of § 64 stk. 2 + stk. 3 lands in 2b. | ✅ **Contract + code-level enforcement.** No application write path may mutate or delete a journal row, and that is *tested*, not asserted. **Infrastructure-level controls** — database-level permissions, backup posture, IT-security and access management under **bogføringsloven § 15 nr. 1–2 (T-02)** — are named as a **residue** (§5 O-4) and sequenced later. They are not silently dropped. |

---

## 3. Acceptance criteria

Each is observable by running the built artifact — not by reading its tests. The verifier's two
headline smoke tests are **AC-2** (replay to byte-identical projections) and **AC-7** (the
authority's own script verifies our signature trail).

### The event core (R2)

1. **Append-only is enforced, not merely intended.** No application code path can `UPDATE` or
   `DELETE` a journal row. Demonstrated by a test that attempts each and fails, and by a review pass
   over the data layer finding no mutating statement against journal tables. *(J-14 stk. 2, C-01)*

2. **Replay is idempotent and projections are deterministic.** Replaying a recorded event stream into
   an empty store produces projections **byte-identical** to those built incrementally; replaying the
   *same* stream twice produces no duplicate rows and no changed projection. Every event carries a
   **client-generated identifier**; no server-side autoincrement is load-bearing in business logic.
   *(C3, R2)*

3. **Money and tax are re-derivable.** Amounts are integer minor units with currency explicit; tax is
   computed **per line** with the rule applied recorded **on the line**. A historical receipt
   re-derives exactly as issued after a rate change. *(C7, R-10)*

4. **The tenant, store, register and staff dimensions exist from the first migration.** Every
   transaction carries a tenant/company key, a **store/location** key, a **cash register** identity
   (`registerID`) and a **staff** identity (`empID`). A `cash_register` entity exists even though
   Milestone 1 runs one store and one register. *(C5, E-04, J-06, J-07)*

### The two scopes — the correction item 2a exists for

5. **The consecutive number is unique per CVR, with no gaps, and spans registers.** Generated
   **deterministically without a global database sequence**. Demonstrated by two registers under one
   CVR interleaving transactions and producing a single gap-free series. *(J-04, X-02(a) — a
   per-register-only number breaches § 64)*

6. **The signature chain is scoped per `(company, cash register)`.** Each transaction's signature
   covers the previous transaction's signature **for the same company in the same register**, and the
   first transaction in a chain seeds with the literal one-character string `0`. Demonstrated by
   walking a two-register stream and verifying **both** chains unbroken end to end. *(J-09, X-02(b),
   `CONFIRMATIONS.md` §6)*

### Signing (D1)

7. **The signer validates against Skattestyrelsen's own script.** The dev-key signer is **not done**
   until it passes the **signature validation script v1.0.9 (12/06/2026)** and the separate
   **krypterings-verifikationsscript**, on the authority's sample `saf-t.zip`. This supersedes item
   2a's condition-3 wording, which predates the update. *(Item 9 condition ④, arch open question 8)*

8. **The canonical form is byte-identical to what would be exported.** The signed string is the 11
   Table-1 fields in published order joined by `;`, previous signature first:
   `previous_signature;nr;transID;transType;transDate;transTime;empID;transAmntIn;transAmntEx;registerID;companyIdent`
   — UTF-8, amounts at exactly two decimals with `.`, `transDate` `YYYY-MM-DD`, `transTime`
   `hh:mm:ss`, timezone offsets identical on both sides. **The double-hash construction is
   reproduced** (the value signed is SHA-512(SHA-512(message)); the authority's Python sample and
   §4.2 govern — its C sample is erroneous and is not followed). Signing happens **at finalisation**,
   never batched. *(J-10, J-13, `CONFIRMATIONS.md` §6)*

9. **Certificate and key are resolved per `(company, cash register)` — never a constant.** No
   `SUPPLIER_CERT` global; nothing baked into the signer's construction. Demonstrated by configuring
   **two tenants with two different keys** and having both sign and verify. In Milestone 1 every real
   lookup returns the supplier certificate — the indirection is the point. *(Item 9 condition ①; the
   one condition with a real migration cost if skipped)*

10. **The two identities are not collapsed.** The **certificate** identifies *us*, the leverandør; the
    signed string's **`companyIdent`** is the **café's 8-digit CVR**. Two values, two meanings, one
    signature — asserted by a test, not by a comment. *(Item 9 condition ②)*

11. **`keyVersion` is stored per transaction and chain segments are representable.** The schema does
    not assume one unbroken chain per `(company, register)` for all time — OCES3 certificates expire
    every 3 years inside a 5-year retention window. 2b does **not** resolve how the chain behaves at
    that boundary (**U16**); it must not foreclose either answer. *(Item 9 condition ③)*

### The 27 obligations, and SAF-T sufficiency (D2)

12. **All 27 rows of `FIELD-CONTRACT.md` §A are satisfiable without a later migration.** The
    deliverable includes a **row-by-row table** naming, for each of J-01…J-27, where it lands — a
    field, an event type, a capability deferred with its roadmap item, or a deployment constraint.
    Includes as **event types**: X-report (J-20), Z-report (J-19), **clock/system-time adjustment**
    (J-22), training/test registration (J-17), correction and void (C-01…C-03); and as **fields**:
    payment method from the SAF-T `12001`–`12999` domain (J-18), per-tender totals (J-21),
    per-seller separation (J-25). *(2a condition ①)*

13. **Corrections satisfy §A in their own right.** A correction is a further recorded transaction —
    signed, chained, consecutively numbered — the original stays in the journal and in the chain, and
    a **full cancellation is distinguishable from a partial refund**. `transType`, `amntTp`,
    `voidTransaction` and `lineType` are carried, **plus** the original-transaction reference ratified
    in §2 (documented as a product decision). *(C-01…C-05, J-24)*

14. **SAF-T sufficiency is proven, and the gaps are loud.** A mapping table from our fields to SAF-T
    elements over `company → location → cash register → cash transaction`, covering **all 16 mandatory
    `cashtransaction` elements** and `ctLine`, pinned at technical description **v1.5.3**, signature
    guideline **v1.5.2**, code list **v1.3.0**. **Every unmapped element has a pending or failing
    test** naming it. No XML writer ships. *(D2, E-09, E-07)*

### The receipt (D3), and the record

15. **The rendered receipt is persisted, deterministic, and covered by the transaction signature.**
    Re-rendering the same transaction produces the same bytes; the stored document is retrievable and
    printable on demand with positive and negative amounts distinguished. *(D3, T-05, J-24, § 22)*

16. **The contract is frozen and written down.** `docs/ERD.md` exists — **2b's deliverable, the
    project's first** — drawn from the frozen contract and checked against §A. The contract document
    states its version, its pins (v1.5.3 / v1.5.2 / v1.3.0), and what changing it costs.

---

## 4. Out of scope

Named because each is a thing this item will be tempted to absorb.

- **Any user interface.** 2b renders no screen. Order entry is item 4; menu admin item 3.
- **The SAF-T XML writer**, schema validation and file naming (E-10) — own later item, per D2.
- **A real OCES3 certificate and MitID Erhverv enrolment.** Procurable (20 kr, free test environment)
  and deliberately deferred; D1's dev key is the Milestone-1 driver.
- **X/Z-report *features*.** 2b builds the **event types** so the journal can record their
  generation; the reports themselves are item 7.
- **Staff PIN and authority** (item 5), **tabs and splits** (item 6), **kitchen routing** (item 8).
- **The commercial bookkeeper export** — a *different artifact* from the statutory SAF-T export and
  not discharged by it (E-08).
- **Printer, cash drawer and float capability** (J-23, J-26) — device-port drivers, item 12.
- **Offline operation** (item 13) and the offline chaining problem (**U7**).
- **Infrastructure access management, backup and retention posture** (T-02, bogføringsloven § 15) — a
  named residue, not part of this build. See §5 O-4.
- **Resolving U15** (bogføringsloven § 19). Travels to **GA**; a Danish advisor's question.
- **Payment terminal integration** (R3, momsloven § 55 d / U8). The tender model must merely be *able*
  to carry a digital-payment reference into the journal (X-04).

---

## 5. Open questions and residues

None of these blocks approval. Each is recorded so a later reader knows it was seen.

| ID | Question | Disposition |
|---|---|---|
| **O-1** | **U16 — does the chain continue or re-seed across certificate rotation?** No source answers it; the reading in `FINDINGS.md` §4.1 is inference. | **Not 2b's to resolve.** AC-11 requires only that the schema not foreclose either answer. Close by querying `digital.salg@sktst.dk`. |
| **O-2** | Do projections rebuild synchronously in-transaction or asynchronously? (arch open question 2) | **`/plan`'s call.** Constrained either way by X-03: finalisation is inherently serialised per register. |
| **O-3** | **U14 — citation hygiene.** Which bekendtgørelse rewrote momsbekendtgørelsen § 65 (effective 01/01/2025), and did it touch § 64? | 2b must **not** cite "BEK 1435/2023 § 64" as *the* consolidated text without this. Cite the provision and the read date. |
| **O-4** | § 64 stk. 3's *not connectable to* prohibition and T-02's IT-security duty reach **infrastructure**, not just application code. | Explicitly **residue**, per §2's J-14 ratification. Must be sequenced before Milestone 1 exits — it is a live obligation, deferred with eyes open. |
| **O-5** | **U7 — how does the per-register chain survive offline?** Largest known threat to C3. | Sharpened by item 9: the *certificate model* is the fork, and AC-9's per-tenant resolution is precisely what keeps it a configuration change. Must be answered before Milestone 3. |
| **O-6** | **U15 — bogføringsloven § 19.** | Does not block 2b; **may block GA**. `PROJECT.md` §4's *"not a full ERP / accounting package"* is now **compliance-load-bearing** — widening scope toward bookkeeping is no longer only a product decision. |

---

## 6. The nine conditions — checked at this gate

Every condition riding in from items 2a and 9 is discharged into a numbered criterion above.

| From | Condition | Lands in |
|---|---|---|
| 2a ① | Build to the corrected **27-row** §A, not 17 | **AC-12** |
| 2a ② | Honour the **two scopes** — number per CVR, chain per (company, register) | **AC-5, AC-6** |
| 2a ③ | Dev-key signer validates against the authority's script | **AC-7** *(wording superseded by 9 ④)* |
| 2a ④ | Re-base D3's rationale off the withdrawn T-03 | **§2 D3** — done, on § 22 + § 64 nr. 10–11 |
| 9 ① | Certificate subject is **per-tenant configuration**, never a global constant | **AC-9** |
| 9 ② | Do not collapse the two identities | **AC-10** |
| 9 ③ | `keyVersion` load-bearing; chain segments representable | **AC-11** |
| 9 ④ | Validate against script **v1.0.9 (12/06/2026)** + krypterings-verifikationsscript | **AC-7** |
| 9 ⑤ | Carry 2a's four unchanged | rows 1–4 above |

---

## 7. Sign-off — Definition of Ready

| Gate | Owner | Status |
|---|---|---|
| Traces to an objective + key result | human | ⚠️ **waived for 2b only**, justified in §0 |
| `DISCOVERY.md` verdict *validated* | human | ⚠️ **skipped**, justified in §0 |
| Four risks retired-with-evidence or accepted-in-writing | human | ✅ §0 — value accepted; usability n/a; feasibility and viability retired |
| D1, D2, D3, C-05 and J-14 scope ratified | human | ✅ ratified 2026-09-02 (§2) |
| Acceptance criteria testable | product-manager | ✅ §3 — sixteen, each observable on the built artifact |
| Out of scope stated | product-manager | ✅ §4 |
| Dependencies and integration risks flagged | product-manager | ✅ §5 |
| **Spec approved** | **human** | ✅ **approved 2026-09-02** — recorded as its own commit, per convention |

> **An unapproved spec does not proceed to `/agent-team:research`.** Record approval as its own
> commit, per this project's convention (`c16407c` item 1, `7099d05` item 2a).

**Blocking dependency:** none. Item 2a's approval was granted 2026-08-27; item 9's verdict is *clear
with conditions* and all nine are discharged above. Item 9's own human review gate remains open and
does **not** block this item — what it blocks is treating **U15** as settled.
