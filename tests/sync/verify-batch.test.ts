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
const agreement: { fixture: string; verify: string; rebuild: string }[] = [];

/**
 * AC-O1a.1/.9 for an accepted fixture: verified read-only on a copy of `server`, then applied by
 * `replayEvents`, then the copy is rebuilt from its own journal (`replayCompany`) into an empty store and
 * the projections, counts and counter agree (J-68: ingest and rebuild agree).
 */
async function acceptApplyRebuild(fixture: string, server: Db, events: readonly JournalEventRow[]): Promise<DbDriver> {
  const live = await copyOf(server);
  const p = probe(live);
  const verdict = await verifySyncBatch(p.db, batchOf(events));
  expect(verdict.kind).toBe('ok');
  expect(allSelects(p.sql)).toBe(true);
  const applied = await replayEvents(live, ID.company, events);
  expect(applied.eventsAppended).toBe(events.length); // applied unchanged, all of it
  const rebuilt = await storeLike(live);
  await replayCompany(live, rebuilt, ID.company);
  const [l, r] = [await state(live), await state(rebuilt)];
  expect(r).toEqual(l);
  agreement.push({ fixture, verify: 'ok', rebuild: 'ok' });
  return live;
}

// ---- the worlds ----------------------------------------------------------------------------------------

/** W1, register A (B provisioned, unused until AC-O1a.6): online 1–3 synced; the till offline sells 4–9. */
const W1 = {} as {
  server: DbDriver; honest: JournalEventRow[]; rewind: JournalEventRow[]; forkTen: JournalEventRow[];
  twoWriter: DbDriver; otherRegisterTook4: DbDriver; probe: RebuildProbe;
};
/** W2, register A: nr order along the chain (D-319). */
const W2 = {} as { server: DbDriver; outOfOrder: JournalEventRow[]; gapped: JournalEventRow[]; tipServer: DbDriver; belowTip: JournalEventRow[]; probe: RebuildProbe };
/** W3, registers A and B: corrections (RA-13). Server holds A:1, B:2, A:3, A:6 (4–5 are B's offline numbers). */
const W3 = {} as { server: DbDriver; aboveOriginal: JournalEventRow[]; belowServerOriginal: JournalEventRow[]; belowBatchOriginal: JournalEventRow[]; probe: RebuildProbe };

beforeAll(async () => {
  if (ON_PG) return;

  // -- W1 ---------------------------------------------------------------------------------------------
  const till1 = await migratedDb({ withSecondRegister: true });
  await sell(till1, A, 0x1, 1);
  W1.server = await storeLike(till1);
  await sell(till1, A, 0x1, 2);
  await sync(W1.server, till1);
  const tillOld = await copyOf(W1.server); // a till that will rewind onto nr 2's signature
  await sell(till1, A, 0x1, 3);
  await sync(W1.server, till1);
  const tillFork = await copyOf(W1.server); // a second writer chaining onto the same tip
  for (let nr = 4; nr <= 9; nr += 1) await sell(till1, A, 0x1, nr);
  await sell(tillOld, A, 0x2, 4);
  await sell(tillFork, A, 0x3, 10);
  W1.honest = await delta(till1, W1.server);
  W1.rewind = await delta(tillOld, W1.server);
  W1.forkTen = await delta(tillFork, W1.server);
  // SP-6's two-writer with the REAL counter: the server sells for A while the till is offline -> nr 4.
  W1.twoWriter = await copyOf(W1.server);
  expect((await sell(W1.twoWriter, A, 0x4, undefined, 4)).nr).toBe('4');
  // The same number taken on ANOTHER register, so the chain rules cannot be what refuses.
  W1.otherRegisterTook4 = await copyOf(W1.server);
  expect((await sell(W1.otherRegisterTook4, B, 0x5, undefined, 4)).nr).toBe('4');
  W1.probe = new RebuildProbe(W1.server);

  // -- W2 ---------------------------------------------------------------------------------------------
  const till2 = await migratedDb();
  await sell(till2, A, 0x6, 1);
  W2.server = await storeLike(till2);
  await sell(till2, A, 0x6, 2);
  await sell(till2, A, 0x6, 3);
  await sync(W2.server, till2);
  const tillX = await copyOf(W2.server);
  for (const nr of [4, 6, 5]) await sell(tillX, A, 0x7, nr);
  const tillY = await copyOf(W2.server);
  for (const nr of [4, 6, 8]) await sell(tillY, A, 0x8, nr);
  W2.outOfOrder = await delta(tillX, W2.server);
  W2.gapped = await delta(tillY, W2.server);
  // The tip link itself: the server's tip is nr 5; the till then sells nr 4 onto it.
  const till3 = await migratedDb();
  await sell(till3, A, 0x9, 1);
  W2.tipServer = await storeLike(till3);
  await sell(till3, A, 0x9, 5);
  await sync(W2.tipServer, till3);
  await sell(till3, A, 0x9, 4);
  W2.belowTip = await delta(till3, W2.tipServer);
  W2.probe = new RebuildProbe(W2.server);

  // -- W3 ---------------------------------------------------------------------------------------------
  const till4 = await migratedDb({ withSecondRegister: true });
  await sell(till4, A, 0xa, 1);
  await sell(till4, B, 0xa, 2);
  W3.server = await storeLike(till4);
  const a3 = await sell(till4, A, 0xa, 3);
  const a6 = await sell(till4, A, 0xa, 6);
  await sync(W3.server, till4);
  const c1 = await copyOf(W3.server);
  await cancel(c1, B, 0xb, 4, a3); // above its original (3), below the server's high-water mark (6)
  W3.aboveOriginal = await delta(c1, W3.server);
  const c2 = await copyOf(W3.server);
  await cancel(c2, B, 0xc, 4, a6); // 4 <= 6, original on the server
  W3.belowServerOriginal = await delta(c2, W3.server);
  const c3 = await copyOf(W3.server);
  const a8 = await sell(c3, A, 0xd, 8);
  await cancel(c3, B, 0xd, 5, a8); // 5 <= 8, original in the same batch
  W3.belowBatchOriginal = await delta(c3, W3.server);
  W3.probe = new RebuildProbe(W3.server);
}, 300_000);

afterAll(async () => {
  if (agreement.length > 0) say('AC-O1a.9 agreement table:\n' + agreement.map((a) => `  ${a.fixture}: verify=${a.verify} | rebuild=${a.rebuild}`).join('\n'));
  await closeAll();
});

if (ON_PG) process.stderr.write(`\n[U-O1a ${LEG}] *** SKIPPED on the Postgres leg: needs several coexisting stores; freshTestDb resets one shared DB. PG17-UNPROVEN. ***\n\n`);

/** A refused fixture: AC-O1a.7 on it, and its rebuild verdict recorded for AC-O1a.9. */
async function refusedFixture(
  fixture: string, server: Db, probe: RebuildProbe, events: readonly JournalEventRow[],
  code: SyncRefusalCode, subject: { cashRegisterId: string; nr: string },
): Promise<string> {
  await expectRefused(server, events, code, subject);
  const rebuild = await probe.rebuild(server, events);
  agreement.push({ fixture, verify: code, rebuild: rebuild === 'ok' ? 'ok' : rebuild.slice(0, 140) });
  return rebuild;
}

describe.skipIf(ON_PG)(`U-O1a — verifySyncBatch [${LEG}]`, () => {
  it('fixtures are what they claim (nrs in each upload)', () => {
    expect(W1.honest.map(nrOf)).toEqual([4, 5, 6, 7, 8, 9]);
    expect(W1.rewind.map(nrOf)).toEqual([4]);
    expect(W1.forkTen.map(nrOf)).toEqual([10]);
    expect(W2.outOfOrder.map(nrOf).sort()).toEqual([4, 5, 6]);
    expect(W2.belowTip.map(nrOf)).toEqual([4]);
    expect(W3.aboveOriginal.map(nrOf)).toEqual([4]);
    expect(W3.belowBatchOriginal.map(nrOf).sort()).toEqual([5, 8]);
  });

  it('AC-O1a.1: the honest in-order batch (SP-6: offline 4–9 onto the tip at 3) is accepted, and replay applies it unchanged', async () => {
    const live = await acceptApplyRebuild('AC-O1a.1 honest 4–9', W1.server, W1.honest);
    const walk = await walkChain(live, ID.company, A);
    expect(walk.intact).toBe(true);
    expect(walk.segments[0]!.links.map((l) => Number(l.nr))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    // Wire order does not matter: the chain is followed by signature.
    expect((await verifySyncBatch(W1.server, batchOf([...W1.honest].reverse()))).kind).toBe('ok');
  });

  describe('AC-O1a.2 SYNC_NOT_ON_TIP', () => {
    it('falsifier: an orphan (the batch omits its first link, 4)', async () => {
      await refusedFixture('AC-O1a.2 orphan 5–9', W1.server, W1.probe, W1.honest.filter((e) => nrOf(e) !== 4), 'SYNC_NOT_ON_TIP', { cashRegisterId: A, nr: '5' });
    });
    it('falsifier: a split upload sent out of order (7–9 before 4–6)', async () => {
      await refusedFixture('AC-O1a.2 split, 7–9 first', W1.server, W1.probe, W1.honest.filter((e) => nrOf(e) >= 7), 'SYNC_NOT_ON_TIP', { cashRegisterId: A, nr: '7' });
    });
    it('falsifier: a rewind onto an older server signature (nr 4 chained onto nr 2)', async () => {
      const rebuild = await refusedFixture('AC-O1a.2 rewind onto 2', W1.server, W1.probe, W1.rewind, 'SYNC_NOT_ON_TIP', { cashRegisterId: A, nr: '4' });
      expect(rebuild).toMatch(/previous_signature|chain/); // the rebuild refuses it too (segment fork key)
    });
    it('accepted neighbour: the same split sent in order (4–6, then 7–9) is accepted batch by batch', async () => {
      const live = await copyOf(W1.server);
      for (const part of [W1.honest.filter((e) => nrOf(e) <= 6), W1.honest.filter((e) => nrOf(e) >= 7)]) {
        expect((await verifySyncBatch(live, batchOf(part))).kind).toBe('ok');
        await replayEvents(live, ID.company, part);
      }
      expect((await walkChain(live, ID.company, A)).intact).toBe(true);
      expect(await state(live)).toEqual(await state(await acceptApplyRebuild('AC-O1a.2 split in order (as one)', W1.server, W1.honest)));
    });
  });

  describe('AC-O1a.3 SYNC_CHAIN_BROKEN', () => {
    it('falsifier: a gap inside the batch (4, 5, 7, 8, 9 — 7 chains onto a signature nobody sent)', async () => {
      await refusedFixture('AC-O1a.3 gap at 6', W1.server, W1.probe, W1.honest.filter((e) => nrOf(e) !== 6), 'SYNC_CHAIN_BROKEN', { cashRegisterId: A, nr: '7' });
    });
    it('falsifier: a fork inside the batch (two writers\' links both claim the tip)', async () => {
      const rebuild = await refusedFixture('AC-O1a.3 in-batch fork 4 / 10', W1.server, W1.probe, [W1.honest.find((e) => nrOf(e) === 4)!, ...W1.forkTen], 'SYNC_CHAIN_BROKEN', { cashRegisterId: A, nr: '10' });
      expect(rebuild).toMatch(/previous_signature|chain/);
    });
    it('accepted neighbour: the unbroken 4–9 (AC-O1a.1)', async () => {
      expect((await verifySyncBatch(W1.server, batchOf(W1.honest))).kind).toBe('ok');
    });
  });

  describe('AC-O1a.4 SYNC_NR_NOT_INCREASING (D-319)', () => {
    it('falsifier: nr 4 → 6 → 5 along the chain', async () => {
      await refusedFixture('AC-O1a.4 4→6→5', W2.server, W2.probe, W2.outOfOrder, 'SYNC_NR_NOT_INCREASING', { cashRegisterId: A, nr: '5' });
    });
    it('falsifier: the first link is below the server tip\'s nr (tip 5, batch 4)', async () => {
      await refusedFixture('AC-O1a.4 below tip', W2.tipServer, new RebuildProbe(W2.tipServer), W2.belowTip, 'SYNC_NR_NOT_INCREASING', { cashRegisterId: A, nr: '4' });
    });
    it('accepted neighbour: 4 → 6 → 8, increasing with gaps (gaps per register are normal)', async () => {
      await acceptApplyRebuild('AC-O1a.4 4→6→8', W2.server, W2.gapped);
    });
  });

  describe('AC-O1a.5 SYNC_CORRECTION_BELOW_ORIGINAL (RA-13)', () => {
    it('falsifier: a correction (B, nr 4) of an original on the server with a higher nr (A, 6)', async () => {
      const rebuild = await refusedFixture('AC-O1a.5 below server original', W3.server, W3.probe, W3.belowServerOriginal, 'SYNC_CORRECTION_BELOW_ORIGINAL', { cashRegisterId: B, nr: '4' });
      expect(rebuild).toMatch(/correction-precedes-its-original/);
    });
    it('falsifier: a correction (B, nr 5) of an original in the same batch (A, 8)', async () => {
      const rebuild = await refusedFixture('AC-O1a.5 below batch original', W3.server, W3.probe, W3.belowBatchOriginal, 'SYNC_CORRECTION_BELOW_ORIGINAL', { cashRegisterId: B, nr: '5' });
      expect(rebuild).toMatch(/correction-precedes-its-original/);
    });
    it('accepted neighbour: a correction above its original (4 > 3) but below the server high-water mark (6) is ACCEPTED', async () => {
      const max = await W3.server.query<{ m: string }>('SELECT max(nr::bigint)::text AS m FROM journal_transaction');
      expect(max[0]!.m).toBe('6');
      await acceptApplyRebuild('AC-O1a.5 above original, below HWM', W3.server, W3.aboveOriginal);
    });
  });

  describe('AC-O1a.6 SYNC_NR_TAKEN (D-329)', () => {
    it('falsifier: SP-6\'s two-writer with the real counter — the server sold nr 4 for A while the till was offline', async () => {
      const rebuild = await refusedFixture('AC-O1a.6 two-writer, real counter', W1.twoWriter, W1.probe, W1.honest, 'SYNC_NR_TAKEN', { cashRegisterId: A, nr: '4' });
      expect(rebuild).toMatch(/duplicate-nr-in-stream/);
    });
    it('falsifier: nr 4 taken on another register (B), so A\'s chain is still on its tip', async () => {
      const rebuild = await refusedFixture('AC-O1a.6 taken on B', W1.otherRegisterTook4, W1.probe, W1.honest, 'SYNC_NR_TAKEN', { cashRegisterId: A, nr: '4' });
      expect(rebuild).toMatch(/duplicate-nr-in-stream/);
    });
    it('accepted neighbour: the same batch on the server that took nothing (AC-O1a.1)', async () => {
      expect((await verifySyncBatch(W1.server, batchOf(W1.honest))).kind).toBe('ok');
    });
  });

  it('AC-O1a.7: an empty batch is accepted and reads nothing it need not', async () => {
    expect(await verifySyncBatch(W1.server, batchOf([]))).toEqual({ kind: 'ok', transactions: 0, segments: 0 });
  });

  describe('AC-O1a.8: no signature is verified', () => {
    it('a batch whose last signature is garbage is still ACCEPTED (shape only; U-O1b verifies)', async () => {
      const last = W1.honest.find((e) => nrOf(e) === 9)!;
      const payload = last.payload as { signature: string };
      const flipped = (payload.signature[0] === 'A' ? 'B' : 'A') + payload.signature.slice(1);
      const forged = { ...last, payload: { ...payload, signature: flipped } } as JournalEventRow;
      const events = W1.honest.map((e) => (e === last ? forged : e));
      expect((await verifySyncBatch(W1.server, batchOf(events))).kind).toBe('ok');
    });
    it('the module says so, names U-O1b and B-saft-5, and imports nothing from signing', async () => {
      const source = await readFile(resolve(import.meta.dirname, '../../src/sync/verify-batch.ts'), 'utf8');
      const head = source.slice(0, source.indexOf('import '));
      expect(head).toMatch(/DOES NOT VERIFY SIGNATURES/);
      expect(head).toMatch(/U-O1b/);
      expect(head).toMatch(/B-saft-5/);
      const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      for (const forbidden of [/from '\.\.\/signing\//, /verifyAgainstCertificate/, /walkSegment/, /\b(INSERT|UPDATE|DELETE|TRUNCATE)\b/, /recordCorrection/]) {
        expect(code, String(forbidden)).not.toMatch(forbidden);
      }
    });
  });

  it('AC-O1a.9: every refused fixture the rebuild also refuses is refused by both; every accepted fixture rebuilds identically', () => {
    // Accepted fixtures were rebuilt and compared inside acceptApplyRebuild. Here, the implication in the
    // other direction: nothing the rebuild refuses was accepted by the verifier.
    expect(agreement.length).toBeGreaterThanOrEqual(13);
    for (const row of agreement) {
      if (row.rebuild !== 'ok') expect(row.verify, row.fixture).not.toBe('ok');
    }
    say(`${String(agreement.filter((a) => a.verify !== 'ok' && a.rebuild === 'ok').length)} refused fixture(s) the rebuild alone would accept (the verifier is stricter on chain shape and nr order, by design)`);
  });
});
