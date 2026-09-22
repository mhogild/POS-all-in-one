# Vendored authority assets — P-1

**Discharges `PLAN.md` §3 P-1**, the blocker on **S-2, U-2 and U-6** and the head of the critical
path. Retrieved **2026-09-02**, *local session, direct HTTPS* — the retrieval method item 2a's
`CONFIRMATIONS.md` §1 established for this machine. No agent proxy in the path.

> **Why an agent fetched these.** `PLAN.md` §3 originally assigned P-1 to the human because
> *"Danish authority domains are recorded as blocked from cloud sessions."* That is item 1's
> **cloud** finding and does not describe this session. Probed before fetching: `skat.dk` → 308,
> `retsinformation.dk` → 301, both sub-second. Reassigned at the plan gate (`8c02a96`).
> **The human verifies versions and checksums; that half was not reassigned.**

**Source page (all links below were read off it, not guessed):**
`https://skat.dk/erhverv/nye-krav-til-digital-salgsregistrering-for-visse-brancher-i-2024/for-leverandoerer-system-til-digital-salgsregistrering`
— read 2026-09-02.

## Inventory

| File | What it is | Version / date | URL (prefix `https://skat.dk`) | Serves |
|---|---|---|---|---|
| `ufst-xml-validation-v109.zip` | **Signature validation script** — the authority's own | **v1.0.9**, archive dated **2026-06-12** ✅ matches the plan's *12/06/2026* | `/media/ogam04iv/ufst-xml-validation-v109.zip` | **AC-7**, V-2, U-2 |
| `ufst-xml-encryptionvalidation-script.zip` | **Krypterings-verifikationsscript** | dated 2024-08-06 | `/media/vvfhyaro/ufst-xml-encryptionvalidation-script.zip` | **AC-7**, V-2, U-2 |
| `saf-t.zip` | **The XSD**, `SAF-T.xsd` (2025-12-02) — see §Correction 1: this is *not* a sample export | ⚠️ **XSD v1.0.4** — read the version out of the file, the archive name does not carry it | `/media/1njdfoqm/saf-t.zip` | **U-6 — this is the authoritative XSD** |
| `saf-t-sample-export.zip` | **The actual sample export**, one XML (2023-12-20) | — | `/media/jnrhagok/saf-t-cash-register_12345678_20240101010101_1_1.zip` | S-2's U20 attempt, `ctLine` |
| `technical-description-v153.pdf` | Technical description, Danish SAF-T for cash register data | **v1.5.3** — the pin | `/media/wwpnsxp0/technical_description_danish-saf-t-format-for-cash-register-data-v153.pdf` | §6.2 `ctLine`, U-6 |
| `signature-guideline-v152.pdf` | Guideline: digital signature in digital cash registers | **v1.5.2** — the pin | `/media/i4xilbvg/guideline-for-implementing-digital-signature-in-digital-cash-registers-v152.pdf` | §4.4, U-2 |
| `xsd-schema-definition-v103.zip` | XSD schema definition (standalone) — ⚠️ **older**, kept for provenance only | **v1.0.3**, 2024-06-10 | `/media/4ddbvodx/xsd-schema-definition-v103.zip` | ⚠️ **NOT a cross-check — see §Correction 4** |
| `code-list-v130.pdf` | **Code list**, Danish SAF-T for cash register data — the third pinned document | **v1.3.0** (Jun 2024) | `/media/skmjttne/code_list_danish-saf-t-format-for-cash-register-data-v130.pdf` | **U10 (closes it), U-6** |
| `technical-description-v20.docx` | Technical description, Danish SAF-T for cash register data — **newer than the pin, NOT pinned** (added 2026-09-15, B-1) | **v2.0**, title page "August 2026", filename date 18/08/2026; HTTP `last-modified` 2026-08-28 | `/media/rpfevxk5/technical_description_danish-saf-t-format-for-cash-register-data-v20_18082026.docx` | **B-1** — delta vs v1.5.3 in `.planning/event-core-sale-contract/B1-V20-DELTA.md` |

Checksums in `SHA256SUMS`. Every file was type-checked after download (`file`) — all are genuine
archives/PDFs, none is an HTML error page.

> **Line endings, and D-27.** The U-2 reviewer found `sha256sum -c SHA256SUMS` failing on **every
> line despite every checksum being correct** (8 lines at the time; 9 since the v2.0 `.docx` was
> added): the checkout carried CRLF, and the `\r` becomes part of the filename. Nothing runs that
> check today, so nothing was broken — the hazard was that the first person to add a provenance gate
> to CI would see every file fail and conclude the vendored authority assets had been tampered with.
>
> ✅ **Closed by U-S1's repo-wide `.gitattributes` (D-66), which pins `eol=lf` for every text file.**
>
> ⚠️ **A correction to D-27, which reads as though the file itself needed fixing.** It did not. The
> committed blob has always been LF — `git add --renormalize .` produced no diff at all. The CRLF
> existed only in the **Windows working tree**, put there on checkout by `core.autocrlf=true`, which
> means CI (Ubuntu) would always have passed and only the development machine ever failed. There was
> no data to fix; there was a missing `.gitattributes`.
>
> **Verified by execution on this machine, 2026-09-22 (N-2): `sha256sum -c SHA256SUMS` reports
> 9 of 9 OK.** The inventory is **nine** files, not eight — `technical-description-v20.docx` was
> added for B-1 on 2026-09-15 — and the note said "8 of 8" after `SHA256SUMS` had grown to nine
> lines. A count that no longer matches the file is the same hazard in miniature: the next reader
> compares it to the real output and cannot tell a stale note from a missing asset. **Whoever adds a
> line to `SHA256SUMS` re-runs the check and updates this number.**
>
> ⚠️ **And the D-27 symptom recurs on any working tree written before `.gitattributes` applied.**
> Seen again on 2026-09-22 in the U-S1 worktree: the rebase checked out `main`'s tree — `main` has
> no `.gitattributes`, that file lives on this branch — so `core.autocrlf=true` wrote CRLF into the
> six text files that came from `main`, `SHA256SUMS` among them, and all 9 lines failed again. The
> **committed blob was LF throughout** (`git ls-files --eol` reported `i/lf w/crlf`), so CI was
> never at risk and nothing needed committing; `git checkout --` over the affected paths restored
> LF and the check then passed 9 of 9. D-27's conclusion stands — the fix is `.gitattributes`, and
> its reach is limited to files git writes *after* it is in place.
>
> Adding the CI provenance gate is still deliberately **not** done here — fix the data, then add the
> gate.

## Five corrections P-1 and the code review force on `PLAN.md`

> **Corrections 1–3 were written before S-2 ran; 2 and 3 have since been superseded.** They are kept
> as written, each with its outcome, because the reasoning is what justifies the corrections that
> stuck. Read the ✅/🛑 line at the end of each for the current state.

P-1 was scoped as *fetch the assets*. Verifying that the assets actually contain what the four
blocked items need is part of fetching them, and two of S-2's four questions **cannot be answered
by the method §5 specifies**. Recorded here so S-2 does not discover it mid-spike.

**Correction 1 — `saf-t.zip` is the schema, not the sample.** §5 says U20 is closed by *"read a
correction/return transaction out of the sample `saf-t.zip`."* `saf-t.zip` contains exactly one
file, `SAF-T.xsd`. The sample export is a **different download**, vendored here as
`saf-t-sample-export.zip`. Method corrected, asset supplied.

**Correction 2 — U20 cannot be closed from the sample either.** ⚠️ The sample's nine `amntTp`
elements are **all `C`**. There is **no `D`, no correction, no return, no negative amount** in it.
So **P-D7 stays unconfirmed** — the sample cannot overturn or confirm it. S-2 must close U20 from
`technical-description-v153.pdf` §6.2 and the signature guideline, or add it to **P-3's email**.
P-D7's blast radius was deliberately kept to one constant in `format/canonical.ts`; that design
choice is now load-bearing rather than precautionary.
>
> ✅ **SUPERSEDED — U20 is CLOSED.** S-2 answered it from `technical-description-v153.pdf` and
> `signature-guideline-v152.pdf`, exactly as this correction directed. **P-D7 confirmed:** amounts
> stay positive, sign carried by `amntTp`. No email needed. S-2 also found the consequence that
> *does* reach U-4: the authority applies `abs()` before applying the sign, so a leading `-` is
> silently swallowed and the XSD will not catch it.

**Correction 3 — U10's mid-range event codes are not in the XSD.** ⚠️ §5 says to read them
*"from the XSD in `saf-t.zip`, not the PDF."* `SAF-T.xsd` declares
`<xsd:element name="eventType" type="IdentificationString36"/>` — a **free 36-char string, not an
enumeration**. The string `13xxx` does not appear anywhere in the XSD's 260 enumerations. The XSD
therefore **cannot** adjudicate the code-list PDF's column misalignment. Compounding it: the
sample export's own `eventType` is **`104`**, not a 5-digit `13xxx` code at all — so the shape of
these values is itself in question. **`PLAN.md` §4.3's prohibition stands and hardens: no
mid-range event-code integer may be hard-coded.** U10 needs the authority, not a file we hold.
>
> 🛑 **PARTLY WRONG — U10 is CLOSED, and not by the authority.** The *diagnosis* holds and is the
> most valuable thing in this document: `13xxx` really are **`predefinedBasicID`** values, not
> `eventType` values, and the XSD really cannot adjudicate them. But the conclusion — *"U10 needs
> the authority, not a file we hold"* — was wrong, because the **Code list was pinned and never
> vendored.** It is vendored now and it closes U10 outright. **See §Correction 5.** The lesson worth
> keeping: "we cannot answer this in-house" was asserted before checking whether the pinned document
> was actually in the repo. It was not, and nobody had noticed.

## One thing newer than the pins

`technical_description_...-v20_18082026.docx` — a **v2.0** technical description dated
**18/08/2026** — is published on the same page. **Not vendored, not read, deliberately.** The plan
pins **v1.5.3 / v1.5.2 / v1.3.0** (see §Correction 4 — the XSD must join that set) and
`docs/CONTRACT.md` must state what changing a pin costs.
Whether 2b re-pins to v2.0 is a **human scope decision**, not a build-time one — captured in
`BACKLOG.md`, not folded into this item.
>
> ✅ **SUPERSEDED 2026-09-15 — vendored and read for B-1.** Retrieved 2026-09-15, local session,
> direct HTTPS, from the same source page (HTTP 200, `application/vnd.openxmlformats-officedocument.wordprocessingml.document`,
> 696 283 bytes; fetched twice, identical SHA-256; `file` → *Microsoft Word 2007+*). On that date the
> page lists v2.0 under **"Gældende vejledninger"** and v1.5.3 under **"Historiske vejledninger"**;
> no effective date is stated anywhere. Word-level diff against `technical-description-v153.pdf`
> (`pdftotext -raw -enc UTF-8`): **no change to any element list, Req/Rep, type, or code reference**;
> the signed-string, hash and chain rules are not in either technical description (they live in
> `signature-guideline-v152.pdf`, still listed as current). Findings and verdict:
> `.planning/event-core-sale-contract/B1-V20-DELTA.md`. **The pin is unchanged by this vendoring.**


---

## Correction 4 — two different XSD versions are vendored, and they differ semantically

Found at code review, 2026-09-02. **`PLAN.md` §6 U-6 says "build it from the XSD, not the PDF" —
so which XSD is now load-bearing.**

| Archive | XSD version | `Decimal8` has `minInclusive value="0"` |
|---|---|---|
| `saf-t.zip` | **v1.0.4** ← **authoritative** | **no — removed** |
| `xsd-schema-definition-v103.zip` | v1.0.3 | yes |

That is the **only** semantic difference between them, and it is not cosmetic: `Decimal8` types
**`vatPerc`**, so a **negative VAT percentage is schema-invalid under v1.0.3 and schema-valid under
v1.0.4.**

**U-6 builds from `saf-t.zip` (v1.0.4).** The v1.0.3 archive is kept for provenance and must **not**
be used as a cross-check — diffing the newer against the older manufactures false discrepancies.

⚠️ **`docs/CONTRACT.md`'s pin set is incomplete.** `PLAN.md` pins **v1.5.3 / v1.5.2 / v1.3.0** —
technical description, signature guideline, Code list. **The XSD is not in it**, despite now being
the authoritative source for U-6's deliverable. **U-0 must record the pin as
`v1.5.3 / v1.5.2 / v1.3.0 / XSD v1.0.4`**, four documents, and state what changing each costs.

## Correction 5 — U10 is CLOSED, and the "column misalignment" was our own tooling

The Code list was pinned at v1.3.0 but never vendored. It is now (`code-list-v130.pdf`), and it
**closes U10** — no email needed.

`CONFIRMATIONS.md` §4.3 recorded codes `13003`–`13025` as unreliable because of "column
misalignment in the code-list PDF". **That misalignment is a `pdftotext -layout` artifact, not a
defect in the source document.** Extracted with **`pdftotext -raw`**, §2.5 is a clean, contiguous,
gap-free table from `13001` to `13028`.

**It matters which mode you use, because `-layout` is not merely lossy — it is wrong:**

| Code | `-layout` says | **Truth (`-raw`)** |
|---|---|---|
| `13005` | *(blank)* | **Open cash drawer** |
| `13008` | *Open cash drawer* ❌ | **X report** |
| `13009` | *(blank)* | **Z report** |

**Corroborated independently:** `technical-description-v153.pdf` §5.2 states the X/Z-report
structure uses *"predefinedBasicID 13008 or 13009"* — matching the `-raw` table exactly, from a
second document. The `-layout` reading fails that check.

**Anyone hard-coding from a `-layout` extraction would have written the wrong code and been
schema-valid while doing it.** Use `-raw` for this document, and cross-check any code against the
technical description before it reaches the schema.

### The table U-6 may use (`predefinedBasicID`, `basicType` 13)

| | | | | |
|---|---|---|---|---|
| 13001 POS application start | 13002 POS application shut down | 13003 Employee log in | 13004 Employee log out | 13005 Open cash drawer |
| 13006 Close cash drawer | 13007 Update of POS application | **13008 X report** | **13009 Z report** | 13010 Suspend transaction |
| 13011 Resume transaction | 13012 Sales receipt | 13013 Return receipt | 13014 Copy receipt | 13015 Pro forma receipt |
| 13016 Delivery receipt | **13017 Training receipt** | 13018 Other reports or receipts | 13019 Cash withdrawal | 13020 Export of journal to external storage |
| 13021 Price change | 13022 Price look-up | **13023 Training mode on** | **13024 Training mode off** | 13025 Memory full |
| 13026 Emergency mode on | 13027 Emergency mode off | 13028 Void receipt | | |

Bolded are the ones `PLAN.md` §4.3's event types map onto: `report.x_generated` → 13008,
`report.z_generated` → 13009, `training.registration` → 13017 / 13023 / 13024.
