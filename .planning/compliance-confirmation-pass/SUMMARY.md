# SUMMARY — item 2a · Compliance confirmation pass

**Checkpoint artifact.** Written 2026-08-22 by the checkpoint pass that closed item 2a's research.
**Read this first** if you are picking the project up cold; then `CONFIRMATIONS.md` for the detail,
and `FIELD-CONTRACT.md` for the checklist item 2b is actually held against.

---

## What happened

Roadmap item 2a ran `/spec → /research → /checkpoint` (no `/plan`, no `/build` — it produces
confirmations, not code, by design).

| Phase | Artifact | Status |
|---|---|---|
| `/spec` | `SPEC.md` | ✅ approved 2026-08-16 |
| `/research` | `CONFIRMATIONS.md` + `FIELD-CONTRACT.md` revised in place | ✅ written 2026-08-22 · ⏳ **awaiting human approval** |
| `/checkpoint` | this file + ROADMAP / ARCHITECTURE / README updates | ✅ 2026-08-22 |

**Commits:** `6846d36` (split item 2, spec 2a) · `9a4ff95` (egress diagnosis) · `c74b389`
(research) · plus this checkpoint.

> ### ⏳ Item 2a is **not** done — one gate remains, and it is the human's
>
> `CONFIRMATIONS.md` §13's final box is unticked: **human reviews and approves.** That approval is
> precisely what unblocks item 2b's schema freeze, and the project records approvals as their own
> commit (item 1's was `c16407c`). No such commit exists for 2a. Until it does, this phase is
> **review pending**, not done.

## Why this pass existed

Item 1 produced the right *shape* from the wrong *sources*. Its container's egress proxy blocked
every Danish authority and law-mirror domain, so every finding arrived as a search-engine summary
and **nothing was read from its source**. Item 1's own approved verdict said so: *"these specific
unknowns must resolve first."* Item 2 was therefore split — 2a closes the four blockers against
sources actually opened, 2b freezes the schema afterwards.

**It was worth it.** Item 1's headline finding survived verbatim at the highest grade, but its
citations, completeness and version pins did not. Freezing on item 1's contract would have shipped
an event log with **no tender-method field, no X/Z-report events and no clock-adjustment events** —
exactly the migration risk R1 exists to prevent.

## The six things that matter

1. **The sources were finally read — locally, not by fixing the cloud.** 16 primary documents,
   each with URL, date read and retrieval method (`CONFIRMATIONS.md` §1). The session ran on the
   human's own Windows machine with no proxy in the path. **The cloud environment fix specified in
   `SPEC.md` §6 was never applied and is still untested** — item 9 will hit the same wall.
2. **Item 1 cited the wrong bekendtgørelse.** BEK 808/2015 § 64 covers foreign businesses under the
   special schemes. The real provision is **§ 64 of BEK nr 1435 af 29/11/2023**. Its widely-cited
   "15 requirements" are real, and are now enumerated item by item.
3. **§A grew from 17 rows to 27.** Ten obligations § 64 imposes were missing. Three touch the
   schema directly: **payment method per transaction** (J-18), **X/Z-report generation as journalled
   events** (J-19/J-20), and **every clock adjustment as a journalled event** (J-22). A fourth,
   J-27, binds the deployment model: a third-party-held journal gets **no relief** from nr. 2–14.
4. **Two scopes were conflated into one.** The consecutive transaction number is unique per **CVR**;
   the signature chain links the last receipt *for the same company in the same cash register* —
   per **(company, cash register)**. They are different keys and must not be collapsed.
5. **The eIDAS fallback never existed.** § 64 nr. 1 names **OCES** only, and the guideline narrows
   to **OCES3 VOCES**; OCES2 has been invalid since 31/10/2023. This *narrows* the signing port's
   driver contract. Offsetting good news: a **single supplier certificate covering many cafés is
   permissible**, which materially de-risks D1 and narrows U6 (item 9).
6. **T-03 does not exist in current law** — and it was decision **D3**'s sole stated basis. The
   phrase *"printable in clear text without processing, calculation or adjustment"* is absent from
   LOV 700/2022 and from JV A.B.3.1.3. **D3 stands, re-based** on bogføringsloven § 22 + § 64 nr.
   10–11; its stated justification does not, and must be amended before 2b's spec carries it.

## The trap that would have cost the most

Skattestyrelsen's reference implementation signs **SHA-512(SHA-512(message))** — it digests the
message, then hands that digest to a signer that hashes it again. A textbook-correct single-hash
signature produces a trail **the authority cannot verify**, and nothing in the prose says so; it is
visible only in the code sample. The authority's own C example contradicts its Python example
(no `;` separator) and should be treated as erroneous. **Mitigation is cheap and mandatory:**
Skattestyrelsen publishes a validation script and a sample `saf-t.zip`, and names "not using it" as
a classic pitfall. See `CONFIRMATIONS.md` §6.

## Where the record now stands

- `ROADMAP.md` — 2a marked research-complete/at-gate, ▶ marker held on 2a (its exit gate has not
  passed), the stale "blocked on egress" callout replaced with what actually happened, 2b's entry
  rewritten to the corrected obligations, items 9 and 13 corrected.
- `docs/ARCHITECTURE.md` — the **X-01 correction `FIELD-CONTRACT.md` §G carried here as "still
  outstanding" is now discharged**: the tamper-evidence callout re-corrected (OCES3 VOCES only, two
  scopes, right citation, the double-hash trap), the component and sequence diagrams updated, open
  questions re-scored (1 discharged, 3 corrected, 6 narrowed, 8 added).
- `README.md` — current state refreshed.
- `FIELD-CONTRACT.md` — revised in place by the research phase itself: §0 global caveat **lifted**,
  per-row grades, §G's four blocker boxes ticked. One line in §G stays unticked by design
  (*"every Freeze ✅ row is satisfiable without a later migration"*) — that is **2b's** check.

## Carried forward — read before item 2b

**Four conditions ride into 2b** (`CONFIRMATIONS.md` §11), all cheap and all inside its scope:
build to the **27-row** §A · honour the **two scopes** · **validate D1's signer against
Skattestyrelsen's script** before anything depends on it · **re-base D3's rationale**.

**Still open, none blocking the schema:** U2 (branchekoder/turnover trigger) · U6 (certificate
custody → item 9, now narrowed) · U7 (offline chaining — the largest known threat to Milestone 3) ·
U8 (§ 55 d integration duty → item 10) · U10–U13, four new minor unknowns from reading, each with a
recorded cost and all non-blocking.

**Not re-read, deliberately:** §B receipt obligations (out of 2a's scope; they keep item 1's grades
and item 1's caveat applies **to them alone**).

**Environmental:** the cloud `Default` environment's network access is **still unverified**. This
pass succeeded only because it ran locally.

## What approval will and will not bind

**Will:** that the four blockers are closed, that the corrected **27-row** §A is the contract 2b is
checked against, and that item 2b may open.

**Will not:** it is not a compliance ruling — engineering input with citations, per item 1's SPEC
§3. It does **not** ratify D1–D3 (that is 2b's spec gate), and it does **not** decide whether the
event log carries an original-transaction reference — now a product call, since no rule requires it.
