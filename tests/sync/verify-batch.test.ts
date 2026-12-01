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
 * AC-O1a.9 (agreement with rebuild) is in `verify-batch-rebuild.test.ts`, and the fixtures are in
 * `verify-batch-fixtures.ts`: split so that each file runs well under the 300 s cap.
 *
 * Postgres leg: `freshTestDb` resets ONE shared database, so the several stores this needs cannot coexist;
 * the file skips LOUDLY there (as SP-2/SP-6 do), and its claims are PG17-unproven.
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { DbDriver } from '../../src/db/port';
import type { JournalEventRow } from '../../src/journal/repository';
import { walkChain } from '../../src/signing/chain';
import { verifySyncBatch } from '../../src/sync/verify-batch';
import { closeAll, ID, LEG } from '../core/finalise-fixture';
import {
  A, acceptAndApply, allSelects, batchOf, buildFixtures, copyOf, expectRefused, nrOf, ON_PG, probe, type Fixture,
} from './verify-batch-fixtures';
import { replayEvents } from '../../src/core/replay';

let F: Record<string, Fixture> = {};
let honest: JournalEventRow[] = [];
let w1: DbDriver;

beforeAll(async () => {
  if (ON_PG) return;
  ({ F, honest, w1 } = await buildFixtures({ withVerifyOnly: true }));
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
    // The W3 uploads also carry the grant's `authority.approved` event (U-A4a, D-1123) — a
    // non-transaction event with no `nr`, hence the NaN filter on the correction fixtures only.
    const txNrs = (events: readonly JournalEventRow[]): number[] => events.map(nrOf).filter((n) => !Number.isNaN(n));
    expect(txNrs(F['aboveOriginal']!.events)).toEqual([4]);
    expect(txNrs(F['belowBatchOriginal']!.events).sort()).toEqual([5, 8]);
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
    it('a full re-send of an applied batch is SYNC_ALREADY_APPLIED (same event_id and signature), still thrown', () => check('alreadyApplied'));
    it('F-a: the applied batch plus a new tail (4–9 applied, then 4–10) is SYNC_NR_TAKEN, never ALREADY_APPLIED', async () => {
      expect(F['appliedPlusNewTail']!.events.map(nrOf)).toEqual([4, 5, 6, 7, 8, 9, 10]);
      await check('appliedPlusNewTail');
    });
    describe('ALREADY_APPLIED needs every event identical, not only present', () => {
      it('accepted-as-applied neighbour: the applied batch with its identical non-transaction event', () => check('appliedWithEvent'));
      it('(a) the applied batch plus one NEW non-transaction event is SYNC_NR_TAKEN', () => check('appliedPlusNewEvent'));
      it('(b) the applied batch with a non-transaction event’s payload altered (same event_id) is SYNC_NR_TAKEN', () => check('appliedEventAltered'));
      it('(d) the same non-transaction event with only employee_id altered is SYNC_NR_TAKEN', () => check('appliedEventEmployeeAltered'));
      it('(e) a transaction event re-sent with saft_event_type null is SYNC_NR_TAKEN (SQL NULL fails closed)', () => check('appliedNullSaftEventType'));
      it('(c) a transaction with the same signature but an altered payload is SYNC_NR_TAKEN', () => check('appliedTxAltered'));
    });
    it('F-a accepted neighbour: the new tail alone (10), re-sent from the server tip, is accepted', () => check('newTailOnly'));
    it('a batch whose collisions are not all itself stays SYNC_NR_TAKEN', () => check('appliedButTaken'));
    it('accepted neighbour: the same batch on the server that took nothing', () => check('honest'));
  });

  it('AC-O1a.7: an empty batch is accepted and issues no statement at all', async () => {
    const p = probe(w1);
    expect(await verifySyncBatch(p.db, batchOf([]))).toEqual({ kind: 'ok', transactions: 0, segments: 0 });
    expect(p.sql.length).toBe(0);
  });

  describe('F-3: payload schema versions (D-523)', () => {
    const withVersion = (version: number): JournalEventRow[] =>
      honest.map((e) => ({ ...e, payload: { ...(e.payload as object), schemaVersion: version } }) as JournalEventRow);
    it('an unknown payload schemaVersion (3) is refused with the payload validator\'s error, not accepted', async () => {
      await expect(verifySyncBatch(w1, batchOf(withVersion(3)))).rejects.toThrow(/schemaVersion/);
    });
    it('v1 and v2 parity: the same batch carrying version-1 payloads gets the same verdict as version 2', async () => {
      const v2 = await verifySyncBatch(w1, batchOf(honest));
      const v1 = await verifySyncBatch(w1, batchOf(withVersion(1)));
      expect(v2.kind).toBe('ok');
      expect(v1).toEqual(v2);
    });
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
});
