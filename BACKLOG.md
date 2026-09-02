# BACKLOG

Scope raised mid-flight that is **not** folded into the current item. Each entry keeps its open
design questions so it can be specced later without re-deriving them. Per `/agent-team:build`
§Scope discipline: capture, confirm the ambiguous semantics with the human, keep building the
originally scoped unit.

---

## B-1 · Re-pin to technical description **v2.0** (18/08/2026)?

**Raised:** 2026-09-02, during item 2b's P-1 vendoring. **Not in 2b's scope.**

`PLAN.md` §4 and `docs/CONTRACT.md` pin **v1.5.3 / v1.5.2 / v1.3.0**. While reading the supplier
page to fetch P-1's assets, a **v2.0 technical description dated 18/08/2026** was found published
on the same page: `/media/rpfevxk5/technical_description_danish-saf-t-format-for-cash-register-data-v20_18082026.docx`.
It was **deliberately not vendored and not read** — reading it would have pulled an unscoped
question into a locked item.

**Open questions, for whoever specs this:**
- Is v2.0 *in force*, or published-ahead-of-effect? The `.docx` extension (vs. the PDFs for every
  prior version) hints at draft status, but that is an inference, not a finding.
- Does it move anything 2b froze — the eleven signed fields (**AC-8**), the `ctLine` field list,
  or the event-code ranges (**U10**)? If it touches AC-8, it touches **AC-7** and therefore the
  signature, which is the highest-risk surface in the product.
- A **v1.5.3 changelog summary** (`/media/qmhpbcae/dsrs-changelog-summary-v153.pdf`) is on the same
  page and is the cheap first read.

**Why it is not a 2b blocker:** 2b builds to the pinned versions, and `docs/CONTRACT.md` is
required to state what changing a pin costs. That is precisely the mechanism that makes this a
later, bounded item rather than a reason to reopen the contract now.

**Sequencing note:** should be answered **before Milestone 1 exits**, alongside `SPEC.md` **O-4**.

---

## B-2 · ~~U20 has no in-house answer~~ — ✅ **CLOSED by S-2, 2026-09-02**

**Raised:** 2026-09-02, during P-1 verification. **Affects 2b, does not block it.**

`PLAN.md` §5 expected S-2 to close **U20** (how a negative amount is represented in the signed
string) by reading a correction transaction out of the sample export. The sample contains **no
negative amount** — all nine `amntTp` values are `C`. See `tools/authority/README.md` §Correction 2.

If S-2 also fails to settle U20 from `technical-description-v153.pdf` and the signature guideline,
**U20 joins U19 + U16 in P-3's email** to `digital.salg@sktst.dk`. That would make P-3 — currently
"blocks nothing" — a **blocker on U-4's correction path**. Flagged now so the escalation is cheap
if S-2 comes back empty.


> **B-2 closed.** S-2 answered U20 from the technical description and signature guideline rather
> than the sample: **P-D7 confirmed** — amounts stay positive, sign carried by `amntTp`. U20 does
> **not** go into P-3's email. **U10 does**, and that is now tracked in `PLAN.md` §3 P-3 rather
> than here, because it changed a pre-build item's blocking status instead of being new scope.
>
> S-2 did leave a consequence for U-4 that is *not* backlog and *is* in scope: the authority
> applies `abs()` before the `amntTp` sign, so a leading `-` is silently swallowed and the XSD
> won't catch it. Recorded at `PLAN.md` §2 P-D7.
