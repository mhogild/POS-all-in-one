/**
 * Shared fixtures for U-O1a's two test files — `verify-batch.test.ts` (AC-O1a.1–8) and
 * `verify-batch-rebuild.test.ts` (AC-O1a.9) — split so that each runs well under the 300 s cap. Not a test
 * file (`vitest.config.ts` collects `*.test.ts` only). Moved verbatim from `verify-batch.test.ts`; see that
 * file's head for what the fixtures are and why they are built this way.
 */
import { expect } from 'vitest';

import { asConsecutiveNumber, asTransId, type EventId } from '../../src/contract/types';
import { recordCorrection } from '../../src/core/correction';
import { finaliseSale, type FinalisationResult } from '../../src/core/finalise';
import { projectionDump } from '../../src/core/projections';
import { readReplayStream, replayCompany, replayEvents } from '../../src/core/replay';
import type { Db, DbDriver } from '../../src/db/port';
import { append, type JournalEventRow } from '../../src/journal/repository';
import type { CounterNumberAllocator } from '../../src/numbering/counter-allocator';
import {
  SyncBatchRefusedError,
  verifySyncBatch,
  type SyncBatch,
  type SyncRefusalCode,
} from '../../src/sync/verify-batch';
import { aFullCancellation, correctionGrant } from '../core/correction-fixture';
import { aSale, deps, eventId, ID, LEG, migratedDb } from '../core/finalise-fixture';
import { freshTestDb } from '../support/db-handles';
import { ensureManager } from '../support/authority';

export const say = (...parts: unknown[]): void => console.log(`[U-O1a ${LEG}]`, ...parts);
export const A = ID.register;
export const B = ID.registerB;
export const ON_PG = LEG !== 'PGlite';

// ---- making transactions --------------------------------------------------------------------------------

/** TEST-ONLY: hands out exactly `nr`, once. */
export const one = (nr: number): CounterNumberAllocator => {
  let used = false;
  return {
    async allocate() {
      if (used) throw new Error('scripted allocator: already used');
      used = true;
      return asConsecutiveNumber(String(nr));
    },
  };
};
/** Event ids: a per-store prefix keeps every till's events distinct (`eventId` takes ≤ 5 hex digits). */
export const idOf = (prefix: number, nr: number): EventId => eventId(((prefix << 8) + nr).toString(16));
/** Instants in nr order on 2026-06-01 (UTC), so a correction never precedes its original. */
export const at = (nr: number): Date => new Date(Date.UTC(2026, 5, 1, 8, nr));

/** Sell on `reg`; `nr` scripted, or the store's real counter when `nr` is undefined. */
export async function sell(db: DbDriver, reg: string, prefix: number, nr: number | undefined, idNr = nr ?? 0): Promise<FinalisationResult> {
  const id = idOf(prefix, idNr);
  const when = at(nr ?? 50);
  const allocator = nr === undefined ? {} : { allocator: one(nr) };
  return finaliseSale(db, deps({ ...allocator, now: () => when }), aSale({ eventId: id, transId: asTransId(String(id)), cashRegisterId: reg, occurredAt: when }));
}
/** TEST-ONLY correction (full cancellation) of `original`, on `reg`, numbered `nr`. Never exposed (D-107). */
export async function cancel(db: DbDriver, reg: string, prefix: number, nr: number, original: FinalisationResult): Promise<FinalisationResult> {
  const id = idOf(prefix, nr);
  const when = at(40 + nr);
  const input = aFullCancellation(original, id, { cashRegisterId: reg, occurredAt: when });
  // U-A4a: the correction needs a genuine grant (D-1123). Minted at the same instant `deps().now`
  // reports, so the 60 s grant TTL (AUTHORITY_GRANT_TTL_MS) sees it fresh. The approval writes an
  // `authority.approved` journal event next to the correction; the verifier treats it as a
  // non-transaction event, like `sale.started` in the `appliedWithEvent` fixtures.
  const authority = await correctionGrant(db, input, when);
  return recordCorrection(db, deps({ allocator: one(nr), now: () => when }), { ...input, authority });
}

// ---- stores --------------------------------------------------------------------------------------------

export const MASTER_TABLES = ['company', 'location', 'cash_register', 'employee', 'signing_key', 'chain_segment'] as const;
/** Replay requires master data provisioned identically (replay.ts §7 R-6): copy it column for column. */
export async function storeLike(source: Db): Promise<DbDriver> {
  const { app: target } = await freshTestDb();
  for (const table of MASTER_TABLES) {
    for (const row of await source.query<Record<string, unknown>>(`SELECT * FROM ${table}`)) {
      const keys = Object.keys(row);
      await target.query(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${String(i + 1)}`).join(', ')})`, keys.map((k) => row[k]));
    }
  }
  return target;
}
export const stream = (db: Db): Promise<JournalEventRow[]> => readReplayStream(db, ID.company);
export const sync = async (target: Db, source: Db): Promise<void> => { await replayEvents(target, ID.company, await stream(source)); };
/** A store holding exactly `source`'s record: master data copied, journal replayed. */
export async function copyOf(source: Db): Promise<DbDriver> {
  const target = await storeLike(source);
  await sync(target, source);
  return target;
}
/** What the till holds that the server does not: the upload. */
export async function delta(till: Db, server: Db): Promise<JournalEventRow[]> {
  const held = new Set((await stream(server)).map((e) => e.event_id));
  return (await stream(till)).filter((e) => !held.has(e.event_id));
}
export const nrOf = (e: JournalEventRow): number => Number((e.payload as { nr: string }).nr);
export const batchOf = (events: readonly JournalEventRow[]): SyncBatch => ({ companyId: ID.company, events });

// ---- observing the server ------------------------------------------------------------------------------

export const COUNTED = [
  'journal_event', 'journal_transaction', 'transaction_line', 'transaction_payment', 'rendered_receipt',
  'proj_register_day_totals', 'proj_tender_totals', 'proj_seller_totals', 'chain_segment',
] as const;
export interface ServerState { readonly counts: Record<string, string>; readonly counter: string | undefined; readonly projections: string }
export async function state(db: Db): Promise<ServerState> {
  const counts: Record<string, string> = {};
  for (const table of COUNTED) counts[table] = (await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM ${table}`))[0]!.n;
  const counter = (await db.query<{ v: string }>('SELECT next_value::text AS v FROM consecutive_number_counter WHERE company_id = $1', [ID.company]))[0]?.v;
  return { counts, counter, projections: await projectionDump(db, ID.company) };
}
/** Records every statement the verifier issues, so "read-only" is observed rather than claimed. */
export function probe(db: Db): { db: Db; sql: string[] } {
  const sql: string[] = [];
  const wrapped: Db = {
    query: (text, params) => { sql.push(text); return db.query(text, params); },
    transaction: (fn) => { sql.push('<transaction>'); return db.transaction(fn); },
  };
  return { db: wrapped, sql };
}
export const allSelects = (sql: readonly string[]): boolean => sql.length > 0 && sql.every((s) => /^\s*SELECT\b/i.test(s));

/** AC-O1a.7 around one refusal: the code and subject, and the server untouched. */
export async function expectRefused(server: Db, events: readonly JournalEventRow[], code: SyncRefusalCode, subject: { cashRegisterId: string; nr: string }): Promise<void> {
  const before = await state(server);
  const p = probe(server);
  const error = await verifySyncBatch(p.db, batchOf(events)).then(
    () => { throw new Error(`expected ${code}, the batch was accepted`); },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SyncBatchRefusedError);
  const refusal = error as SyncBatchRefusedError;
  expect({ code: refusal.code, subject: refusal.subject }).toEqual({ code, subject });
  // No personal data: the subject is register id + nr, and the message carries nothing else.
  expect(Object.keys(refusal.subject).sort()).toEqual(['cashRegisterId', 'nr']);
  expect(refusal.message).toMatch(/^sync: batch refused at register [0-9a-f-]{36} nr [1-9][0-9]* \[SYNC_[A-Z_]+\]$/);
  expect(allSelects(p.sql), p.sql.join(' | ')).toBe(true);
  expect(await state(server)).toEqual(before);
}

// ---- AC-O1a.9: agreement with rebuild ------------------------------------------------------------------

/** One empty store per world for rebuild probes; a refused replay rolls back, so it stays empty until one succeeds. */
export class RebuildProbe {
  private store: DbDriver | undefined;
  constructor(private readonly master: Db) {}
  /** Rebuild `server`'s stream plus `events` into an empty store: `'ok'`, or the refusal's message. */
  async rebuild(server: Db, events: readonly JournalEventRow[]): Promise<string> {
    this.store ??= await storeLike(this.master);
    try {
      await replayEvents(this.store, ID.company, [...(await stream(server)), ...events]);
      this.store = undefined; // dirty now
      return 'ok';
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }
}

/** AC-O1a.1: verified read-only on a copy of `server`, then applied unchanged by `replayEvents`. */
export async function acceptAndApply(server: Db, events: readonly JournalEventRow[]): Promise<DbDriver> {
  const live = await copyOf(server);
  const p = probe(live);
  expect((await verifySyncBatch(p.db, batchOf(events))).kind).toBe('ok');
  expect(allSelects(p.sql)).toBe(true);
  const applied = await replayEvents(live, ID.company, events);
  expect(applied.eventsAppended).toBe(events.length); // applied unchanged, all of it
  return live;
}

/**
 * AC-O1a.9 for an accepted fixture: applied as above, then the copy is rebuilt from its own journal
 * (`replayCompany`) into an empty store and the projections, counts and counter agree (J-68).
 */
export async function acceptApplyRebuild(server: Db, events: readonly JournalEventRow[]): Promise<void> {
  const live = await acceptAndApply(server, events);
  const rebuilt = await storeLike(live);
  await replayCompany(live, rebuilt, ID.company);
  expect(await state(rebuilt)).toEqual(await state(live));
}

// ---- forging links (verify-only fixtures: the verifier checks shape, never signatures — AC-O1a.8) --------

export const FORGED = 0xe;
/** A copy of `base` as a new transaction: its own event id, and the given nr / segment / chain link. */
export function forge(base: JournalEventRow, o: { id: number; nr: number; segment: string; prev: string; sig: string }): JournalEventRow {
  const id = String(idOf(FORGED, o.id));
  const payload = base.payload as Record<string, unknown>;
  return { ...base, event_id: id, payload: { ...payload, eventId: id, transactionId: id, transId: id, nr: String(o.nr), chainSegmentId: o.segment, previousSignature: o.prev, signature: o.sig } };
}
export const segmentOf = (e: JournalEventRow): string => (e.payload as { chainSegmentId: string }).chainSegmentId;
export const UUID = (n: number): string => `018f7b00-0004-7000-8000-0000000ee${n.toString(16).padStart(3, '0')}`;
/** TEST-ONLY master data: close `closeId` (if given) and open a re-seeded segment for `reg`. */
export async function reseed(db: Db, reg: string, keyId: string, newId: string, seed: string, closeId?: string): Promise<void> {
  if (closeId !== undefined) await db.query('UPDATE chain_segment SET closed_at = $2 WHERE id = $1', [closeId, new Date('2026-06-01T09:00:00Z')]);
  await db.query(
    `INSERT INTO chain_segment (id, company_id, cash_register_id, signing_key_id, seed_signature, opened_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [newId, ID.company, reg, keyId, seed, new Date('2026-06-01T09:00:01Z')],
  );
}

// ---- the worlds and the fixtures -----------------------------------------------------------------------

export interface Fixture {
  readonly server: DbDriver;
  readonly events: readonly JournalEventRow[];
  readonly expected: SyncRefusalCode | 'ok';
  readonly subject?: { cashRegisterId: string; nr: string };
  /** Rebuilt in AC-O1a.9: real, unforged transactions over unaltered master data. */
  readonly probe?: RebuildProbe;
}

/** The registry. The `withVerifyOnly` fixtures (forged links, altered master data) are skipped by the rebuild file. */
export interface Fixtures {
  readonly F: Record<string, Fixture>;
  /** W1, register A (B provisioned): online 1–3 synced; the till offline sells 4–9. */
  readonly honest: JournalEventRow[];
  readonly w1: DbDriver;
}

export async function buildFixtures(options: { readonly withVerifyOnly: boolean }): Promise<Fixtures> {
  const F: Record<string, Fixture> = {};
  const onA = (nr: number): { cashRegisterId: string; nr: string } => ({ cashRegisterId: A, nr: String(nr) });

  // -- W1 ---------------------------------------------------------------------------------------------
  const till1 = await migratedDb({ withSecondRegister: true });
  await sell(till1, A, 0x1, 1);
  const w1 = await storeLike(till1);
  await sell(till1, A, 0x1, 2);
  await sync(w1, till1);
  const tillOld = await copyOf(w1); // a till that will rewind onto nr 2's signature
  await sell(till1, A, 0x1, 3);
  await sync(w1, till1);
  const tillFork = await copyOf(w1); // a second writer chaining onto the same tip
  for (let nr = 4; nr <= 9; nr += 1) await sell(till1, A, 0x1, nr);
  await sell(tillOld, A, 0x2, 4);
  await sell(tillFork, A, 0x3, 10);
  const honest = await delta(till1, w1);
  const rewind = await delta(tillOld, w1);
  const forkTen = await delta(tillFork, w1);
  const p1 = new RebuildProbe(w1);
  const nr4 = honest.find((e) => nrOf(e) === 4)!;
  F['honest'] = { server: w1, events: honest, expected: 'ok', probe: p1 };
  F['orphan'] = { server: w1, events: honest.filter((e) => nrOf(e) !== 4), expected: 'SYNC_NOT_ON_TIP', subject: onA(5), probe: p1 };
  F['splitLateFirst'] = { server: w1, events: honest.filter((e) => nrOf(e) >= 7), expected: 'SYNC_NOT_ON_TIP', subject: onA(7), probe: p1 };
  F['rewind'] = { server: w1, events: rewind, expected: 'SYNC_NOT_ON_TIP', subject: onA(4), probe: p1 };
  F['gap'] = { server: w1, events: honest.filter((e) => nrOf(e) !== 6), expected: 'SYNC_CHAIN_BROKEN', subject: onA(7), probe: p1 };
  F['forkInBatch'] = { server: w1, events: [nr4, ...forkTen], expected: 'SYNC_CHAIN_BROKEN', subject: onA(10), probe: p1 };
  F['duplicateEvent'] = { server: w1, events: [...honest, nr4], expected: 'SYNC_CHAIN_BROKEN', subject: onA(4), probe: p1 };
  // SP-6's two-writer with the REAL counter: the server sells for A while the till is offline -> nr 4.
  const twoWriter = await copyOf(w1);
  expect((await sell(twoWriter, A, 0x4, undefined, 4)).nr).toBe('4');
  F['twoWriter'] = { server: twoWriter, events: honest, expected: 'SYNC_NR_TAKEN', subject: onA(4), probe: p1 };
  // The same number taken on ANOTHER register, so the chain rules cannot be what refuses.
  const otherTook4 = await copyOf(w1);
  expect((await sell(otherTook4, B, 0x5, undefined, 4)).nr).toBe('4');
  F['takenOnB'] = { server: otherTook4, events: honest, expected: 'SYNC_NR_TAKEN', subject: onA(4), probe: p1 };
  // Decision (5), the lead's: a re-send of an applied batch.
  const applied = await copyOf(w1);
  await replayEvents(applied, ID.company, honest);
  F['alreadyApplied'] = { server: applied, events: honest, expected: 'SYNC_ALREADY_APPLIED', subject: onA(4), probe: p1 };
  // Verifier finding F-a: the applied batch PLUS a genuinely new tail (nr 10, chained onto 9) must not read as
  // an acknowledgement, or nr 10 would be dropped. The new tail alone, from the server's tip, is accepted.
  await sell(till1, A, 0x1, 10);
  const tail10 = await delta(till1, applied);
  F['appliedPlusNewTail'] = { server: applied, events: [...honest, ...tail10], expected: 'SYNC_NR_TAKEN', subject: onA(4), probe: p1 };
  F['newTailOnly'] = { server: applied, events: tail10, expected: 'ok', probe: p1 };
  // Review (1)/(2): ALREADY_APPLIED needs every event IDENTICAL on the server, not just present. One
  // TEST-ONLY non-transaction event (`sale.started`) is appended to a copy of the applied server.
  const withEvent = await copyOf(applied);
  const startedId = idOf(0xf, 1);
  await append(withEvent, {
    eventId: startedId, companyId: ID.company, cashRegisterId: A, eventType: 'sale.started', occurredAt: at(20),
    payload: { note: 'TEST-ONLY non-transaction event' }, schemaVersion: 1, saftEventType: 'sale.started',
  });
  const started = (await stream(withEvent)).find((e) => e.event_id === String(startedId))!;
  F['appliedWithEvent'] = { server: withEvent, events: [...honest, started], expected: 'SYNC_ALREADY_APPLIED', subject: onA(4) };
  // (a) the applied batch plus one NEW non-transaction event (not on `applied`).
  F['appliedPlusNewEvent'] = { server: applied, events: [...honest, started], expected: 'SYNC_NR_TAKEN', subject: onA(4) };
  // (b) re-sent with that non-transaction event's payload altered (same event_id).
  F['appliedEventAltered'] = { server: withEvent, events: [...honest, { ...started, payload: { note: 'ALTERED' } }], expected: 'SYNC_NR_TAKEN', subject: onA(4) };
  const nine0 = honest.find((e) => nrOf(e) === 9)!;
  // (d) the same non-transaction event with only employee_id altered (to NULL; the column is nullable).
  F['appliedEventEmployeeAltered'] = { server: withEvent, events: [...honest, { ...started, employee_id: started.employee_id === null ? ID.employee : null }], expected: 'SYNC_NR_TAKEN', subject: onA(4) };
  // (e) a transaction event re-sent with `saft_event_type: null` (the server's is NOT NULL): a `=` comparison
  //     would yield SQL NULL here, which must fail closed, never read as "identical".
  const nineNullType = { ...nine0, saft_event_type: null } as unknown as JournalEventRow;
  F['appliedNullSaftEventType'] = { server: applied, events: honest.map((e) => (e === nine0 ? nineNullType : e)), expected: 'SYNC_NR_TAKEN', subject: onA(4) };
  // (c) a transaction with the same signature but an altered payload (an unsigned field: the receipt digest).
  const nine = honest.find((e) => nrOf(e) === 9)!;
  const nineAltered = { ...nine, payload: { ...(nine.payload as Record<string, unknown>), receiptDigest: 'f'.repeat(64) } } as JournalEventRow;
  F['appliedTxAltered'] = { server: applied, events: honest.map((e) => (e === nine ? nineAltered : e)), expected: 'SYNC_NR_TAKEN', subject: onA(4) };
  // Applied links (5–9) plus one real collision (the rewind's nr 4 against the server's 4): the collision wins.
  F['appliedButTaken'] = { server: applied, events: [...honest.filter((e) => nrOf(e) !== 4), ...rewind], expected: 'SYNC_NR_TAKEN', subject: onA(4) };

  if (options.withVerifyOnly) {
    // -- F-1: segments ---------------------------------------------------------------------------------
    const s1 = segmentOf(nr4);
    const closed = await copyOf(w1);
    await reseed(closed, A, ID.signingKey, UUID(1), 'SEED-S2', s1);
    const onS2 = (nr: number): JournalEventRow => forge(nr4, { id: 0x10 + nr, nr, segment: UUID(1), prev: 'SEED-S2', sig: `SIG-S2-${String(nr)}` });
    F['closedTip'] = { server: closed, events: honest, expected: 'SYNC_NOT_ON_TIP', subject: onA(4) };
    F['closedAndOpen'] = { server: closed, events: [nr4, onS2(10)], expected: 'SYNC_NOT_ON_TIP', subject: onA(4) };
    F['openReseeded'] = { server: closed, events: [onS2(10)], expected: 'ok' };
    const twoOpen = await copyOf(w1);
    await reseed(twoOpen, A, ID.signingKey, UUID(2), 'SEED-S3'); // S1 left open: two open segments
    F['twoOpenSegments'] = { server: twoOpen, events: honest, expected: 'SYNC_NOT_ON_TIP', subject: onA(4) };

    // -- F-2: the other fail-closed paths --------------------------------------------------------------
    F['unknownSegment'] = { server: w1, events: [forge(nr4, { id: 0x40, nr: 4, segment: UUID(3), prev: '0', sig: 'SIG-U' })], expected: 'SYNC_NOT_ON_TIP', subject: onA(4) };
    const foreign = await copyOf(w1);
    const OTHER = { company: UUID(4), location: UUID(5), register: UUID(6), key: UUID(7), segment: UUID(8) };
    const pem = (await foreign.query<{ certificate_pem: string }>('SELECT certificate_pem FROM signing_key WHERE id = $1', [ID.signingKey]))[0]!.certificate_pem;
    await foreign.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [OTHER.company, '87654321', 'Anden Cafe']);
    await foreign.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [OTHER.location, OTHER.company, 'Vesterbro']);
    await foreign.query('INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number) VALUES ($1, $2, $3, $4, $5)', [OTHER.register, OTHER.company, OTHER.location, '876.54321-A', 'SN-9001']);
    await foreign.query('INSERT INTO signing_key (id, company_id, cash_register_id, key_version, certificate_pem, valid_from) VALUES ($1, $2, $3, $4, $5, $6)', [OTHER.key, OTHER.company, OTHER.register, 'dev-1', pem, new Date('2024-01-01T00:00:00Z')]);
    await foreign.query('INSERT INTO chain_segment (id, company_id, cash_register_id, signing_key_id, seed_signature, opened_at) VALUES ($1, $2, $3, $4, $5, $6)', [OTHER.segment, OTHER.company, OTHER.register, OTHER.key, '0', new Date('2026-06-01T09:00:00Z')]);
    F['foreignSegment'] = { server: foreign, events: [forge(nr4, { id: 0x41, nr: 4, segment: OTHER.segment, prev: '0', sig: 'SIG-F' })], expected: 'SYNC_NOT_ON_TIP', subject: onA(4) };
    F['registerMismatch'] = { server: w1, events: honest.map((e) => (e === nr4 ? { ...e, cash_register_id: B } : e)), expected: 'SYNC_NOT_ON_TIP', subject: { cashRegisterId: B, nr: '4' } };
    const multiTip = await copyOf(w1);
    await replayEvents(multiTip, ID.company, honest.filter((e) => nrOf(e) === 5)); // replay accepts an orphan (D-323)
    F['multiTipServer'] = { server: multiTip, events: [nr4], expected: 'SYNC_NOT_ON_TIP', subject: onA(4) };
  }

  // -- W2: nr order along the chain (D-319) -----------------------------------------------------------
  const till2 = await migratedDb();
  await sell(till2, A, 0x6, 1);
  const w2 = await storeLike(till2);
  await sell(till2, A, 0x6, 2);
  await sell(till2, A, 0x6, 3);
  await sync(w2, till2);
  const tillX = await copyOf(w2);
  for (const nr of [4, 6, 5]) await sell(tillX, A, 0x7, nr);
  const tillY = await copyOf(w2);
  for (const nr of [4, 6, 8]) await sell(tillY, A, 0x8, nr);
  const p2 = new RebuildProbe(w2);
  F['outOfOrder'] = { server: w2, events: await delta(tillX, w2), expected: 'SYNC_NR_NOT_INCREASING', subject: onA(5), probe: p2 };
  F['gapped'] = { server: w2, events: await delta(tillY, w2), expected: 'ok', probe: p2 };
  // The tip link itself: the server's tip is nr 5; the till then sells nr 4 onto it.
  const till3 = await migratedDb();
  await sell(till3, A, 0x9, 1);
  const tipServer = await storeLike(till3);
  await sell(till3, A, 0x9, 5);
  await sync(tipServer, till3);
  await sell(till3, A, 0x9, 4);
  const belowTip = await delta(till3, tipServer);
  F['belowTip'] = { server: tipServer, events: belowTip, expected: 'SYNC_NR_NOT_INCREASING', subject: onA(4), probe: new RebuildProbe(tipServer) };
  if (options.withVerifyOnly) {
    // F-1: a re-seeded segment's first link takes a free nr (4) below the register's high-water mark (5).
    const reseeded = await copyOf(tipServer);
    await reseed(reseeded, A, ID.signingKey, UUID(9), 'SEED-R', segmentOf(belowTip[0]!));
    const onR = (nr: number): JournalEventRow => forge(belowTip[0]!, { id: 0x30 + nr, nr, segment: UUID(9), prev: 'SEED-R', sig: `SIG-R-${String(nr)}` });
    F['reseededBelowHwm'] = { server: reseeded, events: [onR(4)], expected: 'SYNC_NR_NOT_INCREASING', subject: onA(4) };
    F['reseededAboveHwm'] = { server: reseeded, events: [onR(6)], expected: 'ok' };
  }

  // -- W3: corrections (RA-13). Server holds A:1, B:2, A:3, A:6 (4–5 are B's offline numbers). ---------
  const till4 = await migratedDb({ withSecondRegister: true });
  // U-A4a (D-1123): the W3 cancels' grants write `authority.approved` events naming the fixture manager;
  // every store derived from till4 (w3, its copies, the rebuild probes) must carry that employee row,
  // or replay refuses the upload with master-data-missing (§7 R-6 — master data is not events).
  await ensureManager(till4, ID.company);
  await sell(till4, A, 0xa, 1);
  await sell(till4, B, 0xa, 2);
  const w3 = await storeLike(till4);
  const a3 = await sell(till4, A, 0xa, 3);
  const a6 = await sell(till4, A, 0xa, 6);
  await sync(w3, till4);
  const c1 = await copyOf(w3);
  await cancel(c1, B, 0xb, 4, a3); // above its original (3), below the server's high-water mark (6)
  const c2 = await copyOf(w3);
  await cancel(c2, B, 0xc, 4, a6); // 4 <= 6, original on the server
  const c3 = await copyOf(w3);
  const a8 = await sell(c3, A, 0xd, 8);
  await cancel(c3, B, 0xd, 5, a8); // 5 <= 8, original in the same batch
  const p3 = new RebuildProbe(w3);
  F['aboveOriginal'] = { server: w3, events: await delta(c1, w3), expected: 'ok', probe: p3 };
  F['belowServerOriginal'] = { server: w3, events: await delta(c2, w3), expected: 'SYNC_CORRECTION_BELOW_ORIGINAL', subject: { cashRegisterId: B, nr: '4' }, probe: p3 };
  F['belowBatchOriginal'] = { server: w3, events: await delta(c3, w3), expected: 'SYNC_CORRECTION_BELOW_ORIGINAL', subject: { cashRegisterId: B, nr: '5' }, probe: p3 };
  return { F, honest, w1 };
}
