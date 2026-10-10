/**
 * SP-2 (PLAN `.planning/offline-numbering/PLAN.md` §2 "S-2", renamed SP-2 by RA-5; RA-1; D-318, D-319): the
 * per-register signature chain across an offline period. TEST-ONLY, in-process, dev key only.
 *
 * Three in-memory PGlite stores stand in for one server and two tills; a fourth server replays a till that
 * WITHHELD its offline tail. Every sale goes through the real `finaliseSale` (with the register's key row as
 * provisioned on that store); "sync" is the real `replayEvents` of a store's stream into another. The `nr`s
 * come from a one-number scripted allocator behind the frozen port (J-70, RA-6), playing a lease server:
 * A leases 4–7, B leases 8–10. ⚠️ Nothing here is a lease or sync protocol, and NO mitigation is built:
 * AC-SP2.3 is evidence for B-saft-4 (the S-1 reuse question), which is the human's.
 *
 * Postgres leg: `freshTestDb` resets ONE shared database, so several stores cannot coexist; the file skips
 * LOUDLY there. Gate B skips LOUDLY without `PYTHON_V109`, and its legs are then UNPROVEN.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { asConsecutiveNumber, asTransId } from '../../src/contract/types';
import { finaliseSale } from '../../src/core/finalise';
import { readReplayStream, replayEvents } from '../../src/core/replay';
import type { Db, DbDriver } from '../../src/db/port';
import { assembleSaft } from '../../src/export/assemble';
import { saftFileName } from '../../src/export/file-name';
import { PENDING_ADVISOR_MAPPING } from '../../src/export/mapping-defaults';
import { readSaftSnapshot } from '../../src/export/read';
import type { SaftDocument, SaftExportRequest, SaftNonEmpty } from '../../src/export/types';
import { exportSaft } from '../../src/export/write';
import { serializeSaft } from '../../src/export/xml';
import type { JournalEventRow } from '../../src/journal/repository';
import type { CounterNumberAllocator } from '../../src/numbering/counter-allocator';
import { walkChain, walkSegment, type ChainLink } from '../../src/signing/chain';
import { aSale, closeAll, CVR, deps, eventId, ID, LEG, migratedDb, REGISTER_ID, REGISTER_ID_B } from '../core/finalise-fixture';
import { buildTestOnlyMasterData } from '../export/fixtures/TEST-ONLY-master-data';
import { freshTestDb } from '../support/db-handles';
import { gateBMode, gateBViolations, runV109, type V109Finding, type V109Report } from '../export/support/v109-gate';

const say = (...parts: unknown[]): void => console.log(`[SP-2 ${LEG}]`, ...parts);
const A = ID.register;
const B = ID.registerB;
const MASTER = buildTestOnlyMasterData({
  locationIds: [ID.location], empIds: ['1002'], artIds: ['COFFEE'], lineTypes: ['article'], paymentTypes: ['101'], vatCodes: ['VAT2500'],
});
const FULL: SaftExportRequest = { companyId: ID.company, fromDate: '2026-06-01', toDate: '2026-06-30', createdAt: new Date('2026-07-01T10:00:00.000Z') };
const at = (h: number, m: number): Date => new Date(Date.UTC(2026, 5, 1, h, m));

/** One sale: register, nr (the lease server's), occurredAt, event-id prefix (0x1 main, 0x2 refills). */
type Sale = readonly [reg: string, nr: number, when: Date, prefix?: number];
const ONLINE_BEFORE: readonly Sale[] = [[A, 1, at(8, 0)], [B, 2, at(8, 5)], [A, 3, at(8, 10)]];
/** Both registers offline AT ONCE, interleaved in time: A from lease 4–7, B from lease 8–10. */
const OFFLINE_A: readonly Sale[] = [[A, 4, at(9, 0)], [A, 5, at(9, 2)], [A, 6, at(9, 4)], [A, 7, at(9, 6)]];
const OFFLINE_B: readonly Sale[] = [[B, 8, at(9, 1)], [B, 9, at(9, 3)], [B, 10, at(9, 5)]];
const ONLINE_AFTER: readonly Sale[] = [[A, 11, at(12, 0)], [B, 12, at(12, 5)]];
/** The truncated run: A withholds 6–7 and "returns" them; fill-before-advance gives them to B online. */
const REFILL_B: readonly Sale[] = [[B, 6, at(11, 0), 0x2], [B, 7, at(11, 1), 0x2]];

/** TEST-ONLY scripted allocator for one finalisation: hands out exactly `nr`, once. */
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

async function sell(db: DbDriver, sales: readonly Sale[]): Promise<void> {
  for (const [reg, nr, when, prefix = 0x1] of sales) {
    const id = eventId(((prefix << 8) + nr).toString(16));
    await finaliseSale(db, deps({ allocator: one(nr) }), aSale({ eventId: id, transId: asTransId(String(id)), cashRegisterId: reg, occurredAt: when }));
  }
}

const MASTER_TABLES = ['company', 'location', 'cash_register', 'employee', 'signing_key', 'chain_segment'] as const;
type Rows = readonly Record<string, unknown>[];
/** Replay requires master data provisioned identically (replay.ts §7 R-6): copy it column for column. */
async function storeLike(source: Db): Promise<DbDriver> {
  const { app: target } = await freshTestDb();
  for (const table of MASTER_TABLES) {
    for (const row of await source.query<Record<string, unknown>>(`SELECT * FROM ${table}`) as Rows) {
      const keys = Object.keys(row);
      await target.query(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${String(i + 1)}`).join(', ')})`, keys.map((k) => row[k]));
    }
  }
  return target;
}
const stream = (db: Db): Promise<JournalEventRow[]> => readReplayStream(db, ID.company);
const payloadNr = (e: JournalEventRow): string | undefined => (e.payload as { nr?: string } | null)?.nr;
const sync = (target: Db, events: readonly JournalEventRow[]) => replayEvents(target, ID.company, events);
/** The rejection's message; throws if the promise resolves instead. */
const refusal = (p: Promise<unknown>): Promise<string> =>
  p.then(() => { throw new Error('expected a refusal'); }, (e: unknown) => (e instanceof Error ? e.message : String(e)));
/**
 * What actually refuses a same-segment fork: the table-level UNIQUE (chain_segment_id, previous_signature)
 * (`0001:296`). `journal_transaction_chain_fork_idx` (`0001:332`) is the cross-segment backstop and is not reached.
 */
const FORK_CONSTRAINT = 'journal_transaction_chain_segment_id_previous_signature_key';

/** A register's single segment, links in CHAIN order (followed by signature, never sorted). */
async function chainOf(db: Db, reg: string): Promise<{ segmentId: string; seed: string; links: readonly ChainLink[]; intact: boolean }> {
  const walk = await walkChain(db, ID.company, reg);
  expect(walk.segments).toHaveLength(1);
  const s = walk.segments[0]!;
  return { segmentId: s.chainSegmentId, seed: s.seedSignature, links: s.links, intact: walk.intact && walk.transactionCount === s.links.length };
}
const nrs = (links: readonly ChainLink[]): number[] => links.map((l) => Number(l.nr));
/** D-319's invariant: within one register, nr strictly increases along its chain. */
const increasing = (xs: readonly number[]): boolean => xs.every((x, i) => i === 0 || x > xs[i - 1]!);

// ---- export helpers (the same shapes as SP-1b's, which keeps them file-private) ------------------------
const nonEmpty = <T>(xs: readonly T[]): SaftNonEmpty<T> => xs as unknown as SaftNonEmpty<T>;
const ctNrs = (xml: string): string[] => [...xml.matchAll(/<cashtransaction>\s*<nr>([^<]*)<\/nr>/g)].map((m) => m[1]!);
/** Per `<cashregister>` block, its registerID and its cashtransaction nrs in DOCUMENT order. */
const perRegister = (xml: string): Record<string, number[]> =>
  Object.fromEntries(xml.split('<cashregister>').slice(1).map((blk) => [blk.match(/<registerID>([^<]*)<\/registerID>/)![1]!, ctNrs(blk).map(Number)]));
const toXml = (doc: SaftDocument): string => {
  const chunks: string[] = [];
  serializeSaft(doc, { write: (c) => chunks.push(c) });
  return chunks.join('');
};
async function fullDoc(db: Db): Promise<SaftDocument> {
  const snap = await db.transaction(async (tx) => readSaftSnapshot(tx, FULL));
  const r = assembleSaft(snap, MASTER, PENDING_ADVISOR_MAPPING, FULL);
  if (r.kind !== 'document') throw new Error(`expected a document, got gaps: ${JSON.stringify(r.gaps)}`);
  return r.doc;
}
/** Keeps the transactions `keep` accepts (and their events), per register in document order. */
const filterDoc = (doc: SaftDocument, keep: (nr: number) => boolean): SaftDocument => ({
  ...doc,
  company: {
    ...doc.company,
    locations: nonEmpty(doc.company.locations.map((loc) => ({
      ...loc,
      cashregisters: nonEmpty(loc.cashregisters.map((reg) => {
        const dropped = new Set(reg.cashtransactions.filter((t) => !keep(Number(t.nr))).map((t) => t.transID));
        return { ...reg, events: reg.events.filter((e) => e.transID === undefined || !dropped.has(e.transID)), cashtransactions: reg.cashtransactions.filter((t) => !dropped.has(t.transID)) };
      })),
    }))),
  },
});
/** The register and cashtransaction/nr enclosing a 1-based line of the file (v1.0.9's `row`). */
function txAtRow(xml: string, row: number): { registerID: string; nr: string } {
  const lines = xml.split('\n');
  let i = row - 1;
  while (i >= 0 && !lines[i]!.includes('<cashtransaction>')) i -= 1;
  const nr = lines.slice(i).join('\n').match(/<nr>([^<]*)<\/nr>/)?.[1] ?? '?';
  const regs = [...lines.slice(0, i).join('\n').matchAll(/<registerID>([^<]*)<\/registerID>/g)];
  return { registerID: regs[regs.length - 1]?.[1] ?? '?', nr };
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
const sigErrors = (r: V109Report): V109Finding[] => r.findings.filter((f) => f.check === 'Signature check' && f.status !== 'OK');

// ---- the scenario ---------------------------------------------------------------------------------------
const ON_PG = LEG !== 'PGlite';
let server: DbDriver;
let tillA: DbDriver;
let tillB: DbDriver;
let truncated: DbDriver;
let tillAStream: JournalEventRow[];
let fullXml: string;
let truncBeforeRefill: unknown;
let beforeOffline: JournalEventRow[];
let truncXml: string;

beforeAll(async () => {
  if (ON_PG) return;
  work = mkdtempSync(join(tmpdir(), 'saft-sp2-'));
  server = await migratedDb({ withSecondRegister: true });
  await sell(server, ONLINE_BEFORE);
  beforeOffline = await stream(server);
  // Sync down: each till starts from the server's record (and its own register's chain tip), then goes offline.
  tillA = await storeLike(server);
  tillB = await storeLike(server);
  await sync(tillA, beforeOffline);
  await sync(tillB, beforeOffline);
  for (let i = 0; i < OFFLINE_A.length; i += 1) {
    await sell(tillA, [OFFLINE_A[i]!]);
    if (OFFLINE_B[i] !== undefined) await sell(tillB, [OFFLINE_B[i]!]);
  }
  tillAStream = await stream(tillA);
  const tillBStream = await stream(tillB);
  // The truncating server is provisioned BEFORE the honest sync, so its master data is the same.
  truncated = await storeLike(server);
  // Sync up in the order opposite to nr: B first, then A.
  await sync(server, tillBStream);
  await sync(server, tillAStream);
  await sell(server, ONLINE_AFTER);
  const r = await exportSaft(server, FULL, MASTER, PENDING_ADVISOR_MAPPING);
  if (r.kind !== 'xml') throw new Error(`expected XML, got gaps: ${JSON.stringify(r.gaps)}`);
  fullXml = r.xml;

  // The till withholds its tail (6, 7) and reports it unused; the server cannot tell this from an honest return.
  await sync(truncated, beforeOffline);
  await sync(truncated, tillBStream);
  await sync(truncated, tillAStream.filter((e) => !['6', '7'].includes(payloadNr(e) ?? '')));
  truncBeforeRefill = await exportSaft(truncated, FULL, MASTER, PENDING_ADVISOR_MAPPING).catch((e: unknown) => e);
  await sell(truncated, REFILL_B);
  await sell(truncated, ONLINE_AFTER);
  const t = await exportSaft(truncated, FULL, MASTER, PENDING_ADVISOR_MAPPING);
  if (t.kind !== 'xml') throw new Error(`expected XML, got gaps: ${JSON.stringify(t.gaps)}`);
  truncXml = t.xml;
}, 240_000);

afterAll(async () => {
  await closeAll();
  if (work !== undefined && process.env['SP2_KEEP_XML'] === undefined) rmSync(work, { recursive: true, force: true });
});

if (ON_PG) process.stderr.write(`\n[SP-2 ${LEG}] *** SKIPPED on the Postgres leg: needs several coexisting stores; freshTestDb resets one shared DB. ***\n\n`);

describe.skipIf(ON_PG)(`SP-2 — the signature chain across an offline period [${LEG}]`, () => {
  it('AC-SP2.1: after sync, each register\'s chain on the server is intact and links previousSignature → signature', async () => {
    const a = await chainOf(server, A);
    const b = await chainOf(server, B);
    expect(nrs(a.links)).toEqual([1, 3, 4, 5, 6, 7, 11]);
    expect(nrs(b.links)).toEqual([2, 8, 9, 10, 12]);
    for (const c of [a, b]) {
      expect(c.intact).toBe(true);
      expect(c.links[0]!.previousSignature).toBe(c.seed);
      c.links.slice(1).forEach((l, i) => expect(l.previousSignature).toBe(c.links[i]!.signature));
      expect(increasing(nrs(c.links))).toBe(true); // D-319 holds when leases are consumed in order
    }
    // The offline links are byte-identical on the till and on the server: sync carried, never re-signed.
    const onTill = await chainOf(tillA, A);
    expect(onTill.links.map((l) => l.signature)).toEqual(a.links.slice(0, 6).map((l) => l.signature));
    // The online sale after sync chained onto the SYNCED tip (nr 7, signed on the till).
    expect(a.links[6]!.previousSignature).toBe(onTill.links[5]!.signature);
  });

  it('AC-SP2.4: two registers offline at once keep independent chains, and the export writes each in chain order', async () => {
    expect(nrs((await chainOf(tillB, B)).links)).toEqual([2, 8, 9, 10]);
    expect(nrs((await chainOf(tillA, B)).links)).toEqual([2]); // till A never saw B's offline sales
    expect(perRegister(fullXml)).toEqual({ [REGISTER_ID]: [1, 3, 4, 5, 6, 7, 11], [REGISTER_ID_B]: [2, 8, 9, 10, 12] });
    expect(ctNrs(fullXml).map(Number).sort((x, y) => x - y)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
  });

  it('AC-SP2.2 (falsifier, our verifier): deleting a middle offline sale (nr 5) is detected by walkSegment', async () => {
    const a = await chainOf(server, A);
    const walk = walkSegment(a.segmentId, a.seed, a.links.filter((l) => l.nr !== '5'));
    expect(walk.intact).toBe(false);
    expect(nrs(walk.links)).toEqual([1, 3, 4]);
    expect(walk.defects.map((d) => d.kind)).toEqual(['orphan', 'orphan', 'orphan']);
  });

  it('AC-SP2.3a (RA-1 pinned, our verifier): truncating the tail is NOT detected by walkSegment; a mid-chain start is', async () => {
    const a = await chainOf(server, A);
    // Tail: the run as the server would hold it had the till withheld 6, 7 and nothing came after.
    expect(walkSegment(a.segmentId, a.seed, a.links.filter((l) => Number(l.nr) <= 5)).intact).toBe(true);
    // Head: our verifier starts from the segment SEED, so a window that starts mid-chain is head_missing.
    const mid = walkSegment(a.segmentId, a.seed, a.links.filter((l) => Number(l.nr) >= 4));
    expect(mid.defects.map((d) => d.kind)).toEqual(['head_missing', 'orphan', 'orphan', 'orphan', 'orphan', 'orphan']);
  });

  it('AC-SP2.3b (B-saft-4 evidence): a till that withholds its tail and returns it as unused leaves the server with nothing to detect', async () => {
    // Before refill the withheld numbers are holes, and OUR export refuses — exactly as for an honest return (D1′).
    expect(truncBeforeRefill).toMatchObject({ name: 'SaftExportError', rule: 'NR_NOT_CONTINUOUS', subject: 'nr 5 → 8' });
    // After fill-before-advance: every check we own passes.
    const a = await chainOf(truncated, A);
    const b = await chainOf(truncated, B);
    expect(nrs(a.links)).toEqual([1, 3, 4, 5, 11]);
    expect(nrs(b.links)).toEqual([2, 8, 9, 10, 6, 7, 12]);
    expect(a.intact && b.intact).toBe(true);
    expect(ctNrs(truncXml).map(Number).sort((x, y) => x - y)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    // The only thing that trips is D-319's invariant — on B, the register that got the REFILL, and it trips
    // identically for an honest return. It flags refill, not truncation.
    expect(increasing(nrs(a.links))).toBe(true);
    expect(increasing(nrs(b.links))).toBe(false);
  });

  it('AC-SP2.3c: the withheld tail surfaces only if the till itself re-sends it later — replay then refuses', async () => {
    const before = await truncated.query<{ n: string }>('SELECT count(*)::text AS n FROM journal_transaction');
    const err = await refusal(sync(truncated, tillAStream));
    say('late re-sync of the withheld tail (refilled) refused:', err.split('\n')[0]);
    expect(err).toContain('journal_transaction_company_id_nr_key'); // B already holds nr 6, 7
    const after = await truncated.query<{ n: string }>('SELECT count(*)::text AS n FROM journal_transaction');
    expect(after).toEqual(before); // one transaction: nothing of it landed
  });

  it('AC-SP2.3c (no refill): a tail re-sent after A went back online is refused as a fork of A\'s chain', async () => {
    const db = await storeLike(server);
    await sync(db, beforeOffline);
    await sync(db, tillAStream.filter((e) => !['6', '7'].includes(payloadNr(e) ?? '')));
    await sell(db, [ONLINE_AFTER[0]!]); // A nr 11 chains onto nr 5; 6, 7 stay holes
    const err = await refusal(sync(db, tillAStream)); // till's nr 6 also claims nr 5 as predecessor
    say('late re-sync of the withheld tail (no refill) refused:', err.split('\n')[0]);
    expect(err).toContain(FORK_CONSTRAINT);
    expect(nrs((await chainOf(db, A)).links)).toEqual([1, 3, 4, 5, 11]);
  });

  it('PLAN S-2 falsifier: the server finalises for A while till A is offline (two writers); the sync is refused', async () => {
    const db = await storeLike(server);
    await sync(db, beforeOffline);
    await sell(db, [[A, 13, at(9, 30)]]); // a second writer on A, chaining onto nr 3 like till A's nr 4
    const err = await refusal(sync(db, tillAStream));
    say('two-writer sync refused:', err.split('\n')[0]);
    expect(err).toContain(FORK_CONSTRAINT);
    const c = await chainOf(db, A);
    expect([nrs(c.links), c.intact]).toEqual([[1, 3, 13], true]); // nothing of the till's run landed
  });
});

const mode = gateBMode();
if (mode.kind === 'skip') process.stderr.write(`\n[SP-2 ${LEG}] *** GATE B (v1.0.9) SKIPPED for AC-SP2.1–2.4: ${mode.reason}. UNPROVEN. ***\n\n`);

describe.runIf(!ON_PG && mode.kind === 'run')(`SP-2 — gate B (v1.0.9) [${LEG}]`, () => {
  it('AC-SP2.1/2.4: the full-period file after the offline period passes gate B', async () => {
    expect(gateBViolations(await gate('full', fullXml))).toEqual([]);
  }, 300_000);

  it('AC-SP2.2 (falsifier, gate B): deleting the middle offline sale nr 5 is SIGNATURE_NOT_VERIFIED at A nr 6', async () => {
    const xml = toXml(filterDoc(await fullDoc(server), (nr) => nr !== 5));
    const report = await gate('delete-mid', xml);
    const sig = sigErrors(report);
    expect(sig.map((f) => f.type)).toEqual(['SIGNATURE_NOT_VERIFIED']);
    expect(txAtRow(xml, Number(sig[0]!.row))).toEqual({ registerID: REGISTER_ID, nr: '6' });
  }, 300_000);

  it('AC-SP2.3d (RA-1 pinned, gate B): a window starting mid-chain (nr ≥ 4) passes gate B entirely', async () => {
    const xml = toXml(filterDoc(await fullDoc(server), (nr) => nr >= 4));
    expect(perRegister(xml)).toEqual({ [REGISTER_ID]: [4, 5, 6, 7, 11], [REGISTER_ID_B]: [8, 9, 10, 12] });
    expect(gateBViolations(await gate('mid-start', xml))).toEqual([]);
  }, 300_000);

  it('AC-SP2.3e (RA-1 pinned, gate B): the withheld-tail + refill file passes gate B entirely', async () => {
    expect(perRegister(truncXml)).toEqual({ [REGISTER_ID]: [1, 3, 4, 5, 11], [REGISTER_ID_B]: [2, 8, 9, 10, 6, 7, 12] });
    expect(gateBViolations(await gate('truncated-refilled', truncXml))).toEqual([]);
  }, 300_000);

  it('AC-SP2.3f (gate B): a withheld tail WITHOUT refill is seen only as a numbering hole, not by the signature check', async () => {
    // A's withheld tail (6, 7) and its online nr 11 removed, nothing refilled; B's nr 12 stays, so 6, 7, 11 are holes.
    const xml = toXml(filterDoc(await fullDoc(server), (nr) => nr !== 6 && nr !== 7 && nr !== 11));
    const report = await gate('truncated-no-refill', xml);
    expect(sigErrors(report)).toEqual([]);
    expect(report.findings.filter((f) => /NOT_CONTINOUS_NUMBERING/i.test(f.type) && f.status !== 'OK').length).toBeGreaterThan(0);
  }, 300_000);
});
