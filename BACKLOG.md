# BACKLOG

Scope raised mid-flight that is **not** folded into the current item. Each entry keeps its open
design questions so it can be specced later without re-deriving them. Per `/agent-team:build`
§Scope discipline: capture, confirm the ambiguous semantics with the human, keep building the
originally scoped unit.

---

## B-1 · Re-pin to technical description **v2.0** (18/08/2026)?

> **Status 2026-09-30 (item-2b checkpoint): closed for 2b's impact, OPEN for the re-pin.**
> v2.0 was read in full on 2026-09-15 (`.planning/event-core-sale-contract/B1-V20-DELTA.md`): **no
> field-level change for anything 2b froze** — the eleven signed fields, the construction, chaining,
> per-CVR numbering, `ctLine`, the 16 mandatory elements, code list v1.3.0 and XSD v1.0.4 are all
> unchanged (**D-90**). The text below ("not read") is historical.
> **The re-pin itself is deferred (D-112):** v2.0 states no effective date, and deciding which version
> is *in force* is an ESCALATION **S-5** question. It waits for a date from Skattestyrelsen (an email
> only the human may send) or for the Danish advisor already needed for U15. v2.0's real deltas are
> carried on the ROADMAP rows they land on: **item 16** (no date fallback; empty elements excluded; a
> single export file; training sales keep `ctLine`) and **item 10** (`paymentRefID` uniqueness).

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

---

## B-3 · The public/internal module boundary is documentation-only

**Raised:** 2026-09-30, item 2b's V-8 phase review (finding h). **Not in 2b's scope. Logged: D-111.**

`docs/CONTRACT.md` declares which exports are public (`finaliseSale`, `recordCorrection`,
`RecordCorrectionInput`, `CorrectionLineInput`, `TRANS_TYPE`, …) and which are internal
(`recordTransaction`, `claimCorrectionKindIssuer`, `copenhagenRendering`, `assertVatMatchesRate`, …).
**Nothing enforces it**: there is no barrel module (`src/index.ts`) and no `package.json` `exports`
map, so any file can import an internal symbol. `recordTransaction`'s issued-kind guard (D-107 #8)
limits the damage for the one symbol where it matters most, but only at runtime.

**Open questions, for whoever picks it up:**
- A barrel plus an ESLint `no-restricted-imports` rule, or a `package.json` `exports` map (only bites
  once the core is consumed as a package — likely when item 4's client/API split lands)?
- Do tests keep deep-import access to internals (they test `copenhagenRendering` directly today)?

**Sequencing note:** worth doing **before item 4** exposes the core to a second codebase layer; it is
also the natural place to make item 5's S-1 tripwire structural (no route may import
`recordCorrection` until manager-PIN auth lands — D-107).

## B-S-U2 · review nits from the S-U2 integration (2026-10-28, low, not blocking)
- F1: document in CONTRACT §7.8 *Attribution* that a replay (I-4) with a differing `employeeId`/`empId` returns the original attribution unchanged, and add a test for it.
- ~~DONE D-442~~ F2: `src/checkout/service.ts` ~229 uses the tenant-mismatch Danish text for a missing employee; give it its own message.
- F3 (info): order-session events still accept `ctx.employeeId === null`; finalise refuses before `tender()`.

## B-K6 · review nits from the U-K6 integration (2026-10-28, low, not blocking)
- ~~DONE D-442~~ tests/core/finalise.test.ts:453 comment says "contract 1.14.0"; should be 1.19.0.
- ~~DONE D-442~~ Pin with an assertion that a real `recordCorrection` writes schema_version 2 with NULL art_group_id/ppu (CONTRACT §7.16 claim is true by construction but unpinned).
- ~~DONE D-441 (ppu only; qnt not capped)~~ src/core/events.ts ~484: `ppu` validator uses QUANTITY_TEXT without the 18-digit cap (ingress closes it for finalise; replay of a malformed hand-built event would fail at INSERT).
- S-5-shaped (advisor, with U15): `ppu` is VAT-inclusive (D-414); confirm the SAF-T export mapping before the saft lane exports it.

## B-batch-9 (review nits, 2026-10-28)
- `apps/till/server/dev-key.ts` loads a helper from `tests/`; move to a shared dev-only module.
- The 24h dev-certificate expiry is not enforced by the signer.

## B-K5b (review + verify nits, 2026-10-28)
- Re-run the 5 failing e2e cases (Tilføj overflow, 40-col receipt fit x2, double-tap focus x2) with a monospace face and the design font; the same cases fail on base.
- Focus: a human double tap after the response lands on `locked-msg` and drops focus to body; optional fix: restore focus to `next` on tap of `.final-block`. Spec's "next focused" assumes the second tap beats the response.
- `server.test.ts:44`: scoped fe80 probe instead of skipping. `server.ts:101`: explicit Content-Length validation. Comment that cached 4xx/5xx replies are replayed per Idempotency-Key. Raw parser-error replies lack Content-Type. Idempotency cache is memory-only. `apps/till/web` tests not in CI.
- D-439 refers to D-437 which is missing from DECISIONS.md.

## B-X1 (review nits, 2026-10-28)
- `src/export/xml.ts:129,297`: a `ppu` with >14 integer digits surfaces as a bare TypeError (same as `qnt`/`lineAmnt`); pre-guard as SaftExportError.
- Gate B (PYTHON_V109 v1.0.9 checker) never run for X-1: needs the Python venv.
- `basicDesc` is now never absent once any category exists (harmless; relevant when reading gap output).
- `lane/saft` commit 510f0d9 (U-O2) is not in the repo; origin/lane/saft head is 8a10fa3 — check whether U-O2 content exists under another hash before treating it as lost.

## B-batch-10 (review nits, 2026-10-28)
- Checkout: share one constant for the 18-integer-digit bound between `src/core/events.ts` (PPU_MAX_INTEGER_DIGITS) and `src/core/finalise.ts` (AMOUNT6_MAX_INTEGER_DIGITS); D-442 bundles three unrelated changes.
- Staff U-A5b must: refuse non-TTY/network use of bootstrap/recover in the CLI wrapper; a concurrent staff->manager role change is not covered by the bootstrap row lock (setters are ungated until U-A5b); FOR UPDATE serialisation and pos_app privileges argued, not run on PG17.
- Not run for batch-10: tests/db employee-credential/employee-master-data/migration-*/role-separation, other tests/core files.

## B-U-A3 (review, 2026-10-28)
- N-1 (put in the U-A5b brief): guard test that nothing under apps/ or tools/ imports signIn, verifyEmployeePin, resolveOperator, signOut (D-499 is only a comment today; boot.ts already imports the barrel).
- N-2: AUTH-DESIGN §5 lists four sign-out reasons; add `role_changed` (D-504).
- N-3: D-505..D-510 describe U-A4a/S-U2 code not in this diff and sit before D-238 in DECISIONS.md rather than at the end.
- N-4: `endSessionsForEmployee` keeps only the last revocation reason per employee.
- U-A7 must wire a `sweepOperatorSessions` timer; idle setting is memory-only; idle sign-outs queued at shutdown are lost (S-5 note).

## B-U-O1a (review nits, 2026-10-31)
- `readEventSameness` binds one parameter per event, so a batch of roughly 5,900+ events would exceed Postgres' 65,535-parameter limit; chunk it (or use `= ANY($1)`) before U-O1b / a real caller sends large batches.
