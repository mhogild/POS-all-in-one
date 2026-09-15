# B-1 — Technical description v2.0 vs the v1.5.3 pin

**Resolves:** `BACKLOG.md` B-1. **Read date for every citation below: 2026-09-15.** Local session,
direct HTTPS, no proxy.

**Sources**

| Tag | What | Where |
|---|---|---|
| **[PAGE]** | Skattestyrelsen supplier page (HTML `article:modified_time` 2026-08-28) | `https://skat.dk/erhverv/nye-krav-til-digital-salgsregistrering-for-visse-brancher-i-2024/for-leverandoerer-system-til-digital-salgsregistrering` |
| **[v2.0]** | Technical description v2.0, vendored as `tools/authority/technical-description-v20.docx`, SHA-256 `70a95464…03e8f2` | `https://skat.dk/media/rpfevxk5/technical_description_danish-saf-t-format-for-cash-register-data-v20_18082026.docx` |
| **[v1.5.3]** | Technical description v1.5.3 (the pin), `tools/authority/technical-description-v153.pdf` | `https://skat.dk/media/wwpnsxp0/technical_description_danish-saf-t-format-for-cash-register-data-v153.pdf` |
| **[SIG]** | Signature guideline v1.5.2 (the pin), `tools/authority/signature-guideline-v152.pdf` | `https://skat.dk/media/i4xilbvg/guideline-for-implementing-digital-signature-in-digital-cash-registers-v152.pdf` |

**Method.** [v2.0] `word/document.xml` extracted with Python (`zipfile` + ElementTree, tables
flattened row by row); [v1.5.3] extracted with `pdftotext -raw -enc UTF-8`. Both tokenised into
words (page headers, XML example blocks and hyphenation removed) and compared with `difflib`
end to end. Every non-cosmetic hunk is listed in this document. Section numbers for chapters 2–6
are the ones the documents use in their own cross-references ("Section: 6.2"). In [v2.0] chapter 1,
a new "Separators" heading pushes the later headings down by one, so this document cites chapter 1
by heading name.

**Limits of the diff.** Figures (the structure diagrams) are images in both documents and were not
compared. XML example blocks were excluded, and only their example dates differ. The `.docx` has no
fixed pagination, so citations are by section.

---

## 1. Status

**No effective date is stated. This is true of both the document and the page.** The date and
version strings say only this:

- [PAGE] lists v2.0 under the heading **"Gældende vejledninger"** (current guidance):
  *"Technical description Danish SAF-T format for Cash Register data v2.0"*, next to *"Guideline
  for implementing digital signature in Digital Cash Registers v1.5.2"* and *"XSD Schema Definition
  v1.0.4"*.
- [PAGE] lists v1.5.3 under **"Historiske vejledninger"** (historical guidance): *"Technical
  description Danish SAF-T format for Cash Register data v1.5.3"*.
- [PAGE] still says of the validation script: *"OBS: Scriptet er ændret til version 1.0.9 den 12.
  juni 2026. Scriptet understøtter de tekniske krav til SAF-T version 1.5.3 i Danmark. De tekniske
  krav findes under " Gældende vejledninger" nedenfor."* So the page calls v1.5.3 current in this
  sentence and historical in its list. The authority has not reconciled the two.
- [v2.0] title page: *"Danish SAF-T format for Cash Register data. v2.0"* / *"August 2026"*. Page
  header of section 1: *"Technical description: Danish SAF-T format for Cash Register data v2.0 –
  June 2026"*. Page header of section 2: *"… v.1.5.3 March 2026"*. The three dates disagree.
- [v2.0] contains no change log, no version-history table, and no "valid from" or "in force"
  sentence. A search of the text for *effective / in force / valid from / draft* returns nothing
  relevant.
- [v2.0] `word/comments.xml` still holds one internal review comment. It is dated 2025-02-24 and
  says *"Tjek med Victor at dette er korrekt"*. It is anchored on the `transID` text *"This can be
  identical to the element "nr" mentioned above."*, which [v1.5.3] §6.1 also contains.

**Finding:** The page presents v2.0 as **current guidance**. Neither source states an effective
date or a transition period. The document shows signs of light editorial finish: mixed header
dates and a leftover comment. Whether v2.0 is *legally* in force is **not stated**. That would be a
question for `digital.salg@sktst.dk` and is not an inference to draw here.

---

## 2. Impact on the frozen contract

"Frozen" means `docs/CONTRACT.md` §1 and §6–7, `PLAN.md` §4.4, and `docs/SAFT-SUFFICIENCY.md`.

| # | Frozen item | Governing pin | v2.0 | Evidence (v1.5.3 ↔ v2.0) |
|---|---|---|---|---|
| a | **Eleven signed fields**, their order and format (AC-8) | [SIG] §4.2 | **unchanged**. The field list is not in either technical description. | Neither technical description contains the format string: searches for *previous / chain / hash / SHA* find nothing in [v1.5.3] or [v2.0]. Both defer to the guideline in the same words. [v1.5.3] §1.5: *"Further details regarding the requirements and implementation of the digital signature on transactions can be found in the document "Danish Cash Register Act - Guideline for implementing digital signature"."* [v2.0] "Danish Cash Register Act specific requirements" section: identical sentence. [PAGE] still lists guideline **v1.5.2** under "Gældende vejledninger". No newer guideline is published. |
| a′ | What the signature covers | [v1.5.3] §1.5 | **unchanged** (wording only) | [v1.5.3]: *"The signature shall sign all data reported in the element cashtransaction (6.1) in addition to the company's CVR number and be logged in the electronic journal upon finalization of each transaction."* [v2.0]: *"…in the element cash transaction (6.1) in addition to the company's CVR number…"* Only "cashtransaction" became "cash transaction". |
| a″ | Signature elements on `cashtransaction` | [v1.5.3] §6.1 | **unchanged** | Both: `signature` String999 M 1..1 · `keyVersion` *"KeyVersion from OCES3 certificate."* String50 M 1..1 · `certificateData` String M 1..1. |
| b | Hash/sign construction (inner SHA-512 → RSA-PKCS1v15-SHA512, RSA-3072) | [SIG] | **unchanged** (not in either document) | Same evidence as (a). v2.0 does not touch it. |
| c | Chain per (company, register); first-transaction seed `0` | [SIG] | **unchanged** (not in either document) | Same evidence as (a). |
| d | Numbering unique per CVR, spanning registers (AC-5, CONTRACT §7.6) | [v1.5.3] §6.1 `nr` | **unchanged** | No diff hunk in §6.1 `nr`. [v1.5.3] and [v2.0] both: *"Further note that the sequence is unique per CVR number, meaning that if multiple cash registers are present, they are assigned numbers from the same singular sequence, and not an individual sequence per register."* |
| e | `ctLine`'s 23 children; the 16 mandatory `cashtransaction` elements | [v1.5.3] §6.1, §6.2 | **unchanged** | No diff hunk in any §6.1 or §6.2 table row: element names, types, Req and Rep all match. [v2.0] §6.2 lists the same 23 children (`nr` … `raise`). [v2.0] §6.1 has the same 14 `M` elements plus `(M)` `ctLine` and `payment`. Conditional-optional code lists are identical: `ctLine` *"11005, 11007, 11010, 11011"*; `payment` *"11007, 11010, 11011, 11013, 11014"*. One description gained a sentence on `trainingID`. See §3. |
| f | Event codes and `basics` ranges (U10) | Code list v1.3.0; [v1.5.3] §3.20, §5.1 | **unchanged** | Every 5-digit code referenced in either document is the same set: `11001 11002 11004 11005 11006 11007 11009 11010 11011 11012 11013 11014 11015 11016 11017 12002 12003 12011 13008 13009 13010 13011 13012 13013 13014 13015 13016 13019 13028`. No diff hunk in §3.19/§3.20 `basic`. `predefinedBasicID` still *"mandatory for registering these basicType codes"* for 10, 11, 12, 13. §5.1 `eventType` still *"(basicType 6, 13 or 14)"*. §5.1 `transID` event list is unchanged. [PAGE] still lists Code list **v1.3.0** as current. |
| g | XSD version | XSD v1.0.4 | **no new XSD referenced** | Neither document names an XSD version. Both §2.2 `auditfileVersion`: *"The version number to be used is displayed in an XML annotation in top of the XSD schema file."* [PAGE] "Gældende vejledninger" still links *"XSD Schema Definition v1.0.4"* (`/media/1njdfoqm/saf-t.zip`). |

**Every item 2b froze is unchanged.**

---

## 3. Other changes

This is the complete list of non-cosmetic hunks. Cosmetic changes not listed: example years moved
from 2015–2020 to 2025–2026, typo fixes ("og"→"or", "Contect"→"Contact", "vatcodeDetail"→
"vatCodeDetail", "Xsd:date"→"xsd:date"), and a corrected cross-reference in §2.2 ("section 0" to
"Section 2.1").

| # | Change | v1.5.3 | v2.0 | Reaches | When |
|---|---|---|---|---|---|
| O-1 | **Master-data date fallback removed** | §1.4, *"Data not available in mandatory fields"*: *"If the CashRegister System does not contain this information, the following values must be used: - dateOfEntry: 0001-01-01 - timeOfEntry: 00:00:00"* | Paragraph **deleted**. `dateOfEntry`/`timeOfEntry` remain `M 1..1` on `employee` (§3.15), `article` (`dateOfEntry`, §3.18) and `vatCodeDetail` (§3.11). The document no longer provides a sentinel. | `SAFT-SUFFICIENCY.md` **F-6** (employee has no `dateOfEntry`/`timeOfEntry`), routed to item 16 / item 5. Nothing in the repo relies on `0001-01-01` (grep: zero hits). Whoever fixes F-6 must **store real first-entry timestamps**, because the documented fallback is gone. | Item 5 / 16 |
| O-2 | Empty optional elements: advice becomes a rule | §1.3: *"those elements should be excluded from the file."* | "Empty elements": *"those elements must be excluded from the file. Do not include empty XML tags for optional elements that have no data. For example, if an optional field such as "<desc>" has no value for a given transaction, omit the "<desc>"."* | SAF-T writer (E-10, item 16): omit the element, never emit `<x/>`. | Item 16 |
| O-3 | New section "Separators" | *(absent)* | *"Decimal separators should be noted as dots (.) in XML."* | Writer. Already satisfied by XSD decimal types and by CONTRACT §6 (`.` decimals). | — |
| O-4 | Export is a single file | §1.5: *"produce a consolidated XML file"*; *"must be transferable to generally available electronic media or otherwise be able to be digitally transferred to the authorities upon request."* | *"produce a single XML file"*; *"must be able to be digitally transferred to the authorities upon request."* File naming adds: *"Filenumber is for identification purposes only and must not be interpreted as allowing multiple output files. SAF-T output must always be delivered as a single XML file."* | E-10 export and the `Name_ID_Date_Filenumber` naming: **no multi-part export**. The "electronic media" route is removed, and digital transfer is the only one stated. | Item 16 |
| O-5 | Cash drawer closings named | §1.5: *"relating to cashdrawer openings."* | *"relating to cashdrawer openings and cashdrawer closings."* | Events 13005/13006 already exist in Code list v1.3.0. Not one of 2b's ten event types (CONTRACT §4). Drawer-close logging belongs to whichever item owns cash-drawer events. | Cash-drawer item |
| O-6 | Training transactions must carry lines | §6.1 `trainingID`: *"Not training = false"* | *"Not training = false Remember, training-mode transactions must still include item lines (ctLine) and has to in the XML file."* (the sentence is truncated in the source) | `training.registration` (J-17) and `SAFT-SUFFICIENCY.md` **F-2**. A training sale must be journalled with its `ctLine`s, not as a header-only row. | Training-mode item / item 16 |
| O-7 | `paymentRefID` gets a uniqueness rule | §6.8: *"Transaction ID from payment terminal when integrated with the cash register system and transaction ID is stated on the sales receipt. Mandatory for integrated solutions including: 12002, 12003, 12011."* | *"Transaction ID from payment terminal when integrated with the cash register system. paymentRefID must be unique per payment entry within the file (e.g., a transaction number or external reference for each payment). The number is used to identify which terminal the sale has been conducted from. Mandatory for integrated solutions including: 12002, 12003, 12011."* Type, Req and Rep are unchanged (`String999 (M) 0..1`). | `transaction_payment.digital_payment_ref` (SAFT-SUFFICIENCY §payment, X-04). **New: unique per payment entry within an export file.** Consider a uniqueness guarantee when terminal integration lands. The old "stated on the sales receipt" wording is gone. | Item 10 |
| O-8 | `auditfileSender` Req/Rep in the §2.2 table | §2.2 row: `M 1..1` (its own §2.3 heading already said "Mandatory if sender is not data owning company") | §2.2 row: `(M) 0..1`; §2.3: *"Mandatory if available (Mandatory if sender is not data owning company), Repetitions: 0..1"* | Writer header. Fixes an internal inconsistency in v1.5.3. | Item 16 |
| O-9 | "Mandatory if available" wording | §1.4: *"The mandatory elements represent the minimum…"*; *"if the optional data elements are available…"* | *"The mandatory elements and mandatory if available elements represent the minimum data necessary to fulfil the legislated requirements."* | Confirms `(M)` elements are part of the legal minimum. SAFT-SUFFICIENCY already treats `(M)` that way. | — |

**Removed obligations:** O-1 (the sentinel fallback) and, in O-4, the "generally available
electronic media" transfer route. **New dates:** none. v2.0 introduces no deadline, transition period
or effective date.

---

## Verdict

### **NO IMPACT ON 2b**

- The signature surface (a, b, c) is unchanged. None of it lives in the technical description, and
  the governing guideline **v1.5.2** is still the current version on [PAGE]. AC-7 and AC-8 are not
  touched.
- Numbering scope (d), the `ctLine`/`cashtransaction` field lists (e), the code references (f) and
  the XSD (g) are identical, word for word, in every table row.
- O-1 to O-9 all fall on the SAF-T writer (item 16), the employee master (item 5), training mode or
  terminal integration (item 10). None changes a 2b schema column, CHECK range, or the canonical
  form.

**Recommended follow-ups. These are not blockers, and none is required before U-4:**

1. **Re-pin the technical description from v1.5.3 to v2.0 in `docs/CONTRACT.md` §1.** The cost
   column predicts "High — field-level", but the field-level delta is empty, so this is an
   amendment without a re-run of U-6. The page now files v1.5.3 as historical. Also replace
   CONTRACT §1's sentence "deliberately not read" with a pointer to this file.
2. **Carry O-1, O-2, O-4, O-6 and O-7 into item 16's spec** (writer) and item 10's spec
   (`paymentRefID` uniqueness). Add O-1 to F-6's note in `SAFT-SUFFICIENCY.md`.
3. **Optional question for `digital.salg@sktst.dk`:** does v2.0 have an effective date? The page
   calls it current, but the validation script is still described as supporting v1.5.3.
