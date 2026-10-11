/**
 * U-O1a (`.planning/offline-numbering/PLAN.md` § "U-O1a acceptance criteria (D-330)", AC-O1a.1–9; RA-13,
 * RA-14, RA-15; D-319, D-323/D-324, D-329, D-330): `verifySyncBatch`, the structural sync-ingest pre-check.
 *
 * Every transaction is finalised for real (`finaliseSale`, `recordCorrection`) on an in-memory PGlite "till",
 * and synced with the real `replayEvents` onto a PGlite "server". The `nr`s come from TEST-ONLY one-number
 * scripted allocators behind the frozen `NumberAllocator` port (J-70, RA-6), except where a case needs the
 * server's real counter (AC-O1a.6, SP-6's two-writer). ⚠️ `recordCorrection` is called by the TEST only, to
 * make correction fixtures; nothing exposes it (D-107).
 *
 * Each refusal has a falsifier fixture and an accepted neighbour. AC-O1a.7 is asserted on every refusal:
 * row counts, counter and projections unchanged, and every statement the verifier issued is a SELECT.
 *
 * Postgres leg: `freshTestDb` resets ONE shared database, so the several stores this needs cannot coexist;
 * the file skips LOUDLY there (as SP-2/SP-6 do), and its claims are PG17-unproven.
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { asConsecutiveNumber, asTransId, type EventId } from '../../src/contract/types';
import { recordCorrection } from '../../src/core/correction';
import { finaliseSale, type FinalisationResult } from '../../src/core/finalise';
import { projectionDump } from '../../src/core/projections';
import { readReplayStream, replayCompany, replayEvents } from '../../src/core/replay';
import type { Db, DbDriver } from '../../src/db/port';
import type { JournalEventRow } from '../../src/journal/repository';
import type { CounterNumberAllocator } from '../../src/numbering/counter-allocator';
import { walkChain } from '../../src/signing/chain';
import {
  SyncBatchRefusedError,
  verifySyncBatch,
  type SyncBatch,
  type SyncRefusalCode,
} from '../../src/sync/verify-batch';
import { aFullCancellation } from '../core/correction-fixture';
import { aSale, closeAll, deps, eventId, ID, LEG, migratedDb } from '../core/finalise-fixture';
import { freshTestDb } from '../support/db-handles';

const say = (...parts: unknown[]): void => console.log(`[U-O1a ${LEG}]`, ...parts);
const A = ID.register;
const B = ID.registerB;
const ON_PG = LEG !== 'PGlite';

// ---- making transactions --------------------------------------------------------------------------------

/** TEST-ONLY: hands out exactly `nr`, once. */
const one = (nr: number): CounterNumberAllocator => {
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
const idOf = (prefix: number, nr: number): EventId => eventId(((prefix << 8) + nr).toString(16));
/** Instants in nr order on 2026-06-01 (UTC), so a correction never precedes its original. */
const at = (nr: number): Date => new Date(Date.UTC(2026, 5, 1, 8, nr));

/** Sell on `reg`; `nr` scripted, or the store's real counter when `nr` is undefined. */
async function sell(db: DbDriver, reg: string, prefix: number, nr: number | undefined, idNr = nr ?? 0): Promise<FinalisationResult> {
  const id = idOf(prefix, idNr);
  const when = at(nr ?? 50);
  const allocator = nr === undefined ? {} : { allocator: one(nr) };
  return finaliseSale(db, deps({ ...allocator, now: () => when }), aSale({ eventId: id, transId: asTransId(String(id)), cashRegisterId: reg, occurredAt: when }));
}
/** TEST-ONLY correction (full cancellation) of `original`, on `reg`, numbered `nr`. Never exposed (D-107). */
async function cancel(db: DbDriver, reg: string, prefix: number, nr: number, original: FinalisationResult): Promise<FinalisationResult> {
  const id = idOf(prefix, nr);
  const when = at(40 + nr);
  return recordCorrection(db, deps({ allocator: one(nr), now: () => when }), aFullCancellation(original, id, { cashRegisterId: reg, occurredAt: when }));
}

// ---- stores --------------------------------------------------------------------------------------------

const MASTER_TABLES = ['company', 'location', 'cash_register', 'employee', 'signing_key', 'chain_segment'] as const;
/** Replay requires master data provisioned identically (replay.ts §7 R-6): copy it column for column. */
async function storeLike(source: Db): Promise<DbDriver> {
  const { app: target } = await freshTestDb();
  for (const table of MASTER_TABLES) {
    for (const row of await source.query<Record<string, unknown>>(`SELECT * FROM ${table}`)) {
      const keys = Object.keys(row);
      await target.query(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${String(i + 1)}`).join(', ')})`, keys.map((k) => row[k]));
    }
  }
  return target;
}
const stream = (db: Db): Promise<JournalEventRow[]> => readReplayStream(db, ID.company);
const sync = async (target: Db, source: Db): Promise<void> => { await replayEvents(target, ID.company, await stream(source)); };
/** A store holding exactly `source`'s record: master data copied, journal replayed. */
async function copyOf(source: Db): Promise<DbDriver> {
  const target = await storeLike(source);
  await sync(target, source);
  return target;
}
/** What the till holds that the server does not: the upload. */
async function delta(till: Db, server: Db): Promise<JournalEventRow[]> {
  const held = new Set((await stream(server)).map((e) => e.event_id));
  return (await stream(till)).filter((e) => !held.has(e.event_id));
}
const nrOf = (e: JournalEventRow): number => Number((e.payload as { nr: string }).nr);
const batchOf = (events: readonly JournalEventRow[]): SyncBatch => ({ companyId: ID.company, events });

// ---- observing the server ------------------------------------------------------------------------------

const COUNTED = [
  'journal_event', 'journal_transaction', 'transaction_line', 'transaction_payment', 'rendered_receipt',
  'proj_register_day_totals', 'proj_tender_totals', 'proj_seller_totals', 'chain_segment',
] as const;
interface ServerState { readonly counts: Record<string, string>; readonly counter: string | undefined; readonly projections: string }
async function state(db: Db): Promise<ServerState> {
  const counts: Record<string, string> = {};
  for (const table of COUNTED) counts[table] = (await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM ${table}`))[0]!.n;
  const counter = (await db.query<{ v: string }>('SELECT next_value::text AS v FROM consecutive_number_counter WHERE company_id = $1', [ID.company]))[0]?.v;
  return { counts, counter, projections: await projectionDump(db, ID.company) };
}
/** Records every statement the verifier issues, so "read-only" is observed rather than claimed. */
function probe(db: Db): { db: Db; sql: string[] } {
  const sql: string[] = [];
  const wrapped: Db = {
    query: (text, params) => { sql.push(text); return db.query(text, params); },
    transaction: (fn) => { sql.push('<transaction>'); return db.transaction(fn); },
  };
  return { db: wrapped, sql };
}
const allSelects = (sql: readonly string[]): boolean => sql.length > 0 && sql.every((s) => /^\s*SELECT\b/i.test(s));

/** AC-O1a.7 around one refusal: the code and subject, and the server untouched. */
async function expectRefused(server: Db, events: readonly JournalEventRow[], code: SyncRefusalCode, subject: { cashRegisterId: string; nr: string }): Promise<void> {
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
class RebuildProbe {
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
async function acceptAndApply(server: Db, events: readonly JournalEventRow[]): Promise<DbDriver> {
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
async function acceptApplyRebuild(server: Db, events: readonly JournalEventRow[]): Promise<void> {
  const live = await acceptAndApply(server, events);
  const rebuilt = await storeLike(live);
  await replayCompany(live, rebuilt, ID.company);
  expect(await state(rebuilt)).toEqual(await state(live));
}

// ---- forging links (verify-only fixtures: the verifier checks shape, never signatures — AC-O1a.8) --------

const FORGED = 0xe;
/** A copy of `base` as a new transaction: its own event id, and the given nr / segment / chain link. */
function forge(base: JournalEventRow, o: { id: number; nr: number; segment: string; prev: string; sig: string }): JournalEventRow {
  const id = String(idOf(FORGED, o.id));
  const payload = base.payload as Record<string, unknown>;
  return { ...base, event_id: id, payload: { ...payload, eventId: id, transactionId: id, transId: id, nr: String(o.nr), chainSegmentId: o.segment, previousSignature: o.prev, signature: o.sig } };
}
const segmentOf = (e: JournalEventRow): string => (e.payload as { chainSegmentId: string }).chainSegmentId;
const UUID = (n: number): string => `018f7b00-0004-7000-8000-0000000ee${n.toString(16).padStart(3, '0')}`;
/** TEST-ONLY master data: close `closeId` (if given) and open a re-seeded segment for `reg`. */
async function reseed(db: Db, reg: string, keyId: string, newId: string, seed: string, closeId?: string): Promise<void> {
  if (closeId !== undefined) await db.query('UPDATE chain_segment SET closed_at = $2 WHERE id = $1', [closeId, new Date('2026-06-01T09:00:00Z')]);
  await db.query(
    `INSERT INTO chain_segment (id, company_id, cash_register_id, signing_key_id, seed_signature, opened_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [newId, ID.company, reg, keyId, seed, new Date('2026-06-01T09:00:01Z')],
  );
}

// ---- the worlds and the fixtures -----------------------------------------------------------------------

interface Fixture {
  readonly server: DbDriver;
  readonly events: readonly JournalEventRow[];
  readonly expected: SyncRefusalCode | 'ok';
  readonly subject?: { cashRegisterId: string; nr: string };
  /** Rebuilt in AC-O1a.9: real, unforged transactions over unaltered master data. */
  readonly probe?: RebuildProbe;
}
const F: Record<string, Fixture> = {};
/** W1, register A (B provisioned): online 1–3 synced; the till offline sells 4–9. */
let honest: JournalEventRow[] = [];
let w1: DbDriver;

beforeAll(async () => {
  if (ON_PG) return;
  const onA = (nr: number): { cashRegisterId: string; nr: string } => ({ cashRegisterId: A, nr: String(nr) });

  // -- W1 ---------------------------------------------------------------------------------------------
  const till1 = await migratedDb({ withSecondRegister: true });
  await sell(till1, A, 0x1, 1);
  w1 = await storeLike(till1);
  await sell(till1, A, 0x1, 2);
  await sync(w1, till1);
  const tillOld = await copyOf(w1); // a till that will rewind onto nr 2's signature
  await sell(till1, A, 0x1, 3);
  await sync(w1, till1);
  const tillFork = await copyOf(w1); // a second writer chaining onto the same tip
  for (let nr = 4; nr <= 9; nr += 1) await sell(till1, A, 0x1, nr);
  await sell(tillOld, A, 0x2, 4);
  await sell(tillFork, A, 0x3, 10);
  honest = await delta(till1, w1);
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
  // Applied links (5–9) plus one real collision (the rewind's nr 4 against the server's 4): the collision wins.
  F['appliedButTaken'] = { server: applied, events: [...honest.filter((e) => nrOf(e) !== 4), ...rewind], expected: 'SYNC_NR_TAKEN', subject: onA(4) };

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
  // F-1: a re-seeded segment's first link takes a free nr (4) below the register's high-water mark (5).
  const reseeded = await copyOf(tipServer);
  await reseed(reseeded, A, ID.signingKey, UUID(9), 'SEED-R', segmentOf(belowTip[0]!));
  const onR = (nr: number): JournalEventRow => forge(belowTip[0]!, { id: 0x30 + nr, nr, segment: UUID(9), prev: 'SEED-R', sig: `SIG-R-${String(nr)}` });
  F['reseededBelowHwm'] = { server: reseeded, events: [onR(4)], expected: 'SYNC_NR_NOT_INCREASING', subject: onA(4) };
  F['reseededAboveHwm'] = { server: reseeded, events: [onR(6)], expected: 'ok' };

  // -- W3: corrections (RA-13). Server holds A:1, B:2, A:3, A:6 (4–5 are B's offline numbers). ---------
  const till4 = await migratedDb({ withSecondRegister: true });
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
}, 300_000);

afterAll(async () => {
  await closeAll();
});

if (ON_PG) process.stderr.write(`\n[U-O1a ${LEG}] *** SKIPPED on the Postgres leg: needs several coexisting stores; freshTestDb resets one shared DB. PG17-UNPROVEN. ***\n\n`);

/** AC-O1a.7 on a refused fixture; a read-only accept on an accepted one. */
async function check(name: string): Promise<void> {
  const f = F[name];
  if (f === undefined) throw new Error(`no fixture ${name}`);
  if (f.expected === 'ok') {
    const p = probe(f.server);
    expect((await verifySyncBatch(p.db, batchOf(f.events))).kind).toBe('ok');
    expect(allSelects(p.sql)).toBe(true);
    return;
  }
  await expectRefused(f.server, f.events, f.expected, f.subject!);
}

describe.skipIf(ON_PG)(`U-O1a — verifySyncBatch [${LEG}]`, () => {
  it('fixtures are what they claim (nrs in each upload)', () => {
    expect(honest.map(nrOf)).toEqual([4, 5, 6, 7, 8, 9]);
    expect(F['rewind']!.events.map(nrOf)).toEqual([4]);
    expect(F['outOfOrder']!.events.map(nrOf).sort()).toEqual([4, 5, 6]);
    expect(F['belowTip']!.events.map(nrOf)).toEqual([4]);
    expect(F['aboveOriginal']!.events.map(nrOf)).toEqual([4]);
    expect(F['belowBatchOriginal']!.events.map(nrOf).sort()).toEqual([5, 8]);
  });

  it('AC-O1a.1: the honest in-order batch (SP-6: offline 4–9 onto the tip at 3) is accepted, and replay applies it unchanged', async () => {
    const live = await acceptAndApply(w1, honest);
    const walk = await walkChain(live, ID.company, A);
    expect(walk.intact).toBe(true);
    expect(walk.segments[0]!.links.map((l) => Number(l.nr))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    // Wire order does not matter: the chain is followed by signature.
    expect((await verifySyncBatch(w1, batchOf([...honest].reverse()))).kind).toBe('ok');
  });

  describe('AC-O1a.2 SYNC_NOT_ON_TIP', () => {
    it('falsifier: an orphan (the batch omits its first link, 4)', () => check('orphan'));
    it('falsifier: a split upload sent out of order (7–9 before 4–6)', () => check('splitLateFirst'));
    it('falsifier: a rewind onto an older server signature (nr 4 chained onto nr 2)', () => check('rewind'));
    it('accepted neighbour: the same split sent in order (4–6, then 7–9) is accepted batch by batch', async () => {
      const live = await copyOf(w1);
      for (const part of [honest.filter((e) => nrOf(e) <= 6), honest.filter((e) => nrOf(e) >= 7)]) {
        expect((await verifySyncBatch(live, batchOf(part))).kind).toBe('ok');
        await replayEvents(live, ID.company, part);
      }
      expect((await walkChain(live, ID.company, A)).intact).toBe(true);
    });
    describe('F-1: only the register\'s single open segment may be extended', () => {
      it('falsifier: extending a closed segment\'s tip', () => check('closedTip'));
      it('falsifier: extending a closed and an open segment in one batch', () => check('closedAndOpen'));
      it('falsifier: the register has two open segments', () => check('twoOpenSegments'));
      it('accepted neighbour: extending the open re-seeded segment from its seed', () => check('openReseeded'));
    });
    describe('F-2: the fail-closed paths', () => {
      it('falsifier: a segment the server does not know', () => check('unknownSegment'));
      it('falsifier: a segment of another company', () => check('foreignSegment'));
      it('falsifier: an event naming another register than its segment\'s', () => check('registerMismatch'));
      it('falsifier: a server segment with two tips (an orphan replay accepted, D-323)', () => check('multiTipServer'));
    });
  });

  describe('AC-O1a.3 SYNC_CHAIN_BROKEN', () => {
    it('falsifier: a gap inside the batch (4, 5, 7, 8, 9 — 7 chains onto a signature nobody sent)', () => check('gap'));
    it('falsifier: a fork inside the batch (two writers\' links both claim the tip)', () => check('forkInBatch'));
    it('falsifier (F-2): the same event twice in one batch', () => check('duplicateEvent'));
    it('accepted neighbour: the unbroken 4–9', () => check('honest'));
  });

  describe('AC-O1a.4 SYNC_NR_NOT_INCREASING (D-319)', () => {
    it('falsifier: nr 4 → 6 → 5 along the chain', () => check('outOfOrder'));
    it('falsifier: the first link is below the server tip\'s nr (tip 5, batch 4)', () => check('belowTip'));
    it('falsifier (F-1): a re-seeded segment\'s first link takes a free nr (4) below the register\'s high-water mark (5)', () => check('reseededBelowHwm'));
    it('accepted neighbour: 4 → 6 → 8, increasing with gaps', () => check('gapped'));
    it('accepted neighbour (F-1): the re-seeded segment\'s first link above the high-water mark (6)', () => check('reseededAboveHwm'));
  });

  describe('AC-O1a.5 SYNC_CORRECTION_BELOW_ORIGINAL (RA-13)', () => {
    it('falsifier: a correction (B, nr 4) of an original on the server with a higher nr (A, 6)', () => check('belowServerOriginal'));
    it('falsifier: a correction (B, nr 5) of an original in the same batch (A, 8)', () => check('belowBatchOriginal'));
    it('accepted neighbour: a correction above its original (4 > 3) but below the server high-water mark (6) is ACCEPTED', async () => {
      const max = await F['aboveOriginal']!.server.query<{ m: string }>('SELECT max(nr::bigint)::text AS m FROM journal_transaction');
      expect(max[0]!.m).toBe('6');
      await check('aboveOriginal');
    });
  });

  describe('AC-O1a.6 SYNC_NR_TAKEN (D-329) and SYNC_ALREADY_APPLIED', () => {
    it('falsifier: SP-6\'s two-writer with the real counter — the server sold nr 4 for A while the till was offline', () => check('twoWriter'));
    it('falsifier: nr 4 taken on another register (B), so A\'s chain is still on its tip', () => check('takenOnB'));
    it('a re-send of an applied batch is SYNC_ALREADY_APPLIED (same event_id and signature), still thrown', () => check('alreadyApplied'));
    it('a batch whose collisions are not all itself stays SYNC_NR_TAKEN', () => check('appliedButTaken'));
    it('accepted neighbour: the same batch on the server that took nothing', () => check('honest'));
  });

  it('AC-O1a.7: an empty batch is accepted and issues no statement at all', async () => {
    const p = probe(w1);
    expect(await verifySyncBatch(p.db, batchOf([]))).toEqual({ kind: 'ok', transactions: 0, segments: 0 });
    expect(p.sql.length).toBe(0);
  });

  describe('AC-O1a.8: no signature is verified', () => {
    it('a batch whose last signature is garbage is still ACCEPTED (shape only; U-O1b verifies)', async () => {
      const last = honest.find((e) => nrOf(e) === 9)!;
      const payload = last.payload as { signature: string };
      const flipped = (payload.signature[0] === 'A' ? 'B' : 'A') + payload.signature.slice(1);
      const forged = { ...last, payload: { ...payload, signature: flipped } } as JournalEventRow;
      expect((await verifySyncBatch(w1, batchOf(honest.map((e) => (e === last ? forged : e))))).kind).toBe('ok');
    });
    it('the module says so, names U-O1b and B-saft-5, and imports nothing from signing', async () => {
      const source = await readFile(resolve(import.meta.dirname, '../../src/sync/verify-batch.ts'), 'utf8');
      const head = source.slice(0, source.indexOf('import '));
      expect(head).toMatch(/DOES NOT VERIFY SIGNATURES/);
      expect(head).toMatch(/U-O1b/);
      expect(head).toMatch(/B-saft-5/);
      expect(head).toMatch(/same database transaction as the replay/);
      const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      for (const forbidden of [/from '\.\.\/signing\//, /verifyAgainstCertificate/, /walkSegment/, /\b(INSERT|UPDATE|DELETE|TRUNCATE)\b/, /recordCorrection/]) {
        expect(code, String(forbidden)).not.toMatch(forbidden);
      }
    });
  });

  it('AC-O1a.9: every rebuildable fixture — refused where the rebuild refuses, and every accepted one rebuilds identically', async () => {
    // Self-contained (F-4): both verdicts are computed here, whatever ran before.
    const rows: string[] = [];
    let stricter = 0;
    for (const [name, f] of Object.entries(F)) {
      if (f.probe === undefined) continue;
      const verify = await verifySyncBatch(f.server, batchOf(f.events)).then(
        () => 'ok',
        (e: unknown) => (e instanceof SyncBatchRefusedError ? e.code : `threw: ${String(e)}`),
      );
      expect(verify, name).toBe(f.expected);
      if (verify === 'ok') {
        await acceptApplyRebuild(f.server, f.events);
        rows.push(`${name}: verify=ok | applied, rebuilt, identical`);
        continue;
      }
      const rebuild = await f.probe.rebuild(f.server, f.events);
      if (rebuild === 'ok') stricter += 1;
      rows.push(`${name}: verify=${verify} | rebuild=${rebuild}`);
    }
    say(`AC-O1a.9 agreement (${String(rows.length)} fixtures; ${String(stricter)} refused only by the verifier — stricter on chain shape and nr order, by design):\n  ${rows.map((r) => r.slice(0, 160)).join('\n  ')}`);
    expect(rows.length).toBe(16);
    // The rebuild-refused fixtures are pinned by their own reasons, so a change on either side shows here.
    for (const [name, pattern] of [
      ['rewind', /previous_signature_key/], ['forkInBatch', /previous_signature_key/], ['duplicateEvent', /duplicate-event-in-stream/],
      ['twoWriter', /duplicate-nr-in-stream/], ['takenOnB', /duplicate-nr-in-stream/], ['alreadyApplied', /duplicate-event-in-stream/],
      ['belowServerOriginal', /correction-precedes-its-original/], ['belowBatchOriginal', /correction-precedes-its-original/],
    ] as const) {
      expect(rows.find((r) => r.startsWith(`${name}:`)), name).toMatch(pattern);
    }
  }, 300_000);
});
