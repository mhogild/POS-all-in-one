/**
 * Item 7 U-D1s (D-630, D-840) — the two drawer event types (`drawer.opened`, `drawer.closed`; migration
 * `0012`) export as ordinary `event` elements: no transID, no eventReport, `eventType` holding the POINTER
 * (the type name), each resolving to its OWN type 13 `basics` row, with `basicID` unique across all types.
 *
 * Data (TEST-ONLY): `buildSignedJournal({ paymentPredefined: true })` plus one open/close pair on register A,
 * written through the journal's own `append`. Then: `kind: 'xml'` (no S5_MAPPING, TRANS_ID_REQUIRED or ITEM-7
 * gap), gate A valid, gate B zero findings outside the frozen allow-list (CI).
 *
 * Unproven on Postgres 17: this has run on PGlite only (R-4a, D-224).
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { uuidv7 } from '../../src/checkout/ids';
import { asEventId } from '../../src/contract/types';
import { PENDING_ADVISOR_MAPPING } from '../../src/export/mapping-defaults';
import { exportSaft } from '../../src/export/write';
import { append } from '../../src/journal/repository';
import { closeAll, ID, LEG } from '../core/finalise-fixture';
import { buildTestOnlyMasterData } from './fixtures/TEST-ONLY-master-data';
import { buildSignedJournal, MASTER_KEYS, REQUEST } from './fixtures/TEST-ONLY-signed-journal';
import { gateBMode, gateBViolations, runV109 } from './support/v109-gate';
import { validateSaftXsd } from './support/xsd-gate';

const IN_CI = process.env['CI'] === 'true' || process.env['CI'] === '1';
const say = (...parts: unknown[]): void => {
  console.log(`[E2E-DRAWER ${LEG}]`, ...parts);
};
const MASTER = buildTestOnlyMasterData(MASTER_KEYS);
const work = mkdtempSync(join(tmpdir(), 'saft-ud1s-e2e-'));
let xml = '';
let filePath = '';

beforeAll(async () => {
  const { db } = await buildSignedJournal({ paymentPredefined: true });
  for (const [type, at] of [['drawer.opened', '2026-06-01T07:55:00.000Z'], ['drawer.closed', '2026-06-01T17:00:00.000Z']] as const) {
    await append(db, {
      eventId: asEventId(uuidv7()),
      companyId: ID.company,
      locationId: ID.location,
      cashRegisterId: ID.register,
      employeeId: ID.employee,
      eventType: type,
      occurredAt: new Date(at),
      payload: {},
      schemaVersion: 1,
      saftEventType: type, // the pointer, never the code
      saftPredefinedBasicId: null,
    });
  }
  const result = await exportSaft(db, REQUEST, MASTER, PENDING_ADVISOR_MAPPING);
  if (result.kind !== 'xml') throw new Error(`expected XML, got gaps:\n${JSON.stringify(result.gaps, null, 2)}`);
  xml = result.xml;
  filePath = join(work, result.fileName);
  writeFileSync(filePath, xml, 'utf8');
  say(`wrote ${result.fileName}: ${JSON.stringify(result.counts)}`);
}, 180_000);

afterAll(async () => {
  await closeAll();
  rmSync(work, { recursive: true, force: true });
});

describe(`U-D1s — the file [${LEG}]`, () => {
  const rows13 = (): Array<{ id: string; predefined: string; desc: string }> =>
    [...xml.matchAll(/<basicType>13<\/basicType>\s*<basicID>([^<]*)<\/basicID>\s*<predefinedBasicID>([^<]*)<\/predefinedBasicID>\s*<basicDesc>([^<]*)<\/basicDesc>/g)]
      .map((m) => ({ id: m[1]!, predefined: m[2]!, desc: m[3]! }));

  it('exports both events, each eventType a pointer that resolves to exactly one type 13 basics row', () => {
    const events = [...xml.matchAll(/<event>([\s\S]*?)<\/event>/g)].map((m) => m[1]!);
    for (const type of ['drawer.opened', 'drawer.closed']) {
      const mine = events.filter((e) => e.includes(`<eventType>${type}</eventType>`));
      expect(mine, type).toHaveLength(1);
      expect(mine[0], type).not.toContain('<transID>');
      expect(mine[0], type).not.toContain('<eventReport>');
      expect(rows13().filter((r) => r.id === type), type).toEqual([
        { id: type, predefined: '13999', desc: type === 'drawer.opened' ? 'Cash drawer session opened' : 'Cash drawer session closed' },
      ]);
    }
    for (const e of events) expect(e).not.toMatch(/<eventType>1[0-4]\d{3}<\/eventType>/);
  });

  it('basicID is unique across ALL basics rows (two 13999 codes, two distinct rows)', () => {
    const ids = [...xml.matchAll(/<basicID>([^<]*)<\/basicID>/g)].map((m) => m[1]!);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe(`U-D1s — gate A: XSD v1.0.4 [${LEG}]`, () => {
  it('is valid', async () => {
    const result = await validateSaftXsd(xml);
    for (const e of result.errors) say('   ', e);
    expect(result).toEqual({ valid: true, errors: [] });
  });
});

const mode = gateBMode();
if (mode.kind === 'skip') {
  process.stderr.write(`\n[E2E-DRAWER ${LEG}] *** GATE B (v1.0.9) SKIPPED: ${mode.reason}. UNPROVEN here — it runs on CI. ***\n\n`);
}

describe('gate B — availability', () => {
  it('runs on CI (an unset PYTHON_V109 on CI fails, never skips)', () => {
    if (IN_CI) expect(mode).toMatchObject({ kind: 'run' });
    else expect(['run', 'skip']).toContain(mode.kind);
  });
});

describe.runIf(mode.kind === 'run')(`U-D1s — gate B: Skattestyrelsen v1.0.9 [${LEG}]`, () => {
  it('passes: zero findings outside the frozen certificate allow-list, offline', async () => {
    const report = await runV109(filePath);
    const violations = gateBViolations(report);
    expect(report.networkAttempts).toEqual([]);
    expect(report.findings.filter((f) => f.check === 'Value check' && f.status !== 'OK')).toEqual([]);
    expect(violations).toEqual([]);
  }, 300_000);
});
