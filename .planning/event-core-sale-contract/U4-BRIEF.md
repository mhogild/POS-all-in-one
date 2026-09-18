# U-4 BRIEF: event log, finalisation, replay, projections, money and tax, corrections

**Level 3 artifact · item 2b · wave C · owner: tech-lead** · written 2026-09-15
**Builds on:** `main` @ `305276c` (U-0, U-1, U-2, U-3, U-5, U-6 merged) **plus** U-S1
(`origin/build/2b-us1-schema` @ `f43beb8`: migration `0002`, contract **1.3.0**; CI run
`35019419992` green on both legs; final review still pending).
**Governing text, in precedence order:** `docs/CONTRACT.md` 1.3.0 (U-S1 branch) → `PLAN.md` §4/§6/§8
→ `.planning/DECISIONS.md` → this brief. If this brief contradicts the contract, the contract wins.
Report the contradiction. Do not pick one side quietly.

> **Why this brief exists.** PLAN §6 U-4 fits in five lines. The obligations routed to U-4 during the
> run are spread across 90 decisions, six source docstrings, one migration header and two compliance
> documents. D-55 opened a register for them and rated itself "medium that it is complete". This
> brief is that register, finished, with an acceptance test on every row. **U-4 is not done until
> every row in §3 has a passing test that fails when its guarantee is removed** (D-51: mutation-test
> the headline assertion).

---

## 1. Scope

### 1.1 Owned files (PLAN §6 U-4)

`src/core/money.ts` · `src/core/tax.ts` · `src/core/finalise.ts` · `src/core/replay.ts` ·
`src/core/projections/*.ts` · `src/core/correction.ts` · `tests/core/**` · `tests/acceptance/replay.test.ts`

### 1.2 Ownership grants beyond the PLAN list (decided here, tech-lead)

| Grant | Why | Limit |
|---|---|---|
| `src/core/events.ts` (new) | Holds the pinned `sale.finalised` / `correction.recorded` **payload v1** type and its runtime validator. §7 R-3 explains why the payload is load-bearing. D-44 refused to pin a jsonb shape in prose, so it gets pinned by a type, a validator and a test. | New file only |
| `src/core/receipt-source.ts` (new) | One builder from payload to `ReceiptSource`, shared by finalise, replay and AC-3 re-derivation. Without it the same mapping gets written three times, and F-3 (the `null` optional) came from exactly that. | New file only |
| `docs/CONTRACT.md` + `CONTRACT_VERSION` in `src/contract/types.ts` | Payload v1, the replay order and projection semantics are caller-visible contract. D-54 applies: a decision recorded only in `DECISIONS.md` goes stale. | **Additive sections and a minor version bump only.** No existing sentence may be changed. |
| Doc comment of `readEventsForReplay`, `src/journal/repository.ts:145-170` | That comment says "the decision is U-4's … change this function, not reorder in memory". §7 R-1 decides the question without changing the query, and the comment must say so. | **Comment only.** Any SQL change there is an escalation to tech-lead. |

### 1.3 Explicitly NOT owned, and not to be "fixed in passing"

`src/journal/**`, `src/signing/**`, `src/numbering/**`, `src/receipt/**`, `src/format/**`,
`db/migrations/**`, `tests/receipt/fixture.ts` and `tests/signing/helpers/journal-fixture.ts`. Both
fixtures say *"THIS IS NOT U-4's FINALISATION"* and must stay fixtures (`tests/receipt/fixture.ts:13-14`).
Also `tests/numbering/counter-allocator.test.ts:499` (*"BURNS A NUMBER…"*): it asserts an
allocator-level hazard, and U-4's guard lives in finalise, so that test must stay green.
A needed change to any of these files goes to tech-lead as an escalation, never as an edit.

### 1.4 Out of scope for 2b (routed, do not build)

X/Z reports and `report.*` events (item 7) · catalogue import validation (item 3, D-60 (9)) ·
qnt × unit-price arithmetic (item 3, since U-4 receives line amounts in minor units) · cash rounding
(tender item) · mixed-direction exchanges inside one sale (later item) · offline finalisation and
`nr` strategy (U7, Milestone 3) · certificate rotation and new chain segments beyond a register's
first (U16) · production key storage (**D-56: an S-1/S-2 stop when it comes**) · SAF-T XML writer
(item 16).

---

## 2. The fixed finalisation order, against contract 1.3.0

`CONTRACT.md` §7.4 and D-14: **allocate `nr` → format canonical → sign → render → append journal row
(with digest and renderer version) → append `rendered_receipt` → project**, in **one** transaction,
at finalisation, never batched (J-10). D-85 adds an ingress step in front. The signatures below are
the merged code on the U-S1 branch.

### 2.0 The entry point U-4b defines

```ts
// src/core/finalise.ts (U-4b)
export interface FinaliseDeps {
  readonly allocator: CounterNumberAllocator;          // src/numbering/counter-allocator.ts:99 (narrowed, D-11)
  readonly signerFor: (tx: Db) => SigningPort & { currentKeyId(companyId: string, cashRegisterId: string): Promise<string> };
  readonly now: () => Date;                            // finalised_at only
}
export async function finaliseSale(db: Db, deps: FinaliseDeps, input: FinaliseSaleInput): Promise<FinalisationResult>;
```

`signerFor` is a **factory over `tx`**, typically
`(tx) => new DevKeySigningDriver(new DbSigningKeyStore(tx), keys)`. It is not a signer built once over
the driver handle. See §7 R-2 and spike **S-3**. No code that loads a key may appear in `src/core`.

### 2.1 The steps

| # | Step | Call (file:line, U-S1 branch) | Rules that bind this step |
|---|---|---|---|
| **I-1** | **Ingress: NFC** | `String.prototype.normalize('NFC')` on **every** caller-supplied text field (line description, art id, tender label, payment refs, any free text that reaches the journal) | **D-85.** Runs **before allocation and before signing.** `canonical.ts` stays unchanged and still signs verbatim. |
| **I-2** | **Ingress: validate and compute** | `src/core/money.ts`, `src/core/tax.ts` (U-4a) | Refuse, before any number is drawn: a non-`bigint` amount (NF-3) · a negative magnitude (P-D7, `types.ts:78-83`, CONTRACT §7.1) · a non-canonical or duplicate line/payment `nr` (`^[1-9][0-9]*$`, D-92) · `trainingId` that is not a boolean (D-91 (5)) · `transType` outside 1..36 (D-65) · a sale line that is not `C` (§7 R-9) · Σ payments ≠ header in (§7 R-8) · a tax rule that is not JSON-plain or lacks `label` (D-35, D-60 (10)). VAT is computed per line, and the rule as applied is recorded on the line (AC-3). |
| **I-3** | `db.transaction(async (tx) => …)` | `Db.transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>`, `src/db/port.ts:17-20` | Every step below uses `tx`. Isolation is left at READ COMMITTED (D-19, CONTRACT §7.6). A retry repeats the **whole** transaction. |
| **I-4** | **Idempotency pre-check** | `readTransactionByEventId(tx, eventId)`, `repository.ts:383` | If the row exists, return it. **No allocation, no signing.** A client retry after a lost response must not burn a number (§3 O-27). |
| **I-5** | **Resolve context inside `tx`** | `SELECT cvr FROM company` · `register_id FROM cash_register` · the **one** open `chain_segment` (`closed_at IS NULL`) for the register · `chainTipSignature(tx, chainSegmentId): Promise<string>`, `chain.ts:306` | `companyIdent` = **`company.cvr` read here** and never a value derived from the certificate (AC-10). If the register has no segment, open its first with `seed_signature = CHAIN_HEAD_SEED` (`'0'`). If it has segments but none is open, or more than one is open, **throw** (U16 is not ours to resolve). |
| **1** | **Allocate `nr`** | `deps.allocator.allocate(tx, companyId): Promise<ConsecutiveNumber>`, `counter-allocator.ts:99-101` | **Exactly once** per finalisation (`numbering/port.ts:19-35`). |
| **2** | **Format canonical** | `canonicalMessage(fields: CanonicalTransactionFields): string`, `canonical.ts:153` | `transDate`/`transTime` are the **Europe/Copenhagen rendering of the `sale.finalised` event's `occurredAt`**, produced once here and never re-rendered (§7 R-4). `signedMessage` is persisted verbatim (P-D8). |
| **3** | **Sign** | `signer = deps.signerFor(tx)` · `signingKeyId = await signer.currentKeyId(companyId, cashRegisterId)`, `dev-key-driver.ts:254` · `issued = await signer.sign(companyId, cashRegisterId, message): Promise<IssuedSignature>`, `dev-key-driver.ts:221` / `signing/port.ts:61-64` | **Bind the key id to the key that signed.** `sign` and `currentKeyId` each call `resolveCurrent` separately, so a rotation between the two calls would record the wrong key. Assert that `issued.keyVersion` equals the `key_version` of `signingKeyId`, and that `signingKeyId` equals the open segment's `signing_key_id`. Then `verifyAgainstCertificate` (`dev-key-driver.ts:128`) runs **before** append, so an unverifiable signature can never be persisted (§3 O-22). |
| **4** | **Render** | `render(input: ReceiptSource): RenderedReceipt`, `render.ts:1282` → `{ bytes, contentType, rendererVersion, digest }` | `ReceiptSource` is built by `src/core/receipt-source.ts` from the **payload value object** (§7 R-3). This is signed data that has not yet been inserted (D-14, D-46). `correctsTransactionNr` is resolved by U-4 (`render.ts:256`). |
| **5a** | **Append the event** | `append(tx, event: JournalEventInput): Promise<AppendResult>`, `repository.ts:107` | `sale.finalised` / `correction.recorded`, `payload` = **payload v1** (§7 R-3), `saftEventType` populated (F-9, §7 R-10). It must come first because `journal_transaction.event_id` is an FK. **`inserted: false` → throw**, which rolls back and returns the number (§3 O-27). |
| **5b** | **Append the journal row with digest and renderer version** | `appendTransaction(tx, JournalTransactionInput): Promise<AppendResult>`, `repository.ts:316` | `receiptDigest: rendered.digest` **and** `receiptRendererVersion: rendered.rendererVersion`, both at INSERT and never afterwards (D-14, D-76, `CHECK` null-together). Also `trainingId` explicit, `startedAt` from `sale.started` when one exists (J-05), `finalisedAt: deps.now()`, plus `signedMessage`, `signingKeyId`, `chainSegmentId`, `previousSignature`. `inserted: false` → throw. |
| **5c** | Append lines and tenders | `appendTransactionLine(tx, TransactionLineInput)`, `repository.ts:490` · `appendTransactionPayment(tx, TransactionPaymentInput)`, `repository.ts:600` | `nr` minted `'1'…'n'` (D-92). `taxRule` JSON-plain with `label`. Payment `nr` required (0002 §2). Any `inserted: false` → throw. |
| **6** | **Append `rendered_receipt`** | `appendRenderedReceipt(tx, { id, transactionId, rendered }): Promise<{ inserted: boolean }>`, `store.ts:105` | Runs after 5b because of the FK (CONTRACT §7.4). |
| **7** | **Project** | `src/core/projections/*.ts` (U-4c) | Recompute the affected projection keys from journal rows inside `tx` (§7 R-7). Projections are pure and synchronous (P-D4). |
| **8** | Commit | none | Then `verifyStoredReceipt(db, transactionId)` (`store.ts:314`, strict by default, D-86) must return `'intact'`. |

**No raw `INSERT` in `src/core`.** Every journal write goes through `repository.ts` / `store.ts`
(P-D9, D-20), so every write carries its `ON CONFLICT … DO NOTHING` (CONTRACT §3.4). The
append-only lint (`tools/lint/no-journal-mutation.ts`, roots `src`, `db`) scans `src/core`
automatically. Projection upserts on `proj_*` tables are legal (CONTRACT §7.5), and U-4c must show
that the guard does not false-positive on them.

---

## 3. The obligations register

Sources: `DECISIONS.md` line numbers are on `main` @ `305276c`. File:line references are on the
U-S1 branch @ `f43beb8`. **"Test"** names the acceptance test that proves the row. Each test must
fail when its guarantee is removed. Test names are binding; file placement is the coder's choice
under `tests/core/**`.

| # | Obligation | Source | Acceptance test that proves it | Sub-unit |
|---|---|---|---|---|
| **O-1** | AC-6's literal-`0` chain head is enforced **by the writer**. `walkChain` accepts a non-`0` seed, so U-2 cannot enforce it. | D-55 (1), DECISIONS:1146 · migration 0001 lines 97-99 | `first-finalisation-on-a-register-seeds-with-literal-0`: a fresh register's first transaction has `previous_signature = '0'` and its segment `seed_signature = '0'`. `refuses-to-finalise-into-a-first-segment-seeded-non-zero`: throws, and no number is consumed. | b |
| **O-2** | AC-10: `companyIdent` comes from `company.cvr` and never from the certificate. | D-55 (2), DECISIONS:1150 · V-5 caveat DECISIONS:1125-1132 | `companyIdent-is-company-cvr-not-certificate-identity`: the certificate's `organizationIdentifier` carries a **different numeric 8-digit CVR** (the collapse `COMPANY_IDENT_PATTERN` cannot block). Field 11 of `signed_message` equals `company.cvr`. Mutant: derive it from the certificate → red. | b |
| **O-3** | AC-8 "timezone offsets identical on both sides": the Europe/Copenhagen rendering belongs to U-4. The checkpoint must not tick AC-8 whole without this test. | D-55 (3), DECISIONS:1153 · CONTRACT §3.3 | `copenhagen-rendering-across-both-dst-transitions`: instants around 2026-03-29 01:00Z and 2026-10-25 01:00Z render to the expected `YYYY-MM-DD`/`hh:mm:ss`. The two October instants an hour apart render the **same** local string, and `nr`/chain still order them. The test runs under `TZ=UTC` and `TZ=Pacific/Kiritimati` with identical output. | b |
| **O-4** | Allocate **exactly once** per finalisation. | D-55 (4), DECISIONS:1156 · U-3 finding E, DECISIONS:247 · `numbering/port.ts:19-35` | `allocates-exactly-once-per-finalisation`: a counting allocator records 1 call on success, and 1 call when sign, render or append throws. The counter is unchanged after each failure (rollback). | b |
| **O-5** | Replay ordering key decided, with a test (AC-2's incremental-vs-replay half). | D-55 (5), D-22 DECISIONS:521-546 · `repository.ts:145-170` | `offline-skew-incremental-equals-replay`: the D-22 scenario (T1 buffers events stamped earlier than T2's, finalises later). Incremental projections must be byte-identical to replay projections. `correction-with-skewed-clock-replays-after-its-original`: the correction's `occurred_at` is earlier than the original's, and replay still succeeds. Decision in §7 R-1. | c |
| **O-6** | Every tax rule carries `label`, or the receipt prints canonical JSON. | D-55 (6), D-35 DECISIONS:762-768 | `every-tax-rule-has-a-label` (tax.ts refuses a rule without one) · `finalised-receipt-shows-label-not-json` (the rendered bytes contain the label and no `{`). | a, b |
| **O-7** | ~~Mint payment ids deterministically~~. **Superseded** by 0002 §2 (`UNIQUE (transaction_id, nr)`, D-21). What remains: tenders carry `nr`, and a replay with fresh ids must not double `proj_tender_totals`. | D-55 (7), D-21 DECISIONS:493 · CONTRACT §3.4 lines 238-243 | `replay-with-fresh-payment-ids-does-not-double-tender-totals`. | c |
| **O-8** | `render` sits between `sign` and `append`, takes a value object, and its digest **and version** go into the INSERT. `rendered_receipt` is appended after. | D-55 (8), D-14 DECISIONS:283 · D-46 · D-76 · CONTRACT §7.4 | `finalise-order-is-fixed`: a recording `Db`/deps spy asserts the call order `allocate → canonicalMessage → currentKeyId/sign → render → append(event) → appendTransaction → lines/payments → appendRenderedReceipt → project`. `journal-row-carries-digest-and-renderer-version`. `no-update-statement-issued-during-finalisation` (spy sees no `UPDATE` on a protected table). | b |
| **O-9** | Catalogue import rejects control/format characters at the point of entry. **Routed to item 3, not U-4.** U-4's share: a render rejection must roll back cleanly. | D-60 (9), DECISIONS:1299 | `render-rejection-rolls-back-and-consumes-no-number`: a description with U+200B is refused at I-2 or render, the counter is unchanged, and no rows exist. | b |
| **O-10** | `tax_rule` values are JSON-plain: no `Date`, `Map`, class instance or explicit `undefined` (the F-A path). | D-60 (10), DECISIONS:1304 · V-7 F-A DECISIONS:1708 · `render.test.ts:853` | `tax-rule-survives-jsonb-round-trip-unchanged`: build the rule with `tax.ts`, write it through a real `jsonb` column on both legs, read it back, re-render. Same digest. `tax-rule-builder-never-emits-undefined-keys` (property over spread-from-partial inputs). | a |
| **O-11** | NFC at finalisation ingress, before numbering and signing. | D-85, DECISIONS:1947-1969 · D-52 | `nfc-and-nfd-finalise-identically`: `å` as U+00E5 and as `a`+U+030A (in two separate empty stores) give identical journal `description` bytes, identical `signed_message` and identical `receipt_digest`. Mutant: remove I-1 → red on the journal-bytes assertion (the render-side NFC alone must not keep it green). | b |
| **O-12** | Line and payment `nr` are canonical positive integers, minted `'1'…'n'`, and lines and tenders read back in that order. | D-92, DECISIONS:2099-2116 · D-91 · 0002 §9 | `twelve-line-sale-reads-and-renders-in-numeric-order` (line 10 after line 9, both from the DB and in the receipt). `refuses-non-canonical-nr` (`'01'`, `'0'`, `'1a'` refused at I-2, no number consumed). | b |
| **O-13** | `trainingId` is stated explicitly as a boolean on every transaction (no `DEFAULT` since 0002 §6). | D-91 (5) · 0002 §6 · `repository.ts:235` | `training-flag-is-explicit-and-boolean` (a non-boolean is refused at I-2). `training-transactions-excluded-from-projections` (§7 R-7). | b, c |
| **O-14** | Every journal insert carries `ON CONFLICT … DO NOTHING`, which is done by writing only through the repository and store. | CONTRACT §3.4 lines 230-236, §10 · D-20 · P-D9 | `src-core-contains-no-raw-journal-insert` (a source scan of `src/core` for `INSERT INTO (journal_\|transaction_\|rendered_receipt)`) · `npm run lint:append-only` green over `src/core`. | b |
| **O-15** | Reject a negative magnitude at the boundary. The authority's `abs()` silently swallows `-`. | P-D7 · CONTRACT §7.1 lines 557-564 · `types.ts:78-83` | `negative-magnitude-refused-before-allocation`: `-1n` in each of line in/ex, payment and header is refused, counter unchanged, zero rows. | a, b |
| **O-16** | Consume the branded identifiers. `EventId`, `TransId` and `ConsecutiveNumber` are never interchangeable. | D-11, DECISIONS:188-204 · RESEARCH §1 | `tests/core/identifiers.typecheck.ts` with `@ts-expect-error` on each cross-assignment into `finaliseSale`/payload types, run by `npm run typecheck`. Deleting any `@ts-expect-error` must fail typecheck. | b |
| **O-17** | Corrections are documented as a **product decision**, never as a compliance requirement or its absence as a gap. | PLAN §6 U-4 Corrections · SPEC §2 C-05 · CONTRACT §7.3 lines 582-593 | `correction-module-states-c05-as-product-decision`: a text test over `src/core/correction.ts` and any new CONTRACT section requires the phrase and finds no "required by"/"compliance requirement" wording about the reference. | d |
| **O-18** | `replay-does-not-reallocate-nr`, **by that exact name**. | PLAN §4.1 · CONTRACT §2 lines 88-91 | `replay-does-not-reallocate-nr`: interleaved two-register stream replayed into an empty store gives identical `nr` per `trans_id`. Structurally, `src/core/replay.ts` imports neither `src/numbering/**` nor `src/signing/dev-key-driver.ts`/`key-store.ts` (import-graph assertion). | c |
| **O-19** | No float in any money path, proven at type level and at runtime. | PLAN §6 U-4 Verify · C7 · CONTRACT §3.2 · D-57 NF-3 DECISIONS:1232-1239 | `tests/core/money.typecheck.ts` (`@ts-expect-error` passing `number` to every money function and payload field) · `money-boundary-refuses-number-at-runtime` (a `JSON.parse`d `50` is refused) · `src-core-has-no-float-money-operators` (scan for `parseFloat`, `toFixed`, `Number(`, `Math.round` in `src/core`). | a |
| **O-20** | F-9: `journal_event.saft_event_type` is mandatory in SAF-T and unpopulated. U-4 writes events, so U-4 populates it. D-74's `13xxx` proposal is **not** landed. | `SAFT-SUFFICIENCY.md:271` (F-9), `:437` · D-74 DECISIONS:1646-1664 | `every-event-u4-writes-carries-saft-event-type` · `u4-lands-no-unratified-predefined-basic-id` (`saft_predefined_basic_id` is NULL on every event U-4 writes, and `SAFT_PREDEFINED_BASIC_ID` is unchanged). | b |
| **O-21** | R-A: pin `tax_rule`'s jsonb shape so `ctLine/vat` (`vatAmnt` M, `vatPerc`, `vatCode`, `vatBasAmnt`) is derivable. | `SAFT-SUFFICIENCY.md:345` (R-A) · `render.ts:135-146` | `tax-rule-v1-derives-ctline-vat`: from a stored line, `vatAmnt = in − ex`, `vatBasAmnt = ex` and `vatPerc` (from `rateBasisPoints`) are all derivable with bigint/string arithmetic only. The shape is written into the CONTRACT addendum. | a |
| **O-22** | `journal_transaction.signing_key_id` is populated, and bound to the key that actually signed. | `dev-key-driver.ts:249-256` (the `currentKeyId` note) · AC-11 · §2 step 3 | `recorded-signing-key-is-the-key-that-signed`: re-verify `signature` against `byId(signing_key_id).certificatePem`. `rotation-between-key-lookup-and-sign-aborts`: a test clock that moves validity between the two resolves → throw, no rows, no number. | b |
| **O-23** | READ COMMITTED is not changed, and a retry never re-allocates inside a transaction. | D-19, DECISIONS:422-437 · CONTRACT §7.6 lines 642-656 · U-3 caveats DECISIONS:408-417 | `finalise-does-not-set-isolation-level` (spy sees no `SET TRANSACTION`/`SET SESSION`) · `concurrent-finalisations-one-cvr-gap-free` (Postgres leg: 8 concurrent finalisations across 2 registers give `nr` 1..8 gap-free, with both chains intact; **the measured concurrency is printed**, per D-10). | b |
| **O-24** | The receipt integrity check is strict by default, and every finalised or replayed transaction reads `'intact'`. | D-86, DECISIONS:1971-1991 · CONTRACT §3.7 lines 283-297 | `finalised-receipt-verifies-intact` · `replayed-receipt-verifies-intact`. | b, c |
| **O-25** | The first-segment and open-segment rule, without resolving U16. | AC-11 · CONTRACT §3.3 (partial fork index, lines 204-208) · PLAN residue U16 | `second-open-segment-on-register-aborts` · `closed-only-segments-abort-rather-than-reseed`. | b |
| **O-26** | Boundary validation of the signed text fields runs before allocation (`transType` 1..36, and no `;`/CR/LF/surrounding whitespace in anything U-4 puts into the eleven fields). | D-65 DECISIONS:1436 · D-24 · CONTRACT §6.4 | `invalid-signed-field-refused-before-allocation` (counter unchanged). | b |
| **O-27** | **New (tech-lead).** A duplicate finalisation (same `event_id`, whether a client retry or a concurrent double submit) must not burn a number. This is O-4's most likely real-world shape, and C3 guarantees retries. | This brief §2 I-4/5a · `numbering/port.ts:19-35` · AC-5 | `retried-finalisation-returns-existing-and-burns-no-number` (sequential) · `concurrent-duplicate-finalisation-burns-no-number` (Postgres leg: two submits with the same `event_id` leave one row, and the next sale gets `nr = 2`). Mutant: drop the `inserted:false → throw` check → red. | b |
| **O-28** | **New (tech-lead).** The signer is composed over the finalisation `tx`. `DbSigningKeyStore` reads through the `Db` it was constructed with, and nothing so far has signed inside a transaction. | `key-store.ts:156-160` · `journal-fixture.ts:204` (signs outside any tx) · §7 R-2 | **Spike S-3** `sign-inside-finalisation-transaction` on both legs, before U-4b is assigned. Kept as a permanent test. | a (spike) |
| **O-29** | **New (tech-lead).** Replay into an empty store leaves the counter consistent: `consecutive_number_counter.next_value = max(nr)+1` per company. | This brief §7 R-6 · CONTRACT §7.6 | `finalise-after-replay-continues-the-series` (replay nr 1..20, then finalise → `'21'`, no UNIQUE violation, no gap). | c |
| **O-30** | **New (tech-lead).** A correction line inherits the **original line's `tax_rule` verbatim**, never today's rate. A refund never exceeds what remains of the original. Full cancellation is distinguishable from partial refund (C-04). | SPEC AC-13 · FIELD-CONTRACT C-01…C-04 (`FIELD-CONTRACT.md:121-124`) · AC-3 · §7 R-11 | `refund-after-rate-change-uses-original-rule` · `cumulative-refunds-cannot-exceed-original` · `full-cancellation-after-partial-refund-refused` · `full-cancellation-distinguishable-from-partial-refund` (distinguished by `correction_kind`, `trans_type`, and a different rendered banner/`correctsTransactionNr`) · `correction-is-signed-chained-numbered-and-original-untouched` (C-01…C-03: original row bytes unchanged, chain walks intact across both). | d |
| **O-31** | **New (tech-lead).** Replay twice changes no projection, because projections are idempotent by construction. | AC-2 second half · P-D4 · §7 R-7 | `replay-twice-no-duplicate-rows-no-changed-projection` (compares row counts on all five protected tables plus the canonical projection dump). Mutant: incremental `+= delta` with no `inserted` gate → red. | c |
| **O-32** | **New (tech-lead).** A historical receipt re-derives from **immutable** data. The seller name, location name and `registerId` on the receipt come from mutable dimension rows, so a later rename must not change a re-derived receipt. | AC-3 / R-10 · V-7 rebuilt from a `company`/`location` join (DECISIONS:1687-1689) · §7 R-3 | `company-rename-does-not-change-rederived-receipt`: finalise, rename `company.name` and `location.name`, re-derive via `receipt-source.ts` from the event payload. Bytes and digest are identical. | b |
| **O-33** | Process (D-51): the headline assertion of every sub-unit is mutation-tested, and the mutant list with kill counts goes in the PR body. | D-51, DECISIONS:1003-1023 | Reviewer re-executes at least the listed mutants. A surviving mutant against a headline test is a BLOCK. | all |

**Count: 33 rows.** 26 are carried from the record (D-55's 10 lines, CONTRACT, SAFT-SUFFICIENCY,
source docstrings, D-85/D-86/D-91/D-92). One of those (O-7) is superseded, and one (O-9) is mostly
routed to item 3. **7 are new**, found while preparing this brief (O-22's binding half and O-27…O-32).
**No vitest `.todo` names U-4.** The only `it.todo`s are U-6's 42 optional SAF-T elements
(`saft-sufficiency.test.ts:917`), and none of them routes to U-4.

---

## 4. Acceptance tests mapped to AC-2, AC-3, AC-13

**PLAN §6 U-4 Verify line (verbatim, binding):** *"AC-2: replaying a recorded stream into an empty
store produces byte-identical projections, and replaying the same stream twice produces no
duplicate rows and no changed projection · `replay-does-not-reallocate-nr` · AC-3: a historical
receipt re-derives exactly after a VAT-rate change, because the rule is on the line · a full
cancellation is distinguishable from a partial refund (C-04) · no float appears in any money path (a
type-level test)."*

| AC | SPEC text (§3) | Acceptance tests | Phase gate |
|---|---|---|---|
| **AC-2** | Replay into an empty store gives projections **byte-identical** to incremental ones. Replaying twice gives no duplicates and no changed projection. Client-generated ids, and no load-bearing autoincrement. | `tests/acceptance/replay.test.ts`: `two-register-interleaved-stream-replay-is-byte-identical` (canonical dump: each `proj_*` table `ORDER BY` its PK, bigint→string, JSON, compared as **strings**) · O-5 · O-7 · O-18 · O-29 · O-31 · O-24 · `no-server-generated-id-is-load-bearing` (every PK U-4 writes is caller-minted, and replay with freshly minted row ids gives identical projections). **Both legs**, and the Postgres leg is what counts. | **V-1** (verifier, own exercise) |
| **AC-3** | Integer minor units with explicit currency. Tax per line, rule recorded on the line. A historical receipt re-derives exactly as issued after a rate change. | `historical-receipt-rederives-after-vat-rate-change` (finalise at 25 %, switch the tax configuration so new sales use a different rate, finalise a new sale, re-derive the old receipt from DB + payload: bytes equal the stored `rendered_receipt`, the digest equals `receipt_digest`, `verifyStoredReceipt` → `'intact'`; mutant: `tax.ts` reads the current rate at render → red) · O-6 · O-10 · O-19 · O-21 · O-32 · O-11. | **V-7** re-run through the real finalise path (V-7 was verified on U-5 against a fixture, not against finalisation) |
| **AC-13** | A correction is a further signed, chained, numbered transaction. The original stays. Full vs partial is distinguishable. `transType`, `amntTp`, `voidTransaction`, `lineType` plus the reference (product decision). | O-30 (all five tests) · O-17 · `correction-renders-retur-and-references-original-nr` (J-24 via U-5's renderer: `RETUR` word + banner, `correctsTransactionNr`) · `corrections-replay-byte-identical` (AC-2 over a stream containing both kinds) · `correction-carries-transType-amntTp-voidTransaction-lineType`. | V-1 over a stream containing corrections, and V-3 (chains intact across corrections) |

**Also discharged or re-touched by U-4, and not to be ticked without these tests:** AC-5 through
finalisation (O-23, O-27) · AC-6 writer half (O-1) · AC-8 timezone half (O-3) · AC-10 in production
code (O-2) · AC-11 (O-22, O-25) · AC-15 through finalisation (O-8, O-24).

---

## 5. Definition of Ready: verified, not asserted

| DoR item | State | Evidence |
|---|---|---|
| **Testable acceptance criteria** | ✅ | SPEC §3 AC-2/3/13 approved `455d5fc`. Each maps to a falsifiable test with a named mutant in §4. The one untestable-as-written gap (AC-2's incremental-vs-replay half, D-22, LOW confidence) is **decided** in §7 R-1 and turned into O-5. |
| **RESEARCH and PLAN exist and were reviewed** | ✅ | `6e3ac80`, `8c02a96`. PLAN §6 U-4's stale ordering was corrected in D-48 and verified against CONTRACT §7.4 while writing this brief. They agree. |
| **Contract stub landed** | ❌ **(expected, clears on merge)** | U-4 builds against contract **1.3.0**, which exists only on `origin/build/2b-us1-schema` @ `f43beb8` (CI `35019419992` green on both legs, final review pending). `main` still carries 1.2.0 (`git diff main origin/build/2b-us1-schema -- src/contract/types.ts` = the version constant only). Migration `0002` (payment `nr` key, `description`, `receipt_renderer_version`, `training_id boolean`, canonical `nr` CHECK) is what U-4b/c/d write against. **Clears the moment U-S1 merges.** U-4 is serial, so no parallel coder needs a `src/core` stub. |
| **Integration-risk spikes done** | ✅ S-2 · ❌ **S-3 (new)** | S-2 GREEN `7777042` (PLAN §5 lists it as blocking U-4's corrections; U20 closed). **S-3, signing inside one `Db.transaction` with the key store bound to `tx`, on both legs, has never been executed.** The only signing fixture signs outside any transaction (`journal-fixture.ts:204`). On PGlite, a query on the driver handle while `pg.transaction` is open is expected to **hang** (single connection). On Postgres it would silently read `signing_key` outside the finalisation snapshot. S-3 blocks **U-4b only** and runs inside U-4a. |
| **Dependencies merged** | ✅ U-1 `2154cb9` · U-2 `bfe840f` · U-3 `2adc53c` · U-5 `3ef59b9` · U-6 `91f43a4` · B-1 closed (D-90) · ❌ **U-S1 (expected)** | `git log --merges main`. RUN.md required B-1 to land before U-4. It did (D-90: v2.0 changes no signed field). |

**Verdict: NOT READY as a whole today, and every ❌ has a named clearing event.**
- **U-4a is READY now.** It is new files only (`money.ts`, `tax.ts`, their tests, the S-3 spike test).
  It imports only contract types that are byte-identical between 1.2.0 and 1.3.0 except for the
  version constant, and signing/key-store code already on `main`. Branch it from `main`, and rebase
  onto `main` after U-S1 merges.
- **U-4b becomes READY when U-S1 merges and S-3 is green on both CI legs.**
- **U-4c** when U-4b has merged. **U-4d** when U-4c has merged.

---

## 6. Slicing: decided

**Split U-4 into four sequential sub-units, each on its own branch, reviewed and merged before the
next is assigned.**

| Sub-unit | Owns | Obligations | Gates to merge |
|---|---|---|---|
| **U-4a · money, tax, S-3** | `src/core/money.ts` · `src/core/tax.ts` · `tests/core/money*` · `tests/core/tax*` · `tests/core/spike-sign-in-transaction.test.ts` | O-6 (builder half), O-10, O-15 (money half), O-19, O-21, O-28 | Review + mutation list · CI green on both legs · S-3's result recorded in `DECISIONS.md` |
| **U-4b · finalise** | `src/core/events.ts` · `src/core/receipt-source.ts` · `src/core/finalise.ts` · `tests/core/finalise*` · CONTRACT **1.4.0** addendum (payload v1, finalise order with signatures, transDate/time instant) | O-1…O-4, O-6, O-8, O-9, O-11…O-16, O-20, O-22…O-27, O-32 | Review (**§1 tripwire pass mandatory**: signing path) · verifier re-runs V-7 through finalise and V-4 on the Postgres leg · CI both legs |
| **U-4c · replay and projections** | `src/core/replay.ts` · `src/core/projections/*.ts` · `tests/acceptance/replay.test.ts` · `readEventsForReplay` doc comment · CONTRACT **1.5.0** (replay order, projection semantics) | O-5, O-7, O-13 (projection half), O-18, O-24 (replay half), O-29, O-31 | Review · **verifier runs V-1** (own exercise, both legs) |
| **U-4d · corrections** | `src/core/correction.ts` · `tests/core/correction*` · CONTRACT **1.6.0** (if any caller-visible addition) | O-17, O-30, plus AC-13 rows in §4 | Review · verifier runs V-1 again over a stream with corrections, and V-3 |

**Why split, and why these seams.** In this run U-1 took three review rounds and U-5 two blocks plus a
V-7 return. Every defect came from breadth, and the flagship tests that could not fail were found by
mutation, one module at a time (D-51). An integrating unit of ~6 modules plus ~33 obligations in one
diff is the review least likely to catch the same class. The seams follow real dependencies, not
file count. Tax shape feeds the payload. The payload and the finalise path are what replay reads.
Corrections are finalisations whose projections must already replay. U-4a has no DB dependency, so
it can start before U-S1 lands. That gets S-3 answered before U-4b needs it.
**Alternative not taken:** one unit (fewest contexts, cheapest in tokens). It was rejected on the
evidence above, and four serial fresh contexts are still one coder at a time, not a crowd. **Also not
taken:** running U-4c and U-4d in parallel. Both change projection behaviour and the replay acceptance
file, which would break the disjoint-files rule.
**Every coder brief carries:** D-51 (mutation-test the headline), D-82 (own worktree, never leave a
branch checked out in the main worktree, no `git push -q`), and "Postgres leg is the proof, PGlite
is PG 18.3" (D-91).

---

## 7. Risks and open questions, each decided

| # | Risk / question | Decision | Confidence · reversal |
|---|---|---|---|
| **R-1** | **Replay order** (D-22, open at LOW confidence). `occurred_at` is client-minted, and `recorded_at` ties. | **Projections are commutative aggregates keyed by `(company, register, business_date, …)`, so their content does not depend on event order. Replay is two-pass: (1) append every event in `readEventsForReplay` retrieval order (no FK between events); (2) materialise transaction-bearing events in numeric `nr` order read from the payload.** `nr` is one of the contract's two legitimate orderings (§3.3), and it guarantees an original precedes its correction (both are serialised per CVR at finalisation). This is not a second time ordering, so the query does not change. The doc comment records the decision. | High · cheap while no data exists |
| **R-2** | **Signing inside the transaction.** PGlite is single-connection, so a `DbSigningKeyStore` built over the driver handle is expected to hang inside `db.transaction`. On Postgres it reads outside the snapshot. | `signerFor(tx)` factory (§2.0) and spike **S-3** in U-4a. If S-3 shows the factory is insufficient (for example `DevKeySigningDriver` caching), **stop and escalate to tech-lead** before any workaround in `src/signing`. | Medium-high until S-3 runs |
| **R-3** | **What replay and re-derivation read from.** Journal columns lack the receipt context (seller/location name). `company`/`location`/`cash_register` rows are mutable, so re-deriving from joins breaks AC-3 after a rename. | The **`sale.finalised` / `correction.recorded` payload v1** is the immutable replay and re-derivation source. It carries the full transaction trail, lines, tenders (amounts as base-10 integer **strings**), the receipt context snapshot, `receiptDigest`, `receiptRendererVersion` and `schemaVersion: 1`. It is pinned by a TS type plus a runtime validator in `src/core/events.ts` (validated on write **and** on replay) and by the CONTRACT 1.4.0 addendum. Journal columns stay the SAF-T source, and a test asserts payload and columns agree. | Medium-high · expensive after first real sale (payload v2 then, never an edit) |
| **R-4** | **Which instant is signed as `transDate`/`transTime`, and with which tz data.** | The `sale.finalised` event's `occurredAt` (the contract's truth). Rendered with `Intl.DateTimeFormat('en-CA'/'en-GB', { timeZone: 'Europe/Copenhagen', hourCycle: 'h23' })` via `formatToParts` **once, at finalisation**, then stored and signed. It is never re-rendered on replay or re-derivation, which is why the ICU dependency D-34 banned for the receipt is acceptable here. Clock-skew policing is item 7 / U7. | Medium · a stored value, so reversal is forward-only |
| **R-5** | **Renderer version drift on replay.** | Replay re-renders from the payload and requires `RENDERER_VERSION === payload.receiptRendererVersion` and `digest === payload.receiptDigest`. Otherwise it **throws** `ReplayReceiptMismatchError`. A registry of historical renderers is deferred until a second version ships. | High for 2b |
| **R-6** | Replay leaves `consecutive_number_counter` behind. | Replay upserts `next_value = GREATEST(existing, max(nr)+1)` per company (the counter is a mutable table). Test O-29. Master data (`company`, `location`, `cash_register`, `employee`, `signing_key`, `chain_segment`) is **not** events. Replay requires it provisioned identically, and 2b does **not** claim restore-from-events. | High |
| **R-7** | **Projection semantics.** | Recompute each affected key from journal rows inside `tx` (`INSERT … ON CONFLICT (pk) DO UPDATE SET` recomputed values). This is idempotent by construction, and incremental and replay share the same function. `business_date` = `trans_date`. Amounts are net: `C` adds, `D` subtracts. **`training_id = true` and `void_transaction = true` rows are excluded** from all three projections (J-17: training is not a sale). The AC-2 test still discriminates via the O-31 delta mutant. | Medium (training/void exclusion may be revisited by item 7's Z report) · cheap |
| **R-8** | Σ tenders vs header; cash rounding. | 2b requires **exact equality** of Σ `amountMinor` with `transAmntInMinor`. Danish cash rounding goes to the tender item. | Medium · cheap |
| **R-9** | Mixed `C`/`D` lines inside one sale (the renderer has a `return-mixed` golden). | **Refused in 2b.** Sale lines are all `C`, correction lines are all `D`. Mixed nets can make header ex > in with mixed rates, and `render` throws on that. Exchanges belong to a later item. | Medium · cheap (relaxing is additive) |
| **R-10** | **`transType` and `eventType` values.** Both are **pointers** to a supplier `basicID` (the rule this plan has been bitten by three times). | `transType` ∈ `SALE` · `FULL_CANCELLATION` · `PARTIAL_REFUND`. These are ASCII, ≤36 characters, **signed forever**, and U-4b/U-4d log a `DECISIONS.md` entry. `saftEventType` = the `event_type` string verbatim (≤ 21 chars). `saft_predefined_basic_id` stays **NULL** on both tables except for a code read from `code-list-v130.pdf` with `pdftotext -raw` and cited in the test. Item 16 emits the `basics` rows. | Medium · **expensive** for `transType` (signed), cheap for the rest |
| **R-11** | Correction policy. | Corrections of corrections are refused. Full cancellation is allowed only when there are no prior corrections. Partial refunds are cumulative ≤ original per line. Refund tenders are free (not forced to the original tender). `void.recorded` / `voidTransaction`: U-4 **carries** the flag on corrections and excludes flagged rows from projections. The operational meaning of a void goes to **item 7**, recorded as open. | Medium · cheap |
| **R-12** | Lock hold time. The counter row lock is held across sign + render. `pg.Pool` max is 10 (U-3 caveat). | Accepted at café volume. O-23's concurrency test prints finalise latency on the Postgres leg so the number is in the CI log. | High |
| **R-13** | **Stale records found while preparing this brief** (the D-54 class): CONTRACT §1 says v2.0 is "deliberately not read" (D-90 read it) · CONTRACT §3.3 says "RSA-3072 base64 is 684 characters" (D-16: **512**) · `store.ts:78-85` says `transaction_payment`'s only unique key is `id` (false since 0002 §2) · PLAN §7 mermaid still stale. | **Not U-4's files, and not to be edited by U-4.** Folded into U-S1 if its review reopens, otherwise onto the 2b checkpoint list. | High |
| **R-14** | `appendRenderedReceipt` does not wrap `appendOnly()`, unlike every repository function. | Low: INSERT-only. Noted for the checkpoint. No U-4 action. | High |
| **R-15** | Contract churn: three minor bumps across U-4b/c/d. | Accepted. Mechanical, and each sub-unit's contract text lands with the code it describes (D-54). | High |

### §1 check

**No `ESCALATION.md` §1 case fires for U-4 as briefed.** Everything above is architecture, schema
usage, sequencing or product policy inside the standard. The tripwires the reviewer must hold U-4b to:
- **S-1/S-2:** `src/core` loads, stores or selects **no key material**, and the signer is injected. If any
  sub-unit finds it needs a key-loading path, or anything beyond `DevKeySigningDriver` for signing,
  that is **D-56's production-key-storage question and stops for the human**.
- **S-1:** no change to what is signed. `canonical.ts` is untouched, and NFC happens before it, not inside it (D-52/D-85).
- **S-5:** U15 (bogføringsloven § 19) is unaffected by U-4 and stays the human's question for GA.
