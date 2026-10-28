/**
 * SP-6 (PLAN `.planning/offline-numbering/PLAN.md` §7 "SP-6", RA-1, RA-6, RA-8, RA-10; J-64, J-66; D-322,
 * D-326/D-327): single-register offline across a day boundary. TEST-ONLY, in-process, dev key only. NO sync
 * protocol, NO till-owned-CVR flag and NO day-close rule is built here: those are U-O1/U-O2.
 *
 * One register (A) owns its CVR's counter (J-64): EVERY sale is finalised on the till store, and the server
 * only ever receives them through the real `replayEvents`. The `nr`s come from one TEST-ONLY scripted queue
 * behind the frozen `NumberAllocator` port (J-70, RA-6), standing in for the till's own counter.
 *
 * The dates: D = 2026-06-10, D+1 = 2026-06-11, Europe/Copenhagen CEST (UTC+2) on both. No DST change: 2026's
 * transitions are 2026-03-29 and 2026-10-25 (`tests/core/finalise-time.test.ts`).
 *   - online on D (synced right away): nr 1 10:00, nr 2 14:00, nr 3 20:00 local;
 *   - the till goes offline at 23:30 on D and sells nr 4 23:30, 5 23:45, 6 23:59 (D), 7 00:00, 8 00:15,
 *     9 00:30 (D+1), then syncs;
 *   - back online on D+1: nr 10 09:00 local, synced right away.
 *
 * Postgres leg: `freshTestDb` resets ONE shared database, so two stores cannot coexist; the file skips
 * LOUDLY there. Gate B skips LOUDLY without `PYTHON_V109`, and its legs are then UNPROVEN.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { asConsecutiveNumber, asTransId } from '../../src/contract/types';
import { finaliseSale } from '../../src/core/finalise';
import { readReplayStream, replayEvents, type ReplayResult } from '../../src/core/replay';
import type { Db, DbDriver } from '../../src/db/port';
import { saftFileName } from '../../src/export/file-name';
import { PENDING_ADVISOR_MAPPING, type SaftCodeMapping } from '../../src/export/mapping-defaults';
import type { SaftExportRequest } from '../../src/export/types';
import { exportSaft } from '../../src/export/write';
import type { JournalEventRow } from '../../src/journal/repository';
import type { CounterNumberAllocator } from '../../src/numbering/counter-allocator';
import { computeZReportCore, type ZReportCore } from '../../src/reports/z-report';
import { walkChain } from '../../src/signing/chain';
import { aSale, closeAll, CVR, deps, eventId, ID, LEG, migratedDb, REGISTER_ID } from '../core/finalise-fixture';
import { buildTestOnlyMasterData } from '../export/fixtures/TEST-ONLY-master-data';
import { gateBMode, gateBViolations, runV109, type V109Report } from '../export/support/v109-gate';
import { validateSaftXsd } from '../export/support/xsd-gate';
import { freshTestDb } from '../support/db-handles';

const say = (...parts: unknown[]): void => console.log(`[SP-6 ${LEG}]`, ...parts);
const A = ID.register;
const MASTER = buildTestOnlyMasterData({
  locationIds: [ID.location], empIds: ['1002'], artIds: ['COFFEE'], lineTypes: ['article'], paymentTypes: ['101'], vatCodes: ['VAT2500'],
});
/** RA-10: scope set EXPLICITLY (both open as S5-5), not inherited from the default. */
const MAPPING: SaftCodeMapping = { ...PENDING_ADVISOR_MAPPING, scope: { includeTraining: true, includeVoided: true } };
const D = '2026-06-10';
const D1 = '2026-06-11';
const CREATED = new Date('2026-06-12T08:00:00.000Z');
const DAY_D: SaftExportRequest = { companyId: ID.company, fromDate: D, toDate: D, createdAt: CREATED };
const DAY_D1: SaftExportRequest = { companyId: ID.company, fromDate: D1, toDate: D1, createdAt: CREATED };
/** Copenhagen local time on D (+0) or D+1 (+1), CEST = UTC+2 on both days. */
const local = (dayOffset: 0 | 1, h: number, m: number): Date => new Date(Date.UTC(2026, 5, 10 + dayOffset, h - 2, m));

type Sale = readonly [nr: number, when: Date];
const ONLINE_D: readonly Sale[] = [[1, local(0, 10, 0)], [2, local(0, 14, 0)], [3, local(0, 20, 0)]];
const OFFLINE: readonly Sale[] = [
  [4, local(0, 23, 30)], [5, local(0, 23, 45)], [6, local(0, 23, 59)],
  [7, local(1, 0, 0)], [8, local(1, 0, 15)], [9, local(1, 0, 30)],
];
const ONLINE_D1: readonly Sale[] = [[10, local(1, 9, 0)]];
const ALL = [...ONLINE_D, ...OFFLINE, ...ONLINE_D1];

/** TEST-ONLY scripted queue (RA-6): the till's own counter. `allocate` gets no event id, so it is a queue. */
function queueAllocator(nrs: readonly number[]): CounterNumberAllocator & { remaining: () => number; allocated: () => number } {
  const queue = [...nrs];
  let allocated = 0;
  return {
    async allocate() {
      const next = queue.shift();
      if (next === undefined) throw new Error('scripted allocator: queue exhausted');
      allocated += 1;
      return asConsecutiveNumber(String(next));
    },
    remaining: () => queue.length,
    allocated: () => allocated,
  };
}
/** TEST-ONLY: hands out exactly `nr`, once — the falsifier's second writer. */
const one = (nr: number): CounterNumberAllocator => {
  let used = false;
  return { async allocate() { if (used) throw new Error('scripted allocator: already used'); used = true; return asConsecutiveNumber(String(nr)); } };
};

const idOf = (nr: number, prefix = 0x1): ReturnType<typeof eventId> => eventId(((prefix << 8) + nr).toString(16));
let threw = 0;
/** Finalises on `db`; `now` is the sale's own instant (the till's clock), so `finalisedAt` never precedes it. */
async function sell(db: DbDriver, allocator: CounterNumberAllocator, sales: readonly Sale[], prefix = 0x1): Promise<void> {
  for (const [nr, when] of sales) {
    const id = idOf(nr, prefix);
    try {
      const r = await finaliseSale(db, deps({ allocator, now: () => when }), aSale({ eventId: id, transId: asTransId(String(id)), cashRegisterId: A, occurredAt: when }));
      expect(r.nr).toBe(String(nr));
    } catch (e) {
      threw += 1;
      throw e;
    }
  }
}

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
const sync = (target: Db, events: readonly JournalEventRow[]): Promise<ReplayResult> => replayEvents(target, ID.company, events);
const refusal = (p: Promise<unknown>): Promise<string> =>
  p.then(() => { throw new Error('expected a refusal'); }, (e: unknown) => (e instanceof Error ? e.message : String(e)));
/** D-322: what refuses a same-segment second writer. */
const FORK_CONSTRAINT = 'journal_transaction_chain_segment_id_previous_signature_key';
const NR_CONSTRAINT = 'journal_transaction_company_id_nr_key';
const rowCount = async (db: Db): Promise<number> =>
  Number((await db.query<{ n: string }>('SELECT count(*)::text AS n FROM journal_transaction'))[0]!.n);
const counter = async (db: Db): Promise<string | undefined> =>
  (await db.query<{ v: string }>('SELECT next_value::text AS v FROM consecutive_number_counter WHERE company_id = $1', [ID.company]))[0]?.v;
const chainNrs = async (db: Db): Promise<{ nrs: number[]; intact: boolean }> => {
  const walk = await walkChain(db, ID.company, A);
  expect(walk.segments).toHaveLength(1);
  return { nrs: walk.segments[0]!.links.map((l) => Number(l.nr)), intact: walk.intact && walk.transactionCount === walk.segments[0]!.links.length };
};
const z = (db: DbDriver, businessDate: string): Promise<ZReportCore> => computeZReportCore(db, { companyId: ID.company, cashRegisterId: A, businessDate });
/** bigint-safe, for recording and comparing reports. */
const plain = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_, x: unknown) => (typeof x === 'bigint' ? `${x.toString()}n` : x)));
const ctNrs = (xml: string): number[] => [...xml.matchAll(/<cashtransaction>\s*<nr>([^<]*)<\/nr>/g)].map((m) => Number(m[1]));
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);
async function exportXml(db: DbDriver, req: SaftExportRequest): Promise<string> {
  const r = await exportSaft(db, req, MASTER, MAPPING);
  if (r.kind !== 'xml') throw new Error(`expected XML, got gaps: ${JSON.stringify(r.gaps)}`);
  return r.xml;
}

// ---- the scenario ---------------------------------------------------------------------------------------
const ON_PG = LEG !== 'PGlite';
let work: string | undefined;
let till: DbDriver;
let server: DbDriver;
let allocator: ReturnType<typeof queueAllocator>;
let beforeOffline: JournalEventRow[];
let offlineStream: JournalEventRow[];
let zBefore: { d: ZReportCore; d1: ZReportCore };
let zAfter: { d: ZReportCore; d1: ZReportCore };
let serverRowsWhileOffline: number;
let counterAfterOfflineSync: string | undefined;
let xmlD: string;
let xmlD1: string;

beforeAll(async () => {
  if (ON_PG) return;
  work = mkdtempSync(join(tmpdir(), 'saft-sp6-'));
  allocator = queueAllocator(ALL.map(([nr]) => nr));
  till = await migratedDb();
  // The till opens A's chain segment with its first sale; the server is provisioned from the till's master data.
  await sell(till, allocator, [ONLINE_D[0]!]);
  server = await storeLike(till);
  await sync(server, await stream(till));
  await sell(till, allocator, ONLINE_D.slice(1));
  beforeOffline = await stream(till);
  await sync(server, beforeOffline);

  // 23:30 on D: the till goes offline. The server's view of D (and D+1) at that moment.
  zBefore = { d: await z(server, D), d1: await z(server, D1) };
  await sell(till, allocator, OFFLINE);
  serverRowsWhileOffline = await rowCount(server);
  offlineStream = await stream(till);
  await sync(server, offlineStream);
  counterAfterOfflineSync = await counter(server);
  zAfter = { d: await z(server, D), d1: await z(server, D1) };

  // Back online on D+1.
  await sell(till, allocator, ONLINE_D1);
  await sync(server, await stream(till));
  xmlD = await exportXml(server, DAY_D);
  xmlD1 = await exportXml(server, DAY_D1);
}, 240_000);

afterAll(async () => {
  await closeAll();
  if (work !== undefined && process.env['SP6_KEEP_XML'] === undefined) rmSync(work, { recursive: true, force: true });
});

if (ON_PG) process.stderr.write(`\n[SP-6 ${LEG}] *** SKIPPED on the Postgres leg: needs two coexisting stores; freshTestDb resets one shared DB. ***\n\n`);

describe.skipIf(ON_PG)(`SP-6 — single-register offline across a day boundary [${LEG}]`, () => {
  it('AC-SP1.8 hygiene (RA-6): the queue is empty, no finalisation threw, rows = allocated on till and server', async () => {
    expect([allocator.remaining(), allocator.allocated(), threw]).toEqual([0, ALL.length, 0]);
    expect(await rowCount(till)).toBe(ALL.length);
    expect(await rowCount(server)).toBe(ALL.length);
    expect(serverRowsWhileOffline).toBe(ONLINE_D.length); // the server saw nothing of the offline run before sync
  });

  it('the chain on the server is the till\'s, intact, nr strictly increasing (D-319)', async () => {
    const s = await chainNrs(server);
    const t = await chainNrs(till);
    expect(s).toEqual({ nrs: range(1, 10), intact: true });
    expect(t).toEqual(s);
  });

  it('AC-SP6.1: the server\'s exports of D and D+1 are gate-A valid, each nr-continuous, and contiguous across midnight', async () => {
    say(`D ${D}: nr ${JSON.stringify(ctNrs(xmlD))}; D+1 ${D1}: nr ${JSON.stringify(ctNrs(xmlD1))}`);
    expect(ctNrs(xmlD)).toEqual(range(1, 6)); // 23:59 local on D is nr 6
    expect(ctNrs(xmlD1)).toEqual(range(7, 10)); // 00:00 local on D+1 is nr 7
    expect([...ctNrs(xmlD), ...ctNrs(xmlD1)]).toEqual(range(1, 10));
    expect(xmlD).toContain(`<registerID>${REGISTER_ID}</registerID>`);
    expect(xmlD1).toContain('<transDate>2026-06-11</transDate>');
    expect(xmlD1).not.toContain('<transDate>2026-06-10</transDate>');
    for (const xml of [xmlD, xmlD1]) expect(await validateSaftXsd(xml)).toEqual({ valid: true, errors: [] });
  });

  it('AC-SP6.2 (characterised, evidence for U-O2): the server\'s Z core for D before sync differs from after', () => {
    say('Z(D) on the server BEFORE the offline sync:', JSON.stringify(plain(zBefore.d)));
    say('Z(D) on the server AFTER  the offline sync:', JSON.stringify(plain(zAfter.d)));
    say('Z(D+1) before:', JSON.stringify(plain(zBefore.d1)), 'after (pre-nr-10):', JSON.stringify(plain(zAfter.d1)));
    expect(plain(zBefore.d)).not.toEqual(plain(zAfter.d));
    // The difference, recorded: the three offline sales on D (23:30, 23:45, 23:59) arrive only at sync.
    const t = (r: ZReportCore) => r.totals.map((x) => ({ count: x.sales.count, incl: x.sales.inclMinor, net: x.net.inclMinor, n: x.journalTransactionCount }));
    expect(t(zBefore.d)).toEqual([{ count: 3, incl: 37_500n, net: 37_500n, n: 3 }]);
    expect(t(zAfter.d)).toEqual([{ count: 6, incl: 75_000n, net: 75_000n, n: 6 }]);
    expect(zBefore.d.tenders.map((x) => [x.paymentType, x.net.count, x.net.amountMinor])).toEqual([['101', 3, 37_500n]]);
    expect(zAfter.d.tenders.map((x) => [x.paymentType, x.net.count, x.net.amountMinor])).toEqual([['101', 6, 75_000n]]);
    expect(zBefore.d.vatRates.map((v) => [v.net.exclMinor, v.net.vatMinor])).toEqual([[30_000n, 7_500n]]);
    expect(zAfter.d.vatRates.map((v) => [v.net.exclMinor, v.net.vatMinor])).toEqual([[60_000n, 15_000n]]);
    // D+1 before sync: no rows at all on the server — an empty core, not a refusal.
    expect([zBefore.d1.totals, zBefore.d1.tenders, zBefore.d1.vatRates]).toEqual([[], [], []]);
    expect(t(zAfter.d1)).toEqual([{ count: 3, incl: 37_500n, net: 37_500n, n: 3 }]);
  });

  it('AC-SP6.2: after sync the server\'s Z core for D equals the till\'s own', async () => {
    expect(plain(await z(server, D))).toEqual(plain(await z(till, D)));
    expect(plain(await z(server, D1))).toEqual(plain(await z(till, D1)));
  });

  it('observed: replay advances the SERVER\'s counter for the till-owned CVR to max(nr)+1 (U-O2 must forbid its use, J-64)', async () => {
    expect(counterAfterOfflineSync).toBe('10');
    expect(await counter(server)).toBe('11');
  });

  it('AC-SP6.3: the server finalising for A while the till is offline is refused at sync by the segment constraint (D-322; nr forced to 100 to isolate it — see the real-counter test)', async () => {
    const db = await storeLike(server);
    await sync(db, beforeOffline);
    // A second writer on A: chains onto nr 3, as the till's nr 4 does. A nr outside the till's run (100), so
    // only the chain constraint can fire.
    await sell(db, one(100), [[100, local(0, 23, 40)]], 0x9);
    const before = await rowCount(db);
    const err = await refusal(sync(db, offlineStream));
    say('two-writer sync refused:', err.split('\n')[0]);
    expect(err).toContain(FORK_CONSTRAINT);
    expect(await rowCount(db)).toBe(before);
    expect(await chainNrs(db)).toEqual({ nrs: [1, 2, 3, 100], intact: true });
  });

  it('AC-SP6.3 (characterised): with the server\'s REAL counter the second writer takes nr 4, the till\'s own; record which constraint fires (PGlite-only; PG17 order unproven)', async () => {
    const db = await storeLike(server);
    await sync(db, beforeOffline);
    expect(await counter(db)).toBe('4'); // replay left the counter at max+1, so the server WILL allocate 4
    const id = idOf(4, 0x9);
    const r = await finaliseSale(db, deps({ now: () => local(0, 23, 40) }), aSale({ eventId: id, transId: asTransId(String(id)), cashRegisterId: A, occurredAt: local(0, 23, 40) }));
    expect(r.nr).toBe('4');
    const err = await refusal(sync(db, offlineStream));
    const fired = [FORK_CONSTRAINT, NR_CONSTRAINT].filter((c) => err.includes(c));
    say('two-writer sync with a duplicate nr refused by (PGlite-only; PG17 order unproven):', JSON.stringify(fired), '|', err.split('\n')[0]);
    expect(fired).toEqual([NR_CONSTRAINT]); // observed on PGlite: the duplicate nr fires first, not the chain constraint
    expect(await chainNrs(db)).toEqual({ nrs: [1, 2, 3, 4], intact: true });
  });
});

const mode = gateBMode();
if (mode.kind === 'skip') process.stderr.write(`\n[SP-6 ${LEG}] *** GATE B (v1.0.9) SKIPPED for AC-SP6.1: ${mode.reason}. UNPROVEN. ***\n\n`);

const gate = async (label: string, xml: string): Promise<V109Report> => {
  const dir = mkdtempSync(join(work!, `${label}-`));
  const path = join(dir, saftFileName(CVR, CREATED));
  writeFileSync(path, xml, 'utf8');
  const report = await runV109(path);
  say(`${label}: exit=${String(report.exitStatus)} findings=${report.findings.length} network=${JSON.stringify(report.networkAttempts)}`);
  for (const f of report.findings) if (f.status !== 'OK') say(`   v1.0.9 [${f.check}] status=${f.status} type=${f.type} element=${f.element} row=${f.row}`);
  expect(report.networkAttempts).toEqual([]);
  return report;
};

describe.runIf(!ON_PG && mode.kind === 'run')(`SP-6 — gate B (v1.0.9) [${LEG}]`, () => {
  it('AC-SP6.1: the server\'s export of D passes gate B', async () => {
    expect(gateBViolations(await gate('day-D', xmlD))).toEqual([]);
  }, 300_000);

  it('AC-SP6.1: the server\'s export of D+1 passes gate B (its first signature is taken as the start, RA-1, so the 6→7 link is covered only by walkChain above)', async () => {
    expect(gateBViolations(await gate('day-D1', xmlD1))).toEqual([]);
  }, 300_000);
});
