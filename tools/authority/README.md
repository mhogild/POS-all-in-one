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
| `saf-t.zip` | **The XSD**, `SAF-T.xsd` (2025-12-02) — see §Correction 1: this is *not* a sample export | — | `/media/1njdfoqm/saf-t.zip` | U-6, `ctLine` |
| `saf-t-sample-export.zip` | **The actual sample export**, one XML (2023-12-20) | — | `/media/jnrhagok/saf-t-cash-register_12345678_20240101010101_1_1.zip` | S-2's U20 attempt, `ctLine` |
| `technical-description-v153.pdf` | Technical description, Danish SAF-T for cash register data | **v1.5.3** — the pin | `/media/wwpnsxp0/technical_description_danish-saf-t-format-for-cash-register-data-v153.pdf` | §6.2 `ctLine`, U-6 |
| `signature-guideline-v152.pdf` | Guideline: digital signature in digital cash registers | **v1.5.2** — the pin | `/media/i4xilbvg/guideline-for-implementing-digital-signature-in-digital-cash-registers-v152.pdf` | §4.4, U-2 |
| `xsd-schema-definition-v103.zip` | XSD schema definition (standalone) | v1.0.3, 2024-06-10 | `/media/4ddbvodx/xsd-schema-definition-v103.zip` | U-6 cross-check |

Checksums in `SHA256SUMS`. Every file was type-checked after download (`file`) — all are genuine
archives/PDFs, none is an HTML error page.

## Three corrections P-1 forces on `PLAN.md` §5 (S-2)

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

**Correction 3 — U10's mid-range event codes are not in the XSD.** ⚠️ §5 says to read them
*"from the XSD in `saf-t.zip`, not the PDF."* `SAF-T.xsd` declares
`<xsd:element name="eventType" type="IdentificationString36"/>` — a **free 36-char string, not an
enumeration**. The string `13xxx` does not appear anywhere in the XSD's 265 enumerations. The XSD
therefore **cannot** adjudicate the code-list PDF's column misalignment. Compounding it: the
sample export's own `eventType` is **`104`**, not a 5-digit `13xxx` code at all — so the shape of
these values is itself in question. **`PLAN.md` §4.3's prohibition stands and hardens: no
mid-range event-code integer may be hard-coded.** U10 needs the authority, not a file we hold.

## One thing newer than the pins

`technical_description_...-v20_18082026.docx` — a **v2.0** technical description dated
**18/08/2026** — is published on the same page. **Not vendored, not read, deliberately.** The plan
pins **v1.5.3 / v1.5.2 / v1.3.0** and `docs/CONTRACT.md` must state what changing a pin costs.
Whether 2b re-pins to v2.0 is a **human scope decision**, not a build-time one — captured in
`BACKLOG.md`, not folded into this item.
