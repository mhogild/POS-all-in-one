# CONTRACT — the event core & sale contract

**Version 1.36.0** · frozen 2026-09-02 by build unit **U-0** of roadmap item **2b**.
**Changed in 1.36.0** (item 8, build unit U-K1; migration **`0017`** admits a twenty-fourth event type
**`kitchen.ticket_done`** (§7.19) — CHECK-only, not transaction-bearing; the export mapping gains the 13999
pendingAdvisor row (S5-34 interim default, D-1333)):
**Changed in 1.35.0** (item 6, build unit U-T1, lane item6; numbered 1.35.0 at integration because row 78 took 1.34.0, R-2):
migration **`0014`** admits six open-order event types — `sale.line_changed` · `sale.line_removed` · `sale.parked` ·
`sale.resumed` · `sale.part_declared` · `sale.tender_taken` (§7.18) — CHECK-only, none transaction-bearing.
**Changed in 1.34.0** (item 7, build unit U-D14, lane dayend2; S-1 asked and answered YES, D-1128; designed D-1132;
numbered 1.34.0 at merge because row 76 took 1.33.0, R-2):
migration **`0013`** admits a seventeenth event type **`drawer.state_corrected`** (§4, §7.17) — the manager-attributed
corrective drawer event, the ONLY recovery from `drawer-state-inconsistent`, append-only. `DerivedDrawerState` gains
`maxSessionSeq`; `DrawerService` gains `recoverState`; `DrawerErrorCode` gains `not-inconsistent` and `not-a-manager`.
**Changed in 1.1.0** (independent review, before any unit consumed this): the payment-code
conflation in §3/§4.2 corrected — see §4.2 — plus the missing SAF-T `payment` children, three
CHECK corrections, three new constraints, and `journal_transaction.event_id` documented (§3.4).
**Changed in 1.2.0** (re-review): chain-fork detection strengthened to catch the cross-segment case
(§3.3), and `signature`/`previous_signature` bounded at `String999`.
**Changed in 1.3.0** (build unit U-S1, migration `0002`, with review round 1): every caller-visible
change is listed here.
- **Schema (`0002`).** `journal_transaction.trans_type` bounded 1..36 · `transaction_payment.nr`
  added, `NOT NULL`, with business key `UNIQUE (transaction_id, nr)` · `transaction_line.description`
  added, nullable, 1..255 (§3.5–§3.6) · `journal_transaction.saft_predefined_basic_id` added,
  nullable, 11001..11999 · `journal_event.saft_predefined_basic_id` widened to 13001..13999 ·
  `journal_transaction.training_id` retyped to `boolean NOT NULL`, no `DEFAULT` ·
  `cash_register.register_id` and `employee.emp_id` refuse surrounding whitespace, `;`, CR and LF ·
  `journal_transaction.receipt_renderer_version` added, null together with `receipt_digest` (§3.7) ·
  `nr` on `journal_transaction`, `transaction_line` and `transaction_payment` must match
  `^[1-9][0-9]*$` (D-92) — our narrowing inside SAF-T `IdentificationString36`, not a SAF-T rule.
  **`0002` refuses a database whose `journal_transaction` or `transaction_payment` holds rows (D-87).**
- **`src/journal/repository.ts`.** `TransactionPaymentInput.nr` is **required**; payments
  deduplicate on `(transaction_id, nr)`, not `id`. `readTransactionLines`, `readTransactionPayments`
  and `readTransactionsByNr` return rows in **numeric** `nr` order, whatever the collation (was text
  order, so 10 came before 2; D-91/D-92).
  `JournalTransactionInput.trainingId` is a **required `boolean`** (was `string | null`) and
  `voidTransaction` is now **required** too (was optional); neither is defaulted, and
  `appendTransaction` throws on a missing or non-boolean value before writing (N-1). New
  optional `saftPredefinedBasicId` and `receiptRendererVersion`. `TransactionLineInput` gains
  optional `description`. Row types: `training_id` is `boolean`; `receipt_renderer_version`,
  `saft_predefined_basic_id` and line `description` are new.
- **`src/receipt/store.ts`.** `readReceiptDigest` returns `{ digest, rendererVersion }` instead of
  a bare string. `verifyStoredReceipt(db, transactionId, rendererVersion?)`: the version is now
  optional and defaults to the journal's issued version (D-86). `ReceiptIntegrity` gains `status`
  (five values, §3.7), `issuedRendererVersion` and `checkedRendererVersion`; `intact` is `true` only
  for `status === 'intact'`.
- **`src/receipt/render.ts`.** `ReceiptSource.trainingId` is a **required `boolean`** (was an
  optional string whose presence meant "training"); any non-boolean throws, and a non-boolean
  `voidTransaction` now throws too (was read as `false`; N-1). Display caps now mirror
  the columns: `transType` 36 (was 200), line `description` 255 (was 200). `ReceiptPayment.nr` is
  **required**, and tenders are ordered by `nr`, no longer by content; lines and tenders share the
  SQL reads' numeric rule (`compareNr`), and a non-canonical or duplicated `nr` on a line, a tender or
  the transaction throws (D-92). `RENDERER_VERSION` is `text-40col-da-v2`.
**Changed in 1.4.0** (build unit **U-4b**, finalisation). **Additive only — no sentence above §7.7
is changed.** Three new modules and five new sections:
- **`src/core/finalise.ts`** — `finaliseSale(db, deps, input)`, the entry point that records a
  complete sale. `FinaliseDeps` is `{ allocator, signerFor, now }`, and **`signerFor` is a factory
  over the finalisation `tx`**, never a signer built over the driver handle (§7.8, D-95).
- **`src/core/events.ts`** — the `sale.finalised` / `correction.recorded` **payload v1** (§7.7),
  pinned by a type and a runtime validator that runs on write **and** on read-back.
- **`src/core/receipt-source.ts`** — `receiptSourceFromPayload(payload)`, the one payload →
  `ReceiptSource` mapping, shared by finalisation, replay and AC-3 re-derivation.
- New sections: **§7.7** payload v1 · **§7.8** the finalisation order with real signatures ·
  **§7.9** the `transType` vocabulary · **§7.10** NFC at ingress · **§7.11** the VAT cross-check and
  the caller obligation it implies.
**Changed in 1.5.0** (build unit **U-4c**, replay and projections). **Additive only — no sentence
above §7.12 is changed.** Two new modules and two new sections:
- **`src/core/projections`** — `projectTransaction(tx, subject)`, the **one** function that writes the
  three `proj_*` tables, called by finalisation **step 7** and by replay with the same argument
  derived from the same payload; plus `projectionDump(db, companyId)`, the canonical serialisation
  AC-2's byte-for-byte comparison is made on (§7.12).
- **`src/core/replay.ts`** — `replayEvents(target, companyId, events)` /
  `replayCompany(source, target, companyId)`, two-pass, idempotent, and `ReplayError` /
  `ReplayReceiptMismatchError` / `ReplayMasterDataMissingError` (§7.13).
- **`src/core/finalise.ts`** — **step 7 is no longer absent.** `finaliseSale` now projects inside the
  finalisation transaction, after step 6. Nothing else about it changed, and no signature moved.
- **`src/journal/repository.ts`** — the `readEventsForReplay` **doc comment** records the ordering
  decision it asked U-4 for. **The SQL is unchanged**, and the change is a comment only.
- New sections: **§7.12** projection semantics · **§7.13** replay, and the two things it does not
  claim.
**Changed in 1.6.0** (build unit **U-4d**, corrections — the last build unit of item 2b).
**Additive, with ONE exception that is named here rather than made quietly:** §7.13's PROVISIONAL
block is replaced by a settled statement, which is the decision U-4c explicitly deferred to U-4d and
asked for in writing.
- **`src/core/correction.ts`** (new) — `recordCorrection(db, deps, input)` and `CorrectionError`.
  A correction is a further recorded transaction: signed, chained, consecutively numbered, with the
  original left in the journal and in the chain (AC-13, §7.14). **`db` is a root `DbDriver`, never a
  transaction handle** — a correction must own its transaction (U-4d round-2 review F-6, §7.14).
- **`src/core/finalise.ts`** — `finaliseSale`'s **signature, input type, result type and observable
  behaviour are unchanged**, and it still takes any `Db`. Its body now calls the shared, module-private
  finalisation body (`recordOn`) with the `SALE` kind — the same body a correction reaches through
  `recordTransaction` — so `TransactionKind` is what a correction varies and the frozen order stays in
  one place. `finaliseSale` skips `recordTransaction`'s two guards (the issued-kind and root-driver
  checks), neither of which applies to a `SALE`. Newly exported for that seam, **as types and helpers
  only**: `TransactionKind`, `ResolvedBody`, `ResolveBodyContext`, `RecordTransactionInput`,
  `acceptRecordedLine`, `assertUuid`, `AcceptedLine`, `AcceptedPayment`, `QUANTITY_TEXT` (I-2's
  `Amount6decimals` shape, reused by `correction.ts` rather than copied). One new refusal code on a line whose direction is wrong for its kind:
  `mixed-direction-correction` — `mixed-direction-sale` is **unchanged**, because a published `code`
  is stable.
- **`recordTransaction` and `claimCorrectionKindIssuer` are INTERNAL, not part of this contract.**
  They are exported from `src/core/finalise.ts` only because `src/core/correction.ts` reuses the frozen
  order rather than copying it. No caller may depend on either. `recordTransaction` refuses any kind
  other than `SALE` that `src/core/correction.ts` did not issue (`transaction-kind-not-issued`,
  before a connection is taken), so a hand-built kind cannot bypass §7 R-11 or the tenant check
  (U-4d review F-2). The public entry points are `finaliseSale` and `recordCorrection`.
- **Idempotency is now checked for SAMENESS, not only for tenancy** (U-4d review F-4), for every kind
  including `SALE`: an `eventId` already recorded as a different `trans_type`, or as a correction of a
  different original, is refused `event-id-reused-for-a-different-transaction` instead of being
  answered `replayed: true` (§7.14). A genuine retry replays exactly as before.
- **No schema change, no migration, and no payload change.** `corrects_transaction_id`,
  `correction_kind` and the payload's `correctionKind` / `correctsTransactionId` /
  `correctsTransactionNr` were all already there; U-4d is the first writer of them. Payload v1 stays
  CLOSED.
- New section: **§7.14** corrections. **§7.13's provisional block is now settled** — see §7.14.
**Clarified at the item-2b checkpoint, 2026-09-30 — no version change, still 1.6.0.** Five exports that
already existed in 1.6.0 were not classified; they now are, and no code, shape or behaviour moved.
**Public:** `RecordCorrectionInput` and `CorrectionLineInput` (the parameter types of `recordCorrection`,
§7.14) and `TRANS_TYPE` (the §7.9 vocabulary as a constant). **Internal:** `copenhagenRendering` and
`assertVatMatchesRate` — exported from `src/core/finalise.ts` for their unit tests only; what they
enforce is contracted through `finaliseSale` (§3.3, §7.11), not as callable API. Naming an existing
export is not a contract change, which is why this is not 1.6.1. The public/internal boundary is still
**documentation only** — there is no barrel module and no `package.json` `exports` map (BACKLOG B-3).
**Changed in 1.7.0** (O-4 unit 1, migration `0003`; plan `.planning/journal-immutability/PLAN.md` §2).
**Caller-visible:** a raw `UPDATE`, `DELETE` or `TRUNCATE` on any of the five journal tables —
`journal_event`, `journal_transaction`, `transaction_line`, `transaction_payment`, `rendered_receipt` —
now **errors** with SQLSTATE `P0001` and the message
`journal table <table> is append-only: <UPDATE|DELETE|TRUNCATE> refused (O-4)`, whatever handle sends it
(§7.5). Before 1.7.0 the database executed it whenever the handle was not wrapped in `appendOnly()`.
- **Schema (`0003`).** No table, column or constraint changes. One function,
  `journal_refuse_mutation()`, and **10 triggers**, two per journal table, all `ENABLE ALWAYS`:
  `<table>_append_only_row` (`BEFORE UPDATE OR DELETE … FOR EACH ROW`) and
  `<table>_append_only_stmt` (`BEFORE UPDATE OR DELETE OR TRUNCATE … FOR EACH STATEMENT`).
- **Backfill rule (for every later migration).** A migration that must `UPDATE` or `DELETE` a journal
  row wraps it in a reviewed `ALTER TABLE <t> DISABLE TRIGGER <t>_append_only_row` / `_stmt` …
  `ENABLE ALWAYS TRIGGER` pair, by name. `ADD COLUMN … DEFAULT`, `ALTER COLUMN … TYPE` and
  `ADD CONSTRAINT` are unaffected (§7.5).
- **Residue, stated.** DML on the journal tables is refused by database triggers (`ENABLE ALWAYS`, migration `0003`). The table owner or a superuser can still bypass them: disable or drop the triggers, replace the function, or drop the tables. Today every connection (PGlite at the till, CI's `pos` user) is both. Closing that is O-4 unit 2. Triggers do not stop DDL.
- **Unchanged:** `src/journal/repository.ts`, `appendOnly()`, the `lint:append-only` scan and its
  `KNOWN_LIMITS`, and every `INSERT … ON CONFLICT DO NOTHING` path.
**Changed in 1.8.0** (O-4 unit 2, migration `0004`; plan `.planning/journal-immutability/PLAN-U2.md`).
Three things are **caller-visible**:
- **`createDb(url)` now throws `AppConnectionRefusedError`** (`src/db/role-check.ts`) on the Postgres
  driver when the connection is a superuser, is (or is a member of) the owner of schema `public`, or
  can UPDATE/DELETE/TRUNCATE/TRIGGER a journal table. The pool is closed before the error is rethrown.
  `createDb(url, { purpose: 'admin' })` skips the check and is for tooling only (`db/migrate.ts`, the
  test harness); nothing in `src/` passes it. The PGlite driver has **no** check, by construction
  (single-user superuser; D-186). `Db`/`DbDriver` are unchanged.
- **`migrate()` throws `MigrationConnectionRefusedError`** unless the connection is PGlite or
  `current_user = pos_owner`.
- **The environment contract splits** (§8.1): `DATABASE_URL` is the app's login (`pos_app`),
  `MIGRATION_DATABASE_URL` is the migration login (`pos_migrator`), and `npm run provision` reads
  `PROVISION_DATABASE_URL`, `POS_MIGRATOR_PASSWORD` and `POS_APP_PASSWORD`, with **no defaults**.
- **Roles** (cluster-level, created by `db/provision.ts`, never by a migration): `pos_owner` (NOLOGIN,
  owns schema `public` and every object in it), `pos_migrator` (LOGIN, member of `pos_owner`, sessions
  start as `pos_owner`), `pos_app` (LOGIN, no memberships).
- **Schema (`0004`).** No table, column or constraint changes; grants only, and a no-op on PGlite. The
  privilege matrix is PLAN-U2 §2.2: `pos_app` holds SELECT, INSERT on the five journal tables;
  SELECT, INSERT, UPDATE on `company`, `location`, `cash_register`, `employee`; SELECT, INSERT plus
  UPDATE of one column on `signing_key (valid_to)`, `chain_segment (closed_at)` and
  `consecutive_number_counter (next_value)`; SELECT, INSERT, UPDATE, DELETE on the three projections;
  SELECT on `schema_migrations`; USAGE (not CREATE) on the schema; EXECUTE on no function.
- **Residue, stated.** The owner role `pos_owner` (through the migration login) and any superuser can
  still bypass everything: credential custody and operations. PGlite tills have no role separation;
  the control there is the triggers plus detection, a stated temporary control (D-186). See §7.5.

**Changed in 1.9.0** (item 16, SAF-T writer, build unit U-2d — additive: a new public read-only entry; no event-core change; plan `.planning/saft-export/PLAN.md` §4.4).
**Public:** `exportSaft(db, req, master, mapping)` in `src/export/write.ts` is the one public entry of
the SAF-T Cash Register writer (plan `.planning/saft-export/PLAN.md` §4.4). It is read-only: it reads one
company's journal for a Copenhagen date window inside a single `REPEATABLE READ, READ ONLY` transaction,
writes nothing, and resolves to either `{ kind: 'xml', fileName, xml, counts }` (XSD v1.0.4, file name
per v1.0.9's pattern; the caller writes `xml` as UTF-8 without a BOM) or `{ kind: 'gaps', gaps }` — every
missing fact named, never both and never a default (D-192). Data that is present but wrong rejects with
`SaftExportError` and a named rule; a journal that cannot be read consistently (e.g. a chain that does not
walk intact) rejects with a plain `Error`, and no XML is produced. **Pass a top-level handle, not a transaction:** the
export opens its own transaction to fix the isolation level, so it refuses a `tx` handle with an `Error`
rather than joining (and changing the mode of) the caller's transaction. Its parameter and result types, and
`productionMasterData`/`PENDING_ADVISOR_MAPPING` (`pendingAdvisor` S-5 readings, D-194), live in
`src/export/`; everything else there is internal. Production composition today returns gaps only:
no real SAF-T file can be produced before item 16's schema units and the S-5 answers land (D-109).
`productionMasterData` also reads the company's catalogue articles through the catalogue barrel's
`listArticles` (item 16 A-U-1, D-309), so the export depends on `src/catalogue/`. It also reads the company's employees
(`emp_id`, `first_name`, `sur_name`, `created_at` only) from `employee` (lane saft S-U-5; see the entry below).

**Changed in 1.10.0** (item 16, SAF-T writer, build unit S-U-A — migration `0006`; plan
`.planning/saft-export/PLAN.md` §6.1; decisions D-302…D-306). **⚠️ Breaking for callers of
`productionMasterData`.**
- **Schema (`0006`).** `company.tax_registration_country` (§3): nullable `text`, `CHECK (~ '^[A-Z]{2}$')`,
  **no default** — an absent country is export gap F-4, never `DK` by assumption. Five SAF-T master-data
  tables: `company_address` and `location_address` (the XSD address shape, 1..U, archive never delete;
  `location_address` reaches `location` through a composite `(company_id, location_id)` FK backed by a new
  unique index `location (company_id, id)`), `fiscal_year` (declared years, label `YYYY` or `YYYY-YYYY`),
  `accounting_period`, and `saft_basic` (`basicDesc` for basic types `05` and `12` only, `basic_id` unique
  per company across types, never a predefined code). No existing column, constraint or row changes.
- **Grants (`0006`).** `pos_app` holds **SELECT only** on the five new tables (D-305); nothing in the
  application writes them yet. `company.tax_registration_country` is covered by `pos_app`'s existing
  table-level UPDATE on `company` (`0004`).
- **`productionMasterData` signature — BREAKS CALLERS.** The second parameter changes from
  `companyId: string` to a request object, `req: Pick<SaftExportRequest, 'companyId' | 'fromDate' | 'toDate'>`,
  because the fiscal year and the periods depend on the export window (D-306). The only callers today are
  tests. It now reads the five tables and the country (SELECT-only); still no defaults, and still never
  `employee.name`. It throws a plain `Error` when two declared fiscal years both contain the window.
- **`SaftMasterData.company.taxRegistrationCountry` is optional** (`?:`), so a company with addresses
  but no country reports only the country gap, and vice versa (D-303). `PAYMENT_PREDEFINED`'s gap owner
  is now `advisor` (D-304); no union widened.

**Changed in 1.11.0** (item 16, SAF-T writer, build unit S-U-6 — migration `0008`; plan
`.planning/saft-export/PLAN.md` §6.3; decision D-310; closes F-9). **⚠️ Breaking for callers of
`append` that omit `saftEventType`** — today those are tests only; every production writer
(`finaliseSale`, `recordCorrection` through the finaliser's path, `replayEvents`) already sets it.
- **Schema (`0008`).** `journal_event.saft_event_type` (§3) is **`NOT NULL`**: SAF-T `event/eventType` is
  mandatory (M 1..1), so the database now refuses a writer that leaves it out (`23502`). The migration
  **refuses** to run against a journal that already holds an event with a NULL `saft_event_type`, and
  rolls back whole; it **never backfills** (a backfill would rewrite an append-only bookkeeping row — on a
  real database that is an `ESCALATION.md` §1 stop, not a migration's call). No row, trigger, grant or
  other column changes.
- **`JournalEventInput.saftEventType` is required** (`string`, was `?: string | null`), and
  `JournalEventRow.saft_event_type` is `string` (was `string | null`), so a writer that omits it fails
  `tsc` before it fails `23502`. `SaftSourceEvent.saftEventType` in `src/export/` is unchanged
  (`string | null`, a frozen seam type); the export's NULL guard stays, fail-closed.

**Changed in 1.12.0** (item 16, SAF-T writer, build unit P3-1; plan
`.planning/saft-export/PLAN.md` §6.4, decisions J-40…J-43 and §6.4.6; a public-type
widening). **`SaftRefusalRule` gains `NR_NOT_CONTINUOUS`.** No schema, grant or event-core change.
- **The rule.** After scope filtering (`includeTraining`/`includeVoided`) and the reader's window cut, the
  `cashtransaction/nr` values of the **whole file**, across all registers, must be distinct and, sorted,
  step by exactly 1 (v1.0.9 `NOT_CONTINOUS_NUMBERING`); the first need not be 1. Otherwise `exportSaft`
  rejects with `SaftExportError` `NR_NOT_CONTINUOUS`, subject `nr <a> → <b>` (the first hole; the message
  counts the missing values), `nr <v> appears more than once`, `nr <v> is not a decimal counter value` (not
  `^[1-9][0-9]*$`, the `0002` CHECK pattern), or `nr <v> exceeds 2^53-1` (v1.0.9 compares floats). Stricter
  than v1.0.9: no dash fallback. Line and payment `nr` are not checked.
- **Ordering.** It runs right after the transactions are mapped: before the event pointer check (so a
  filtered sale's event is `NR_NOT_CONTINUOUS`, no longer `DANGLING_POINTER`), before the structural
  refusals and before the gap return (a holey export with gaps is refused, not returned as gaps).
- **Who sees it.** Default scope on an online, single-counter journal never trips it. A non-default scope
  around a training or voided sale, or a date window cutting an nr/date inversion (an offline till; two
  registers near midnight), does.
- **The full `SaftRefusalRule` union** (pinned in `tests/export/contract.test.ts`): `NEGATIVE_AMOUNT`,
  `NEGATIVE_VAT_PERC`, `NEGATIVE_QNT`, `CURRENCY_NOT_DKK_EUR`, `MIXED_CURRENCY`, `BASIC_ID_COLLISION`,
  `VAT_CODE_AMBIGUOUS`, `DANGLING_POINTER`, `EMPTY_ELEMENT`, `LENGTH_EXCEEDED`, `SIGNED_MESSAGE_MISMATCH`,
  `UNKNOWN_STANDARD_VAT_RATE`, `DUPLICATE_PAYMENT_REF`, `NR_NOT_CONTINUOUS`.

**Also in 1.12.0** (item 16, SAF-T writer, build unit P3-2 — no migration; plan
`.planning/saft-export/PLAN.md` §6.4, decisions J-44…J-47, amendments A8/A10). **⚠️ Widens two frozen
U-2a seam types** in `src/export/types.ts`; the only callers that build them by hand are tests.
- **New element: `ctLine/cashTransLineDescr`** (XSD v1.0.4 `String9999`, 0..1). It is
  `transaction_line.description` **verbatim**, escaped only by the serializer. A NULL description
  **omits** the element: there is no fallback to `artDesc`, `artID` or `lineID` (§3.6). Its XSD place is
  after `lineAmntInAccID` and before `lineDate`; in what the writer emits, that is after `amntTp` and
  before `vat`. It is **not** one of the 11 signed fields, so the signature does not cover it.
- **`SaftSourceLine.description: string | null`** — required, read by `readLines` from
  `transaction_line.description`.
- **`SaftDocCtLine.cashTransLineDescr: string | undefined`** — required, so that every hand-built line has
  to state it. It is `undefined` rather than `null` because the serializer refuses a null leaf, by design.
- A line without a description produces the same bytes as before. A line with one gains the element, so
  every end-to-end export whose fixture stores descriptions changes.

**Also in 1.12.0** (item 7 groundwork, lane `saft` unit Z-1 — no migration, no route, no UI;
`.planning/z-report/SPEC.md` + `PLAN.md`, J-48…J-55, ZA-1…ZA-6; D-314 answers D-110). **New public module
`src/reports`**: `computeZReportCore(db: DbDriver, query: ZReportQuery): Promise<ZReportCore>` and its types
(`ZReportQuery`, `ZReportCore`, `ZTotals`, `ZTender`, `ZVatRate`, `ZSideBucket`, `SignedMinorUnits`, …) and
`ZReportError` with codes `invalid-business-date`, `invalid-id`, `projection-disagrees-with-journal`,
`needs-a-root-driver` — and, since **1.13.0**, `projection-value-malformed`; since **1.14.0**, `unsupported-content-version` and
`invalid-date-range` (see below).
- **⚠️ Not a statutory Z-report** (J-54): it journals nothing (no 13009), resets nothing, keeps no grand totals, emits no `eventReport`, and
  labels no figure "gross revenue" (ZA-3).
  Every result carries `provisional: true` until the Danish advisor answers S5-11…S5-14.
- One `(companyId, cashRegisterId, businessDate)`; `SELECT`s only, inside a `REPEATABLE READ, READ ONLY`
  transaction it owns, so it takes a **root** `DbDriver` (the `recordCorrection` rule, §7.14).
- Source is the journal; the projections are a cross-check. Sales (`C`) and returns (`D`, by `correctionKind`)
  are counted separately; `transaction_count` is unchanged (D-314). Training and voided rows are excluded from
  takings and reported on their own; a row that is both is reported under training only (J-49, S5-13).

**Changed in 1.13.0** (lane `saft` unit P3-4, review nits only — no migration, no behaviour change on valid data).
`ZReportErrorCode` gains **`projection-value-malformed`**: a projection figure that is not canonical integer text.
It was formerly reported as `projection-disagrees-with-journal`; that code now means only a real disagreement.

**Changed in 1.14.0** (item 7 groundwork, lane `saft` unit Z-2 — no migration, no route,
no UI, no file; `.planning/z-report/SPEC.md` § Addendum AC-Z.10…16, PLAN §10, J-56…J-60, ZB-1…ZB-10; D-317).
`src/reports` adds `formatZDaySummary(report: ZReportCore): string` (pure, synchronous), `Z_SUMMARY_FORMAT`
(`'pos-z-day-summary/1'`) and `Z_SUMMARY_COLUMNS`; `ZReportErrorCode` gains `unsupported-content-version`.
- **Provisional, commercial, not SAF-T** (E-08). It returns a string; writing or sending it is S-4.
- Format: U+FEFF, `;`, RFC 4180 quoting, CRLF after every record; 11 columns (PLAN §10.4); decimal-comma
  amounts with 2 decimals and a leading `-`; four META rows (`format`, `provisional`, `content_version`,
  `company_id`) open every block. A text cell starting with `= + - @`, TAB, CR or `'` gets a `'` prefix.
- A report that is not `provisional: true, contentVersion: 1` is refused (`unsupported-content-version`).

**Also in 1.14.0** (item 7 groundwork, lane `saft` unit Z-3 — no migration, no route,
no UI, no file; `.planning/z-report/SPEC.md` § Addendum AC-Z.17…19, PLAN §10 J-61, ZB-1, ZB-8; D-317).
`src/reports` adds `computeZReportRange(db: DbDriver, q: ZReportRangeQuery): Promise<ZReportRange>`,
`formatZRangeSummary(range: ZReportRange): string`, `Z_RANGE_MAX_DAYS` (`184`) and the two types;
`ZReportErrorCode` gains `invalid-date-range`.
- One `computeZReportCore` per business date, sequential, each in its own snapshot; `fromDate…toDate`
  inclusive, ascending, empty days kept; dates step in UTC calendar arithmetic.
- `fromDate > toDate` or a span over 184 days is refused with `invalid-date-range` before any query; a bad
  date or id with the Z-1 codes. Any day's error (incl. `needs-a-root-driver`) fails the range, unwrapped.
- The summary has one header, then each day's block (its own META rows); a 1-day range equals
  `formatZDaySummary` of that day. Provisional, commercial, not SAF-T; writing or sending it is S-4.

**Changed in 1.15.0** (item 5, staff & authority, build unit S-U1a — migration `0009`; plan
`.planning/staff-authority/PLAN.md` §2; decisions D-450…D-455, D-463, D-464. Version and migration number
are assigned at merge, LANES R-2). **⚠️ Breaking for anything that inserts into `employee`** without the
two names — today tests only; nothing under `src/` writes `employee`.
- **Schema (`0009`).** `employee` (§3) gains `first_name` (`text NOT NULL`, 1..50 characters — SAF-T
  `firstName` String50), `sur_name` (`text NOT NULL`, 1..100 — `surName` String100), `role`
  (`text NOT NULL DEFAULT 'staff'`, `staff` | `manager`; **a label only — it authorises nothing** until the
  PIN/authority design is approved, D-452) and `deactivated_at` (`timestamptz`, nullable; the application
  never deletes an employee, D-453). Neither name has a default, and **the migration refuses a database that
  already holds an employee row** (`23502`, rolled back whole, version not recorded) — a backfilled name would
  be a fabricated fact (D-451). `created_at` is unchanged and **is** SAF-T `dateOfEntry`/`timeOfEntry`,
  rendered in Europe/Copenhagen (D-450). `name` (0001) stays, **deprecated** (D-454).
- **Immutability (`0009`, D-463).** An `ENABLE ALWAYS` row trigger, `employee_immutable_columns`, refuses
  (`P0001`) any UPDATE that changes `id`, `company_id`, `emp_id`, `created_at` or `name`, and any change to
  `deactivated_at` once it is non-NULL (one-way: NULL → an instant; re-stamping the same instant is a no-op).
- **Grants (`0009`, D-455, D-464).** `pos_app`'s table-level UPDATE on `employee` (`0004`) is narrowed to
  column-level `UPDATE (first_name, sur_name, role, deactivated_at)`; SELECT, INSERT unchanged; no DELETE.
  So an UPDATE of `emp_id`, `company_id`, `created_at`, `name` or `id` is **refused to `pos_app` on Postgres
  by privilege (`42501`); on a PGlite till by the trigger only, which the single superuser can drop
  (D-186)** — a temporary control, not a guarantee. The grants block raises when `pos_owner` exists but
  `pos_app` does not (fail-closed). The trigger function has EXECUTE for no one.
- **Not in this version.** No `src/` code reads or writes the new columns (the in-process staff API is
  S-U1b; the export's reader is lane saft S-U-5, so SAF-T export gap F-6 stays). No route, UI or CLI.
  `finaliseSale` is unchanged (attribution checks are S-U2).

**Changed in 1.16.0** (item 16, SAF-T writer, lane saft unit S-U-5 — no
migration, no signature change; plan `.planning/saft-export/PLAN.md` §6.5, J-71…J-77 and amendments SA-1…SA-7).
**Behaviour change, not breaking:** `productionMasterData` now returns `employees` when the company has any.
- **What it reads.** One SELECT of `emp_id`, `first_name`, `sur_name` and `created_at` from `employee` (§3),
  scoped to the export's company, through `appendOnly`. It never selects `role`, `deactivated_at` or the
  deprecated `name`. `pos_app` already holds SELECT on `employee` (`0004`), so no grant changes.
- **What it emits.** `firstName`/`surName` are copied verbatim (no trim, no split, no fallback).
  `dateOfEntry`/`timeOfEntry` are `created_at` rendered in Europe/Copenhagen (D-450), the same path as the
  signed `transDate`. **No `employeeRole` is emitted** (J-74). Deactivated employees are included, because the
  file must resolve every `empID` (J-75). Names have no history, so re-exporting an old window shows the
  current name (advisor question S5-26).
- **Which employees reach the file.** Only the ones referenced in the window (D-196, unchanged). The others are
  in memory for one export but never in the XML.
- **Gap F-6** is no longer reported for a referenced employee that has a row. It still fails closed for an
  `empID` with no detail, for example an employee inserted between the master read and the snapshot. The
  master data is read outside `exportSaft`'s `REPEATABLE READ` (SA-1).
- **Personal data.** Employee names in a file are personal data. Before a real deployment onboards real
  staff, the S-3 check (D-196) and D-462's retention/erasure question (S-5) must be answered (J-76). Until
  then only TEST-ONLY data flows.

**Also in 1.16.0** (item 4, lane checkout unit U-K3a, D-415 — no migration, no `src/core` change). New **§7.15
Pre-finalisation event payloads v1**: the till's first production writers of `sale.started`, `sale.line_added` and
`sale.discontinued`, each payload pinned by a strict assert in `src/checkout/events.ts`.

**Changed in 1.17.0** (item 5, staff & authority, build unit U-A2a — migration `0010`; design
`.planning/staff-authority/AUTH-DESIGN.md` §1.3, §2, §5, human-approved S-1 design D-467; decisions D-471, D-475,
D-479, D-493, D-494. Version and migration number are assigned at merge, LANES R-2). Additive: nothing that
compiled or inserted before breaks.
- **Event types (`0010` §3, §4).** Four new journal event types, fourteen in all: `staff.signed_in`,
  `staff.signed_out`, `authority.approved`, `staff.account_changed`. `journal_event`'s event-type CHECK (`0001`'s
  inline `journal_event_event_type_check`) is replaced by `journal_event_event_type_chk` listing the fourteen;
  `EVENT_TYPES` in `src/contract/types.ts` moves with it. **No writer exists yet** — U-A2b (lock/unlock),
  U-A3 (sign-in/out), U-A4 (approval), U-A5 (account changes) — and their payloads never carry PIN material
  (AUTH-DESIGN §5). They carry no transaction: replay materialises nothing from them
  (`TRANSACTION_BEARING_EVENT_TYPES` is unchanged).
- **SAF-T mapping (`src/export/mapping-defaults.ts`, lane saft's file, D-494).** `saft_event_type` is the
  event-type name, as for the other ten (the pointer, never the code). `PENDING_ADVISOR_MAPPING.eventType` gains
  `staff.signed_in` → **13003** (Employee log in), `staff.signed_out` → **13004** (Employee log out),
  `authority.approved` → **13999** and `staff.account_changed` → **13999** (Øvrige), each `pendingAdvisor`. Each
  pointer is its own `basics` row, so the two 13999 types export as **two distinct `basics` rows** (`basicID`
  unique across types). The U10-ratified `SAFT_PREDEFINED_BASIC_ID` table is unchanged.
- **Schema (`0010` §1, §2).** New table `employee_credential` (§3): `employee_id` **PK**, `company_id`, both
  NOT NULL, `(company_id, employee_id)` → `employee (company_id, id)` (new unique index
  `employee_company_id_id_key`; a cross-tenant row is `23503`); `pin_credential` (nullable; the U-A1 encoded
  form from `encodePinCredential` and nothing else — a CHECK anchors the whole encoded structure, ≤ 512
  characters; it is the only database-side guard against non-encoded content);
  `failed_count` (`integer NOT NULL DEFAULT 0`, ≥ 0, consecutive failures); `locked_until` (only when
  `failed_count` ≥ 5); `set_at` (NULL exactly when `pin_credential` is); `must_set` (`boolean NOT NULL DEFAULT
  true`; `false` requires a credential); `setup_expires_at` (only while `must_set`). The lock tier is derived from
  `failed_count` (D-471); no permanent-lock flag, no PIN length. Mutable state, **not** a journal table.
- **Grants (`0010` §4).** `pos_app`: `SELECT, INSERT, DELETE` and column-level `UPDATE` of every column except
  `employee_id` and `company_id` on `employee_credential`; nothing else changes. Fail-closed like `0009` (raises when `pos_owner` exists but `pos_app` does not).
- **Not in U-A2a itself** (U-A2b, below, adds them in the same 1.17.0). No `verifyPin`, no lock arithmetic, no
  row-lock discipline; no code under `src/` reads or writes `employee_credential`. No route, UI or CLI in either unit.

**U-A2b** (same version, no schema change; `src/staff/pin-attempts.ts`, AUTH-DESIGN §2, D-471, D-496). The first
writer of `employee_credential` and of `staff.account_changed`. `verifyEmployeePin` locks the credential row
`FOR UPDATE`, refuses a locked attempt without scrypt and without counting, and on every 5th consecutive failure
sets `locked_until` (1/5/15/30 min) and appends `staff.account_changed` in the same transaction — `employee_id` =
the subject, `cash_register_id` = the register, payload v1 `{ change: 'locked', subjectEmployeeId, lockMinutes }`.
`clearLock` (internal, not in the barrel, ungated until U-A5) appends `{ change: 'unlocked', subjectEmployeeId }`
with the clearing manager as `employee_id`. `saft_event_type` = `'staff.account_changed'`;
`saft_predefined_basic_id` NULL. No PIN material in any payload. Per-register throttle (§2.2): not built.
**`now` is server-owned; never from a request or a till clock** — the exported functions take no clock (`new Date()`
on the server); the `…At` variants that take one are test-only and not in the barrel.

**Changed in 1.18.0** (item 5, staff & authority, build unit S-U2 — sale attribution in the finalise path;
plan §4, decisions D-458…D-461, D-465, D-466; no migration; version assigned at merge, LANES R-2; U-K6 is 1.19.0; saft entries follow as 1.20.0+). **⚠️ Breaking at the type level for every caller of `finaliseSale` and `recordCorrection`:**
  `employeeId` (`employee.id`, a uuid) is now **required** (`readonly employeeId: string`, was
  `?: string | null`). A missing or null value is refused at ingress as **`employee-required`**, before the
  uuid-shape check and before any connection is used. Inside the transaction, in I-5 — after the idempotency
  pre-check and before `allocate`, so **a refusal burns no number** — one read
  (`SELECT emp_id, deactivated_at FROM employee WHERE id = $1 AND company_id = $2`, no row lock, D-461)
  refuses **`employee-not-found`** (no such row *in this company*; another company's employee is answered
  identically), **`employee-deactivated`** (judged at commit time, not at `occurredAt`, D-465) and
  **`emp-id-mismatch`** (the signed `empId` differs from the row's `emp_id`; the message names neither value).
  A retry of an already-recorded `eventId` is answered at I-4 and **still replays after the employee is
  deactivated**; journal replay (§7.13) does not re-check active status — history is not re-judged. Tender
  `empId`s are **not** validated (D-460); the export's `DANGLING_POINTER` check stays the backstop. See
  §7.8 *Attribution* for the limitation: **attribution is caller-asserted, not authenticated.** `src/core`
  does not import `src/staff`; the check is SQL inside the transaction. No route, UI or CLI.

**Changed in 1.19.0** (item 4, lane `checkout` unit U-K6 — migration **`0011`**, payload **version 2**;
`.planning/checkout/PLAN.md` §3 U-K6, SPEC AC-13; D-161, D-407, D-414). Full text: **§7.16**.
- **Schema (`0011`).** `transaction_line.art_group_id` (`text`, nullable, `CHECK ~ '^G[0-9a-f]{32}$'`, SAF-T
  `ctLine/artGroupID`, a pointer to `basics` type 04) and `transaction_line.ppu` (`numeric(24,6)`, nullable,
  `CHECK >= 0`, SAF-T `ctLine/ppu`). No backfill: every line written before `0011` keeps NULL. Grants unchanged
  (table-level; no new relation, so no `PRIVILEGE_MATRIX` entry).
- **`src/core/events.ts`.** `TRANSACTION_PAYLOAD_SCHEMA_VERSION` is now **`2`** (what is written); new
  `TRANSACTION_PAYLOAD_SCHEMA_VERSIONS` (`[1, 2]`), `FinalisedLineV2`, `TransactionPayloadCoreV2`,
  `TransactionPayloadV2`, the unions `TransactionPayloadCore` / `TransactionPayload`, and the validators
  **`assertTransactionPayload`** / **`assertTransactionPayloadCore`** (read either version).
  `assertTransactionPayloadV1` / `…CoreV1` now read **version 1 only** (they used to read "the" version, which
  was 1) and `TransactionPayloadCoreV1.schemaVersion` is the literal `1`.
- **`src/core/finalise.ts`.** `FinaliseLineInput` gains optional `artGroupId` and `ppu` (`string | null`);
  a malformed value is refused at I-2 (`art-group-id-shape`, or `quantity-shape` for `ppu`) before a number
  is drawn. `quantity-shape` now also refuses a `qnt` or `ppu` with more than 18 digits before the point
  (`numeric(24,6)`'s limit). New code **`ppu-mismatch`**: a stated `ppu` without a `qnt`, or one where
  `ppu × qnt ≠ lineAmntIn` exactly (bigint micros, DKK minor unit 1/100; D-430). New code
  **`schema-version-mismatch`** (`FinaliseError` on the I-4 retry read-back, `ReplayError` in replay):
  a `journal_event` row whose `schema_version` differs from its payload's `schemaVersion`. `FinalisationResult.payload` is a `TransactionPayload` (v2 when written by this call; on the I-4
  retry path, whatever version the journal holds). `AcceptedLine` gains `artGroupId` and `ppu`.
- **`src/journal/repository.ts`.** `TransactionLineInput` gains optional `artGroupId`, `ppu`;
  `TransactionLineRow` gains `art_group_id`, `ppu`.
- **`src/core/replay.ts`, `src/core/receipt-source.ts`.** Read both versions. The receipt does **not** read
  the two keys: `RENDERER_VERSION` is unchanged and a v1 and a v2 payload of the same sale render the same
  bytes. Corrections still write no `artGroupId`/`ppu` (their payload is v2 with neither key).

> **Changed in 1.20.0** — lane `saft` unit X-1 (D-336, D-337; version assigned at integration, LANES R-2).
> **No migration.** Item 16, SAF-T writer: `ctLine/artGroupID` and `ctLine/ppu` from `0011`'s columns.
> - **`src/export/types.ts`.** `SaftBasicType` gains `'04'`. `SaftSourceLine` gains optional
>   `artGroupId` and `ppu` (`string | null`, absent = null). `SaftDocCtLine` gains optional `artGroupID` and
>   `ppu`. `SaftMasterData.basicDesc` gains an optional `artGroup` map (`art_group_id` → category name).
>   `SaftGapCode` is unchanged: a group with no known description is `BASIC_DESC`, owner `catalogue`.
> - **Writer.** A line with a stored `art_group_id` emits `artGroupID` and registers ONE basicType 04 `basic` row
>   per distinct value, described by the category's current name; a stored `ppu` is emitted verbatim.
>   `artGroupID` is written BEFORE `artID` and `ppu` AFTER `amntTp` (XSD order, not field order). A negative
>   `ppu` is refused `NEGATIVE_AMOUNT`. A line with neither value serialises byte-for-byte as before.
> - **`productionMasterData`.** Fills `basicDesc.artGroup` from the catalogue's public
>   `listCategories(…, { includeArchived: true })`; `basicDesc` is now present when the company has a
>   category even if it has no `saft_basic` row. `Article.artGroupID` is still never set (J-31).
> - **Behaviour change a caller can see:** an export of a window that holds v2 lines now contains
>   `artGroupID`/`ppu` and type 04 `basics` rows. Nothing else in the file moves.

**Changed in 1.21.0** (item 5, staff & authority, build unit U-A3 — operator sessions; version assigned at integration, LANES R-2;
decisions D-500…D-504, D-515). **No migration.** The lane drafted this paragraph under 1.17.0, which had already shipped; it is
moved here rather than edited into a released section. 1.17.0's text is unchanged. It adds the `staff.signed_in` /
`staff.signed_out` writers (both event types exist since `0010`) and the `src/staff` session API.

**U-A3** (no schema change; `src/staff/session.ts`, AUTH-DESIGN §3, §5, D-472, D-477). The first
writer of `staff.signed_in` and `staff.signed_out`. `signIn` (after `verifyEmployeePin`) mints an `OperatorContext`
(WeakSet-branded; only this module mints it) and a 256-bit `randomBytes(32)` base64url token, registered in an
in-process `OperatorSessionRegistry` keyed by SHA-256(token) — the token itself is never stored, journalled or put in
an error. Sessions are register-bound; they end on idle (server clock, default 60 s, per-company 15–300 s), another
employee signing in on the register (`switched`, written in the same transaction as the new `staff.signed_in`),
`signOut` (`locked`), `endSessionsForEmployee` (`deactivated` or `role_changed`), or server restart (registry empty,
no event). **`staff.signed_out` reason set (payload v1, closed):** `idle` · `switched` · `locked` · `deactivated` ·
`role_changed` — `role_changed` is added to AUTH-DESIGN §5's four by U-A3 (coordinator decision, D-504).
Events: `employee_id` = the operator, `cash_register_id`/`location_id` = the register's, payload v1
`{ cashRegisterId }` / `{ reason }`, `saft_event_type` = the type name, `saft_predefined_basic_id` NULL, UUID v7.
Idle ends are journalled lazily (next sign-in/out/sweep) with `occurred_at` = the moment the session went idle.
A token presented at another register is refused (`wrong-register`) **and ends that session**, journalled `locked`.
`attributionFrom(registry, ctx, { companyId, cashRegisterId })` → `{ employeeId, empId }` is the hook for till-facing
services, safe on a held context: it throws `not-an-operator-context` (look-alike, or minted by another registry),
`session-ended` (ended, or past its idle deadline on the registry clock — then ended there and its `idle` sign-out
queued) or `context-mismatch` (company or register differs from the expected); it does not refresh the idle clock;
`empId` is the employee row's at sign-in, never the client's; `src/core` keeps plain ids (D-477). No route, IPC, UI or CLI: `signIn` stays unexposed until the §2.2 throttle lands (D-499 h).

**Changed in 1.22.0** (item 13 groundwork, lane `saft` unit U-O1a — structural sync-ingest pre-check; version assigned at integration, LANES R-2;
decision D-330, D-523). **No migration.** The lane drafted this paragraph under "1.17.0+", which had already shipped; it is
moved here rather than edited into a released section. It adds the `src/sync` module only.

**U-O1a** (no migration, no route, no caller, no UI; `.planning/offline-numbering/PLAN.md` § "U-O1a acceptance criteria", RA-13, RA-14; D-330).
**New public module `src/sync`** (`src/sync/verify-batch.ts`): `verifySyncBatch(db: Db, batch: SyncBatch):
Promise<SyncBatchAccepted>`, `SyncBatch` (`{ companyId, events: readonly JournalEventRow[] }` — exactly what
`replayEvents` consumes; no new wire format), `SyncBatchAccepted`, `SyncRefusalCode`, `SyncRefusalSubject` and
`SyncBatchRefusedError` (thrown; `code`, `subject: { cashRegisterId, nr }` — no personal data).
- A read-only pre-check (SELECTs only) run **before** `replayEvents`, never instead of it. It refuses the whole
  batch with `SYNC_NR_TAKEN` / `SYNC_ALREADY_APPLIED`, `SYNC_NOT_ON_TIP`, `SYNC_CHAIN_BROKEN`,
  `SYNC_NR_NOT_INCREASING` or `SYNC_CORRECTION_BELOW_ORIGINAL`, checked in that order. Sync is in order per
  register: an orphan is refused. Only the register's single open chain segment may be extended, and `nr` must
  exceed the register's highest `nr` on the server across all its segments.
- `SYNC_ALREADY_APPLIED`: the whole batch is already applied — every event, transaction or not, is on the
  server and identical there in every stored column but `recorded_at` (the server's own stamp): `company_id`,
  `location_id`, `cash_register_id`, `employee_id`, `event_type`, `occurred_at`, `payload` (jsonb equality),
  `schema_version`, `saft_predefined_basic_id`, `saft_event_type`;
  each transaction under its own `nr` with an identical `event_id` and signature; safe to treat as an
  acknowledgement. Still thrown. A partial overlap (some applied, some new), an altered event, and any other
  collision are `SYNC_NR_TAKEN`: the till re-sends from the server's tip.
- **⚠️ It verifies no signature** and trusts no certificate: that is U-O1b, waiting on B-saft-5 (S-1/S-2).
- Known gaps, left to U-O1b / replay: on the no-overlap path, non-transaction events already on the server with altered content are not checked, and a batch with zero transaction events returns ok without a check.
- Reads payload version 1 and 2 (`assertTransactionPayload`), exactly what `replayEvents` accepts (D-523).
- Not atomic with the replay that follows: **a future caller must run it inside the same database
  transaction as the replay** (TOCTOU). Nothing calls it today.

**Changed in 1.23.0** (item 5, staff & authority, build unit U-A2c — per-register PIN throttle; version assigned at integration, LANES R-2;
decisions D-535…D-539, D-660). **No migration.** The lane drafted this paragraph unnumbered; it is placed here and the
shipped U-A2b (1.17.0) and U-A3 (1.21.0) text above is left as released — this section supersedes the two clauses it names (D-661).
**U-A2c — per-register PIN throttle (AUTH-DESIGN §2.2).** Every PIN attempt is throttled per register —
`verifyEmployeePinAt` (hence `verifyEmployeePin` and `signIn`) and every future caller (U-A4a's `authoriseAction`):
once a register has ≥ 20 failed (rejected or locked) attempts in 10 minutes — thrown attempts do not count — for the
next 10 minutes at most one attempt per 2 s is checked. Others get `{ ok: false, reason: 'throttled', retryAfterMs }`
(integer ms, 1…2000) before any transaction, row lock, pepper call or scrypt, and are not counted. The state is in-memory,
module-private, not journalled and reset on restart. New barrel exports (constants only; the functions stay internal):
`REGISTER_THROTTLE_FAILURES` (20), `REGISTER_THROTTLE_WINDOW_MS` (600 000), `REGISTER_THROTTLE_DELAY_MS` (2 000),
`REGISTER_THROTTLE_DURATION_MS` (600 000). `VerifyEmployeePinInput.registerId` may be `null` for a back-office
surface with no register (one bucket per company; lock events then carry no register or location; `signIn` still refuses
a null register with `invalid-input`). `StaffAuthErrorCode` gains `unknown-company` (null register, company absent); an
unknown register or company creates no throttle entry. A `pin` that is not a string of at most 64 characters throws
`PinInputError` before the throttle. This replaces "Per-register throttle (§2.2): not built" (§ U-A2b), and D-499 (h)'s
"signIn stays unexposed" clause (§ U-A3), with: "exposure only through a reviewed route unit meeting PLAN-AUTH-UNITS §5".
**D-499 (h) is retired** (2026-10-31, at integration, merge-queue row 35, D-582): throttle ACs 3 (ordering), 5 (burst)
and 9 (unknown register/company) are green on the integrated head. The throttle exists; D-499 (a)–(g) stay in force.

**Erratum 2026-10-31 (D-662) — wording only; no behaviour change, no version bump.** §7.15 said the three
pre-finalisation events carry `journal_event.employee_id` "NULL until lane staff lands". That was stale. Since U-K3a,
`journal()` in `src/checkout/service.ts` has written `TillContext.employeeId`. The column was NULL in practice only
because the till boot passed `null`. Since 1.18.0 (S-U2), `finaliseSale` refuses a missing employee, so a till that
finalises sets one; the dev boot seeds a synthetic employee for this (D-438; its supersession of D-427 (3) is recorded in D-662). NULL is
still admitted by `TillContext` and is still gap F-7. The §7.15 sentence is corrected in place and cites this note.

**Changed in 1.24.0** (item 5, staff & authority, build units U-A4a + U-A5b — authority grant and `staff.manage` lifecycle; version
assigned at integration, LANES R-2; decisions D-473…D-478, D-516, D-524…D-532, D-660, D-736…D-740). **No migration** (`0011` stays the latest).
The lane drafted these two blocks unnumbered; they are placed here and the shipped text above and in §7 is left as released
(D-661, merge-queue row 35's precedent). This section supersedes, by name:
- **§ U-A2b (1.17.0)**, "`clearLock` (internal, not in the barrel, ungated until U-A5) appends `{ change: 'unlocked', … }`": `clearLock`,
  `clearLockAt` and `ClearLockInput` are **removed in 1.24.0**; the manager's lock clear is the grant-gated `clearEmployeeLock` (below).
  Also in `pin-attempts.ts`: every attempt takes the **employee row first** (`FOR NO KEY UPDATE`), then the credential row `FOR UPDATE`,
  one lock order across `verifyEmployeePin` and `manage.ts` (D-531). PG17-unproven (D-224).
- **§ U-A3 (1.21.0)**, "No route, IPC, UI or CLI: `signIn` stays unexposed until the §2.2 throttle lands (D-499 h)" (already replaced
  in 1.23.0): `signIn`, `verifyEmployeePin`, `authoriseAction` and `resolveOperator` may be exposed **only through a reviewed route unit
  meeting PLAN-AUTH-UNITS §5** (D-499 (h) retired, D-582; D-499 (a)–(g) stand). Correction and void routes additionally need their own
  S-1 exposure approval (AUTH-DESIGN §7, U-A7d).
- **§7.8**, the in-transaction pipeline sentence ("… the **attributed employee** check … → **allocate** → the chain segment …"): see
  **A-1 placement** below.
- **§7.14**, the warning "No authority check on who may issue a refund … (D-107)": see **Corrections need a grant** below.

**A-1 placement (§7.8, U-A4a).** Inside the one transaction the order is now: the idempotency pre-check → the company and register
lookup → the attributed employee check → **allocate** → (a correction: the F-4 re-read and `resolveBody`) → **A-1** (only when a
grant is carried: not expired on `deps.now()`, approver re-read `FOR SHARE` and still an active manager, append `authority.approved`
with `event_id = grantId`) → the chain segment and its tip → format → sign → render → append the event → the journal row → lines and
tenders → `rendered_receipt` → project. A plain `SALE` issues no A-1 statement.

**Corrections need a grant (§7.14, U-A4a, AUTH-DESIGN §4.3).** `recordCorrection` refuses without an `AuthorityGrant`
(`authority-required`), and the grant must be genuine, bound to this event, company, register, original and requester, unexpired,
from a still-active manager and unspent (step A-1). Exposing a correction or void through any route, IPC, UI or CLI needs its own
S-1 exposure approval (AUTH-DESIGN §7, U-A7d); exposing one without it is an ESCALATION S-1 stop. U-A4a + U-A5b close the D-107
tripwire **in code**; **D-107 stays in force as a merge-queue tripwire until U-A4b** (the service layer and approval-token registry)
is on `main`.

**U-A4a** (no schema change; `src/core/authority.ts`, `src/staff/authority.ts`, `src/core/finalise.ts`,
AUTH-DESIGN §4, D-473, D-474, D-477, D-478). The first writer of `authority.approved`, and the end of the D-107
tripwire. `authoriseAction(db, { pepper, sessions }, { companyId, cashRegisterId, approverEmployeeId, pin, action,
forEventId, requestedBy, bind })` checks `requestedBy` with `attributionFrom` (before any PIN attempt), the PIN with
`verifyEmployeePin`, then the approver is active with role `manager`; it returns `{ ok: true, grant }` or
`rejected` / `locked` / `not-a-manager` / `throttled` (`retryAfterMs`; U-A2c, D-660; no grant is minted and nothing is written). The `AuthorityGrant` is frozen and branded in a `src/core` registry whose
one-shot issuer `src/staff/authority.ts` claims (`src/core` imports nothing from `src/staff`): `grantId` (UUID v7),
`companyId`, `cashRegisterId`, `action` (closed: `correction.full_cancellation` · `correction.partial_refund` ·
`sale.void` · `sale.discount` (reserved) · `staff.manage`), `forEventId`, `bind`, `approverEmployeeId`,
`requestedByEmployeeId`, `selfApproved`, `issuedAt`, `expiresAt` (= issuedAt + 60 s, server clock). `FinaliseSaleInput`
and `RecordCorrectionInput` gain `authority?`. **Required** for every non-`SALE` kind (refused at `recordTransaction`'s
entry, before a connection) and for a `SALE` with `voidTransaction: true`; **refused** on a plain `SALE`. Refusal codes:
`authority-required`, `authority-grant-not-issued`, `authority-mismatch` (`field` = `authority.<action|companyId|
cashRegisterId|forEventId|bind|requestedByEmployeeId>`; bind is `{ correctsTransactionId }` for a correction, `{}` for a
void), `authority-grant-expired`, `authority-approver-revoked`, `authority-grant-already-used`. A grant dated more than 5 s after the server clock is refused `authority-grant-not-issued` (D-736). Expiry is checked at A-1,
after I-4, so a retry replays without spending or refusing. Approval event: `employee_id` = approver, `occurred_at` =
`issuedAt`, payload v1 `{ action, forEventId, requestedByEmployeeId, selfApproved, bind }`, `saft_event_type`
`'authority.approved'`, `saft_predefined_basic_id` NULL. It rolls back with a refused write. No PIN in any result,
error or event. Not here (U-A4b): the service layer, the approval-token registry, `findRecordedTransaction`.

**U-A5b** (no schema change; no migration; merges **together with U-A4a**,
D-478; `src/staff/manage.ts`, `src/staff/cli.ts`, `src/staff/cli-main.ts`, AUTH-DESIGN §4.1, §6, D-516, D-524…D-532). Together with U-A4a it closes the D-107 tripwire **in code**; it opens no route, IPC, UI or CLI to
`recordCorrection`, `authoriseAction`, `signIn` or `verifyEmployeePin`.
- **`updateEmployee`** no longer changes a role: a patch carrying `role` is refused `StaffError` `authority-required` (field `role`) before
  any read or write; `UpdateEmployeeInput` loses `role`. `StaffErrorCode` gains `authority-required` (additive). Names stay ungated.
- **`deactivateEmployee`** moves to `manage.ts` and changes signature: `deactivateEmployee(db, { sessions }, { companyId, employeeId, eventId,
  authority })`. **`changeEmployeeRole`**, **`startPinReset`**, **`clearEmployeeLock`**, **`setOwnPin`**, **`changeOwnPin`** are new
  (barrel). The ungated `clearLock` of U-A2b is **removed**. Errors are `StaffManageError` (codes: `invalid-input`, `authority-required`,
  `authority-grant-not-issued`, `authority-mismatch` (`field` = `authority.<action|companyId|forEventId|bind>`), `authority-grant-expired`,
  `authority-approver-revoked`, `authority-grant-already-used`, `unknown-employee`, `employee-deactivated`, `role-unchanged`,
  `last-manager`, `self-clear`, `no-pending-setup`, `setup-window-closed`, `journal-not-written`).
- **The `staff.manage` grant** (action `staff.manage`; `forEventId` = the `staff.account_changed` event id the caller mints; `bind` exactly
  `{ change, subjectEmployeeId }` plus `newRole` for `role_changed`; `change` ∈ `role_changed` · `deactivated` · `pin_reset_started` · `unlocked`)
  is spent **in the same transaction as the change**: managers locked `FOR UPDATE` in id order → not expired on the server clock → approver
  re-read, still an active manager → `authority.approved` appended with `event_id = grantId` (a second spend: `authority-grant-already-used`) →
  the change → `staff.account_changed` (`event_id` = `forEventId`, `employee_id` = the approving manager, payload per §5; a promotion adds a
  second `pin_reset_started`). A refusal rolls back the approval too. `clearEmployeeLock` with nothing to clear writes nothing and does not
  spend the grant.
- **`createEmployee`** refuses `role: 'manager'` (`StaffError` `authority-required`, field `role`; D-530); the host CLI creates a manager through the
  non-barrel `createManagerOnHost`. Creating a `staff` employee stays ungated (D-737: no route may expose it before it is grant-gated).
- **Future-dated and mis-wired (D-736, D-738).** A `staff.manage` grant dated more than 5 s ahead of the server clock is refused
  `authority-grant-not-issued`. `deactivateEmployee` / `changeEmployeeRole` refuse a `deps.sessions` that is not a real registry (`invalid-input`)
  before anything commits.
- **Sessions (D-516).** Every deactivation and every role change calls `endSessionsForEmployee` after its commit (`deactivated` /
  `role_changed`). `last-manager`: demoting or deactivating an active manager needs another active manager with a usable PIN.
  Promotion drops any verifier and opens the 10-minute window; deactivation drops the verifier. Reactivation is not built (deactivation is one-way).
- **PIN self-set / own change.** `setOwnPin` needs an open window (`no-pending-setup` / `setup-window-closed`); `changeOwnPin` needs a live
  `OperatorContext` and the current PIN through `verifyEmployeePin` (counters apply). Neither is exposed to any route.
  `ChangeOwnPinResult` = `SetPinResult` | `{ ok: false, refusal: 'wrong_current_pin' }` | `{ ok: false, refusal: 'locked', lockedUntil }` |
  `{ ok: false, refusal: 'throttled', retryAfterMs }` (a register throttle is not reported as a wrong PIN).
- **Host CLI** (`npm run staff:bootstrap` → `src/staff/cli-main.ts`): TTY only, `DATABASE_URL` must name this machine, PIN read twice with no echo,
  never in argv/stdout/errors; the pepper comes from the host's configured source, and **none is configured** (S-2 open), so the command
  stops with `pepper-source-not-configured`. Not exported from the barrel; `src/staff/cli.ts` is the only importer of `src/staff/bootstrap`.

**Changed in 1.25.0** (item 7, day-end, build unit U-D0 — the day-end contract stub; version and section number assigned at
integration, LANES R-2; decisions D-775…D-779, D-793, D-794). **No migration, no schema change, no released section edited.** Adds
**§7.17** (payload v1 of `drawer.opened`, `drawer.closed`, `report.x_generated`, `report.z_generated`, host options, stated limits)
and the U-D0 code it describes: types and constants (`src/drawer/types.ts`, `src/reports/period-types.ts`), strict payload checks
(`src/drawer/payload-checks.ts`, `src/reports/period-payload-checks.ts`, `src/reports/strict-payload.ts`), Danish message strings
(`src/drawer/messages.ts`) and signatures that throw or reject (`src/drawer/service.ts`, `src/drawer/open-orders-interim.ts`, `src/reports/day-end.ts`). Nothing writes
these events yet: `drawer.opened` / `drawer.closed` are **not** in `EVENT_TYPES` or the `journal_event` CHECK until U-D1 (its
migration takes the next free number at integration). No route, IPC, UI or CLI.

**Changed in 1.26.0** (item 5, staff & authority, build unit U-A7a — checkout takes the signed-in operator; version assigned
at integration, LANES R-2; decisions D-690…D-694). **No migration.**
**U-A7a — checkout takes the signed-in operator.** `TillContext` no longer carries `employeeId`/`empId`, and
`CheckoutDeps` gains `sessions: OperatorSessionRegistry`. Every `CheckoutService` method that changes or authorises the
order — `addLine`, `updateLine`, `removeLine`, `clear`, `finalise`, `next` — takes an `OperatorContext` (U-A3) as its last
argument, and attribution comes only from `attributionFrom`: the journal event's `employee_id`, the sale header's
`emp_id` and every `transaction_payment.emp_id` are the operator of **that** call (mid-sale switch: `sale.started` carries
the first operator, the sale the finalising one). `CheckoutErrorCode` gains `NOT_SIGNED_IN`: an ended, idle, foreign or
look-alike context — or, under the D-516 F-1 fallback (temporary, D-690), a deactivated employee — is refused before
anything is written and before the tender, and nothing is journalled.
`FINALISE_REFUSED`'s "no attributed employee" branch is deleted (unreachable). `view`, `current` and `receipt` take no
operator. D-405's process-config `empId` is retired. No route, IPC or UI exposes the service differently:
`recordCorrection` stays uncalled (D-107).
The F-1 fallback ships alongside U-A5b's session ending (1.24.0), which landed first: a deactivation through `manage.ts`
revokes the employee's sessions after its commit, so `attributionFrom` already refuses; the fallback still covers the moment
between that commit and the revocation, a deactivation whose `sessions` registry is not the till's (another process), and a
deactivation written outside `manage.ts`. Kept at integration, not refactored; whether to remove it (D-690) is U-A7b's call.
`apps/till/server/boot.ts` imports `signIn` and `resolveOperator` for the in-memory dev boot under a reviewed, file-specific
exception in `tests/staff/n1-guard.test.ts` (rule 1); U-A7b deletes that adapter and the exception with it (D-691).

**Changed in 1.27.0** (item 7, day-end, build units U-D1 + U-D1s — the drawer event types; version and migration number
assigned at integration, LANES R-2; decisions D-815…D-819, D-840…D-842). **Migration `0012`** (CHECK-only: `journal_event`'s
event-type CHECK widened from fourteen to sixteen; no table, column, index, grant or row). `EVENT_TYPES` gains
`drawer.opened` and `drawer.closed` (§4 now lists sixteen). New validate-and-append helpers in `src/journal/day-end-events.ts`
(strict `*V1Problem` check, then `append` in the caller's transaction; `DayEndEventError` codes `invalid-payload`,
`register-mismatch`, `journal-not-written`) — §7.17 "Event names to types". U-D1s maps both types in the SAF-T mapping table
(`src/export/mapping-defaults.ts`) to `13999` on their own `basics` rows, `pendingAdvisor` (D-630/D-840 default; 13005/13006 is
an advisor question). Neither type is transaction-bearing or in `SAFT_PREDEFINED_BASIC_ID`. This supersedes §7.17's 1.25.0
header sentence "The two new event-type names are **not** in `EVENT_TYPES` and not in the `journal_event` CHECK" (left as
released). Still no route, IPC, UI or CLI writes these events.

**Changed in 1.28.0** (item 7, AC-Z.45 — docs only; integrator, docs-10, per D-847's note; version assigned at integration,
LANES R-2). No code, schema, payload or behaviour change. §7.17's "Source of each SAF-T `eventReport` element" paragraph
(released in 1.25.0) becomes a table with one row per XSD-mandatory element (35): the 25 sources it named, unchanged in meaning but spelled out to
field level with SPEC §8's gap notes (G-Z5, G-Z7, residue R-C), plus
`reportType` (the event type), `companyIdent` and `companyName` (company master data), `reportDate` and `reportTime` (the
event's `occurred_at`, Europe/Copenhagen), `reportReceiptCopyNum`/`reportReceiptCopyAmnt` (gap G-Z4), `reportCorrLines`
(G-Z1), `reportPriceInquiries` (G-Z2) and `reportOtherCorrs` (G-Z3) — the rows `tests/reports/event-report-source-map.test.ts`
already held. The released paragraph is replaced in place because it is the same content in another shape; this entry is its
record. The writer that emits these elements is still item 16's.

**Changed in 1.29.0** (item 7, build unit U-D3b, D-873; text from PLAN §3.1 with §3.1's A-2 outcome, numbered at integration,
LANES R-2 — the PLAN's "1.28.0" was a placeholder). **No migration.** `ArtGroupFigureV1` (the elements of `XReportV1.artGroups[]` /
`ZReportV1.artGroups[]`, payload v1, §7.17) gains two keys beside `lineCount`, which stays:
`quantity` — the signed net Σ of `transaction_line.qnt` in the group (`C` lines add, `D` lines subtract), as canonical
decimal text with at most 6 fraction digits, no trailing fraction zeros, no `-0` (the XSD's `Amount6decimals` scale);
and `saleCount` — the number of distinct included transactions with at least one line in the group, counted like
`lineCount` (both directions). The strict check (`src/reports/period-payload-checks.ts`) requires both. Payload stays
`schemaVersion: 1` / `contentVersion: 1`: no `report.x_generated`/`report.z_generated` has ever been written (RESEARCH
F6; U-D7b is unbuilt). Which of `lineCount`, `quantity` or `saleCount` feeds SAF-T `artGroupNum` is item 16's choice
(SPEC §8 sub-table, D-858); its default is `saleCount` (D-873, v1.5.3 §5.5), on the advisor list for confirmation. The
§7.17 source table's `reportArtGroups` row carries that note (a one-cell edit of 1.28.0 text, recorded here; PLAN §3.1 said
no released section is edited — this note is the exception). Also in U-D3b (internal, no contract surface): the `nr`-range
scope and sections in `src/reports/period-query.ts`, and new `ZReportError` refusal codes (`invalid-nr` on inverted bounds, `unknown-payment-type`).

**Changed in 1.30.0** (item 7, build unit U-D5b, D-879; numbered at integration, LANES R-2). **No migration.**
`expectedMinor` on `DrawerClosedV1`, on `CountAttemptV1` and on `DrawerSessionSummaryV1` (X/Z `drawerSessions[]`) is SIGNED
text (`^-?[0-9]+$`, never `-0`), not minor text. It is derived from the journal (float + signed AC-Z.25 cash sum + leg terms)
and is negative when cash refunds in the window exceed float plus cash sales. `varianceMinor = countedMinor − expectedMinor`
as before; `reasonCode` is null exactly when `varianceMinor = 0`. `countedMinor`, `floatMinor` stay `>= 0`. Payload
`schemaVersion` stays 1 (D-879's amendment text, verbatim). In §7.17 the `drawer.closed` table row for `countedMinor` /
`expectedMinor` is split and two sentences gain a "signed since 1.30.0" note (edits of 1.25.0 text, recorded here). Also in
U-D5b (in-process only; no route, IPC, UI or CLI): `submitCount` / `confirmClose` bodies in `src/drawer/service.ts` — count
attempts held in memory until the close (D-876), the with-difference close needs no grant (D-877; ask 7-B open), a
recomputed expected that differs makes the count stale (D-878), and open orders do not block the close (D-880).

**Changed in 1.31.0** (item 7, build units U-D7a1 + U-D7a2, D-893…D-899, D-921…D-926; numbered at integration, LANES R-2,
per the driver's instruction). **No migration.** In the X/Z payload v1 (§7.17), `vatRates[]` figures: `vatMinor` in the `sales`
and `returns` sides is SIGNED text (`^-?[0-9]+$`, never `-0`) — it is Σ(incl − excl) per line, and a line-level rounding
oddity must not make a Z unissuable (D-921); `exclMinor` on those sides stays non-negative minor text (a sum of line amounts
under `CHECK (>= 0)`); `net` stays signed on both keys. The strict check (`src/reports/period-payload-checks.ts`) now checks
the per-date figure sections deeply (D-921). `ZReportErrorCode` gains `period-state-inconsistent` (U-D7a1, raised by
`assemblePeriod` on an impossible drawer journal; owed since merge-queue row 62). Also in these units, internal (no contract
surface): `assemblePeriod` (`src/reports/period-assembly.ts`), grand totals (`src/reports/grand-totals.ts`, D-922) and the
pure `buildXReportV1`/`buildZReportV1` builders (`src/reports/report-events.ts`). Nothing writes a report event yet (U-D7b);
payload `schemaVersion`/`contentVersion` stay 1. The §7.17 source table needs no change (`tests/reports/event-report-source-map.test.ts`
reads the same 35 rows; none names `vatMinor`'s sign).

**Changed in 1.32.0** (item 7, build unit U-D8b, the AC-Z.31 `apps/` half; numbered at integration). **No migration.**
Till server (`apps/till/server/`): boot passes `requireDrawerSession: false` (literal, present but OFF by default —
AC-Z.31 + AC-Z.54; the option is accepted by the checkout service since 1.31.0-era U-D8 but no route or DTO surfaces it)
and constructs ONE shared `SerialRunner` passed to checkout at boot and exposed on `TillInstance` for the drawer/report
services — closing the D-699/D-901 close-vs-finalise race at boot. HTTP mapping: `CHECKOUT_STATUS` maps
`DRAWER_NOT_OPEN` → **409** with the error's own Danish text (`Åbn kassen før kontant betaling.`) carried in the reply body;
no new route (D-421/D-107). Internal only — no §-table changes.

**Changed in 1.34.0** (item 7, build unit U-D14, lane dayend2; S-1 YES D-1128; design D-1132; numbered 1.34.0 at merge, R-2). **Migration `0013`**
(CHECK-only, seventeenth event type). `drawer.state_corrected` (§7.17): the manager-attributed corrective event, the ONLY
recovery from `drawer-state-inconsistent` — append-only, unsigned like the other drawer events (D-818), no `transId`.
`deriveDrawerState` waives every inconsistency among drawer events before the latest correction and applies the existing
strict rules to the post-correction sub-journal only; `DerivedDrawerState` gains `maxSessionSeq` (max over ALL opens) and
`openDrawer` continues above it. `DrawerService` gains `recoverState(operator, { reasonCode })` — managers only
(`not-a-manager`), refused `not-inconsistent` unless the state currently throws; `DrawerErrorCode` gains both codes.
Exposed only via the reviewed route `POST /api/drawer/recover` (apps/till/server, bearer + manager role before any query).

**Changed in 1.33.0** (U-A4b, lane item6, D-1128 U-A4b = YES; numbered at integration)
block on the then-current `main`). **No migration.** The till server gains exactly ONE
post-sale route, `POST /api/corrections` (bearer; D-421's envelope unchanged: `127.0.0.1` literal, `guard()`
first, strict headers, in-memory DB, never deployed or tunnelled). Combined request (AUTH-DESIGN §4.2 shape 1):
the body carries the correction (`eventId` client-minted UUID v7 = the dedup key, `correctsTransactionId`,
`kind` `'full_cancellation' | 'partial_refund'`, `lines?` for a partial refund naming the original's `lineId`s,
`payments` as a method enum `'cash' | 'card-manual'`) AND the approving manager's tile + PIN
(`approver: { employeeId, pin }`). The grant (`correction.<kind>`, bind `{ correctsTransactionId }`,
`forEventId = eventId`) is minted by `authoriseAction` on the service's stack and spent by `recordCorrection`
in core (U-A4a ingress + step A-1); **no approval token is issued or accepted**. The `authority.approved` event
(step A-1) is journalled in the same transaction as the correction with `employee_id` = the approving manager;
the correction's own `employee_id`/signed `empId` are the recording operator's (core ingress forces
`requestedBy` = the operator — D-1180). The refund tender's `paymentType` comes from checkout's `PAYMENT_TYPE`
list (`CASH`/`CARD_MANUAL`) mapped server-side — never a caller string (D-787); `CASH_ROUNDING` is not a refund
tender. A partial refund's header is computed server-side as Σ of the requested lines. Replay: the service reads
`findRecordedTransaction` (new, read-only) BEFORE any PIN check, so a recorded `eventId` replays with no grant;
the HTTP `Idempotency-Key` reply cache (fingerprint includes SHA-256(token)) makes the retry replay-safe at the
transport layer too; same key + different body → 409. The correction service lives in `src/checkout/correction.ts`
— the single file the D-107 boundary scan allows to import `src/core/correction`; the route file
`apps/till/server/routes/correction.ts` reaches core only through it. The D-107 tripwire is narrowed, not lifted:
no void, discount, `sale.void`, `sale.discount` or other correction route exists; the route-table and boundary
pins allow exactly this one. Cross-check: every `FULL_CANCELLATION`/`PARTIAL_REFUND` row has exactly one
`authority.approved` with `payload->>'forEventId'` = its id (detection only on a PGlite till, O-4 qualifiers).

**Changed in 1.33.0** (U-T8a grant-table slice, lane item6; numbered at merge with the
U-A4b block above). No migration.** The closed `AUTHORITY_ACTIONS` set (`src/core/authority.ts`) gains two
reserved members, per the human's answers 2026-12-01 (D-1128): **`order.line_void`** (6-A = A: a manager grant
on any value-lowering change to a foreign line — foreign = another adder, or rung before the order's last
park — and on a clear of an order holding one; bind `{ orderId, orderLineId }`, or `{ orderId }` for a clear)
and **`order.close_unpaid`** (6-B = A: the stuck-order exit, a manager-gated close with the rest recorded
unpaid, no money out, fallback C, never a reversal of taken legs; bind `{ orderId }`). `acceptBind`
(`src/staff/authority.ts`) validates exactly those key sets, all values UUIDs, before any PIN attempt. `order.line_void` is
**consumed** since U-T8a's service side: `updateLine`, `removeLine` and `clear` on `CheckoutService` take an optional
`OrderApproval { orderId, approver: { employeeId, pin } }`, check the manager's PIN (`authoriseAction`) after every other
refusal, and write the manager's `authority.approved` and the order's own event in one transaction
(`src/core/authority-spend.ts` matches and spends the grant; `finalise.ts` uses the same code). Foreign = another adder,
or rung before the order's latest park (by `orderSeq`); there is no session watermark, so one's own un-parked lines stay
one's own across a colleague's sign-in and a restart. A change that alters nothing returns the current state and writes no
event. `CheckoutErrorCode` gains `PIN_REJECTED`, `NOT_A_MANAGER`, `EMPLOYEE_LOCKED`, `REGISTER_THROTTLED`,
`INVALID_APPROVAL` and `APPROVAL_NOT_VALID`, and `CheckoutDeps.pepper` is required. `order.close_unpaid` stays RESERVED until
U-T8b's service path lands (D-591); an `order.*` grant cannot spend a correction (`authority-mismatch`). No route, IPC, UI or
CLI hands the service an approval yet — U-T8c's change-with-manager-PIN route waits for its own DoR (U-A7c + U-T9 + U-T8a
on `main`).

**Authoritative plan:** `.planning/event-core-sale-contract/PLAN.md` §4.
**In code:** `src/contract/types.ts` (`CONTRACT_VERSION` must equal the version above) ·
`db/migrations/0001_event_core.sql` · `db/migrations/0002_saft_and_replay_corrections.sql` ·
`db/migrations/0003_journal_immutability.sql` · `db/migrations/0004_role_grants.sql` ·
`db/migrations/0006_saft_master_data.sql` (the `company` column and SAF-T master data, 1.10.0) ·
`db/migrations/0008_journal_event_saft_event_type_not_null.sql` (`saft_event_type` NOT NULL, 1.11.0) ·
`db/migrations/0009_employee_master_data.sql` (`employee` names, role, deactivation; column-level grant; 1.15.0) ·
`db/migrations/0010_employee_credential_and_auth_events.sql` (`employee_credential`; fourteen event types; 1.17.0) ·
`db/migrations/0011_transaction_line_art_group_ppu.sql` (`art_group_id`, `ppu` on the line, 1.19.0) ·
`db/migrations/0012_drawer_event_types.sql` (event-type CHECK widened to sixteen, drawer types; 1.27.0) ·
`db/migrations/0013_drawer_state_corrected_event_type.sql` (event-type CHECK widened to seventeen, the corrective drawer event; 1.34.0) ·
`db/migrations/0017_kitchen_ticket_done.sql` (event-type CHECK widened to twenty-four, the kitchen done-ack; 1.36.0) ·
`db/provision.ts` · `src/db/port.ts` · `src/db/role-check.ts`.

> **What this document is.** The frozen agreement that units U-1 through U-6 build against, in
> prose, so it can be read cold by someone who was not in the room. **No unit may change anything
> in it without coming back to `PLAN.md`.** A silent contract change is the one thing this item
> must never do — the chain, once signed wrong, cannot be re-signed.
>
> **What it is not.** It is not an implementation. U-0 landed the schema, the port, the toolchain
> and this document, and deliberately no behaviour: no signer, no allocator, no projections, no
> repository logic. "Empty but structurally real" is what lets three units build in parallel.

---

## 1. The four pinned authority documents, and what changing each costs

All four are vendored in `tools/authority/` with URLs, read dates and checksums
(`tools/authority/README.md`). The pin set is **four documents, not three** — the XSD joined at
code review, 2026-09-02, because `PLAN.md` §6 U-6 makes it the load-bearing source for the SAF-T
sufficiency proof.

| # | Document | Pin | Vendored as | What it governs | **Cost of changing the pin** |
|---|---|---|---|---|---|
| 1 | Technical description, Danish SAF-T for cash register data | **v1.5.3** | `technical-description-v153.pdf` | `ctLine`'s 23 children, the 16 mandatory `cashtransaction` elements, `amntTp` semantics, the X/Z report structure | **High.** Field-level. A changed element list re-opens `docs/SAFT-SUFFICIENCY.md`, the `transaction_line` columns and `docs/COMPLIANCE-MAP.md`. Re-run U-6 in full. |
| 2 | Guideline for implementing digital signature in digital cash registers | **v1.5.2** | `signature-guideline-v152.pdf` | §4.2's format string — the 11 signed fields, their order, `"0.00"`, `hh:mm:ss`, `.` decimals; the pass criterion S-2 met | **Highest, and partly unpayable.** The signed string is fixed at 11 fields (AC-8). A change means every future signature differs — and **history cannot be re-signed**. Any move here is a replan of §4.4, not an edit. |
| 3 | Code list, Danish SAF-T for cash register data | **v1.3.0** | `code-list-v130.pdf` | The `predefinedBasicID` tables — `basicType` 13 (`13001`–`13028`, plus `13999` Other; the `journal_event` CHECK admits `13001`–`13999` since migration `0002` §5) and `basicType` 12 (`12001`–`12999`, the payment domain). ⚠️ Both are `predefinedBasicID` values, **not** `eventType`/`paymentType` values — see §4.2 | **Medium.** Data-level. Re-check `SAFT_PREDEFINED_BASIC_ID` in `src/contract/types.ts` and the `journal_event` / `transaction_payment` CHECK ranges. ⚠️ Extract with **`pdftotext -raw`** — see §5. |
| 4 | SAF-T XSD (`SAF-T.xsd`, from `saf-t.zip`) | **v1.0.4** | `saf-t.zip` | Types, repetitions and enumerations — **authoritative over the PDF** wherever they disagree | **Medium–high.** Validity-level. v1.0.4 is what U-6 builds from. ⚠️ `xsd-schema-definition-v103.zip` holds **v1.0.3** and is **provenance only** — see §5. |

**One document is newer than all four and is deliberately not read.**
`technical_description_...-v20_18082026.docx` (v2.0, 18/08/2026) is published on the same page.
Whether item 2b re-pins to v2.0 is a **human scope decision**, captured in `BACKLOG.md`.

---

## 2. The three identifiers — frozen, and never collapsed

`RESEARCH.md` §1 names collapsing these as **the single most likely coder error in this item.** It
is therefore the first line of the contract, and the compiler enforces it: `EventId`, `TransId` and
`ConsecutiveNumber` are branded types in `src/contract/types.ts` and are not assignable to one
another, although all three are strings at runtime.

| Identifier | Minted by | When | Load-bearing on | Replay behaviour |
|---|---|---|---|---|
| **`event_id`** (UUID v7) | **client** | at the user action | idempotent replay, dedup, offline capture (C3) | **the dedup key** |
| **`trans_id`** | **client** (may equal the event id) | at the user action | internal transaction identity → SAF-T `transID` | replayed as data |
| **`nr`** | **server**, per CVR | **at finalisation, immediately before signing** | momsbekendtgørelsen § 64 nr. 2 litra b | **read from the event, never re-allocated** |

> **The rule that makes AC-2 and AC-5 compatible.** `nr` is not business logic — it is a *statutory
> attribute recorded onto the event at finalisation and immutable thereafter*. **Replay reads it.**
> A replay that re-derives `nr` fails AC-2 the moment two registers interleave. U-4 asserts this
> directly, in a test named `replay-does-not-reallocate-nr`.

A canonical UUID string is exactly 36 characters, so `trans_id` fits SAF-T's
`IdentificationString36` without truncation. That is a deliberate choice, not a coincidence.

**`nr` is stored and passed as a string**, not an integer: SAF-T `nr` is an
`IdentificationString36` and the signed string carries it verbatim. The counter behind it is a
`bigint`; the rendering to text happens once, at allocation.

---

## 3. Entities

The hierarchy is the mandated SAF-T export shape (E-04), not a design preference:

```
company → location → cash_register → journal_transaction → transaction_line
```

Every table below exists in `db/migrations/0001_event_core.sql` from the first migration — including
the ones Milestone 1 will only ever have one row in. AC-4 is *dimensions exist*, not *dimensions are
used*.

**`db/migrations/0002_saft_and_replay_corrections.sql` (build unit U-S1) amends eight of them.** It
adds no table. Its own header states each change and why; the columns it introduces are marked
**`0002`** in the table below, and the two that carry a compliance position of their own are
**§3.5–§3.6** (`description`) and **§3.7** (`receipt_renderer_version`).

| Table | Carries | Discharges |
|---|---|---|
| `company` | `cvr` (8 digits), name; **`0006`**: `tax_registration_country` (nullable, no default — SAF-T `taxRegistrationCountry`, 1.10.0) | J-03, AC-4 |
| `location` | company, name | E-04, C5, AC-4 |
| `cash_register` | company, location, **`register_id`** *and* **`system_serial_number`** — two distinct identifiers | **J-06 (a) and (b)**, AC-4 |
| `employee` | company, `emp_id`; **`0009`**: `first_name`, `sur_name` (NOT NULL, no default), `role` (`staff` \| `manager`, default `staff`, a label only), `deactivated_at` (one-way); `id`, `company_id`, `emp_id`, `created_at`, `name` immutable (trigger; on Postgres also by privilege); `created_at` is the SAF-T entry instant (1.15.0) | J-07, AC-4 |
| `employee_credential` | **`0010`**: `employee_id` **PK** (tenant-keyed FK to `employee`), `company_id`, `pin_credential` (U-A1 encoded form only), `failed_count`, `locked_until`, `set_at`, `must_set`, `setup_expires_at`; mutable state, not journalled; `pos_app` SELECT, INSERT, DELETE, UPDATE of all but the two keys (1.17.0) | item 5 AUTH-DESIGN §1.3, §2 |
| `signing_key` | company, register, `key_version`, `certificate_pem`, valid_from/to | R-6, AC-9, AC-11 |
| `chain_segment` | company, register, signing key, `seed_signature`, opened/closed | AC-11 — keeps **U16** open |
| `consecutive_number_counter` | `company_id` **PK**, `next_value` | AC-5, P-D6 |
| `journal_event` | `event_id` **PK**, dimensions, `event_type`, `occurred_at`, `recorded_at`, `payload`, `schema_version`, the two SAF-T code columns; **`0008`**: `saft_event_type` **NOT NULL** (1.11.0) | AC-1, AC-2, J-01 |
| `journal_transaction` | `event_id` (**§3.4**), the transaction, and its whole signature trail; **`0002`**: `saft_predefined_basic_id` (the `basicType` 11 companion to `trans_type`), `receipt_renderer_version` (**§3.7**), `training_id` retyped to `boolean NOT NULL`, and a length bound on `trans_type` | AC-3, AC-5, AC-6, AC-8, AC-13, AC-15, J-04, J-05, J-08–J-11, J-17 |
| `transaction_line` | line amounts, `amnt_tp`, `art_id`, `qnt`, **`tax_rule` as applied, on the line**; **`0002`**: `description` (**§3.5–§3.6**); **`0011`**: `art_group_id`, `ppu` (nullable — SAF-T `artGroupID`/`ppu`, 1.19.0, §7.16) | AC-3, C7, R-10, R-03, J-02, `ctLine` |
| `transaction_payment` | `payment_type` (a **pointer**, not a code — §4.2), `saft_predefined_basic_id`, `amount_minor`, `emp_id`, `cur_code`, `exch_rt`, `digital_payment_ref`; **`0002`**: `nr` + `UNIQUE (transaction_id, nr)` — the replay conflict key | J-18, J-21, X-04, AC-2 |
| `rendered_receipt` | `bytes`, `content_type`, `renderer_version` | AC-15, D3, T-05 |
| `proj_register_day_totals`, `proj_tender_totals`, `proj_seller_totals` | **derived only** | AC-2, J-21, J-25 |
| `schema_migrations` | runner bookkeeping (bootstrapped by `db/migrate.ts`) | — |

### 3.1 `cash_register` carries two identifiers. Do not collapse them.

* **`register_id`** — SAF-T `registerID`. **It is one of the 11 signed fields.**
* **`system_serial_number`** — the statutory serial number of the system. **Never signed.**

Two values, two obligations, two lifetimes. J-06 (a) and (b) are separate rows of the field
contract for that reason.

### 3.2 Money

**Every amount is `bigint` minor units with `currency` explicit. There is no float anywhere, at any
layer** (C7). The migration has no `real` and no `double precision` column, and a test asserts it.

Currency is carried **once, on `journal_transaction`**, and `transaction_line` inherits it — the
XSD has no per-line `curCode`, so repeating it there would only let it drift. **Payments are the
exception**: SAF-T gives `payment` its own optional `curCode`/`exchRt`, so `transaction_payment`
carries `cur_code` and `exch_rt` and a foreign-currency tender is representable (§4.3). `NULL` means
the transaction's own currency.

`transaction_line.qnt` is `numeric(24,6)` (SAF-T `Amount6decimals`) — exact, not a float, read into
TypeScript as a **string**, never a number, and `CHECK (qnt >= 0)` for the same reason every amount
is unsigned (§7.1): the magnitude is a magnitude and the sign lives on `amnt_tp`.

Formatting to the **canonical / SAF-T** two-decimal form happens in exactly one place: the
canonical-form boundary in `src/format/canonical.ts`.

> ⚠️ **NARROWED 2026-09-05 (D-45).** This sentence used to read *"Formatting to two decimals
> happens in exactly one place"* — over-broad in the same way §7.5's "only mutable tables" was
> (D-15), and read literally it **forbids what AC-15 requires**, since a receipt must show amounts as
> text. U-5 adds a second money-to-text function **deliberately**, and it is a genuinely different
> thing: different separators (`,` decimal and `.` grouping, versus the authority's `.` decimal and
> no grouping), a different consumer (a human versus a signature), and a different failure mode (an
> ugly receipt versus a rejected signature). The rule that matters is that **exactly one** function
> produces the *signed* form. `Intl`/`toLocaleString` is banned in the receipt renderer too, for a
> different reason — see D-38.

### 3.3 Time, and the ordering rule

`journal_event.occurred_at` is a **UTC instant and it is the truth**.
`journal_transaction.trans_date` / `trans_time` are the **Europe/Copenhagen rendering** used to
build the signed string — display-shaped values that must reproduce byte-for-byte in year four.

> ⚠️ **NOTHING ORDERS BY TIMESTAMP.** During the October DST fallback, two transactions an hour
> apart render **the same** local string. **The signature chain and `nr` are the only orderings**,
> which is what S-08 §2.2 requires anyway. No index in the migration exists to serve a business
> ordering by time, and `src/db/port.ts` forces `date` columns to be read as raw strings on both
> drivers so a UTC CI runner cannot silently shift one.

⚠️ **`trans_time` carries a CHECK that its seconds are whole.** Unqualified `time` is `time(6)` and
silently accepts a fraction — `'12:34:56.789'` round-trips intact — but §6 fixes the signed format at
`hh:mm:ss`, so a stray fraction produces a signed string that no longer re-derives from the row.
The column is **not** declared `time(0)`: that would **round forward**, turning `12:34:56.789` into
`12:34:57` and silently moving the transaction into the next second rather than refusing it.

**Four constraints exist to make the orderings and the chain checkable**, and U-4 builds to them:

| Constraint | Catches |
|---|---|
| `UNIQUE (company_id, nr)` | a duplicated consecutive number (AC-5) |
| `UNIQUE (company_id, trans_id)` | a duplicated client transaction identity |
| `UNIQUE (chain_segment_id, previous_signature)` | a fork **within** a segment — including a segment with **two heads**, both claiming `0` |
| `journal_transaction_chain_fork_idx` — partial unique index on `(cash_register_id, previous_signature) WHERE previous_signature <> '0'` | a fork **across** segments: a segment-2 transaction claiming a predecessor that lives in segment 1 |

**Both chain constraints are kept, deliberately — neither subsumes the other**, and that was
verified by probe across all four fork cases rather than reasoned about. The segment-scoped UNIQUE
alone lets a cross-segment fork through; the partial index alone newly accepts two heads in one
segment, because its `WHERE` exempts exactly the rows that carry `0`.

> **The partial index is U16-agnostic, which is why it is safe to add while U16 is open.** Under
> *reseed-at-`0`*, every segment head is exempted by the `WHERE` and non-head predecessors stay
> unique per register. Under *continue-from-the-prior-segment*, segment 2's head carries segment 1's
> last signature, which is unique within the register and is correctly guarded. It presumes no
> answer to U16; it is simply correct under both.

⚠️ **The `'0'` in that index predicate is `CHAIN_HEAD_SEED` in `src/contract/types.ts`.** Plain SQL
cannot reference a TypeScript constant, so a test asserts the two agree rather than trusting a
comment.

`signature` and `previous_signature` are bounded at **999 characters** — the XSD types both as
`String999`. RSA-3072 base64 is 684 characters, so the bound is unreachable in practice, but
`previous_signature` is an index key and an unbounded value there would fail with `index row size
exceeds btree maximum` instead of a clean constraint violation.

---

### 3.4 `journal_transaction.event_id`, and what it does *not* buy

`journal_transaction.event_id` is **`NOT NULL UNIQUE`**, a foreign key to `journal_event`. It is
the provenance link back to the `sale.finalised` / `correction.recorded` / `void.recorded` event
that produced the row.

**It is not in `PLAN.md` §4.2's column list.** U-0 added it, flagged, because no unit after U-0
owns `db/migrations/` — a link omitted here could not have been added later without a replan.

> ⚠️ **A U-4 obligation, stated because the UNIQUE constraint alone implies more than it delivers.**
> The UNIQUE makes idempotent replay *expressible* — it is what lets an insert say
> `ON CONFLICT (event_id) DO NOTHING`. **It does not make replay idempotent by itself.** Without
> that clause a second replay does not quietly no-op; it **raises a unique-violation and aborts the
> transaction**. AC-2 requires "replaying the same stream twice produces no duplicate rows and no
> changed projection", so **U-4 must write the conflict clause on every journal insert.** Necessary,
> not sufficient.

> ✅ **`transaction_payment` now has the same expressibility, and it did not before.** Until
> migration `0002` §2 it had `id uuid PRIMARY KEY` and nothing else unique, so `ON CONFLICT` could
> only dedup on a value the caller minted. A replay that minted a fresh uuid inserted a second
> tender row and `proj_tender_totals` reported **100.00 DKK cash against a 50.00 DKK sale** — an
> authority-facing J-21 figure. `0002` adds `nr` and `UNIQUE (transaction_id, nr)`; the same U-4
> obligation applies, and `src/journal/repository.ts` already carries the clause.

### 3.5 `transaction_line.description` — R-03's statement of the nature of the goods (`0002` §3)

`transaction_line` carried `art_id` and `qnt` but no name, so a receipt rebuilt from the journal
printed `ART-100` and never "Kaffe, stor" — while **R-03 requires the nature of the goods** and
**J-02 states the journal is a superset of the receipt, never a subset.**

The description *was* recoverable from `journal_event.payload` (jsonb), so J-02 arguably held. It
held **by accident**: nothing pins the `sale.finalised` payload shape, and AC-3 demands exact
re-derivation in year five. Pinning a jsonb shape by prose is not a contract.

### 3.6 A NULL `description` is a documented compliance position, not a default

> **A NULL `transaction_line.description` means `art_id` stands as R-03's *summary* statement of the
> nature of the goods.**

This is the position, written here rather than left implicit in a renderer fallback. `line_id` is
**not** a third fallback: a uuid-ish line id is not a summary of anything, and a receipt that
printed one would satisfy nobody reading R-03.

The column is nullable and bounded at 255 characters. It exists for the receipt, for J-02, and for SAF-T
`ctLine/cashTransLineDescr` (`String9999`, so 255 always fits). **Superseded:** the claim that `ctLine` has no
description element, made here and in `0002`'s comment "ctLine has no description element", was wrong.
XSD v1.0.4 has `cashTransLineDescr`, and the export now emits it when the description is present (P3-2, J-46).
The migration is immutable and stays as written.

### 3.7 `journal_transaction.receipt_renderer_version` — the digest's version (`0002` §8)

`receipt_digest` is a digest of *some* rendering. `rendered_receipt` is
`UNIQUE (transaction_id, renderer_version)` and legitimately holds several renderings of one
document side by side — that is the documented mechanism by which "re-derives exactly as issued"
survives a renderer change (D-39). With the digest carrying no version, `verifyStoredReceipt(db, tx,
v2)` compared v2's bytes to v1's digest and reported `intact: false` **on a genuine document**.

The two columns are **null together or set together**, enforced by
`CHECK ((receipt_digest IS NULL) = (receipt_renderer_version IS NULL))`.

> ⚠️ **The column alone fixes nothing.** `verifyStoredReceipt` threads the version into **both**
> lookups. Conflating "this is a different rendering" with "this document has been tampered with"
> is what makes a tamper-detector ignorable, and this one guards a five-year statutory record.

**`verifyStoredReceipt(db, transactionId, rendererVersion?)` is strict by default (D-86).** With
`rendererVersion` omitted it checks the journal's **issued** version, so the default call compares
bytes to digest whenever a digest exists. Its `status` is one of five values:

| `status` | When | Alarm? |
|---|---|---|
| `'intact'` | the stored bytes at the issued version hash to the journal digest | no |
| `'mismatch'` | both are present for the issued version and disagree | **yes** |
| `'missing-issued-receipt'` | the journal has a digest and issued version, and no `rendered_receipt` row exists at that version | **yes** |
| `'not-the-issued-version'` | the caller **explicitly** named a version other than the issued one. Nothing was compared | no |
| `'nothing-to-compare'` | the journal holds no digest for the transaction | no |

`intact` is `true` only for `'intact'`. The result also reports `journalDigest`,
`issuedRendererVersion`, `checkedRendererVersion` and `storedDigest`, so a caller can see why it
got its answer.

---

## 4. The event types (twenty-four since 1.36.0, item 8's `0017`)

`sale.started` · `sale.line_added` · **`sale.discontinued`** · `sale.finalised` ·
`correction.recorded` · `void.recorded` · `report.x_generated` (J-20) · `report.z_generated`
(J-19, logged **before** the counter reset) · `system.clock_adjusted` (J-22) ·
`training.registration` (J-17) · since 1.17.0 (`0010`, item 5 AUTH-DESIGN §5): `staff.signed_in` ·
`staff.signed_out` · `authority.approved` · `staff.account_changed` · since 1.27.0 (`0012`, item 7 U-D1): `drawer.opened` ·
`drawer.closed` · since 1.34.0 (`0013`, item 7 U-D14): **`drawer.state_corrected`** (manager-attributed recovery, D-1128/D-1132) ·
since 1.35.0 (`0014`, item 6 U-T1): `sale.line_changed` · `sale.line_removed` · `sale.parked` ·
`sale.resumed` · `sale.part_declared` · `sale.tender_taken` (payloads: §7.18) ·
since 1.36.0 (`0017`, item 8 U-K1): **`kitchen.ticket_done`** (payload: §7.19).

`sale.discontinued` is the row `RESEARCH.md` §6 names as most likely to be missed (J-01 + J-05): an
abandoned sale is itself a recordable event. The list is a `CHECK` constraint on `journal_event` and
a `const` in `src/contract/types.ts`; adding a type is a migration, on purpose (ten until 1.17.0, fourteen until 1.27.0, sixteen until 1.34.0, twenty-three since 1.35.0 (`0014`), twenty-four since 1.36.0 (`0017`)).

### 4.1 `predefinedBasicID` and `eventType` are two different SAF-T fields

`PLAN.md` §4.3 conflated them and called the column `saft_event_code`. **That name does not exist in
this schema.** S-2 diagnosed it; there are two columns on `journal_event`:

| Column | Holds | Shape |
|---|---|---|
| `saft_predefined_basic_id` | a `predefinedBasicID` on a `basics` row of **`basicType` 13** — this is where the `13xxx` values live | five-digit text, CHECK 13001–13999 since `0002` §5 (13001–13028 at U-0) |
| `saft_event_type` | SAF-T's **`eventType`**, which is a **free `IdentificationString36`, not an enumeration** — v1.5.3's own example is the string `DRAWOPEN`, and the vendored sample export uses `104` | text, ≤36 chars |

Both are **nullable and unpopulated at U-0**. U-6 owns the mapping. **Since 1.11.0 (`0008`)
`saft_event_type` is `NOT NULL`**; `saft_predefined_basic_id` stays nullable.

**U10 is CLOSED** (2026-09-02), from Code list **v1.3.0** §2.5, cross-checked against technical
description v1.5.3 §5.2. The mappings the authority's table actually names, and the only ones in
`SAFT_PREDEFINED_BASIC_ID`:

* `report.x_generated` → **13008** (X report)
* `report.z_generated` → **13009** (Z report)
* `training.registration` → **13017 / 13023 / 13024** (training receipt · training mode on · off)

The full 13001–13028 table is in `tools/authority/README.md` §Correction 5. **No code may be
inferred.** See §5 for how to extract it.

---

### 4.2 `paymentType` is a pointer, not a code — and `PLAN.md` §4.2 is wrong about it

🛑 **`PLAN.md` §4.2 says `payment_code` (12001–12999). That is wrong**, in exactly the way S-2
corrected for event codes: it conflates two different SAF-T fields. Caught at independent review of
U-0, before any unit consumed the schema.

The authority's own sample export — which a `12001–12999` CHECK would have **rejected**:

```xml
<payment><paymentType>101</paymentType><paidAmnt>50.00</paidAmnt><empID>1002</empID></payment>
<basic><basicType>12</basicType><basicID>101</basicID>
       <predefinedBasicID>12001</predefinedBasicID><basicDesc>Kontantbetaling</basicDesc></basic>
```

**`paymentType` is a POINTER.** It carries the supplier's own **`basicID`** (`101` here), an
`IdentificationString36` (XSD v1.0.4 line 1094). It resolves to a `basics` row of `basicType` 12,
and the `12xxx` value lives on **that** row as `predefinedBasicID`.

So `transaction_payment` carries **two columns**, mirroring `journal_event` exactly:

| Column | Holds | Shape |
|---|---|---|
| `payment_type` | SAF-T `paymentType` — the supplier's `basicID`. **Free text, no 12xxx range.** | text, ≤36 |
| `saft_predefined_basic_id` | the `predefinedBasicID` on the `basics` row it points at — where `12001`–`12999` actually lives | text (**`String9`**, XSD line 305), nullable |

`proj_tender_totals` is keyed on **`payment_type`**, not a code, for the same reason: a Z report
groups by the tender the supplier defined.

> **The general rule, now caught twice.** Wherever the plan names a `1xxxx` code, check whether the
> element actually holds it or merely points at a `basics` row that does. `basicType` 12 (payments)
> and 13 (events) have both now been wrong in `PLAN.md`. **`predefinedBasicID` is `String9` in the
> XSD, not an integer**, so both columns are `text`.

### 4.3 The rest of the SAF-T `payment` sequence

XSD v1.0.4 lines 1089–1113, in schema order:

| Element | Type | Required | Our column |
|---|---|---|---|
| `paymentType` | IdentificationString36 | **yes** | `payment_type` |
| `paidAmnt` | Amount2decimals | **yes** | `amount_minor` |
| `empID` | IdentificationString36 | **yes — no `minOccurs="0"`** | `emp_id` |
| `curCode` | Currencycode | no | `cur_code` |
| `exchRt` | Amount6decimals | no | `exch_rt` |
| `paymentRefID` | String999 | no | `digital_payment_ref` |
| `accID` | IdentificationString36 | no | — *(not carried; no obligation maps to it)* |

**`emp_id` is a per-payment column, not an inference** from `journal_transaction.emp_id`. At café
scale the two will usually agree; "usually agree" is not something a schema nobody can amend later
should assume on our behalf.

**`cur_code` and `exch_rt` are carried.** §3.2's "currency once, on the transaction" rule stands for
`transaction_line` — the XSD has no per-line `curCode` — but it was **wrong for payments**: a
foreign-currency tender is representable in SAF-T and must be representable here. `NULL` means the
transaction's own currency.

⚠️ **`Currencycode` in XSD v1.0.4 enumerates only `DKK` and `EUR`.** Our CHECK is the looser ISO
4217 shape `^[A-Z]{3}$`, deliberately: a too-tight CHECK on our own storage is the `register_id`
mistake repeated, and policing the export boundary is U-6's job.

---

## 5. Two extraction traps that are silent, and have already produced wrong values

**⚠️ `pdftotext -layout` is WRONG on the Code list, not merely lossy.** It reports `13008` as *"Open
cash drawer"* when `13008` is the **X report** (`13005` is the drawer). Use **`pdftotext -raw`**,
under which §2.5 is a clean, contiguous, gap-free table. Anyone hard-coding from a `-layout`
extraction would have written the wrong code **and been schema-valid while doing it**, because the
XSD does not enforce the code lists. Cross-check any code against the technical description before
it reaches the schema.

**⚠️ Two XSD versions are vendored and they differ semantically.** `saf-t.zip` holds **v1.0.4** and
is authoritative; `xsd-schema-definition-v103.zip` holds v1.0.3 and is **provenance only**. The sole
difference is that `Decimal8` loses `minInclusive="0"` in v1.0.4 — and `Decimal8` types `vatPerc`,
so a negative VAT percentage is schema-**invalid** under v1.0.3 and schema-**valid** under v1.0.4.
**Do not diff them as a cross-check**; that manufactures false discrepancies.

**⚠️ The technical description's §6.2 table also interleaves under `pdftotext`,** and not
cosmetically: read from the PDF, `vat` and `savings` come out as `0..U`/`0..1`, the **reverse** of
the XSD's `0..1`/`0..U`. **Build from the XSD; use the PDF only for the conditional `Req` flags the
XSD cannot express.**

---

## 6. The canonical form (AC-8) — frozen, one module, one implementation

```
previous_signature;nr;transID;transType;transDate;transTime;empID;transAmntIn;transAmntEx;registerID;companyIdent
```

**Eleven fields, ten `;` separators.** UTF-8. Amounts at exactly two decimals with `.`, no thousand
separators, `"0.00"` where there is no amount, **never empty**. `transDate` `YYYY-MM-DD`;
`transTime` `hh:mm:ss`. `companyIdent` is the **café's 8-digit CVR**, no surrounding spaces. A
register's first chain seeds with the **literal one-character string `0`**.

Verbatim in `signature-guideline-v152.pdf` §4.2, and accepted by both authority scripts (S-2).

### 6.1 The construction, stated unambiguously

> ⚠️ `PLAN.md` §4.4 also carries the phrase **"SHA-512(SHA-512(message))"**. *That phrase is
> ambiguous and the wrong reading is silent.* It has already caught two people. **This section, not
> that phrase, is the contract.**

The inner SHA-512 is computed **explicitly over the UTF-8 message**, and its **raw 64 bytes** are
passed to an ordinary **RSA-PKCS1v15-SHA512** sign, **which applies the outer SHA-512 itself.**

In Node, exactly:

```js
// sign
crypto.sign('sha512', crypto.createHash('sha512').update(message, 'utf8').digest(), privateKey)
// verify
crypto.verify('sha512', crypto.createHash('sha512').update(message, 'utf8').digest(), publicKey, signature)
```

RSA-3072, PKCS#1 v1.5 padding, signature base64-encoded. Reference vectors and the same recipe:
`tests/fixtures/authority-vectors.json` → `canonical_form.construction`.

**Two silent traps, both asserted as tests in U-2 rather than left as comments:**

1. **Hashing twice and raw-signing the result** produces a *different* signature, with no warning.
2. **Passing the inner digest as a 128-character hex string** instead of raw bytes also produces a
   different signature. This one the authority scripts *do* reject.

> ⚠️ **What U-2 must not assume.** Both authority scripts try a *list* of padding × message-form
> combinations and therefore **accept the single-hash variant too** (reported as `type was:
> encoded`). The single-hash assertion must stay **"produces a different signature"** and must never
> be weakened to "the script rejects it", because it does not.

> ⚠️ **`ufst-xml-validation-v109` never verifies the first transaction of a register** — it seeds
> `prev_signature = "0"`, skips that one and starts at the second. Any CI fixture for AC-7 needs
> **≥2 transactions per register**, or the script silently verifies nothing. AC-6's literal-`0`
> chain head is provable only through the krypterings-verifikationsscript.

**The authority's Python sample and §4.2 format string govern. Its C sample is erroneous** — it
omits the `;` after the previous signature. Both facts carry a code comment (RESEARCH §3).

**One formatter**, `src/format/canonical.ts`, shared by the signer and the future SAF-T writer
(RESEARCH §4.5) — not two implementations that agree today. **U-0 landed it as a stub with the
exported signature only; U-2 owns and implements it.**

### 6.4 Field validation — what the formatter rejects, and why (ratified 2026-09-03, D-24)

**These rules were enforcement U-2 invented.** No governing document stated them: PLAN §4.4, SPEC
AC-8, SPIKE.md and this section were all **silent** for the eight non-amount fields — §4.4's "never
empty" sits inside the *amounts* clause, and its only whitespace sentence is scoped to
`companyIdent`. They are ratified here because they are right for a five-year statutory record, and
because a hardening of a statutory contract must not live only in an implementation where the next
formatter author will not find it.

`canonicalMessage` **throws** rather than signing, on any of:

| Rejected | Why |
|---|---|
| a `;` inside any field value | The authority splits on exactly ten `;`. A separator inside a value shifts every later field. |
| a line break inside any field value | Same class; also breaks the line-oriented reading of the signed string. |
| an **empty** value, in any of the eleven fields | Signature guideline **v1.5.2 §4.2**: a field *"cannot be left empty or excluded."* |
| **surrounding whitespace**, in any of the eleven fields | A trailing space in a statutory identifier is a data-entry defect. Signed verbatim it would be immortalised for five years and silently break any later exact-match lookup. |
| a malformed `transDate` / `transTime` / `companyIdent` | §6's formats are fixed; a malformed value is not a signature question but a data question. |
| a **negative** amount magnitude | P-D7. S-2 found the authority applies `abs()` **before** applying the `amntTp` sign, so a leading `-` is **silently swallowed** — `-50.00` with `amntTp=C` reads as **+50.00** — and XSD v1.0.4's `Amount2decimals` has no `minInclusive` to catch it. |
| an over-length `previous_signature` | `previous_signature` is an index key; an unbounded value fails with `index row size exceeds btree maximum` rather than a clean constraint violation. |

> ⚠️ **One mechanism is commonly misstated, including once in this repo's own code comments.** An
> **empty value** does *not* collapse two separators and does *not* shift later fields: `a;;b` still
> has two separators, the count stays 10, the authority's
> `len([x for x in string if x == ";"]) == 10` gate still passes, and `full_message` reads an empty
> value **in its correct slot**. It is field **omission** — a field dropped from the join — that
> shifts positions, and that is a different bug. The empty-field rule rests on guideline v1.5.2
> §4.2, not on a shift.

**Where the rules bite, and the upstream guard that belongs with them.** Nine of the eleven fields
are machine-minted or regex-guarded, so in practice these rules only ever fire on `registerID` and
`empID` — and **both accepted surrounding whitespace at the schema** until migration `0002`
(`cash_register.register_id CHECK (char_length BETWEEN 1 AND 100)`,
`employee.emp_id CHECK (char_length BETWEEN 1 AND 36)`). A register provisioned as `'REG-01 '` was
schema-legal, and would throw on **every sale for that register** — at signing time, not at
provisioning where the fix is cheap.

✅ **Migration `0002` §7 closed it.** Both columns now carry a `CHECK` refusing surrounding
whitespace, an embedded `;`, and an embedded CR or LF, so the failure lands at provisioning.

> **The character class is enumerated, not `[[:space:]]`.** It is exactly the set ECMA-262
> `String.prototype.trim` strips, because `value !== value.trim()` is what the formatter tests, and
> **a character the schema accepts and the formatter refuses is this same defect all over again.**
> `[[:space:]]` is the wrong set twice over: it omits U+00A0, U+2007, U+202F and U+FEFF — a
> non-breaking space pasted out of a PDF is the realistic case — and its membership depends on the
> database's ctype, which is not something a five-year record should vary by. U+200B ZERO WIDTH
> SPACE is deliberately **absent** from the class: `trim()` does not strip it, so the formatter
> accepts it, so the schema must too. `tests/db/migration-0002.test.ts` walks the list character by
> character against a real `INSERT` **and** against `trim()` itself.
>
> **Scope note.** D-24 named only the whitespace half; U-S1 added the `;` and CR/LF halves with it,
> because they fail in the same place for the same reason and half a guard leaves the same till
> stopped on the same day. Recorded as a scope call in U-S1's report.
>
> ⚠️ **Interior whitespace is NOT rejected.** `'REG 01'` is a legitimate identifier and
> `assertFieldSafe` accepts it. A schema tighter than the formatter is the same defect mirrored.

### 6.2 The two identities are not collapsed (AC-10)

The **certificate** identifies **us, the leverandør**. `companyIdent` in the signed string is the
**café's CVR**. Two values, two meanings, one signature. U-2 configures a certificate whose subject
is *not* the CVR and asserts both values reach their correct places — a test, not a comment.

### 6.3 `amntTp` is not one of the 11 signed fields

A return and an equivalent sale therefore differ in the signed string only by `nr`, `transID`, date
and time. That follows from AC-8's frozen field list and is **not fixable here**. It is stated so
that nothing implies the signature encodes the direction of an amount.

---

## 7. Rules that later units must build to

### 7.1 Amounts are positive magnitudes; the sign is `amntTp` (P-D7 — confirmed)

`C` = revenue increase (a sale), `D` = revenue decrease (a return). Confirmed by S-2 from technical
description v1.5.3 §6.2 and, decisively, from the authority's own v1.0.9 arithmetic
(`modules/conventions/variables_value_test.py`, at both `cashtransaction` and `ctLine` level).

> ⚠️ **A constraint U-4 must enforce at the boundary.** The authority applies **`abs()`** to the
> published amount before applying the sign. A leading `-` is therefore **silently swallowed**:
> `-50.00` with `amntTp = C` is read as **+50.00**. **The XSD will not catch it** —
> `Amount2decimals` is `xsd:decimal` with `totalDigits 20`, `fractionDigits 2` and **no
> `minInclusive`**, so a negative amount is schema-valid and passes structure checks. Emitting a
> sign is at best redundant and at worst silently wrong. **U-4 rejects a negative magnitude in
> code**; the migration's `CHECK (… >= 0)` — on every money column, on `transaction_line.qnt` and on
> `transaction_payment.exch_rt` — is only the schema's half of that guard.

### 7.2 The receipt digest is **not** signed (P-D5 — confirmed by the human)

AC-15's phrase *"covered by the transaction signature"* **cannot be built literally**: AC-8 fixes
the signed string at exactly 11 fields, and a twelfth breaks AC-7.

**What is built instead, and this document says it plainly rather than implying otherwise:**

* the receipt is a **deterministic pure function** of signed transaction data;
* its **SHA-256 digest is stored on the transaction row** (`journal_transaction.receipt_digest`);
* that digest is protected by the **append-only journal**;
* **the digest is NOT itself covered by the OCES3 signature.**

That gives what bogføringsloven § 22 and § 64 nr. 10–11 actually need — re-derivable, tamper-evident
and provably the document issued. It is the only place item 2b interprets rather than implements,
and it was confirmed by the human at the plan gate.

### 7.3 Corrections carry an explicit reference — as a **product decision** (C-05)

`journal_transaction.corrects_transaction_id` and `correction_kind` exist because C-04's
full-versus-partial VAT distinction and J-24's positive/negative rule must both be derivable, and
because adding them after the freeze would be a migration.

> **In the words of SPEC §2: this is a product decision and it must be documented as one. SAF-T
> requires it at no published version through v1.5.3 — `refID` is not a correction pointer. It may
> never be described as a compliance requirement, nor its absence as a gap.**

A correction is a **further recorded transaction** — signed, chained, consecutively numbered. The
original stays in the journal and in the chain.

### 7.4 Finalisation ordering is fixed (U-4, J-10)

**Allocate `nr` → format the canonical message → sign → render the receipt → append → project**,
all in **one transaction**, at finalisation, never batched. Projections are **pure functions of the
event stream** (P-D4) and are rebuilt synchronously inside that transaction.

> ⚠️ **`render` was inserted into this ordering on 2026-09-03 (D-14), and the ordering is otherwise
> unchanged.** U-1's build proved the previous version unbuildable: §7.2 puts `receipt_digest` on
> the journal row and the migration said "U-5 writes it", but U-5 writing it after the fact is an
> `UPDATE` of a journal row — which **AC-1 forbids** and U-1's append-only guard now refuses at
> runtime. The receipt is a deterministic pure function of **signed** transaction data, so it can be
> rendered after `sign` and before `append`, and `receipt_digest` becomes an **append-time input**.
> **Consequence for sequencing: U-5 moves from wave D into wave C, ahead of U-4** — U-4 cannot
> finalise without a renderer. `rendered_receipt` rows are appended after `journal_transaction`,
> inside the same transaction, because of the foreign key.

> **1.18.0 (S-U2): one READ added before `allocate`, no step moved.** The pre-allocation checks (I-5)
> now include the attributed employee's row (§7.8 *Attribution*), read after the idempotency pre-check
> and the register lookup. No write moved and no numbered step changed; a refusal there burns no number.

### 7.5 Append-only (AC-1, J-14 stk. 2)

No application code path may `UPDATE` or `DELETE` a journal row. `0001` contains no triggers, no
rules and no functions. **Since 1.7.0, migration `0003_journal_immutability.sql` adds exactly one
function and ten triggers**, and nothing else: `journal_refuse_mutation()` and, on each of the five
journal tables, `<t>_append_only_row` (`BEFORE UPDATE OR DELETE`, `FOR EACH ROW`) and
`<t>_append_only_stmt` (`BEFORE UPDATE OR DELETE OR TRUNCATE`, `FOR EACH STATEMENT`), all
`ENABLE ALWAYS`, so they fire under `session_replication_role = replica` too. The statement trigger
covers what a row trigger cannot see: `TRUNCATE`, a statement that touches 0 rows, and an
`INSERT … ON CONFLICT DO UPDATE` whose row does not conflict.

**Error contract (frozen in 1.7.0).** SQLSTATE `P0001`; message
`journal table <t> is append-only: <op> refused (O-4)`, where `<t>` is one of the five tables and
`<op>` is `UPDATE`, `DELETE` or `TRUNCATE`. A caller can therefore tell the layers apart: the
application guard throws `JournalMutationError` before a driver is reached; the database answers
`P0001`. (A plain `TRUNCATE` of `journal_event` or `journal_transaction`, which other tables
reference, is refused earlier still by PostgreSQL's own foreign-key check, `0A000`; with `CASCADE`
it reaches the triggers.)

**Backfill rule (other lanes — catalogue, SAF-T, any later migration).** A migration that must
`UPDATE` or `DELETE` a journal row is refused like any other statement. It must wrap the statement in
a reviewed pair, by trigger **name**, never `DISABLE TRIGGER USER`/`ALL`:
`ALTER TABLE <t> DISABLE TRIGGER <t>_append_only_row;` and `… <t>_append_only_stmt;` → the backfill →
`ALTER TABLE <t> ENABLE ALWAYS TRIGGER …` for both. The trigger-inventory test
(`tests/journal/db-immutability.test.ts`) fails the build if the pair is not re-enabled as `ALWAYS`.
`ADD COLUMN … DEFAULT`, `ALTER COLUMN … TYPE` and `ADD CONSTRAINT` are unaffected. Since O-4 unit 2,
a backfill migration still runs as `pos_owner` (the migration login), which owns the tables, so the
by-name trigger pair is unchanged.

**New-table rule (since 1.8.0, O-4 unit 2 — fail-closed).** No default table privileges exist. A
migration that adds a table must, in the same migration, add a `DO $grants$ … IF NOT EXISTS (… rolname
= 'pos_owner') THEN RETURN …` block in `0004_role_grants.sql`'s shape granting `pos_app` exactly what
its code paths need, **and** an entry in `PRIVILEGE_MATRIX` (`tests/db/role-separation.test.ts`).
Without both, the Postgres leg goes red.

`proj_register_day_totals`, `proj_tender_totals` and `proj_seller_totals` are the projections, and
they are mutable.

> ⚠️ **CORRECTED 2026-09-03 (D-15).** This sentence used to say those three were the **only** tables
> a later unit may legitimately mutate. **That is false as written**, and a coder implementing it
> literally would have built a guard that breaks U-3: §7.6 *requires* `UPDATE … RETURNING` on
> `consecutive_number_counter`, and AC-11 *requires* setting `chain_segment.closed_at`. The real
> rule is an **allowlist of five protected journal tables** — `journal_event`,
> `journal_transaction`, `transaction_line`, `transaction_payment`, `rendered_receipt` — which no
> application code path may `UPDATE` or `DELETE`. Everything else, including the counter, the chain
> segments and the dimension tables, stays mutable. U-1 caught this while building the guard.

Database-level GRANTs were **SPEC O-4's named residue** until contract 1.8.0 (O-4 unit 2), which
landed them — see the box below. Backup posture and access management under bogføringsloven § 15
nr. 1–2 remain that residue — deferred with eyes open, not dropped, and sequenced before Milestone 1
exits.

> ⚠️ **As of 2026-10-01, O-4 unit 2 (contract 1.8.0, migration `0004`).**
> **Postgres (CI today; any future server deployment):** the application connects as `pos_app`, which
> holds only `SELECT, INSERT` on the five journal tables, so UPDATE/DELETE/TRUNCATE are refused by
> privilege (`42501`) before the `ENABLE ALWAYS` triggers (migration `0003`, `P0001`) are reached.
> Those triggers refuse every principal that does hold the privilege. `pos_app` is neither owner nor
> superuser, so it cannot disable or drop the triggers, replace the function, drop the tables or set
> `session_replication_role`, and the app refuses to start as the owner or a superuser. **Still able
> to bypass:** the owner role `pos_owner` (through the migration login) and any superuser. That is
> credential custody and operations (bogføringsloven § 15 nr. 1–2), not a database setting.
> **PGlite offline tills:** the database is single-user and that user is a superuser, so role
> separation cannot apply. The control there is the O-4 triggers plus **detection** by the signature
> chain and receipt digest. That is a stated temporary control (D-186), not prevention. O-4 on the
> till is "partially closed by a temporary control", never "closed", until item 13 and the
> Danish-advisor question (with U15) answer it. Never describe the journal as "DB-protected" without
> these qualifiers.
>
> *History — stated at O-4 unit 1 (2026-10-01, contract 1.7.0):* DML on the journal tables was
> refused by database triggers (`ENABLE ALWAYS`, migration `0003`), and the table owner or a superuser
> could still bypass them; every connection then (PGlite at the till, CI's `pos` user) was both. There
> was no `REVOKE` and no role separation.
>
> *History — stated at the item-2b checkpoint (2026-09-30, D-108):* the protection was then
> application-layer only — the runtime guard (`appendOnly()`), the `lint:append-only` text scan over
> `src/` and `db/` `.ts` files (migrations deliberately excluded), and the tests. Phase verification
> V-6 proved the application layer (250 mutation attempts, 0 executed) and nothing below it.

### 7.6 The consecutive number (AC-5, P-D6)

Scope is **per CVR, spanning registers** — not per register. That is the correction item 2a exists
for, and the `company_id` primary key on `consecutive_number_counter` is what enforces it.

Allocation is `SELECT … FOR UPDATE` / `UPDATE … RETURNING` **inside the caller's finalisation
transaction**, so a rolled-back finalisation consumes **no** number. **Not** a Postgres `SEQUENCE`
or `IDENTITY` — those roll *forward* on rollback and leave gaps. **No advisory locks** (P-D2
portability). Both drivers' `transaction()` **join** an enclosing transaction rather than opening a
second one, which is what makes this hold.

**The allocator requires `READ COMMITTED`, and this is a real requirement, not an implementation
detail** (added 2026-09-03, D-19 — found independently by both the U-3 reviewer and the U-3
verifier). Both drivers issue a bare `BEGIN` and inherit the server's
`default_transaction_isolation`, which is `read committed` by default. Two things depend on it:

* the contended `SELECT … FOR UPDATE` **blocks and then re-reads** the committed row, rather than
  raising a serialization failure — `allocate` has **no retry**;
* the cold-start path's post-`ON CONFLICT` re-`SELECT` must see a **concurrently committed** row,
  which a REPEATABLE READ snapshot would hide.

Under `REPEATABLE READ` or `SERIALIZABLE` the allocator **fails loudly** — it cannot produce a gap
or a duplicate, which is why neither gate called it blocking — but it fails at a company's first
sale of the day with an error that reads like an impossible-state bug. **Anyone changing
`default_transaction_isolation` on a server running this product must add a retry to `allocate`
first.**

**Also observed, and untested beyond it:** `pg.Pool`'s default `max` is **10**. Concurrency was
proven at 6 (verifier) and 8 (coder) genuinely simultaneous allocations. Above 10, `pool.connect()`
queues — no deadlock risk, since `allocate` never needs a second connection, but every finalisation
under one CVR then serialises on the counter row **and** on the pool.

### 7.7 The `sale.finalised` payload — **version 1** (added in 1.4.0, U-4b)

`journal_event.payload` is `jsonb` and its shape was pinned by nothing (D-44). It is pinned here,
and by `src/core/events.ts`'s type **and runtime validator**, which runs on write and again on
read-back. `journal_event.schema_version` carries the same number, so a reader holding only the row
knows which validator to run without parsing the `jsonb` first.

**What it carries, and why each part is load-bearing:**

| Part | Why it is in the payload rather than derived |
|---|---|
| the whole transaction trail (`nr`, `transId`, `transType`, `transDate`/`transTime`, `occurredAt`, `empId`, `currency`, `amntTp`, both header amounts, both Flags, the correction fields) | replay reads the payload, and **`nr` is read from here and never re-allocated** |
| `signature`, `previousSignature`, `signedMessage`, `signingKeyId`, `chainSegmentId` | the signature stays re-verifiable from the event alone |
| `receiptContext` — `cvr`, `sellerName`, `locationName?`, `registerId` | **a SNAPSHOT.** `company`, `location` and `cash_register` are MUTABLE. A receipt re-derived from a join changes its bytes and its digest the day a café renames its shop, which breaks AC-3 |
| every line and tender, with the tax rule **as applied** | AC-3: the rate a historical receipt prints comes off the line it was issued from |
| `receiptDigest`, `receiptRendererVersion` | replay refuses to re-render under a renderer that would produce other bytes |

**Amounts are base-10 integer STRINGS**, never JSON numbers and never `bigint`: `JSON.stringify`
throws on a `bigint`, and a JSON number is an IEEE-754 double, which §3.2 / C7 forbid at every
layer. `src/core/money.ts` owns both directions.

**An absent optional is an ABSENT KEY** — never `null`, never `''`. A `null` read back out of
`jsonb` is indistinguishable from a value, and that is how a training flag once inverted itself on
a valid sale (V-7 finding F-3); an explicit `undefined` vanishes through `jsonb` and regroups the
receipt's VAT silently (F-A).

> **Version 1 is CLOSED. An unknown key is REFUSED, not carried.** A richer payload is **version
> 2**, never an edit to version 1 — the events carrying version 1 are append-only and must keep
> meaning what they meant in year five. Same rule as `tax_rule` v1, for the same reason.
>
> **Version 2 exists since 1.19.0** (U-K6, **§7.16**): version 1 plus two optional line
> keys. Version 1 is still read, validated and replayed unchanged; it is no longer written.

**U-4b's own narrowing, stated as one.** Line and tender `nr` must be exactly `'1'…'n'` — canonical,
distinct, **and with no hole**. Uniqueness is the schema's (`UNIQUE (transaction_id, nr)`); the
contiguity is **our product choice**, inside SAF-T rather than required by it, because `nr` is a free
`IdentificationString36` and a hole in a `ctLine` sequence is not detectably wrong anywhere
downstream.

### 7.8 Finalisation, with real signatures (added in 1.4.0, U-4b)

§7.4 fixes the order. This is that order against the merged code, plus the two placements U-4b
decided inside it.

```ts
export interface FinaliseDeps {
  readonly allocator: CounterNumberAllocator;
  readonly signerFor: (tx: Db) => SigningPort & {
    currentKeyId(companyId: string, cashRegisterId: string): Promise<string>;
  };
  readonly now: () => Date;                    // finalised_at and chain_segment.opened_at only
}
export async function finaliseSale(
  db: Db, deps: FinaliseDeps, input: FinaliseSaleInput,
): Promise<FinalisationResult>;
```

> ⚠️ **`signerFor` is a FACTORY over `tx`.** `DbSigningKeyStore` reads through whichever `Db` it was
> constructed with, so a signer built once over the driver handle **hangs on PGlite** (one
> connection, already inside the transaction) and, on real Postgres, takes a different pooled
> connection and **signs silently with the previously COMMITTED key version** — nothing fails.
> Measured on both legs by spike **S-3** (D-95). If a sub-unit ever needs more than
> `DevKeySigningDriver`, or a key-loading path inside `src/core`, that is **D-56 and it stops for
> the human**.

**Ingress, before the transaction opens.** NFC (§7.10), then every refusal that does not need the
database: amounts, the VAT cross-check (§7.11), the tax rules, the `nr` sequences, the Flags, the
signed-field rules on `transId` and `empId` (§6.4), the `uuid` shape of `eventId`, `companyId`,
`cashRegisterId` and `employeeId` (a missing or null `employeeId` is `employee-required`, raised
before the uuid check — 1.18.0, S-U2) — and **two exact reconciliations**:

* **Σ tenders = the header's inclusive amount** (§7 R-8), exactly. Cash rounding needs care here;
  see the note below.
* **Σ line inclusive = `transAmntInMinor` AND Σ line exclusive = `transAmntExMinor`.** `render`
  prints the totals from the SIGNED HEADER and never re-sums the lines, so without this a one-line
  sale of 100,00 under a header of 125,00 is signed, appended and printed with a VAT block whose
  base contradicts the TOTAL two rows below it — permanently, and XSD-valid. Exact on both sides:
  these are the amounts as RECORDED, and a sum of recorded integers either equals the recorded
  header or the document does not add up. See §7.11's caller obligation for what that requires of a
  till.

A refusal here costs no connection, no lock and no number.

> ### ⚠️ Cash rounding: rounding DOWN is a tender, rounding UP is a line
>
> This document used to say cash rounding is *"its own tender, never an adjustment to a line"*. **That
> is true one way round and false the other**, and a till author following it literally hits a
> refusal on an ordinary rounded-up cash sale. Both rules it collides with predate this unit and
> neither is being changed — **no lawful sale is inexpressible** — but which encoding to use has to
> be written down rather than discovered at a counter.
>
> The asymmetry has one cause: **a tender is an unsigned MAGNITUDE** (P-D7, §7.1), so a tender can
> only ever add to what was paid.
>
> | | header | tenders | encoding |
> |---|---|---|---|
> | **round DOWN** — owed 100,01, customer pays 100,00 | `100,01` | cash `100,00` + rounding `0,01` | **a tender.** The rounding tender records the øre forgiven and closes the gap on the tender side. Σ = 100,01 ✓ |
> | **round UP** — owed 99,99, customer pays 100,00 | `100,00` | cash `100,00` | **a line.** A `+0,01` rounding LINE raises the header to 100,00, so Σ lines and Σ tenders are both exact |
>
> Rounding up **cannot** be a tender: it would need a `−0,01` tender to balance, and a negative
> magnitude is refused at the money boundary (and would be silently swallowed downstream by the
> authority's own `abs()`, which is why it is refused). Leaving it off instead fails Σ tenders.
>
> ⚠️ **What this note does NOT decide: which VAT rate the rounding line carries.** A rounding
> difference is not consideration for goods, so a non-VAT-bearing line is the obvious reading — but
> that is an accounting and statutory question, **this document cites no authority for it**, and
> cash rounding is routed out of item 2b to the tender item — roadmap **item 4** (U-4 brief §1.4,
> D-102). **The tender
> item owns that choice and should record it with a source.** Until it does, a rounding line's rate
> is the café's own configuration like any other line's, and §7.11's cross-check holds it to
> whatever rule it carries.

**Inside the one transaction**, in order: the **idempotency pre-check** on `event_id` (no
allocation, no signing — a client retry must not burn a number) → the company and register lookup,
which validates `registerId` and `companyIdent` → the **attributed employee** check (1.18.0, S-U2;
below) → **allocate** → the chain segment and its tip →
**format** → **sign** → **render** → append the event → append the journal row **carrying the
digest and the renderer version** → append lines and tenders → append `rendered_receipt` →
project.

**The two placements, and why neither reorders a numbered step:**

1. **The chain segment and its tip are read AFTER `allocate`.** `allocate` takes the per-CVR counter
   row lock, and under READ COMMITTED that lock is the only thing serialising two concurrent
   finalisations. Read before it, two sales on one register observe the same predecessor (a stale
   `previous_signature`, refused by `UNIQUE (chain_segment_id, previous_signature)`), and on a
   register's first day several concurrent sales each open their own first segment, all but one of
   which `journal_transaction_chain_fork_idx` then refuses. Everything that can refuse still
   precedes allocation; the chain-segment refusals cost nothing, because the transaction rolls back
   with the counter row inside it.
2. **A register's FIRST chain segment is opened after the signing step**, seeded with the literal
   `'0'` (AC-6), because opening it needs the `signing_key_id` that step resolves. It lands before
   the journal row, which is all the foreign key requires.

**`journal_transaction.id` is the event id.** Deterministic, so a replay writes the same key, and no
server-generated value is load-bearing (AC-2). Line, tender and `rendered_receipt` row ids are fresh
uuids: their conflict targets are business keys, so a replay minting new ones still no-ops.

**The chain head is enforced by the WRITER.** `walkChain` accepts a non-`'0'` seed — it must, because
a continuation segment legitimately seeds with its predecessor's last signature — so finalisation is
the only place AC-6 can be enforced. A register whose **first** segment is seeded non-`'0'`, one with
**more than one open** segment, and one whose segments are **all closed** are each refused rather
than reseeded: re-seeding a register that has already chained is **U16**, which item 2b does not
resolve.

**The idempotency pre-check is NOT tenant-scoped, so the caller checks ownership.**
`journal_transaction.event_id` is UNIQUE **globally**, not per company, and the repository lookup
carries no company predicate — correctly. Finalisation therefore compares the submitted
`companyId` and `cashRegisterId` against the existing row and **refuses** on either mismatch,
rather than returning it or falling through to a fresh finalisation. Without it, a till submitting
an event id that exists under another tenant receives that tenant's signed message, signature, `nr`,
receipt bytes and `receiptContext` snapshot, with `replayed: true` and no error.

**The recorded key is bound to the key that signed, by reading it back by id.** `currentKeyId` and
`sign` resolve separately, so finalisation reads `byId(signingKeyId)` — the key the row will
name — requires its version to be the version that signed, and runs `verifyAgainstCertificate`
against **that key's** certificate, **before** append. An unverifiable signature can never be
persisted; the row is append-only and cannot be re-signed.

> ⚠️ **Why by id and not by a second `resolve`.** `resolveAt` orders `valid_from DESC` over windows
> the schema lets **overlap**, so when a newer bounded key expires the selection moves *back* to an
> older unbounded one. Key selection is therefore **not monotone in the clock even when the clock
> is**, and a bracketing pair of resolutions can agree with each other while the call between them
> saw a different key — recording one key against a signature made by another. One read by id needs
> no such argument. `FinaliseDeps.signerFor` returns `FinalisationSigner`: `SigningPort` plus
> `currentKeyId` and `byId`. Both extras read **public** material only; `src/core` constructs none
> of it and holds no key-loading path.

#### Attribution (added in 1.18.0, S-U2) — refusals and the limitation

`employeeId` is required on `finaliseSale` and `recordCorrection`. Every refusal below is a
`FinaliseError` and **burns no number**: the first is raised at ingress, the other three inside the
transaction after the idempotency pre-check and before `allocate`.

| `code` | `field` | When |
|---|---|---|
| `employee-required` | `employeeId` | `employeeId` is missing or null. Raised at ingress, before the uuid-shape check (`not-a-uuid`) and before any connection is used |
| `employee-not-found` | `employeeId` | No `employee` row with this id **in `companyId`**. An id belonging to another company is answered identically — the refusal gives no hint that it exists elsewhere |
| `employee-deactivated` | `employeeId` | The row's `deactivated_at` is set. Judged at **commit time**, not at the client-supplied `occurredAt` (D-465), so a deactivated employee cannot back-date |
| `emp-id-mismatch` | `empId` | The signed `empId` is not the row's `emp_id`. The message names neither value |

A retry of an already-recorded `eventId` is answered by the idempotency pre-check and **replays even
after the employee is deactivated**; journal replay (§7.13) does not re-check active status. Tender
`empId`s are not validated here (D-460) — the SAF-T export's `DANGLING_POINTER` check is the backstop.
No row lock is taken on the employee (D-461); a sale racing a deactivation is benign.

> ⚠️ **LIMITATION — attribution is caller-asserted, NOT authenticated.** These checks prove that the
> `employeeId` a caller names exists in the company, is active and matches the signed `empId`. They
> prove **nothing** about who is standing at the till: any caller with the in-process API can name any
> active employee. Until the approved step-3 PIN/authority design lands, no caller may present this
> value as a logged-in or verified user, and no UI may choose a default employee.

### 7.9 The `transType` vocabulary (added in 1.4.0, U-4b)

`transType` ∈ **`SALE`** · **`FULL_CANCELLATION`** · **`PARTIAL_REFUND`**. ASCII, ≤ 36 characters
(`0002` §1). U-4b writes `SALE`; U-4d owns the other two. In code the vocabulary is the **public**
constant `TRANS_TYPE` in `src/core/finalise.ts` (`sale`, `fullCancellation`, `partialRefund`) —
import it rather than retyping a string that is signed forever.

> ⚠️ **These strings are field 4 of the eleven, so they are SIGNED FOREVER.** Changing one changes
> every signature made after it. Reversal is expensive, and that is why the vocabulary is fixed here
> rather than left to each sub-unit.

⚠️ `transType` is a **POINTER** to a supplier `basicID` on a `basics` row of `basicType` 11 — the
rule §4.1 and §4.2 were each bitten by. `journal_transaction.saft_predefined_basic_id` is the column
that carries the 11xxx domain value, and **U-4b leaves it NULL**: item 16 emits the `basics` rows,
and no code may be inferred (F-9, D-74).

`journal_event.saft_event_type` **is** populated — with the event type verbatim, which is what a free
`IdentificationString36` holds — and `journal_event.saft_predefined_basic_id` stays NULL for the same
reason.

### 7.10 NFC at finalisation ingress (added in 1.4.0, U-4b — D-85)

Every caller-supplied text field is normalised to **NFC** at finalisation ingress, **before the
consecutive number is drawn and before anything is signed**. After that step the journal row, the
canonical message, the signature and the rendered receipt all see the same code points.

> ⚠️ **`src/format/canonical.ts` is UNCHANGED and still signs VERBATIM.** That is what keeps §6 and
> the S-2 validation against Skattestyrelsen's own scripts true. NFC happens *before* the canonical
> form, **never inside it**. `render`'s own `normalize('NFC')` is now an idempotent backstop, and
> there is no third place: normalising twice in two places is how the two places drift. The database
> does not normalise either — a trigger would normalise *after* signing.

Consequence, and it is the point: `å` as U+00E5 and as `a`+U+030A produce **identical journal bytes,
an identical signed message and an identical receipt digest**.

### 7.11 The VAT cross-check at ingress (added in 1.4.0, U-4b)

*Implementation note (2026-09-30):* the check is `assertVatMatchesRate` in `src/core/finalise.ts`, and
§3.3's Europe/Copenhagen rendering is `copenhagenRendering` in the same file. Both are **internal** —
exported for their unit tests only. The contract is the behaviour `finaliseSale` exhibits, not these
helpers' signatures.

Nothing tied a line's `rateBasisPoints` to the amounts recorded beside it, so a rule could be
**self-consistent-looking and silently wrong**: `{ in: 12500, ex: 12000, rule: 25 % }` derives
`vatPerc '25.00'` over `vatBasAmnt '120.00'`, which is XSD-valid and wrong by 25,00 kr on a row that
can never be corrected.

Finalisation refuses it at ingress, with a **tolerance** — an exact invariant would be *incorrect*,
not merely strict, because per-line rounding is legitimate. With `ex` the exclusive magnitude,
`vat = in − ex` and `r` the rate in basis points:

```
lo    = floor(ex × r / 10000)
hi    = ceil (ex × r / 10000)
slack = 1 + ceil(r / 10000)               # 2 at every Danish rate
accept   lo − slack ≤ vat ≤ hi + slack
```

`[lo, hi]` absorbs a till that derives the VAT from the **exclusive** amount. `slack` absorbs one
that derives the exclusive amount from the **inclusive** price — the Danish shelf-price case, where
the miss is exactly `δ·(1 + r/10000)` for `|δ| < 1`. **The slack is derived from the rate, not
chosen**, so it stays correct above 100 % where a fixed constant would begin refusing lawful lines,
and it **does not scale with the amount**: ±0,02 kr on a line of any size, because a percentage
window would hide exactly the defect this exists to catch.

> ### ⚠️ The caller obligation this implies — read it before wiring a till
>
> **A line's amounts are derived AT LINE LEVEL. Never as a per-unit amount rounded and then
> multiplied by a quantity.**
>
> The tolerance is **absolute**, so a till that rounds per unit and multiplies is refused at ingress
> as soon as the quantity is large enough — and **refusing is correct**, because the line it
> produced really does not carry the VAT its own rule claims. Worked example, **50 × 9,99 kr incl.
> at 25 %**:
>
> | | rounded per unit, then × 50 | derived at line level |
> |---|---|---|
> | inclusive | `999 × 50 = 49 950` | `49 950` |
> | exclusive | `round(999 × 10000/12500) = 799`, `× 50 = 39 950` | `round(49 950 × 10000/12500) = 39 960` |
> | VAT recorded (`in − ex`) | `10 000` — **100,00 kr** | `9 990` — **99,90 kr** |
> | 25 % of the recorded exclusive amount | 99,88 kr → **out by 12 øre, refused** | 99,90 kr → inside the window |
>
> The per-unit route overstates the VAT by 12 øre on one line, and the error grows with the
> quantity — at 500 units it is 1,20 kr. That is a real discrepancy on a statutory document, not a
> presentation difference. **Multiply first, round once.**
>
> This is also why §7.8 requires Σ lines to equal the signed header **exactly** on both sides: a
> till that derives at line level lands on an exact total by construction, and one that does not
> finds out at the boundary rather than at a counter on a Saturday.

### 7.12 Projection semantics (added in 1.5.0, U-4c)

`proj_register_day_totals`, `proj_seller_totals` and `proj_tender_totals` are **derived only** and
mutable (§7.5). `src/core/projections` is the one module that writes them, through **one** function
that finalisation step 7 and replay both call with the same argument derived from the same payload.

**Recomputed, never accumulated.** Each affected key is rebuilt from the journal rows —
`INSERT … SELECT … GROUP BY … ON CONFLICT (pk) DO UPDATE SET` the recomputed values — inside the same
transaction that appended them. So **idempotency is structural**: there is no `+= delta` and
therefore no `inserted` gate to forget, which is what makes AC-2's "replaying twice changes no
projection" a property of the code rather than of a guard.

| Rule | Value |
|---|---|
| `business_date` | **`journal_transaction.trans_date`**, verbatim. The Europe/Copenhagen rendering that was *signed* (§7 R-4) — not a re-derivation from `occurred_at`, which §3.3 forbids grouping by |
| sign | **net: `C` adds, `D` subtracts.** The stored amounts are unsigned magnitudes (§7.1); the direction is on `amnt_tp` and is applied once, in SQL |
| excluded rows | **`training_id = true` and `void_transaction = true`, from all three.** J-17: a training registration is not a sale, and a voided transaction is not takings. They stay in the journal — signed, chained, numbered — and out of the totals |
| `proj_seller_totals.emp_id` | the **transaction's** `emp_id`, the signed `empID`. **Not** a tender's: the XSD requires an `empID` on every `payment`, and a sale rung up by one server may be tendered by another, so keying on the tender would count a split sale once per tendering employee |
| `proj_tender_totals.currency` | **`COALESCE(transaction_payment.cur_code, journal_transaction.currency)`**. `amount_minor` is denominated in the tender's own currency, and a NULL `cur_code` means the transaction's |
| `proj_tender_totals.payment_count` | **tender ROWS, not transactions.** Two identical split tenders (25,00 cash twice against one 50,00 sale) are two rows and count as two — the distinction `UNIQUE (transaction_id, nr)` exists to keep (§3.4, D-21) |
| a key with no included rows | **no row at all**, rather than a row of zeros. A day of nothing but training rings has no takings, and saying so is the honest answer |

The projections are **not** authority-facing output. X and Z reports are **item 7**, and whether a
void belongs in a Z report is that item's question — if it changes, all three tables change together,
which is why the exclusion is written once.

### 7.13 Replay (added in 1.5.0, U-4c) — and the two things it does not claim

`src/core/replay.ts`: `replayEvents(target, companyId, events)` and
`replayCompany(source, target, companyId)`, in **one** transaction.

**Replay is two-pass.** D-22 left the ordering open; this settles it:

1. **the STREAM** — append **every** event in `readEventsForReplay` retrieval order (`occurred_at`,
   then `event_id`). Sufficient because `journal_event` has no foreign key to another event. This is
   the only pass that sees the events bearing no transaction (`sale.started`,
   `system.clock_adjusted`, `report.*`);
2. **the RECORD** — materialise the transaction-bearing events (`sale.finalised`,
   `correction.recorded`) in **numeric `nr` order, read from the payload**.

> ⚠️ **`nr` is not a second time ordering**, so this does not contradict §3.3. It is the statutory
> series, gap-free per CVR, and because every finalisation under one CVR serialises on the counter row
> lock (§7.6) it guarantees an **original precedes its correction** even when the correction's clock
> ran backwards. `readEventsForReplay`'s SQL is unchanged.

**`nr` is read from the payload and never re-allocated** (§2). `src/core/replay.ts` imports nothing
from `src/numbering/**`, nothing from the signing drivers or the key store, and nothing from
`src/format/canonical.ts`: the signature and the signed message travel in the payload and are written
verbatim. That is asserted over the import graph, not described.

**Replay re-renders and holds the result to the document that was issued.** It requires
`RENDERER_VERSION === payload.receiptRendererVersion` **and** `digest === payload.receiptDigest`, and
otherwise throws `ReplayReceiptMismatchError`. A registry of historical renderers is deferred until a
second renderer version ships. Writing today's bytes under yesterday's version would put a document
in `rendered_receipt` that is not the one that was issued, while `verifyStoredReceipt` reported
`'intact'`.

**Replay upserts the counter to `GREATEST(existing, max(nr) + 1)` per company**, so the next real sale
continues the series instead of colliding on `UNIQUE (company_id, nr)`. `GREATEST`, never an
assignment: replaying an old stream into a live store must not hand out a number already taken.

> #### ⚠️ Two things replay does NOT claim. Neither may be rounded up in any summary.
>
> **1. It is not restore-from-events.** `company`, `location`, `cash_register`, `employee`,
> `signing_key` and `chain_segment` are **master data, not events**. Replay requires them provisioned
> identically and refuses by name (`ReplayMasterDataMissingError`) when they are not, before writing
> anything. **2b does not claim a store can be rebuilt from the journal alone.**
>
> **2. It does not reproduce the server's own stamps**, because payload v1 does not carry them and
> version 1 is closed (§7.7) — so widening it is a **payload v2** question, never an edit:
>
> | Column | What replay writes |
> |---|---|
> | `journal_event.recorded_at` | the target's `now()`. The server's receipt stamp; `repository.ts` refuses to let any caller supply it, so a replay cannot rewrite when something was received |
> | `journal_transaction.finalised_at` | the event's `occurred_at` — the closest honest value, and **not** the original stamp |
> | `journal_transaction.started_at` | `NULL`. Not in payload v1, and **no column links a `sale.started` event to the sale it began** (a 2b gap already on the record), so it is not recoverable from the stream either |
>
> None of the three is in a projection, in the signed message, or on the receipt. That is what keeps
> AC-2's claim — which is about **projections** — true while this stands.

Replay also refuses, before writing anything: an event belonging to another company, a payload whose
`eventId` is not the event's, two events claiming one `nr`, two claiming one `transactionId`, a
duplicate `event_id` in the stream, a transaction-bearing event naming **no cash register**
(`journal_event.cash_register_id` is nullable, `journal_transaction.cash_register_id` is not), and an
`nr` past `bigint` (expressible in SAF-T's `IdentificationString36`, not continuable by this product's
counter — checked when the counter is upserted, so the whole replay unwinds).

**A correction's original must resolve** — in the same stream, or already in the target store (added in
1.5.0 with the rest of §7.13; the refusal itself is new). `journal_transaction.corrects_transaction_id`
is a foreign key, so replaying a truncated stream — or **one register of a multi-register CVR without
the register carrying the original** — would otherwise surface as a raw constraint violation from
inside the driver rather than as a refusal naming what is missing. An original that is already in the
target is **accepted**: that is the incremental-restore case. Also refused: a correction whose `nr` is
not above its in-stream original's — pass 2 materialises in `nr` order, so that stream would write the
correction before the row it references.

> ✅ **SETTLED in 1.6.0 by U-4d, which CONFIRMED it.** Replay also refuses a correction whose
> `correctsTransactionId` is its own `transactionId`, and that is now published caller-visible
> behaviour rather than a provisional assertion. **A transaction cannot correct itself**: a correction
> reverses a transaction that already exists, and its own row does not exist while it is being
> recorded. §7.14 states the rule as correction policy and `src/core/correction.ts` refuses it at
> ingress under the same name, `correction-corrects-itself` — before a connection is taken and before
> a consecutive number is drawn. **The replay-level refusal STAYS**, and is not redundant: a stream
> arriving from somewhere else never passed through `recordCorrection`.
>
> `correction-precedes-its-original` is U-4c's own narrowing about pass 2's ordering and is unchanged.

**`inserted: false` is not an error here.** It is in finalisation (§7.8 — a concurrent double submit
past the idempotency pre-check); a replay's whole purpose is to be runnable twice, and the lines,
tenders and receipt are appended **even when the header was already present**, so that the no-op is
observed rather than skipped.

### 7.14 Corrections (added in 1.6.0, U-4d) — AC-13

`src/core/correction.ts`: `recordCorrection(db, deps, input: RecordCorrectionInput)`, with the same
`FinaliseDeps` and the same `FinalisationResult` as a sale. **`RecordCorrectionInput`** and its line type
**`CorrectionLineInput`** (a partial refund's line: `nr`, `correctsLineId`, the two magnitudes, optional
`qnt` — and deliberately no `taxRule`, `lineType`, `description` or `artId`, which are read off the
original) are **public**, exported from `src/core/correction.ts` — but **`db` is a root `DbDriver`, never a transaction handle**
(see the double-submit note below). `finaliseSale` still takes any `Db`.

**A correction is a FURTHER RECORDED TRANSACTION — signed, chained, consecutively numbered — and the
original stays in the journal and in the chain.** Nothing is updated, nothing is deleted, nothing is
hidden or superseded. That is AC-13, and it is why `recordCorrection` has no writer of its own: it
computes *what* is being reversed and hands the result to the one implementation of the frozen order
(§7.4, §7.8). `finaliseSale` runs that same shared body with a `SALE` kind, and its signature, its
input, its result and its behaviour are unchanged.

| What a kind varies | `SALE` | `FULL_CANCELLATION` | `PARTIAL_REFUND` |
|---|---|---|---|
| `trans_type` (field 4 of the eleven, **signed forever**, §7.9) | `SALE` | `FULL_CANCELLATION` | `PARTIAL_REFUND` |
| `journal_event.event_type` / `saft_event_type` | `sale.finalised` | `correction.recorded` | `correction.recorded` |
| `journal_transaction.amnt_tp` | `C` | `D` | `D` |
| every line's `amnt_tp` (§7 R-9) | `C` | `D` | `D` |
| `corrects_transaction_id` + `correction_kind` | NULL together | set together | set together |
| who states the lines | the caller | **the original** | the caller names WHICH and HOW MUCH; the rest is the original's |
| who states the signed header | the caller | **the original**, to the øre | the caller |

`saft_predefined_basic_id` stays **NULL** on both tables for every kind: `trans_type` and
`event_type` are POINTERS to `basics` rows, item 16 emits those, and no code may be inferred (O-20,
F-9, D-74).

#### The reference is a product decision (C-05)

`journal_transaction.corrects_transaction_id` and `correction_kind` exist because C-04's
full-versus-partial distinction and J-24's positive/negative rule must both be derivable from the
record, and because adding the columns after the freeze would be a migration. **In the words of SPEC
§2: this is a product decision and it must be documented as one.** `refID` is not a correction
pointer at any published version through v1.5.3. §7.3 carries the full statement of what this
reference may and may not be called, and this section claims no authority for the two columns beyond
our own choice to have them.

#### The policy (§7 R-11), and every refusal it publishes

Refused **at ingress**, before a connection is taken and before a number is drawn:

| Code | When |
|---|---|
| `correction-kind-unknown` | `correctionKind` is neither of the two |
| `correction-corrects-itself` | `correctsTransactionId` is this correction's own event id — and `journal_transaction.id` IS the event id (§7.8). **This is §7.13's provisional rule, now settled** |
| `full-cancellation-states-no-lines` / `full-cancellation-states-no-header` | a full cancellation stated a body it does not own |
| `partial-refund-needs-lines` | a partial refund named no lines |
| `non-canonical-nr` · `duplicate-nr` · `nr-sequence-hole` | the correction's own line `nr` values are not `'1'…'n'` (§7.7, D-92) |
| `duplicate-corrects-line-id` | two lines of ONE correction reverse the same original line — how to divide that line's remaining cap between them is not a question this module may answer |
| `correction-reverses-nothing` | the reversed inclusive amounts total 0 |
| `record-needs-a-root-driver` | `db` is not a root `DbDriver` — a transaction handle that was built or cast past the compiler. A correction must own its transaction (see the double-submit note below). Thrown as a `FinaliseError` before any connection, lock or number |

Refused **inside the transaction, after `allocate`** — so the whole transaction rolls back, the
counter row with it, and no number is burnt (P-D6):

| Code | When |
|---|---|
| `corrects-transaction-not-found` | the original is not in the journal. `corrects_transaction_id` is a foreign key, so without this the refusal would arrive as a raw constraint violation naming no field |
| `corrects-transaction-of-another-company` | **tenant isolation.** `journal_transaction.id` is a global primary key and the lookup carries no company predicate, so this is stated rather than assumed — D-99 finding 1, one layer on |
| `correction-corrects-a-correction` | the original itself carries a reference, or is `amnt_tp = 'D'`. A reversal of a reversal has no net this product computes |
| `original-already-fully-cancelled` | there is nothing left of the original to reverse |
| `full-cancellation-after-prior-correction` | part of it has already been refunded, so "cancel the whole thing" no longer names an amount. Refund the remainder as a partial refund |
| `corrects-a-void-transaction` | the original carries `void_transaction = true` and is therefore excluded from every projection (§7.12), so reversing it would subtract takings that were never added |
| `correction-training-flag-differs` | a real refund of a training sale (real money out against takings never recorded), or a training refund of a real sale (takings left standing while the operator believes otherwise). J-17 |
| `correction-currency-differs` | all three projections key on currency, and 2b has no rate at which to convert one |
| `corrects-transaction-has-no-lines` | nothing to reverse |
| `original-line-ids-not-distinct` | see the join-key note below |
| `corrects-line-not-found` | no line of the original carries that `lineId` |
| `cumulative-refund-exceeds-original` | **the cap, and it is CUMULATIVE — per line and per side.** Three refunds of 10,00 against a line of 25,00 are lawful; the fourth is refused |
| `cumulative-qnt-exceeds-original` | a refund line's `qnt`, added to the `qnt` already returned against that original line, exceeds the `qnt` it sold — capped cumulatively, exactly like the amounts. An original line that stated **no** `qnt` gives nothing to cap against, so a refund of it may not state one. A refund line that states no `qnt` is bounded by the money cap alone |

Refused **at the idempotency step** — the pre-check before `allocate`, or its re-read under the lock
(below) — so no number is drawn or kept:

| Code | When |
|---|---|
| `event-id-reused-for-a-different-transaction` | the `eventId` is already recorded by the same company and register, but as a different `trans_type`, or as a correction of a different original. A retry is a retry of THE SAME transaction; answering `replayed: true` here would report a refund, cancellation or sale that never happened. Thrown as a `FinaliseError` by the shared finalisation step, for every kind |

> **A concurrent double-submit of the same correction returns the recorded one** (U-4d review F-4).
> The idempotency pre-check runs before the lock, so two simultaneous submissions of one `eventId`
> both pass it. For a correction, the event is re-read **after `allocate`**, under the lock: the
> loser finds the winner's committed row, rolls its own counter bump back (no number burnt), and
> returns it with `replayed: true` — rather than reading the winner as a prior correction and being
> refused `original-already-fully-cancelled` or the cap. A `SALE` keeps U-4b's behaviour: the loser
> of a same-event race is refused `duplicate-append`.
>
> ⚠️ **Precondition: the correction OWNS its transaction.** The rollback is a throw out of
> `db.transaction`, and both drivers' `transaction()` on a transaction handle JOINS the enclosing
> transaction (P-D6). On a joined handle nothing would roll back, and the caller's COMMIT would keep
> the counter bump with no row — a gap in the consecutive series. So `recordCorrection` takes a root
> `DbDriver` (a transaction handle has no `close` and does not type-check), and a caller that builds or casts
> past the compiler is refused `record-needs-a-root-driver` before anything is written (U-4d round-2
> review F-6).

`corrects-transaction-has-no-lines` cannot be produced through the public API — `finaliseSale`
refuses a sale with no lines (R-03) — but it is reached by a test that appends a line-less original
through the repository's own append path, because the journal is long-lived and replay accepts rows
from elsewhere.

> ⚠️ **Why the refusals that need the database run AFTER `allocate` and not before it.** `allocate`
> takes the per-CVR counter row lock, and under READ COMMITTED (§7.6) that lock is the only thing
> serialising two finalisations under one CVR. A cumulative cap read *before* it lets two concurrent
> partial refunds of one sale each observe an empty correction history and both pass — over-refunding
> the original permanently, on append-only rows. Read after it, the second waits for the first to
> commit and then re-reads it. This is exactly the argument §7.8's placement 1 makes for the chain
> segment, and it costs nothing: a refusal rolls the transaction back with the counter row inside it.

#### What a correction line inherits, and the join key

**A correction line inherits the original line's `tax_rule` VERBATIM, never today's rate (O-30).** A
café that changes its VAT configuration and then refunds last month's coffee refunds last month's
VAT — the rate that was charged is on the line it was charged on (AC-3). So the caller does not state
it: `lineType`, `description`, `artId` and **`taxRule`** all come off the original row, and the caller
supplies only the correction's own `nr`, the magnitudes being reversed, and `qnt` (one of three may
come back — capped cumulatively at what the line sold, `cumulative-qnt-exceeds-original`).

The inherited rule is then re-validated and re-checked against the *refund's* amounts by §7.11's
cross-check. Not ceremony: the rule is being applied to a smaller pair of amounts than the one it was
written for, so "25 % of this refund" has to hold for the refund and not merely for the sale.

> ⚠️ **The join key is the ORIGINAL LINE's `lineId`**, carried onto the correction line.
> It cannot be the original's `nr`: payload v1 requires a transaction's line `nr` values to be
> `'1'…'n'` with no hole (§7.7), so a refund of only line 3 has to carry `nr = '1'`. It cannot be a
> new column (`0002` is merged and the schema is frozen) and it cannot be a new payload key
> (**version 1 is CLOSED**). `transaction_line.line_id` is the one existing per-line identity.
>
> It has **no `UNIQUE`**, so a sale whose lines do not carry distinct `lineId` values **cannot be
> refunded by line**, and says so by name (`original-line-ids-not-distinct`). A **full cancellation of
> it is still available**, because that needs no join key. A till that wants per-line refunds must mint
> distinct `lineId` values — a caller obligation stated here rather than discovered at a counter.

#### Refund tenders are free; the total is not

A card sale may be refunded in cash, or across tenders with nothing to do with the original's
(§7 R-11). What is *not* free is the total: **Σ tenders must equal the header's inclusive amount
exactly**, and **Σ line inclusive and Σ line exclusive must equal the header** — the same three
equalities §7.8 applies to a sale, applied to a correction. A full cancellation that does not hand
back the whole amount is refused by that rule rather than by a special one.

A tender has **no direction**: it is an unsigned magnitude (§7.1), and what makes a refund's tender a
decrease is the `D` on the transaction it belongs to (§7.12). So there is no negative tender, and no
`amnt_tp` on a `payment` row.

#### In the projections, and on the receipt

`D` **subtracts** in all three projections (§7.12) — and until 1.6.0 no caller could reach that
branch, which is why proving it is a named merge gate on this unit (**D-106**). A correction of a
transaction that was already projected nets against it in place, because each affected key is
**recomputed** from the journal rows rather than accumulated. A **training** sale and its **training**
correction are both excluded from all three. A correction marked `void_transaction = true` is itself
excluded while the original it names stays counted — the same fact D-106 records about voids, and
item 7's question rather than 2b's.

`render` distinguishes the two kinds without a reader knowing the schema: `** RETUR **` from
`amnt_tp = 'D'`, then `** FULD ANNULLERING **` or `** DELVIS RETURNERING **`, then
`Retter bon-nr. <n>` from the payload's `correctsTransactionNr` — a **display** value, resolved once
at finalisation because `corrects_transaction_id` is a uuid. Each reversed line prints with a leading
`-` and the word `RETUR` (J-24).

#### Out of scope, named rather than discovered

A correction may be recorded on a **different register** of the same company: the series is per CVR
spanning registers (§7.6), and the correction chains on its own register. The original must be the
**same company**. Not in 2b: mixed `C`/`D` lines inside one transaction (§7 R-9 — exchanges are a
later item), a correction of a correction, and the operational meaning of a void (**item 7**). A
prior correction marked void **still consumes cap** — the deliberately conservative reading, recorded
as open rather than decided, because counting it can only under-refund (recoverable by a further
correction) while not counting it could over-refund an original permanently.

> ⚠️ **No authority check on who may issue a refund.** `recordCorrection` records whatever a caller
> with a `Db` and `FinaliseDeps` asks it to, within §7 R-11. Who may refund is **ROADMAP item 5**
> (manager PIN). Until item 5 lands, `recordCorrection` must not be exposed through any route —
> doing so is an ESCALATION S-1 stop (D-107).

### 7.15 Pre-finalisation event payloads v1 (added in 1.16.0; item 4, U-K3a, D-415)

The till's first production writers of three admitted event types (§4), pinned in
`src/checkout/events.ts` with one strict assert per type (unknown key, missing key, or a number where text
is required is refused). Every row: `schemaVersion` 1, `saft_event_type` = the event type verbatim,
`saft_predefined_basic_id` NULL (item 16 maps the pointer to 13999), each event in its own transaction
through `append`. Amounts are canonical base-10 **text** of minor units; `qnt` is `<q>.000000`.

| Event | Written when | Payload |
|---|---|---|
| `sale.started` | the first `addLine` of an order | `{ orderId, saleEventId }` (the sale's `eventId`, = its `transId`, D-412) |
| `sale.line_added` | every `addLine` | `orderId`, `orderLineId`, `productId`, `variantId`, `artId`, `description`, `qnt`, `unitPriceInclMinor`, `lineAmntInMinor`, `lineAmntExMinor`, `taxRule` (TaxRuleV1, verbatim: the rule the line is finalised with), `options[]` of `{ optionId, artId, description, deltaInclMinor, lineAmntInMinor, lineAmntExMinor }` (option lines reuse `taxRule`, D-157) |
| `sale.discontinued` | `clear` on an order whose `sale.started` is in the journal | `{ orderId, orderLineCount (integer), totalInclMinor }` |

`sale.line_added` carries the **full** snapshot (review F10): the events are permanent, so the journal is a
superset of what a later edit leaves on the sale (J-02). Line updates and removals are **not** journalled
(SPEC D-406, until SPEC Q4 is answered). `sale.started` names the sale's `eventId` (= `transId`); for a
discontinued order that id is never used for a sale (`clear` mints fresh ids). Replay still writes
`journal_transaction.started_at` NULL (§7.13) until a core change reads it (D-427). `journal_event.employee_id`
is the till's `TillContext.employeeId` (`journal()` in `src/checkout/service.ts`, written since U-K3a; pinned by
`tests/checkout/session.test.ts`, "the till's own employee row is accepted and lands on journal_event.employee_id").
The type still admits NULL for these three events, and an event written with NULL is SAF-T gap F-7 (COMPLIANCE-MAP
J-07), pinned by the spike's hand-off test. Since 1.18.0 (S-U2) a till that finalises must set it, and the dev boot
does (D-438). *(Erratum 2026-10-31, D-662 — see "Changed in 1.23.0". The 1.16.0 text read "is NULL until lane staff
lands; each event is then SAF-T gap F-7".)* Proven through replay and the SAF-T read path by spike S-K1
(`tests/checkout/spike-prefinal-events.test.ts`). Contract version: 1.16.0 (driver, D-236).

### 7.16 The `sale.finalised` payload — **version 2** (added in 1.19.0, U-K6) — AC-13

Version 2 is §7.7's version 1 **plus exactly two OPTIONAL keys on each line**, and nothing else:

| Key | SAF-T | Shape (mirrors `0011`'s CHECK — never tightened) | Meaning |
|---|---|---|---|
| **artGroupId** | `ctLine/artGroupID` (O, `0..1`) | `'G'` + 32 lowercase hex | A **pointer** to a `basics` row of `basicType` 04 (D-161): the category's `art_group_id`, snapshotted when the line was priced. The till sets it on a **variant** line; an **option** line has none |
| **ppu** | `ctLine/ppu` (O, `0..1`) | `Amount6decimals` as TEXT, `≥ 0` | The **VAT-inclusive unit price as sold** (D-414): the variant's unit price; on an option line, the option's delta. So `lineAmntIn = ppu × qnt` exactly. The till writes six decimals in major units (`4500` øre → `'45.000000'`) |

- **Written:** `finaliseSale` and `recordTransaction` write version 2 (`journal_event.schema_version = 2`),
  with each key present only when the caller stated it — §7.7's one spelling of absence holds. Each value is
  written to its `0011` column from the **validated payload**, so payload and column are numerically equal.
  A correction's lines state neither key today (U-4d is untouched), so `0011`'s columns are NULL on them.
- **Refused at I-2, before a number is drawn** (D-430): `ppu` stated without `qnt`, or
  `ppu × qnt ≠ lineAmntIn` exactly — **`ppu-mismatch`**. Checked in bigint micros:
  `micros(ppu) × micros(qnt) = lineAmntInMinor × 10^10` (`ppu` in major units, DKK minor unit 1/100). A `qnt`
  or `ppu` with more than 18 digits before the point is `quantity-shape` (`numeric(24,6)` holds 18).
- **Version agreement** (D-430): replay (`ReplayError`) and the I-4 retry read-back (`FinaliseError`) refuse
  a row whose `journal_event.schema_version` is not its payload's `schemaVersion` —
  **`schema-version-mismatch`**.
- **Read:** `assertTransactionPayload` reads versions 1 and 2; replay (§7.13) reads both and writes a v1
  line's two columns as NULL. Version 1 **refuses** both new keys (it is closed); version 2 refuses any third.
  `assertTransactionPayloadV1` reads version 1 only.
- **Not on the receipt.** `receiptSourceFromPayload` never passes the two keys to `render`, so the same sale
  as v1 and as v2 renders the same bytes, and `RENDERER_VERSION` did not move (`tests/core/payload-v2.test.ts`).
- **Exported by the SAF-T writer** (lane `saft` unit X-1, D-336; version assigned at merge, see the unnumbered
  block in the header): `artGroupID` and `ppu` are written from these columns, with the `basics` type 04 rows
  `artGroupID` points at.
- **Not signed.** Neither key is one of the eleven signed fields (§6), so v2 changes no signature.
- ⚠️ `ppu`'s inclusive reading is a **format choice** with medium-low confidence (D-414): v1.5.3 p.93 says
  only "Price per unit." Re-check if the advisor or the authority reads it as exclusive.


### 7.17 Day-end events: `drawer.opened`, `drawer.closed`, X and Z period reports — payload v1 (added in 1.25.0; item 7, U-D0)

> *Since 1.27.0 the two drawer types ARE in `EVENT_TYPES` and the `journal_event` CHECK (`0012`) — see "Changed in 1.27.0"
> and "Event names to types" below; the 1.25.0 sentence that follows is kept as released.*
>
> **Added in 1.25.0** (numbered at integration, R-2; it changes **no released section**). The two new event-type names
> are **not** in `EVENT_TYPES` and not in the `journal_event` CHECK: that is U-D1 with migration `0012` (an integrator may
> renumber it). Source of truth until then: PLAN
> `.planning/day-end-reporting/PLAN.md` §2.2 (P-1…P-12) over SPEC `01332a9` (the amended one; it supersedes `f47919b`). Types: `src/drawer/types.ts`,
> `src/reports/period-types.ts`; strict checks: `src/drawer/payload-checks.ts`, `src/reports/period-payload-checks.ts`.

Every row: `schemaVersion` 1, `saft_event_type` = the event type verbatim, `saft_predefined_basic_id` NULL (lane saft
chooses the pointer; item 7 writes no SAF-T `1xxxx` value), one event per transaction, written under the company counter
row lock (D-650). Money is canonical base-10 **text** of minor units; `nr` is text compared only through U-D2's helpers.
Every payload is checked by a strict assert before `append`: an unknown key, a missing key, or a number where text is
required is refused. `employee_id` on the row is the operator (AUTH-DESIGN §3); it is never a payload field.

**Event names to types (added in 1.27.0; U-D1, migration `0012`; the CHECK and `EVENT_TYPES` go from fourteen to sixteen).** The helpers in
`src/journal/day-end-events.ts` run the strict check (`drawerOpenedV1Problem`, `drawerClosedV1Problem`, `xReportV1Problem`,
`zReportV1Problem`), then `append` in the caller's transaction. A refusal throws `DayEndEventError` before any write:
`invalid-payload` (also a non-UUID row register), `register-mismatch`; `journal-not-written` is thrown when `append` reports a
duplicate event id (nothing new written).

| `event_type` | New in `0012` | Payload type | Strict check | `saft_event_type` | `saft_predefined_basic_id` |
|---|---|---|---|---|---|
| `drawer.opened` | yes | `DrawerOpenedV1` | `isDrawerOpenedV1` | `drawer.opened` | NULL (lane saft, U-D1s) |
| `drawer.closed` | yes | `DrawerClosedV1` | `isDrawerClosedV1` | `drawer.closed` | NULL (lane saft, U-D1s) |
| `drawer.state_corrected` | 1.34.0 (`0013`) | `DrawerStateCorrectedV1` | `isDrawerStateCorrectedV1` | `drawer.state_corrected` | NULL (lane saft; 13999 pointer like the other drawer events) |
| `report.x_generated` | no (since `0001`) | `XReportV1` | `isXReportV1` | `report.x_generated` | unchanged |
| `report.z_generated` | no (since `0001`) | `ZReportV1` | `isZReportV1` | `report.z_generated` | unchanged |

None is in `TRANSACTION_BEARING_EVENT_TYPES` or `SAFT_PREDEFINED_BASIC_ID`. §4 lists seventeen since 1.34.0.

**`drawer.opened` v1**

| Key | Type | Meaning |
|---|---|---|
| `schemaVersion` | `1` | |
| `sessionId` | UUID | the session |
| `sessionSeq` | int >= 1 | per register, assigned under the lock; replay orders by it, never by `occurred_at` (D-659, P-2) |
| `periodZNumber` | int >= 1 | the last `zNumber` + 1 at the open (D-659, P-2) |
| `cashRegisterId` | text | the till's own register (D-749) |
| `floatMinor` | minor text | opening float |
| `denominations` | `{denominationMinor, count}[]` or `null` | optional breakdown; DKK set only |
| `openedAfterNr` | `nr` text or `null` | the register's highest `nr` under the lock |
| `carriedInCashLegs` | `{legEventId, saleEventId, amountMinor}[]` | cash legs of orders still open at the open (D-731) |
| `standardFloatMinor` | minor text or `null` | host option as read at the open; `null` = not configured (D-658, D-720) |
| `floatDeviationMinor` | signed text or `null` | `floatMinor` - `standardFloatMinor`; `null` exactly when the standard is `null` |

**`drawer.closed` v1**

| Key | Type | Meaning |
|---|---|---|
| `schemaVersion`, `sessionId`, `cashRegisterId`, `floatMinor` | | `floatMinor` equals the open's |
| `countedMinor` | minor text | the confirmed count |
| `expectedMinor` | signed text (since 1.30.0; minor text in 1.25.0–1.29.0) | the expected figure recomputed at the confirm; negative when cash refunds exceed float plus cash sales (D-879) |
| `varianceMinor` | signed text | `countedMinor` - `expectedMinor` |
| `denominations` | array or `null` | the confirmed count's breakdown |
| `reasonCode` | closed list or `null` | `COUNT_ERROR`, `CHANGE_GIVEN`, `TENDER_MISKEYED`, `PETTY_CASH`, `OTHER`, `UNKNOWN`; `null` exactly when the variance is 0 |
| `closedThroughNr` | `nr` text or `null` | taken at the confirm |
| `countAttempts` | `CountAttemptV1[]`, **length >= 1, no upper bound** | submission order; the last is the confirmed one; more than 20 is lawful via the `count-stale` exit (D-748, P-1) |
| `heldCashLegs` | `{legEventId, saleEventId, amountMinor}[]` | cash legs of orders still open at the confirm (D-731) |
| `xReportsInSession` | UUID[] | `report.x_generated` events whose `drawerSessionId` is this session, by `xNumber` (D-719, P-2) |

`CountAttemptV1` = `{ countedMinor, denominations | null, expectedMinor, varianceMinor, throughNr | null, submittedBy }`
(`submittedBy` = the `employee_id` of the submitting operator, D-750, P-11). `varianceMinor` always equals counted -
expected, in each attempt and in the close. Since 1.30.0 `expectedMinor` in each attempt is signed text (D-879).

**`drawer.state_corrected` v1** (since 1.34.0, `0013`; U-D14 — the human's YES, D-1128; design D-1132):

| Key | Type | Meaning |
|---|---|---|
| `schemaVersion` | `1` | |
| `cashRegisterId` | text | the till's own register (D-749); must equal the row's |
| `reasonCode` | closed list, **required** | `COUNT_ERROR`, `CHANGE_GIVEN`, `TENDER_MISKEYED`, `PETTY_CASH`, `OTHER`, `UNKNOWN` — a recovery always names why; no free text (D-626 pattern) |

Semantics: the latest `drawer.state_corrected` event C waives every inconsistency among drawer events with `event_id` < C
(duplicate/malformed `sessionSeq`, unpaired opens, an invalid open payload); the existing strict rules apply to the
post-C sub-journal only, and a post-C contradiction is still `drawer-state-inconsistent`. Right after a recovery the state
is `{ open: false, latest: null, maxSessionSeq }`. The event is append-only evidence — no existing row is ever updated or
deleted (D-852) — and carries no figures. Written only by `DrawerService.recoverState`, which asserts `operator.role ===
'manager'` and refuses `not-inconsistent` when the state currently reads.

**`report.x_generated` / `report.z_generated` v1** (event types already admitted): the keys of `ReportPayloadCommonV1` in
`src/reports/period-types.ts`, plus `zNumber` (Z, equal to `periodZNumber`) or `xNumber` and `drawerSessionId` (X; the
session open at the X, or `null`; P-2). `provisional` is `true` and `contentVersion` 1. **An X carries no `expectedMinor`
and no count figure for an open session** (TM-F8, D-707): in `drawerSessions[]` a session with `closeEventId` `null` has
`countedMinor`, `expectedMinor`, `varianceMinor` all `null` and `xReportsInSession` `[]`; only a confirmed close's figures
appear (P-12); a closed session's `expectedMinor` is signed text since 1.30.0 (D-879). `drawerSessions[]` holds each session whose `drawer.opened.periodZNumber` equals the report's
`periodZNumber` (P-2). `GET /api/drawer`, if it is ever built, returns `{ open }` alone (D-755): no float, opener or sequence.

**Source of each SAF-T `eventReport` element** (SPEC §8, updated for P-1/P-2; gaps G-Z1…G-Z10 stay as the SPEC names them;
one row per XSD-mandatory child of `eventReport`, in XSD order — AC-Z.45; table since 1.28.0, which replaced the 1.25.0 prose
paragraph with the same 25 sources plus the 10 rows it did not name; `tests/reports/event-report-source-map.test.ts` holds the
same map and reads this table):

| Element | Source in the payload or elsewhere | Gap / note |
|---|---|---|
| `reportID` | Z: `zNumber`; X: `periodZNumber`-`xNumber` (format is item 16's) |  |
| `reportType` | the event type: `report.z_generated` → Z report, `report.x_generated` → X report (XSD enumeration) |  |
| `companyIdent` | company master data (`0006`) |  |
| `companyName` | company master data (`0006`) |  |
| `reportDate` | the event's `occurred_at`, rendered to Europe/Copenhagen | residue R-C |
| `reportTime` | the event's `occurred_at`, rendered to Europe/Copenhagen | residue R-C |
| `registerID` | `cashRegisterId` |  |
| `reportTotalCashSales` | `totals[].sales.inclMinor` |  |
| `reportArtGroups` | `artGroups[]` | G-Z5, G-Z7; since 1.29.0 each element also carries `quantity` and `saleCount` — item 16's default mapping feeds `artGroupNum` from `saleCount` (D-873); `quantity` kept |
| `reportPayments` | `tenders[]` | G-Z7 |
| `reportEmpPayments` | `empPayments[]` | G-Z7 |
| `reportCashSalesVat` | `vatRates[]` | G-Z7 |
| `reportOpeningChangeFloat` | `openingFloatMinor` (the lowest `sessionSeq` in the period) | `null` = gap G-Z8 |
| `reportReceiptNum` | `totals[].sales.count` |  |
| `reportOpenCashBoxNum` | `openCashBoxCount` (session opens) | G-Z6 |
| `reportReceiptCopyNum` | — (no source) | gap G-Z4: reprints are not journalled (D-634) |
| `reportReceiptCopyAmnt` | — (no source) | gap G-Z4: reprints are not journalled (D-634) |
| `reportReceiptProformaNum` | `zeroByAbsence.receiptProformaCount` |  |
| `reportReceiptProformaAmnt` | `zeroByAbsence.receiptProformaAmountMinor` |  |
| `reportReturnNum` | `totals[].returns.count` |  |
| `reportReturnAmnt` | `totals[].returns.inclMinor` |  |
| `reportDiscountNum` | `zeroByAbsence.discountCount` |  |
| `reportDiscountAmnt` | `zeroByAbsence.discountAmountMinor` |  |
| `reportVoidTransNum` | `voided[]` (count) |  |
| `reportVoidTransAmnt` | `voided[]` (net incl. VAT) |  |
| `reportCorrLines` | — (no source) | gap G-Z1: line changes before finalisation are not journalled (D-406); item 6 |
| `reportPriceInquiries` | — (no source) | gap G-Z2: price look-ups are not journalled; no such feature |
| `reportOtherCorrs` | — (no source) | gap G-Z3: no such concept |
| `reportReceiptDeliveryNum` | `zeroByAbsence.receiptDeliveryCount` |  |
| `reportReceiptDeliveryAmnt` | `zeroByAbsence.receiptDeliveryAmountMinor` |  |
| `reportTrainingNum` | `training[]` (count) |  |
| `reportTrainingAmnt` | `training[]` (net incl. VAT) |  |
| `reportGrandTotalSales` | `grandTotals[].salesInclMinor` | checked by `grandTotalCheck[]` |
| `reportGrandTotalReturn` | `grandTotals[].returnsInclMinor` | checked by `grandTotalCheck[]` |
| `reportGrandTotalSalesNet` | `grandTotals[].netInclMinor` | checked by `grandTotalCheck[]` |

Counted cash and the variance have no `eventReport` element (G-Z9): they live in `drawer.closed`.

**Host options (machine-only, AC-Z.54, D-709, D-722).** `requireDrawerSession` (on the checkout service's deps, U-D8) and
`standardFloatMinor` (on the **drawer** service's deps, P-7) are set by `apps/till/server/boot.ts` side by side. No route,
IPC, UI or CLI reads or writes either. `companyId` and `cashRegisterId` on `DrawerDeps` and `ReportServiceDeps` are the
till's **own** register; a write method attributes against it, never against the operator's register (D-749).

**Limits stated (D-653, P-4, P-5).** (1) A cash refund written as `CASH` alone can leave a structural variance of 49 øre
or less; refund rounding is a candidate S-5 for the advisor, and item 7 builds nothing for it. (2) On the shipped till the
database is in-memory (D-421): Z numbering, grand totals, "since the previous Z" and carried-in legs hold **within one process
lifetime** and are proven by in-process tests only. No artefact may say "since installation". (3) The Z stays
`provisional: true`; nothing here is statutory, and "DB-protected" is not claimed.

### 7.18 Open-order events and payment legs — payload v1 (item 6, U-T0; numbered 1.35.0 at integration with U-T1, R-2)

> **Numbered 1.35.0 at integration, R-2**, together with U-T1's migration `0014`, which puts the six new event-type
> names into `EVENT_TYPES` and the `journal_event` CHECK. It changes **no released section** of the payloads.
> Source of truth until then: PLAN `.planning/open-tabs-split-bills/PLAN.md` §4. Types and strict asserts:
> `src/checkout/orders.ts`, `src/checkout/events.ts` (U-T0); the projection: `src/checkout/open-orders.ts` (U-T2).

Seven shapes, schema v1 unless named. Amounts are canonical base-10 **text** of minor units, `qnt` is `"N.000000"`,
`orderSeq` is an integer ≥ 1; **`sale.started` is seq 0 and stays v1**:

| Type | Payload |
|---|---|
| `sale.line_added` **v2** | v1's fields + `artGroupId` + `options[].groupId` + `orderSeq` (D-641). The writer emits v2 only, from U-T3a on. |
| `sale.line_changed` | `{ orderId, orderSeq, qntBefore, lineAmntInBeforeMinor, line: <the v2 line snapshot without orderId/orderSeq> }` — `lineAmntInBeforeMinor` lets the AC-24 query (D-716) read a value drop from one row, with no snapshot replay (D-742). |
| `sale.line_removed` | `{ orderId, orderSeq, orderLineId, description, qnt, lineAmntInMinor, lineAmntExMinor }` |
| `sale.parked` | `{ orderId, orderSeq, label }` |
| `sale.resumed` | `{ orderId, orderSeq }` |
| `sale.part_declared` [C] | `{ orderId, orderSeq, partKey, saleEventId, lines: [{ orderLineId, qnt }] }` |
| `sale.tender_taken` | `{ orderId, orderSeq, saleEventId, legId, paymentType: 'CASH'│'CARD_MANUAL', amountMinor }` — **no field can hold card data** (AC-20), and `paymentType` is never `CASH_ROUNDING`: rounding exists only on the closing leg. |

**Settled iff `journal_transaction.id = saleEventId`** (F16). **Payment numbering** (D-643 (4)): taken legs ordered by
`orderSeq` take `nr` `'1'…'k'`, then the closing leg's port legs; each taken leg's `empId` is `employee.emp_id` of its
event's `employee_id`. `legPaymentLinks` derives from that rule: the `(transactionId, paymentNr)` a leg became.
**`listOpenOrders` shape** (`OpenOrdersRead`): `{ count, openValueMinor, takenLegsMinor, latestStartedOrderId, orders[] }`
ordered by the `sale.started` event id (UUID v7), newest first — item 7 consumes it (D-649, D-652). The D-653 limits above
apply to carried legs exactly as to Z figures. The §7.15 "NULL until lane staff lands" erratum was applied 2026-10-31
(D-662) — nothing here revives it.

### 7.19 Kitchen done-ack — payload v1 (item 8, U-K1; migration `0017`, contract 1.36.0)

One shape, schema v1, written by the item-8 kitchen service's `markDone` (U-K2/U-K3). Not transaction-bearing:
no `transId`, replay materialises nothing from it, and no field can hold tender data.

| Type | Payload |
|---|---|
| `kitchen.ticket_done` | `{ orderId: UUID, orderLineId: UUID, orderSeq: int ≥ 1 }` — the ack of one unsettled open-order line. Strict check: `assertKitchenTicketDoneV1` (`src/checkout/events.ts`, `KITCHEN_EVENT_TYPE`), refusing malformed payloads before append. |

The export mapping carries the type at interim default `predefinedBasicID` **13999** `pendingAdvisor` (S5-34, D-1333) —
its own `basics` row, no transID, no eventReport; no other `1xxxx` value is chosen until the advisor answers.


---

## 8. The `Db` port (§4.5) — frozen signature

```ts
// src/db/port.ts — unit 0
interface Db {
  query<T>(sql: string, params?: unknown[]): Promise<T[]>;
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
}
```

**A unit may implement it. No unit may widen it** without coming back to `PLAN.md`. `DbDriver`
adds `close()` for connection lifecycle only; nothing in `src/` should take a `DbDriver` where a
`Db` would do.

The two ports U-0 does **not** own are frozen in `PLAN.md` §4.5 and land with their units:
`SigningPort` (U-2) — **`resolve(companyId, cashRegisterId)` has no other overload**, AC-9 — and
`NumberAllocator` (U-3), whose `allocate(tx, companyId)` **takes** the caller's transaction and
never opens its own.

### 8.1 Driver parity is part of the contract

Two drivers behind one port (P-D2): **PGlite** in local dev and test (in-process, no Docker, a
genuinely empty database per run), **real Postgres 17** in CI and production, selected by
`DATABASE_URL`. The **same migrations and the same suite** run against both — that second run is
the only thing catching a PGlite divergence.

Three Postgres type mappings differ between the drivers by default, or are wrong in both, and are
overridden identically in each (`PG_TYPE` in `src/db/port.ts`):

| OID | Type | Default | Forced to | Why |
|---|---|---|---|---|
| 20 | `int8` | **`pg` → string, PGlite → bigint** | `bigint` | Money is minor units. A `number` here is a precision bug that surfaces in year five. |
| 1082 | `date` | **both → a `Date` in the process's local zone** | raw `YYYY-MM-DD` string | `trans_date` is a Europe/Copenhagen *rendering* that must reproduce byte-for-byte; a UTC CI runner would shift it. |
| 1700 | `numeric` | string in both | string | `qnt` must never become a float. Pinned so an upgrade cannot change it. |

Deliberately **not** overridden: `timestamptz` stays a `Date` (a UTC instant is what it is), `time`
stays a string, and `bytea` is a `Buffer` on `pg` and a `Uint8Array` on PGlite — `Buffer` *is* a
`Uint8Array`, so typing the column as `Uint8Array` is correct against both.

**Connection environment (since 1.8.0, O-4 unit 2).** On Postgres, three logins, never one:

| Variable | Read by | Login |
|---|---|---|
| `DATABASE_URL` | `createDb()` default: **the app** | `pos_app` |
| `MIGRATION_DATABASE_URL` | `db/migrate.ts` CLI only | `pos_migrator` (sessions start as `pos_owner`) |
| `PROVISION_DATABASE_URL`, `POS_MIGRATOR_PASSWORD`, `POS_APP_PASSWORD` | `db/provision.ts` only, **no defaults** | a superuser; sets the two passwords |
| `OWNER_DATABASE_URL` | **tests only** (`tests/support/db-handles.ts`) | `pos_migrator` |
| `ADMIN_DATABASE_URL` | **tests only** (R-3, AC-O4-2, the AC-O4-7e refusal) | a superuser |

Shape of each URL: `postgres://user:pass@host:5432/db` (placeholders). CI's values live only in
`.github/workflows/ci.yml` and are CI-only throwaways for its disposable service container; none is,
or may become, a real credential, and production credentials are out of this contract's scope. Order
on a fresh server: `npm run provision` → `npm run migrate` → the app. With `DATABASE_URL` unset, PGlite is
selected and none of this applies (single-user; D-186).

---

## 9. Amendment: Node 24 LTS, not Node 22

**`PLAN.md` P-D10 has since been amended to match this contract** (`4b86dad`), so the two now
agree — this section is the reasoning, not a divergence. Both pin **Node 24**, in `.nvmrc`,
`package.json` `engines`, and the CI matrix. **Approved by the human 2026-09-02**, after checking
the Node project's own `schedule.json`:

| | Node 22 | **Node 24** |
|---|---|---|
| Status | **Maintenance** since 2025-10-21 | **Active LTS** |
| End of life | 2027-04-30 | **2028-04-30** |

**P-D10's own rationale argues for 24.** It pins an LTS *because* this is the first commit of a
product with a **5-year statutory retention window**; pinning a release already in Maintenance,
which EOLs inside that window, works against the reason for the decision. RESEARCH R-5's underlying
point — Node 20 is EOL and `node:crypto`'s long-standing API is stable across majors — is unaffected.

> **This is recorded so the next reader does not "fix" it back to 22.** It is an amendment approved
> at the gate, not drift.

---

## 10. What U-0 deliberately did not do

Named here so the gap is visible rather than discovered:

* **No behaviour.** No signer, no canonical formatter body, no number allocator, no projections, no
  repository, no append-only lint. Those are U-1 through U-6.
* **`src/format/canonical.ts` is a stub** that throws. Its location and exported signature are the
  frozen part; U-2 owns the implementation.
* **`saft_predefined_basic_id` (on both `journal_event` and `transaction_payment`) and
  `saft_event_type` are unpopulated.** U-6 owns the mapping.
* **`journal_transaction.event_id` was added beyond `PLAN.md` §4.2's column list**, deliberately and
  flagged (§3.4). Its `UNIQUE` is **necessary but not sufficient** for AC-2 — **U-4 must write
  `ON CONFLICT (event_id) DO NOTHING`**, or a second replay aborts instead of no-opping.
* **`accID` on `payment` is not carried** (§4.3). Optional in the XSD and no obligation in
  `FIELD-CONTRACT.md` §A maps to it. If U-6 finds one, that is a migration and a replan.
* **No Python and no authority scripts in CI.** `PLAN.md` §6 U-2 note 3 records that neither
  vendored script has a non-interactive entry point and that **deciding how AC-7 actually runs in CI
  is U-2's first task**. U-0 does not pre-empt that by installing a toolchain for an undesigned job.
* **No linter.** `PLAN.md` chose a test framework (Vitest, P-D1) and did not choose a linter.
  Adding one is a decision, not a default. CI's static gate is `npm run typecheck` (`tsc --noEmit`
  over `src/`, `db/`, `tests/`, `tools/`).
* **No database-level GRANTs or backup posture** — SPEC O-4's residue, deferred deliberately.
