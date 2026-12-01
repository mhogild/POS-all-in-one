/**
 * SP-3 (PLAN `.planning/offline-numbering/PLAN.md` §2 "S-3", renamed SP-3 by RA-5; J-65, D-318, D-319): replay
 * over interleaved synced data. TEST-ONLY, in-process, dev key only. NO lease or sync protocol and NO
 * mitigation is built here (B-saft-4 / S-1 is the human's).
 *
 * The day, on one CVR with registers A, B (offline-capable) and C (online only):
 *   - online on the server, real counter allocator: A 1, B 2, C 3 (08:00–08:10);
 *   - "lease grant" (a TEST-ONLY counter bump to 11, standing in for a lease server): A holds 4–7, B 8–10;
 *   - till A and till B go offline and sell from their leases (10:00–10:06), each through the real
 *     `finaliseSale` with a one-number scripted allocator behind the frozen port (J-70, RA-6);
 *   - meanwhile C sells ONLINE with the real counter: 11 at 09:15, 12 at 09:45 — higher `nr`, EARLIER time;
 *   - the tills sync (the real `replayEvents`) in three different orders, each out of `nr` order;
 *   - after sync the server records a full cancellation of A's offline nr 5, allocated from the TOP (J-65): 13.
 * The reference is an all-online run of the same sales, finalised in `nr` order with the real counter.
 *
 * Postgres leg: `freshTestDb` resets ONE shared database, so several stores cannot coexist; the file skips
 * LOUDLY there. Gate B skips LOUDLY without `PYTHON_V109`, and its leg is then UNPROVEN.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { asConsecutiveNumber, asPaymentType, asTransId, type EventId, type MinorUnits } from '../../src/contract/types';
import { recordCorrection, type RecordCorrectionInput } from '../../src/core/correction';
import { finaliseSale } from '../../src/core/finalise';
import { projectionDump } from '../../src/core/projections';
import { readReplayStream, replayEvents, TRANSACTION_BEARING_EVENT_TYPES, type ReplayResult } from '../../src/core/replay';
import type { Db, DbDriver } from '../../src/db/port';
import { saftFileName } from '../../src/export/file-name';
import { PENDING_ADVISOR_MAPPING } from '../../src/export/mapping-defaults';
import type { SaftExportRequest } from '../../src/export/types';
import { exportSaft } from '../../src/export/write';
import type { JournalEventRow } from '../../src/journal/repository';
import type { CounterNumberAllocator } from '../../src/numbering/counter-allocator';
import { computeZReportCore } from '../../src/reports/z-report';
import { walkChain } from '../../src/signing/chain';
import { aSale, closeAll, CVR, deps, devKey, DKK, eventId, ID, installSigningKey, KEY_VERSION, LEG, migratedDb } from '../core/finalise-fixture';
import { correctionGrant } from '../core/correction-fixture';
import { buildTestOnlyMasterData } from '../export/fixtures/TEST-ONLY-master-data';
import { gateBMode, gateBViolations, runV109 } from '../export/support/v109-gate';
import { validateSaftXsd } from '../export/support/xsd-gate';
import { freshTestDb } from '../support/db-handles';
import { ensureManager } from '../support/authority';

const say = (...parts: unknown[]): void => console.log(`[SP-3 ${LEG}]`, ...parts);
const A = ID.register;
const B = ID.registerB;
const C = { id: '018f7b00-0004-7000-8000-0000000000c3', registerId: '123.45678-C', keyId: '018f7b00-0004-7000-8000-0000000000c5' } as const;
const MASTER = buildTestOnlyMasterData({
  // `9001` is the fixture manager (FIXTURE_MANAGER): the cancellation grant's `authority.approved`
  // event names it as employee_id, so the export needs it in the master data and replayed stores need
  // the row (master data is not events, §7 R-6) — see ensureManager(server0) below (D-1123).
  locationIds: [ID.location], empIds: ['1002', '9001'], artIds: ['COFFEE'], lineTypes: ['article'], paymentTypes: ['101'], vatCodes: ['VAT2500'],
});
const FULL: SaftExportRequest = { companyId: ID.company, fromDate: '2026-06-01', toDate: '2026-06-30', createdAt: new Date('2026-07-01T10:00:00.000Z') };
const DAY = '2026-06-01';
const at = (h: number, m: number): Date => new Date(Date.UTC(2026, 5, 1, h, m));

type Sale = readonly [reg: string, nr: number, when: Date];
/** C's first sale is here so every register's chain segment is opened on server0, the stores' common ancestor. */
const ONLINE_BEFORE: readonly Sale[] = [[A, 1, at(8, 0)], [B, 2, at(8, 5)], [C.id, 3, at(8, 10)]];
const OFFLINE_A: readonly Sale[] = [[A, 4, at(10, 0)], [A, 5, at(10, 2)], [A, 6, at(10, 4)], [A, 7, at(10, 6)]];
const OFFLINE_B: readonly Sale[] = [[B, 8, at(10, 1)], [B, 9, at(10, 3)], [B, 10, at(10, 5)]];
const ONLINE_C: readonly Sale[] = [[C.id, 11, at(9, 15)], [C.id, 12, at(9, 45)]];
const LEASE_TOP = 11; // the counter after leases 4–7 and 8–10 are granted
const idOf = (nr: number, prefix = 0x1): EventId => eventId(((prefix << 8) + nr).toString(16));

/** TEST-ONLY: hands out exactly `nr`, once — the till consuming its own lease. */
const one = (nr: number): CounterNumberAllocator => {
  let used = false;
  return { async allocate() { if (used) throw new Error('scripted allocator: already used'); used = true; return asConsecutiveNumber(String(nr)); } };
};
/** `scripted`: the till's lease number; otherwise the REAL counter allocator, and the nr it gives is asserted. */
async function sell(db: DbDriver, sales: readonly Sale[], scripted: boolean): Promise<void> {
  for (const [reg, nr, when] of sales) {
    const id = idOf(nr);
    const r = await finaliseSale(db, deps(scripted ? { allocator: one(nr) } : {}), aSale({ eventId: id, transId: asTransId(String(id)), cashRegisterId: reg, occurredAt: when }));
    expect(r.nr).toBe(String(nr));
  }
}
/** A full cancellation of `nr`, recorded on `reg`; the real counter unless `allocator` is given. */
async function cancel(db: DbDriver, reg: string, nr: number, allocator?: CounterNumberAllocator): Promise<string> {
  const id = idOf(nr, 0x3);
  const input: RecordCorrectionInput = {
    eventId: id, transId: asTransId(String(id)), companyId: ID.company, cashRegisterId: reg, employeeId: ID.employee, empId: '1002',
    occurredAt: at(12, 0), currency: DKK, correctsTransactionId: idOf(nr), correctionKind: 'full_cancellation', trainingId: false, voidTransaction: false,
    payments: [{ nr: '1', paymentType: asPaymentType('101'), saftPredefinedBasicId: '12001', amountMinor: 12_500n as MinorUnits, empId: '1002', label: 'Kontant retur' }],
  };
  // U-A4a: a genuine grant first (D-1123). `deps()` here reports FIXED_NOW, which is also the
  // fixture grant's default issue instant, so the 60 s TTL sees it fresh. The approval writes an
  // `authority.approved` event (no `nr`) into the same store — see the normalisations below.
  const authority = await correctionGrant(db, input);
  const r = await recordCorrection(db, deps(allocator === undefined ? {} : { allocator }), { ...input, authority });
  return r.nr;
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
const nrOf = (e: JournalEventRow): number => Number((e.payload as { nr?: string } | null)?.nr ?? NaN);
const pick = (events: readonly JournalEventRow[], nrs: readonly number[]): JournalEventRow[] => nrs.map((n) => events.find((e) => nrOf(e) === n)!);
const counter = async (db: Db): Promise<string> =>
  (await db.query<{ v: string }>('SELECT next_value::text AS v FROM consecutive_number_counter WHERE company_id = $1', [ID.company]))[0]!.v;
const refusal = (p: Promise<unknown>): Promise<string> =>
  p.then(() => { throw new Error('expected a refusal'); }, (e: unknown) => (e instanceof Error ? e.message : String(e)));

/** The journal-derived state, minus the three stamps payload v1 does not carry (replay.ts module head). */
async function journalState(db: Db): Promise<unknown> {
  const tx = await db.query(`
    SELECT t.cash_register_id, t.nr, t.trans_id, t.trans_type, t.amnt_tp, t.trans_amnt_in_minor::text AS amount, t.signature,
           t.previous_signature, t.signed_message, t.chain_segment_id, t.receipt_digest, o.nr AS corrects_nr
      FROM journal_transaction t LEFT JOIN journal_transaction o ON o.id = t.corrects_transaction_id
     ORDER BY char_length(t.nr), t.nr`);
  const ev = (await db.query<{ event_id: string; event_type: string; cash_register_id: string; occurred_at: unknown; payload: string }>(
    `SELECT event_id, event_type, cash_register_id, occurred_at, payload::text AS payload FROM journal_event ORDER BY event_id`))
    // Non-transaction events written by the U-A4a fixture (the grant's `authority.approved`, the
    // fixture sign-in's `staff.signed_in`) carry uuidv7 mints as their ids, fresh per grant (D-1123),
    // so cross-run equality cannot hold on those ids — like the child-row ids below, they are only
    // comparable within one store. Normalise them to their type; every other column still compares.
    .map((row) => (TRANSACTION_BEARING_EVENT_TYPES.includes(row.event_type as never)
      ? row
      : { ...row, event_id: row.event_type.toUpperCase().replaceAll('.', '_') }));
  // Child rows by business key and content. Their `id`s are fresh uuids on EVERY write path (finalise and replay
  // both mint them, D-21), so id lists can only be compared within one store: see `childIds` and AC-SP3.1.
  const lines = await db.query(`SELECT transaction_id, nr, line_id, line_type, line_amnt_in_minor::text AS incl, line_amnt_ex_minor::text AS excl,
                                       amnt_tp, art_id, qnt::text AS qnt, tax_rule::text AS tax_rule FROM transaction_line ORDER BY transaction_id, nr`);
  const tenders = await db.query(`SELECT transaction_id, nr, payment_type, saft_predefined_basic_id, amount_minor::text AS amount, emp_id, cur_code
                                    FROM transaction_payment ORDER BY transaction_id, nr`);
  const receipts = await db.query(`SELECT transaction_id, encode(bytes, 'hex') AS bytes, content_type, renderer_version FROM rendered_receipt ORDER BY transaction_id`);
  return { tx, ev, lines, tenders, receipts };
}
/** The child-row id lists, as `tests/acceptance/replay.test.ts` snapshots them (`rowIds`). */
const childIds = async (db: Db): Promise<string[][]> =>
  Promise.all(['transaction_line', 'transaction_payment', 'rendered_receipt'].map(async (t) =>
    (await db.query<{ id: string }>(`SELECT id FROM ${t} ORDER BY id`)).map((row) => row.id)));
const zReports = (db: DbDriver) => Promise.all([A, B, C.id].map((reg) => computeZReportCore(db, { companyId: ID.company, cashRegisterId: reg, businessDate: DAY })));
async function exportXml(db: DbDriver): Promise<string> {
  const r = await exportSaft(db, FULL, MASTER, PENDING_ADVISOR_MAPPING);
  if (r.kind !== 'xml') throw new Error(`expected XML, got gaps: ${JSON.stringify(r.gaps)}`);
  return r.xml;
}
/**
 * Cross-run equality only. The SAF-T `<event>` section carries the U-A4a fixture events
 * (`staff.signed_in`, `authority.approved`) with uuidv7-minted ids, fresh per grant (D-1123), so the
 * raw XML can never be byte-equal across runs. Mask just those ids; the raw `exportXml` still feeds
 * XSD and gate B below, which validate the uuid shape.
 */
async function exportXmlComparable(db: DbDriver): Promise<string> {
  return (await exportXml(db)).replace(/(<event>[\s\S]*?<eventID>)[^<]*(<\/eventID>)/g, '$1MINTED$2');
}

// ---- the scenario ---------------------------------------------------------------------------------------
const ON_PG = LEG !== 'PGlite';
let server0: DbDriver; // master data + the online prefix; every other store descends from it
let prefix: JournalEventRow[];
let offA: JournalEventRow[];
let offB: JournalEventRow[];
interface Run { readonly db: DbDriver; readonly syncs: readonly ReplayResult[]; readonly correctionNr: string }
const runs: Record<'BA' | 'AB' | 'split' | 'online', Run> = {} as never;
let rebuilt: DbDriver;
let rebuiltShuffled: DbDriver;
let rebuild: ReplayResult;
let work: string;

/** A server that descends from server0, grants the leases, sells C online, then receives `batches`. */
async function syncedServer(batches: readonly JournalEventRow[][]): Promise<Run> {
  const db = await storeLike(server0);
  await sync(db, prefix);
  await db.query('UPDATE consecutive_number_counter SET next_value = $2 WHERE company_id = $1', [ID.company, LEASE_TOP]);
  await sell(db, ONLINE_C, false);
  const syncs: ReplayResult[] = [];
  for (const batch of batches) syncs.push(await sync(db, batch));
  return { db, syncs, correctionNr: await cancel(db, A, 5) };
}

beforeAll(async () => {
  if (ON_PG) return;
  work = mkdtempSync(join(tmpdir(), 'saft-sp3-'));
  server0 = await migratedDb({ withSecondRegister: true });
  // U-A4a (D-1123): every store below derives from server0 via storeLike, and the cancellation grant's
  // `authority.approved` event references the fixture manager as employee_id — replay refuses a stream
  // whose master data lacks that row (§7 R-6), so provision it once at the root.
  await ensureManager(server0, ID.company);
  await server0.query(`INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number) VALUES ($1, $2, $3, $4, $5)`,
    [C.id, ID.company, ID.location, C.registerId, 'SN-00C3']);
  await installSigningKey(server0, { id: C.keyId, cashRegisterId: C.id, keyVersion: KEY_VERSION, key: devKey(), validFrom: '2024-01-01T00:00:00Z' });
  await sell(server0, ONLINE_BEFORE, false);
  prefix = await stream(server0);
  // Sync down, then offline: each till sells from its own lease, the two interleaved in time.
  const tillA = await storeLike(server0);
  const tillB = await storeLike(server0);
  await sync(tillA, prefix);
  await sync(tillB, prefix);
  for (let i = 0; i < OFFLINE_A.length; i += 1) {
    await sell(tillA, [OFFLINE_A[i]!], true);
    if (OFFLINE_B[i] !== undefined) await sell(tillB, [OFFLINE_B[i]!], true);
  }
  offA = (await stream(tillA)).filter((e) => nrOf(e) >= 4);
  offB = (await stream(tillB)).filter((e) => nrOf(e) >= 4);
  // Three arrival orders, none of them nr order or finalisation order.
  runs.BA = await syncedServer([[...offB].reverse(), [...offA].reverse()]);
  runs.AB = await syncedServer([[...offA].reverse(), offB]);
  runs.split = await syncedServer([pick(offA, [7, 6]), pick(offB, [10, 8, 9]), pick(offA, [5, 4])]); // successors before predecessors
  // The reference: the same sales, all online, finalised in nr order with the real counter.
  const online = await storeLike(server0);
  await sync(online, prefix);
  await sell(online, [...OFFLINE_A, ...OFFLINE_B, ...ONLINE_C], false);
  runs.online = { db: online, syncs: [], correctionNr: await cancel(online, A, 5) };
  // Rebuild from the journal into empty stores: the server's own stream, and that stream reversed.
  const s = await stream(runs.BA.db);
  rebuilt = await storeLike(server0);
  rebuild = await sync(rebuilt, s);
  rebuiltShuffled = await storeLike(server0);
  await sync(rebuiltShuffled, [...s].reverse());
}, 240_000);

afterAll(async () => {
  await closeAll();
  if (work !== undefined) rmSync(work, { recursive: true, force: true });
});

if (ON_PG) process.stderr.write(`\n[SP-3 ${LEG}] *** SKIPPED on the Postgres leg: needs several coexisting stores; freshTestDb resets one shared DB. ***\n\n`);

describe.skipIf(ON_PG)(`SP-3 — replay over interleaved synced data [${LEG}]`, () => {
  it('the scenario is the hard case: online C (11, 12) precedes offline A/B (4–10) in time, and sync is out of nr order', async () => {
    const s = await stream(runs.BA.db);
    // readEventsForReplay order (occurred_at): C's higher nrs come BEFORE the leased lower ones.
    // The stream also carries the cancellation grant's `authority.approved` event (no `nr`, hence
    // the NaN filter) — U-A4a, D-1123.
    expect(s.map(nrOf).filter((n) => !Number.isNaN(n))).toEqual([1, 2, 3, 11, 12, 4, 8, 5, 9, 6, 10, 7, 13]);
    expect(runs.BA.syncs.map((r) => r.transactions.map((t) => t.nr))).toEqual([['8', '9', '10'], ['4', '5', '6', '7']]);
    for (const run of Object.values(runs)) expect(run.correctionNr).toBe('13'); // J-65: from the top
  });

  it('AC-SP3.1: rebuilding the synced server from its journal gives byte-identical projections and journal state', async () => {
    const dump = await projectionDump(runs.BA.db, ID.company);
    // Not a serialiser agreeing with itself: hand totals. A: 5 sales − 1 cancellation; B: 4; C: 3 (125,00 each).
    const day = await runs.BA.db.query<{ cash_register_id: string; total_in_minor: bigint; transaction_count: bigint }>(
      'SELECT cash_register_id, total_in_minor, transaction_count FROM proj_register_day_totals ORDER BY cash_register_id');
    expect(Object.fromEntries(day.map((r) => [r.cash_register_id, [String(r.total_in_minor), String(r.transaction_count)]]))).toEqual({
      [A]: ['50000', '6'], [B]: ['50000', '4'], [C.id]: ['37500', '3'],
    });
    expect(dump).toContain('proj_tender_totals');
    expect(await projectionDump(rebuilt, ID.company)).toBe(dump);
    expect(await journalState(rebuilt)).toEqual(await journalState(runs.BA.db));
    // Pass 2 materialised in nr order, whatever the stream's order.
    expect(rebuild.transactions.map((t) => Number(t.nr))).toEqual(Array.from({ length: 13 }, (_, i) => i + 1));
    // O-31 on the rebuilt store: replaying the stream again inserts nothing — the line, tender and receipt ids are unchanged.
    const ids = await childIds(rebuilt);
    expect(ids.map((xs) => xs.length)).toEqual([13, 13, 13]);
    await sync(rebuilt, await stream(runs.BA.db));
    expect(await childIds(rebuilt)).toEqual(ids);
  });

  it('AC-SP3.2: the synced server equals the all-online run of the same sales (projections, journal, Z, export)', async () => {
    expect(await projectionDump(runs.BA.db, ID.company)).toBe(await projectionDump(runs.online.db, ID.company));
    expect(await journalState(runs.BA.db)).toEqual(await journalState(runs.online.db));
    expect(await zReports(runs.BA.db)).toEqual(await zReports(runs.online.db));
    expect(await exportXmlComparable(runs.BA.db)).toBe(await exportXmlComparable(runs.online.db));
  });

  it('AC-SP3.3: sync order does not matter — A-then-B, B-then-A and split batches give identical server state', async () => {
    const ref = { dump: await projectionDump(runs.BA.db, ID.company), journal: await journalState(runs.BA.db), xml: await exportXmlComparable(runs.BA.db) };
    const refZ = await zReports(runs.online.db);
    for (const run of [runs.BA, runs.AB, runs.split]) {
      expect(await projectionDump(run.db, ID.company)).toBe(ref.dump);
      expect(await journalState(run.db)).toEqual(ref.journal);
      expect(await exportXmlComparable(run.db)).toBe(ref.xml);
      expect(await zReports(run.db)).toEqual(refZ);
    }
    // Shuffle falsifier: the rebuild fed the server's stream REVERSED is unchanged. ⚠️ Degenerate by construction:
    // pass 2 sorts by nr WITHIN each batch, so a single-batch reorder cannot reach it. The orders that matter are the
    // cross-batch ones above (BA, AB and split all differ, and none is nr order).
    expect(await projectionDump(rebuiltShuffled, ID.company)).toBe(ref.dump);
    expect(await journalState(rebuiltShuffled)).toEqual(ref.journal);
  });

  it('AC-SP3.4: the Z-report on the synced server passes its own projection cross-check for every register', async () => {
    const z = await zReports(runs.BA.db); // throws projection-disagrees-with-journal on a mismatch
    expect(z.map((r) => [r.totals[0]!.journalTransactionCount, String(r.totals[0]!.net.inclMinor)])).toEqual([[6, '50000'], [4, '50000'], [3, '37500']]);
    expect(z[0]!.totals[0]!.returns.count).toBe(1);
    expect(await zReports(rebuilt)).toEqual(z);
  });

  it('AC-SP3.5 (counter evidence): sync never lowers the counter; a rebuild sets it to max(nr)+1; the next sale continues', async () => {
    // During sync the counter sat at 13 (leases granted to 11, then C took 11, 12): each batch left it there.
    for (const run of [runs.BA, runs.AB, runs.split]) {
      expect(run.syncs.map((r) => r.counterNextValue)).toEqual(run.syncs.map(() => '13'));
      expect(await counter(run.db)).toBe('14');
    }
    expect(await counter(runs.online.db)).toBe('14');
    expect(rebuild.counterNextValue).toBe('14');
    expect(await counter(rebuilt)).toBe('14');
    await sell(rebuilt, [[B, 14, at(13, 0)]], false); // the real counter continues the series, no collision
  });

  it('AC-SP3.6 (chain evidence): replay accepts a successor before its predecessor; the chain is intact only once both arrive', async () => {
    const mid = await storeLike(server0);
    await sync(mid, prefix);
    await sync(mid, pick(offA, [7, 6])); // A's 6, 7 arrive while 4, 5 are still on the till
    const partial = await walkChain(mid, ID.company, A);
    expect(partial.intact).toBe(false); // replay itself did NOT refuse: no predecessor check on ingest (J-68 is unbuilt)
    const kinds = partial.segments.flatMap((sg) => sg.defects.map((d) => d.kind));
    say('A after a successor-first batch:', JSON.stringify(kinds));
    expect(kinds).toContain('orphan');
    await sync(mid, pick(offA, [5, 4]));
    expect((await walkChain(mid, ID.company, A)).intact).toBe(true);
    for (const reg of [A, B, C.id]) expect((await walkChain(runs.split.db, ID.company, reg)).intact).toBe(true);
  });

  it('AC-SP3.7 (the break J-65 avoids): a correction taking a non-top number (lease or refill) is accepted by sync but refused by rebuild', async () => {
    const db = await storeLike(server0);
    await sync(db, prefix);
    await sell(db, [ONLINE_C[0]!], true); // C 11
    expect(await cancel(db, C.id, 11, one(9))).toBe('9'); // a non-top 9 (from a lease or a refill) for a correction of 11; the write path takes it
    const s = await stream(db);
    const target = await storeLike(server0);
    const err = await refusal(sync(target, s));
    say('rebuild with a below-original correction refused:', err.split('\n')[0]);
    expect(err).toContain('[correction-precedes-its-original]');
    // The same events in two batches (original first) are ACCEPTED: the in-stream nr check never sees the pair.
    await sync(target, s.filter((e) => nrOf(e) !== 9));
    await sync(target, s.filter((e) => nrOf(e) === 9));
    expect(await projectionDump(target, ID.company)).toBe(await projectionDump(db, ID.company));
    // …so a server that accepted it by sync could not be rebuilt from its own journal.
    expect(await refusal(sync(await storeLike(server0), await stream(target)))).toContain('[correction-precedes-its-original]');
  });

  it('AC-SP3.8a: the full-period export of the synced server passes our refusals and gate A (XSD v1.0.4)', async () => {
    const xml = await exportXml(runs.BA.db); // throws on NR_NOT_CONTINUOUS or any other SaftExportError
    expect([...xml.matchAll(/<cashtransaction>\s*<nr>([^<]*)<\/nr>/g)].map((m) => Number(m[1])).sort((x, y) => x - y))
      .toEqual(Array.from({ length: 13 }, (_, i) => i + 1));
    expect(await validateSaftXsd(xml)).toEqual({ valid: true, errors: [] });
  });
});

const mode = gateBMode();
if (mode.kind === 'skip') process.stderr.write(`\n[SP-3 ${LEG}] *** GATE B (v1.0.9) SKIPPED for AC-SP3.8b: ${mode.reason}. UNPROVEN. ***\n\n`);

describe.runIf(!ON_PG && mode.kind === 'run')(`SP-3 — gate B (v1.0.9) [${LEG}]`, () => {
  it('AC-SP3.8b: the full-period export of the synced server passes gate B', async () => {
    const xml = await exportXml(runs.BA.db);
    const dir = mkdtempSync(join(work, 'full-'));
    const path = join(dir, saftFileName(CVR, FULL.createdAt));
    writeFileSync(path, xml, 'utf8');
    const report = await runV109(path);
    say(`full: exit=${String(report.exitStatus)} findings=${report.findings.length} network=${JSON.stringify(report.networkAttempts)}`);
    for (const f of report.findings) if (f.status !== 'OK') say(`   v1.0.9 [${f.check}] status=${f.status} type=${f.type} row=${f.row}`);
    expect(report.networkAttempts).toEqual([]);
    expect(gateBViolations(report)).toEqual([]);
  }, 300_000);
});
