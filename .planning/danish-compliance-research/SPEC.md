# SPEC — Danish compliance research spike

**Level 2 · Roadmap item 1 · Retires R1.** Owner: product-owner.
**Written:** 2026-08-16 · **Status:** ✅ approved 2026-08-16
**Inputs:** `PROJECT.md` §5 C1, §6 R1 · `ROADMAP.md` item 1 · `docs/ARCHITECTURE.md` open question 1
**Output of this phase:** this file. **Next phase:** `/research` → `.planning/danish-compliance-research/RESEARCH.md`

> **This item produces findings, not code.** Its pipeline is `/spec → /research → /checkpoint`.
> There is no `/plan` and no `/build` for item 1. The `/research` human gate *is* the exit gate.

---

## 1. Problem, and why now

Item 2 freezes the append-only event-log contract that every later feature reads from. That
contract has to carry whatever Danish sales-registration and e-journal rules oblige a till to
record — journal contents, receipt fields, export shape, retention. **We do not currently know
what those obligations are**, and `PROJECT.md` says so explicitly rather than guessing (§1 note,
§6 R1).

Discovering a required field after the schema ships is a migration across the event log — the one
table in this system that is append-only by design and therefore the most expensive thing to
change. So the cheap moment to learn this is now, before a single column exists.

## 2. Acceptance criteria

Verifiable against `RESEARCH.md` alone, by someone who did not do the research.

1. **Sales-registration obligation is stated with its trigger.** Which Danish rule obliges a café
   or restaurant to run a digital sales-registration system, which businesses it binds (sector,
   turnover threshold, any exemption), and from when — each with a named primary source.
2. **E-journal contents are enumerated as fields, not prose.** Every data element the electronic
   journal must record per transaction, listed individually, each traceable to the source that
   requires it.
3. **Receipt-required fields are enumerated as fields.** Everything a compliant Danish receipt must
   show (including VAT presentation), listed individually and separately from the journal list —
   the two lists are not assumed to be the same.
4. **Tamper-evidence obligation is characterised.** What "tamper-evident" is actually required to
   mean — sequence guarantees, immutability, whether any signing/chaining mechanism is mandated or
   merely one way to satisfy it — and explicitly whether the append-only design in `PROJECT.md` C3
   satisfies it, falls short, or cannot be determined from the sources.
5. **Correction and void handling is answered.** How a mistaken sale must be corrected under the
   rules (reversing entry vs deletion), and what the record must retain about the correction.
6. **Export format is resolved to a named target.** The format a bookkeeper/auditor may demand
   (e.g. a standard file format, if one is mandated), or a documented finding that none is
   mandated — with what that implies for our export port either way.
7. **Retention period is stated in years**, with what exactly must be retained and in what form.
8. **A draft field contract exists** at `.planning/danish-compliance-research/FIELD-CONTRACT.md`:
   required journal fields, required receipt fields, export columns and retention, each written as
   a single testable obligation item 2's frozen contract can be checked against, and each carrying
   a pointer to the finding that justifies it.
9. **Every load-bearing claim carries a primary-source citation** — issuing authority, document
   title, section/paragraph, URL, and the date read. A claim without one is marked as an
   **unknown**, not softened into a statement.
10. **Unknowns are listed explicitly**, each with what it would take to resolve it and whether it
    blocks freezing the schema. An empty unknowns section is itself a review failure — this
    subject does not resolve perfectly from public sources.
11. **A verdict on item 2 is written**: either "the schema may freeze on these findings" or "these
    specific unknowns must resolve first." Item 2 does not start until this line is present and
    the human has approved it.

## 3. Out of scope

- **Any code.** No schema, no migration, no stub. Item 2 owns all of that.
- **The vendor/registration regime** — whether the POS *software* must itself be registered,
  certified or approved, and how obligations split between us as supplier and the café as
  operator. See §6; this is deliberately deferred, not resolved.
- **GDPR / personal data in the event log**, cash-handling rules, receipt-delivery rules
  (paper vs digital), and staff-attribution/employment rules. Real obligations, none of which
  constrain the event schema — they belong to their own later items.
- **Any market other than Denmark** (`PROJECT.md` §4).
- **Legal advice.** This produces engineering input with citations. It is not a compliance ruling
  and must not be presented as one.

## 4. Dependencies and integration risks

| | |
|---|---|
| **Depends on** | Nothing. First item; no code exists. |
| **Blocks** | Item 2 (event core & sale contract), and through it every item below. |
| **Risk — sources may be inconclusive** | Public primary sources may not settle criterion 4 or 6. Handled by criteria 10–11: an honest unknown with a stated cost is the deliverable, not a confident guess. |
| **Risk — over-reach into design** | Research that starts proposing table structures has left its lane. The field contract states *obligations*, not a schema. |
| **Risk — scope decision above** | Narrowing to schema-constraining findings means we may reach item 4 (the sellable slice) still not knowing whether we can legally sell this in Denmark. Accepted knowingly; see §6. |

## 5. Confidence bar (the standard `/research` is held to)

Primary sources — SKAT, Erhvervsstyrelsen, the relevant lov/bekendtgørelse — cited with the date
read. Secondary sources may point the way but never carry a load-bearing claim on their own; where
one is all that exists, the claim is downgraded to an unknown. Human review of `RESEARCH.md` is
the gate. External professional (accountant/auditor) sign-off is **not** required to unblock item 2
and is recorded instead as a pre-launch gate — see §6.

## 6. Open questions — resolved, and deliberately carried

**Resolved with the human, 2026-08-16:**

| Question | Decision |
|---|---|
| How wide does the spike go? | **Schema-constraining findings only.** Fastest unblock of item 2. |
| What confidence bar unblocks the schema? | **Primary sources + human review**, unknowns flagged not guessed. |
| What does the spike hand to item 2? | **Findings + a draft field contract** (criterion 8), so item 2 is checked against it, not merely informed by it. |

**Carried forward, with my concern stated once:**

- **The vendor/registration regime is now unanswered on the roadmap.** Scoping it out is the right
  call for unblocking item 2 — it does not constrain the schema. But "can this software legally be
  sold to a Danish café, and what falls on us versus the operator?" is a product-existence
  question, and the honest place for it is a roadmap item of its own, not silence. **Recommendation:
  add it to `ROADMAP.md` at the next `/checkpoint`, sequenced before Milestone 1 exits.**
- **External professional sign-off** on the compliance posture, recorded as a pre-launch gate
  rather than a schema-freeze blocker.

Neither is a blocker for approving this spec.

## 7. Exit gate (Definition of Ready → `/research`)

- [x] Human approves this spec — 2026-08-16
- [x] Acceptance criteria are testable and observable in `RESEARCH.md`
- [x] Out of scope stated
- [x] Dependencies and integration risks named
- [x] Load-bearing open questions resolved (§6)

---

## Sign-off

| Gate | Owner | Status |
|------|-------|--------|
| Spec approved, criteria testable | human | ☑ signed off 2026-08-16 |

**What approval binds.** The three §6 decisions (schema-constraining scope · primary-source
confidence bar · findings + field contract) are now settled input to `/research`, not open for
relitigation in the next window. The two carried items in §6 are open work, tracked there.
