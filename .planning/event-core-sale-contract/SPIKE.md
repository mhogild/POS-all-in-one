# SPIKE S-2 — end-to-end signature validation

**Discharges `PLAN.md` §5 S-2.** Run 2026-09-02, local session. Spike code was throwaway (scratchpad,
not committed); the committed outputs are this file and `tests/fixtures/authority-vectors.json`.
Throwaway RSA-3072 key generated in the scratchpad only — **no key material entered the repo**, and
the fixture carries the certificate and public key only.

---

## 1. Headline verdict — ✅ **ACCEPTED. Build may start. §4.4 does not move.**

**Skattestyrelsen's own scripts accept a signature produced by PLAN §4.4's canonical form + double
SHA-512, PKCS#1 v1.5, RSA-3072.** Both vendored scripts, independently:

| Script | Invocation | Real output |
|---|---|---|
| **Krypterings-verifikationsscript** | `cd <script dir> && python main.py`, stdin = cert PEM, `END`, then message/signature pairs | `It worked with: PKCS1V15 and the type was: SHA512` — **for both committed vectors** |
| **Validation script v1.0.9** | `cd <script dir> && python main.py`, stdin = `en`, then path to the XML | Report `NOK_…xlsx` → **`Signature check │ OK`**. Also `Naming check OK`, `Structure check OK`, `Value check OK` |

Method for v1.0.9: the vendored `saf-t-sample-export.zip` (3 transactions, one register) was re-signed
with our key, chained `0` → sig1 → sig2, and its `certificateData` replaced. v1.0.9's *only* errors were
`CERTIFICATE_NOT_TRUSTED_ISSUER`, `CERTIFICATE_OCSP_COMPLETE_ERROR`, `CERTIFICATE_NOT_VALID_YET` —
all three are expected for a self-signed dev cert and none is a signature finding. (`NOT_VALID_YET` is
`trans_date < cert.not_valid_before`: the sample's transactions are dated 2023-12-04, our throwaway cert
starts 2024-01-01. Guideline §4.4 states the same rule.)

**The OK has teeth — proven, not assumed.** Re-running v1.0.9 with the hex-misread signatures yields
`Signature check │ Error │ SIGNATURE_NOT_VERIFIED` on all three transactions.

`signature-guideline-v152.pdf` §4.2 states the format string **verbatim as §4.4 has it**, confirms
`"0.00"` for absent amounts ("cannot be left empty or excluded"), and confirms `hh:mm:ss` + `.` decimals
via its own worked counter-example. Its stated pass criterion — *"if you have used the signature script
and gotten a 'Valid' or 'It worked', your signing algorithm is correct"* — is met.

### ⚠️ One thing that contradicts the plan's assumption: the scripts accept the single-hash variant too

| Variant | Signature differs? | Authority script says |
|---|---|---|
| §4.4 double hash | — (baseline) | ✅ accepted (`type was: SHA512`) |
| **Single hash** (RESEARCH §3 trap) | ✅ differs | ⚠️ **also accepted** (`type was: encoded`) |
| **Hex-string misreading** (RESEARCH §3 trap) | ✅ differs | ✅ rejected |

Both scripts try a *list* of (padding × message-form) combinations — PKCS1v15/PSS-digest/PSS-max ×
raw-message/SHA-512-digest (v1.0.9 adds `hh:mm:ss`-normalised forms). `cryptography`'s `verify()` hashes
its input, so "message form = SHA-512 digest" **is** our double hash. The authority therefore cannot
distinguish double from single hash. **PLAN §6 U-2 is already correctly worded** ("asserted to produce a
*different* signature") — this is the evidence for *why* it must stay worded that way. U-2 must never
weaken that test to "the script rejects it", because it does not. Both traps are in the fixture.
Independently cross-checked in Python: our signature verifies over `SHA-512(SHA-512(m))` and **fails**
over `SHA-512(m)` and over the hex text.

**One thing U-2 must know about v1.0.9:** it **never verifies the first transaction of a register** — it
seeds `prev_signature = "0"`, skips verification on that one, and starts at the second, using the previous
transaction's base64 text. So AC-6's "chain head seeds with literal `0`" is **not** testable through
v1.0.9; the krypterings-script is what proves it (vector `v1-chain-head` does, and passed). Any CI
fixture for AC-7 needs **≥2 transactions per register** or v1.0.9 silently verifies nothing.

---

## 2. `ctLine` field list (v1.5.3 §6.2) — ✅ **answered**, seeds `docs/SAFT-SUFFICIENCY.md`

**23 children**, in schema order. Types and repetitions below are taken from **`SAF-T.xsd`, which is
authoritative**; `Req` is from the v1.5.3 §6.2 prose (`M` = mandatory, `(M)` = mandatory-if-applicable,
`O` = optional), because the XSD does not encode the conditional cases.

| # | Element | Type | Req | Rep. |
|---|---|---|---|---|
| 1 | `nr` | IdentificationString36 | M | 1..1 |
| 2 | `lineID` | IdentificationString36 | M | 1..1 |
| 3 | `lineType` | IdentificationString36 | M | 1..1 |
| 4 | `artGroupID` | IdentificationString36 | O | 0..1 |
| 5 | `artID` | IdentificationString36 | **(M)** | 0..1 |
| 6 | `qnt` | Amount6decimals | **(M)** | 0..1 |
| 7 | `lineAmntIn` | Amount2decimals | M | 1..1 |
| 8 | `lineAmntEx` | Amount2decimals | M | 1..1 |
| 9 | `amntTp` | Debitcredittype (`C`/`D`) | M | 1..1 |
| 10 | `ppu` | Amount6decimals | O | 0..1 |
| 11 | `costPrice` | Amount2decimals | O | 0..1 |
| 12 | `costID` | IdentificationString36 | O | 0..1 |
| 13 | `costObjID` | IdentificationString36 | O | 0..1 |
| 14 | `projID` | IdentificationString36 | O | 0..1 |
| 15 | `empID` | IdentificationString36 | O | 0..1 |
| 16 | `lineAmntInAccID` | IdentificationString36 | O | 0..1 |
| 17 | `cashTransLineDescr` | String9999 | O | 0..1 |
| 18 | `lineDate` | xsd:date | O | 0..1 |
| 19 | `lineTime` | xsd:time | O | 0..1 |
| 20 | `vat` | structure → §6.9 | O | **0..1** |
| 21 | `savings` | structure → §6.10 | O | **0..U** |
| 22 | `discount` | structure → §6.11 | O | 0..U |
| 23 | `raise` | structure → §6.12 | O | 0..U |

`artID` and `qnt` are `(M)` — mandatory when the transaction relates to articles, optional only when
`PredefinedBasicID` ∈ {11005, 11007, 11010, 11011}. `ctLine` itself is `0..U` on `cashtransaction` with
the same exemption.

> **⚠️ Caveat U-6 must act on, with evidence.** The v1.5.3 §6.2 table's columns interleave under
> `pdftotext` — the same defect CONFIRMATIONS §4.3 reports for the code list — and it **is not merely
> cosmetic**: read from the PDF, rows 20–21 appear as `vat 0..U` / `savings 0..1`, which is the
> **reverse** of what the XSD declares (`vat` 0..1, `savings` 0..U). The XSD is authoritative and the
> table above follows it. **U-6 must build `docs/SAFT-SUFFICIENCY.md` from the XSD and use the PDF only
> for the `Req` conditionals the XSD cannot express.**

---

## 3. U20 / P-D7 — ✅ **answered: P-D7 CONFIRMED.** No change to `format/canonical.ts`.

`README.md` §Correction 2 was right that the sample export cannot answer this. Two other sources do:

1. **Technical description v1.5.3 §6.2** (`amntTp`), verbatim: *"An increase revenue (such as sales) is
   to be marked as C, while a decrease in revenue (such as returns) is to be marked as D."*
2. **Decisive — the authority's own v1.0.9 arithmetic**, `modules/conventions/variables_value_test.py`,
   at both `cashtransaction` (l.364–369) and `ctLine` (l.293–298) level:
   ```python
   if self.amount_type == 'D': sign = -1
   else:                       sign = 1
   self.trans_amnt_incl_fl = abs(to_float(self.trans_amnt_incl)) * sign
   ```
   The authority takes **`abs()` of the published amount** and applies the sign from `amntTp`. Amounts are
   magnitudes; the sign is carried by `amntTp`. **P-D7 stands as written.**

Two consequences worth recording rather than discovering later:
- Because of `abs()`, a leading `-` in a published amount is **silently swallowed**. `-50.00` with
  `amntTp=C` is read by the authority as **+50.00**. Emitting a sign is at best redundant and at worst
  silently wrong — so U-4's corrections must never write one. *(The XSD does not save us here:
  `Amount2decimals` is `xsd:decimal`, `totalDigits 20`, `fractionDigits 2`, with **no `minInclusive`** —
  a negative amount is schema-valid and would pass structure checks.)*
- **`amntTp` is not one of the 11 signed fields.** So a return and an equivalent sale differ in the signed
  string only by `nr`/`transID`/date/time. That follows from AC-8's frozen 11 fields and is not fixable
  here — it is noted so U-4 and `docs/CONTRACT.md` state it rather than imply the signature distinguishes
  direction.

---

## 4. U10 / mid-range event codes 13003–13025 — ❌ **REMAINS OPEN. Escalate to P-3's email.**

Not guessed, not inferred. Searched exhaustively:

| Source | Result |
|---|---|
| `technical-description-v153.pdf` | **Zero** occurrences of `13003`–`13007`, `13017`, `13018`, `13020`–`13025`. Only scattered prose references to `13008`, `13009` (X/Z-report) and `13010`–`13016`, `13019`, `13028` (codes that relate to a cashtransaction). **No code table at all.** |
| `signature-guideline-v152.pdf` | Zero occurrences. |
| `SAF-T.xsd` and `XSD Schema Definition v1.0.3.xsd` | **Zero** `13xxx` in either (confirms §Correction 3). |

The technical description says why, at §2: *"Enumerated values are also restricted by code lists, **which
are not strictly enforced in the schema itself**."* The guideline points to the same separate artifact:
*"Please see the Code list for a table of PredefinedBasicIDs."* **That code list is a separate document,
is not among the vendored assets, and is precisely the one CONFIRMATIONS §4.3 reports as
column-misaligned.** No file we hold can adjudicate it.

**`PLAN.md` §4.3's prohibition stands: no mid-range event-code integer may be hard-coded.** `13001`,
`13002`, `13028` remain usable.

> **⚠️ A naming defect in `PLAN.md` §4.3 that U-6 must not inherit.** The plan calls the field
> `saft_event_code` and ties it to "event codes". The `13xxx` codes are **`predefinedBasicID` values on a
> `basics` row of `basicType` 13** — *not* `eventType` values. `eventType` is a free
> `IdentificationString36` whose own example in v1.5.3 is the string **`DRAWOPEN`**, and the sample
> export's is `104`. So U10 is two questions, not one: (a) what the `13xxx` predefinedBasicID table
> actually says, and (b) whether `eventType` carries a mnemonic or a code at all. **Both go in P-3's
> email.** Keeping the column nullable and unpopulated at U-0 was the right call.

---

## 5. Recommended escalations

1. **P-3's email to `digital.salg@sktst.dk` gains two questions** (U19 + U16 already there): the
   `13xxx` predefinedBasicID table for `basicType` 13, and the expected shape of `eventType`.
2. **Cheaper first step, worth trying before the email:** vendor the standalone **Code list** document
   from the same source page. If its columns are as misaligned as CONFIRMATIONS §4.3 reports, the email
   is the only route — but that is one download to find out.
3. **No replan of §4.4.** It is confirmed verbatim against guideline v1.5.2 §4.2 and accepted by both
   scripts.

---

## Postscript — what changed after the code review (2026-09-02)

S-2's verdict is unchanged and green. Four things it recorded have since moved, and this section is
the correction rather than a rewrite of the sections above.

**U10 is CLOSED — §5's recommendation was right and was taken.** §5 named vendoring the standalone
Code list v1.3.0 as the cheap step before P-3's email. It was taken and it worked: the Code list was
**pinned by the plan but had never been vendored**, and nobody had noticed. Extracted with
`pdftotext -raw` (not `-layout`), §2.5 is a clean contiguous table `13001`–`13028`. The "column
misalignment" `CONFIRMATIONS.md` §4.3 blamed on the PDF is **our own extraction mode**. `-layout` is
actively wrong here — it reports `13008` as *"Open cash drawer"* when `13008` is **X report**.
Corroborated from a second document: `technical-description-v153.pdf` §5.2 says X/Z reports use
*"predefinedBasicID 13008 or 13009."* Full table in `tools/authority/README.md` §Correction 5.
**P-3 is back to blocking nothing.**

**The `13xxx` vs `eventType` diagnosis in §4 stands** and is the reason the closure is trustworthy —
it is what made "read the Code list's `predefinedBasicID` table" the right move instead of hunting
for an `eventType` enumeration that does not exist.

**Two XSD versions are vendored and they differ.** Not noticed during the spike. `saf-t.zip` holds
**v1.0.4**; `xsd-schema-definition-v103.zip` holds **v1.0.3**; the sole semantic difference is
`Decimal8` losing `minInclusive="0"`, and `Decimal8` types `vatPerc`. §2's `ctLine` table is
**unaffected** — none of its 23 children is `Decimal8` — but §2's phrase *"`SAF-T.xsd`, which is
authoritative"* should have named the version. **U-6 uses v1.0.4.**

**AC-7's CI leg is not retired.** The spike ran both scripts by hand with piped stdin. Neither has a
non-interactive entry point — the krypterings script is a `while True:` `input()` loop that never
exits; v1.0.9 prompts twice and emits an XLSX rather than an exit code, and does live OCSP on every
run. **This is the integration cost S-2 was meant to retire and did not.** It is now U-2's first
task, recorded at `PLAN.md` §6 U-2 note 3.
