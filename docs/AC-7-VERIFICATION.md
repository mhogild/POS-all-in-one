# AC-7 — how the authority's scripts verify our signature, and where

**Owner:** build unit U-2 (item 2b). **Written:** 2026-09-03.
**Discharges:** `PLAN.md` §6 U-2 note 3 — *"U-2's first task is to decide and write down how AC-7
actually runs in CI … Either is acceptable; leaving it undecided is not."*

---

## 1. The decision

**AC-7 runs in CI as a wrapper harness around the authority's own verification code, imported
directly from the vendored zips — not as a re-implementation, and not by driving their `main.py`.**

This is PLAN §6 U-2's **option (a)**, taken at the *import* boundary rather than the *stdin*
boundary. The plan offered "a wrapper harness driving stdin and scraping output"; scraping stdout
from a process that never exits turned out to be unnecessary, because the part of each script that
actually decides whether a signature is acceptable is an importable, network-free module.

| | |
|---|---|
| **CI leg** (every push) | `tests/acceptance/authority-script.test.ts` → `tests/signing/authority/verify.py` |
| **What it runs** | `conventions.verify_signature.verify_signature` (krypterings) and `modules.conventions.verify_signature.SignatureVerificationStrategy` (v1.0.9), **unmodified**, extracted from the vendored zips to a temp dir per run |
| **What it feeds them** | A real two-register, six-transaction stream, signed by the real `DevKeySigningDriver` through the real `canonicalMessage` formatter |
| **Manual gate** | v1.0.9's full XML pipeline — see §4 |

### Why not drive `main.py`

Both entry points are hostile to automation, and each in its own way:

- **Krypterings-verifikationsscript** — `main.py` is an unbounded `while True: input()` loop that
  **never exits**. It reports success only through loguru, to **stderr**, as free text.
- **Validation script v1.0.9** — prompts for a language and a file path, then asks whether to delete
  its report, and emits an **XLSX file rather than an exit code**.

Scraping either is a test whose failure mode is a hang or a misparsed spreadsheet.

### Why the import boundary is not a re-implementation

The distinction matters, because option (b) in the plan was "scope the CI leg to a
re-implementation". This is not that. The bytes that decide acceptance are the authority's:

```
conventions/verify_signature.py        # krypterings  — 3 padding modes × 2 message forms
modules/conventions/verify_signature.py # v1.0.9      — 3 padding modes × 4 message forms
modules/conventions/variables.py        # v1.0.9      — Signature.full_message, the ;-join itself
```

Our harness supplies inputs and reads verdicts. It contains no verification logic of its own.

**The zips are never modified.** They are extracted to a temporary directory on each run and
deleted afterwards.

### The bonus this shape buys

Both scripts build the `;`-joined string **themselves**, from eleven separate field values, in their
own `Signature.full_message` property. So the harness hands over our **eleven field values** — taken
from their own columns, and for the amounts from the stored minor units through `formatAmount` —
alongside our **message**, and compares the authority's join against our formatter's output.

**Scope of that check, stated honestly:** it catches a **separator or ordering drift** between our
formatter and the authority's parser, on every CI run. It does **not** independently establish which
value belongs in which slot — the driver's own `FIELD_ORDER` list asserts that, and an error made
identically in both places would cancel out. What actually pins the slot semantics is the **S-2
reference vectors** in `tests/signing/canonical.test.ts`, whose messages were produced during a
spike that both authority scripts accepted.

---

## 2. What this proves — and, precisely, what it does not

> ⚠️ **Passing the authority's script is necessary and NOT sufficient, and this is the single most
> important sentence in this document.**

Both scripts try a **list** of (padding × message-form) combinations and return true on the first
that verifies. They therefore **accept the single-hash variant too**, reporting it as
`type was: encoded` (SPIKE.md §1). So:

| Question | Answered by |
|---|---|
| Is our signature in the set the authority accepts? | **This AC-7 harness.** |
| Did we pick the *right member* of that set — the frozen §4.4 construction? | **Only** byte-equality against the S-2 reference vectors, in `tests/signing/construction.test.ts`. |

**Neither test substitutes for the other.** Deleting either one silently removes half the guarantee.
`tests/acceptance/authority-script.test.ts` asserts the single-hash variant **is accepted**, on
purpose, so that the day an authority update changes that behaviour we learn it from a failing test
rather than from a comment that quietly went stale.

### Not covered by the CI leg

1. **v1.0.9's naming, structure, value and certificate checks.** Those operate on a SAF-T **XML
   document**. Item 2b ships **no XML writer** — SPEC §4 excludes it and PLAN §6 U-6 is a
   *sufficiency proof, not the writer*. Building a throwaway XML emitter inside U-2 purely to feed
   them would test an artifact the product does not have.
2. **The live-OCSP certificate path.** `modules/validate_certificate.py` performs
   `request.urlopen(ocsp_server, timeout=3)` **on every run**. It is never imported here. A CI gate
   that flakes on somebody else's OCSP responder is a gate that gets disabled, and a disabled gate
   is worse than an honest manual one.
3. **The three expected certificate findings** — `CERTIFICATE_NOT_TRUSTED_ISSUER`,
   `CERTIFICATE_OCSP_COMPLETE_ERROR`, `CERTIFICATE_NOT_VALID_YET`. These are properties of using a
   self-signed dev certificate (SPEC §4 defers a real OCES3 certificate deliberately) and are not
   signature findings. They will remain until a real certificate arrives as the second driver.

> **Update 2026-09-30 — phase verification V-2 ran items 1 and 3 outside CI, once.** On
> `verify/2b-phase-202609301200` (CI `36750485869`), Skattestyrelsen's **v1.0.9 whole pipeline** ran
> over a SAF-T file carrying our signatures: **Signature check OK**, and a tampered-signature negative
> control fails as it should. The **value check** reports `NO_RELATION_TO_BASICS_FOUND` /
> `WRONG_PREDEFINED_BASIC_USED` on `transType` for every transaction (no `basics` rows until item 16,
> O-20), and the **Certificate check** fails on the dev certificate, as item 3 above predicts. Both
> are routed, not fixed: **item 16 gates any real SAF-T export**, and a real OCES3 VOCES path is still
> unproven (D-109). This harness is verify-only and is **not** part of the CI leg on `main`.

---

## 3. Dependencies this adds to CI

```
python 3.12
cryptography==50.0.1
loguru==0.7.3
pandas==3.0.5
lxml==6.1.3
```

`cryptography` and `loguru` are what the krypterings core needs. `pandas` and `lxml` are pulled in
**transitively** by v1.0.9's `modules/conventions/variables.py`, which imports them at module level.

> ⚠️ **All four are pinned with `==`, and the pins are load-bearing (F-5, 2026-09-03).**
> AC-7's verdict is produced by **`cryptography`'s `public_key.verify`**. A future release that
> changed PKCS#1 v1.5 handling would either break the build for an unrelated reason or — far worse
> — **change what this gate accepts, silently, with no commit in this repository to point at.**
> The first CI run of this branch (`33798978368`) resolved these unpinned; they are now frozen at
> exactly the versions that were verified there. **Bumping any of them is a deliberate act, and the
> AC-7 leg must be re-run and its result recorded when it happens.**

The authority's own `requirements.txt` files are deliberately **not** used: v1.0.9's pins
`cryptography==44.0.1`, `numpy`, `openpyxl`, `XlsxWriter`, `pyOpenSSL`, `requests` and `tqdm`, none
of which the import path above touches, and its exact pins are more likely to lack a wheel than to
improve fidelity. The verification code itself uses only `public_key.verify`, `padding` and
`hashes` — but "uses a small API surface" is not the same as "is immune to a behaviour change in
it", which is why the pins above exist rather than a version range.

### If the leg cannot run

- **In CI it fails.** A leg that did not execute is **unproven**, never passed.
- **Locally it skips, loudly**, naming what is missing, so a contributor without Python can still
  run `npm run check`. The skip prints `This leg is UNPROVEN on this machine`.

---

## 4. The manual gate — v1.0.9's full XML pipeline

Kept as a documented manual step, to be re-run **whenever the §4.4 construction changes or the
signature-guideline pin moves**. This is S-2's method, recorded so it is repeatable:

1. Extract `tools/authority/saf-t-sample-export.zip` (3 transactions, one register).
2. Re-sign its transactions with a dev key, chaining `0` → sig1 → sig2, and replace its
   `certificateData` with the matching certificate.
3. Extract `tools/authority/ufst-xml-validation-v109.zip`, `pip install -r requirements.txt`.
4. `cd` into the script directory and `python main.py`, answering `en` and then the path to the XML.
5. Read the generated `NOK_….xlsx`: the row that matters is **`Signature check`**, which must read
   **`OK`**. Tolerate exactly the three certificate findings listed in §2.

> ⚠️ **The fixture must carry ≥2 transactions per register.** v1.0.9 seeds `prev_signature = "0"`,
> **skips the first transaction of every register** and starts at the second
> (`modules/validate_signature.py`). With a one-transaction fixture it verifies **nothing** and
> reports `OK`. AC-6's literal-`0` chain head is therefore *not* testable through v1.0.9 at all —
> the krypterings script is what proves it, and it does so in CI.

**Status:** run by S-2 on 2026-09-02 and green (`Signature check │ OK`). Not re-run by U-2 — the
construction has not changed, and U-2 changed no input to it.

---

## 5. Reversal cost

Low. If the full XML pipeline is later wanted in CI — most naturally once the SAF-T writer ships as
its own roadmap item (E-10) — the harness in `tests/signing/authority/verify.py` is unaffected and
the pipeline is added alongside it, with the OCSP module stubbed or the network findings whitelisted.
Nothing here forecloses that.
