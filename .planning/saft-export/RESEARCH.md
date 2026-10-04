# RESEARCH — item 16 · SAF-T Cash Register export writer (E-10)

**Phase:** research (agent-team phase 2), lane `saft`, branch `lane/saft`. **Written:** 2026-10-01.
**Input:** `.planning/lanes/saft/BRIEF.md`, ROADMAP row 16, `docs/SAFT-SUFFICIENCY.md`,
`docs/AC-7-VERIFICATION.md`, `tools/authority/*`, 2b SUMMARY / B1-V20-DELTA, D-64 / D-90 / D-109 /
D-112. No SPEC exists for item 16. The ROADMAP row's *Done when* and the BRIEF stand in for it.
**Output feeds:** `.planning/saft-export/PLAN.md`.

**Method.** All authority archives were extracted to the session scratchpad, not the repo. The
element tree was machine-read from `SAF-T.xsd` with a Python walker. The Code list and technical
description were read with `pdftotext -raw`. The `-layout` mode is wrong on these files (README
§Correction 5). The validator candidate was installed and run in a scratch npm dir. One Explore
sweep mapped `src/`, `db/`, `tests/` and CI. Citations: `XSD:n` is a line in `SAF-T.xsd` v1.0.4.
`A:` is `db/migrations/0001_event_core.sql`. `B:` is `0002_saft_and_replay_corrections.sql`.

---

## 0. Headline facts the plan must not miss

1. **A production export cannot be XSD-valid until three other things land: item 5, lane
   `catalogue`, and this lane's own schema units.** The XSD makes several structures mandatory with
   at least one child each:
   - `company/employees/employee` (`1..U`)
   - `company/articles/article` (`1..U`)
   - `company/streetAddress` and `location/streetAddress` (`1..U`)
   - `vatCodeDetails`, `periods` and `basics`

   So the *Done when* in ROADMAP row 16 ("validates against XSD v1.0.4 … every mandatory element
   from real data") depends on item 5 (employee names and entry timestamps, F-6) and on
   `catalogue` (articles). Inside this lane, the most that can be proven is:
   (a) **the writer's output is XSD-valid once a test-only master-data fixture fills the gaps**, and
   (b) **in production the gaps are reported by name, never fabricated** (§8).
2. **O-20 is broader than `transType`.** v1.0.9's value check resolves **every** pointer against
   `basics`: `transType`, `lineType`, `paymentType`, `eventType` and `raiseType`
   (`modules/validate_value_test.py:293-329`). It also checks:
   - **`ctLine/artID` against `articles`** (`:331-353`, `NO_RELATION_TO_ARTICLES_FOUND`);
   - "mandatory if available" rules, keyed on each transaction's resolved `predefinedBasicID`
     (`:355-405`);
   - **duplicate `basicID`s across ALL basic types** (`:472-483`).

   2b's V-2 file reused the sample's `basics` (`100/101/104/501`), and our `transType` is `SALE`, so
   nothing resolved. `WRONG_PREDEFINED_BASIC_USED` is the same root cause as
   `NO_RELATION_TO_BASICS_FOUND`, not a separate defect: `correct_predefined_basic_check` returns
   `False` whenever the relation is missing (`modules/conventions/variables_value_test.py:134-144`).
3. **`basicID` must be unique across the whole `basics` block, not per `basicType`.** v1.0.9's
   `get_basic` matches `basic.id == value` and **ignores `basicType`**
   (`modules/conventions/variables.py:596-611`), and the duplicate check keys on `id` alone. A
   `lineType` value equal to a `paymentType` value would therefore resolve to the wrong row. Today
   `lineType` and `paymentType` are free caller strings (`src/core/finalise.ts:1039`; fixtures use
   `'101'`).
4. **One more pointer.** `ctLine/vat/vatCode` points at `company/vatCodeDetails/vatCodeDetail/vatCode`.
   **`standardVatCode` holds a code-list value:** Code list v1.3.0 §3 gives `1` = 25 % and
   `0` = 0 %. The technical description v1.5.3 §3.11 example agrees (`standardVatCode 1`).
   **The authority's own sample export is wrong here.** It carries `<standardVatCode>25</standardVatCode>`.
   **Follow the Code list, not the sample.**
5. **xmllint-wasm validates the authority's sample offline on Windows, with no native dependency.**
   Mutated files are rejected (§3). It runs the same engine family as the authority: v1.0.9 validates
   with lxml's `etree.XMLSchema`, i.e. libxml2 (`main.py:85-86, 288`).
6. **The v1.0.9 whole pipeline has already run in GitHub Actions**, on Ubuntu in its own venv, on
   `origin/verify/2b-phase-202609301200` (CI `36750485869`). The recipe can be lifted as-is (§4).

---

## 1. XSD v1.0.4: the mandatory tree

Source: `saf-t.zip` → `SAF-T.xsd`, `doc:Version/Number` = **1.0.4** (XSD:16).
`ufst-xml-validation-v109.zip` → `templates/SAF-T.xsd` is **byte-identical apart from CRLF**
(`diff` after stripping `\r`: empty). That explains the 137053 B vs 135419 B difference.

**Namespace and import.**
- Target namespace `urn:StandardAuditFile-Taxation-CashRegister:DK`, `elementFormDefault="qualified"`.
- XSD:9 imports `xmldsig#` from `http://www.w3.org/TR/xmldsig-core/xmldsig-core-schema.xsd`.
  That import exists only for an **optional** whole-file `ds:Signature` after `company` (XSD:1141).
- A validator must resolve that import offline. v1.0.9 ships the file at
  `templates/xmldsig-core-schema.xsd`.

**Mandatory elements** (`minOccurs` absent), with `Rep.` read from the XSD:

```
auditfile
├─ header 1..1                                  XSD:32
│   fiscalYear String9 · startDate date · endDate date · curCode Currencycode
│   dateCreated date · timeCreated time · softwareDesc String100
│   softwareVersion String20 · softwareCompanyName String100
│   auditfileVersion IdentificationString36
│   (opt: headerComment, userID, auditfileSender — the last is (M) if the sender is not the data owner; v2.0 O-8)
└─ company 1..1                                 XSD:90
    companyIdent Id36 · companyName String100 · taxRegistrationCountry Countrycode
    streetAddress 1..U { streetname String100, number String20, city String50,
                         postalCode String20, country Countrycode }   (opt building, additionalAddressDetails, region)
    vatCodeDetails 1..1 → vatCodeDetail 1..U { vatCode String20, dateOfEntry date,
                         standardVatCode String9 }  (opt vatDesc)       XSD:205
    periods 1..U → period 1..U { startDatePeriod, startTimePeriod, endDatePeriod,
                         endTimePeriod }  (opt periodNumber, periodDesc)  XSD:227
    employees 1..U → employee 1..U { empID Id36, dateOfEntry date, timeOfEntry time,
                         firstName String50, surName String100 }  (opt employeeRole 0..U)  XSD:247
    articles 1..1 → article 1..U { artID Id36, dateOfEntry date, artDesc String999 }
                         (opt artGroupID)                               XSD:274
    basics 1..1 → basic 1..U { basicType String9, basicID Id36, basicDesc String999 }
                         (opt predefinedBasicID String9 — but (M) for basicType 10–13)  XSD:291
    location 1..U                                                       XSD:319
      streetAddress 1..U (same shape as company)
      cashregister 1..U { registerID String100 }  (opt regDesc)         XSD:338
        event 0..U  (M if available)                                    XSD:343
          eventID Id36 · eventType Id36 · empID Id36 · eventDate date · eventTime time
          (opt transID — (M) for 13010–13016, 13019, 13028; eventText; eventReport — (M) for 13008/13009)
        cashtransaction 0..U  (M if available)                          XSD:840
          the 14 XSD-mandatory + ctLine/payment (M) — as docs/SAFT-SUFFICIENCY.md §2–§4
```

The `cashtransaction`, `ctLine`, `payment`, `event`, `company`, `location` and `cashregister`
children are already tabulated element by element in `docs/SAFT-SUFFICIENCY.md`. That table is
machine-checked against this XSD by `tests/compliance/saft-sufficiency.test.ts` (`childrenOf`, :166).
It is not repeated here. `eventReport` (XSD:359, roughly 60 descendants) belongs to item 7.

**Simple types** (machine-read):

| Type | Facets |
|---|---|
| `Amount2decimals` | `decimal`, totalDigits 20, fractionDigits 2, **no minInclusive** |
| `Amount6decimals` | `decimal`, totalDigits 20, fractionDigits 6, **no minInclusive** |
| `Decimal8` | `decimal`, totalDigits 8, fractionDigits 3, **no minInclusive** in v1.0.4 (README §Correction 4) |
| `IdentificationString36` | string, 1..36 chars |
| `String9` / `20` / `50` / `100` / `999` / `9999` | string, **minLength 1** |
| `Countrycode` | 252-value enumeration |
| `Currencycode` | enumeration **`DKK` and `EUR` only** (residue R-D) |
| `Debitcredittype` | enumeration `C` / `D` |
| `Flag` | `xsd:boolean` |
| `Nonnegativeinteger3` | totalDigits 3 |
| `Reporttypestring` | enumeration `Z report` / `X report` |

Two consequences:
- **`minLength 1` everywhere means an empty element is schema-invalid.** That matches v2.0 O-2: omit
  the element, never emit `<x/>`.
- **The XSD accepts a negative amount.** It is the writer's job to refuse one: S-2 found the authority
  applies `abs()` and takes the sign from `amntTp`.

**Header semantics** (technical description v1.5.3 §2.2):
- `fiscalYear` is `YYYY` or `YYYY-YYYY`.
- `startDate` / `endDate` are the **financial year**, not the export window.
- `timeCreated` is in **Danish time, DST-adjusted**.
- `auditfileVersion` is *"the version number displayed in an XML annotation in top of the XSD"*.
  For us that is `1.0.4`; the sample's `1.0` predates it.

**File name** (v1.5.3 §1.5, and v1.0.9 `modules/validate_naming.py:27-104`):
- Pattern: `SAF-T Cash Register_<8-digit CVR>_<YYYYMMDDhhmmss>_<n>_<m>.xml`.
- v1.0.9 splits the name on `_`, so the spaces in the prefix are required. Each of `n` and `m` must
  be a single digit from 1 to 9.
- v2.0 O-4 allows a single file only, so the name always ends `_1_1`.

---

## 2. Mapping to today's schema

Classes:
- **NOW**: derivable now.
- **NOW†**: derivable now by a writer-side decision that the plan must log.
- **SCHEMA**: gap that needs a schema change, which this lane builds after `catalogue`'s first
  migration merges.
- **ITEM-5**: gap that needs staff.
- **CAT**: gap owned by lane `catalogue`.
- **ITEM-7**: reports.

| Element (mandatory) | Source today | Class |
|---|---|---|
| `header/curCode` | `journal_transaction.currency`, which is looser than the XSD (A:242-246). The writer must refuse anything other than DKK or EUR (R-D). | NOW |
| `header/dateCreated`, `timeCreated` | Export clock rendered with `copenhagenRendering` (`src/core/finalise.ts:469`, internal per D-111). | NOW |
| `header/softwareDesc`, `softwareVersion` | Product constants. `package.json` is `pos-all-in-one` `0.0.0`. | NOW† |
| `header/softwareCompanyName` | **Nowhere in the repo.** This is the supplier's legal name, a real-world fact. | **Value needed from human.** Never invent it. |
| `header/auditfileVersion` | `AUTHORITY_PINS.xsd` (`src/contract/types.ts:296`) → `1.0.4` | NOW |
| `header/fiscalYear`, `startDate`, `endDate` | No fiscal-year data on `company` (A:30-38). | SCHEMA (company fiscal-year start) |
| `company/companyIdent` | `company.cvr` (A:30-38) | NOW |
| `company/companyName` | `company.name` | NOW |
| `company/taxRegistrationCountry` | none (F-4) | SCHEMA |
| `company/streetAddress` (1..U) | none (F-4) | SCHEMA |
| `vatCodeDetail/vatCode` | `TaxRuleV1.vatCode` is **optional** (`src/core/tax.ts:106`). Otherwise synthesise it from `rateBasisPoints`. | NOW† (pointer rule: `ctLine/vat/vatCode` must then carry the same value) |
| `vatCodeDetail/dateOfEntry` | *"first time use of the VAT code by the cash register system"* (v1.5.3 §3.11) = `MIN(trans_date)` over lines that use the code. | NOW |
| `vatCodeDetail/standardVatCode` | Code list §3: `2500` bp → `1`, `0` → `0`. Any other rate: refuse. | NOW† (see S5-6) |
| `period` (start/end date and time) | none | SCHEMA. Either fiscal-year master data, or derive one period from the export request. Plan decision, logged. |
| `employee/empID` | `employee.emp_id` (A:66-74) | NOW |
| `employee/dateOfEntry`, `timeOfEntry`, `firstName`, `surName` | `employee.name` is one nullable field (F-6). v2.0 removes the `0001-01-01` fallback (O-1). | **ITEM-5** |
| `article/artID`, `dateOfEntry`, `artDesc` | `transaction_line.art_id` is nullable (A:337-357). No article table. | **CAT** |
| `basic` rows, type 11 (`transType`) | Closed vocabulary `SALE` / `FULL_CANCELLATION` / `PARTIAL_REFUND` (`TRANS_TYPE`, `src/core/finalise.ts:161-165`). `journal_transaction.saft_predefined_basic_id` is left **NULL** by 2b (`finalise.ts:155-159`). | NOW† as a **code constant** (3 rows with predefined `11xxx`). The 11xxx choice is S5-1. |
| `basic` rows, type 12 (`paymentType`) | `DISTINCT transaction_payment.payment_type`, with predefined from `transaction_payment.saft_predefined_basic_id`, which is **nullable** (`finalise.ts:1063, 1957`). There is no `basicDesc` source. | NOW for id and predefined *where populated*. **SCHEMA** for `basicDesc`, and for a NULL predefined (refuse). |
| `basic` rows, type 05 (`lineType`) | `DISTINCT transaction_line.line_type`. Free caller string, no description source. No predefined domain exists. | **SCHEMA** for `basicDesc` (or `catalogue`, if line types become catalogue data) |
| `basic` rows, type 13/06/14 (`eventType`) | `journal_event.saft_event_type`, which is the event type verbatim (populated by 2b, F-9). Predefined `13xxx` per `docs/SAFT-SUFFICIENCY.md` §7, which is a *proposal* and not a landed constant. | NOW† as a code constant. The mapping is S5-2. |
| `location/streetAddress` (1..U) | none (F-5). `location.name` exists for the optional `name`. | SCHEMA |
| `cashregister/registerID` | `cash_register.register_id` (A:48-63) | NOW |
| `event/eventID` | `journal_event.event_id`, UUID, 36 chars | NOW |
| `event/eventType` | `journal_event.saft_event_type`. Nullable column, populated today (F-9). | NOW; the NOT NULL is owed |
| `event/empID` | `journal_event.employee_id` → `employee.emp_id`. **Nullable**, and `finaliseSale`'s `employeeId` is optional (`finalise.ts:634`). | **F-7**: refuse, or S5-3 |
| `event/eventDate`, `eventTime` | `copenhagenRendering(occurred_at)` (R-C) | NOW |
| `event/transID` (M for 13012 etc.) | Reverse join `journal_transaction.event_id` | NOW |
| `event/eventReport` (M for 13008/13009) | — | ITEM-7. No 2b code writes report events. |
| `cashtransaction`: 14 mandatory elements, plus `ctLine` and `payment` | All columns NOT NULL (SAFT-SUFFICIENCY §2, V-8). Amounts go through `formatAmount(bigint)` (`src/format/canonical.ts:131`), which throws on a negative value. | NOW |
| `ctLine` mandatory: `nr`, `lineID`, `lineType`, `lineAmntIn`, `lineAmntEx`, `amntTp` | `transaction_line` | NOW |
| `ctLine/artID`, `qnt` ((M) for 11001, 11009, 11013, …: v1.0.9 `variables_value_test.py:337-466`) | Both nullable | CAT for `artID`. `qnt` is NOW where recorded. |
| `ctLine/vat/vatAmnt` (and the optional `vatPerc`, `vatBasAmnt`, `vatAmntTp`) | `deriveCtLineVat` (`src/core/tax.ts:410`, R-A) | NOW |
| `payment` mandatory: `paymentType`, `paidAmnt`, `empID` | `transaction_payment` | NOW |
| `payment/paymentRefID` ((M) for 12002/12003/12011; v2.0 O-7: unique per file) | `digital_payment_ref` | NOW (item 10 populates it) |
| `signature`, `keyVersion`, `certificateData` | See §5 | NOW |

**Cross-check against `docs/SAFT-SUFFICIENCY.md`.** The table agrees with F-4 to F-9. It adds four
things the sufficiency proof did not cover:
- **header** (out of AC-14's scope there);
- the type 05 and 12 `basicDesc` source;
- `standardVatCode`;
- the cross-type `basicID` uniqueness constraint.

**Guard that the writer unit must amend.** `tests/compliance/saft-sufficiency.test.ts:736-755`
asserts *"nothing under src/ emits SAF-T XML"*: `/<\?xml|<auditfile|<cashtransaction|createElement\(|XMLSerializer/`.
Item 16 is the item that retires D2. The first writer unit must narrow that guard (for example,
exempt `src/export/`) as a logged decision, not delete it silently.

**Ordering facts the writer depends on:**
- `nr` is one gap-free series per CVR across registers (A:124-127). v1.0.9 checks continuity across
  **all** registers in the file (`validate_value_test.py:233-291`). **An export filtered by register
  would fail; a contiguous date range of the whole CVR would not.**
- Within a register, emit transactions in chain order. `walkChain` (`src/signing/chain.ts:214`)
  already yields the links ordered, joined to `register_id`, `cvr` and `certificate_pem`.
- `readTransactionsByNr` (`src/journal/repository.ts:477`) gives numeric `nr` order per company.

---

## 3. Validation tooling: tested

**Constraints.** No Java and no xmllint on the machine. Python 3.12.10 is present. CI is
`ubuntu-latest` with setup-python 3.12 already present (`.github/workflows/ci.yml`). The package has
no XML or zip dependency today.

| Option | Verdict |
|---|---|
| **`xmllint-wasm` 5.3.0** (MIT, **zero deps**, libxml2 2.13.8 compiled to wasm, 778 KB) | ✅ **Recommended.** Pure wasm, so it behaves identically on Windows and Ubuntu with no system package. It is the same engine family as v1.0.9 (lxml / libxml2). The tests below were run. |
| Python `lxml` (already pinned `6.1.3` in CI for AC-7) | Viable. It is exactly v1.0.9's engine. But it adds a Python hop to a Node test, and the AC-7 leg already shows the skip-locally / fail-in-CI cost. Keep it for the v1.0.9 pipeline (§4), not for the primary XSD gate. |
| `libxmljs2` | ✗ Native addon (node-gyp / prebuilt binaries per platform). This is the dependency class the brief excludes. |
| `dotnet` `XmlSchemaSet` | ✗ Not tested. It would need a C# project and a .NET setup step in CI, a second runtime to gain what the wasm option already gives. |

**Run on this machine** (Node 24.19.0, scratch dir, script `t.mjs` / `t2.mjs` in the scratchpad):

| Case | Result |
|---|---|
| Authority sample, unmodified XSD, `preload: [{fileName: '<the w3.org URL>', contents: xmldsig}]` | **valid** (78 ms) |
| Same, import rewritten in memory to a local name | valid (50 ms). Not needed: the URL-named preload works unmodified. |
| No preload | **throws**: *"Failed to locate a schema … Skipping the import"* then a parser error at XSD:1141. Fails closed. |
| Bogus `ds:Signature` content, with preload | invalid. This proves the dsig schema is really loaded, not skipped. |
| `companyName` removed | invalid (*"Expected is companyName"*) |
| `amntTp` = `X` | invalid (enumeration) |
| `curCode` = `USD` | invalid (enumeration `DKK`, `EUR`) |
| `<headerComment/>` (empty optional) | invalid (minLength 1). This enforces v2.0 O-2. |
| `transAmntIn` = `1.005` | invalid (fractionDigits) |
| `basics` removed | invalid |
| `transAmntIn` negative; `vatPerc` = `-25.00` | **valid**. The XSD allows both, so the writer must guard. |

**Ubuntu CI is unproven** until a pushed head runs it. It is expected to be identical, since the
validator is wasm with no native code.

**Reading the schemas in tests.** Every needed entry is stored with method 8 (deflate) and **no data
descriptor**:
- `saf-t.zip` → `SAF-T.xsd`
- `ufst-xml-validation-v109.zip` → `ufst-xml-validation-v1.0.9/templates/xmldsig-core-schema.xsd`
- `saf-t-sample-export.zip` → the sample XML

So the existing `readFromZip` (`tests/compliance/saft-sufficiency.test.ts:76-99`, `zlib.inflateRawSync`,
which throws on a data descriptor) reads all three. **Recommendation:** move `readFromZip` into
`tests/support/`. Nothing needs vendoring, and `SHA256SUMS` is untouched.

**Memory.** The default is 256 pages (16 MiB). Large exports need `maxMemoryPages`. The validator is
a test and CI gate, not a production dependency, so it belongs in devDependencies.

---

## 4. Skattestyrelsen v1.0.9 pipeline

**What it is.** UFST's validation script v1.0.9 (archive dated 2026-06-12). Its `run_analysis`
(`main.py:791-833`) runs these checks in order:
1. naming;
2. structure (lxml `XMLSchema.assertValid` against its own `templates/SAF-T.xsd`, `main.py:85-86, 288`);
3. certificate (`modules/validate_certificate.py`, which can call `urlopen(ocsp_server, timeout=3)`
   at `:62`);
4. signature;
5. value (`modules/validate_value_test.py:510-527`).

The script's own README says it verifies **structure only and is not an approval** of a supplier's
system.

**Runtime.** Python ≥ 3.10 plus its `requirements.txt`. That file is **UTF-16 encoded** and pins
lxml 5.3.1, pandas 2.2.3, numpy 2.2.0, cryptography 44.0.1, openpyxl, XlsxWriter, requests, tqdm,
pyOpenSSL and `win32_setctime`. Its interactive `main.py` prompts and writes an XLSX file instead of
setting an exit code (`docs/AC-7-VERIFICATION.md` §1).

**How 2b's V-2 ran it.** The run is in CI, not just locally. On `origin/verify/2b-phase-202609301200`:
- **`tests/verify/v109_pipeline.py`** imports `XMLValidator` from `main.py` unmodified and calls
  `run_analysis(xml, delete_xml_file=False, write_report=False, run_value_test=True)`. It pre-writes
  `config.ini` (`language = en`) so the import-time prompt does not fire, and uses `XML_CATALOG_FILES`
  to map the xmldsig URL to the zip's `templates/` copy, which keeps the run offline. The protocol is
  a JSON job on stdin and a JSON report on stdout.
- **The CI step** (`ci.yml` diff on that branch) creates `python -m venv /tmp/v109venv`, unzips
  `requirements.txt`, runs `iconv -f UTF-16 -t UTF-8`, strips `win32*`, runs `pip install -r`, and
  exports `PYTHON_V109`.
- **The test** is `tests/verify/phase-2b-verifier.test.ts:368-412`, run via vitest on both legs.
  Green in run `36750485869` with *Signature check OK* and a tampered negative control failing.
- **The V-2 XML** was the authority's sample with its `cashtransaction`s replaced by ours. That is
  why the sample's `basics` (`100`, `101`, `104`, `501`) could not resolve our `transType` `SALE`.

**Runnable in CI? Yes. It is proven** by that run. Locally it should work (Python 3.12.10 is
installed, and the pins include Windows wheels), but that has not been re-run here: **unproven
locally**.

**Constraints for item 16:**
- **≥ 2 transactions per register.** v1.0.9 skips the first transaction of each register
  (`AC-7-VERIFICATION.md` §4).
- **The certificate check fails by design on the dev certificate** (`CERTIFICATE_NOT_TRUSTED_ISSUER`
  and others). Whitelist exactly those findings and nothing else.
- **The file name must follow the naming pattern**, or the naming check fails.

**O-20, precisely.** For each `cashtransaction`, v1.0.9 takes `transType`'s text and looks for a
`basic` whose **`basicID` equals it, regardless of `basicType`**, falling back to a match on
`basicDesc` (`variables.py:596-611`). Two findings follow:
- **No match** → `NO_RELATION_TO_BASICS_FOUND` (`validate_value_test.py:321-329`).
- **Match whose `predefinedBasicID` does not start `11`** → `WRONG_PREDEFINED_BASIC_USED`
  (`:431-442`; `CashTrans.correct_predefined_basic_totals = ['11']`, `variables_value_test.py:336`).
  A missing relation also counts as wrong.

The same lookup applies to the other pointers:

| Pointer | Required predefined prefix |
|---|---|
| `paymentType` | `12` |
| `eventType` | `06` / `13` / `14`, or anything starting `6` (`:170-205`) |
| `raiseType` | `10` |
| `lineType` | resolve only (no predefined domain) |

`predefinedBasicID` is "mandatory if available" on every `basic` of type 10–13
(`variables.py:436`). **To pass the value check, the file needs one `basic` per distinct value of
each pointer, each with a globally unique `basicID`, and types 10–13 carrying a correctly-prefixed
`predefinedBasicID`.**

---

## 5. Signing → export

| Export element | Source | Notes |
|---|---|---|
| `signature` | `journal_transaction.signature` (base64, 1..999) | Emit verbatim. No line wrapping is needed. The sample wraps, and v1.0.9 tolerates it, but we have no reason to. |
| `keyVersion` | `signing_key.key_version` via `journal_transaction.signing_key_id` (A:82-93) | The technical description says *"KeyVersion from OCES3 certificate"*. With a dev key it is our own string. What it must be for a real OCES3 certificate is unproven (S-2, the human's). |
| `certificateData` | `signing_key.certificate_pem` | The sample carries **PEM with BEGIN/END lines** (sample:379), and v1.0.9 parses `certificateData` text as a certificate (`validate_certificate.py:208-226`). The PEM column maps directly. |

**Signed-string consistency.** The 11 signed fields are `nr`, `transID`, date, time, `transType`,
`transAmntIn`, `transAmntEx`, `empID`, `companyIdent`, `registerID` and the previous signature
(CONTRACT §6, frozen). The writer must emit them **byte-identical to what was signed**:
- the stored `trans_date` / `trans_time` (never re-rendered; `walkChain` reads them with `to_char`);
- amounts via `formatAmount`;
- `companyIdent` = `company.cvr`.

**A cheap self-check:** recompute `canonicalMessage` from the emitted values and compare it with
`journal_transaction.signed_message`.

**Dev certificate only (S-2).**
- Private keys never touch the DB or disk (`src/signing/key-store.ts:10-15`).
- Tests generate an RSA-3072 key and a self-signed certificate in memory
  (`tests/signing/helpers/dev-certificates.ts:135, 194`). `.gitignore` excludes `*.pem` and `*.key`.
- `envPrivateKeyProvider` (`key-store.ts:103`) reads env vars and must **not** be used by export
  tests.
- **The writer itself needs no private key at all**: it only reads stored signatures and
  certificates. No research step opened a key file.

---

## 6. v2.0 deltas: plan notes only (D-90, D-112; re-pinning is S-5, the human's)

From `B1-V20-DELTA.md` §3, plus what the writer can already honour without re-pinning, because each
is compatible with v1.5.3:

- **O-1: no date fallback.** v2.0 deletes `0001-01-01` / `00:00:00`. Do **not** use a sentinel for
  the employee, article or vatCodeDetail `dateOfEntry`, even though v1.5.3 §1.4 still allows it.
  A sentinel would be valid under one pin and invalid under the other. Store real first-entry
  timestamps instead.
- **O-2: empty optional elements must be omitted.** The XSD's `minLength 1` already enforces this
  (§3).
- **O-3: dots as decimal separators.** `formatAmount` already does this.
- **O-4: a single export file.** File number is always `_1_1`. No multi-part export. Digital
  transfer is the only route named.
- **O-6: training transactions keep their `ctLine`s.** Never export a training sale header-only.
- **O-7: `paymentRefID` must be unique per payment within the file** (item 10). v1.0.9 already
  checks this (`validate_value_test.py:493-508`).
- **O-8: `auditfileSender` is (M) `0..1`**, needed only when the sender is not the data owner.
- **O-5** (drawer closings) belongs to the cash-drawer item. **O-9** is wording only.
- **No XSD change in v2.0.** The page still lists XSD v1.0.4.

---

## 7. S-5 candidates: listed, not resolved

Each is a place where an element's *meaning* is a legal reading with liability. The writer can be
built around each one, with the value supplied as a single logged constant or input.

- **S5-1: `transType` → `predefinedBasicID`.**
  - Does `SALE` map to 11001 *Kontantsalg* (paid at once, any tender) or to something else?
  - Does `FULL_CANCELLATION` / `PARTIAL_REFUND` map to 11009 *Korrektion*, 11013 *Returvarer* or
    11006 *Udbetaling ved retur*?
  - Why it matters: the code decides which "mandatory if available" rules the authority applies
    (11013 needs `ctLine` but not `payment`), and how a return is read.
  - `SAFT-SUFFICIENCY.md` §7 already proposes 11009 for corrections.
- **S5-2: `eventType` → `13xxx`.** The mapping table for our 10 event types is a proposal
  (`SAFT-SUFFICIENCY.md` §7). `system.clock_adjusted` has no code at all; 13999 is the only
  candidate.
- **S5-3: F-7, events with no operator.** Is a system pseudo-employee in `empID` an acceptable
  representation to the authority, or must every exported event name a human?
- **S5-4: which technical description is in force**, v1.5.3 or v2.0 (D-112). This decides whether
  the date sentinel is still lawful.
- **S5-5: export scope.** *"A consolidated XML file for the requested period"*: does one file have
  to cover every location and register of the CVR, and must it include training and voided
  transactions? (v2.0 O-6 implies training transactions are included.)
- **S5-6: `standardVatCode` 0.** Code list §3 maps 0 % to code `0`, citing both momsloven §13
  (exempt) and §34 (zero-rated). How a supply is classified is tax law, and that owner is
  `catalogue` or tax, not the writer.
- *Not S-5 but the human's:* the real OCES3 VOCES path and `keyVersion` semantics (**S-2**), and
  the supplier's legal name for `softwareCompanyName` (a real-world fact; never invent it).

---

## 8. Conventions for `src/export/` and `tests/export/`

**Module style:**
- ESM (`"type": "module"`); imports **without** `.js` extensions; `import type` required
  (`verbatimModuleSyntax`).
- TypeScript strict with `noUncheckedIndexedAccess`.
- No barrel or `exports` map. The public/internal boundary is documentation-only (D-111, B-3), so
  the new public entry needs a `docs/CONTRACT.md` mention.

**DB access:**
- Through the frozen `Db` port (`src/db/port.ts:17`): `query<T>(sql, params)` and `transaction`.
- `createDb()` returns PGlite when `DATABASE_URL` is unset and `pg` otherwise (:69).
- Row conventions: snake_case; int8 becomes `bigint`; `date` stays a `'YYYY-MM-DD'` string; numeric
  becomes a string; `timestamptz` becomes a `Date`.
- The writer is SELECT-only, so it passes `lint:append-only` (`tools/lint/no-journal-mutation.ts`).
- Reads can go through `appendOnly(db)` (`src/journal/append-only.ts:605`), as the repository does.

**Reusable reads:**
- `walkChain`
- `readTransactionsByNr`, `readTransactionLines` (:579), `readTransactionPayments` (:697)
- `readEventsForReplay` (:199)
- `deriveCtLineVat`, `formatAmount`, `canonicalMessage`

Nothing reads `company`, `location`, `cash_register`, `employee` or `signing_key` in bulk today. The
export needs its own SELECTs.

**Tests:**
- Vitest 4 (`vitest.config.ts`: `tests/**/*.test.ts`, node environment, `fileParallelism: false`,
  30 s timeout).
- Pattern from `tests/core/finalise.test.ts:11-80`: `afterAll(closeAll)`; `const db = await migratedDb()`.
- Real data comes from `tests/core/finalise-fixture.ts`:
  - `migratedDb` :228, `aSale` :265, `deps` :124, `installSigningKey` :190
  - CVR `12345678`; payment type `'101'` / 12001
- Corrections come from `tests/core/correction-fixture.ts`.
- `LEG` labels PGlite versus Postgres. Both legs run in CI.
- Byte-exact goldens need a `.gitattributes` `-text` exception, as `tests/receipt/golden/*.txt`
  already has.

**Ports for gap data (recommended).** The writer takes a `SaftMasterData`-style input covering:
- address and country
- fiscal year and periods
- employee details
- articles
- `basicDesc` for types 05 and 12
- the supplier's software identity

In production its unimplemented parts come back as **named gaps** (`F-4`, `F-5`, `F-6`, `CAT`), and
no XML claims validity. In tests, a fixture visibly marked as test data supplies them, which proves
the emitted file is XSD-valid now. This meets the BRIEF's *"explicit, tested gaps — never fabricated
values"* without leaving the XSD gate unrunnable until item 5.

---

## 9. Derivable-now vs gap

| Area | Now | Needs a decision (NOW†) | SCHEMA (this lane, after `catalogue`) | Other owner |
|---|---|---|---|---|
| header | curCode, dateCreated/timeCreated, auditfileVersion | softwareDesc and softwareVersion | fiscalYear, startDate, endDate | softwareCompanyName: **human** |
| company | companyIdent, companyName | — | taxRegistrationCountry, streetAddress | — |
| vatCodeDetails | dateOfEntry (first use) | vatCode, standardVatCode | — | S5-6 |
| periods | — | one period = request window? | fiscal year / periods | — |
| employees | empID | — | — | **item 5** (names, entry timestamps; F-6) |
| articles | — | — | — | **catalogue** |
| basics | type 11 (3 rows, constant), type 13 (constant), type 12 id + predefined where stored | 11xxx / 13xxx choice (S5-1, S5-2) | `basicDesc` for types 05/12; NULL payment predefined | — |
| location | name (opt), registerID | — | streetAddress (F-5) | — |
| event | eventID, eventType, eventDate/eventTime, transID | — | NOT NULL on `saft_event_type` (F-9) | empID when NULL (F-7 / S5-3); eventReport (item 7) |
| cashtransaction / ctLine / payment | all 16 mandatory elements plus ctLine/vat; signature fields | — | — | artID (catalogue); paymentRefID (item 10) |

## 10. Recommended validation approach

1. **Gate A (every push, both legs): xmllint-wasm.**
   - Validate the generated export against `SAF-T.xsd` read from `saf-t.zip`.
   - Supply `xmldsig-core-schema.xsd` from the v1.0.9 zip, preloaded under its w3.org URL. No
     vendoring, no schema rewrite.
   - Also validate the authority's sample, as a positive control for the harness itself.
   - Include at least one mutated file as a negative control.
   - In CI a failure is red. **Not proven on Ubuntu until the first push.**
2. **Gate B (CI step, lifted from the V-2 verify branch): v1.0.9 whole pipeline.**
   - Run it in its own venv over the generated file, named `SAF-T Cash Register_<cvr>_<ts>_1_1.xml`,
     with ≥ 2 transactions per register.
   - Assert: **zero findings** in the naming, structure, signature and value checks. The value
     check emits more than `NO_RELATION_*` / `WRONG_PREDEFINED_*`; it also emits
     `ELEMENT_NOT_FOUND_WHEN_EXPECTED`, `DUPLICATE_BASIC_IDS`, `DUPLICATE_PAYMENT_REF_IDS`,
     `NO_RELATION_TO_ARTICLES_FOUND`, `EVENT_REPORT_*` and `NOT_CONTINOUS_NUMBERING`
     (`validate_value_test.py:84-527`), and every one of them counts. Certificate findings are
     allowed only from the D-199 allow-list. *(Corrected 2026-10-01 after the DoR review: the earlier
     wording named only two finding classes.)*
   - Skip locally loudly; fail in CI (the `docs/AC-7-VERIFICATION.md` pattern).
3. **Writer-side guards the XSD cannot provide:**
   - no negative amounts;
   - currency must be DKK or EUR;
   - `basicID` unique across types;
   - every pointer resolves (`basics`, `vatCodeDetail`, `article`);
   - no empty element;
   - emitted signed fields reproduce `signed_message`.

## 11. Risks

- **R1.** Item 16 cannot reach *Done when* inside this lane. It depends on item 5 (F-6) and
  `catalogue` (articles). Expect a "done except named external gaps" state, and say so plainly.
- **R2.** The `basicID` namespace collision (§0.3). Free-text `lineType` / `paymentType` values
  could collide with each other or with `SALE` and the event-type strings. The writer must detect a
  collision and refuse, or the schema units must constrain these values.
- **R3.** A large export may exceed wasm memory and the in-memory string building. This is a
  validation-gate concern only. A streaming writer is a later optimisation; keep the API able to
  stream.
- **R4.** Gate B depends on an authority script that changes without notice (v1.0.9 superseded
  v1.0.8), on loose OCSP behaviour, and on its own pinned venv. Pin to the vendored zip only.
- **R5.** The D2 guard test goes red the moment the writer lands. Amend it deliberately and log it.
- **R6.** The sample export is not authoritative. Its `standardVatCode` of 25 contradicts the Code
  list and the technical description, and its `auditfileVersion` of 1.0 predates the XSD. Never
  copy values from it.

## 12. Open questions

1. **For the driver:** may this lane add `first_name`, `sur_name`, `date_of_entry` and
   `time_of_entry` to `employee`, or must it wait for item 5? The BRIEF says not to build a staff
   table; columns on the existing table are a grey area that could collide with item 5.
2. Should `basicDesc` for types 05 and 12 live in a new `saft_basic` master table (this lane) or in
   `catalogue`'s line-type and tender data?
3. Periods: are they fiscal-year master data, or one period derived from the export request?
   (Plan decision, to be logged.)
4. Should `vatCode` stay optional on `TaxRuleV1`, or should the writer synthesise it from the rate?
   (Plan decision. The pointer must stay consistent across the file.)
5. S5-1 to S5-6 (§7), and the supplier's legal name: these go to the human and the Danish advisor,
   bundled with U15.
