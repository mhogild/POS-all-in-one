/**
 * The journal repository — PLAN.md §6 U-1, SPEC AC-1, C-01, C-02.
 *
 * *** THE CONTRACT THIS FILE IS UNDER (PLAN.md §6 U-1): it exposes `append(tx, event)` and READ
 * FUNCTIONS ONLY. No `update*`, no `delete*`, at any visibility — not private, not "internal", not
 * a helper. *** If a later unit believes it needs a mutating path here, that is an escalation to
 * the tech-lead, not an edit to this file.
 *
 * Written to PLAN.md §2 P-D9: PLAIN SQL, no ORM and no query builder, in one narrow module. Rows
 * come back in the database's own snake_case rather than through a mapping layer, because a
 * mapping layer is a second place for a column name to be wrong.
 *
 * Every function here takes a `Db` (PLAN.md §4.5) and immediately wraps it with `appendOnly()`, so
 * the repository's own statements are checked by the same runtime guard that protects callers. A
 * mutating statement introduced into this file by a later edit fails on the first test that runs
 * it, rather than at a code review that might not happen.
 *
 * WRITE FUNCTIONS AND IDEMPOTENT REPLAY (AC-2). `docs/CONTRACT.md` §3.4 is explicit that
 * `journal_transaction.event_id`'s UNIQUE constraint is *necessary but not sufficient*: without an
 * `ON CONFLICT … DO NOTHING` clause a second replay does not quietly no-op, it raises a unique
 * violation and aborts the enclosing transaction. That clause is therefore written HERE, on every
 * append, rather than left as an obligation on U-4 to remember at each call site. Each append
 * reports `{ inserted }` so a caller can tell an append from a replayed duplicate.
 */
import type {
  AmountType,
  ConsecutiveNumber,
  CorrectionKind,
  CurrencyCode,
  EventId,
  EventType,
  MinorUnits,
  PaymentType,
  TransId,
} from '../contract/types';
import type { Db } from '../db/port';
import { appendOnly } from './append-only';
import type { NrText } from '../drawer/types';
import { compareNr as renderCompareNr } from '../receipt/render';

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

/**
 * `inserted: false` means the row was already present under the same conflict key — a replay, not
 * an error. AC-2 requires replaying the same stream twice to produce no duplicate rows, and this
 * is how a caller observes that it did not.
 */
export interface AppendResult {
  readonly inserted: boolean;
}

// ---------------------------------------------------------------------------
// journal_event
// ---------------------------------------------------------------------------

/**
 * An event as the CLIENT minted it. `eventId` is a client-generated UUID v7 and is THE DEDUP KEY
 * (`docs/CONTRACT.md` §2); no server-side autoincrement is load-bearing here.
 *
 * `recorded_at` is deliberately absent — it is the server's own receipt stamp and defaults to
 * `now()`. Letting a caller supply it would let a replay rewrite when we received something.
 */
export interface JournalEventInput {
  readonly eventId: EventId;
  readonly companyId: string;
  readonly locationId?: string | null;
  readonly cashRegisterId?: string | null;
  readonly employeeId?: string | null;
  readonly eventType: EventType;
  /** A UTC instant, and the truth (`docs/CONTRACT.md` §3.3). */
  readonly occurredAt: Date;
  /** Serialised to `jsonb`. Any JSON-serialisable value. */
  readonly payload: unknown;
  readonly schemaVersion: number;
  /** `predefinedBasicID` on a `basicType` 13 row. Unpopulated until U-6 owns the mapping. */
  readonly saftPredefinedBasicId?: string | null;
  /**
   * SAF-T `eventType` — a free `IdentificationString36`, NOT a 13xxx code. REQUIRED since contract
   * 1.11.0 (item 16 S-U-6, F-9): the column is `NOT NULL`, and the type mirrors it so a writer that
   * omits it fails `tsc` before it fails `23502`.
   */
  readonly saftEventType: string;
}

/** A `journal_event` row, in the database's own column names. */
export interface JournalEventRow {
  readonly event_id: string;
  readonly company_id: string;
  readonly location_id: string | null;
  readonly cash_register_id: string | null;
  readonly employee_id: string | null;
  readonly event_type: EventType;
  readonly occurred_at: Date;
  readonly recorded_at: Date;
  readonly payload: unknown;
  readonly schema_version: number;
  readonly saft_predefined_basic_id: string | null;
  /** `NOT NULL` since contract 1.11.0 (item 16 S-U-6, F-9). */
  readonly saft_event_type: string;
}

const EVENT_COLUMNS = `event_id, company_id, location_id, cash_register_id, employee_id,
       event_type, occurred_at, recorded_at, payload, schema_version,
       saft_predefined_basic_id, saft_event_type`;

/**
 * Append one event to the journal. THE write function of PLAN.md §6 U-1's contract.
 *
 * Takes the caller's transaction, never opens its own — the same rule `NumberAllocator.allocate`
 * is under (P-D6). A rolled-back finalisation must leave no event behind.
 */
export async function append(tx: Db, event: JournalEventInput): Promise<AppendResult> {
  const db = appendOnly(tx);
  const rows = await db.query<{ event_id: string }>(
    `INSERT INTO journal_event
         (event_id, company_id, location_id, cash_register_id, employee_id,
          event_type, occurred_at, payload, schema_version,
          saft_predefined_basic_id, saft_event_type)
     VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8::jsonb, $9, $10, $11)
     ON CONFLICT (event_id) DO NOTHING
     RETURNING event_id`,
    [
      event.eventId,
      event.companyId,
      event.locationId ?? null,
      event.cashRegisterId ?? null,
      event.employeeId ?? null,
      event.eventType,
      // ISO-8601 UTC with an explicit cast rather than a `Date` parameter: the two drivers do not
      // have to agree on how they serialise a `Date`, and `occurred_at` is the truth (§3.3).
      event.occurredAt.toISOString(),
      JSON.stringify(event.payload ?? null),
      event.schemaVersion,
      event.saftPredefinedBasicId ?? null,
      event.saftEventType,
    ],
  );
  return { inserted: rows.length > 0 };
}

export async function readEventById(db: Db, eventId: EventId): Promise<JournalEventRow | undefined> {
  const rows = await appendOnly(db).query<JournalEventRow>(
    `SELECT ${EVENT_COLUMNS} FROM journal_event WHERE event_id = $1`,
    [eventId],
  );
  return rows[0];
}

/**
 * The whole event stream of one company, in a STABLE, TOTAL order.
 *
 * ⚠️ Read `docs/CONTRACT.md` §3.3 before assuming what this order means. The contract's rule is
 * that nothing orders by TIMESTAMP: `trans_date`/`trans_time` are a Europe/Copenhagen *rendering*
 * and the October DST fallback makes two instants an hour apart render identically. That rule is
 * about the local rendering and about the signature chain, whose only orderings are the chain
 * itself and `nr`.
 *
 * `occurred_at` is a different thing: a `timestamptz`, an unambiguous UTC instant. Ordering by it,
 * with `event_id` as the tie-break, gives a *retrieval* order that is **total and stable** — the
 * same rows come back in the same sequence every time. **That is all this function claims.**
 *
 * ⚠️ WHAT IT DOES NOT CLAIM, said plainly because an earlier version of this comment overreached
 * and asserted this was "what AC-2's byte-identical projections needs". Stability is not
 * sufficiency. `occurred_at` is **client-minted, on an offline-capable terminal** (C3), and this
 * schema carries a `system.clock_adjusted` event type precisely because clock skew is expected —
 * so **replay order need not equal recording order**, and an incremental build and a replay could
 * legitimately order two events differently while both are perfectly stable. The tests in this
 * unit prove replay-twice determinism only. They do **not** prove the incremental-versus-replay
 * half of AC-2, and nothing in U-1 does.
 *
 * ---------------------------------------------------------------------------
 *  ✅ DECIDED BY U-4c (`U4-BRIEF.md` §7 R-1, adopted as D-93). THE QUERY DOES NOT CHANGE.
 * ---------------------------------------------------------------------------
 *
 * The paragraph above asked U-4 to settle this and said that if U-4 needed a different order it
 * should **change this function rather than reorder in memory**. U-4c settled it, and the answer is
 * that this function is right as written — because **replay needs two orders, not one**, and only
 * one of them is a retrieval order:
 *
 *  * **Pass 1 — the STREAM.** `src/core/replay.ts` appends every event in exactly the order this
 *    function returns. That is sufficient here and needs nothing stronger: `journal_event` has no
 *    foreign key to another event, so an event is self-contained and a total, stable retrieval order
 *    is the whole requirement. This is also the only pass that sees the events bearing no
 *    transaction (`sale.started`, `system.clock_adjusted`, `report.*`).
 *  * **Pass 2 — the RECORD.** The transaction-bearing events are then materialised in **numeric `nr`
 *    order, read from the payload** — not from this query, and not from any timestamp.
 *
 * So the incremental-versus-replay half of AC-2 is not answered by making this order mean more than
 * it does. It is answered by the projections being **commutative aggregates recomputed per key**
 * (§7 R-7): their content does not depend on the order the rows arrived in, which is why a clock-skew
 * stream (D-22's scenario: T1 buffers events stamped earlier than T2's and finalises later) gives
 * byte-identical projections either way. `offline-skew-incremental-equals-replay` in
 * `tests/acceptance/replay.test.ts` proves that by execution rather than by this argument.
 *
 * ⚠️ **`nr` is not a second time ordering**, which is why choosing it does not contradict §3.3's
 * "nothing orders by timestamp". It is the statutory series (AC-5), gap-free per CVR, and because
 * every finalisation under one CVR serialises on the counter row lock (§7.6) it guarantees an
 * **original precedes its correction** even when the correction's clock ran backwards.
 *
 * ⚠️ **A server-assigned recording sequence is still the defensible alternative**, and it is not
 * needed for 2b. If a later item adds one, it belongs here — as an added column and an added
 * ordering key — and pass 2 still sorts on `nr`.
 */
export async function readEventsForReplay(db: Db, companyId: string): Promise<JournalEventRow[]> {
  return appendOnly(db).query<JournalEventRow>(
    `SELECT ${EVENT_COLUMNS} FROM journal_event
      WHERE company_id = $1
      ORDER BY occurred_at ASC, event_id ASC`,
    [companyId],
  );
}

// ---------------------------------------------------------------------------
// journal_transaction
// ---------------------------------------------------------------------------

/**
 * A finalised transaction and its whole signature trail.
 *
 * `id` is supplied by the caller and not generated here: a server-minted random id would differ
 * between a first run and a replay, and AC-2 forbids that. Settled by `docs/CONTRACT.md` §7.8
 * (U-4b, contract 1.4.0): **`journal_transaction.id` is the event id** — deterministic, so a replay
 * writes the same key.
 *
 * Amounts are `MinorUnits` — `bigint`, unsigned MAGNITUDES. The sign lives on `amntTp` (P-D7), and
 * the authority applies `abs()` to the published amount before applying that sign, so a leading
 * `-` is silently swallowed downstream. The schema's `CHECK (… >= 0)` is one half of that guard;
 * `docs/CONTRACT.md` §7.1 puts the other half on U-4, at the application boundary.
 */
export interface JournalTransactionInput {
  readonly id: string;
  /** Provenance link to the event that produced this row, and the replay conflict key (§3.4). */
  readonly eventId: EventId;
  readonly companyId: string;
  readonly cashRegisterId: string;
  /** SERVER-minted at finalisation. On replay it is READ FROM THE EVENT, never re-allocated. */
  readonly nr: ConsecutiveNumber;
  readonly transId: TransId;
  readonly transType: string;
  /** `YYYY-MM-DD`, Europe/Copenhagen. A string, never a `Date`. */
  readonly transDate: string;
  /** `hh:mm:ss`, Europe/Copenhagen. Whole seconds — a fraction is refused by the schema. */
  readonly transTime: string;
  readonly empId: string;
  readonly transAmntInMinor: MinorUnits;
  readonly transAmntExMinor: MinorUnits;
  readonly currency: CurrencyCode;
  readonly amntTp: AmountType;
  readonly signature: string;
  /** The previous signature for the same register. The literal `0` at a chain head (AC-6). */
  readonly previousSignature: string;
  /** Persisted VERBATIM (P-D8) so the signature stays re-verifiable without our formatter. */
  readonly signedMessage: string;
  readonly signingKeyId: string;
  readonly chainSegmentId: string;
  readonly finalisedAt: Date;
  /**
   * SAF-T `voidTransaction` — a mandatory `Flag`, `M 1..1` (`docs/SAFT-SUFFICIENCY.md` row 31).
   *
   * ⚠️ REQUIRED, AND NEVER DEFAULTED HERE (N-1). This used to be optional with `?? false` in the
   * write path, so omitting it journaled a voided transaction as a real sale — signed, exported and
   * counted as revenue — with no error. The schema's `DEFAULT false` (from `0001`) still exists for
   * direct-SQL writers; this function no longer relies on it, and never lets it speak for a caller.
   */
  readonly voidTransaction: boolean;
  /**
   * SAF-T `trainingID` — a mandatory `Flag` (`xsd:boolean`), `M 1..1`.
   *
   * ⚠️ `boolean`, not `string | null`, since migration `0002` §6 (U-6 F-2). `text` made "unknown"
   * indistinguishable from "not training", which is precisely the distinction J-17 requires, and a
   * NULL cannot render a `1..1` element at all.
   *
   * ⚠️ REQUIRED, AND NEVER DEFAULTED (N-1, D-91 #12, R-5). The column is `NOT NULL` with no
   * `DEFAULT`, so the claim "this was not a training transaction" is the caller's to make. This
   * property used to be optional and the write path supplied `false` itself — which is the schema
   * default D-91 #12 rejected, moved one layer up. The scenario it allowed: U-4 renders with
   * `trainingId: true`, omits it on append, and a training sale is journaled as revenue. A missing or
   * non-boolean value now throws before anything is written, exactly as `render` does.
   */
  readonly trainingId: boolean;
  /**
   * `predefinedBasicID` on the `basicType` 11 `basics` row that `transType` POINTS AT — the domain
   * holding 11009 Correction and 11013 Return products. NOT a value `transType` itself carries;
   * see `docs/SAFT-SUFFICIENCY.md` §1. Added by migration `0002` §4 (U-6 F-1). Unpopulated until
   * U-4 / item 16 own the mapping, exactly like its two siblings.
   */
  readonly saftPredefinedBasicId?: string | null;
  /**
   * SHA-256 (lowercase hex) of the deterministic receipt render (P-D5).
   *
   * ⚠️ SUPPLY IT AT APPEND TIME. U-5 cannot write it later: that would be an `UPDATE` of a journal
   * row, which AC-1 forbids and the guard refuses. The receipt is a deterministic pure function of
   * SIGNED transaction data, so it is rendered inside finalisation, between `sign` and `append`.
   * The schema comment used to read "Nullable: U-5 writes it"; that was corrected upstream on
   * 2026-09-03 (D-14), along with CONTRACT §7.4's finalisation ordering, which now carries the
   * render step. Nullable only for rows written before U-5 lands.
   */
  readonly receiptDigest?: string | null;
  /**
   * The `RENDERER_VERSION` the digest above belongs to (D-76, migration `0002` §8).
   *
   * ⚠️ SUPPLY IT WITH THE DIGEST OR WITH NEITHER. The schema enforces
   * `(receipt_digest IS NULL) = (receipt_renderer_version IS NULL)`. Without it,
   * `verifyStoredReceipt` compares a v2 rendering's bytes against a v1 digest and reports a
   * genuine document as tampered the moment `RENDERER_VERSION` is bumped.
   */
  readonly receiptRendererVersion?: string | null;
  /** C-05, a PRODUCT decision. Never describable as a compliance requirement (§7.3). */
  readonly correctsTransactionId?: string | null;
  readonly correctionKind?: CorrectionKind | null;
  readonly startedAt?: Date | null;
}

export interface JournalTransactionRow {
  readonly id: string;
  readonly event_id: string;
  readonly company_id: string;
  readonly cash_register_id: string;
  readonly nr: string;
  readonly trans_id: string;
  readonly trans_type: string;
  readonly trans_date: string;
  readonly trans_time: string;
  readonly emp_id: string;
  readonly trans_amnt_in_minor: bigint;
  readonly trans_amnt_ex_minor: bigint;
  readonly currency: string;
  readonly amnt_tp: AmountType;
  readonly void_transaction: boolean;
  /** `boolean NOT NULL` since migration `0002` §6 — SAF-T `trainingID` is a mandatory Flag. */
  readonly training_id: boolean;
  readonly signature: string;
  readonly previous_signature: string;
  readonly signed_message: string;
  readonly signing_key_id: string;
  readonly chain_segment_id: string;
  readonly receipt_digest: string | null;
  /** The `RENDERER_VERSION` `receipt_digest` belongs to. Added by `0002` §8; nullable with it. */
  readonly receipt_renderer_version: string | null;
  /** `predefinedBasicID` for the `basicType` 11 row `trans_type` points at. Added by `0002` §4. */
  readonly saft_predefined_basic_id: string | null;
  readonly corrects_transaction_id: string | null;
  readonly correction_kind: CorrectionKind | null;
  readonly started_at: Date | null;
  readonly finalised_at: Date;
}

const TRANSACTION_COLUMNS = `id, event_id, company_id, cash_register_id, nr, trans_id, trans_type,
       trans_date, trans_time, emp_id, trans_amnt_in_minor, trans_amnt_ex_minor,
       currency, amnt_tp, void_transaction, training_id, signature, previous_signature,
       signed_message, signing_key_id, chain_segment_id, receipt_digest,
       receipt_renderer_version, saft_predefined_basic_id,
       corrects_transaction_id, correction_kind, started_at, finalised_at`;

/**
 * A mandatory SAF-T `Flag` as the caller stated it: `true` or `false`, and nothing else (N-1).
 *
 * ⚠️ NOT COERCED AND NOT DEFAULTED. `undefined`, `null`, `'false'`, `0` and `1` all throw. Postgres
 * would happily cast `'false'` or `'t'` into a `boolean` column, and `?? false` would turn an
 * omission into "not training" / "not void" — a claim about a five-year statutory record made by
 * the write path on the caller's behalf. Mirrors `flag()` in `src/receipt/render.ts`.
 */
function statutoryFlag(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw new Error(
      `appendTransaction: ${field} must be a boolean, got ${value === null ? 'null' : typeof value}`,
    );
  }
  return value;
}

/**
 * Append a finalised transaction.
 *
 * The conflict key is `event_id`, not `id`: `docs/CONTRACT.md` §3.4 makes that column the unit of
 * idempotent replay, and it is what a second replay of the same stream collides on.
 */
export async function appendTransaction(
  tx: Db,
  transaction: JournalTransactionInput,
): Promise<AppendResult> {
  // Checked before the database is touched, so a refused append writes nothing (N-1).
  const voidTransaction = statutoryFlag(transaction.voidTransaction, 'voidTransaction');
  const trainingId = statutoryFlag(transaction.trainingId, 'trainingId');
  const db = appendOnly(tx);
  const rows = await db.query<{ id: string }>(
    `INSERT INTO journal_transaction
         (id, event_id, company_id, cash_register_id, nr, trans_id, trans_type,
          trans_date, trans_time, emp_id, trans_amnt_in_minor, trans_amnt_ex_minor,
          currency, amnt_tp, void_transaction, training_id, signature, previous_signature,
          signed_message, signing_key_id, chain_segment_id, receipt_digest,
          receipt_renderer_version, saft_predefined_basic_id,
          corrects_transaction_id, correction_kind, started_at, finalised_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9::time, $10, $11, $12, $13, $14, $15, $16,
             $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27::timestamptz, $28::timestamptz)
     ON CONFLICT (event_id) DO NOTHING
     RETURNING id`,
    [
      transaction.id,
      transaction.eventId,
      transaction.companyId,
      transaction.cashRegisterId,
      transaction.nr,
      transaction.transId,
      transaction.transType,
      transaction.transDate,
      transaction.transTime,
      transaction.empId,
      transaction.transAmntInMinor,
      transaction.transAmntExMinor,
      transaction.currency,
      transaction.amntTp,
      // Both as the caller stated them, validated above. No `?? false`: see `statutoryFlag`.
      voidTransaction,
      trainingId,
      transaction.signature,
      transaction.previousSignature,
      transaction.signedMessage,
      transaction.signingKeyId,
      transaction.chainSegmentId,
      transaction.receiptDigest ?? null,
      transaction.receiptRendererVersion ?? null,
      transaction.saftPredefinedBasicId ?? null,
      transaction.correctsTransactionId ?? null,
      transaction.correctionKind ?? null,
      // ISO-8601 UTC with an explicit cast, for the same reason as `occurred_at` above.
      transaction.startedAt?.toISOString() ?? null,
      transaction.finalisedAt.toISOString(),
    ],
  );
  return { inserted: rows.length > 0 };
}

export async function readTransactionById(
  db: Db,
  id: string,
): Promise<JournalTransactionRow | undefined> {
  const rows = await appendOnly(db).query<JournalTransactionRow>(
    `SELECT ${TRANSACTION_COLUMNS} FROM journal_transaction WHERE id = $1`,
    [id],
  );
  return rows[0];
}

/** The provenance lookup §3.4 exists for: which transaction did this event produce? */
export async function readTransactionByEventId(
  db: Db,
  eventId: EventId,
): Promise<JournalTransactionRow | undefined> {
  const rows = await appendOnly(db).query<JournalTransactionRow>(
    `SELECT ${TRANSACTION_COLUMNS} FROM journal_transaction WHERE event_id = $1`,
    [eventId],
  );
  return rows[0];
}

/**
 * The one ordering for every `nr` column: NUMERIC, and independent of the database collation
 * (D-91, D-92).
 *
 * Shorter first, then byte order. That equals numeric order exactly because migration `0002` §9
 * CHECKs every `nr` on `journal_transaction`, `transaction_line` and `transaction_payment` against
 * `^[1-9][0-9]*$`: ASCII digits, no leading zero. `COLLATE "C"` makes the tiebreak between
 * equal-length values a byte comparison on every database. Under `UNIQUE` no two rows in one scope
 * share an `nr`, so the order is total and needs no further key.
 *
 * NOT `nr::bigint`: a legal 20–36-digit `nr` overflows `bigint` and the read would throw.
 *
 * `src/receipt/render.ts` `compareNr` is the same rule in TypeScript, so a receipt rendered from
 * these rows and one rendered from the value object cannot order differently.
 */
const ORDER_BY_NR = 'ORDER BY char_length(nr) ASC, nr COLLATE "C" ASC';

/**
 * "Highest `nr`" ordering, for `ORDER BY ${NR_DESC} LIMIT 1` (item 7, D-654). The same numeric rule as
 * `ORDER_BY_NR`, descending. Never `nr::bigint`, never a plain text order.
 */
export const NR_DESC = 'char_length(nr) DESC, nr COLLATE "C" DESC';

const COLUMN = /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/;

/**
 * The SQL predicate for a period over `nr` (item 7, D-654): `fromExclusive < nr <= through`.
 *
 * `(char_length(col), col COLLATE "C") > / <= (char_length($n::text), $n::text COLLATE "C")` -
 * shorter first, then byte order, which is numeric order because every `nr` is CHECKed against
 * `^[1-9][0-9]*$`. Each bound is a 1-based parameter index, cast `::text` (D-757); a `null` bound is
 * omitted, and with both null the result is `TRUE`. `column` is an identifier or `alias.identifier`
 * and is refused otherwise, so a caller cannot inject SQL through it. NOT `::bigint`: a legal
 * 20-36 digit `nr` overflows it. Proven on 19/20/36-digit values in S-R1 and `tests/journal/nr-range.test.ts`.
 */
export function nrRangeSql(
  column: string,
  bounds: { fromExclusiveParam: number | null; throughParam: number | null },
): string {
  if (!COLUMN.test(column)) throw new Error(`nrRangeSql: ${JSON.stringify(column)} is not a column name`);
  const term = (op: '>' | '<=', param: number): string => {
    if (!Number.isInteger(param) || param < 1) throw new Error(`nrRangeSql: bad parameter index ${param}`);
    return `(char_length(${column}), ${column} COLLATE "C") ${op} (char_length($${param}::text), $${param}::text COLLATE "C")`;
  };
  const parts: string[] = [];
  if (bounds.fromExclusiveParam !== null) parts.push(term('>', bounds.fromExclusiveParam));
  if (bounds.throughParam !== null) parts.push(term('<=', bounds.throughParam));
  return parts.length === 0 ? 'TRUE' : parts.length === 1 ? parts[0]! : `(${parts.join(' AND ')})`;
}

/** TypeScript twin of the predicate: `src/receipt/render.ts`'s rule (shorter first, then code-point order). */
export function compareNr(a: NrText, b: NrText): -1 | 0 | 1 {
  return Math.sign(renderCompareNr(a, b)) as -1 | 0 | 1;
}

/**
 * A company's transactions, in numeric `nr` order.
 *
 * `nr` is one of the contract's two legitimate orderings (§3.3) and is gap-free per CVR (AC-5).
 * It is `text` because SAF-T types it as `IdentificationString36`. This docstring used to say the
 * text sort (`'10'` before `'9'`) was deliberate. It was the defect D-91 names, and the ordering is
 * now numeric: see `ORDER_BY_NR`.
 */
export async function readTransactionsByNr(
  db: Db,
  companyId: string,
): Promise<JournalTransactionRow[]> {
  return appendOnly(db).query<JournalTransactionRow>(
    `SELECT ${TRANSACTION_COLUMNS} FROM journal_transaction
      WHERE company_id = $1
      ${ORDER_BY_NR}`,
    [companyId],
  );
}

// ---------------------------------------------------------------------------
// transaction_line
// ---------------------------------------------------------------------------

export interface TransactionLineInput {
  readonly id: string;
  readonly transactionId: string;
  /** The line's sequence within the transaction — SAF-T `ctLine` `nr`. The conflict key. */
  readonly nr: string;
  readonly lineId: string;
  readonly lineType: string;
  readonly lineAmntInMinor: MinorUnits;
  readonly lineAmntExMinor: MinorUnits;
  readonly amntTp: AmountType;
  readonly artId?: string | null;
  /**
   * What was sold, in words — "Kaffe, stor", not "ART-100" (D-44/D-53, migration `0002` §3).
   *
   * **R-03 requires the nature of the goods**, and **J-02 states the journal is a superset of the
   * receipt, never a subset.** Without this column a receipt rebuilt from the journal could only
   * print `art_id`, and the description was recoverable solely from the unpinned
   * `journal_event.payload` jsonb.
   *
   * Nullable, and the fallback is a **documented compliance position**, not a silent default: a
   * NULL description means `art_id` stands as R-03's *summary* statement of the nature of the
   * goods (`docs/CONTRACT.md` §3.6). `lineId` is not a third fallback.
   */
  readonly description?: string | null;
  /** SAF-T `Amount6decimals`. A STRING, never a number — `numeric` must not become a float. */
  readonly qnt?: string | null;
  /** THE RULE AS APPLIED, ON THE LINE (AC-3, C7, R-10). Serialised to `jsonb`. */
  readonly taxRule: unknown;
  /**
   * SAF-T `ctLine/artGroupID` (migration `0011`, item 4 U-K6, D-161): a POINTER to a `basics` row of
   * `basicType` 04 — the category's `art_group_id`, snapshotted when the line was priced. NULL on
   * every line written before `0011` (payload v1) and on an option line.
   */
  readonly artGroupId?: string | null;
  /**
   * SAF-T `ctLine/ppu`, `Amount6decimals` as TEXT (migration `0011`, D-414): the VAT-INCLUSIVE unit
   * price as sold, so `lineAmntIn = ppu × qnt`. A STRING, never a number — `numeric` must not become
   * a float. NULL on every line written before `0011` (payload v1).
   */
  readonly ppu?: string | null;
}

export interface TransactionLineRow {
  readonly id: string;
  readonly transaction_id: string;
  readonly nr: string;
  readonly line_id: string;
  readonly line_type: string;
  readonly line_amnt_in_minor: bigint;
  readonly line_amnt_ex_minor: bigint;
  readonly amnt_tp: AmountType;
  readonly art_id: string | null;
  /** Added by migration `0002` §3. NULL means `art_id` stands as R-03's summary of the goods. */
  readonly description: string | null;
  readonly qnt: string | null;
  readonly tax_rule: unknown;
  /** Added by migration `0011` (D-161). NULL before payload v2, and on an option line. */
  readonly art_group_id: string | null;
  /** Added by migration `0011` (D-414). `numeric(24,6)` read as a STRING. NULL before payload v2. */
  readonly ppu: string | null;
}

const LINE_COLUMNS = `id, transaction_id, nr, line_id, line_type, line_amnt_in_minor,
       line_amnt_ex_minor, amnt_tp, art_id, description, qnt, tax_rule, art_group_id, ppu`;

/**
 * Append one transaction line.
 *
 * The conflict key is the business key `(transaction_id, nr)` rather than `id`, so a replay that
 * mints a fresh `id` still no-ops instead of duplicating the line.
 */
export async function appendTransactionLine(
  tx: Db,
  line: TransactionLineInput,
): Promise<AppendResult> {
  const db = appendOnly(tx);
  const rows = await db.query<{ id: string }>(
    `INSERT INTO transaction_line
         (id, transaction_id, nr, line_id, line_type, line_amnt_in_minor,
          line_amnt_ex_minor, amnt_tp, art_id, description, qnt, tax_rule, art_group_id, ppu)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14)
     ON CONFLICT (transaction_id, nr) DO NOTHING
     RETURNING id`,
    [
      line.id,
      line.transactionId,
      line.nr,
      line.lineId,
      line.lineType,
      line.lineAmntInMinor,
      line.lineAmntExMinor,
      line.amntTp,
      line.artId ?? null,
      line.description ?? null,
      line.qnt ?? null,
      JSON.stringify(line.taxRule ?? null),
      line.artGroupId ?? null,
      line.ppu ?? null,
    ],
  );
  return { inserted: rows.length > 0 };
}

/** One transaction's lines, in numeric `nr` order (D-91) — see `ORDER_BY_NR`. */
export async function readTransactionLines(
  db: Db,
  transactionId: string,
): Promise<TransactionLineRow[]> {
  return appendOnly(db).query<TransactionLineRow>(
    `SELECT ${LINE_COLUMNS} FROM transaction_line WHERE transaction_id = $1 ${ORDER_BY_NR}`,
    [transactionId],
  );
}

// ---------------------------------------------------------------------------
// transaction_payment
// ---------------------------------------------------------------------------

/**
 * One tender against a transaction — the SAF-T `payment` sequence (`docs/CONTRACT.md` §4.3).
 *
 * `paymentType` is a POINTER — the supplier's own `basicID`, free text. It is NOT a `12xxx` code;
 * that value lives on the `basics` row it points at, in `saftPredefinedBasicId`. PLAN.md §4.2 got
 * this wrong and the correction is frozen in the contract.
 *
 * `empId` is per-payment and required by the XSD. It is not inferred from the transaction.
 */
export interface TransactionPaymentInput {
  /**
   * The row's primary key. Caller-minted, because the column has no `DEFAULT`.
   *
   * ✅ It no longer has to be deterministic. The conflict target below is the BUSINESS key
   * `(transaction_id, nr)` — added by migration `0002` §2 (D-21) — so a replay that mints a fresh
   * uuid still no-ops, exactly as `appendTransactionLine` and `appendRenderedReceipt` do.
   *
   * This docstring used to read *"MINT THIS DETERMINISTICALLY … `id` is the ONLY thing a replay can
   * collide on"*, which was true and was the hazard D-21 exists to remove.
   */
  readonly id: string;
  readonly transactionId: string;
  /**
   * The payment's ordinal within the transaction's SAF-T `payment` sequence — `'1'`, `'2'`, … —
   * and THE REPLAY CONFLICT KEY (D-21). Mirrors `transaction_line.nr`.
   *
   * ⚠️ NOT a content key. Two legitimate identical split tenders (25.00 cash twice against one
   * 50.00 sale) must stay two rows; keying on `(payment_type, amount_minor)` would collapse them
   * and under-report the takings.
   */
  readonly nr: string;
  readonly paymentType: PaymentType;
  readonly saftPredefinedBasicId?: string | null;
  readonly amountMinor: MinorUnits;
  readonly empId: string;
  /** `NULL` means the transaction's own currency. */
  readonly curCode?: string | null;
  /** `Amount6decimals`. A STRING, never a number. */
  readonly exchRt?: string | null;
  readonly digitalPaymentRef?: string | null;
}

export interface TransactionPaymentRow {
  readonly id: string;
  readonly transaction_id: string;
  readonly nr: string;
  readonly payment_type: string;
  readonly saft_predefined_basic_id: string | null;
  readonly amount_minor: bigint;
  readonly emp_id: string;
  readonly cur_code: string | null;
  readonly exch_rt: string | null;
  readonly digital_payment_ref: string | null;
}

const PAYMENT_COLUMNS = `id, transaction_id, nr, payment_type, saft_predefined_basic_id,
       amount_minor, emp_id, cur_code, exch_rt, digital_payment_ref`;

/**
 * Append one tender.
 *
 * The conflict key is the business key `(transaction_id, nr)` rather than `id`, so a replay that
 * mints a fresh `id` no-ops instead of duplicating the tender and doubling `proj_tender_totals`
 * (D-21, migration `0002` §2). This matches `appendTransactionLine` exactly.
 */
export async function appendTransactionPayment(
  tx: Db,
  payment: TransactionPaymentInput,
): Promise<AppendResult> {
  const db = appendOnly(tx);
  const rows = await db.query<{ id: string }>(
    `INSERT INTO transaction_payment
         (id, transaction_id, nr, payment_type, saft_predefined_basic_id,
          amount_minor, emp_id, cur_code, exch_rt, digital_payment_ref)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (transaction_id, nr) DO NOTHING
     RETURNING id`,
    [
      payment.id,
      payment.transactionId,
      payment.nr,
      payment.paymentType,
      payment.saftPredefinedBasicId ?? null,
      payment.amountMinor,
      payment.empId,
      payment.curCode ?? null,
      payment.exchRt ?? null,
      payment.digitalPaymentRef ?? null,
    ],
  );
  return { inserted: rows.length > 0 };
}

/**
 * One transaction's tenders, ordered by `nr`.
 *
 * `ORDER BY nr`, not `ORDER BY id` (D-21). `id` is a caller-minted uuid: ordering by it returned
 * the tenders in an order with no business meaning, and a replay that minted different ids returned
 * them in a *different* order. `nr` is the payment's ordinal in the SAF-T `payment` sequence and is
 * the order the tenders were taken in.
 *
 * The sort is NUMERIC (D-91, D-92): see `ORDER_BY_NR`. This docstring used to say the sort was
 * lexical, so tender 10 read back before tender 2.
 */
export async function readTransactionPayments(
  db: Db,
  transactionId: string,
): Promise<TransactionPaymentRow[]> {
  return appendOnly(db).query<TransactionPaymentRow>(
    `SELECT ${PAYMENT_COLUMNS} FROM transaction_payment WHERE transaction_id = $1 ${ORDER_BY_NR}`,
    [transactionId],
  );
}
