# SPEC — Compliance confirmation pass (roadmap item 2a)

**Level 2 · Roadmap item 2a · Gates item 2b.** Owner: product-owner.
**Written:** 2026-08-16 · **Status:** ⏳ awaiting human approval
**Inputs:** `.planning/danish-compliance-research/RESEARCH.md` (§9 verdict, §10 unknowns, §12 sources)
· `FIELD-CONTRACT.md` §G · `PROJECT.md` §5 C1/C3/C5/C7, §6 R1/R2 · `docs/ARCHITECTURE.md`
**Output of this phase:** this file.
**Next phase:** `/research` → `.planning/compliance-confirmation-pass/CONFIRMATIONS.md`
(+ an in-place revision of `FIELD-CONTRACT.md`)

> **This item produces confirmations, not code.** Its pipeline is `/spec → /research → /checkpoint`.
> There is no `/plan` and no `/build` for item 2a. The `/research` human gate *is* the exit gate —
> and it is the gate that unblocks item 2b's schema freeze.

---

## 1. Problem, and why now

Item 1 answered *what Danish rules oblige the event schema to carry*, and its headline finding
changed the design: append-only alone does **not** satisfy tamper-evidence — momsbekendtgørelsen
§ 64 mandates a signed, chained transaction record per (CVR, cash register).

But item 1 was run in a container whose egress proxy blocked every authority and law-mirror domain,
so **nothing in `RESEARCH.md` was read from its source**. Everything arrived through a server-side
search channel returning page summaries. Item 1's approved verdict was therefore explicitly *"these
specific unknowns must resolve first"* — and `RESEARCH.md` §13 records that approving the research
was **not** authorisation to freeze the schema.

**Re-verified in this session (2026-08-16):** egress is still blocked. `curl` gets `403` on the
`CONNECT` tunnel (the agent proxy reports `connect_rejected … gateway answered 403 to CONNECT`) for
`skat.dk`, `info.skat.dk`, `www.retsinformation.dk` and `www.elov.dk`; the `WebFetch` channel
returns `EGRESS_BLOCKED` for the same hosts. **Both channels, same result as item 1.**

Item 2 has therefore been **split**: this pass (2a) closes the four blockers, and the event core
(2b) is spec'd and built afterwards, against confirmed text. The split exists so that the one table
in this system that is append-only by design — the event log — is frozen against read provisions
rather than summarised ones. That is the whole purpose of R1, and it is cheaper to honour now than
to migrate later.

## 2. Acceptance criteria

Verifiable against `CONFIRMATIONS.md` and the revised `FIELD-CONTRACT.md` alone, by someone who did
not run the pass.

1. **U0 closed — sources actually opened.** Every source in `RESEARCH.md` §12 is recorded with the
   URL, the **date read**, and **how it was obtained** (allowlisted agent session / human-supplied
   copy / other). Any source that remained unreachable is named individually with the reason — a
   blanket caveat is not acceptable a second time.
2. **U1 closed — momsbekendtgørelsen § 64 enumerated.** The provision's requirements are listed
   **item by item from the provision's own text**, not in outline. The widely-cited "15
   requirements" are either enumerated or shown not to exist as such.
3. **Every §A journal row reconciled** against that enumeration, each marked **confirmed** /
   **corrected** (with the correction) / **withdrawn** — and any obligation § 64 requires that §A
   currently **misses** is added as a new row.
4. **U3 closed — SAF-T element list, at a pinned version.** The Danish SAF-T Cash Register element
   names, cardinality and types are recorded at an explicitly pinned version (v1.3.0 unless the pass
   justifies otherwise), to the depth needed to build item 2b's field→SAF-T mapping table (§4,
   decision D2). `E-09` is resolved or explicitly still-open.
5. **U4 closed — the correction question answered.** Whether a mandated transaction-type code exists
   for void/return/correction, **and** whether a correction must carry an explicit reference to the
   original transaction number. `C-05` is resolved to *required* / *not required* / *still
   unresolved*. **This decides a column** — the answer must be unambiguous.
6. **Signature mechanics confirmed to implementable depth** — enough to write the milestone-1
   dev-key signer (§4, decision D1) so a later OCES driver slots into the *same* chain:
   the algorithm, **exactly which bytes are covered** by the signature and in what canonical form,
   how the previous signature is incorporated, how the **first transaction in a register** seeds the
   chain, and the encoding of the stored signature.
7. **Retention wording confirmed** — the "printable in clear text without processing, calculation or
   adjustment" requirement (`T-03`) is quoted from its source, since decision D3 rests on it.
8. **`FIELD-CONTRACT.md` is revised in place**, not superseded: every row's **Conf.** grade
   re-graded against what was actually read, the §0 global caveat lifted or narrowed to named rows,
   and the §G checklist ticked or explained.
9. **A delta report** lists every point where a confirmed source **differs from** item 1's
   provisional finding, each marked **schema-affecting** or not. An empty delta is a legitimate
   result here — but it must be stated, not implied by silence.
10. **Remaining unknowns listed** with blocking status. U2, U5, U6, U7 and U8 are expected to remain
    open and are **not** blockers (§3) — but any *new* unknown surfaced by reading is recorded with
    its cost and whether it blocks 2b.
11. **A verdict on item 2b is written**: either "the event contract may freeze on these
    confirmations" or "these specific points remain open." Item 2b is not spec'd until this line
    exists and the human has approved it.
12. **No code.** No schema, no migration, no stub, no package scaffolding.

## 3. Out of scope

- **Any code**, and **item 2b's design**. This pass confirms obligations; it does not choose tables,
  types or module boundaries. Research that starts proposing a schema has left its lane.
- **Re-running item 1's spike.** This is a verification pass on ~20 **named** documents
  (`RESEARCH.md` §12), not a new search. Findings already graded **A** need confirming, not
  rediscovering.
- **U2** (exact branchekoder / turnover basis) — affects *whether a given café* is bound, not what
  the schema holds.
- **U5** (1-year `kassestrimmel` retention) — default to 5 years; the failure mode is asymmetric.
- **U6** (certificate custody for a multi-tenant cloud POS) — a genuine architectural fork, already
  sequenced as **roadmap item 9**. Decision D1 is deliberately designed so 2b does not wait on it.
- **U7** (offline signature chaining) and **U8** (§ 55 d integration duty) — real, tracked in
  `ARCHITECTURE.md` questions 5–7, neither blocking this schema.
- **Legal advice.** Engineering input with citations, per item 1's SPEC §3. Not a compliance ruling.

## 4. Decisions carried into item 2b

The human delegated three item-2b scoping calls to the agent team at this spec's gate
(2026-08-16). They are recorded here because each one **sets a confirmation target above**, and they
are **ratifiable — not settled — at item 2b's own spec gate**.

| | Decision | Rationale | Sets |
|---|---|---|---|
| **D1** | **Signing port + dev key.** 2b builds the real chain mechanics — signature, previous-signature, per-register consecutive number, finalisation ordering — behind a signing port, with a self-signed RSA-SHA512-3072 dev key as the milestone-1 driver. A real OCES certificate arrives as a second driver once item 9 answers U6. | Mirrors the payment-port pattern C2 already establishes. It builds the part carrying actual risk (X-03's serialised finalisation, chain ordering) and defers only the certificate's *provenance*, which we cannot resolve. Full OCES now would block 2b on an external CA **and** on an unresolved multi-tenant custody fork; columns-only would leave the riskiest mechanics unproven. | criterion 6 |
| **D2** | **SAF-T sufficiency proof, not the writer.** 2b must prove the journal can emit every SAF-T-required datum — a field→SAF-T mapping table over `company → location → cash register → cash transaction`, with a pending/failing test per unmapped element — but the XML writer and schema validation ship as their own later item. | Keeps 2b bounded while making under-building *visible*, which is exactly R1's purpose. A full export is hard-blocked on U3; dropping SAF-T entirely is the precise failure mode R1 exists to catch (`E-08`: the commercial bookkeeper export does **not** discharge the statutory one). | criterion 4 |
| **D3** | **Persist the rendered receipt.** 2b stores the rendered receipt document alongside the events — deterministic, and covered by the transaction signature — rather than relying solely on recomputation. | `T-03` requires material printable in clear text **without processing, calculation or adjustment**; a receipt existing only as a recomputable projection is arguably not that, and `T-05` asks item 2 to decide explicitly. It also makes `PROJECT.md` §7 criterion 2 directly demonstrable. Cost is storage plus a rendering-determinism test — both cheap, and the failure mode is asymmetric. | criterion 7 |

**D1–D3 do not widen this pass.** Each adds a confirmation target already implied by
`FIELD-CONTRACT.md`; none requires a new source beyond `RESEARCH.md` §12.

## 5. Dependencies and integration risks

| | |
|---|---|
| **Depends on** | Item 1 (done 2026-08-16). No code exists. |
| **Blocks** | Item 2b, and through it every item below it in Milestone 1. |
| **⚠️ Risk — this environment cannot do the work *as currently configured*** | Egress is verified blocked in-session (§1), but the cause is now diagnosed and the fix is a **two-minute environment setting**, not a support request: the `Default` environment sits at network access **Trusted**, whose curated allowlist never included the Danish authority domains. **§6 has the exact procedure.** Until it is applied, this pass cannot run in an agent session — and **it must run in a session started *after* the change**, since a running session keeps the network it started with. |
| **Risk — sources still don't settle U3/U4** | Then the human chooses at this pass's gate: freeze 2b on *shape not names* (the defensible call `RESEARCH.md` §9 offers), or add the correction reference column defensively. Either is recoverable; the un-recoverable path is freezing while believing the question is closed. |
| **Risk — a confirmation contradicts item 1** | 2b's shape changes again before anything is built. That is this pass **working**, not failing, and criterion 9 exists to surface it. |
| **Risk — scope creep into design** | The pass has a schema-shaped question in front of it (U4 decides a column) and will be tempted to answer it as a design. It records the *obligation*; 2b designs. |
| **Risk — the pass is skipped as "just re-reading"** | It is cheap (an afternoon with reachable sources) and therefore easy to wave through. The reason it is a roadmap item rather than a checklist line is that item 1 already proved the summaries were wrong about something load-bearing. |

## 6. Open questions

**For the human at this spec's gate — the load-bearing one: how is egress opened?**

**Diagnosed 2026-08-16, and it is a two-minute configuration change — not a support ticket.**
Item 1 inferred a "blanket egress policy"; that was wrong. `api.github.com`, `pypi.org` and
`registry.npmjs.org` all return `200` from this container while `skat.dk` and `example.com` fail.
This session runs in the **`Default` cloud environment** (`env_01QjTfcgeJ3PXPbfz9Hz5ppx`,
Anthropic-hosted) at network access level **Trusted**, which permits *only* an Anthropic-curated
allowlist of package registries, GitHub and cloud SDKs. The Danish authority domains were never
denied by policy — they were simply never on the list. **The fix is additive.**

**The change (owner: the human — it cannot be made from inside a session):**

1. At [claude.ai/code](https://claude.ai/code), select the **cloud icon showing the environment
   name**, in the row above the message box. *(There is no settings page or direct URL for this
   selector.)*
2. Hover the **Default** environment → select the **settings gear** on the right.
3. Set **Network access** to **Custom**.
4. In **Allowed domains**, one per line — a leading `*.` matches every subdomain:

   ```
   skat.dk
   *.skat.dk
   retsinformation.dk
   *.retsinformation.dk
   erhvervsstyrelsen.dk
   *.erhvervsstyrelsen.dk
   danskelove.dk
   *.danskelove.dk
   elov.dk
   *.elov.dk
   tax.dk
   *.tax.dk
   eur-lex.europa.eu
   ```

   `*.skat.dk` covers `info.skat.dk` (Den juridiske vejledning); the SAF-T and signature PDFs are
   served from `skat.dk/media/…`. `eur-lex.europa.eu` is for the eIDAS regulation behind `J-12`.
5. **Check "Also include default list of common package managers."** Unchecked, the list becomes
   exhaustive and npm/PyPI/toolchain access disappears.

**Two caveats that decide sequencing:**

- **The change affects new sessions only** — a running session keeps the network it started with.
  So 2a's `/research` must run in a **fresh session started after the change**. This costs nothing:
  `/research` wants a fresh window regardless.
- **Prefer `Custom` over `Full`.** `Full` (any domain) also works and is one click, but `Custom`
  keeps the environment tight and documents *why* these specific hosts are reachable — which, for a
  compliance-evidence trail, is worth more than the convenience.

**This also unblocks roadmap item 9** (vendor & registration regime), which reads the same sources
and would otherwise hit the identical wall.

**If the change cannot be made** — an organization policy prevents it, say — the fallback is
unchanged: a human opens the `RESEARCH.md` §12 URLs and supplies the documents. Slower, and
criterion 1 then records "human-supplied copy" as the retrieval method.

**Resolved at this spec's gate:**

| Question | Decision |
|---|---|
| Split item 2, or gate it in place? | **Split into 2a + 2b** (human, 2026-08-16). 2b is spec'd only after this pass lands. |
| How much signing does 2b build? | **D1** — signing port + dev key (delegated to the agent team). |
| Is SAF-T export in 2b? | **D2** — sufficiency proof, not the writer (delegated). |
| Persist the rendered receipt? | **D3** — yes, persisted and signed (delegated). |

**Deliberately carried, not blocking:** U2, U5, U6 (→ item 9), U7, U8.

## 7. Exit gate (Definition of Ready → `/research`)

- [ ] Human approves this spec
- [ ] Acceptance criteria are testable and observable in `CONFIRMATIONS.md`
- [ ] Out of scope stated
- [ ] Dependencies and integration risks named
- [ ] **§6's egress question answered** — this pass cannot start without it

---

## Sign-off

| Gate | Owner | Status |
|------|-------|--------|
| Spec approved, criteria testable | human | ☐ pending |
| Egress route for the pass decided (§6) | human | ☐ pending |

**What approval will bind.** The four blockers (U0, U1, U3, U4) are this pass's whole job, and
item 2b does not open until criterion 11's verdict is written and approved. **D1–D3 are the agent
team's calls carried into 2b's spec** — they may be challenged there, but they are not re-opened
inside this pass.
