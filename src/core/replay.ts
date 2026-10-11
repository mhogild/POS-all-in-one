/**
 * Replay — item 2b, sub-unit **U-4c**. `U4-BRIEF.md` §7 **R-1, R-3, R-5, R-6, R-7**, obligations
 * **O-5, O-7, O-18, O-24** (replay half), **O-29, O-31**, and the headline acceptance criterion
 * **AC-2**.
 *
 * ===========================================================================
 *  WHAT AC-2 CLAIMS, AND WHAT IT DOES NOT
 * ===========================================================================
 *
 * *** Replaying a recorded event stream into an empty store reproduces byte-identical projections,
 *     and replaying the same stream twice changes nothing. ***
 *
 * That is the promise, and it is the headline promise of the whole item. Two things it is **not**,
 * said here because rounding either of them up would be the most expensive kind of wrong:
 *
 *  * **It is not restore-from-events** (§7 R-6). `company`, `location`, `cash_register`, `employee`,
 *    `signing_key` and `chain_segment` are **master data, not events**. Replay REQUIRES them
 *    provisioned identically and refuses by name when they are not — see
 *    {@link ReplayMasterDataMissingError}. 2b does not claim a store can be rebuilt from the journal
 *    alone, and no summary may say it does.
 *  * **It does not reproduce the server's own receipt stamps.** `journal_event.recorded_at`,
 *    `journal_transaction.finalised_at` and `journal_transaction.started_at` are not in payload v1,
 *    so they are not recoverable from the stream. See THE THREE STAMPS below. Payload v1 is CLOSED
 *    (§7.7), so this is a payload v2 question and not an edit.
 *
 * ---------------------------------------------------------------------------
 *  §7 R-1 — THE ORDER, DECIDED: REPLAY IS TWO-PASS
 * ---------------------------------------------------------------------------
 *
 * D-22 left the replay ordering open at LOW confidence, because `occurred_at` is client-minted on an
 * offline-capable terminal (C3) and `recorded_at` ties. §7 R-1 decides it, and this is the decision
 * in code:
 *
 *  **Pass 1** — append **every** event in `readEventsForReplay` retrieval order (`occurred_at`, then
 *  `event_id`). Legal because `journal_event` has no foreign key to another event: an event is
 *  self-contained, so retrieval order is sufficient and the query does not change.
 *
 *  **Pass 2** — materialise the transaction-bearing events in **numeric `nr` order, read from the
 *  payload**. `nr` is one of the contract's two legitimate orderings (§3.3), it is gap-free per CVR
 *  (AC-5), and because every finalisation under one CVR serialises on the counter row lock (§7.6) it
 *  guarantees an **original precedes its correction** even when the correction's clock ran backwards.
 *
 * ⚠️ **This is not a second time ordering, and that is the point.** CONTRACT §3.3: nothing orders by
 * timestamp. Pass 2 sorts on `nr` — the value the authority requires be gap-free — with
 * `compareNr`, the same rule the SQL reads use (`ORDER BY char_length(nr), nr COLLATE "C"`), so a
 * 36-digit `nr` orders correctly and never passes through a `bigint`.
 *
 * ⚠️ **Why the two passes cannot be one.** Projections are commutative aggregates and would not care.
 * The journal does: `journal_transaction.event_id` is a foreign key, so every event must exist before
 * any transaction references one — and appending events lazily, transaction by transaction, would
 * silently drop every event that bears no transaction (`sale.started`, `system.clock_adjusted`,
 * `report.*`). Pass 1 replays the **stream**; pass 2 replays the **record**.
 *
 * ---------------------------------------------------------------------------
 *  §7 R-3 — THE PAYLOAD IS THE SOURCE, AND IT IS VALIDATED ON THE WAY IN
 * ---------------------------------------------------------------------------
 *
 * Everything a transaction needs is read from `journal_event.payload` and nothing is read from a
 * `company` / `location` / `cash_register` join: those rows are mutable, and a receipt re-derived
 * from them changes its bytes the day a café renames its shop (O-32). Every payload is passed
 * through `assertTransactionPayload` (version 1 or 2, U-K6) **before the transaction opens**, so a
 * stream this module cannot account for costs no connection and no lock, and an unknown key is
 * refused rather than carried (each version is closed).
 *
 * ⚠️ **What is WRITTEN is the payload verbatim, not the validator's output.** The validator builds a
 * fresh object with its own key order; `jsonb` normalises key order anyway, so the two are
 * indistinguishable in storage — but replay must not be a path that can quietly re-shape a recorded
 * event, so the original value is what goes back in and the validated copy is only ever read.
 *
 * ---------------------------------------------------------------------------
 *  §7 R-5 — THE RENDERER, AND WHY REPLAY THROWS RATHER THAN RE-STAMPS
 * ---------------------------------------------------------------------------
 *
 * Replay re-renders from the payload and requires `RENDERER_VERSION === payload.receiptRendererVersion`
 * **and** `digest === payload.receiptDigest`. Otherwise it throws
 * {@link ReplayReceiptMismatchError}. A registry of historical renderers is deferred until a second
 * version ships (§7 R-5), and the alternative — writing today's bytes under yesterday's version —
 * would put a document in `rendered_receipt` that is not the document that was issued, while
 * `verifyStoredReceipt` reported `'intact'`. Refusing is loud; that is the whole value.
 *
 * ---------------------------------------------------------------------------
 *  ⚠️ THE THREE STAMPS PAYLOAD v1 DOES NOT CARRY
 * ---------------------------------------------------------------------------
 *
 *  | Column | What replay writes | Why |
 *  |---|---|---|
 *  | `journal_event.recorded_at` | the target's `now()` (the column's `DEFAULT`) | the SERVER's receipt stamp. `JournalEventInput` in `src/journal/repository.ts` refuses to let a caller supply it, deliberately: a replay must not be able to rewrite when something was received. |
 *  | `journal_transaction.finalised_at` | the event's `occurred_at` | not in payload v1. `occurred_at` is the truth (§3.3) and the closest honest value; it is **not** the original stamp. |
 *  | `journal_transaction.started_at` | `NULL` | not in payload v1, and D-98 (8) already records that **no column links a `sale.started` event to the sale it began** — so it is not recoverable from the stream either. |
 *
 * `journal_transaction.saft_predefined_basic_id` is `NULL` for the same shape of reason and none of
 * the risk: U-4b writes NULL (O-20, the element POINTS at a `basics` row), so there is nothing to
 * lose. `replay-does-not-reproduce-the-server-stamps` asserts all four by execution, so the
 * limitation is on the record rather than in this comment alone.
 *
 * **None of the four is in a projection, in the signed message, or in the receipt.** That is what
 * keeps AC-2's claim — about projections — true while this limitation stands.
 *
 * ---------------------------------------------------------------------------
 *  ESCALATION §1 — WHAT THIS FILE DOES NOT CONTAIN
 * ---------------------------------------------------------------------------
 *
 * *** No signing, and no numbering. *** Replay imports nothing from `src/numbering/**` and nothing
 * from the signing drivers or the key store: the signature travels in the payload and is written
 * verbatim, and `nr` is **read from the payload and never re-allocated** (§2, O-18). Both are
 * asserted structurally by `replay-imports-no-allocator-and-no-key-material`, because "we did not
 * call the allocator" is a claim a comment cannot keep.
 */
import { randomUUID } from 'node:crypto';

import type {
  ConsecutiveNumber,
  CorrectionKind,
  CurrencyCode,
  EventId,
  EventType,
  PaymentType,
  TransId,
} from '../contract/types';
import type { Db } from '../db/port';
import { appendOnly } from '../journal/append-only';
import {
  append,
  appendTransaction,
  appendTransactionLine,
  appendTransactionPayment,
  readEventsForReplay,
  type JournalEventRow,
} from '../journal/repository';
import { compareNr, RENDERER_VERSION, render } from '../receipt/render';
import { appendRenderedReceipt } from '../receipt/store';
import { assertTransactionPayload, type TransactionPayload } from './events';
import { projectionSubjectFromPayload, projectTransaction } from './projections';
import { receiptSourceFromPayload } from './receipt-source';

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/**
 * A refusal from the replay path. `code` is stable, so a caller can tell "this stream is not mine"
 * from "this store is not provisioned" without parsing prose.
 */
export class ReplayError extends Error {
  constructor(
    readonly code: string,
    detail: string,
  ) {
    super(`replay: ${detail} [${code}]`);
    this.name = 'ReplayError';
  }
}

/**
 * **§7 R-5.** The renderer that would run now does not produce the document that was issued.
 *
 * Either `RENDERER_VERSION` has moved since the sale, or the same version produced different bytes —
 * which would mean the renderer is no longer deterministic (P-D5) and is a far more serious finding
 * than a replay that failed.
 */
export class ReplayReceiptMismatchError extends ReplayError {
  constructor(
    readonly transactionId: string,
    readonly expected: { readonly rendererVersion: string; readonly digest: string },
    readonly actual: { readonly rendererVersion: string; readonly digest: string },
  ) {
    super(
      'receipt-mismatch',
      `transaction ${transactionId} was issued under renderer ${JSON.stringify(expected.rendererVersion)} ` +
        `with digest ${expected.digest}, but re-rendering here produced ` +
        `${JSON.stringify(actual.rendererVersion)} / ${actual.digest}. Replay re-renders from the ` +
        'payload and refuses to store bytes that are not the document that was issued; a registry ' +
        'of historical renderers is deferred until a second version ships (§7 R-5).',
    );
    this.name = 'ReplayReceiptMismatchError';
  }
}

/**
 * **§7 R-6.** Master data is not events, and the target store does not have it.
 *
 * Raised instead of letting a foreign key fail, so the message names the table and the ids rather
 * than arriving as `violates foreign key constraint` from inside a wasm driver.
 */
export class ReplayMasterDataMissingError extends ReplayError {
  constructor(
    readonly table: string,
    readonly missing: readonly string[],
  ) {
    super(
      'master-data-missing',
      `${table} is missing ${String(missing.length)} row(s) the stream references ` +
        `(${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ', …' : ''}). Master data — ` +
        'company, location, cash_register, employee, signing_key, chain_segment — is NOT events ' +
        '(§7 R-6). Replay requires it provisioned identically; 2b does not claim ' +
        'restore-from-events.',
    );
    this.name = 'ReplayMasterDataMissingError';
  }
}

// ---------------------------------------------------------------------------
// What a replay is
// ---------------------------------------------------------------------------

/**
 * The two event types that carry a transaction (§7.7, §4.1).
 *
 * `void.recorded` is deliberately absent: U-4 **carries** `voidTransaction` as a flag on the
 * transaction it belongs to (§7 R-11), and the operational meaning of a standalone void is item 7's,
 * recorded as open. A `void.recorded` event therefore replays as an event and materialises no
 * transaction — which is correct today and is the line to revisit when item 7 defines one.
 */
export const TRANSACTION_BEARING_EVENT_TYPES: readonly EventType[] = [
  'sale.finalised',
  'correction.recorded',
];

/** One transaction replay materialised, in the order it materialised them (numeric `nr`). */
export interface ReplayedTransaction {
  readonly transactionId: string;
  readonly eventId: string;
  readonly transId: string;
  /** **Read from the payload. Never re-allocated** (§2, O-18). */
  readonly nr: string;
  readonly cashRegisterId: string;
  /** `false` when the row was already there — a second replay of the same stream (O-31). */
  readonly inserted: boolean;
}

export interface ReplayResult {
  readonly companyId: string;
  readonly eventsRead: number;
  /** Events this replay actually inserted. `0` on a second replay of the same stream. */
  readonly eventsAppended: number;
  /** Events already present under the same `event_id` — a replay, not an error (§3.4). */
  readonly eventsAlreadyPresent: number;
  readonly transactions: readonly ReplayedTransaction[];
  /** `consecutive_number_counter.next_value` after the upsert, as text (§7 R-6). */
  readonly counterNextValue: string | undefined;
  /** How many projection statements ran. Reported so "it projected" is a number, not a belief. */
  readonly projectionStatements: number;
}

// ---------------------------------------------------------------------------
// Validation, before the transaction opens
// ---------------------------------------------------------------------------

interface PreparedTransaction {
  readonly event: JournalEventRow;
  readonly payload: TransactionPayload;
}

/**
 * Validates the whole stream and returns the transaction-bearing events in **numeric `nr`** order.
 *
 * Pure, and run **before** `target.transaction` opens: a stream this module cannot account for costs
 * no connection, takes no lock and writes nothing. Every refusal here names the event.
 */
function prepare(companyId: string, events: readonly JournalEventRow[]): PreparedTransaction[] {
  const prepared: PreparedTransaction[] = [];
  const seenEvents = new Set<string>();
  const byNr = new Map<string, string>();
  const byTransactionId = new Map<string, string>();

  for (const event of events) {
    if (event.company_id !== companyId) {
      // A stream is replayed per CVR. An event belonging to somebody else in the middle of it would
      // put another café's signed record into this store, and `company_id` is the tenant boundary
      // the whole projection layer is keyed on (D-99's class of defect, one layer out).
      throw new ReplayError(
        'event-belongs-to-another-company',
        `event ${event.event_id} belongs to company ${event.company_id}, not ${companyId}.`,
      );
    }
    if (seenEvents.has(event.event_id)) {
      throw new ReplayError(
        'duplicate-event-in-stream',
        `event ${event.event_id} appears twice in the stream; the event id is THE dedup key (§2) ` +
          'and a stream containing it twice is not a stream this store can have produced.',
      );
    }
    seenEvents.add(event.event_id);

    if (!TRANSACTION_BEARING_EVENT_TYPES.includes(event.event_type)) continue;

    // Either version (U-K6): a stream written before payload v2 holds v1 events, and they replay
    // unchanged — v1 lines simply carry no `artGroupId`/`ppu`, so `0010`'s columns stay NULL.
    const payload = assertTransactionPayload(event.payload, `event ${event.event_id} payload`);
    if (payload.schemaVersion !== event.schema_version) {
      // D-430 (6): the row's version and the payload's are written together and must agree. A row
      // labelled one version over a payload of another is not something this store writes, and
      // replaying it would put the disagreement into a second store verbatim.
      throw new ReplayError(
        'schema-version-mismatch',
        `event ${event.event_id} has journal_event.schema_version ${String(event.schema_version)} ` +
          `but its payload says schemaVersion ${String(payload.schemaVersion)}.`,
      );
    }
    if (payload.eventId !== event.event_id) {
      throw new ReplayError(
        'payload-names-another-event',
        `event ${event.event_id} carries a payload whose eventId is ${payload.eventId}. The payload ` +
          'is the replay source (§7 R-3), so a payload under the wrong event would replay one ' +
          "transaction under another's identity.",
      );
    }

    const nrOwner = byNr.get(payload.nr);
    if (nrOwner !== undefined) {
      throw new ReplayError(
        'duplicate-nr-in-stream',
        `nr ${JSON.stringify(payload.nr)} is claimed by both ${nrOwner} and ${event.event_id}. ` +
          'The series is unique per CVR (AC-5, UNIQUE (company_id, nr)), and two events claiming ' +
          'one number have no order — which is what pass 2 sorts on.',
      );
    }
    byNr.set(payload.nr, event.event_id);

    const idOwner = byTransactionId.get(payload.transactionId);
    if (idOwner !== undefined) {
      throw new ReplayError(
        'duplicate-transaction-id-in-stream',
        `transactionId ${payload.transactionId} is claimed by both ${idOwner} and ${event.event_id}; ` +
          'it is `journal_transaction.id`, a primary key.',
      );
    }
    byTransactionId.set(payload.transactionId, event.event_id);

    prepared.push({ event, payload });
  }

  // *** PASS 2's ORDER (§7 R-1). *** Numeric `nr`, via the rule the SQL reads use, so a 36-digit
  // `nr` sorts correctly and no value passes through a `bigint`.
  prepared.sort((a, b) => compareNr(a.payload.nr, b.payload.nr));
  return prepared;
}

// ---------------------------------------------------------------------------
// §7 R-6 — master data, checked by name
// ---------------------------------------------------------------------------

/**
 * The only tables {@link readIdsPresent} may be pointed at — **F-4, enforced by the compiler.**
 *
 * The table name is interpolated into the SQL below, because a table cannot be a bind parameter. It
 * was previously typed `string`, so the safety of that interpolation rested on a comment plus the
 * discipline of six call sites — and `KNOWN_LIMITS` in `src/journal/append-only.ts` already records
 * that an interpolated table name is invisible to the append-only lint, so nothing downstream would
 * have caught a seventh call site passing a value that came off the wire.
 *
 * A closed union makes it a type error instead of a convention. Nothing exploitable was reachable
 * before this — every caller passed a literal — and this is **deliberately not an ESCALATION §1
 * case**: no authentication, authorisation, secret or outward-facing surface is involved, and these
 * are `SELECT`s.
 *
 * ⚠️ **The column is gone rather than typed.** It was `string` too and every caller passed `'id'`, so
 * the honest fix is to remove the second interpolation entirely rather than narrow it to a union of
 * one. One interpolated identifier, from a six-value union, is the whole surface that remains.
 */
type IdBearingTable =
  | 'company'
  | 'location'
  | 'cash_register'
  | 'employee'
  | 'signing_key'
  | 'chain_segment'
  | 'journal_transaction';

/**
 * Which of `ids` exist in `table`, by primary key. A read, and nothing else.
 *
 * Explicit placeholders rather than `= ANY($1)`: an array parameter is serialised by the driver, and
 * P-D2 forbids a code path whose behaviour depends on which driver is underneath.
 */
async function readIdsPresent(
  tx: Db,
  table: IdBearingTable,
  ids: ReadonlySet<string>,
): Promise<Set<string>> {
  if (ids.size === 0) return new Set();
  const wanted = [...ids];
  const placeholders = wanted.map((_, index) => `$${String(index + 1)}`).join(', ');
  const rows = await tx.query<{ id: string }>(
    `SELECT id FROM ${table} WHERE id IN (${placeholders})`,
    wanted,
  );
  return new Set(rows.map((row) => row.id));
}

async function assertRowsExist(
  tx: Db,
  table: IdBearingTable,
  ids: ReadonlySet<string>,
): Promise<void> {
  if (ids.size === 0) return;
  const found = await readIdsPresent(tx, table, ids);
  const missing = [...ids].filter((id) => !found.has(id));
  if (missing.length > 0) throw new ReplayMasterDataMissingError(table, missing);
}

/**
 * Every master-data row the stream references, checked before anything is written.
 *
 * The six tables §7 R-6 names, minus the ones the stream cannot reference. `employee` and `location`
 * are nullable on `journal_event`, so only the non-null values are checked.
 */
async function assertMasterData(
  tx: Db,
  companyId: string,
  events: readonly JournalEventRow[],
  transactions: readonly PreparedTransaction[],
): Promise<void> {
  const registers = new Set<string>();
  const locations = new Set<string>();
  const employees = new Set<string>();
  const signingKeys = new Set<string>();
  const segments = new Set<string>();

  for (const event of events) {
    if (event.cash_register_id !== null) registers.add(event.cash_register_id);
    if (event.location_id !== null) locations.add(event.location_id);
    if (event.employee_id !== null) employees.add(event.employee_id);
  }
  for (const { payload } of transactions) {
    signingKeys.add(payload.signingKeyId);
    segments.add(payload.chainSegmentId);
  }

  await assertRowsExist(tx, 'company', new Set([companyId]));
  await assertRowsExist(tx, 'location', locations);
  await assertRowsExist(tx, 'cash_register', registers);
  await assertRowsExist(tx, 'employee', employees);
  await assertRowsExist(tx, 'signing_key', signingKeys);
  await assertRowsExist(tx, 'chain_segment', segments);
}

/**
 * **F-2.** A correction's `correctsTransactionId` must resolve — in this stream, or already in the
 * target.
 *
 * ⚠️ **Why this is a refusal and not a foreign key.** `journal_transaction.corrects_transaction_id`
 * references `journal_transaction (id)`, so a truncated stream, or one register's stream replayed
 * without the register carrying the original, already failed — with a raw
 * `journal_transaction_corrects_transaction_id_fkey` thrown from inside the WASM driver. Nothing could
 * corrupt (the whole replay is one transaction and it rolled back), but that is **precisely the
 * outcome {@link ReplayMasterDataMissingError}'s own docblock says this module exists to prevent**:
 * six refusals name themselves and this one did not.
 *
 * An original in the stream satisfies a correction, because pass 2 materialises in numeric `nr` order
 * and an original always draws a lower number than its correction (§7 R-1). **That ordering is checked
 * here rather than assumed** — see below.
 */
async function assertCorrectionsResolve(
  tx: Db,
  transactions: readonly PreparedTransaction[],
): Promise<void> {
  const inStream = new Map<string, string>();
  for (const { payload } of transactions) inStream.set(payload.transactionId, payload.nr);

  const wanted = new Map<string, { readonly by: string; readonly correctionNr: string }>();
  for (const { event, payload } of transactions) {
    const corrects = payload.correctsTransactionId;
    if (corrects === undefined) continue;
    // ✅ **SETTLED in CONTRACT 1.6.0 — U-4d CONFIRMED it.** U-4c added this refusal as PROVISIONAL,
    // because "a transaction cannot correct itself" is a claim about what a correction IS (§7 R-11),
    // not about replay: the foreign key accepts a self-reference and pass 2's `nr` ordering does not
    // care. U-4d decided it: a correction reverses a transaction that already exists, so it is
    // refused. `src/core/correction.ts` now refuses it at ingress under the same code, and **this
    // replay-level refusal stays** — a stream arriving from elsewhere never passed through
    // `recordCorrection`. CONTRACT §7.13 and §7.14 publish it as settled behaviour.
    if (corrects === payload.transactionId) {
      throw new ReplayError(
        'correction-corrects-itself',
        `event ${event.event_id} carries a correction whose correctsTransactionId is its own ` +
          'transactionId, so the row would reference itself. A correction reverses a transaction ' +
          'that already exists (§7 R-11, CONTRACT §7.14).',
      );
    }
    const originalNr = inStream.get(corrects);
    if (originalNr !== undefined) {
      // ⚠️ **An ADDED narrowing, and it is reported as one.** Presence alone is not enough: pass 2
      // sorts on `nr`, so if a crafted stream gave the correction a LOWER `nr` than its original, the
      // correction would still be materialised first and the foreign key would fire — the same
      // unnamed driver error, one step further along. Every real stream satisfies this, because both
      // are serialised on the per-CVR counter lock at finalisation (§7.6) and the original is
      // finalised first, so this refuses only a stream this product cannot have produced.
      if (compareNr(payload.nr, originalNr) <= 0) {
        throw new ReplayError(
          'correction-precedes-its-original',
          `event ${event.event_id} corrects transaction ${corrects}, but its nr ` +
            `${JSON.stringify(payload.nr)} is not above the original's ${JSON.stringify(originalNr)}. ` +
            'Pass 2 materialises in numeric nr order (§7 R-1), so the correction would be written ' +
            'before the transaction it references.',
        );
      }
      continue;
    }
    wanted.set(corrects, { by: event.event_id, correctionNr: payload.nr });
  }

  if (wanted.size === 0) return;
  const found = await readIdsPresent(tx, 'journal_transaction', new Set(wanted.keys()));
  for (const [corrects, { by }] of wanted) {
    if (found.has(corrects)) continue;
    throw new ReplayError(
      'corrects-transaction-not-found',
      `event ${by} corrects transaction ${corrects}, which is neither in this stream nor already in ` +
        'the target store. `journal_transaction.corrects_transaction_id` is a foreign key, so this ' +
        'would otherwise surface as a raw constraint violation from inside the driver rather than as ' +
        'a refusal naming what is missing. A correction cannot be replayed without its original — ' +
        'replaying one register of a multi-register CVR is the likely way to reach this.',
    );
  }
}

// ---------------------------------------------------------------------------
// §7 R-6 — the counter
// ---------------------------------------------------------------------------

/**
 * `next_value = GREATEST(existing, max(nr) + 1)` per company (§7 R-6, **O-29**).
 *
 * `consecutive_number_counter` is a mutable table (§7.5/§7.6) and replay leaves it consistent so the
 * **next real sale continues the series** instead of colliding on `UNIQUE (company_id, nr)`.
 *
 * `GREATEST`, not an assignment: replaying an old stream into a live store must never move the
 * counter BACKWARDS, which would hand out a number that is already taken. So a replay can only ever
 * raise it.
 *
 * ⚠️ **`nr` is `text` and may legally be 36 digits** (SAF-T `IdentificationString36`), while the
 * counter column is `bigint`. A value past `bigint` is refused here, by name, rather than failing as
 * a numeric overflow from inside the driver. It cannot arise from this product's own allocator —
 * that counter IS a `bigint` — so this guards a stream from somewhere else.
 */
const MAX_COUNTER = 9_223_372_036_854_775_807n;

const UPSERT_COUNTER = `
INSERT INTO consecutive_number_counter (company_id, next_value)
     VALUES ($1, $2)
ON CONFLICT (company_id) DO UPDATE
   SET next_value = GREATEST(consecutive_number_counter.next_value, EXCLUDED.next_value)
RETURNING next_value`;

async function upsertCounter(
  tx: Db,
  companyId: string,
  transactions: readonly PreparedTransaction[],
): Promise<string | undefined> {
  if (transactions.length === 0) return undefined;
  let highest = 0n;
  for (const { payload } of transactions) {
    const value = BigInt(payload.nr);
    if (value > highest) highest = value;
  }
  if (highest >= MAX_COUNTER) {
    throw new ReplayError(
      'nr-exceeds-counter-range',
      `the stream's highest nr is ${String(highest)}, and consecutive_number_counter.next_value is ` +
        'a bigint. SAF-T types nr as IdentificationString36, so a longer value is expressible; it ' +
        'is not one this product can continue the series from.',
    );
  }
  const rows = await tx.query<{ next_value: bigint }>(UPSERT_COUNTER, [companyId, highest + 1n]);
  const next = rows[0]?.next_value;
  return next === undefined ? undefined : String(next);
}

// ---------------------------------------------------------------------------
// The entry points
// ---------------------------------------------------------------------------

/**
 * The stream, as `readEventsForReplay` orders it. Re-exported so a caller does not reach into the
 * repository to get a replay's input — and so the retrieval order §7 R-1 decides on has one name.
 */
export async function readReplayStream(db: Db, companyId: string): Promise<JournalEventRow[]> {
  return readEventsForReplay(db, companyId);
}

/**
 * Replay one company's stream into `target`, in **one** transaction.
 *
 * Idempotent: every append goes through `src/journal/repository.ts` / `src/receipt/store.ts`, so each
 * carries its `ON CONFLICT … DO NOTHING` (§3.4, P-D9), and the projections are recomputed rather than
 * accumulated (§7 R-7). Replaying the same stream twice therefore inserts nothing the second time and
 * writes the same projection values — **O-31**, and structurally rather than by a guard.
 *
 * ⚠️ **`inserted: false` is NOT an error here, and that is the one place replay differs from
 * finalisation.** `finaliseSale` throws on it (O-27) because I-4 has already established the
 * transaction does not exist, so a conflict there means two writers raced. A replay's whole purpose
 * is to be runnable twice.
 */
export async function replayEvents(
  target: Db,
  companyId: string,
  events: readonly JournalEventRow[],
): Promise<ReplayResult> {
  // Outside the transaction, deliberately: see `prepare`.
  const prepared = prepare(companyId, events);

  return target.transaction(async (raw) => {
    // The same runtime guard the repository wraps itself with (U-1). Replay writes a great deal more
    // than a finalisation does, and it must be as incapable of an `UPDATE` against a journal table.
    const tx = appendOnly(raw);

    await assertMasterData(tx, companyId, events, prepared);
    // F-2. Needs `tx`, so it cannot live in `prepare` with the other refusals: the in-stream half is
    // pure, but "already in the target" is a read. Still before pass 1 writes anything.
    await assertCorrectionsResolve(tx, prepared);

    // -- PASS 1. Every event, in retrieval order (§7 R-1). -----------------------------------
    let eventsAppended = 0;
    let eventsAlreadyPresent = 0;
    for (const event of events) {
      const result = await append(tx, {
        eventId: event.event_id as EventId,
        companyId: event.company_id,
        locationId: event.location_id,
        cashRegisterId: event.cash_register_id,
        employeeId: event.employee_id,
        eventType: event.event_type,
        occurredAt: event.occurred_at,
        // VERBATIM (§7 R-3): the validator's output is read, never written. `recorded_at` is not
        // passed and cannot be — `repository.ts` refuses to let a caller supply it.
        payload: event.payload,
        schemaVersion: event.schema_version,
        saftEventType: event.saft_event_type,
        saftPredefinedBasicId: event.saft_predefined_basic_id,
      });
      if (result.inserted) eventsAppended += 1;
      else eventsAlreadyPresent += 1;
    }

    // -- PASS 2. The transactions, in numeric `nr` order (§7 R-1). ---------------------------
    const transactions: ReplayedTransaction[] = [];
    let projectionStatements = 0;

    for (const { event, payload } of prepared) {
      // §7 R-5. Re-rendered from the payload, and held to the document that was ISSUED.
      const rendered = render(receiptSourceFromPayload(payload));
      if (
        rendered.rendererVersion !== payload.receiptRendererVersion ||
        rendered.digest !== payload.receiptDigest ||
        RENDERER_VERSION !== payload.receiptRendererVersion
      ) {
        throw new ReplayReceiptMismatchError(
          payload.transactionId,
          {
            rendererVersion: payload.receiptRendererVersion,
            digest: payload.receiptDigest,
          },
          { rendererVersion: rendered.rendererVersion, digest: rendered.digest },
        );
      }

      const cashRegisterId = event.cash_register_id;
      if (cashRegisterId === null) {
        throw new ReplayError(
          'transaction-event-without-register',
          `event ${event.event_id} bears a transaction but names no cash register. ` +
            '`journal_transaction.cash_register_id` is NOT NULL and the chain is per register.',
        );
      }

      const transactionAppend = await appendTransaction(tx, {
        id: payload.transactionId,
        eventId: event.event_id as EventId,
        companyId,
        cashRegisterId,
        // *** READ FROM THE PAYLOAD. NEVER RE-ALLOCATED (§2, O-18). ***
        nr: payload.nr as ConsecutiveNumber,
        transId: payload.transId as TransId,
        transType: payload.transType,
        transDate: payload.transDate,
        transTime: payload.transTime,
        empId: payload.empId,
        transAmntInMinor: BigInt(payload.transAmntInMinor),
        transAmntExMinor: BigInt(payload.transAmntExMinor),
        currency: payload.currency as CurrencyCode,
        amntTp: payload.amntTp,
        signature: payload.signature,
        previousSignature: payload.previousSignature,
        // VERBATIM (P-D8). Replay does not re-format and does not re-sign: `canonical.ts` is not
        // imported here at all, so there is no path by which a replay could change what was signed.
        signedMessage: payload.signedMessage,
        signingKeyId: payload.signingKeyId,
        chainSegmentId: payload.chainSegmentId,
        // THE THREE STAMPS (see the module head). Not in payload v1; not in a projection, in the
        // signed message, or on the receipt.
        finalisedAt: event.occurred_at,
        startedAt: null,
        voidTransaction: payload.voidTransaction,
        trainingId: payload.trainingId,
        saftPredefinedBasicId: null,
        receiptDigest: payload.receiptDigest,
        receiptRendererVersion: payload.receiptRendererVersion,
        correctsTransactionId: payload.correctsTransactionId ?? null,
        correctionKind: (payload.correctionKind ?? null) as CorrectionKind | null,
      });

      // ⚠️ The lines, tenders and receipt are appended EVEN WHEN the header was already present.
      // Skipping them on `inserted: false` would make a second replay pass by doing nothing, and
      // O-31's claim is that the appends themselves no-op — which is only observable if they run.
      for (const line of payload.lines) {
        await appendTransactionLine(tx, {
          // A FRESH uuid, deliberately (D-21, §3.4). The conflict target is the business key
          // `(transaction_id, nr)`, so a replay minting new row ids still no-ops instead of
          // duplicating the line — and AC-2's "no server-generated id is load-bearing" is only true
          // if replay actually exercises that.
          id: randomUUID(),
          transactionId: payload.transactionId,
          nr: line.nr,
          lineId: line.lineId,
          lineType: line.lineType,
          lineAmntInMinor: BigInt(line.lineAmntInMinor),
          lineAmntExMinor: BigInt(line.lineAmntExMinor),
          amntTp: line.amntTp,
          artId: line.artId ?? null,
          description: line.description ?? null,
          qnt: line.qnt ?? null,
          taxRule: line.taxRule,
          // `0010` (U-K6), from the payload exactly as finalisation wrote them. NULL for a v1 line.
          artGroupId: ('artGroupId' in line ? line.artGroupId : undefined) ?? null,
          ppu: ('ppu' in line ? line.ppu : undefined) ?? null,
        });
      }

      for (const tender of payload.payments) {
        // **O-7.** Fresh ids again, and this is the exact row D-21 exists for: before `0002` §2 the
        // only conflict target was `id`, so a replay inserted a SECOND tender row and
        // `proj_tender_totals` reported 100,00 cash against a 50,00 sale.
        await appendTransactionPayment(tx, {
          id: randomUUID(),
          transactionId: payload.transactionId,
          nr: tender.nr,
          paymentType: tender.paymentType as PaymentType,
          saftPredefinedBasicId: tender.saftPredefinedBasicId ?? null,
          amountMinor: BigInt(tender.amountMinor),
          empId: tender.empId,
          curCode: tender.curCode ?? null,
          exchRt: tender.exchRt ?? null,
          digitalPaymentRef: tender.digitalPaymentRef ?? null,
        });
      }

      await appendRenderedReceipt(tx, {
        id: randomUUID(),
        transactionId: payload.transactionId,
        rendered,
      });

      // -- 7. Project. THE SAME FUNCTION finalisation calls, with the same argument (§7 R-7). ---
      projectionStatements += await projectTransaction(
        tx,
        projectionSubjectFromPayload(payload, { companyId, cashRegisterId }),
      );

      transactions.push({
        transactionId: payload.transactionId,
        eventId: event.event_id,
        transId: payload.transId,
        nr: payload.nr,
        cashRegisterId,
        inserted: transactionAppend.inserted,
      });
    }

    const counterNextValue = await upsertCounter(tx, companyId, prepared);

    return {
      companyId,
      eventsRead: events.length,
      eventsAppended,
      eventsAlreadyPresent,
      transactions,
      counterNextValue,
      projectionStatements,
    } satisfies ReplayResult;
  });
}

/**
 * Read one company's stream from `source` and replay it into `target`.
 *
 * The convenience over {@link replayEvents}, and the shape AC-2 exercises: `target` is an **empty
 * store** with the master data provisioned identically (§7 R-6). `source` and `target` may be the
 * same `Db` — that is the second-replay case, and it must change nothing (**O-31**).
 */
export async function replayCompany(
  source: Db,
  target: Db,
  companyId: string,
): Promise<ReplayResult> {
  return replayEvents(target, companyId, await readReplayStream(source, companyId));
}
