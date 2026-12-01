/**
 * SP-5 (PLAN `.planning/offline-numbering/PLAN.md` §7, after B-saft-4 = (b)+(c), D-326): closing a register's
 * unused numbers as SIGNED VOID transactions (`voidTransaction = true`) in its own chain. AC-SP5.1…AC-SP5.6.
 *
 * TEST-ONLY, in-process, dev key only. One in-memory PGlite store per scenario; every transaction — sales and
 * voids alike — goes through the real `finaliseSale`, numbered by a TEST-ONLY scripted QUEUE behind the frozen
 * `NumberAllocator` port (J-70, RA-6: `allocate` gets no event id, so it hands out numbers in order), and the
 * export runs through the real `exportSaft` with TEST-ONLY master data (production `exportSaft` returns only
 * gaps). Register B "holds" 6–10 as a lease would; nothing here is a lease, a sync protocol or a void-closure
 * implementation — it is evidence for S5-25 and for U-O1. AC-SP5.6 is a CHARACTERISATION (D-326's stated
 * residual), not a pass.
 *
 * Gate B skips LOUDLY without `PYTHON_V109`, and its ACs are then UNPROVEN. Pointer-vs-code: the Z-report's
 * `paymentType` and the summary's TENDER `key` are basicID POINTERS (`101`), never 12xxx codes.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { asConsecutiveNumber, asTransId } from '../../src/contract/types';
import { finaliseSale, type FinaliseSaleInput } from '../../src/core/finalise';
import type { Db, DbDriver } from '../../src/db/port';
import { assembleSaft } from '../../src/export/assemble';
import { saftFileName } from '../../src/export/file-name';
import { PENDING_ADVISOR_MAPPING, type SaftCodeMapping } from '../../src/export/mapping-defaults';
import { readSaftSnapshot } from '../../src/export/read';
import type { SaftDocument, SaftExportRequest, SaftNonEmpty, SaftSourceSnapshot } from '../../src/export/types';
import { exportSaft } from '../../src/export/write';
import { serializeSaft } from '../../src/export/xml';
import type { CounterNumberAllocator } from '../../src/numbering/counter-allocator';
import { computeZReportCore, formatZDaySummary, type ZReportCore } from '../../src/reports';
import { walkChain, walkSegment, type ChainLink } from '../../src/signing/chain';
import { aSale, closeAll, CVR, deps, eventId, ID, LEG, migratedDb, REGISTER_ID, REGISTER_ID_B, STANDARD_RATE } from '../core/finalise-fixture';
import { saleVoidGrant } from '../core/correction-fixture';
import { buildTestOnlyMasterData } from '../export/fixtures/TEST-ONLY-master-data';
import { gateBMode, gateBViolations, runV109, type V109Report } from '../export/support/v109-gate';
import { validateSaftXsd } from '../export/support/xsd-gate';

const say = (...parts: unknown[]): void => console.log(`[SP-5 ${LEG}]`, ...parts);
const A = ID.register;
const B = ID.registerB;
const MASTER = buildTestOnlyMasterData({
  // `9001` is the fixture manager (FIXTURE_MANAGER): every grant's `authority.approved` event names
  // it, and the export's employees section gaps F-6 without it in the master data (D-1123; the shared
  // TEST-ONLY-signed-journal fixture lists it too).
  locationIds: [ID.location], empIds: ['1002', '9001'], artIds: ['COFFEE'], lineTypes: ['article'], paymentTypes: ['101'], vatCodes: ['VAT2500'],
});
const FULL: SaftExportRequest = { companyId: ID.company, fromDate: '2026-06-01', toDate: '2026-06-30', createdAt: new Date('2026-07-01T10:00:00.000Z') };
const DAY = '2026-06-01';
/**
 * Void closure DEPENDS ON S5-5: `assemble.ts:374` drops voided transactions unless `scope.includeVoided`. The
 * default is true but tagged S5-5 (`mapping-defaults.ts:23,63`), so it is set EXPLICITLY here; an advisor answer
 * of "exclude voided" would re-open every closed range as a hole (characterised below).
 */
const WITH_VOIDED: SaftCodeMapping = { ...PENDING_ADVISOR_MAPPING, scope: { ...PENDING_ADVISOR_MAPPING.scope, includeVoided: true } };
const WITHOUT_VOIDED: SaftCodeMapping = { ...PENDING_ADVISOR_MAPPING, scope: { ...PENDING_ADVISOR_MAPPING.scope, includeVoided: false } };
const at = (h: number, m: number): Date => new Date(Date.UTC(2026, 5, 1, h, m));

// ---- the void shape (AC-SP5.1) -------------------------------------------------------------------------
/**
 * ⚠️ TEST-ONLY PLACEHOLDER, NOT THE DESIGN. `finaliseSale` has no void kind (SALE / FULL_CANCELLATION /
 * PARTIAL_REFUND, `finalise.ts:161`), so each closing void is a voided SALE carrying ONE placeholder line. A real
 * void-closure kind is a later unit, and what a void must contain is S5-25 (the advisor's).
 *
 * This is the SMALLEST void `finaliseSale` accepts (pinned by the AC-SP5.1 probe below): `voidTransaction: true`,
 * a zero header, ONE zero-amount line (finalise refuses an empty `lines` with `no-lines`, `finalise.ts:1181`,
 * R-03), and NO tender (Σ of no tenders = 0 = the header). Amount 0 was tried first and passes. Its tax rule is
 * the standard rate, because a line must carry one and 0/0 satisfies any rate; no `qnt`.
 *
 * FINALISE vs EXPORT minimum differ: finalise accepts the line with NO `artId` (`MIN_VOID_LINE`), but
 * `assemble.ts:717` then reports gap CAT `ctLine/artID` for every such void, so the export never yields a file.
 * The smallest shape that EXPORTS adds an `artId` resolving to an article master row (`VOID_LINE`, here the
 * TEST-ONLY `COFFEE` — a stand-in; a real closure would need its own placeholder article, S5-25).
 */
const MIN_VOID_LINE = {
  nr: '1', lineId: 'L1', lineType: 'article', description: 'Ubrugt nummer (void)',
  lineAmntInMinor: 0n, lineAmntExMinor: 0n, taxRule: STANDARD_RATE,
} as const;
const VOID_LINE = { ...MIN_VOID_LINE, artId: 'COFFEE' } as const;
function aVoid(overrides: Partial<FinaliseSaleInput>): FinaliseSaleInput {
  return aSale({ voidTransaction: true, transAmntInMinor: 0n, transAmntExMinor: 0n, lines: [VOID_LINE], payments: [], ...overrides });
}

// ---- scenarios -----------------------------------------------------------------------------------------
type Kind = 'sale' | 'void';
/** One finalisation, in FINALISATION order: register, the nr the scripted queue hands out, kind, occurredAt. */
type Step = readonly [reg: string, nr: number, kind: Kind, when: Date];
const sales = (reg: string, from: number, to: number, h: number): Step[] =>
  Array.from({ length: to - from + 1 }, (_, i) => [reg, from + i, 'sale', at(h, i)] as const);
const voids = (reg: string, from: number, to: number, h: number): Step[] =>
  Array.from({ length: to - from + 1 }, (_, i) => [reg, from + i, 'void', at(h, 30 + i)] as const);

/**
 * Honest: A sells 1–5 online; B, holding 6–10, sells 6–7 offline; A sells 11 online meanwhile; at sync B closes
 * 8–10 as voids, in order, on its own chain (D-326 (b)).
 */
const HONEST: readonly Step[] = [...sales(A, 1, 5, 8), ...sales(B, 6, 7, 9), [A, 11, 'sale', at(10, 0)], ...voids(B, 8, 10, 11)];
/** AC-SP5.5 falsifier: the same, but B leaves 10 unvoided. */
const HOLED: readonly Step[] = HONEST.filter(([reg, nr]) => !(reg === B && nr === 10));
/**
 * AC-SP5.6: the END STATE of a rewind. Nothing here rewinds: B signs voids at 6–10 from the start, which is the
 * chain a till would hold after discarding its unsynced sales 6–7 and re-signing those numbers as voids.
 */
const REWOUND: readonly Step[] = HONEST.map(([reg, nr, kind, when]) => (reg === B ? [reg, nr, 'void', when] as const : [reg, nr, kind, when] as const));

/** TEST-ONLY scripted allocator: a queue of the script's numbers. */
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

interface Built { readonly db: DbDriver; readonly steps: readonly Step[]; readonly allocated: number; readonly remaining: number; readonly threw: number }

async function build(steps: readonly Step[], beforeFirstVoid?: (db: DbDriver) => Promise<void>): Promise<Built> {
  const db = await migratedDb({ withSecondRegister: true });
  const allocator = queueAllocator(steps.map(([, nr]) => nr));
  let threw = 0;
  let voided = false;
  for (const [reg, nr, kind, when] of steps) {
    if (kind === 'void' && !voided) {
      voided = true;
      await beforeFirstVoid?.(db);
    }
    const id = eventId((0x100 + nr).toString(16));
    const base = { eventId: id, transId: asTransId(String(id)), cashRegisterId: reg, occurredAt: when };
    try {
      const input = kind === 'void' ? aVoid(base) : aSale(base);
      // U-A4a: a void SALE needs a genuine `sale.void` grant (D-1123); `deps()` here reports
      // FIXED_NOW, the fixture grant's default issue instant, so the 60 s TTL sees it fresh.
      const authority = input.voidTransaction ? await saleVoidGrant(db, input) : undefined;
      await finaliseSale(db, deps({ allocator }), authority === undefined ? input : { ...input, authority });
    } catch (e) {
      threw += 1;
      say('finalisation threw', { reg, nr, kind }, e);
    }
  }
  return { db, steps, allocated: allocator.allocated(), remaining: allocator.remaining(), threw };
}

/** A register's single segment, links in CHAIN order (followed by signature, never sorted). */
async function chainOf(db: Db, reg: string): Promise<{ segmentId: string; seed: string; links: readonly ChainLink[]; intact: boolean }> {
  const walk = await walkChain(db, ID.company, reg);
  expect(walk.segments).toHaveLength(1);
  const s = walk.segments[0]!;
  return { segmentId: s.chainSegmentId, seed: s.seedSignature, links: s.links, intact: walk.intact && walk.transactionCount === s.links.length };
}
const nrs = (links: readonly ChainLink[]): number[] => links.map((l) => Number(l.nr));
/** D-319: within one register, nr strictly increases along its chain. */
const increasing = (xs: readonly number[]): boolean => xs.every((x, i) => i === 0 || x > xs[i - 1]!);

// ---- export helpers (the same shapes as SP-1b's and SP-2's, which keep them file-private) ----------------
const nonEmpty = <T>(xs: readonly T[]): SaftNonEmpty<T> => xs as unknown as SaftNonEmpty<T>;
const ctNrs = (xml: string): string[] => [...xml.matchAll(/<cashtransaction>\s*<nr>([^<]*)<\/nr>/g)].map((m) => m[1]!);
/** Per `<cashregister>` block, its registerID and its cashtransaction nrs in DOCUMENT order. */
const perRegister = (xml: string): Record<string, number[]> =>
  Object.fromEntries(xml.split('<cashregister>').slice(1).map((blk) => [blk.match(/<registerID>([^<]*)<\/registerID>/)![1]!, ctNrs(blk).map(Number)]));
/** The `voidTransaction` flag of each cashtransaction, keyed by nr. */
const voidFlags = (xml: string): Record<number, string> =>
  Object.fromEntries(xml.split('<cashtransaction>').slice(1).map((blk) => [Number(blk.match(/<nr>([^<]*)<\/nr>/)![1]), blk.match(/<voidTransaction>([^<]*)<\/voidTransaction>/)?.[1] ?? '?']));
const toXml = (doc: SaftDocument): string => {
  const chunks: string[] = [];
  serializeSaft(doc, { write: (c) => chunks.push(c) });
  return chunks.join('');
};

/**
 * The full-period document WITHOUT our continuity refusal (SP-1b's technique): assemble from a snapshot whose
 * `nr`s are ranked 1..n, then put the real (signed) `nr`s back. Only `cashtransaction/nr` is touched.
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
        const fields = t.signedMessage.split(';');
        expect(fields[1]).toBe(t.nr);
        fields[1] = rank.get(t.nr)!;
        return { ...t, nr: rank.get(t.nr)!, signedMessage: fields.join(';') };
      }),
    })),
  };
  const r = assembleSaft(ranked, MASTER, WITH_VOIDED, FULL);
  if (r.kind !== 'document') throw new Error(`expected a document, got gaps: ${JSON.stringify(r.gaps)}`);
  return {
    ...r.doc,
    company: {
      ...r.doc.company,
      locations: nonEmpty(r.doc.company.locations.map((loc) => ({
        ...loc,
        cashregisters: nonEmpty(loc.cashregisters.map((reg) => ({
          ...reg,
          cashtransactions: reg.cashtransactions.map((t) => ({ ...t, nr: real.get(t.transID)! })),
        }))),
      }))),
    },
  };
}

async function exportXml(db: DbDriver): Promise<string> {
  const r = await exportSaft(db, FULL, MASTER, WITH_VOIDED);
  if (r.kind !== 'xml') throw new Error(`expected XML, got gaps: ${JSON.stringify(r.gaps)}`);
  return r.xml;
}

let work: string;
const writeFile = (label: string, xml: string): string => {
  const dir = mkdtempSync(join(work, `${label}-`));
  const path = join(dir, saftFileName(CVR, FULL.createdAt));
  writeFileSync(path, xml, 'utf8');
  return path;
};
const gate = async (label: string, xml: string): Promise<V109Report> => {
  const report = await runV109(writeFile(label, xml));
  say(`${label}: exit=${String(report.exitStatus)} findings=${report.findings.length} network=${JSON.stringify(report.networkAttempts)}`);
  for (const f of report.findings) if (f.status !== 'OK') say(`   v1.0.9 [${f.check}] status=${f.status} type=${f.type} row=${f.row}`);
  expect(report.networkAttempts).toEqual([]);
  return report;
};

// ---- the run -------------------------------------------------------------------------------------------
const ON_PG = LEG !== 'PGlite';
let honest: Built;
let holed: Built;
let rewound: Built;
let honestXml: string;
let rewoundXml: string;
let zHonest: ZReportCore;
let zBeforeVoids: ZReportCore;
let zRewound: ZReportCore;

beforeAll(async () => {
  if (ON_PG) return;
  work = mkdtempSync(join(tmpdir(), 'saft-sp5-'));
  // Sequential: each `migratedDb` is a fresh in-process PGlite; on Postgres they would share one DB (skipped).
  honest = await build(HONEST, async (db) => {
    zBeforeVoids = await computeZReportCore(db, { companyId: ID.company, cashRegisterId: B, businessDate: DAY });
  });
  honestXml = await exportXml(honest.db);
  zHonest = await computeZReportCore(honest.db, { companyId: ID.company, cashRegisterId: B, businessDate: DAY });
  holed = await build(HOLED);
  rewound = await build(REWOUND);
  rewoundXml = await exportXml(rewound.db);
  zRewound = await computeZReportCore(rewound.db, { companyId: ID.company, cashRegisterId: B, businessDate: DAY });
}, 240_000);

afterAll(async () => {
  await closeAll();
  if (work !== undefined && process.env['SP5_KEEP_XML'] === undefined) rmSync(work, { recursive: true, force: true });
});

if (ON_PG) process.stderr.write(`\n[SP-5 ${LEG}] *** SKIPPED on the Postgres leg: several coexisting stores; freshTestDb resets one shared DB. ***\n\n`);

describe.skipIf(ON_PG)(`SP-5 — closing a register's unused numbers with signed voids [${LEG}]`, () => {
  it('AC-SP5.1 (probe): finalise refuses an EMPTY void (no lines) with no-lines, before any number is allocated', async () => {
    const db = await migratedDb({ withSecondRegister: true });
    const allocator = queueAllocator([1]);
    const id = eventId('f01');
    const empty = aVoid({ eventId: id, transId: asTransId(String(id)), cashRegisterId: B, lines: [] });
    await expect(finaliseSale(db, deps({ allocator }), empty)).rejects.toMatchObject({ name: 'FinaliseError', code: 'no-lines' });
    expect(allocator.allocated()).toBe(0); // a refusal at ingress costs no number
    // The smallest shape finalise accepts: one zero line WITHOUT artId, no tender, zero header (MIN_VOID_LINE).
    // U-A4a: the void needs a genuine `sale.void` grant (D-1123); `no-lines` above fired at ingress
    // before the authority gate, this well-formed void passes ingress and needs the grant.
    const smallest = aVoid({ eventId: id, transId: asTransId(String(id)), cashRegisterId: B, lines: [MIN_VOID_LINE] });
    await finaliseSale(db, deps({ allocator }), { ...smallest, authority: await saleVoidGrant(db, smallest) });
    expect(allocator.allocated()).toBe(1);
    const rows = await db.query<{ void_transaction: boolean; incl: string; lines: string; tenders: string }>(
      `SELECT t.void_transaction, t.trans_amnt_in_minor::text AS incl,
              (SELECT count(*) FROM transaction_line l WHERE l.transaction_id = t.id)::text AS lines,
              (SELECT count(*) FROM transaction_payment p WHERE p.transaction_id = t.id)::text AS tenders
         FROM journal_transaction t`,
    );
    expect(rows).toEqual([{ void_transaction: true, incl: '0', lines: '1', tenders: '0' }]);
    // ...but the export cannot write it: its line has no artID, a CAT gap (assemble.ts:717). Hence VOID_LINE.
    const r = await exportSaft(db, FULL, MASTER, WITH_VOIDED);
    expect(r.kind).toBe('gaps');
    if (r.kind === 'gaps') expect(r.gaps.map((g) => [g.code, g.element, g.subject])).toEqual([
      ['CAT', 'auditfile/company/location/cashregister/cashtransaction/ctLine/artID', 'transaction nr 1 line nr 1'],
    ]);
  });

  it('AC-SP5.1 + AC-SP1.8 hygiene: B voids 8–10 through the real finaliseSale; queue empty, nothing threw, rows = allocations', async () => {
    for (const b of [honest, holed, rewound]) {
      expect(b.remaining).toBe(0);
      expect(b.threw).toBe(0);
      expect(b.allocated).toBe(b.steps.length);
      const rows = await b.db.query<{ n: string }>('SELECT count(*)::text AS n FROM journal_transaction');
      expect(Number(rows[0]!.n)).toBe(b.allocated);
    }
    const flags = await honest.db.query<{ nr: string; void_transaction: boolean }>(
      `SELECT nr, void_transaction FROM journal_transaction WHERE cash_register_id = $1 ORDER BY nr::int`, [B],
    );
    expect(flags.map((r) => [Number(r.nr), r.void_transaction])).toEqual([[6, false], [7, false], [8, true], [9, true], [10, true]]);
  });

  it('AC-SP5.2 (gate A): the whole span exports, nr 1..11 contiguous, voids flagged, and the file is XSD-valid', async () => {
    expect(perRegister(honestXml)).toEqual({ [REGISTER_ID]: [1, 2, 3, 4, 5, 11], [REGISTER_ID_B]: [6, 7, 8, 9, 10] });
    expect(ctNrs(honestXml).map(Number).sort((x, y) => x - y)).toEqual(Array.from({ length: 11 }, (_, i) => i + 1));
    const flags = voidFlags(honestXml);
    expect([6, 7, 8, 9, 10].map((n) => flags[n])).toEqual(['false', 'false', 'true', 'true', 'true']);
    expect(await validateSaftXsd(honestXml)).toEqual({ valid: true, errors: [] });
  });

  it('AC-SP5.3: walkSegment over B\'s segment is one unbroken chain 6→10, nr strictly increasing (D-319)', async () => {
    const b = await chainOf(honest.db, B);
    expect(nrs(b.links)).toEqual([6, 7, 8, 9, 10]);
    expect(b.intact).toBe(true);
    const walk = walkSegment(b.segmentId, b.seed, b.links);
    expect([walk.intact, walk.defects]).toEqual([true, []]);
    expect(nrs(walk.links)).toEqual([6, 7, 8, 9, 10]);
    expect(b.links[0]!.previousSignature).toBe(b.seed);
    b.links.slice(1).forEach((l, i) => expect(l.previousSignature).toBe(b.links[i]!.signature));
    expect(increasing(nrs(b.links))).toBe(true);
    // A is untouched by B's closure: 1–5, 11.
    expect(nrs((await chainOf(honest.db, A)).links)).toEqual([1, 2, 3, 4, 5, 11]);
  });

  it('AC-SP5.4: B\'s Z-report core counts 8–10 as voided, apart from sales; the voids leave totals unchanged; the summary agrees', () => {
    say('Z-report core, register B, honest:', JSON.stringify(zHonest, (_, v: unknown) => (typeof v === 'bigint' ? String(v) : v)));
    expect(zHonest.totals).toEqual([{
      currency: 'DKK',
      sales: { count: 2, inclMinor: 25_000n, exclMinor: 20_000n },
      returns: { count: 0, inclMinor: 0n, exclMinor: 0n, byKind: [] },
      net: { inclMinor: 25_000n, exclMinor: 20_000n },
      journalTransactionCount: 2,
    }]);
    // The voids change nothing but the voided bucket: totals, tenders and VAT equal the report taken before them.
    expect(zHonest.totals).toEqual(zBeforeVoids.totals);
    expect(zHonest.tenders).toEqual(zBeforeVoids.tenders);
    expect(zHonest.vatRates).toEqual(zBeforeVoids.vatRates);
    expect(zBeforeVoids.voided).toEqual([]);
    expect(zHonest.voided.map((v) => [v.currency, v.count])).toEqual([['DKK', 3]]);
    // OBSERVED, not a requirement: `voided.net` sums the voids' headers (z-report.ts:226-234), which the
    // TEST-ONLY placeholder sets to 0. A real void-closure shape (S5-25) may carry a different figure.
    say('observed voided.netInclMinor for B:', String(zHonest.voided[0]!.netInclMinor));
    expect(zHonest.voided[0]!.netInclMinor).toBe(0n);
    expect(zHonest.training).toEqual([]);
    // Tenders and VAT see only the two sales: the voids carry no tender and add nothing to VAT.
    expect(zHonest.tenders).toEqual([{
      paymentType: '101', currency: 'DKK',
      sales: { count: 2, amountMinor: 25_000n }, returns: { count: 0, amountMinor: 0n }, net: { count: 2, amountMinor: 25_000n },
    }]);
    expect(zHonest.vatRates.map((v) => [v.rateBasisPoints, v.net])).toEqual([['2500', { exclMinor: 20_000n, vatMinor: 5_000n }]]);

    const summary = formatZDaySummary(zHonest).split('\r\n');
    const row = (record: string, side: string): string | undefined => summary.find((l) => l.startsWith(`${record};${DAY};${B};${side};`));
    expect(row('TOTAL', 'SALES')).toBe(`TOTAL;${DAY};${B};SALES;DKK;;;2;250,00;200,00;`);
    expect(row('TOTAL', 'NET')).toBe(`TOTAL;${DAY};${B};NET;DKK;;;2;250,00;200,00;`);
    expect(row('VOIDED', 'NET')).toBe(`VOIDED;${DAY};${B};NET;DKK;;;3;0,00;;`);
    expect(row('TENDER', 'NET')).toBe(`TENDER;${DAY};${B};NET;DKK;101;;2;250,00;;`);
  });

  it('AC-SP5.5 (falsifier, export): leave 10 unvoided and exportSaft refuses NR_NOT_CONTINUOUS', async () => {
    expect(nrs((await chainOf(holed.db, B)).links)).toEqual([6, 7, 8, 9]);
    await expect(exportSaft(holed.db, FULL, MASTER, WITH_VOIDED)).rejects.toMatchObject({
      name: 'SaftExportError', rule: 'NR_NOT_CONTINUOUS', subject: 'nr 9 → 11',
    });
  });

  it('S5-5 dependency (CHARACTERISATION): with includeVoided:false the closed range is a hole again — NR_NOT_CONTINUOUS', async () => {
    await expect(exportSaft(honest.db, FULL, MASTER, WITHOUT_VOIDED)).rejects.toMatchObject({
      name: 'SaftExportError', rule: 'NR_NOT_CONTINUOUS', subject: 'nr 7 → 11',
    });
  });

  it('AC-SP5.6 (CHARACTERISATION of D-326\'s residual, not a pass): the end state of a rewind (voids at 6–7 where it sold) is NOT detected', async () => {
    // Everything we own is green on the rewound-end-state store, exactly as on the honest one.
    const b = await chainOf(rewound.db, B);
    expect([nrs(b.links), b.intact, walkSegment(b.segmentId, b.seed, b.links).intact, increasing(nrs(b.links))]).toEqual([[6, 7, 8, 9, 10], true, true, true]);
    expect(perRegister(rewoundXml)).toEqual(perRegister(honestXml));
    expect(await validateSaftXsd(rewoundXml)).toEqual({ valid: true, errors: [] });
    const flags = voidFlags(rewoundXml);
    expect([6, 7, 8, 9, 10].map((n) => flags[n])).toEqual(['true', 'true', 'true', 'true', 'true']);
    // The only trace is the takings: two sales gone, five voids instead of three. Nothing compares it to anything.
    expect(zRewound.totals).toEqual([]);
    expect(zRewound.tenders).toEqual([]);
    expect(zRewound.voided).toEqual([{ currency: 'DKK', count: 5, netInclMinor: 0n }]);
    say('AC-SP5.6 characterised: rewound B — chain intact, export clean, Z takings 0 (honest 250,00), voided 5 (honest 3)');
  });
});

const mode = gateBMode();
if (mode.kind === 'skip') process.stderr.write(`\n[SP-5 ${LEG}] *** GATE B (v1.0.9) SKIPPED for AC-SP5.2/5.5/5.6: ${mode.reason}. UNPROVEN. ***\n\n`);

describe.runIf(!ON_PG && mode.kind === 'run')(`SP-5 — gate B (v1.0.9) [${LEG}]`, () => {
  it('AC-SP5.2 (gate B): the voided span passes v1.0.9 — no NOT_CONTINOUS_NUMBERING, no signature finding', async () => {
    const report = await gate('honest', honestXml);
    expect(report.findings.filter((f) => /NOT_CONTINOUS_NUMBERING/i.test(f.type) && f.status !== 'OK')).toEqual([]);
    expect(report.findings.filter((f) => f.check === 'Signature check' && f.status !== 'OK')).toEqual([]);
    expect(gateBViolations(report)).toEqual([]);
  }, 300_000);

  it('AC-SP5.5 (falsifier, gate B): 10 unvoided, written past our refusal, is NOT_CONTINOUS_NUMBERING; signatures still verify', async () => {
    const xml = toXml(await fullDocPastRefusal(holed.db));
    expect(ctNrs(xml).map(Number).sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 11]);
    const report = await gate('holed', xml);
    expect(report.exitStatus).toBe(0);
    expect(report.findings.filter((f) => /NOT_CONTINOUS_NUMBERING/i.test(f.type) && f.status !== 'OK').length).toBeGreaterThan(0);
    expect(report.findings.filter((f) => f.check === 'Signature check' && f.status !== 'OK')).toEqual([]);
  }, 300_000);

  it('AC-SP5.6 (CHARACTERISATION, gate B): the end state of a rewind passes v1.0.9 entirely', async () => {
    expect(gateBViolations(await gate('rewound', rewoundXml))).toEqual([]);
  }, 300_000);
});
