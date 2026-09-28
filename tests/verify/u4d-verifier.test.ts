/**
 * VERIFIER harness for U-4d (corrections). Written by the verifier, independent of the coder's tests.
 * Not intended to merge — it lives on a verify/ branch only.
 *
 * Every transaction goes through the PUBLIC API (finaliseSale / recordCorrection). Expected values
 * are HAND-TYPED below (EXPECTED_*) before the run and printed next to the actuals.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash, verify as cryptoVerify } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

import { migrate } from '../../db/migrate';
import { asTransId, type MinorUnits } from '../../src/contract/types';
import type { Db } from '../../src/db/port';
import { CorrectionError, recordCorrection } from '../../src/core/correction';
import { FinaliseError, finaliseSale, recordTransaction, type FinalisationResult } from '../../src/core/finalise';
import { projectionDump } from '../../src/core/projections';
import { replayEvents, readReplayStream } from '../../src/core/replay';
import { createCounterAllocator } from '../../src/numbering/counter-allocator';
import { walkChain } from '../../src/signing/chain';
import { resetPublicSchema } from '../support/reset-schema';
import {
  aFullCancellation,
  aPartialRefund,
  aSale,
  aTwoLineSale,
  closeAll,
  eventId,
  ID,
  LEG,
  migratedDb,
} from '../core/correction-fixture';
import { deps, devKey } from '../core/finalise-fixture';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const DRIVER = fileURLToPath(new URL('../signing/authority/verify.py', import.meta.url));
const EMP_1003_ID = '018f7b00-0004-7000-8000-000000000024';

afterAll(async () => {
  await closeAll();
});

const say = (...parts: unknown[]): void => {
  console.log(`[VERIFY u4d ${LEG}]`, ...parts);
};

const MASTER_TABLES = ['company', 'location', 'cash_register', 'employee', 'signing_key', 'chain_segment'] as const;
type Rows = readonly Record<string, unknown>[];

async function captureMaster(db: Db): Promise<Map<string, Rows>> {
  const out = new Map<string, Rows>();
  for (const t of MASTER_TABLES) out.set(t, await db.query<Record<string, unknown>>(`SELECT * FROM ${t}`));
  return out;
}
async function provisionMaster(db: Db, master: Map<string, Rows>): Promise<void> {
  for (const t of MASTER_TABLES) {
    for (const row of master.get(t) ?? []) {
      const keys = Object.keys(row);
      await db.query(
        `INSERT INTO ${t} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${String(i + 1)}`).join(', ')})`,
        keys.map((k) => row[k]),
      );
    }
  }
}

/** Everything a refusal must leave untouched. */
async function footprint(db: Db): Promise<string> {
  const parts: string[] = [];
  for (const t of ['journal_event', 'journal_transaction', 'transaction_line', 'transaction_payment', 'rendered_receipt']) {
    const r = await db.query<{ n: bigint }>(`SELECT count(*) AS n FROM ${t}`);
    parts.push(`${t}=${String(r[0]?.n)}`);
  }
  const c = await db.query<{ next_value: bigint }>(
    'SELECT next_value FROM consecutive_number_counter WHERE company_id = $1', [ID.company]);
  parts.push(`counter.next_value=${String(c[0]?.next_value)}`);
  const m = await db.query<{ m: string | null }>('SELECT max(nr::bigint)::text AS m FROM journal_transaction');
  parts.push(`max(nr)=${String(m[0]?.m)}`);
  parts.push(`proj=${createHash('sha256').update(await projectionDump(db, ID.company)).digest('hex').slice(0, 16)}`);
  return parts.join(' ');
}

async function nrSeries(db: Db): Promise<string[]> {
  const rows = await db.query<{ nr: string }>(
    'SELECT nr FROM journal_transaction WHERE company_id = $1 ORDER BY nr::bigint', [ID.company]);
  return rows.map((r) => r.nr);
}

async function expectRefusal(p: Promise<unknown>): Promise<{ name: string; code: string; message: string }> {
  try {
    await p;
  } catch (e) {
    const err = e as { name: string; code?: string; message: string };
    return { name: err.name, code: String(err.code), message: err.message };
  }
  throw new Error('expected a refusal, got success');
}

// ===========================================================================================
// HAND-TYPED EXPECTATIONS (typed before the first run; DKK, business date 2026-06-01, minor units)
//
// nr1 S1 reg A  two-line sale 200,00/160,00  card 201  emp 1002   10:15:30Z
// nr2 S2 reg A  one-line sale 125,00/100,00  cash 101  emp 1002   10:20:00Z
// nr3 S3 reg B  two-line sale 200,00/160,00  card 201  emp 1002   10:30:00Z
// nr4 C1 reg A  FULL_CANCELLATION of S2  -125,00/-100,00  cash 101  emp 1002  11:00:00Z
// nr5 C2 reg A  PARTIAL_REFUND of S1 L-BUN  -75,00/-60,00  cash 101  emp 1003  11:30:00Z
// nr6 C3 reg B  PARTIAL_REFUND of S1 (reg A!) L-COFFEE -50,00/-40,00 cash 101 emp 1002 12:00:00Z
// nr7 C4 reg B  PARTIAL_REFUND of S3 L-COFFEE -25,00/-20,00  card 201  emp 1002
//               occurredAt 10:25:00Z — its clock runs BACKWARDS, before its original S3 (10:30Z)
// ===========================================================================================
const EXPECTED_DUMP_ROWS: Array<[string, Record<string, string>]> = [
  ['proj_register_day_totals', { cashRegisterId: ID.register, businessDate: '2026-06-01', currency: 'DKK', totalInMinor: '12500', totalExMinor: '10000', transactionCount: '4' }],
  ['proj_register_day_totals', { cashRegisterId: ID.registerB, businessDate: '2026-06-01', currency: 'DKK', totalInMinor: '12500', totalExMinor: '10000', transactionCount: '3' }],
  ['proj_seller_totals', { cashRegisterId: ID.register, businessDate: '2026-06-01', empId: '1002', currency: 'DKK', totalInMinor: '20000', totalExMinor: '16000', transactionCount: '3' }],
  ['proj_seller_totals', { cashRegisterId: ID.register, businessDate: '2026-06-01', empId: '1003', currency: 'DKK', totalInMinor: '-7500', totalExMinor: '-6000', transactionCount: '1' }],
  ['proj_seller_totals', { cashRegisterId: ID.registerB, businessDate: '2026-06-01', empId: '1002', currency: 'DKK', totalInMinor: '12500', totalExMinor: '10000', transactionCount: '3' }],
  ['proj_tender_totals', { cashRegisterId: ID.register, businessDate: '2026-06-01', paymentType: '101', currency: 'DKK', totalMinor: '-7500', paymentCount: '3' }],
  ['proj_tender_totals', { cashRegisterId: ID.register, businessDate: '2026-06-01', paymentType: '201', currency: 'DKK', totalMinor: '20000', paymentCount: '1' }],
  ['proj_tender_totals', { cashRegisterId: ID.registerB, businessDate: '2026-06-01', paymentType: '101', currency: 'DKK', totalMinor: '-5000', paymentCount: '1' }],
  ['proj_tender_totals', { cashRegisterId: ID.registerB, businessDate: '2026-06-01', paymentType: '201', currency: 'DKK', totalMinor: '17500', paymentCount: '2' }],
];
// Before any correction (sales only) — the D rows must move these to the values above.
const EXPECTED_SALES_ONLY_REG_A_IN = '32500';
const EXPECTED_SALES_ONLY_REG_B_IN = '20000';

const expectedDump = EXPECTED_DUMP_ROWS.map(([t, f]) => `${t}\t${JSON.stringify(f)}\n`).join('');

describe('U-4d verifier — D-106, V-1, V-3, refusals, signed fields', () => {
  let db: Awaited<ReturnType<typeof migratedDb>>;
  const r: Record<string, FinalisationResult> = {};
  let sourceDump = '';
  let sourceStreamLen = 0;

  it('records the stream through the public API; D subtracts in every projection (D-106)', async () => {
    db = await migratedDb({ withSecondRegister: true });
    await db.query('INSERT INTO employee (id, company_id, emp_id) VALUES ($1, $2, $3)', [EMP_1003_ID, ID.company, '1003']);
    const d = deps();

    r.S1 = await finaliseSale(db, d, aTwoLineSale({ eventId: eventId('51'), transId: asTransId(String(eventId('51'))) }));
    r.S2 = await finaliseSale(db, d, aSale({ eventId: eventId('52'), transId: asTransId(String(eventId('52'))), occurredAt: new Date('2026-06-01T10:20:00.000Z') }));
    r.S3 = await finaliseSale(db, d, aTwoLineSale({
      eventId: eventId('53'), transId: asTransId(String(eventId('53'))), cashRegisterId: ID.registerB,
      occurredAt: new Date('2026-06-01T10:30:00.000Z'),
    }));
    const salesOnly = await projectionDump(db, ID.company);
    say('sales-only dump:\n' + salesOnly);
    expect(salesOnly).toContain(`"cashRegisterId":"${ID.register}","businessDate":"2026-06-01","currency":"DKK","totalInMinor":"${EXPECTED_SALES_ONLY_REG_A_IN}"`);
    expect(salesOnly).toContain(`"cashRegisterId":"${ID.registerB}","businessDate":"2026-06-01","currency":"DKK","totalInMinor":"${EXPECTED_SALES_ONLY_REG_B_IN}"`);

    r.C1 = await recordCorrection(db, d, aFullCancellation(r.S2, eventId('61')));
    r.C2 = await recordCorrection(db, d, aPartialRefund(r.S1, eventId('62'),
      [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n }],
      { empId: '1003', employeeId: EMP_1003_ID, occurredAt: new Date('2026-06-01T11:30:00.000Z') }));
    r.C3 = await recordCorrection(db, d, aPartialRefund(r.S1, eventId('63'),
      [{ lineId: 'L-COFFEE', inMinor: 5_000n, exMinor: 4_000n }],
      { cashRegisterId: ID.registerB, occurredAt: new Date('2026-06-01T12:00:00.000Z') }));
    r.C4 = await recordCorrection(db, d, aPartialRefund(r.S3, eventId('64'),
      [{ lineId: 'L-COFFEE', inMinor: 2_500n, exMinor: 2_000n }],
      {
        cashRegisterId: ID.registerB, occurredAt: new Date('2026-06-01T10:25:00.000Z'),
        payments: [{ nr: '1', paymentType: aTwoLineSale().payments[0]!.paymentType, amountMinor: 2_500n as MinorUnits, empId: '1002', label: 'Dankort retur' }],
      }));

    const got = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, `nr=${v.nr} ${v.transType} amntTp=${v.payload.amntTp ?? '?'} in=${String(v.payload.transAmntInMinor)} ex=${String(v.payload.transAmntExMinor)}`]));
    say('recorded:', JSON.stringify(got, null, 1));
    expect([r.S1.nr, r.S2.nr, r.S3.nr, r.C1.nr, r.C2.nr, r.C3.nr, r.C4.nr]).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect([r.C1.transType, r.C2.transType, r.C3.transType, r.C4.transType]).toEqual(['FULL_CANCELLATION', 'PARTIAL_REFUND', 'PARTIAL_REFUND', 'PARTIAL_REFUND']);

    // journal-level direction, read from the DB, not the result
    const dirs = await db.query<{ nr: string; amnt_tp: string; trans_type: string; corrects_transaction_id: string | null; correction_kind: string | null }>(
      'SELECT nr, amnt_tp, trans_type, corrects_transaction_id, correction_kind FROM journal_transaction ORDER BY nr::bigint');
    say('journal rows:', JSON.stringify(dirs));
    expect(dirs.map((x) => x.amnt_tp).join('')).toBe('CCCDDDD');
    const lineDirs = await db.query<{ nr: string; amnt_tp: string; n: bigint }>(
      `SELECT t.nr, l.amnt_tp, count(*) AS n FROM transaction_line l JOIN journal_transaction t ON t.id = l.transaction_id
        GROUP BY t.nr, l.amnt_tp ORDER BY t.nr::bigint`);
    say('line directions:', lineDirs.map((x) => `${x.nr}:${x.amnt_tp}x${String(x.n)}`).join(' '));
    expect(lineDirs.filter((x) => Number(x.nr) >= 4).every((x) => x.amnt_tp === 'D')).toBe(true);

    sourceDump = await projectionDump(db, ID.company);
    say('EXPECTED (hand-typed) dump:\n' + expectedDump);
    say('ACTUAL dump:\n' + sourceDump);
    expect(sourceDump).toBe(expectedDump);
  });

  it('refusals write nothing (transaction-kind-not-issued, event-id-reused, cumulative cap) + genuine retry burns no number', async () => {
    const d = deps();
    const before = await footprint(db);
    say('footprint before refusals:', before);

    // 1. forged kind — a hand-built FULL_CANCELLATION kind object handed to the internal recorder
    const forged = { transType: 'FULL_CANCELLATION', eventType: 'correction.recorded', amntTp: 'D', lineAmntTp: 'D', headerFromCaller: true, linesFromCaller: true } as never;
    const e1 = await expectRefusal(recordTransaction(db, d, aSale({ eventId: eventId('71'), transId: asTransId(String(eventId('71'))) }) as never, forged));
    say('refusal 1:', e1.name, e1.code);
    expect(e1.code).toBe('transaction-kind-not-issued');
    const after1 = await footprint(db);
    say('footprint after 1:', after1);
    expect(after1).toBe(before);

    // 2. C2's event id reused as a refund of a DIFFERENT original (S3)
    const e2 = await expectRefusal(recordCorrection(db, d, aPartialRefund(r.S3!, eventId('62'),
      [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n }],
      { empId: '1003', employeeId: EMP_1003_ID, occurredAt: new Date('2026-06-01T11:30:00.000Z') })));
    say('refusal 2:', e2.name, e2.code);
    expect(e2.code).toBe('event-id-reused-for-a-different-transaction');
    const after2 = await footprint(db);
    say('footprint after 2:', after2);
    expect(after2).toBe(before);

    // 3. L-BUN of S1 is already fully refunded (C2) — 1,00/0,80 more exceeds the cumulative cap.
    //    This one is refused AFTER allocate, so it also proves the counter bump rolls back.
    const e3 = await expectRefusal(recordCorrection(db, d, aPartialRefund(r.S1!, eventId('73'),
      [{ lineId: 'L-BUN', inMinor: 100n, exMinor: 80n }])));
    say('refusal 3:', e3.name, e3.code);
    expect(e3.code).toBe('cumulative-refund-exceeds-original');
    const after3 = await footprint(db);
    say('footprint after 3:', after3);
    expect(after3).toBe(before);

    // Genuine retry of C2: replayed:true, same nr, nothing written.
    const retry = await recordCorrection(db, d, aPartialRefund(r.S1!, eventId('62'),
      [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n }],
      { empId: '1003', employeeId: EMP_1003_ID, occurredAt: new Date('2026-06-01T11:30:00.000Z') }));
    say('genuine retry of C2: replayed=', retry.replayed, 'nr=', retry.nr);
    expect(retry.replayed).toBe(true);
    expect(retry.nr).toBe('5');
    expect(await footprint(db)).toBe(before);
    expect(e1.name === 'FinaliseError' || e1.name === 'CorrectionError').toBe(true);
    void FinaliseError; void CorrectionError;
  });

  it('gate 5 — the 11 signed fields of C2 re-derived by hand; signature verifies (node + authority scripts)', async () => {
    const c2 = r.C2!;
    const handMessage = [
      r.C1!.signature,            // previous_signature: C1 (nr 4) is the previous link on register A
      '5',                        // nr
      '018f7b00-0004-7000-8000-000000000062', // transID = the event id string
      'PARTIAL_REFUND',           // transType
      '2026-06-01',               // transDate (Europe/Copenhagen)
      '13:30:00',                 // transTime: 11:30:00Z = 13:30:00 CEST
      '1003',                     // empID
      '75.00',                    // transAmntIn (unsigned magnitude)
      '60.00',                    // transAmntEx
      '123.45678-A',              // registerID
      '12345678',                 // companyIdent (café CVR)
    ].join(';');
    say('hand message :', handMessage.replace(r.C1!.signature, '<sig nr4>'));
    say('stored message:', c2.signedMessage.replace(r.C1!.signature, '<sig nr4>'));
    expect(c2.signedMessage).toBe(handMessage);
    expect(c2.previousSignature).toBe(r.C1!.signature);
    const ok = cryptoVerify('sha512', createHash('sha512').update(handMessage, 'utf8').digest(),
      devKey().certificatePem, Buffer.from(c2.signature, 'base64'));
    say('node crypto verify of hand message under dev certificate:', ok);
    expect(ok).toBe(true);

    // Authority scripts over every link of both registers (corrections included).
    const cases: unknown[] = [];
    for (const reg of [ID.register, ID.registerB]) {
      const walk = await walkChain(db, ID.company, reg);
      for (const seg of walk.segments) for (const l of seg.links) {
        cases.push({
          id: `${l.registerId}#${l.nr}:${l.transType}`, message: l.signedMessage, signature: l.signature,
          fields: {
            previousSignature: l.previousSignature, nr: l.nr, transId: l.transId, transType: l.transType,
            transDate: l.transDate, transTime: l.transTime, empId: l.empId,
            transAmntIn: (Number(l.transAmntInMinor) / 100).toFixed(2), transAmntEx: (Number(l.transAmntExMinor) / 100).toFixed(2),
            registerId: l.registerId, companyIdent: l.companyIdent,
          },
        });
      }
    }
    const py = process.env['PYTHON'] ?? (process.platform === 'win32' ? 'py' : 'python3');
    const res = spawnSync(py, [DRIVER], { input: JSON.stringify({ repoRoot: REPO_ROOT, certificatePem: devKey().certificatePem, cases }), encoding: 'utf8', maxBuffer: 32 << 20 });
    say('authority driver exit', res.status, res.stderr?.slice(-400));
    const report = JSON.parse(res.stdout) as { scripts: Record<string, { available: boolean; error?: string; results?: Array<{ id: string; message_matches_ours: boolean; accepted: boolean }> }> };
    for (const [name, s] of Object.entries(report.scripts)) {
      say(`authority ${name}: available=${String(s.available)} ${s.error ?? ''}`);
      for (const x of s.results ?? []) say(`  ${name} ${x.id} accepted=${String(x.accepted)} message_matches_ours=${String(x.message_matches_ours)}`);
      expect(s.available).toBe(true);
      expect((s.results ?? []).length).toBe(7);
      expect((s.results ?? []).every((x) => x.accepted && x.message_matches_ours)).toBe(true);
    }
  });

  it('rendered artifact — the correction receipts as a customer would get them', async () => {
    const text = (x: FinalisationResult): string => new TextDecoder().decode(x.receipt!.bytes);
    for (const k of ['C1', 'C2'] as const) say(`receipt ${k}:\n` + text(r[k]!));
    const stored = await db.query<{ nr: string; bytes: Uint8Array; receipt_digest: string }>(
      `SELECT t.nr, rr.bytes, t.receipt_digest FROM rendered_receipt rr JOIN journal_transaction t ON t.id = rr.transaction_id
        WHERE t.amnt_tp = 'D' ORDER BY t.nr::bigint`);
    const matches = stored.map((s) => `${s.nr}:${String(createHash('sha256').update(Buffer.from(s.bytes)).digest('hex') === s.receipt_digest)}`);
    say('stored D receipts, sha256(bytes) == journal receipt_digest:', matches.join(' '));
    expect(matches).toEqual(['4:true', '5:true', '6:true', '7:true']);
    const c1 = text(r.C1!); const c2 = text(r.C2!);
    expect(c1).toContain('** RETUR **'); expect(c1).toContain('** FULD ANNULLERING **'); expect(c1).toContain('Retter bon-nr. 2');
    expect(c2).toContain('** RETUR **'); expect(c2).toContain('** DELVIS RETURNERING **'); expect(c2).toContain('Retter bon-nr. 1');
    expect(c2).toMatch(/-75,00.*RETUR/);
  });

  it('V-3 on the source store — both chains walk end to end from seed "0"', async () => {
    for (const reg of [ID.register, ID.registerB]) {
      const w = await walkChain(db, ID.company, reg);
      say(`V-3 source ${reg}: intact=${String(w.intact)} segments=${String(w.segments.length)} seed=${JSON.stringify(w.segments[0]?.seedSignature)} links=${w.segments.flatMap((s) => s.links.map((l) => `${l.nr}:${l.transType}`)).join(',')} defects=${JSON.stringify(w.segments.flatMap((s) => s.defects))}`);
      expect(w.intact).toBe(true);
      expect(w.segments.length).toBe(1);
      expect(w.segments[0]!.seedSignature).toBe('0');
    }
    const a = await walkChain(db, ID.company, ID.register);
    expect(a.segments[0]!.links.map((l) => l.nr)).toEqual(['1', '2', '4', '5']);
    const b = await walkChain(db, ID.company, ID.registerB);
    expect(b.segments[0]!.links.map((l) => l.nr)).toEqual(['3', '6', '7']);
    expect(await nrSeries(db)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
  });

  it('V-1 over a stream with corrections — replay into an EMPTY store is byte-identical; again changes nothing; original before correction', async () => {
    const events = await readReplayStream(db, ID.company);
    sourceStreamLen = events.length;
    say('stream retrieval order (occurred_at, event_id):', events.map((e) => `${e.event_type}@${new Date(e.occurred_at as unknown as string).toISOString()}#${String((e.payload as { nr?: string }).nr)}`).join(' | '));
    const master = await captureMaster(db);

    await resetPublicSchema(db);
    await migrate(db);
    await provisionMaster(db, master);
    const empty = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_transaction');
    expect(String(empty[0]?.n)).toBe('0');
    expect(await projectionDump(db, ID.company)).toBe('');

    await replayEvents(db, ID.company, events);
    const replayed = await projectionDump(db, ID.company);
    const same = replayed === sourceDump;
    say(`V-1 first replay: byte-identical=${String(same)} sha256 source=${createHash('sha256').update(sourceDump).digest('hex').slice(0, 16)} replay=${createHash('sha256').update(replayed).digest('hex').slice(0, 16)}`);
    expect(replayed).toBe(sourceDump);
    expect(replayed).toBe(expectedDump);

    // Physical insertion order in a freshly created heap: ctid order == write order.
    const phys = await db.query<{ nr: string; trans_type: string }>('SELECT nr, trans_type FROM journal_transaction ORDER BY ctid');
    say('replay write order (ctid):', phys.map((x) => `${x.nr}:${x.trans_type}`).join(','));
    expect(phys.map((x) => x.nr)).toEqual(['1', '2', '3', '4', '5', '6', '7']);

    const fp1 = await footprint(db);
    await replayEvents(db, ID.company, await readReplayStream(db, ID.company));
    await replayEvents(db, ID.company, events);
    const fp2 = await footprint(db);
    const again = await projectionDump(db, ID.company);
    say(`V-1 second+third replay: footprint unchanged=${String(fp1 === fp2)} (${fp2}) dump unchanged=${String(again === sourceDump)}`);
    expect(fp2).toBe(fp1);
    expect(again).toBe(sourceDump);
    const ev = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_event');
    expect(Number(ev[0]?.n)).toBe(sourceStreamLen);

    // V-3 on the replayed store
    for (const reg of [ID.register, ID.registerB]) {
      const w = await walkChain(db, ID.company, reg);
      say(`V-3 replayed ${reg}: intact=${String(w.intact)} seed=${JSON.stringify(w.segments[0]?.seedSignature)} links=${w.segments.flatMap((s) => s.links.map((l) => l.nr)).join(',')}`);
      expect(w.intact).toBe(true);
      expect(w.segments[0]!.seedSignature).toBe('0');
    }
    // next real sale continues the series
    const next = await finaliseSale(db, deps(), aSale({ eventId: eventId('81'), transId: asTransId(String(eventId('81'))), occurredAt: new Date('2026-06-01T14:00:00.000Z') }));
    say('next real sale after replay: nr=', next.nr);
    expect(next.nr).toBe('8');
  });
});

// ===========================================================================================
// Gate 3 — lock wait observed from a SEPARATE connection via pg_stat_activity (Postgres only)
// ===========================================================================================
describe.skipIf(LEG === 'PGlite')('U-4d verifier — lock-wait proof on real Postgres', () => {
  interface Harness { observed: boolean; waiter: string; polls: number }

  function watchingAllocator(h: Harness): ReturnType<typeof createCounterAllocator> {
    const real = createCounterAllocator();
    let first = true;
    return {
      async allocate(tx, companyId) {
        const nr = await real.allocate(tx, companyId);
        if (first) {
          first = false; // only the FIRST to return (it holds the counter row lock) polls
          const mon = new pg.Client({ connectionString: process.env['DATABASE_URL'] });
          await mon.connect();
          try {
            const deadline = Date.now() + 2_000;
            while (Date.now() < deadline) {
              h.polls += 1;
              const rows = (await mon.query(
                `SELECT pid, wait_event_type, wait_event, state, left(query, 120) AS q
                   FROM pg_stat_activity
                  WHERE datname = current_database() AND pid <> pg_backend_pid() AND wait_event_type = 'Lock'`)).rows as Array<Record<string, unknown>>;
              if (rows.length > 0) { h.observed = true; h.waiter = JSON.stringify(rows); break; }
              await new Promise((res) => setTimeout(res, 20));
            }
          } finally { await mon.end(); }
        }
        return nr;
      },
    };
  }

  async function setup(): Promise<{ db: Awaited<ReturnType<typeof migratedDb>>; sale: FinalisationResult }> {
    const db = await migratedDb();
    const sale = await finaliseSale(db, deps(), aTwoLineSale({ eventId: eventId('91'), transId: asTransId(String(eventId('91'))) }));
    return { db, sale };
  }
  // L-COFFEE sold 125,00/100,00. Two refunds of 80,00/64,00 each: together 160,00 > 125,00.
  const refund = (sale: FinalisationResult, id: string) =>
    aPartialRefund(sale, eventId(id), [{ lineId: 'L-COFFEE', inMinor: 8_000n, exMinor: 6_400n }]);

  async function outcome(db: Db, label: string, settled: PromiseSettledResult<FinalisationResult>[], h: Harness) {
    const codes = settled.map((s) => (s.status === 'fulfilled' ? `ok nr=${s.value.nr}` : `refused ${String((s.reason as { code?: string }).code)}`));
    const series = await nrSeries(db);
    const counter = await db.query<{ next_value: bigint }>('SELECT next_value FROM consecutive_number_counter WHERE company_id = $1', [ID.company]);
    const refunds = await db.query<{ n: bigint }>(`SELECT count(*) AS n FROM journal_transaction WHERE trans_type = 'PARTIAL_REFUND'`);
    const w = await walkChain(db, ID.company, ID.register);
    say(`${label}: lockWaitObserved=${String(h.observed)} polls=${String(h.polls)} waiter=${h.waiter || '-'}`);
    say(`${label}: outcomes=${codes.join(' | ')} series=${series.join(',')} counter.next=${String(counter[0]?.next_value)} refundsCommitted=${String(refunds[0]?.n)} chainIntact=${String(w.intact)} links=${w.segments.flatMap((s) => s.links.map((l) => l.nr)).join(',')}`);
    expect(settled.filter((s) => s.status === 'fulfilled')).toHaveLength(1);
    const rej = settled.filter((s): s is PromiseRejectedResult => s.status === 'rejected');
    expect(rej).toHaveLength(1);
    expect((rej[0]!.reason as { code?: string }).code).toBe('cumulative-refund-exceeds-original');
    expect(series).toEqual(['1', '2']);
    expect(String(counter[0]?.next_value)).toBe('3');
    expect(String(refunds[0]?.n)).toBe('1');
    expect(w.intact).toBe(true);
  }

  it('CONCURRENT: second backend observed waiting on the lock; exactly one commits', async () => {
    const { db, sale } = await setup();
    const h: Harness = { observed: false, waiter: '', polls: 0 };
    const d = deps({ allocator: watchingAllocator(h) });
    const settled = await Promise.allSettled([recordCorrection(db, d, refund(sale, 'a1')), recordCorrection(db, d, refund(sale, 'a2'))]);
    await outcome(db, 'CONCURRENT', settled, h);
    expect(h.observed).toBe(true);
    expect(h.waiter).toContain('consecutive_number_counter');
  });

  it('CONTROL (sequential): the same harness observes NO lock wait; same outcome', async () => {
    const { db, sale } = await setup();
    const h: Harness = { observed: false, waiter: '', polls: 0 };
    const d = deps({ allocator: watchingAllocator(h) });
    const settled: PromiseSettledResult<FinalisationResult>[] = [];
    settled.push(...(await Promise.allSettled([recordCorrection(db, d, refund(sale, 'b1'))])));
    settled.push(...(await Promise.allSettled([recordCorrection(db, d, refund(sale, 'b2'))])));
    await outcome(db, 'CONTROL', settled, h);
    expect(h.observed).toBe(false);
    expect(h.polls).toBeGreaterThan(5);
  });
});
