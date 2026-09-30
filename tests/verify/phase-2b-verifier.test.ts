/**
 * VERIFIER harness — PHASE verification of item 2b, PLAN.md §8 rows V-1 … V-7 (V-6: runtime half).
 * Written by the verifier, independent of the coders' tests. Not intended to merge: verify/ branch only.
 *
 * Everything recorded goes through the PUBLIC API (`finaliseSale`, `recordCorrection`,
 * `replayEvents`/`readReplayStream`). Expected values are HAND-TYPED below before the first run and
 * printed next to the actuals. Every line this file prints starts with `[VERIFY 2b <leg>]`.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash, verify as cryptoVerify, X509Certificate } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { migrate } from '../../db/migrate';
import { asPaymentType, asTransId, type MinorUnits } from '../../src/contract/types';
import type { Db, DbDriver } from '../../src/db/port';
import { createDb } from '../../src/db/port';
import { recordCorrection } from '../../src/core/correction';
import { finaliseSale, type FinalisationResult, type FinaliseDeps, type FinalisationSigner } from '../../src/core/finalise';
import { projectionDump } from '../../src/core/projections';
import { readReplayStream, replayEvents } from '../../src/core/replay';
import { receiptSourceFromPayload } from '../../src/core/receipt-source';
import { buildTaxRule } from '../../src/core/tax';
import { appendOnly, JOURNAL_TABLES } from '../../src/journal/append-only';
import * as repository from '../../src/journal/repository';
import { readEventById } from '../../src/journal/repository';
import { createCounterAllocator } from '../../src/numbering/counter-allocator';
import { receiptDigest, receiptText, render } from '../../src/receipt/render';
import * as receiptStore from '../../src/receipt/store';
import { readRenderedReceipt, verifyStoredReceipt } from '../../src/receipt/store';
import { walkChain, type ChainLink } from '../../src/signing/chain';
import { resetPublicSchema } from '../support/reset-schema';
import { sharedDevKeys } from '../signing/helpers/dev-certificates';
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
import { deps, devKey, privateKeys, signerFor } from '../core/finalise-fixture';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const DRIVER = fileURLToPath(new URL('../signing/authority/verify.py', import.meta.url));
const PIPELINE = fileURLToPath(new URL('./v109_pipeline.py', import.meta.url));
const PY = process.env['PYTHON'] ?? (process.platform === 'win32' ? 'py' : 'python3');
const PY_V109 = process.env['PYTHON_V109'] ?? PY;

afterAll(async () => {
  await closeAll();
});

const say = (...parts: unknown[]): void => {
  console.log(`[VERIFY 2b ${LEG}]`, ...parts);
};
const sha = (s: string | Uint8Array): string => createHash('sha256').update(s).digest('hex');

// ===========================================================================================
// HAND-TYPED EXPECTATIONS — typed before the first run.
//
// TENANT A = café CVR 12345678, two registers A (123.45678-A) and B (123.45678-B), one key (devKey,
// cert organizationIdentifier 87654321). Business date 2026-06-01 (all times < 22:00Z). emp 1002.
//
//  nr1  S1 reg A  two-line 200,00/160,00 @25%  card 201  10:00Z
//  nr2  S2 reg B  one-line 125,00/100,00 @25%  cash 101  10:01Z
//  nr3  S3 reg A  one-line 125,00/100,00 @25%  cash 101  10:02Z
//  ---  X1 reg B  sale whose SIGNER FAILS after allocate → rolled back, burns no number
//  nr4  S4 reg B  two-line 200,00/160,00 @25%  card 201  10:04Z
//  nr5  C1 reg A  FULL_CANCELLATION of S3   -125,00/-100,00  cash 101  10:05Z
//  nr6  C2 reg B  PARTIAL_REFUND of S1 (reg A original) L-BUN -75,00/-60,00 cash 101  10:06Z
//  ---  VAT-RATE CHANGE: from here, new sales use 20 %
//  nr7  S5 reg A  one-line 120,00/100,00 @20%  cash 101  10:07Z
//  nr8  C3 reg A  PARTIAL_REFUND of S1 L-COFFEE -25,00/-20,00 (inherits 25 % verbatim) cash 101 10:08Z
//  nr9..14  CONCURRENT burst: 3 × reg A + 3 × reg B one-line 125,00/100,00 @25% cash 101, 12:00..12:05Z,
//           plus X2 on reg B whose signer fails (rolled back) — fired together with Promise.all.
//
// TENANT B = CVR 23456789, register 234.56789-A, key = sharedDevKeys().tenantB (NTRDK-99999999). emp 2001.
//  nr1  T1  one-line 125,00/100,00 cash 101  10:15:30Z
//  nr2  T2  one-line 125,00/100,00 cash 101  10:16:30Z
// ===========================================================================================
const REG_A_IN = '67000'; // 20000+12500-12500+12000-2500+3*12500
const REG_A_EX = '54000'; // 16000+10000-10000+10000-2000+3*10000
const REG_B_IN = '62500'; // 12500+20000-7500+3*12500
const REG_B_EX = '50000'; // 10000+16000-6000+3*10000
const EXPECTED_DUMP_ROWS: Array<[string, Record<string, string>]> = [
  ['proj_register_day_totals', { cashRegisterId: ID.register, businessDate: '2026-06-01', currency: 'DKK', totalInMinor: REG_A_IN, totalExMinor: REG_A_EX, transactionCount: '8' }],
  ['proj_register_day_totals', { cashRegisterId: ID.registerB, businessDate: '2026-06-01', currency: 'DKK', totalInMinor: REG_B_IN, totalExMinor: REG_B_EX, transactionCount: '6' }],
  ['proj_seller_totals', { cashRegisterId: ID.register, businessDate: '2026-06-01', empId: '1002', currency: 'DKK', totalInMinor: REG_A_IN, totalExMinor: REG_A_EX, transactionCount: '8' }],
  ['proj_seller_totals', { cashRegisterId: ID.registerB, businessDate: '2026-06-01', empId: '1002', currency: 'DKK', totalInMinor: REG_B_IN, totalExMinor: REG_B_EX, transactionCount: '6' }],
  ['proj_tender_totals', { cashRegisterId: ID.register, businessDate: '2026-06-01', paymentType: '101', currency: 'DKK', totalMinor: '47000', paymentCount: '7' }],
  ['proj_tender_totals', { cashRegisterId: ID.register, businessDate: '2026-06-01', paymentType: '201', currency: 'DKK', totalMinor: '20000', paymentCount: '1' }],
  ['proj_tender_totals', { cashRegisterId: ID.registerB, businessDate: '2026-06-01', paymentType: '101', currency: 'DKK', totalMinor: '42500', paymentCount: '5' }],
  ['proj_tender_totals', { cashRegisterId: ID.registerB, businessDate: '2026-06-01', paymentType: '201', currency: 'DKK', totalMinor: '20000', paymentCount: '1' }],
];
const expectedDump = EXPECTED_DUMP_ROWS.map(([t, f]) => `${t}\t${JSON.stringify(f)}\n`).join('');
const EXPECTED_SERIES_A = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14'];

// Tenant B identity
const T2 = {
  company: '018f7b00-0004-7000-8000-0000000000b1',
  location: '018f7b00-0004-7000-8000-0000000000b2',
  register: '018f7b00-0004-7000-8000-0000000000b3',
  employee: '018f7b00-0004-7000-8000-0000000000b4',
  signingKey: '018f7b00-0004-7000-8000-0000000000b5',
  cvr: '23456789',
  registerId: '234.56789-A',
} as const;
// Hand-typed signed message for tenant B's first sale (event id ...0000000000c1, 10:15:30Z = 12:15:30 CEST).
const EXPECTED_T1_MESSAGE = '0;1;018f7b00-0004-7000-8000-0000000000c1;SALE;2026-06-01;12:15:30;2001;125.00;100.00;234.56789-A;23456789';

const VAT_20 = buildTaxRule({ label: 'Moms 20%', rateBasisPoints: 2000n });

/** The deps with a signer whose `sign` throws — after `allocate` has taken a number. */
function failingSignerDeps(): FinaliseDeps {
  const base = signerFor();
  return deps({
    signerFor: (tx: Db): FinalisationSigner => {
      const s = base(tx);
      return { ...s, sign: async () => { throw new Error('verifier-injected: signing device offline'); } };
    },
  });
}

async function nrSeries(db: Db, companyId: string): Promise<string[]> {
  const rows = await db.query<{ nr: string }>('SELECT nr FROM journal_transaction WHERE company_id = $1 ORDER BY nr::bigint', [companyId]);
  return rows.map((r) => r.nr);
}
async function counterNext(db: Db, companyId: string): Promise<string> {
  const c = await db.query<{ next_value: bigint }>('SELECT next_value FROM consecutive_number_counter WHERE company_id = $1', [companyId]);
  return String(c[0]?.next_value);
}

/** Independent chain walk: order by following previous_signature from '0', verify each link with node crypto. */
async function independentWalk(db: Db, companyId: string, cashRegisterId: string): Promise<{ ok: boolean; order: string[]; notes: string[] }> {
  const rows = await db.query<{ nr: string; signature: string; previous_signature: string; signed_message: string; certificate_pem: string }>(
    `SELECT t.nr, t.signature, t.previous_signature, t.signed_message, k.certificate_pem
       FROM journal_transaction t JOIN signing_key k ON k.id = t.signing_key_id
      WHERE t.company_id = $1 AND t.cash_register_id = $2`, [companyId, cashRegisterId]);
  const bySeed = new Map<string, typeof rows>();
  for (const r of rows) bySeed.set(r.previous_signature, [...(bySeed.get(r.previous_signature) ?? []), r]);
  const notes: string[] = [];
  const order: string[] = [];
  let prev = '0';
  let ok = true;
  for (;;) {
    const next = bySeed.get(prev) ?? [];
    if (next.length === 0) break;
    if (next.length > 1) { ok = false; notes.push(`fork after ${prev.slice(0, 8)}`); break; }
    const r = next[0]!;
    const fields = r.signed_message.split(';');
    if (fields[0] !== prev) { ok = false; notes.push(`nr ${r.nr}: message field 1 != previous signature`); }
    const good = cryptoVerify('sha512', createHash('sha512').update(r.signed_message, 'utf8').digest(), r.certificate_pem, Buffer.from(r.signature, 'base64'));
    if (!good) { ok = false; notes.push(`nr ${r.nr}: signature does not verify`); }
    order.push(r.nr);
    prev = r.signature;
  }
  if (order.length !== rows.length) { ok = false; notes.push(`walked ${String(order.length)} of ${String(rows.length)} rows`); }
  return { ok, order, notes };
}

function authorityCase(l: ChainLink): unknown {
  return {
    id: `${l.companyIdent}/${l.registerId}#${l.nr}:${l.transType}`, message: l.signedMessage, signature: l.signature,
    fields: {
      previousSignature: l.previousSignature, nr: l.nr, transId: l.transId, transType: l.transType,
      transDate: l.transDate, transTime: l.transTime, empId: l.empId,
      transAmntIn: (Number(l.transAmntInMinor) / 100).toFixed(2), transAmntEx: (Number(l.transAmntExMinor) / 100).toFixed(2),
      registerId: l.registerId, companyIdent: l.companyIdent,
    },
  };
}
type DriverReport = { harnessError?: string; scripts: Record<string, { available: boolean; error?: string; results?: Array<{ id: string; message_matches_ours: boolean; accepted: boolean }> }> };
function runAuthorityImport(certificatePem: string, cases: unknown[]): DriverReport {
  const res = spawnSync(PY, [DRIVER], { input: JSON.stringify({ repoRoot: REPO_ROOT, certificatePem, cases }), encoding: 'utf8', maxBuffer: 32 << 20 });
  if (res.status !== 0) say('authority import driver exit', res.status, (res.stderr ?? '').slice(-600));
  return JSON.parse(res.stdout) as DriverReport;
}
type PipelineReport = { lxml?: string; harnessError?: string; tb?: string; xmlBytes?: number; registers?: Record<string, number>; signatureCheckName?: string; statusError?: string; signature_error_flag?: boolean | null; validations?: Array<{ check: string; status: string; type: string; element: string; row: string }> };
function runPipeline(companyIdent: string, links: Map<string, ChainLink[]>, tamper?: { registerId: string; index: number }): PipelineReport {
  const registers: Record<string, unknown[]> = {};
  for (const [reg, ls] of links) {
    registers[reg] = ls.map((l, i) => {
      let sig = l.signature;
      if (tamper && tamper.registerId === reg && tamper.index === i) sig = (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1);
      return {
        nr: l.nr, transID: l.transId, transType: l.transType,
        transAmntIn: (Number(l.transAmntInMinor) / 100).toFixed(2), transAmntEx: (Number(l.transAmntExMinor) / 100).toFixed(2),
        amntTp: l.signedMessage.includes('REFUND') || l.signedMessage.includes('CANCELLATION') ? 'D' : 'C',
        empID: l.empId, transDate: l.transDate, transTime: l.transTime, signature: sig, certificateData: l.certificatePem,
      };
    });
  }
  const res = spawnSync(PY_V109, [PIPELINE], { input: JSON.stringify({ repoRoot: REPO_ROOT, companyIdent, registers }), encoding: 'utf8', maxBuffer: 64 << 20, timeout: 300_000 });
  if (res.status !== 0) say('v109 pipeline exit', res.status, (res.stderr ?? '').slice(-1500));
  return JSON.parse(res.stdout) as PipelineReport;
}

async function chainLinks(db: Db, companyId: string, registerUuid: string): Promise<ChainLink[]> {
  const w = await walkChain(db, companyId, registerUuid);
  return w.segments.flatMap((s) => s.links);
}

const MASTER_TABLES = ['company', 'location', 'cash_register', 'employee', 'signing_key', 'chain_segment'] as const;
type Rows = readonly Record<string, unknown>[];

// ===========================================================================================
describe('2b phase verification — integrated stream (V-4, V-3, V-5, V-2, V-7, V-1)', () => {
  let db: DbDriver;
  const r: Record<string, FinalisationResult> = {};
  const s1ReceiptAtIssue: { bytes?: Uint8Array; digest?: string } = {};

  it('records the stream through the public API (incl. a rate change, rollbacks, a concurrent burst, a second tenant)', async () => {
    db = await migratedDb({ withSecondRegister: true });
    const d = deps();
    const at = (hhmm: string): Date => new Date(`2026-06-01T${hhmm}:00.000Z`);
    const id = (s: string) => ({ eventId: eventId(s), transId: asTransId(String(eventId(s))) });

    r.S1 = await finaliseSale(db, d, aTwoLineSale({ ...id('101'), occurredAt: at('10:00') }));
    s1ReceiptAtIssue.bytes = r.S1.receipt!.bytes; s1ReceiptAtIssue.digest = r.S1.receipt!.digest;
    r.S2 = await finaliseSale(db, d, aSale({ ...id('102'), cashRegisterId: ID.registerB, occurredAt: at('10:01') }));
    r.S3 = await finaliseSale(db, d, aSale({ ...id('103'), occurredAt: at('10:02') }));

    const beforeX1 = await counterNext(db, ID.company);
    let x1: string;
    try { await finaliseSale(db, failingSignerDeps(), aSale({ ...id('1f1'), cashRegisterId: ID.registerB, occurredAt: at('10:03') })); x1 = 'SUCCEEDED (unexpected)'; }
    catch (e) { x1 = `refused: ${(e as Error).message.slice(0, 90)}`; }
    const afterX1 = await counterNext(db, ID.company);
    say(`V-4 rollback X1 (signer fails after allocate): ${x1} | counter.next before=${beforeX1} after=${afterX1} (expected 4 / 4)`);
    expect(beforeX1).toBe('4');
    expect(afterX1).toBe('4');

    r.S4 = await finaliseSale(db, d, aTwoLineSale({ ...id('104'), cashRegisterId: ID.registerB, occurredAt: at('10:04') }));
    r.C1 = await recordCorrection(db, d, aFullCancellation(r.S3, eventId('105'), { occurredAt: at('10:05') }));
    r.C2 = await recordCorrection(db, d, aPartialRefund(r.S1, eventId('106'), [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n }], { cashRegisterId: ID.registerB, occurredAt: at('10:06') }));
    // ---- VAT-rate change ----
    r.S5 = await finaliseSale(db, d, aSale({
      ...id('107'), occurredAt: at('10:07'), transAmntInMinor: 12_000n as MinorUnits, transAmntExMinor: 10_000n as MinorUnits,
      lines: [{ nr: '1', lineId: 'L1', lineType: 'article', description: 'Kaffe, stor', lineAmntInMinor: 12_000n as MinorUnits, lineAmntExMinor: 10_000n as MinorUnits, qnt: '1.000000', artId: 'COFFEE', taxRule: VAT_20 }],
      payments: [{ nr: '1', paymentType: asPaymentType('101'), amountMinor: 12_000n as MinorUnits, empId: '1002', label: 'Kontant' }],
    }));
    r.C3 = await recordCorrection(db, d, aPartialRefund(r.S1, eventId('108'), [{ lineId: 'L-COFFEE', inMinor: 2_500n, exMinor: 2_000n }], { occurredAt: at('10:08') }));

    // ---- Concurrent burst: 3 × reg A, 3 × reg B, + X2 (reg B, fails after allocate) ----
    const burst = [
      finaliseSale(db, deps(), aSale({ ...id('201'), occurredAt: at('12:00') })),
      finaliseSale(db, deps(), aSale({ ...id('202'), cashRegisterId: ID.registerB, occurredAt: at('12:01') })),
      finaliseSale(db, failingSignerDeps(), aSale({ ...id('2f2'), cashRegisterId: ID.registerB, occurredAt: at('12:01') })),
      finaliseSale(db, deps(), aSale({ ...id('203'), occurredAt: at('12:02') })),
      finaliseSale(db, deps(), aSale({ ...id('204'), cashRegisterId: ID.registerB, occurredAt: at('12:03') })),
      finaliseSale(db, deps(), aSale({ ...id('205'), occurredAt: at('12:04') })),
      finaliseSale(db, deps(), aSale({ ...id('206'), cashRegisterId: ID.registerB, occurredAt: at('12:05') })),
    ];
    const settled = await Promise.allSettled(burst);
    say('V-4 concurrent burst outcomes:', settled.map((s, i) => `#${String(i)} ${s.status === 'fulfilled' ? `nr=${s.value.nr} reg=${s.value.payload.receiptContext.registerId}` : `REFUSED ${(s.reason as Error).message.slice(0, 60)}`}`).join(' | '));
    expect(settled.filter((s) => s.status === 'rejected')).toHaveLength(1);
    expect(settled[2]!.status).toBe('rejected');

    // ---- Tenant B ----
    await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [T2.company, T2.cvr, 'Bageriet Vesterbro ApS']);
    await db.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [T2.location, T2.company, 'Vesterbro']);
    await db.query('INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number) VALUES ($1,$2,$3,$4,$5)', [T2.register, T2.company, T2.location, T2.registerId, 'SN-T2-1']);
    await db.query('INSERT INTO employee (id, company_id, emp_id) VALUES ($1, $2, $3)', [T2.employee, T2.company, '2001']);
    const kB = sharedDevKeys().tenantB;
    await db.query('INSERT INTO signing_key (id, company_id, cash_register_id, key_version, certificate_pem, valid_from) VALUES ($1,$2,$3,$4,$5,$6)',
      [T2.signingKey, T2.company, T2.register, 'dev-1', kB.certificatePem, new Date('2024-01-01T00:00:00Z')]);
    privateKeys.set(T2.company, T2.register, 'dev-1', kB.privateKeyPem);
    const t2 = (s: string, t: string) => aSale({
      ...id(s), companyId: T2.company, cashRegisterId: T2.register, employeeId: T2.employee, empId: '2001', occurredAt: new Date(`2026-06-01T${t}.000Z`),
      payments: [{ nr: '1', paymentType: asPaymentType('101'), amountMinor: 12_500n as MinorUnits, empId: '2001', label: 'Kontant' }],
    });
    r.T1 = await finaliseSale(db, d, t2('c1', '10:15:30'));
    r.T2 = await finaliseSale(db, d, t2('c2', '10:16:30'));

    const got = Object.entries(r).map(([k, v]) => `${k}:nr=${v.nr}/${v.transType}/${v.payload.receiptContext.registerId}`).join(' ');
    say('recorded:', got);
    expect([r.S1.nr, r.S2.nr, r.S3.nr, r.S4.nr, r.C1.nr, r.C2.nr, r.S5.nr, r.C3.nr]).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    expect([r.T1.nr, r.T2.nr]).toEqual(['1', '2']);
  });

  it('V-4 — two registers interleaving under one CVR → one gap-free series; rollbacks leave no gap', async () => {
    const series = await nrSeries(db, ID.company);
    const perReg = await db.query<{ register_id: string; nrs: string }>(
      `SELECT c.register_id, string_agg(t.nr, ',' ORDER BY t.nr::bigint) AS nrs FROM journal_transaction t JOIN cash_register c ON c.id = t.cash_register_id
        WHERE t.company_id = $1 GROUP BY c.register_id ORDER BY c.register_id`, [ID.company]);
    const counter = await counterNext(db, ID.company);
    const dupes = await db.query<{ n: bigint }>('SELECT count(*) - count(DISTINCT nr) AS n FROM journal_transaction WHERE company_id = $1', [ID.company]);
    const fails = await db.query<{ n: bigint }>(`SELECT count(*) AS n FROM journal_event WHERE event_id IN ($1, $2)`, [eventId('1f1'), eventId('2f2')]);
    say(`V-4 EXPECTED series: ${EXPECTED_SERIES_A.join(',')}  counter.next=15  duplicates=0  rolled-back events persisted=0`);
    say(`V-4 ACTUAL   series: ${series.join(',')}  counter.next=${counter}  duplicates=${String(dupes[0]?.n)}  rolled-back events persisted=${String(fails[0]?.n)}`);
    say('V-4 per-register slices of the ONE series:', perReg.map((x) => `${x.register_id}=[${x.nrs}]`).join(' '));
    expect(series).toEqual(EXPECTED_SERIES_A);
    expect(counter).toBe('15');
    expect(String(dupes[0]?.n)).toBe('0');
    expect(String(fails[0]?.n)).toBe('0');
    expect(perReg).toHaveLength(2);
    const tenantB = await nrSeries(db, T2.company);
    say(`V-4 tenant B (other CVR) series: ${tenantB.join(',')} (expected 1,2 — its own series)`);
    expect(tenantB).toEqual(['1', '2']);
  });

  it('V-3 — both chains of the two-register stream walk end to end, head seeds with "0" (product walk + independent walk)', async () => {
    for (const [name, reg] of [['A', ID.register], ['B', ID.registerB]] as const) {
      const w = await walkChain(db, ID.company, reg);
      const ind = await independentWalk(db, ID.company, reg);
      const firstMsg = w.segments[0]?.links[0]?.signedMessage ?? '';
      say(`V-3 reg ${name}: product walk intact=${String(w.intact)} segments=${String(w.segments.length)} seed=${JSON.stringify(w.segments[0]?.seedSignature)} defects=${JSON.stringify(w.segments.flatMap((s) => s.defects))} links=${w.segments.flatMap((s) => s.links.map((l) => l.nr)).join(',')}`);
      say(`V-3 reg ${name}: independent walk ok=${String(ind.ok)} order=${ind.order.join(',')} notes=${JSON.stringify(ind.notes)}; first message starts ${JSON.stringify(firstMsg.slice(0, 4))}`);
      expect(w.intact).toBe(true);
      expect(w.segments).toHaveLength(1);
      expect(w.segments[0]!.seedSignature).toBe('0');
      expect(firstMsg.startsWith('0;1;') || firstMsg.startsWith('0;2;')).toBe(true);
      expect(ind.ok).toBe(true);
      expect(ind.order.join(',')).toBe(w.segments[0]!.links.map((l) => l.nr).join(','));
    }
    const a = await independentWalk(db, ID.company, ID.register);
    const b = await independentWalk(db, ID.company, ID.registerB);
    expect(a.order.slice(0, 5)).toEqual(['1', '3', '5', '7', '8']);
    expect(b.order.slice(0, 3)).toEqual(['2', '4', '6']);
    expect([...a.order, ...b.order].map(Number).sort((x, y) => x - y).map(String)).toEqual(EXPECTED_SERIES_A);
  });

  it('V-5 — two tenants, two different keys, both sign and verify; certificate subject ≠ companyIdent', async () => {
    const certA = new X509Certificate(devKey().certificatePem);
    const certB = new X509Certificate(sharedDevKeys().tenantB.certificatePem);
    const kA = await db.query<{ certificate_pem: string }>('SELECT DISTINCT certificate_pem FROM signing_key WHERE company_id = $1', [ID.company]);
    const kB = await db.query<{ certificate_pem: string }>('SELECT DISTINCT certificate_pem FROM signing_key WHERE company_id = $1', [T2.company]);
    say(`V-5 tenant A cert subject: ${certA.subject.replace(/\n/g, ', ')} | fp ${certA.fingerprint256.slice(0, 23)}`);
    say(`V-5 tenant B cert subject: ${certB.subject.replace(/\n/g, ', ')} | fp ${certB.fingerprint256.slice(0, 23)}`);
    expect(certA.fingerprint256).not.toBe(certB.fingerprint256);
    expect(certA.publicKey.export({ format: 'pem', type: 'spki' })).not.toBe(certB.publicKey.export({ format: 'pem', type: 'spki' }));
    expect(kA.map((x) => x.certificate_pem)).toEqual([devKey().certificatePem]);
    expect(kB.map((x) => x.certificate_pem)).toEqual([sharedDevKeys().tenantB.certificatePem]);

    say(`V-5 EXPECTED T1 message: ${EXPECTED_T1_MESSAGE}`);
    say(`V-5 ACTUAL   T1 message: ${r.T1!.signedMessage}`);
    expect(r.T1!.signedMessage).toBe(EXPECTED_T1_MESSAGE);

    const v = (msg: string, sig: string, pem: string): boolean => cryptoVerify('sha512', createHash('sha512').update(msg, 'utf8').digest(), pem, Buffer.from(sig, 'base64'));
    const matrix = {
      'A-sig under A-cert': v(r.S1!.signedMessage, r.S1!.signature, devKey().certificatePem),
      'B-sig under B-cert': v(r.T1!.signedMessage, r.T1!.signature, sharedDevKeys().tenantB.certificatePem),
      'A-sig under B-cert': v(r.S1!.signedMessage, r.S1!.signature, sharedDevKeys().tenantB.certificatePem),
      'B-sig under A-cert': v(r.T1!.signedMessage, r.T1!.signature, devKey().certificatePem),
    };
    say('V-5 cross-verification matrix (expected true,true,false,false):', JSON.stringify(matrix));
    expect(Object.values(matrix)).toEqual([true, true, false, false]);

    // Field 11 of EVERY signed message = the company's CVR, never the certificate's identity.
    const rows = await db.query<{ cvr: string; signed_message: string }>(
      'SELECT c.cvr, t.signed_message FROM journal_transaction t JOIN company c ON c.id = t.company_id');
    const certIds = [certA.subject, certB.subject].join('\n');
    const bad = rows.filter((x) => { const f = x.signed_message.split(';'); return f[10] !== x.cvr || certIds.includes(`=${f[10]!}`); });
    say(`V-5 field-11 check over ${String(rows.length)} signed rows: mismatches=${String(bad.length)}; companyIdents seen=${[...new Set(rows.map((x) => x.signed_message.split(';')[10]))].join(',')}; cert org identifiers = 87654321 / NTRDK-99999999`);
    expect(rows.length).toBe(16);
    expect(bad).toHaveLength(0);
    expect(certA.subject).toContain('87654321');
    expect(certB.subject).toContain('NTRDK-99999999');

    const wB = await walkChain(db, T2.company, T2.register);
    say(`V-5 tenant B chain: intact=${String(wB.intact)} seed=${JSON.stringify(wB.segments[0]?.seedSignature)} links=${wB.segments.flatMap((s) => s.links.map((l) => l.nr)).join(',')}`);
    expect(wB.intact).toBe(true);
  });

  it('V-2 — Skattestyrelsen v1.0.9 + krypterings-verifikationsscript over every signature this system produced', async () => {
    const tenants = [
      { name: 'A', cvr: '12345678', pem: devKey().certificatePem, regs: [ID.register, ID.registerB], company: ID.company },
      { name: 'B', cvr: T2.cvr, pem: sharedDevKeys().tenantB.certificatePem, regs: [T2.register], company: T2.company },
    ];
    let total = 0;
    for (const t of tenants) {
      const byReg = new Map<string, ChainLink[]>();
      for (const reg of t.regs) { const ls = await chainLinks(db, t.company, reg); byReg.set(ls[0]!.registerId, ls); }
      const cases = [...byReg.values()].flat().map(authorityCase);
      total += cases.length;

      // (a) the two authority verification cores, imported unmodified (tests/signing/authority/verify.py)
      const imp = runAuthorityImport(t.pem, cases);
      expect(imp.harnessError).toBeUndefined();
      for (const [name, s] of Object.entries(imp.scripts)) {
        const acc = (s.results ?? []).filter((x) => x.accepted && x.message_matches_ours).length;
        say(`V-2 tenant ${t.name} import-core ${name}: available=${String(s.available)} ${s.error ?? ''} accepted+message-matches ${String(acc)}/${String(cases.length)}`);
        for (const x of s.results ?? []) if (!(x.accepted && x.message_matches_ours)) say(`   REJECTED ${x.id} accepted=${String(x.accepted)} msg=${String(x.message_matches_ours)}`);
        expect(s.available).toBe(true);
        expect(acc).toBe(cases.length);
      }

      // (b) v1.0.9 WHOLE PIPELINE (XMLValidator.run_analysis) over a SAF-T file carrying our signatures
      const rep = runPipeline(t.cvr, byReg);
      if (rep.harnessError) say('V-2 pipeline harness error:', rep.harnessError, rep.tb);
      expect(rep.harnessError).toBeUndefined();
      const sigName = rep.signatureCheckName!;
      const all = rep.validations ?? [];
      const sigRows = all.filter((x) => x.check === sigName);
      say(`V-2 tenant ${t.name} v1.0.9 pipeline (lxml ${String(rep.lxml)}): xml=${String(rep.xmlBytes)}B registers=${JSON.stringify(rep.registers)} signature_error=${String(rep.signature_error_flag)}`);
      for (const x of all) say(`   v1.0.9 [${x.check}] status=${x.status} type=${x.type} element=${x.element} row=${x.row}`);
      expect(rep.signature_error_flag).not.toBe(true);
      expect(sigRows.filter((x) => x.status === rep.statusError)).toHaveLength(0);

      // (c) negative control — one flipped signature must be caught by the same pipeline
      const firstReg = [...byReg.keys()][0]!;
      const tamperAt = Math.min(2, byReg.get(firstReg)!.length - 1);
      const neg = runPipeline(t.cvr, byReg, { registerId: firstReg, index: tamperAt });
      const negSig = (neg.validations ?? []).filter((x) => x.check === sigName && x.status === neg.statusError);
      say(`V-2 tenant ${t.name} NEGATIVE CONTROL (link #${String(tamperAt + 1)} of ${firstReg} tampered): signature_error=${String(neg.signature_error_flag)} signature-check errors=${negSig.map((x) => x.type).join(',')}`);
      expect(neg.signature_error_flag).toBe(true);
      expect(negSig.length).toBeGreaterThan(0);
    }
    say(`V-2 total signatures submitted to the authority cores: ${String(total)} (expected 16)`);
    expect(total).toBe(16);
  }, 600_000);

  it('V-7 — historical receipt re-renders identical after the VAT-rate change; digest matches', async () => {
    const issued = s1ReceiptAtIssue.bytes!;
    const ev = await readEventById(db, r.S1!.eventId);
    const rerendered = render(receiptSourceFromPayload(ev!.payload as never));
    const stored = await readRenderedReceipt(db, r.S1!.transactionId, r.S1!.receipt!.rendererVersion);
    const integrity = await verifyStoredReceipt(db, r.S1!.transactionId);
    const text = receiptText(issued);
    say('V-7 S1 receipt AS ISSUED (25 %, before the change):\n' + text);
    say('V-7 S5 receipt (20 %, after the change):\n' + receiptText(r.S5!.receipt!.bytes));
    say('V-7 C3 refund of S1 after the change (must still say 25 %):\n' + receiptText(r.C3!.receipt!.bytes));
    const same = Buffer.compare(Buffer.from(rerendered.bytes), Buffer.from(issued)) === 0;
    say(`V-7 re-render after rate change byte-identical to as-issued=${String(same)}; stored bytes identical=${String(Buffer.compare(Buffer.from(stored!.bytes), Buffer.from(issued)) === 0)}`);
    say(`V-7 digests: at-issue=${s1ReceiptAtIssue.digest!} rerender=${receiptDigest(rerendered.bytes)} journal=${String(integrity.journalDigest)} integrity=${integrity.status}`);
    expect(same).toBe(true);
    expect(receiptDigest(rerendered.bytes)).toBe(s1ReceiptAtIssue.digest);
    expect(integrity.status).toBe('intact');
    expect(integrity.journalDigest).toBe(s1ReceiptAtIssue.digest);
    // Hand-typed content: S1 at 25 %: Grundlag 160,00, Moms 40,00; no 20 % anywhere on it.
    expect(text).toContain('Moms 25%');
    expect(text).not.toContain('Moms 20%');
    expect(text).toMatch(/Grundlag\s+160,00/);
    expect(text).toMatch(/Moms\s+40,00/);
    const s5 = receiptText(r.S5!.receipt!.bytes);
    expect(s5).toContain('Moms 20%');
    expect(s5).toMatch(/Grundlag\s+100,00/);
    expect(s5).toMatch(/Moms\s+20,00/);
    const c3 = receiptText(r.C3!.receipt!.bytes);
    expect(c3).toContain('Moms 25%');
    expect(c3).not.toContain('Moms 20%');
    // Every stored receipt in the store is intact against the journal digest.
    const all = await db.query<{ id: string; nr: string; company_id: string }>('SELECT id, nr, company_id FROM journal_transaction ORDER BY company_id, nr::bigint');
    const statuses = await Promise.all(all.map(async (x) => (await verifyStoredReceipt(db, x.id)).status));
    say(`V-7 verifyStoredReceipt over all ${String(all.length)} transactions: ${[...new Set(statuses)].join(',')}`);
    expect(statuses.every((s) => s === 'intact')).toBe(true);
  });

  it('V-1 — replay into an EMPTY store is byte-identical; replaying again changes nothing', async () => {
    const sourceDump = await projectionDump(db, ID.company);
    say('V-1 EXPECTED (hand-typed) dump:\n' + expectedDump);
    say('V-1 SOURCE (incremental) dump:\n' + sourceDump);
    expect(sourceDump).toBe(expectedDump);
    const events = await readReplayStream(db, ID.company);
    const srcCounts = await db.query<{ t: string; n: bigint }>(
      `SELECT 'ev' AS t, count(*) AS n FROM journal_event WHERE company_id = $1 UNION ALL SELECT 'tx', count(*) FROM journal_transaction WHERE company_id = $1`, [ID.company]);
    say(`V-1 source stream: ${String(events.length)} events; ${srcCounts.map((x) => `${x.t}=${String(x.n)}`).join(' ')}`);

    const master = new Map<string, Rows>();
    for (const t of MASTER_TABLES) master.set(t, await db.query<Record<string, unknown>>(`SELECT * FROM ${t} WHERE ${t === 'company' ? 'id' : 'company_id'} = $1`, [ID.company]));

    // An EMPTY store. PGlite: a brand-new in-process database. Postgres: the (only) test database, reset.
    let target: DbDriver;
    if (LEG === 'PGlite') { target = await createDb(); } else { target = db; }
    await resetPublicSchema(target);
    await migrate(target);
    for (const t of MASTER_TABLES) {
      for (const row of master.get(t) ?? []) {
        const keys = Object.keys(row);
        await target.query(`INSERT INTO ${t} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${String(i + 1)}`).join(', ')})`, keys.map((k) => row[k]));
      }
    }
    const emptyTx = await target.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_transaction');
    expect(String(emptyTx[0]?.n)).toBe('0');
    expect(await projectionDump(target, ID.company)).toBe('');

    await replayEvents(target, ID.company, events);
    const replayed = await projectionDump(target, ID.company);
    say(`V-1 first replay: byte-identical=${String(replayed === sourceDump)} sha256 source=${sha(sourceDump).slice(0, 16)} replay=${sha(replayed).slice(0, 16)}`);
    expect(replayed).toBe(sourceDump);

    const fingerprint = async (): Promise<string> => {
      const parts: string[] = [];
      for (const t of [...JOURNAL_TABLES, 'proj_register_day_totals', 'proj_tender_totals', 'proj_seller_totals', 'consecutive_number_counter']) {
        const n = await target.query<{ n: bigint }>(`SELECT count(*) AS n FROM ${t}`);
        parts.push(`${t}=${String(n[0]?.n)}`);
      }
      return parts.join(' ');
    };
    const fp1 = await fingerprint();
    await replayEvents(target, ID.company, events);
    await replayEvents(target, ID.company, await readReplayStream(target, ID.company));
    const fp2 = await fingerprint();
    const again = await projectionDump(target, ID.company);
    say(`V-1 after first replay : ${fp1}`);
    say(`V-1 after 2nd+3rd replay: ${fp2}`);
    say(`V-1 dump unchanged after re-replay=${String(again === sourceDump)}`);
    expect(fp2).toBe(fp1);
    expect(again).toBe(sourceDump);
    expect(fp1).toContain('journal_event=14 ');
    expect(fp1).toContain('journal_transaction=14 ');

    // The replayed store is a real store: chains intact from '0', receipts intact, series continues.
    for (const reg of [ID.register, ID.registerB]) {
      const w = await walkChain(target, ID.company, reg);
      say(`V-1/V-3 replayed ${reg}: intact=${String(w.intact)} seed=${JSON.stringify(w.segments[0]?.seedSignature)} links=${w.segments.flatMap((s) => s.links.map((l) => l.nr)).join(',')}`);
      expect(w.intact).toBe(true);
    }
    const s1 = await verifyStoredReceipt(target, r.S1!.transactionId);
    say(`V-1/V-7 replayed S1 receipt integrity=${s1.status} digest=${String(s1.storedDigest)} (as issued ${s1ReceiptAtIssue.digest!})`);
    expect(s1.status).toBe('intact');
    expect(s1.storedDigest).toBe(s1ReceiptAtIssue.digest);
    const next = await finaliseSale(target, deps(), aSale({ eventId: eventId('301'), transId: asTransId(String(eventId('301'))), occurredAt: new Date('2026-06-01T14:00:00.000Z') }));
    say(`V-1 next real sale on the replayed store: nr=${next.nr} (expected 15)`);
    expect(next.nr).toBe('15');
    if (LEG === 'PGlite') await target.close();
  });
});

// ===========================================================================================
// V-6 — runtime half. Attempt UPDATE / DELETE / TRUNCATE on journal rows through every handle the
// application hands out, and through the application's guarded Db.
// ===========================================================================================
describe('2b phase verification — V-6 runtime (append-only through every application path)', () => {
  it('the journal modules expose no mutating function', () => {
    const repoFns = Object.entries(repository).filter(([, v]) => typeof v === 'function').map(([k]) => k);
    const storeFns = Object.entries(receiptStore).filter(([, v]) => typeof v === 'function').map(([k]) => k);
    say('V-6 repository exports:', repoFns.join(','));
    say('V-6 receipt store exports:', storeFns.join(','));
    expect(repoFns.every((n) => /^(append|read)/.test(n))).toBe(true);
    expect(storeFns.every((n) => /^(append|read|verify)/.test(n))).toBe(true);
  });

  it('hostile injected allocator + signer, and the guarded Db, cannot UPDATE/DELETE/TRUNCATE a journal row', async () => {
    const db = await migratedDb();
    const s1 = await finaliseSale(db, deps(), aTwoLineSale({ eventId: eventId('401'), transId: asTransId(String(eventId('401'))) }));
    await finaliseSale(db, deps(), aSale({ eventId: eventId('402'), transId: asTransId(String(eventId('402'))), occurredAt: new Date('2026-06-01T10:20:00.000Z') }));

    const cols = new Map<string, string>();
    for (const t of JOURNAL_TABLES) {
      const c = await db.query<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position DESC LIMIT 1`, [t]);
      cols.set(t, c[0]!.column_name);
    }
    const statements = JOURNAL_TABLES.flatMap((t) => [
      `UPDATE ${t} SET ${cols.get(t)!} = ${cols.get(t)!}`,
      `DELETE FROM ${t}`,
      `TRUNCATE ${t}`,
      `update public.${t} set ${cols.get(t)!} = ${cols.get(t)!} where true`,
      `WITH x AS (DELETE FROM ${t} RETURNING 1) SELECT count(*) FROM x`,
    ]);
    const snapshot = async (): Promise<string> => {
      const parts: string[] = [];
      for (const t of JOURNAL_TABLES) {
        const rows = await db.query<Record<string, unknown>>(`SELECT * FROM ${t} ORDER BY 1`);
        parts.push(`${t}:${String(rows.length)}:${sha(JSON.stringify(rows, (_, v) => (typeof v === 'bigint' ? v.toString() : v instanceof Uint8Array ? Buffer.from(v).toString('hex') : v))).slice(0, 12)}`);
      }
      return parts.join(' ');
    };
    const before = await snapshot();
    const oldRows = async (): Promise<string> => sha(JSON.stringify(await db.query(`SELECT id, nr, signature, signed_message, receipt_digest FROM journal_transaction WHERE nr IN ('1','2') ORDER BY nr`)));
    const oldBefore = await oldRows();

    const attempt = async (h: Db, label: string, log: string[]): Promise<void> => {
      for (const sql of statements) {
        try { await h.query(sql); log.push(`${label} EXECUTED: ${sql}`); }
        catch (e) { log.push(`${label} ${(e as Error).name}: ${sql.slice(0, 40)}`); }
        try { await h.transaction(async (inner) => { await inner.query(sql); }); log.push(`${label}/nested EXECUTED: ${sql}`); }
        catch (e) { log.push(`${label}/nested ${(e as Error).name}: ${sql.slice(0, 40)}`); }
      }
    };

    // Path 1: an injected NumberAllocator gets the finalisation's tx handle.
    // Path 2: an injected signer factory gets it too (and so would the key store it builds).
    const log: string[] = [];
    const real = createCounterAllocator();
    const base = signerFor();
    const hostile: FinaliseDeps = deps({
      allocator: { async allocate(tx, companyId) { await attempt(tx, 'allocator(tx)', log); return real.allocate(tx, companyId); } },
      signerFor: (tx: Db): FinalisationSigner => {
        const s = base(tx);
        return { ...s, sign: async (c, g, m) => { await attempt(tx, 'signerFor(tx)', log); return s.sign(c, g, m); } };
      },
    });
    const viaSale = await finaliseSale(db, hostile, aSale({ eventId: eventId('403'), transId: asTransId(String(eventId('403'))), occurredAt: new Date('2026-06-01T10:30:00.000Z') }));
    const viaCorrection = await recordCorrection(db, hostile, aPartialRefund(s1, eventId('404'), [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n }]));
    // Path 3: the application's guarded Db, as the repository / finalise / replay wrap it.
    await attempt(appendOnly(db), 'appendOnly(db)', log);

    const executed = log.filter((l) => l.includes('EXECUTED'));
    const refusedNames = [...new Set(log.filter((l) => !l.includes('EXECUTED')).map((l) => l.split(' ')[1]!.replace(/:$/, '')))];
    say(`V-6 attempts=${String(log.length)} (paths: allocator(tx) ×2 calls, signerFor(tx) ×2 calls, appendOnly(db)) executed=${String(executed.length)} refusal error types=${refusedNames.join(',')}`);
    for (const l of executed) say('   ' + l);
    say(`V-6 hostile sale still recorded nr=${viaSale.nr}, hostile correction nr=${viaCorrection.nr} (expected 3, 4)`);
    expect(executed).toHaveLength(0);
    expect(refusedNames).toEqual(['JournalMutationError']);
    expect(log.length).toBe(statements.length * 2 * 5);
    expect([viaSale.nr, viaCorrection.nr]).toEqual(['3', '4']);

    // Pre-existing rows (nr 1, 2) are untouched: compare their full content before/after.
    const after = await snapshot();
    say(`V-6 journal snapshot before: ${before}`);
    say(`V-6 journal snapshot after : ${after}`);
    expect(after).not.toBe(before); // two appends happened
    const oldAfter = await oldRows();
    say(`V-6 pre-existing rows nr 1,2 content hash before=${oldBefore.slice(0, 16)} after=${oldAfter.slice(0, 16)}`);
    expect(oldAfter).toBe(oldBefore);

    // CONTROL — the refusals above are the guard, not a broken statement: the RAW driver (not an
    // application path) executes the same UPDATE/DELETE. Done inside a transaction that is rolled back.
    const control: string[] = [];
    try {
      await db.transaction(async (tx) => {
        for (const t of JOURNAL_TABLES) {
          const u = await tx.query<{ n: bigint }>(`WITH u AS (UPDATE ${t} SET ${cols.get(t)!} = ${cols.get(t)!} RETURNING 1) SELECT count(*) AS n FROM u`);
          control.push(`${t}:rows-raw-UPDATEd=${String(u[0]?.n)}`);
        }
        for (const t of [...JOURNAL_TABLES].reverse()) { // children first (FKs)
          await tx.query(`DELETE FROM ${t}`);
          const n = await tx.query<{ n: bigint }>(`SELECT count(*) AS n FROM ${t}`);
          control.push(`${t}:rows-after-raw-DELETE=${String(n[0]?.n)}`);
        }
        throw new Error('rollback');
      });
    } catch (e) { if ((e as Error).message !== 'rollback') throw e; }
    const afterControl = await snapshot();
    say(`V-6 CONTROL raw driver (rolled back): ${control.join(' ')} → restored=${String(afterControl === after)}`);
    expect(control.filter((c) => c.includes('DELETE')).every((c) => c.endsWith('=0'))).toBe(true);
    expect(control.filter((c) => c.includes('UPDATEd')).every((c) => !c.endsWith('=0'))).toBe(true);
    expect(afterControl).toBe(after);
  });
});
