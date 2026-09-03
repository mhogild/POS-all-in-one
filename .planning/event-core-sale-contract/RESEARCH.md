# RESEARCH — Item 2b · Event core & sale contract

**Level 2 artifact · roadmap item 2b · phase `/research`.** Owner: orchestrator (Explore delegation).
**Written:** 2026-09-02 · **Status:** ⏳ awaiting human review
**Input:** `.planning/event-core-sale-contract/SPEC.md` (⚠️ see §0) · the codebase (there is none) ·
`FIELD-CONTRACT.md` (27 rows) · `CONFIRMATIONS.md` · `FINDINGS.md` · `docs/ARCHITECTURE.md` · `PROJECT.md`
**Output consumed by:** `/agent-team:plan` — this document plus `SPEC.md` are its only two inputs.

> **What this document is.** Facts the plan may rest on, and the places where it may not.
> It does not choose tables, types, module boundaries or a stack — that stays `/plan`'s call.
> Where it recommends, the recommendation is labelled as one and carries its trade-off.

---

## 0. ⚠️ Two things the human must see before this is read as finished

**1. `SPEC.md` is not approved.** Its own §7 leaves *"Spec approved — human"* unticked, and its closing
line says: *"An unapproved spec does not proceed to `/agent-team:research`."* This project records
approvals as their own commit (`c16407c` item 1, `7099d05` item 2a); **no such commit exists for 2b** —
the spec arrived in `5a20e11 wip: auto-save`. This research was run anyway because it was explicitly
requested and because it is read-only and cheap to discard. **Nothing here should be treated as
carrying the spec through its gate.** If the spec changes at approval, re-check §3 and §4 below —
they are the two sections whose conclusions are load-bearing on its exact wording.

**2. There is no code, and no stack.** `docs/ARCHITECTURE.md`'s stack table is headed
*"Candidate stack — proposed, not decided"* (TypeScript/React PWA · Node API · Postgres), with
*"Stack is tech-lead's call at the first `/plan`."* Item 2b will therefore be **the first commit of
application code in this repository** — it lands the toolchain, the migration mechanism, the test
runner and CI at the same time as it lands the event core. That is a materially bigger unit than
"the event core," and `/plan` should size it as such.

---

## 1. The one architectural finding that decides the rest

`PROJECT.md` C3 and `SPEC.md` AC-5 look like they contradict each other, and the plan will stall here
if the contradiction is not dissolved first.

- **C3 / AC-2:** *"no server-generated autoincrement is load-bearing in business logic"*; every event
  carries a **client-generated identifier**.
- **AC-5:** a **consecutive number, unique per CVR, with no gaps, spanning registers**, generated
  *"deterministically without a global database sequence."*

They are reconcilable, but only by recognising that **three different identifiers are in play, and the
record has been treating them as one**:

| Identifier | Who mints it | When | Load-bearing on | SAF-T element |
|---|---|---|---|---|
| **Event id** | the **client**, before the request | at user action | idempotent replay, dedup, offline (C3) | *none — internal* |
| **`transID`** | the client (may be the same value) | at user action | internal transaction identity | `transID`, `IdentificationString36` |
| **`nr`** | the **server**, per CVR | **at finalisation, before signing** | the statute (§ 64 nr. 2 litra b) | `nr`, `IdentificationString36` |

**The reconciliation:** C3 forbids a server-side autoincrement from being *load-bearing in business
logic*. `nr` is not business logic — it is a **statutory attribute recorded onto the event**, allocated
once at finalisation and thereafter immutable data. Replay must **read `nr` from the event**, never
re-allocate it; if replay re-derived `nr`, AC-2's byte-identical projections would fail the moment two
registers interleaved. Event identity stays client-generated; the statutory number is payload.

> **A canonical UUID string is exactly 36 characters** — `IdentificationString36` fits `transID`
> without truncation. That is a convenient fit worth using deliberately rather than rediscovering.

**Recommendation for `/plan`:** state this three-identifier split explicitly in the frozen contract.
It is the single most likely thing for a coder to collapse, and collapsing it breaks either AC-2 or AC-5.

---

## 2. The consecutive number — options, and why most of them are already closed

AC-5 asks for gap-free, per-CVR, register-spanning, and *"without a global database sequence."*
Reading the constraint stack carefully closes the option space almost entirely:

**Closing constraint A — the number is inside the signed string.** AC-8's canonical form is
`previous_signature;nr;transID;…`. So `nr` must exist **before** the signature, and J-10 requires
signing **at finalisation, never batched**. **Any scheme that assigns numbers later — batch numbering,
a reconciliation pass, an eventual-consistency merge — is therefore impossible, not merely undesirable.**

**Closing constraint B — gap-free across registers under one CVR** requires a single serialisation
point per CVR at finalisation time. Per-register block pre-allocation (the obvious offline-friendly
design) produces gaps whenever a block is partly consumed.

| Option | Verdict | Trade-off |
|---|---|---|
| Postgres `SEQUENCE` / `IDENTITY` | ❌ **excluded** | Non-transactional by design — **rolls forward on rollback, leaving gaps**. This is very likely the actual reason AC-5 says "without a global database sequence," and it is a correctness reason, not a stylistic one. |
| **Transactional counter row per company** (`UPDATE … RETURNING`, ~~or a per-CVR advisory lock,~~ inside the finalisation transaction) | ✅ **recommended** | Gap-free *because* it rolls back with the transaction. Serialises finalisation per CVR — a stricter constraint than X-03's per-register serialisation, but at café volumes (a busy day is ~10³ transactions) it is not a throughput concern. Not an autoincrement; see §1. ⚠️ **CORRECTED 2026-09-03 (U-3 build):** the advisory-lock variant is **forbidden**, not merely an alternative. `pg_advisory_xact_lock` is correct on rollback, so this row was not wrong about *correctness* — it was wrong about **portability**. PLAN P-D2 runs the same SQL on PGlite and real Postgres, and PGlite has no advisory locks; PLAN P-D6 and §6 U-3's Must-not forbid them outright. Struck through here because a future reader taking this row at face value would "restore" the forbidden thing. |
| Deferred/batch numbering, Lamport or hybrid-logical-clock ordering | ❌ **excluded** | Killed by constraint A — the number must precede the signature. |
| Per-register block pre-allocation | ❌ **excluded under AC-5 as written** | Killed by constraint B. **But see §7 U19 — this is the option that would make Milestone 3 tractable, and the constraint that kills it is the least-sourced claim in the record.** |

**Consequence to accept honestly:** the recommended option means **finalisation cannot happen offline**
for a CVR with more than one register, because the number cannot be allocated without observing the
series. This is U7 restated at implementation depth. 2b is not asked to solve it; the plan should
ensure the allocator sits behind a **port**, so Milestone 3 replaces the strategy rather than the schema.

---

## 3. Signing — verified empirically, not just read

The double-hash construction is the item's highest-risk detail (`ARCHITECTURE.md` open question 8;
`CONFIRMATIONS.md` U11). **I ran it rather than trusting the reading.**

**Spike performed** (throwaway, in scratchpad, no production files touched): generated an RSA-3072
keypair, signed the canonical form under three competing interpretations in **Node 20**, and compared
byte-for-byte against **Skattestyrelsen's own Python reference snippet** (S-08 §2.4.7) executed against
the same key.

Canonical test vector used:
`0;1;a1b2c3;11001;2026-09-02;14:23:05;EMP01;125.00;100.00;REG01;12345678`

| Result | Finding |
|---|---|
| Node `sign('sha512', sha512_raw_digest, RSA_PKCS1_PADDING)` **== authority Python snippet** | ✅ **byte-identical.** The mandated construction is reproducible on the candidate stack with the standard library only — no third-party crypto dependency. **D1's feasibility on Node is now evidence, not assumption.** |
| The **hex-string** misreading (inner digest as 128 ASCII hex chars) | ❌ different signature. The authority snippet uses `.digest()` — **raw 64 bytes**, not `.hexdigest()`. This is the trap; it is silent, and both variants "work" locally. |
| The **textbook single-hash** signature | ❌ different signature. ~~and **actively rejected** when verified the way the authority verifies. That failure mode is at least loud once the script is run.~~ ⚠️ **CORRECTED 2026-09-03 (D-16), and this is the dangerous half:** both authority scripts try a *list* of padding × message-form combinations and therefore **ACCEPT** the single-hash variant (reported as `type was: encoded`). Only the **hex misread** is actually rejected. SPIKE.md §1 found this and U-2 re-proved it from the vendored code. So this failure mode is **silent**, not loud, and passing the authority scripts is **necessary but not sufficient** — only byte-equality against `tests/fixtures/authority-vectors.json` identifies which member of the accepted set we produced. Do not "fix" the test that asserts the variant is accepted; it is asserting the authority's real behaviour on purpose. |
| Signature size | 384 bytes → **512 base64 characters**, comfortably inside `signature`'s `String999`. |

**What this does and does not settle.** It settles that the *construction* is reproducible and that the
raw-bytes reading is the right one. It does **not** settle AC-7 — that requires the authority's actual
**validation script v1.0.9 (12/06/2026)** and the **krypterings-verifikationsscript** against their sample
`saf-t.zip`. See §5 R-1: those assets are not in this repository.

**Two errata in the authority's own materials, both confirmed in the record and both worth a code comment:**
- The **C sample (S-08 §2.4.8) is erroneous** — it omits the `;` between the previous signature and the
  rest. The **Python sample and the §4.2 format string agree with each other** and govern.
- **Padding:** PKCS#1 v1.5 is recommended (*"has proven to work more consistently"*); PSS is accepted.
  Use v1.5 — the spike used it and it matches the reference.

---

## 4. Byte-level traps in the canonical form

Every one of these changes the signed bytes, and therefore breaks AC-7/AC-8 silently rather than loudly.

1. **DST is a real hazard, once a year.** J-22 requires the clock on **Danish time**; the signed string
   carries `transDate` `YYYY-MM-DD` + `transTime` `hh:mm:ss` with **no offset**. During the October
   fallback, two transactions an hour apart render **the same local wall-clock string**.
   → **Recommendation:** store the UTC instant as the event's truth, render `Europe/Copenhagen` local
   for the signed string, and — critically — **never order by timestamp**. S-08 §2.2 requires export in
   **chain order** anyway; a naive `ORDER BY transDate, transTime` export is wrong for one hour per year.
2. **Negative amounts are genuinely unspecified.** The record confirms `amntTp` carries `D`/`C`
   (decrease/increase) but **does not say whether a refund's `transAmntIn` is negative, or positive with
   `amntTp = D`**. This decides the signed bytes of **every correction**, so it bears directly on AC-8
   and AC-13. → **New unknown, see §7 U20.** Cheap to close from the sample `saf-t.zip`.
3. **Amounts:** exactly two decimals, `.` separator, no thousand separators, `"0.00"` where there is no
   amount, never empty. C7's integer-minor-units store formats *to* this at the boundary. Note the rule
   assumes a 2-decimal currency — fine for DKK, a latent assumption if C1 ever widens.
4. **`companyIdent`** is the café's **8-digit CVR**, `String100`, no surrounding spaces — and it is
   **not** the certificate subject (AC-10). The certificate identifies *us*.
5. **Byte-identity with the export is the stated most-common failure** (S-08 §4.2): every signed value
   must be byte-identical to the value later written into the SAF-T XML. → **Recommendation:** one
   formatter module, used by both the signer and (later) the writer. Not two implementations that agree today.

---

## 5. Integration risks — each needs retiring before or inside build

| # | Risk | Why it bites | What retires it |
|---|---|---|---|
| **R-1** | **AC-7's verification assets are not in this repo.** The validation script v1.0.9, the krypterings-verifikationsscript and the sample `saf-t.zip` live on a Skattestyrelsen domain that `CLAUDE.md` records as **blocked from cloud sessions**. `git ls-files` shows only `.md` files, `.gitignore` and `.claude/settings.json`. | AC-7 is one of the verifier's **two headline smoke tests**. It cannot run — locally or in CI — until these are on disk. CI is likely blocked from those domains too, so downloading at test time is not a fix. | **Fetch in a local session and vendor them into the repo** (with a recorded URL + read date, per this project's convention) **before build starts.** This is the single highest-value pre-build action. |
| **R-2** | **The validation scripts are Python; the candidate app stack is TypeScript.** | AC-7 makes a Python toolchain a **build-time dependency of a Node project**, in dev and in CI. That is a plan decision, not a detail. | `/plan` names it explicitly: Python in the CI image, and the script invoked as an acceptance test. Python 3.12.10 + `cryptography` 45.0.5 are present on this machine. |
| **R-3** | **The dev key cannot be committed and cannot be read by agents.** `.gitignore` excludes `*.pem`/`*.key`; `.claude/settings.json` **denies** `Read(**/*.pem)` and `Read(**/*.key)`. | AC-9 needs **two tenants with two different keys**. A coder agent that tries to read a key fixture will be blocked by policy, and committing one would be wrong anyway. | **Generate keys in test setup, in memory** (Node does RSA-3072 keygen in ~1–2 s — acceptable once per suite, not per test), or inject via env var. Never a fixture file. |
| **R-4** | **No Docker, no `psql` on this machine.** Verified: `docker`, `psql`, `pnpm`, `dotnet` all absent. | AC-2 — *"replay into an **empty store**"* — needs a disposable database per run. Testcontainers needs Docker. | `/plan` picks one and says so: embedded Postgres (PGlite), a locally installed Postgres with per-run schemas, or a hosted dev instance. Do not assume Docker. |
| **R-5** | **Node 20.10.0 is past end-of-life** (Node 20 EOL April 2026; today is 2026-09-02). | This is the first commit of a product carrying **5-year statutory retention**. Starting it on an EOL runtime is a needless liability. | Pin **Node 22 LTS or 24** in `.nvmrc`/`engines` at the first commit. The spike's result is stable across these — it uses only long-standing `node:crypto` API. |
| **R-6** | **`certificateData` is a mandatory per-transaction SAF-T element** carrying the full PEM X.509 certificate. | Read naively, that is ~1.5–2 KB of identical PEM stored on **every transaction row**, for **5 years**. It also fights AC-11, which needs chain segments and key versions to be first-class. | **Recommendation:** model a `signing_key` entity keyed by `keyVersion`, holding the PEM once; the transaction stores `keyVersion` (+ signature + previous signature) and the **export materialises `certificateData` from it**. This satisfies AC-11's "chain segments representable" as a by-product rather than as extra work. |

---

## 6. The 27 obligations — how they land (input to AC-12's row-by-row table)

`/plan` owns the actual table; this is the shape it falls into, so the plan does not start from 27 unsorted rows.

- **Entities that must exist from the first migration** — `company` (CVR), `location`/store, `cash_register`
  (`registerID` **and** the statutory system serial number — J-06 is **two distinct IDs**, easily collapsed),
  `employee` (`empID`), `signing_key` (`keyVersion`). The `company → location → cash_register → transaction`
  nesting is not a guess: it is the mandated SAF-T export shape (E-04), which independently confirms C5.
- **Event types, not fields** — X-report (J-20), Z-report (J-19, logged *before* the counter reset),
  clock/system-time adjustment (J-22), training/test registration (J-17, `trainingID` mandatory),
  correction and void (C-01…C-03), and **abandoned/discontinued sales** (J-01 + J-05 — the journal records
  *actions*, not just completed sales; this is the row most likely to be missed).
- **Fields on the transaction** — the 11 signed Table-1 fields, plus the 16 mandatory `cashtransaction`
  elements: `nr`, `transID`, `transType`, `transAmntIn`, `transAmntEx`, `amntTp`, `empID`, `transDate`,
  `transTime`, `ctLine`, `payment`, `signature`, `keyVersion`, `certificateData`, `voidTransaction`,
  `trainingID`. Payment method from the SAF-T **12001–12999** domain (J-18); per-tender totals (J-21);
  per-seller separation (J-25); two timestamps (J-05), of which only completion is signed.
- **Capabilities deferred with a roadmap item** — printer attachment (J-23 → item 12), cash drawer/float
  breakdown (J-26 → item 12), the per-tender *report surface* (J-21 → item 7).
- **Deployment constraints, not columns** — J-27/X-07: third-party-hosted journals get **no relaxation**;
  a multi-tenant cloud POS *is* the third-party case. J-14 stk. 3's *"not connectable to"* prohibition and
  T-02's IT-security duty reach **infrastructure** — the spec's own residue O-4.
- **Correction semantics** (AC-13) — a correction is a **further signed, chained, numbered transaction**;
  the original stays in the journal and in the chain; full cancellation must be distinguishable from
  partial refund (the VAT consequence differs — momsloven § 27 stk. 5 vs. the 1-year partial-refund
  practice). `transType` domain includes `11009` Correction, `11013` Return products, `11006` Return
  payment, `11016`/`11017` sale-and-return. The **reference to the original transaction is a product
  decision** (spec §2 C-05) — SAF-T requires it at no published version through v1.5.3.

**Provenance note worth carrying:** item 1's `RESEARCH.md` still lists U1/U3/U4 as *blocking the schema
freeze*. **They are closed** — item 2a's `CONFIRMATIONS.md` closed all three by opening the primary
sources directly, which is what grew §A from 17 rows to 27. A reader — or a subagent — given item 1
without item 2a will report stale blockers; one did during this phase. `CONFIRMATIONS.md` supersedes
`RESEARCH.md` wherever they disagree.

---

## 7. New unknowns this research opened

Neither blocks the plan. Both are cheap, and one has unusually high option value.

| ID | Question | Why it matters | Cost to close |
|---|---|---|---|
| **U19** | **Does *"fortløbende"* (§ 64 nr. 2 litra b) prohibit *gaps*, or only require the series to increase?** `SPEC.md` AC-5 asserts *"with no gaps"* — **but no source in this project's record states it.** `CONFIRMATIONS.md` is silent on gaps; the statute says only *fortløbende … unikt for den erhvervsdrivende (pr. cvr-nummer)*. | This is the **single constraint that kills per-register block pre-allocation** (§2) — the design that would make **Milestone 3's offline numbering (U7) tractable**. If gaps are permissible, U7 gets dramatically cheaper. If not, offline finalisation needs a fundamentally different answer. **The most valuable open question in the item, and it currently rests on an unsourced assertion.** | One email to `digital.salg@sktst.dk` — **bundle it with U16**, which goes to the same place. |
| **U20** | **How is a negative amount represented inside the signed string?** Negative `transAmntIn`/`transAmntEx`, or positive amounts with `amntTp = D`? | Decides the **signed bytes of every correction** → bears on AC-8 and AC-13. Getting it wrong means every refund in five years of history fails the authority's script. | Inspect the authority's sample `saf-t.zip` — **already required by R-1**, so it costs nothing extra. |

**Carried unchanged from the spec, restated where this research sharpened them:** **U16** (chain across
certificate rotation — AC-11 only requires the schema not foreclose it; §5 R-6's `signing_key` entity is
the cheap way to satisfy that) · **U7** (offline chaining — now understood as primarily a *numbering*
problem, not a *chaining* problem, per §2) · **U14** (citation hygiene — cite the provision and the read
date, not "BEK 1435/2023 § 64" as the consolidated text) · **U15** (bogføringsloven § 19 — travels to GA).

---

## 8. What I did not verify

Named so the plan does not mistake absence for confirmation.

- **The authority's validation scripts were not run** — the assets are not in the repo (§5 R-1). The spike
  proves Node reproduces the *documented* construction; it does not prove the *script* accepts it. **AC-7
  remains genuinely open**, and is correctly the verifier's headline test.
- **No authority source was re-opened.** This research rests on items 1, 2a and 9. The Danish domains are
  recorded as blocked from cloud sessions, and re-reading them was not this phase's job.
- **`ctLine`'s own field list** is not enumerated anywhere in this project's record — only that `ctLine` is
  a mandatory `cashtransaction` child. AC-14 requires covering it; **`/plan` will need it from the pinned
  v1.5.3 technical description**, which arrives with R-1's assets.
- **U10 stands** (`CONFIRMATIONS.md` §10): the mid-range event codes `13003`–`13025` are unreliable in the
  code-list PDF due to column misalignment. **Do not hard-code event-code integers** for X/Z-report and
  clock-adjustment events until they are read against the XSD in `saf-t.zip`. → another R-1 dependency.
- **Item 9's human review gate is still open**, as `ROADMAP.md` records. It does not block 2b; it blocks
  treating U15 as settled.

---

## 9. Recommendations to `/plan`, in priority order

1. **Retire R-1 first.** Vendor the validation scripts and the sample `saf-t.zip` before the first build
   unit. Four separate items above (AC-7, U20, `ctLine`, U10) are all waiting on that one action.
2. **Freeze the three-identifier split** (§1) in the contract, in writing. It is the most likely collapse.
3. **Put the number allocator behind a port**, like the signer. Milestone 3 will replace the strategy.
4. **One formatter, shared by signer and future writer** (§4.5).
5. **Model `signing_key` as an entity** (§5 R-6) — it discharges AC-11 as a by-product.
6. **Size 2b honestly:** it lands the toolchain, migrations, test harness and CI as well as the core (§0.2).
7. **Send one email** covering U19 + U16 to `digital.salg@sktst.dk` (Mon/Wed 10–12, Thu 14–16). U19's answer
   changes what Milestone 3 costs, so asking early is worth more than asking accurately later.

---

## Sign-off

| Gate | Owner | Status |
|---|---|---|
| Affected files / existing patterns identified | orchestrator | ✅ n/a with reason — greenfield, no code (§0.2) |
| Root cause / data flow understood | orchestrator | ✅ §1, §2 |
| Integration risks named, spikes identified | orchestrator | ✅ §5 — R-1 is the blocking one |
| Options presented with trade-offs | orchestrator | ✅ §2, §5, §9 |
| **Research reviewed** | **human** | ✅ **reviewed 2026-09-02** — accepted in full; §1–§5 stand |
| **⚠️ Upstream: `SPEC.md` approved** | **human** | ✅ **approved 2026-09-02** (`455d5fc`) |
