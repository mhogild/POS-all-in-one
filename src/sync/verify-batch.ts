/**
 * Sync ingest verification, structural rules only — item 13 build unit **U-O1a**
 * (`.planning/offline-numbering/PLAN.md` § "U-O1a acceptance criteria (D-330)", §7, RA-13, RA-14, RA-15;
 * D-319, D-323/D-324, D-329, D-330).
 *
 * {@link verifySyncBatch} is a **read-only pre-check** a server runs on a till's batch **before**
 * `replayEvents` (`src/core/replay.ts`). It refuses the **whole** batch on the first rule that fails, with a
 * typed code, and writes nothing. It is in-process: no route, no caller, no migration.
 *
 * ===========================================================================
 *  ⚠️ IT DOES NOT VERIFY SIGNATURES (AC-O1a.8)
 * ===========================================================================
 *
 * *** No signature is verified here, and no certificate is trusted or consulted. *** Every check below is
 * about the SHAPE of the chain (which stored signature string a row names as its predecessor) and about
 * `nr`. A till holding any key could sign a forged chain that passes every rule in this file.
 *
 * Signature verification against a **trusted per-register certificate** is build unit **U-O1b**, and it
 * waits on **B-saft-5**: where that trust comes from is an S-1/S-2 question for the human (RA-15). Calling
 * `verifyAgainstCertificate` against the certificate a row carries would not be a trust check — the till
 * chooses that certificate — so this file imports nothing from `src/signing/**` at all, and
 * `walkSegment` is deliberately not called (it verifies against the row's own certificate).
 *
 * ---------------------------------------------------------------------------
 *  THE RULES (D-330), IN THE ORDER THEY ARE CHECKED
 * ---------------------------------------------------------------------------
 *
 *  1. **`SYNC_NR_TAKEN`** (D-330 (4), D-329): an `nr` in the batch is already held on the server, for this
 *     company, by a different transaction. Checked before insert, so the refusal does not depend on which
 *     unique constraint would fire first (the duplicate-`nr` key or the segment key). Checked first because
 *     it is the two-writer fork, the most specific diagnosis when the server has also moved the tip.
 *     **`SYNC_ALREADY_APPLIED`**: **the whole batch is already applied** — every event in it, transaction or
 *     not, is on the server and IDENTICAL there in every stored column the batch row carries — `company_id`,
 *     `location_id`, `cash_register_id`, `employee_id`, `event_type`, `occurred_at`, `payload` (jsonb
 *     equality), `schema_version`, `saft_predefined_basic_id`, `saft_event_type` — except `recorded_at`, the
 *     server's own receipt stamp (replay writes `now()`; no caller may supply it, `repository.ts`) — and every
 *     transaction is held under its own `nr` with an identical `event_id` and signature: a re-send after a lost acknowledgement. Still thrown, so it fails closed; **it is safe to
 *     treat as an acknowledgement**, because nothing in the batch is new or different. Anything short of that
 *     in a batch whose transactions collide — a new transaction, a new or altered non-transaction event, a
 *     transaction whose content differs under the same signature — is `SYNC_NR_TAKEN` (subject: the lowest
 *     colliding `nr`): the till must re-send from the server's tip. Treating a partial overlap as an
 *     acknowledgement would silently drop its new tail; replay's `ON CONFLICT DO NOTHING` would silently keep
 *     the server's version of an altered event.
 *  2. **`SYNC_NOT_ON_TIP`** (D-330 (1), RA-14): per chain segment, the batch's first link does not chain onto
 *     the server's current tip for that segment (or its seed when the server holds none). This covers an
 *     orphan, a split upload sent out of order, and a rewind onto an older signature. Sync is **in order per
 *     register**: an orphan is refused, not held pending (D-330). Also refused under this code, fail-closed:
 *     a segment the server does not know, a segment of another company or another register than the event
 *     names, a server segment whose own chain has no single tip, and **any link onto a segment that is not
 *     the register's single open segment** (`closed_at` set, or the register has zero or several open ones —
 *     the states `finaliseSale` itself refuses; U16).
 *  3. **`SYNC_CHAIN_BROKEN`** (D-330 (1)): within the batch, a link does not chain onto the one before it —
 *     a gap inside the batch, or two batch links claiming the same predecessor (a fork inside the batch —
 *     which is also how the same event sent twice in one batch is refused).
 *     A link that is unreached and names the seed or a server-held signature as its predecessor is a fork
 *     against the server and is reported as `SYNC_NOT_ON_TIP` instead.
 *  4. **`SYNC_NR_NOT_INCREASING`** (D-330 (2), D-319): `nr` does not strictly increase along the chain,
 *     starting from the register's highest `nr` on the server **across all its segments** — so the first link
 *     of a re-seeded segment must still exceed everything the register numbered before.
 *  5. **`SYNC_CORRECTION_BELOW_ORIGINAL`** (D-330 (3), RA-13): a correction's `nr` is at or below its
 *     original's — the original read from the batch or from the server. This is exactly the rule replay
 *     applies (`correction-precedes-its-original`, `replay.ts` `assertCorrectionsResolve`). A correction
 *     above its original but below the server's high-water mark is **accepted** (D-323: a high-water-mark
 *     rule would refuse honest late batches).
 *
 * The chain is followed by signature links, never by array order or timestamp (the idiom of
 * `src/signing/chain.ts`): the batch's order on the wire does not matter, only what each row names as
 * its predecessor.
 *
 * ---------------------------------------------------------------------------
 *  WHAT IT DOES NOT DO
 * ---------------------------------------------------------------------------
 *
 *  - It does not repeat `replayEvents`' own refusals (another company's event, a duplicate `nr` across
 *    registers inside the batch, master data missing, receipt mismatch, a correction whose original is
 *    nowhere). It
 *    runs **before** replay, never **instead of** it. A malformed payload throws the payload validator's own
 *    error (`assertTransactionPayloadV1`), as replay would.
 *  - It is not atomic with the replay that follows: it reads, returns, and `replayEvents` opens its own
 *    transaction. A concurrent writer in between is still refused by the journal's unique constraints, but
 *    under a constraint name rather than one of these codes. **A future caller must run this verification
 *    inside the same database transaction as the replay** (TOCTOU); nothing calls it today.
 *  - It does not apply an already-applied batch idempotently: that is `SYNC_ALREADY_APPLIED`, thrown, and
 *    only when the whole batch is already applied.
 *  - Its refusal carries the cash register id and `nr` only — no employee, amount, line or event content.
 */
import type { Db } from '../db/port';
import { assertTransactionPayloadV1, type TransactionPayloadV1 } from '../core/events';
import { TRANSACTION_BEARING_EVENT_TYPES } from '../core/replay';
import type { JournalEventRow } from '../journal/repository';
import { compareNr } from '../receipt/render';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * A till's upload, as `replayEvents(target, companyId, events)` consumes it. No new wire format: the events
 * are `journal_event` rows exactly as `readEventsForReplay` returns them, and the company is the replay's.
 */
export interface SyncBatch {
  readonly companyId: string;
  readonly events: readonly JournalEventRow[];
}

export type SyncRefusalCode =
  | 'SYNC_NOT_ON_TIP'
  | 'SYNC_CHAIN_BROKEN'
  | 'SYNC_NR_NOT_INCREASING'
  | 'SYNC_CORRECTION_BELOW_ORIGINAL'
  | 'SYNC_NR_TAKEN'
  | 'SYNC_ALREADY_APPLIED';

/**
 * What a refusal names: the register and the `nr` of the batch transaction it refused on. Nothing else, so
 * no personal data can reach a log through it. `cashRegisterId` is `cash_register.id` (a uuid), and is
 * `null` only when the event names no register.
 */
export interface SyncRefusalSubject {
  readonly cashRegisterId: string | null;
  readonly nr: string;
}

/** The whole batch is refused. Thrown, so a caller that forgets to check cannot go on to replay. */
export class SyncBatchRefusedError extends Error {
  constructor(
    readonly code: SyncRefusalCode,
    readonly subject: SyncRefusalSubject,
  ) {
    super(
      `sync: batch refused at register ${subject.cashRegisterId ?? '(none)'} nr ${subject.nr} [${code}]`,
    );
    this.name = 'SyncBatchRefusedError';
  }
}

export interface SyncBatchAccepted {
  readonly kind: 'ok';
  /** Transaction-bearing events checked. */
  readonly transactions: number;
  /** Chain segments the batch extends. */
  readonly segments: number;
}

// ---------------------------------------------------------------------------
// Reading the batch
// ---------------------------------------------------------------------------

interface BatchLink {
  readonly eventId: string;
  readonly cashRegisterId: string | null;
  readonly payload: TransactionPayloadV1;
}

const subjectOf = (link: BatchLink): SyncRefusalSubject => ({
  cashRegisterId: link.cashRegisterId,
  nr: link.payload.nr,
});

const refuse = (code: SyncRefusalCode, link: BatchLink): never => {
  throw new SyncBatchRefusedError(code, subjectOf(link));
};

const byNr = (a: BatchLink, b: BatchLink): number => compareNr(a.payload.nr, b.payload.nr);

function readLinks(events: readonly JournalEventRow[]): BatchLink[] {
  const links: BatchLink[] = [];
  for (const event of events) {
    if (!TRANSACTION_BEARING_EVENT_TYPES.includes(event.event_type)) continue;
    links.push({
      eventId: event.event_id,
      cashRegisterId: event.cash_register_id,
      payload: assertTransactionPayloadV1(event.payload, `event ${event.event_id} payload`),
    });
  }
  return links;
}

// ---------------------------------------------------------------------------
// Reading the server — SELECTs only
// ---------------------------------------------------------------------------

/** Explicit placeholders, starting after `offset` fixed parameters (the `replay.ts` idiom, P-D2). */
const placeholders = (count: number, offset = 0): string =>
  Array.from({ length: count }, (_, i) => `$${String(i + offset + 1)}`).join(', ');

interface SegmentRow {
  readonly id: string;
  readonly company_id: string;
  readonly cash_register_id: string;
  readonly seed_signature: string;
  readonly closed_at: Date | null;
}

/** What the register looks like on the server, across ALL its segments (F-1). */
interface RegisterOnServer {
  /** How many of its segments are open. Exactly one may be extended. */
  readonly openSegments: number;
  /** Its highest `nr` on the server, any segment; `undefined` when it has none. */
  readonly maxNr: string | undefined;
}

interface ServerLinkRow {
  readonly chain_segment_id: string;
  readonly nr: string;
  readonly signature: string;
  readonly previous_signature: string;
}

interface TakenRow {
  readonly nr: string;
  readonly event_id: string;
  readonly signature: string;
}

async function readTakenNrs(db: Db, companyId: string, nrs: readonly string[]): Promise<Map<string, TakenRow>> {
  if (nrs.length === 0) return new Map();
  const rows = await db.query<TakenRow>(
    `SELECT nr, event_id, signature FROM journal_transaction
      WHERE company_id = $1 AND nr IN (${placeholders(nrs.length, 1)})`,
    [companyId, ...nrs],
  );
  return new Map(rows.map((r) => [r.nr, r]));
}

interface EventSameness {
  readonly event_id: string;
  /** The server's row equals the batch's on every stored column but `recorded_at` (see the module head). */
  readonly same: boolean;
}

/**
 * For each batch event already on the server (company-scoped), whether the server's row is identical in
 * content. `payload` is compared as `jsonb` — the form the journal stores (`repository.ts` `append` writes
 * `$n::jsonb` from `JSON.stringify`) — so key order cannot make two equal payloads differ.
 */
async function readEventSameness(
  db: Db,
  companyId: string,
  events: readonly JournalEventRow[],
): Promise<Map<string, boolean>> {
  if (events.length === 0) return new Map();
  const params: unknown[] = [companyId];
  const rows = events.map((e) => {
    const base = params.length;
    params.push(
      e.event_id, e.event_type, JSON.stringify(e.payload ?? null), e.occurred_at, e.cash_register_id,
      e.company_id, e.location_id, e.employee_id, e.schema_version, e.saft_predefined_basic_id, e.saft_event_type,
    );
    const n = (i: number): string => `$${String(base + i)}`;
    return (
      `(${n(1)}::uuid, ${n(2)}::text, ${n(3)}::jsonb, ${n(4)}::timestamptz, ${n(5)}::uuid, ` +
      `${n(6)}::uuid, ${n(7)}::uuid, ${n(8)}::uuid, ${n(9)}::integer, ${n(10)}::text, ${n(11)}::text)`
    );
  });
  const found = await db.query<EventSameness>(
    `SELECT e.event_id,
            (e.event_type::text IS NOT DISTINCT FROM v.event_type
             AND e.payload IS NOT DISTINCT FROM v.payload
             AND e.occurred_at IS NOT DISTINCT FROM v.occurred_at
             AND e.cash_register_id IS NOT DISTINCT FROM v.cash_register_id
             AND e.company_id IS NOT DISTINCT FROM v.company_id
             AND e.location_id IS NOT DISTINCT FROM v.location_id
             AND e.employee_id IS NOT DISTINCT FROM v.employee_id
             AND e.schema_version IS NOT DISTINCT FROM v.schema_version
             AND e.saft_predefined_basic_id IS NOT DISTINCT FROM v.saft_predefined_basic_id
             AND e.saft_event_type IS NOT DISTINCT FROM v.saft_event_type) AS same
       FROM journal_event e
       JOIN (VALUES ${rows.join(', ')}) AS v (event_id, event_type, payload, occurred_at, cash_register_id,
             company_id, location_id, employee_id, schema_version, saft_predefined_basic_id, saft_event_type)
         ON e.event_id = v.event_id
      WHERE e.company_id = $1`,
    params,
  );
  return new Map(found.map((r) => [r.event_id, r.same]));
}

async function readEventIdsPresent(
  db: Db,
  companyId: string,
  eventIds: readonly string[],
): Promise<Set<string>> {
  const unique = [...new Set(eventIds)];
  if (unique.length === 0) return new Set();
  const rows = await db.query<{ event_id: string }>(
    `SELECT event_id FROM journal_event WHERE company_id = $1 AND event_id IN (${placeholders(unique.length, 1)})`,
    [companyId, ...unique],
  );
  return new Set(rows.map((r) => r.event_id));
}

async function readRegisters(
  db: Db,
  companyId: string,
  registerIds: readonly string[],
): Promise<Map<string, RegisterOnServer>> {
  if (registerIds.length === 0) return new Map();
  const ids = placeholders(registerIds.length, 1);
  const open = await db.query<{ cash_register_id: string; n: string }>(
    `SELECT cash_register_id, count(*)::text AS n FROM chain_segment
      WHERE company_id = $1 AND cash_register_id IN (${ids}) AND closed_at IS NULL
      GROUP BY cash_register_id`,
    [companyId, ...registerIds],
  );
  // Numeric max with the SQL reads' own rule (`compareNr`: length, then "C" collation); nr is text.
  const max = await db.query<{ cash_register_id: string; nr: string }>(
    `SELECT DISTINCT ON (cash_register_id) cash_register_id, nr FROM journal_transaction
      WHERE company_id = $1 AND cash_register_id IN (${ids})
      ORDER BY cash_register_id, char_length(nr) DESC, nr COLLATE "C" DESC`,
    [companyId, ...registerIds],
  );
  const out = new Map<string, RegisterOnServer>();
  for (const id of registerIds) {
    out.set(id, {
      openSegments: Number(open.find((r) => r.cash_register_id === id)?.n ?? '0'),
      maxNr: max.find((r) => r.cash_register_id === id)?.nr,
    });
  }
  return out;
}

async function readSegments(db: Db, ids: readonly string[]): Promise<Map<string, SegmentRow>> {
  if (ids.length === 0) return new Map();
  const rows = await db.query<SegmentRow>(
    `SELECT id, company_id, cash_register_id, seed_signature, closed_at
       FROM chain_segment WHERE id IN (${placeholders(ids.length)})`,
    [...ids],
  );
  return new Map(rows.map((r) => [r.id, r]));
}

async function readServerLinks(db: Db, segmentIds: readonly string[]): Promise<ServerLinkRow[]> {
  if (segmentIds.length === 0) return [];
  return db.query<ServerLinkRow>(
    `SELECT chain_segment_id, nr, signature, previous_signature
       FROM journal_transaction WHERE chain_segment_id IN (${placeholders(segmentIds.length)})`,
    [...segmentIds],
  );
}

async function readOriginalNrs(
  db: Db,
  companyId: string,
  ids: readonly string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db.query<{ id: string; nr: string }>(
    `SELECT id, nr FROM journal_transaction WHERE company_id = $1 AND id IN (${placeholders(ids.length, 1)})`,
    [companyId, ...ids],
  );
  return new Map(rows.map((r) => [r.id, r.nr]));
}

// ---------------------------------------------------------------------------
// One segment's chain
// ---------------------------------------------------------------------------

/** The server's tip of one segment: its seed when empty, else the one link nothing points at. */
function serverTip(
  seed: string,
  rows: readonly ServerLinkRow[],
): string | undefined {
  if (rows.length === 0) return seed;
  const claimed = new Set(rows.map((r) => r.previous_signature));
  const tips = rows.filter((r) => !claimed.has(r.signature));
  if (tips.length !== 1) return undefined; // the server's own chain is forked or cyclic: no tip to extend
  return tips[0]!.signature;
}

/**
 * Rules 2–4 for one segment. Throws on the first failure; the links are followed by signature (CHAIN order).
 */
function checkSegment(
  companyId: string,
  segment: SegmentRow | undefined,
  register: RegisterOnServer | undefined,
  serverRows: readonly ServerLinkRow[],
  links: readonly BatchLink[],
): void {
  const sorted = [...links].sort(byNr);
  const first = sorted[0]!;

  // -- Rule 2, fail-closed preconditions: a chain the server cannot place is not on its tip. -------------
  if (segment === undefined || segment.company_id !== companyId) refuse('SYNC_NOT_ON_TIP', first);
  const seg = segment!;
  for (const link of sorted) {
    if (link.cashRegisterId !== seg.cash_register_id) refuse('SYNC_NOT_ON_TIP', link);
  }
  // F-1: only the register's single open segment may be extended (the states finaliseSale refuses, U16).
  if (seg.closed_at !== null || register === undefined || register.openSegments !== 1) {
    refuse('SYNC_NOT_ON_TIP', first);
  }
  const tip = serverTip(seg.seed_signature, serverRows);
  if (tip === undefined) refuse('SYNC_NOT_ON_TIP', first);
  const tipSignature = tip!;

  const batchSignatures = new Set(sorted.map((l) => l.payload.signature));
  const serverSignatures = new Set<string>([seg.seed_signature, ...serverRows.map((r) => r.signature)]);

  const byPredecessor = new Map<string, BatchLink[]>();
  for (const link of sorted) {
    const bucket = byPredecessor.get(link.payload.previousSignature);
    if (bucket === undefined) byPredecessor.set(link.payload.previousSignature, [link]);
    else bucket.push(link);
  }

  // -- Rule 2: the batch's head chains onto the server's tip. ----------------------------------------------
  if (!byPredecessor.has(tipSignature)) {
    const head = sorted.find((l) => !batchSignatures.has(l.payload.previousSignature)) ?? first;
    refuse('SYNC_NOT_ON_TIP', head);
  }

  // -- Rule 3: follow the links; a second claimant of one predecessor is a fork inside the batch. ---------
  const ordered: BatchLink[] = [];
  const seen = new Set<BatchLink>();
  let cursor = tipSignature;
  for (;;) {
    const bucket = byPredecessor.get(cursor);
    if (bucket === undefined) break;
    if (bucket.length > 1) refuse('SYNC_CHAIN_BROKEN', bucket[1]!);
    const next = bucket[0]!;
    if (seen.has(next)) refuse('SYNC_CHAIN_BROKEN', next); // a cycle
    ordered.push(next);
    seen.add(next);
    cursor = next.payload.signature;
  }
  for (const link of sorted) {
    if (seen.has(link)) continue;
    // Unreached. Naming the seed or a server-held signature is a fork against the server (a rewind);
    // naming anything else is a gap inside the batch.
    refuse(
      serverSignatures.has(link.payload.previousSignature) ? 'SYNC_NOT_ON_TIP' : 'SYNC_CHAIN_BROKEN',
      link,
    );
  }

  // -- Rule 4 (D-319): nr strictly increases along the chain, from the register's highest nr on the server
  //    across ALL its segments (F-1) — a re-seeded segment's first link must still exceed it. ----------------
  let previousNr = register!.maxNr;
  for (const link of ordered) {
    if (previousNr !== undefined && compareNr(link.payload.nr, previousNr) <= 0) {
      refuse('SYNC_NR_NOT_INCREASING', link);
    }
    previousNr = link.payload.nr;
  }
}

// ---------------------------------------------------------------------------
// The entry point
// ---------------------------------------------------------------------------

/**
 * Verify a sync batch against the server, read-only, before `replayEvents`. Throws
 * {@link SyncBatchRefusedError} on the first rule that fails; returns `{ kind: 'ok' }` otherwise.
 *
 * ⚠️ **Does NOT verify signatures** — see the module head: that is U-O1b, waiting on B-saft-5.
 */
export async function verifySyncBatch(db: Db, batch: SyncBatch): Promise<SyncBatchAccepted> {
  const links = readLinks(batch.events);
  if (links.length === 0) return { kind: 'ok', transactions: 0, segments: 0 };

  // -- Rule 1: no nr already held on the server (D-329). A collision with a different transaction is
  //    SYNC_NR_TAKEN. SYNC_ALREADY_APPLIED only when the WHOLE batch is already applied (every transaction
  //    held identically, every other event present); any partial overlap is SYNC_NR_TAKEN, so a caller that
  //    treats ALREADY_APPLIED as an acknowledgement can never drop a new tail.
  const taken = await readTakenNrs(db, batch.companyId, links.map((l) => l.payload.nr));
  const sortedLinks = [...links].sort(byNr);
  let firstApplied: BatchLink | undefined;
  let anyNew = false;
  for (const link of sortedLinks) {
    const held = taken.get(link.payload.nr);
    if (held === undefined) {
      anyNew = true;
      continue;
    }
    const same = held.event_id === link.eventId && held.signature === link.payload.signature;
    if (!same) refuse('SYNC_NR_TAKEN', link);
    firstApplied ??= link;
  }
  if (firstApplied !== undefined) {
    // Three guards, deliberately non-overlapping so each is proven on its own: (i) a transaction the server
    // does not hold; (ii) a NON-transaction event the server does not hold; (iii) any present event, of
    // either kind, whose content differs. Each refuses SYNC_NR_TAKEN at the lowest colliding nr.
    if (anyNew) refuse('SYNC_NR_TAKEN', firstApplied);
    const linkEvents = new Set(links.map((l) => l.eventId));
    const others = batch.events.filter((e) => !linkEvents.has(e.event_id));
    const present = await readEventIdsPresent(db, batch.companyId, others.map((e) => e.event_id));
    if (others.some((e) => !present.has(e.event_id))) refuse('SYNC_NR_TAKEN', firstApplied);
    const sameness = await readEventSameness(db, batch.companyId, batch.events);
    // `!== true`, never `=== false`: a missing row or a SQL NULL fails CLOSED (every comparison above is
    // also null-safe, `IS NOT DISTINCT FROM`, so a NULL on either side compares as a difference).
    if (batch.events.some((e) => sameness.get(e.event_id) !== true)) refuse('SYNC_NR_TAKEN', firstApplied);
    refuse('SYNC_ALREADY_APPLIED', firstApplied);
  }

  // -- Rules 2–4, per chain segment, segments in order of their lowest batch nr. ----------------------------
  const bySegment = new Map<string, BatchLink[]>();
  for (const link of links) {
    const bucket = bySegment.get(link.payload.chainSegmentId);
    if (bucket === undefined) bySegment.set(link.payload.chainSegmentId, [link]);
    else bucket.push(link);
  }
  const segmentIds = [...bySegment.keys()];
  const segments = await readSegments(db, segmentIds);
  const registers = await readRegisters(
    db,
    batch.companyId,
    [...new Set([...segments.values()].map((s) => s.cash_register_id))],
  );
  const serverRows = await readServerLinks(db, segmentIds);
  const lowest = (id: string): BatchLink => [...bySegment.get(id)!].sort(byNr)[0]!;
  for (const id of [...segmentIds].sort((a, b) => byNr(lowest(a), lowest(b)))) {
    checkSegment(
      batch.companyId,
      segments.get(id),
      registers.get(segments.get(id)?.cash_register_id ?? ''),
      serverRows.filter((r) => r.chain_segment_id === id),
      bySegment.get(id)!,
    );
  }

  // -- Rule 5 (RA-13): a correction's nr is above its original's — replay's own rule. -----------------------
  const inBatch = new Map(links.map((l) => [l.payload.transactionId, l.payload.nr]));
  const corrections = links.filter((l) => l.payload.correctsTransactionId !== undefined).sort(byNr);
  const fromServer = await readOriginalNrs(
    db,
    batch.companyId,
    corrections.map((l) => l.payload.correctsTransactionId!).filter((id) => !inBatch.has(id)),
  );
  for (const link of corrections) {
    const original = link.payload.correctsTransactionId!;
    const originalNr = inBatch.get(original) ?? fromServer.get(original);
    // Original nowhere: replay refuses it by name (`corrects-transaction-not-found`); not this rule's.
    if (originalNr === undefined) continue;
    if (compareNr(link.payload.nr, originalNr) <= 0) refuse('SYNC_CORRECTION_BELOW_ORIGINAL', link);
  }

  return { kind: 'ok', transactions: links.length, segments: segmentIds.length };
}
