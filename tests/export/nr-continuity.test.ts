/**
 * P3-1 — `nr` continuity, end to end on a REAL signed journal (PLAN §6.4, J-40…J-43, §6.4.6 A1/A6;
 * AC-16.25 falsifier, AC-16.27, AC-16.36).
 *
 * Data: the `training-sale-mid` hazard journal (TEST-ONLY) — on one register, nr 1 sale, nr 2 TRAINING sale,
 * nr 3 sale, signed with the in-memory dev certificate. The three baseline end-to-end journals are untouched (A2).
 *
 *   - Default scope (training included): XML, no hole.
 *   - `includeTraining: false`: refused `NR_NOT_CONTINUOUS`, subject `nr 1 → 3` — not `DANGLING_POINTER`
 *     for the training sale's event (A1), and not gaps under production composition (AC-16.36).
 *   - Falsifier (AC-16.25): the same hole, built WITHOUT the check (assemble with training included, then drop
 *     the training transaction and its events from the document and call the serializer directly), is a
 *     file that gate B (v1.0.9) rejects with NOT_CONTINOUS_NUMBERING. Gate B skips LOUDLY without PYTHON_V109.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { DbDriver } from '../../src/db/port';
import { assembleSaft } from '../../src/export/assemble';
import { saftFileName } from '../../src/export/file-name';
import { PENDING_ADVISOR_MAPPING, type SaftCodeMapping } from '../../src/export/mapping-defaults';
import { productionMasterData } from '../../src/export/production-master-data';
import { readSaftSnapshot } from '../../src/export/read';
import type { SaftDocument, SaftNonEmpty } from '../../src/export/types';
import { exportSaft } from '../../src/export/write';
import { serializeSaft } from '../../src/export/xml';
import { closeAll, CVR, LEG } from '../core/finalise-fixture';
import { buildTestOnlyMasterData } from './fixtures/TEST-ONLY-master-data';
import { buildHazardJournal, MASTER_KEYS, REQUEST } from './fixtures/TEST-ONLY-signed-journal';
import { gateBMode, runV109 } from './support/v109-gate';

const say = (...parts: unknown[]): void => {
  console.log(`[E2E-NR ${LEG}]`, ...parts);
};

const MASTER = buildTestOnlyMasterData(MASTER_KEYS);
const NO_TRAINING: SaftCodeMapping = { ...PENDING_ADVISOR_MAPPING, scope: { includeTraining: false, includeVoided: true } };
const work = mkdtempSync(join(tmpdir(), 'saft-p31-nr-'));
let db: DbDriver;

beforeAll(async () => {
  db = await buildHazardJournal('training-sale-mid');
}, 180_000);

afterAll(async () => {
  await closeAll();
  rmSync(work, { recursive: true, force: true });
});

describe(`P3-1 nr continuity on a real signed journal [${LEG}]`, () => {
  it('default scope: training included, nr 1-3 continuous, XML', async () => {
    const r = await exportSaft(db, REQUEST, MASTER, PENDING_ADVISOR_MAPPING);
    if (r.kind !== 'xml') throw new Error(`expected XML, got gaps: ${JSON.stringify(r.gaps)}`);
    expect(r.counts.transactions).toBe(3);
    expect(r.xml).toContain('<trainingID>true</trainingID>');
  });

  it('AC-16.27: includeTraining:false with a training sale mid-window is refused NR_NOT_CONTINUOUS (not DANGLING_POINTER)', async () => {
    await expect(exportSaft(db, REQUEST, MASTER, NO_TRAINING)).rejects.toMatchObject({
      name: 'SaftExportError', rule: 'NR_NOT_CONTINUOUS', subject: 'nr 1 → 3',
    });
  });

  it('AC-16.36: under production composition (gaps) the hole is still refused, never returned as gaps', async () => {
    const production = await productionMasterData(db, REQUEST, MASTER.software);
    await expect(exportSaft(db, REQUEST, production, NO_TRAINING)).rejects.toMatchObject({ rule: 'NR_NOT_CONTINUOUS' });
  });
});

/** Each list here keeps at least its one remaining member; the cast only restores the 1..U tuple type. */
const nonEmpty = <T>(xs: readonly T[]): SaftNonEmpty<T> => xs as unknown as SaftNonEmpty<T>;

/** The same journal, with the check bypassed: the hole goes straight to the serializer. */
async function uncheckedHoleyXml(): Promise<string> {
  const snap = await db.transaction(async (tx) => readSaftSnapshot(tx, REQUEST));
  const r = assembleSaft(snap, MASTER, PENDING_ADVISOR_MAPPING, REQUEST);
  if (r.kind !== 'document') throw new Error(`expected a document, got gaps: ${JSON.stringify(r.gaps)}`);
  const training = new Set(
    snap.registers.flatMap((reg) => reg.transactions).filter((t) => t.trainingId).map((t) => t.transId),
  );
  expect(training.size).toBe(1);
  const doc: SaftDocument = {
    ...r.doc,
    company: {
      ...r.doc.company,
      locations: nonEmpty(r.doc.company.locations.map((loc) => ({
        ...loc,
        cashregisters: nonEmpty(loc.cashregisters.map((reg) => ({
          ...reg,
          events: reg.events.filter((e) => e.transID === undefined || !training.has(e.transID)),
          cashtransactions: reg.cashtransactions.filter((t) => !training.has(t.transID)),
        }))),
      }))),
    },
  };
  const nrs = doc.company.locations.flatMap((l) => l.cashregisters.flatMap((c) => c.cashtransactions.map((t) => t.nr)));
  expect(nrs).toEqual(['1', '3']);
  const chunks: string[] = [];
  serializeSaft(doc, { write: (c) => chunks.push(c) });
  return chunks.join('');
}

const mode = gateBMode();
if (mode.kind === 'skip') {
  process.stderr.write(`\n[E2E-NR ${LEG}] *** GATE B (v1.0.9) SKIPPED for the AC-16.25 falsifier: ${mode.reason}. UNPROVEN here — it runs on CI. ***\n\n`);
}

// The hole is 1 -> 3 rather than AC-16.25's 1,2,4: the same class of hole (one missing nr), so it falsifies the same check.
describe.runIf(mode.kind === 'run')(`AC-16.25 falsifier — gate B rejects the unchecked hole [${LEG}]`, () => {
  it('v1.0.9 reports NOT_CONTINOUS_NUMBERING on nr 1, 3', async () => {
    const path = join(work, saftFileName(CVR, REQUEST.createdAt));
    writeFileSync(path, await uncheckedHoleyXml(), 'utf8');
    const report = await runV109(path);
    for (const f of report.findings) say(`   v1.0.9 [${f.check}] status=${f.status} type=${f.type} element=${f.element} row=${f.row}`);
    expect(report.networkAttempts).toEqual([]);
    expect(report.findings.filter((f) => /NOT_CONTINOUS_NUMBERING/i.test(f.type) && f.status !== 'OK').length).toBeGreaterThan(0);
  }, 300_000);
});

describe(`AC-16.25 falsifier — the unchecked hole is serialisable [${LEG}]`, () => {
  it('without the check, the serializer would emit nr 1, 3 (so the refusal is what stands between it and the authority)', async () => {
    const xml = await uncheckedHoleyXml();
    // cashtransaction/nr only (it is the element's first child, xml.ts); ctLine/payment nr would also match a bare <nr>.
    const ctNrs = [...xml.matchAll(/<cashtransaction>\s*<nr>([^<]*)<\/nr>/g)].map((m) => m[1]);
    expect(ctNrs).toEqual(['1', '3']);
  });
});
