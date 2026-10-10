# Offline numbering and signing: RESEARCH (item 13 groundwork, lane `saft`, D-232)

Read-only. Every legal reading cited here is **already recorded** in the project, with its grade.
Anything not recorded is tagged **S-5** (§5). Grades follow `FIELD-CONTRACT.md:22`: **A** = verbatim
provision text; **A/B** and **B** = guideline, FAQ or authority tooling.

## 1. The current mechanism (facts)

| # | Fact | Source |
|---|---|---|
| F1 | `nr` is taken from a single per-company counter row with `SELECT … FOR UPDATE` / `UPDATE … RETURNING`, inside the finalisation transaction. There is no sequence and no advisory lock. | `src/numbering/counter-allocator.ts:9-34`; `db/migrations/0001_event_core.sql:124`; CONTRACT §7.6 (`docs/CONTRACT.md:920-929`) |
| F2 | `nr` is unique per company, and the database requires plain digits. | `0001:290` `UNIQUE (company_id, nr)`; `0002:465,471,477` `CHECK (nr ~ '^[1-9][0-9]*$')` |
| F3 | `allocate` is called exactly once per finalisation, at step 1. The chain tip is read **after** it. | `src/core/finalise.ts:1619`; module note `:16-57` |
| F4 | `nr` is field 2 of the eleven signed fields: `previousSignature;nr;transID;…;companyIdent`. | `src/format/canonical.ts:179-191` |
| F5 | The chain is per `(company, register)`. Its tip is "the link nothing else points at" within a `chain_segment`, and is never `max(nr)`. Forks are refused by `UNIQUE (chain_segment_id, previous_signature)` and by the cross-segment partial index. | `src/signing/chain.ts:294-305`; `0001:296`; CONTRACT §3.3 (`:400-433`) |
| F6 | `occurredAt` (UTC) is the truth. `transDate`/`transTime` are its Copenhagen rendering and are signed. Nothing orders by timestamp; **`nr` and the chain are the only orderings**. | `finalise.ts:454-469`; CONTRACT §3.3 `:402-410` |
| F7 | Replay pass 2 materialises in numeric `nr` order. It justifies this by "every finalisation under one CVR serialises on the counter row lock". It refuses a correction whose `nr` ≤ its original's (`correction-precedes-its-original`) and a duplicate `nr`. It moves the counter forward to `max(nr)+1`. | `src/core/replay.ts:38-46, 297-306, 323, 476-487, 527-530` |
| F8 | The export writes each register's transactions **in chain order** and reads the window by the Copenhagen date of `occurred_at`. Our own continuity refusal (J-40/J-41, D-313) requires plain digits and the sorted distinct `nr`s to step by exactly 1. It has no dash fallback. | `src/export/assemble.ts:165-189, 368`; `src/export/read.ts:297` |
| F9 | The allocator sits behind a port so that Milestone 3 can swap the strategy. `NumberAllocator.allocate(tx, companyId)` is frozen, and widening it is an escalation. `FinaliseDeps.allocator` is a `CounterNumberAllocator`. | `src/numbering/port.ts`; `finalise.ts:741-742` |

## 2. What the authority's validator actually checks (v1.0.9, read from the zip in memory)

- **V1, whole-file continuity.** `__check_continous_numbering_in_cash_tran` (`validate_value_test.py:233-291`, called at `:516`) pools every register's transactions. It de-duplicates on `nr_fl`, sorts, and requires +1 steps with `TOLERANCE = 1e-3` (`variables_value_test.py:16`). The first `nr` need not be 1.
- **V2, `nr_fl`.** This is `convert_nr(nr)` (`variables_value_test.py:358, 419-439`), which uses `float(nr)` when that parses. For a non-numeric value it **concatenates every digit**, so `"101-12"` becomes 10112 and `"12-3"` and `"1-23"` both become 123. A comma is an error.
- **V3, the parallel-registers duplicate threshold** (`:239-251`). This runs only with more than one register. If (duplicates on `nr_fl`) / (the smallest register's transaction count) is above `DUPLICATE_THRESHOLD = 0.9` (`:11`), it logs `CONTINOUS_NUMBERING_PR_CASH_REGISTER` and **returns**. Plain per-register series `1,2,3…` on two registers of equal volume score 1.0 and trip it.
- **V4, the dash fallback** (`:265-291`). It runs **only if V1 failed**. It de-duplicates on `nr_fl_dash` (the part after the last `-`, `variables_value_test.py:413-417`), sorts, and requires +1 steps. **If the fallback has no errors, the file passes.** Because it de-duplicates **across registers**, it accepts per-register suffix series only when **their union is contiguous**. A hole in one register is hidden whenever another register used that suffix.
- **V5.** A per-register check, `__check_continous_numbering_in_cash_tran_pr_cash_register` (`:197-209`), exists but is **never called**. Its error log is commented out.
- **V6, signatures.** These are verified per `registerID`, in document order, from seed `"0"` (`validate_signature.py:53-101`; grouping in `main.py:638-652`). Nothing in the signature check compares `nr` order with chain order.
- **V7.** The XSD types `nr` as `IdentificationString36`, any 1–36 characters (`templates/SAF-T.xsd:843, 1559-1563`). The digits-only rule is **ours** (F2), not the schema's.

**Reading of V4, technical only.** The authority's own tool contains an accommodation for dash-prefixed
`nr` values. This is evidence of practice, not of law. It accepts per-register series **only if the
suffix union is contiguous**. In a date-window export of registers with different volumes (A holds
501–560, B holds 30–45) the union has a hole and the file **fails**. Per-register series pass V4
only when every series in the file starts at the same base.

## 3. Recorded legal readings (with grades)

| Reading | Grade | Source |
|---|---|---|
| § 64 stk. 1 nr. 2 litra b: *"Et fortløbende transaktionsnummer, som skal være unikt for den erhvervsdrivende (pr. cvr-nummer)."* | **A** (verbatim) | `CONFIRMATIONS.md:94` |
| J-04: the number is unique **per CVR**, not per (CVR, register). SAF-T adds "unique, sequential **within a journal**". | **A** | `CONFIRMATIONS.md:130, 197` |
| D-04: "A per-register-only number would breach § 64." The number is per CVR; the chain is per register. | A (scope) | `CONFIRMATIONS.md:439`; X-02 `FIELD-CONTRACT.md:174` (A/B) |
| J-10: the signature is created *"when finalizing the transaction. Not by batch processing."* | **A/B** | `CONFIRMATIONS.md:136`; `FIELD-CONTRACT.md:61` |
| X-03: finalisation within one register is inherently serialised. | B | `FIELD-CONTRACT.md:175` |
| X-05: either the supplier's or the trader's certificate, never both. The trader's own certificate is *recommended* for offline solutions that are not cloud-connected. | **B** | `CONFIRMATIONS.md:362`; `FIELD-CONTRACT.md:177` |
| R-06: `nr` is **not** required on a kassebon. A simplified invoice may number "based on one or more series". This relaxes presentation only, **not** J-04. | A/B (item 1, not re-read) | `FIELD-CONTRACT.md:109`; `CONFIRMATIONS.md:55` |
| **"Gap-free" is unsourced.** No source in the record says *fortløbende* forbids gaps (U19). J-04's "with no gaps" wording rests on AC-5, not on a provision. | open | `event-core-sale-contract/RESEARCH.md:209` |
| D-186: on a PGlite till the database cannot stop its owner. The control is triggers plus signature-chain detection, and it is temporary. Item 13 must revisit it. | the human's call; legal sufficiency is S-5 | `DECISIONS.md` D-186; D-211, D-214 |

**What follows for signing.** The chain scope (X-02) is local to one register, and v1.0.9 verifies it per
register (V6). An offline till that is the **sole writer** for its register always knows its own tip.
**Signing offline is therefore not the hard part.** What it needs is a key on the till: X-05 permits one,
but custody is item 9 and an **S-2** matter. **Numbering is the hard part** (ROADMAP item 13, U7).

## 4. Candidate designs

**The trilemma (the main finding).** A per-CVR series that v1.0.9 accepts as contiguous (V1), offline
finalisation, and date-bounded export windows cannot all hold at once. Offline finalisation either
reserves numbers (any unused reservation is a hole, and if refilled it lands on a later date) or
numbers per register (V4 then fails date windows unless series restart together). Each design gives
up one leg:

| Design | How it passes v1.0.9 | Leg it gives up | Breaks |
|---|---|---|---|
| **D1. Per-register leased blocks, with return and fill-before-advance.** Each register holds a lease `[k, k+B)` granted while online and consumes `nr` from it. On sync it returns the unused tail, and the server hands returned numbers out first. | V1 passes once every lease is used or returned (the series is contiguous at quiescence). **Date windows fail** whenever a refilled number lands on a later date. Passes when the period is bounded by `nr` below the low-water mark (LWM). | Date-bounded periods (**S5-19**) and chronological order (**S5-17**) | **AC-2/replay:** F7's "nr order = finalisation order" stops holding, and a correction can get a lower `nr` than its original, so replay refuses it at `:476`. **J-15/D-313:** `NR_NOT_CONTINUOUS` fires routinely on date windows. **Export:** must move to `nr`-bounded periods. **Chain:** unaffected (F5, V6). **`occurredAt`:** inversions of hours, not milliseconds. **Dead till:** its unused tail is a permanent hole (**S5-18**). **Detection:** refill hides tail truncation (§6). |
| **D1′. Leased blocks without refill.** Unused leases stay as holes. | **Fails V1** whenever a lease is partly used. Viable only if U19 permits gaps **and** the authority stops rejecting holes. | Contiguity | Every export after a partial lease is refused (D-313). Not viable today. |
| **D2. Per-register dash prefix**, `RRR-n`. A fixed-width register prefix (fixed width so V2 cannot collide and trip V3); each register numbers 1, 2, 3… | Passes only through the V4 fallback, and only if the suffix union is contiguous. That holds for a full-history file, and **fails date windows** of uneven registers (§2). | Per-CVR series (**S5-20**) | **F2's CHECK** (`0002:465-477`) and our refusal (F8) both refuse it, so it needs a migration. The counter becomes per register. `compareNr` order means nothing across registers, so replay pass 2 needs a new order. V4 **hides** per-register holes, so our export must check each series itself. |
| **D2′. Dash prefix with a daily reset**, `RRR.YYYYMMDD-n`. The suffix restarts at 1 per register per Copenhagen business day. | Passes V4 for **whole-day** windows: every register-day starts at 1, so the union is 1..max. Needs no coordination at all, and D-313's midnight race goes away. | Per-CVR series and a non-resetting number (**S5-20, S5-21**) | Everything D2 breaks, plus a 36-character budget (fits). **The largest legal reach.** |
| **D3. Deferred numbering at sync.** The till records the sale, and `nr` plus the signature are assigned when it reconnects. | Would pass V1. | J-10 (signing at finalisation) | **Excluded by recorded readings.** `nr` is inside the signed string (F4), so the signature must also wait. That is batch signing, which J-10 (A/B) forbids. A provisional signature followed by a re-sign rewrites an append-only row (O-4, `0003`) and is the manipulation pattern § 64 stk. 2–3 prohibits (J-14, A). `event-core-sale-contract/RESEARCH.md:72-75` reached the same verdict. |
| **D4. Local register-scoped counters, plain digits.** | Duplicates trip V3 (score > 0.9) and `UNIQUE (company_id, nr)`. The interleaved variant (`nr ≡ i mod N`) is unique but has holes whenever volumes differ, so V1 fails. | Per-CVR uniqueness | **Excluded by J-04/D-04 (A).** |
| **D5. Single-register CVR: the counter lives on the till.** One register is the only allocator. | V1 passes trivially, and date windows pass because `nr` follows time on one till. | none | Needs a sync path in which the server never allocates for that CVR. Replay is unchanged. The scope is only cafés with one till; D-186 detection becomes the only control while offline. |

## 5. Unknowns, all S-5 (Danish advisor; the build rests on them as marked)

Readings already recorded: J-04 (A), D-04 (A), J-10 (A/B), X-05 (B), R-06 (A/B). **Everything below is unrecorded and must not be decided by the team.**

- **S5-17.** May the per-CVR *fortløbende* number be **non-chronological**, so that a higher `nr` carries an earlier `transDate`? D-313 already accepts inversions of milliseconds; D1 creates inversions of hours. *D1 rests on yes.*
- **S5-18.** Is a **leased-but-unused range** a gap that breaches litra b, and does it still count as one if it is journalled as abandoned (a dead till)? This is U19 restated for leases. *D1 rests on there being no such range in normal operation; the dead-till case rests on this question.*
- **S5-19.** May a SAF-T export requested "for a period" be **bounded by `nr`** (the LWM), with header dates taken from what the file holds, rather than by calendar dates? *D1's export rests on yes.*
- **S5-20.** May a register **number in its own series** under one CVR (`RRR-n`), given D-04's reading that a per-register-only number breaches § 64? Does a string that is unique per CVR satisfy *unikt … pr. cvr-nummer* when the *fortløbende* part is per register? *D2 and D2′ rest on yes.*
- **S5-21.** Is a number whose series **restarts daily** (inside a string that is unique per CVR) *fortløbende*? *D2′ only.*
- **S5-22.** Does "finalising the transaction" (J-10) permit a sale captured offline to be finalised at sync? *This is asked only to close D3 formally; the build does not rest on it.*
- **S5-23.** Must an offline till sign with the **trader's own** certificate (X-05's recommendation), or may it hold the supplier's? *Custody is S-2 and item 9's in any case.*
- **S5-24.** Is D-186's detection-only control on a PGlite till sufficient **while that till is the system of record for an offline period** (§ 64 stk. 2–3; bogføringsloven § 15 nr. 1–2)? This extends the D-186 question that is already open for the advisor.

## 6. O-4 / D-186 implications

- Every design makes the till's PGlite journal the **system of record for its offline period**. O-4's Postgres role split (`0004`) does not apply there, and D-186's temporary control becomes the only control (**S5-24**). D5 and D1 do not change this; they are about numbering.
- **The server should verify on ingest:** walk the chain (`walkSegment`) and verify every signature against the certificate (`verifyAgainstCertificate`) before accepting synced rows. This strengthens D-186's detection and needs no new legal reading.
- **Refill trades away a detection signal.** Today, deleting a finalised sale leaves an `nr` hole. Under D1, a till that truncates its offline chain tail and reports those numbers as "unused" gets them refilled, and **no hole remains**. D2 and D2′ hide the same truncation. That is a **security decision in substance (S-1 shape)**: it must go to the human before any lease or refill unit is built. In-process spikes do not trigger it.
- A signing key on the till is **S-2** (item 9). Spikes use the existing dev key only.

## 7. U7 status after this research

**Narrowed, not closed.** Signing offline is shown to be tractable, because the chain is per register
and local (X-02, V6), given an S-2-gated key on the till. Numbering is reduced to a stated trilemma
with five candidates and their v1.0.9 behaviour read from source. D3 and D4 are excluded by recorded
readings. D1 (multi-register) and D5 (single-register) remain, each pending spikes and S5-17…S5-19.
D2/D2′ are kept as the fallback if S5-20 comes back favourable. U19 is still open and is now split
into S5-18 and S5-20.
