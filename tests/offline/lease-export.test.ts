/**
 * SP-1b (PLAN `.planning/offline-numbering/PLAN.md` §2 SP-1, RA-1, RA-6, RA-8): the scripted lease scenario
 * through the REAL `finaliseSale` → `exportSaft` → gate B (v1.0.9). AC-SP1.6, AC-SP1.7, AC-SP1.8 and the
 * gate-B half of the falsifier. TEST-ONLY; in-memory PGlite, existing migrations, dev key, TEST-ONLY master
 * data (production `exportSaft` returns only gaps). The allocator is a TEST-ONLY scripted QUEUE behind the
 * frozen `NumberAllocator` port (J-70, RA-6): `allocate` gets no event id, so it hands out numbers in order.
 * Gate B skips LOUDLY without `PYTHON_V109`, and its ACs are then UNPROVEN.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { asConsecutiveNumber, asTransId } from '../../src/contract/types';
import { finaliseSale } from '../../src/core/finalise';
import type { DbDriver } from '../../src/db/port';
import { assembleSaft } from '../../src/export/assemble';
import { saftFileName } from '../../src/export/file-name';
import { PENDING_ADVISOR_MAPPING } from '../../src/export/mapping-defaults';
import { readSaftSnapshot } from '../../src/export/read';
import type { SaftDocument, SaftExportRequest, SaftNonEmpty, SaftSourceSnapshot } from '../../src/export/types';
import { exportSaft } from '../../src/export/write';
import { serializeSaft } from '../../src/export/xml';
import type { CounterNumberAllocator } from '../../src/numbering/counter-allocator';
import { aSale, closeAll, CVR, deps, devKey, eventId, ID, installSigningKey, KEY_VERSION, LEG, migratedDb, REGISTER_ID } from '../core/finalise-fixture';
import { buildTestOnlyMasterData } from '../export/fixtures/TEST-ONLY-master-data';
import { gateBMode, gateBViolations, runV109, type V109Finding, type V109Report } from '../export/support/v109-gate';
import { simulate, usedIsOneToMax, type Op, type SimResult } from './lease-sim';

const say = (...parts: unknown[]): void => console.log(`[SP-1b ${LEG}]`, ...parts);

const REGISTER_C = { id: '018f7b00-0004-7000-8000-0000000000c3', registerId: '123.45678-C', keyId: '018f7b00-0004-7000-8000-0000000000c5' } as const;
const REGS = [ID.register, ID.registerB, REGISTER_C.id] as const;
const MASTER = buildTestOnlyMasterData({
  locationIds: [ID.location], empIds: ['1002'], artIds: ['COFFEE'], lineTypes: ['article'], paymentTypes: ['101'], vatCodes: ['VAT2500'],
});
const FULL: SaftExportRequest = { companyId: ID.company, fromDate: '2026-06-01', toDate: '2026-06-30', createdAt: new Date('2026-07-01T10:00:00.000Z') };
const DAY_ONE: SaftExportRequest = { ...FULL, fromDate: '2026-06-01', toDate: '2026-06-01' };

/**
 * A, B, C (0, 1, 2), B = 5. Two offline windows (C and B, both across midnight). On day 2, B reconnects and
 * returns 9–10; A, which has already used 16–20, is refilled with 9–10, so A's chain is 1–5, 16–20, 9, 10.
 */
const sell = (reg: number): Op => ({ kind: 'sell', reg });
const SCRIPT: readonly Op[] = [
  sell(0), sell(1), { kind: 'offline', reg: 2 }, sell(0), sell(1), sell(2), sell(2),
  { kind: 'offline', reg: 1 }, sell(1), sell(0), sell(0), sell(0), sell(0),
  { kind: 'day' },
  sell(2), { kind: 'online', reg: 1 }, sell(0), sell(0), sell(0), sell(0), sell(0), sell(0),
  { kind: 'online', reg: 2 }, sell(1), sell(1),
];
/** The LWM right after B's reconnection: every register's in-window part is a chain PREFIX. */
const LWM_PREFIX = 8;
/** The LWM right after C's reconnection: it cuts A's chain in the MIDDLE (16–20 out, 9–10 in). */
const LWM_MID = 13;

/** TEST-ONLY scripted allocator: a queue of the simulator's numbers. */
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

interface Built { readonly db: DbDriver; readonly sim: SimResult; readonly allocated: number; readonly remaining: number; readonly threw: number }

async function build(fillBeforeAdvance: boolean): Promise<Built> {
  const sim = simulate({ registers: 3, leaseSize: 5, fillBeforeAdvance }, SCRIPT);
  const db = await migratedDb({ withSecondRegister: true });
  await db.query(
    `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number) VALUES ($1, $2, $3, $4, $5)`,
    [REGISTER_C.id, ID.company, ID.location, REGISTER_C.registerId, 'SN-00C3'],
  );
  await installSigningKey(db, { id: REGISTER_C.keyId, cashRegisterId: REGISTER_C.id, keyVersion: KEY_VERSION, key: devKey(), validFrom: '2024-01-01T00:00:00Z' });
  const allocator = queueAllocator(sim.finalisations.map((f) => f.nr));
  let threw = 0;
  for (const [i, f] of sim.finalisations.entries()) {
    const id = eventId((0x100 + i).toString(16));
    const at = new Date(Date.UTC(2026, 5, 1 + f.day, 8, f.seq));
    try {
      await finaliseSale(db, deps({ allocator }), aSale({ eventId: id, transId: asTransId(String(id)), cashRegisterId: REGS[f.reg]!, occurredAt: at }));
    } catch (e) {
      threw += 1;
      say('finalisation threw', f, e);
    }
  }
  return { db, sim, allocated: allocator.allocated(), remaining: allocator.remaining(), threw };
}

const nonEmpty = <T>(xs: readonly T[]): SaftNonEmpty<T> => xs as unknown as SaftNonEmpty<T>;
const ctNrs = (xml: string): string[] => [...xml.matchAll(/<cashtransaction>\s*<nr>([^<]*)<\/nr>/g)].map((m) => m[1]!);
const toXml = (doc: SaftDocument): string => {
  const chunks: string[] = [];
  serializeSaft(doc, { write: (c) => chunks.push(c) });
  return chunks.join('');
};

/** Keeps the transactions `keep` accepts (and their events), per register in document order. */
function filterDoc(doc: SaftDocument, keep: (nr: number) => boolean): SaftDocument {
  return {
    ...doc,
    company: {
      ...doc.company,
      locations: nonEmpty(doc.company.locations.map((loc) => ({
        ...loc,
        cashregisters: nonEmpty(loc.cashregisters.map((reg) => {
          const dropped = new Set(reg.cashtransactions.filter((t) => !keep(Number(t.nr))).map((t) => t.transID));
          return {
            ...reg,
            events: reg.events.filter((e) => e.transID === undefined || !dropped.has(e.transID)),
            cashtransactions: reg.cashtransactions.filter((t) => !dropped.has(t.transID)),
          };
        })),
      }))),
    },
  };
}

/**
 * The full-period document WITHOUT our continuity refusal: assemble from a snapshot whose `nr`s are ranked
 * 1..n, then put the real (signed) `nr`s back. Only `cashtransaction/nr` is touched; signatures are as stored.
 */
async function fullDocPastRefusal(db: DbDriver): Promise<SaftDocument> {
  const snap = await db.transaction(async (tx) => readSaftSnapshot(tx, FULL));
  const real = new Map(snap.registers.flatMap((r) => r.transactions.map((t) => [t.transId, t.nr] as const)));
  const rank = new Map([...real.values()].sort((a, b) => Number(a) - Number(b)).map((nr, i) => [nr, String(i + 1)]));
  const ranked: SaftSourceSnapshot = {
    ...snap,
    registers: snap.registers.map((r) => ({
      ...r,
      transactions: r.transactions.map((t) => {
        // The assembler's self-check recomputes the signed message, whose field 2 is nr: rank it there too.
        const fields = t.signedMessage.split(';');
        expect(fields[1]).toBe(t.nr);
        fields[1] = rank.get(t.nr)!;
        return { ...t, nr: rank.get(t.nr)!, signedMessage: fields.join(';') };
      }),
    })),
  };
  const r = assembleSaft(ranked, MASTER, PENDING_ADVISOR_MAPPING, FULL);
  if (r.kind !== 'document') throw new Error(`expected a document, got gaps: ${JSON.stringify(r.gaps)}`);
  const doc = r.doc;
  return {
    ...doc,
    company: {
      ...doc.company,
      locations: nonEmpty(doc.company.locations.map((loc) => ({
        ...loc,
        cashregisters: nonEmpty(loc.cashregisters.map((reg) => ({
          ...reg,
          cashtransactions: reg.cashtransactions.map((t) => ({ ...t, nr: real.get(t.transID)! })),
        }))),
      }))),
    },
  };
}

let work: string;
const writeFile = (label: string, xml: string): string => {
  const dir = mkdtempSync(join(work, `${label}-`));
  const path = join(dir, saftFileName(CVR, FULL.createdAt));
  writeFileSync(path, xml, 'utf8');
  say(`${label} written to ${path}`);
  return path;
};
/** The register and cashtransaction/nr enclosing a 1-based line of the file (v1.0.9's `row`). */
function txAtRow(xml: string, row: number): { registerID: string; nr: string } {
  const lines = xml.split('\n');
  let i = row - 1;
  while (i >= 0 && !lines[i]!.includes('<cashtransaction>')) i -= 1;
  const nr = lines.slice(i).join('\n').match(/<nr>([^<]*)<\/nr>/)?.[1] ?? '?';
  const regs = [...lines.slice(0, i).join('\n').matchAll(/<registerID>([^<]*)<\/registerID>/g)];
  return { registerID: regs[regs.length - 1]?.[1] ?? '?', nr };
}

const logReport = (label: string, report: V109Report): void => {
  say(`${label}: exit=${String(report.exitStatus)} findings=${report.findings.length} network=${JSON.stringify(report.networkAttempts)}`);
  for (const f of report.findings) if (f.status !== 'OK') say(`   v1.0.9 [${f.check}] status=${f.status} type=${f.type} element=${f.element} row=${f.row}`);
};

// Two independent stores at once; the Postgres leg has ONE shared database, and `freshTestDb` resets it. PGlite leg only.
const ON_PG = LEG !== 'PGlite';
let on: Built;
let off: Built;
let fullXml: string;

beforeAll(async () => {
  if (ON_PG) return;
  work = mkdtempSync(join(tmpdir(), 'saft-sp1-'));
  on = await build(true);
  off = await build(false);
  const r = await exportSaft(on.db, FULL, MASTER, PENDING_ADVISOR_MAPPING);
  if (r.kind !== 'xml') throw new Error(`expected XML, got gaps: ${JSON.stringify(r.gaps)}`);
  fullXml = r.xml;
}, 240_000);

afterAll(async () => {
  await closeAll();
  if (process.env['SP1_KEEP_XML'] === undefined && work !== undefined) rmSync(work, { recursive: true, force: true });
});

describe.skipIf(ON_PG)(`SP-1b — the scripted lease scenario through finaliseSale → exportSaft [${LEG}]`, () => {
  it('the script is the hard case: A is refilled below numbers it already used', () => {
    expect(on.sim.chains[0]).toEqual([1, 2, 3, 4, 5, 16, 17, 18, 19, 20, 9, 10]);
    expect(on.sim.chains[1]).toEqual([6, 7, 8, 14, 15]);
    expect(on.sim.chains[2]).toEqual([11, 12, 13]);
    expect(on.sim.finalisations.filter((f) => f.offline).map((f) => f.nr)).toEqual([11, 12, 8, 13]);
    expect(usedIsOneToMax(on.sim)).toBe(true);
    expect(on.sim.syncPoints.map((p) => p.lwm)).toContain(LWM_PREFIX);
    expect(on.sim.syncPoints.map((p) => p.lwm)).toContain(LWM_MID);
  });

  it('AC-SP1.8: after each scenario the queue is empty, no finalisation threw, and rows = allocations', async () => {
    for (const b of [on, off]) {
      expect(b.remaining).toBe(0);
      expect(b.threw).toBe(0);
      expect(b.allocated).toBe(b.sim.finalisations.length);
      const rows = await b.db.query<{ n: string }>('SELECT count(*)::text AS n FROM journal_transaction');
      expect(Number(rows[0]!.n)).toBe(b.allocated);
    }
  });

  it('AC-SP1.6: the full-period export writes each register in chain order (A non-monotonic) and nr set 1..20', () => {
    const nrs = ctNrs(fullXml).map(Number);
    expect([...nrs].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect((fullXml.match(/<cashregister>/g) ?? []).length).toBe(3);
    expect(nrs.join(',')).toContain([1, 2, 3, 4, 5, 16, 17, 18, 19, 20, 9, 10].join(','));
  });

  it('AC-SP1.7: a date window that cuts an offline period is refused NR_NOT_CONTINUOUS', async () => {
    await expect(exportSaft(on.db, DAY_ONE, MASTER, PENDING_ADVISOR_MAPPING)).rejects.toMatchObject({
      name: 'SaftExportError', rule: 'NR_NOT_CONTINUOUS', subject: 'nr 8 → 11',
    });
  });

  it('falsifier (export half): without fill-before-advance the scenario has holes, and exportSaft refuses it', async () => {
    expect(usedIsOneToMax(off.sim)).toBe(false);
    await expect(exportSaft(off.db, FULL, MASTER, PENDING_ADVISOR_MAPPING)).rejects.toMatchObject({ rule: 'NR_NOT_CONTINUOUS' });
  });
});

const mode = gateBMode();
if (mode.kind === 'skip') {
  process.stderr.write(`\n[SP-1b ${LEG}] *** GATE B (v1.0.9) SKIPPED for AC-SP1.6/1.7 and the falsifier: ${mode.reason}. UNPROVEN. ***\n\n`);
}

describe.runIf(!ON_PG && mode.kind === 'run')(`SP-1b — gate B (v1.0.9) [${LEG}]`, () => {
  it('AC-SP1.6: the full-period file passes gate B (Value/Structure/Signature OK, certificate allow-list only)', async () => {
    const report = await runV109(writeFile('full', fullXml));
    logReport('AC-SP1.6 full period', report);
    expect(report.networkAttempts).toEqual([]);
    expect(gateBViolations(report)).toEqual([]);
  }, 300_000);

  it('AC-SP1.7: an nr-bounded window at the LWM (8, a chain prefix of every register) passes gate B', async () => {
    const doc = filterDoc(await fullDocPastRefusal(on.db), (nr) => nr <= LWM_PREFIX);
    const xml = toXml(doc);
    expect(ctNrs(xml).map(Number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const report = await runV109(writeFile('lwm-prefix', xml));
    logReport(`AC-SP1.7 nr ≤ ${LWM_PREFIX}`, report);
    expect(gateBViolations(report)).toEqual([]);
  }, 300_000);

  it(`finding (RA-1): an nr-bounded window at LWM ${LWM_MID} cuts A's chain in the middle, and gate B rejects its signatures`, async () => {
    const doc = filterDoc(await fullDocPastRefusal(on.db), (nr) => nr <= LWM_MID);
    const xml = toXml(doc);
    const report = await runV109(writeFile('lwm-mid', xml));
    logReport(`finding nr ≤ ${LWM_MID}`, report);
    expect(report.networkAttempts).toEqual([]);
    expect(report.exitStatus).toBe(0);
    const isSigError = (f: V109Finding): boolean => f.check === 'Signature check' && f.status !== 'OK';
    const signature = report.findings.filter(isSigError);
    expect(signature.map((f) => f.type)).toEqual(['SIGNATURE_NOT_VERIFIED']);
    // D-319: the break is exactly at A's first link after the cut — nr 9, whose previousSignature is nr 20's.
    expect(txAtRow(xml, Number(signature[0]!.row))).toEqual({ registerID: REGISTER_ID, nr: '9' });
    // And nothing else fails: the cut breaks only the signature chain.
    // (Filtered on the verdict lines: dropping the only Signature row would itself read as "no row at all".)
    expect(gateBViolations(report).filter((v) => !v.startsWith('[Signature check] SIGNATURE_NOT_VERIFIED'))).toEqual([]);
  }, 300_000);

  it('falsifier: the holed scenario, written past our refusal, makes gate B report NOT_CONTINOUS_NUMBERING', async () => {
    const xml = toXml(await fullDocPastRefusal(off.db));
    expect(new Set(ctNrs(xml)).size).toBe(off.sim.finalisations.length);
    const report = await runV109(writeFile('falsifier', xml));
    logReport('falsifier', report);
    expect(report.networkAttempts).toEqual([]);
    expect(report.exitStatus).toBe(0);
    expect(report.findings.filter((f) => /NOT_CONTINOUS_NUMBERING/i.test(f.type) && f.status !== 'OK').length).toBeGreaterThan(0);
    // Only continuity broke: the real signed nrs went back in, so every signature still verifies.
    expect(report.findings.filter((f) => f.check === 'Signature check' && f.status !== 'OK')).toEqual([]);
  }, 300_000);
});
