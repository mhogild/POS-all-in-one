# SUMMARY — item 1 · Danish compliance research spike

**Checkpoint artifact.** Written 2026-08-16 by the checkpoint pass that closed item 1.
Then `RESEARCH.md` for the detail.

> ### ⚠️ Superseded in part — read `../compliance-confirmation-pass/SUMMARY.md` first
>
> **This file is kept as the record of what item 1 concluded, not as current truth.** Item 2a
> (2026-08-22) opened the primary sources item 1 could only read as search summaries, and corrected
> five schema-affecting points. **Three corrections land inside this file:**
>
> - **"§ 64" cited BEK 808/2015.** Wrong bekendtgørelse — that § 64 covers foreign businesses under
>   the special schemes. The provision is **§ 64 of BEK nr 1435 af 29/11/2023**.
> - **"OCES/eIDAS"** below (point 1) — **the eIDAS alternative does not exist.** § 64 nr. 1 names
>   OCES only; the guideline narrows to **OCES3 VOCES**.
> - **"scoped per (CVR, cash register)"** below (point 1) — **two scopes were conflated.** The
>   consecutive number is unique per **CVR**; the signature chain is per **(company, cash register)**.
>
> Also: point 1's field list is **incomplete** — § 64 imposes ten further obligations (§A is now 27
> rows, not 17). And the "carried risk" section at the bottom is **discharged**: U0, U1, U3, U4 and
> U5 are all closed. What item 1 got right is its *shape* — the headline finding at point 1 was
> confirmed verbatim at the highest grade.

---

## What happened

Roadmap item 1 ran `/spec → /research → /checkpoint` (no `/plan`, no `/build` — it produces
findings, not code, by design). **Item 1 is done and R1 is retired.**

| Phase | Artifact | Status |
|---|---|---|
| `/spec` | `SPEC.md` | ✅ approved 2026-08-16 |
| `/research` | `RESEARCH.md` + `FIELD-CONTRACT.md` | ✅ approved 2026-08-16 |
| `/checkpoint` | this file + ROADMAP / ARCHITECTURE / README updates | ✅ 2026-08-16 |

**Commits:** `a51f5a4`, `a758266` (spec) · `425c90e`, `c16407c` (research) · plus this checkpoint.

## The five things that matter

1. **Append-only is not enough.** Momsbekendtgørelsen § 64 mandates a **digital signature per
   transaction** (OCES/eIDAS, RSA-SHA512-3072), **chained onto the previous transaction's
   signature**, scoped per **(CVR, cash register)**, created at finalisation. `ARCHITECTURE.md`
   previously claimed append-only satisfied the requirement; that claim was **corrected** at this
   checkpoint.
2. **The obligation binds our actual customer.** Cafés/restaurants and similar sectors with annual
   turnover **under DKK 10m**, from **1 January 2024** (momsloven §§ 55 c–55 e). That is exactly the
   MVP user in `PROJECT.md` §2. Not hypothetical, not later.
3. **The export has a named target** — the **Danish SAF-T format for Cash Register data** (XML),
   produced from the journal on demand. It is a *separate artifact* from the commercial bookkeeper
   export; shipping one does not discharge the other.
4. **Several existing constraints were confirmed by law, not just design taste** — staff attribution
   per transaction (C6), the store/tenant key (C5, mirrored in SAF-T's `company → location →
   cash register → transaction` nesting), money and tax rules recorded per line (C7).
5. **The research changed the schema shape rather than confirming it** — which is exactly what R1
   existed to catch, and why the verdict was *"do not freeze yet."*

## Where the record now stands

- `ROADMAP.md` — item 1 closed, ▶ marker moved to item 2, item 2's four entry conditions recorded,
  new item **9** (vendor & registration regime) added before Milestone 1 exits, Milestone 2–4
  renumbered accordingly (old 9–14 → new 10–15).
- `docs/ARCHITECTURE.md` — tamper-evidence claim corrected; signing added to the component and
  critical-path diagrams; export port split into statutory + commercial; open questions re-scored
  (1 and 3 answered; 5, 6, 7 added).
- `README.md` — points at the planning trail.

## Carried risk — read before item 2

**Nothing in `RESEARCH.md` was read from its source directly.** This session's egress proxy blocked
every Danish authority and law-mirror domain, so all content arrived through a server-side search
channel that returns page summaries. Claims are evidence-graded and the four blockers (U0, U1, U3,
U4) exist precisely because of it. **Item 2 opens by closing them** — a verification pass on the
~20 URLs in `RESEARCH.md` §12, not a new research spike.

Two further unknowns are not schema blockers but are genuine forks:
**U6** (certificate custody for a multi-tenant cloud POS — now roadmap item 9) and
**U7** (how a per-register signature chain survives offline — now `ARCHITECTURE.md` question 5,
the largest known threat to the Milestone 3 offline bet).
