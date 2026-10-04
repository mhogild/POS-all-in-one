/**
 * U-2a — the frozen export contract (`.planning/saft-export/PLAN.md` §4, §U-2a).
 *
 * What this file proves, and nothing more (U-2a must not implement behaviour):
 *   - the S-5 mapping is the injected `pendingAdvisor` table (D-194, D-200) and each code sits under
 *     the basic type its prefix requires;
 *   - AC-16.7: no `1xxxx` Code-list literal anywhere under `src/export/` except `mapping-defaults.ts`;
 *   - every behaviour module is a signature-only stub that throws `not implemented`;
 *   - `SaftExportError` carries its rule and subject;
 *   - the TEST-ONLY master-data fixture is visibly test-only and supplies only §4.2 fields (D-192).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EVENT_TYPES } from '../../src/contract/types';
import { TRANS_TYPE } from '../../src/core/finalise';
import type { Db } from '../../src/db/port';
import { assembleSaft } from '../../src/export/assemble';
import { saftFileName } from '../../src/export/file-name';
import {
  PENDING_ADVISOR_MAPPING,
  TRANS_ID_REQUIRED_EVENT_CODES,
} from '../../src/export/mapping-defaults';
import { productionMasterData } from '../../src/export/production-master-data';
import { readSaftSnapshot } from '../../src/export/read';
import {
  SaftExportError,
  type SaftExportRequest,
  type SaftMasterData,
  type SaftSourceSnapshot,
  type SaftDocument,
} from '../../src/export/types';
import { exportSaft } from '../../src/export/write';
import { serializeSaft } from '../../src/export/xml';
import { TEST_ONLY_MASTER_DATA } from './fixtures/TEST-ONLY-master-data';

const url = (relative: string): URL => new URL(relative, import.meta.url);
const EXPORT_DIR = url('../../src/export/');

describe('S-5 mapping — PENDING_ADVISOR_MAPPING (D-194, D-200)', () => {
  it('is pending the advisor, and says where its readings come from', () => {
    expect(PENDING_ADVISOR_MAPPING.status).toBe('pendingAdvisor');
    expect(PENDING_ADVISOR_MAPPING.source).toBe('D-194');
  });

  it('every transType predefinedBasicID is a basicType 11 code', () => {
    const rows = Object.entries(PENDING_ADVISOR_MAPPING.transType);
    expect(rows.length).toBeGreaterThan(0);
    for (const [pointer, row] of rows) {
      expect(row.predefinedBasicID, pointer).toMatch(/^11\d{3}$/);
      expect(row.basicDesc.length, pointer).toBeGreaterThan(0);
    }
  });

  it('every eventType predefinedBasicID is a basicType 13 code', () => {
    const rows = Object.entries(PENDING_ADVISOR_MAPPING.eventType);
    expect(rows.length).toBeGreaterThan(0);
    for (const [pointer, row] of rows) {
      expect(row.predefinedBasicID, pointer).toMatch(/^13\d{3}$/);
      expect(row.basicDesc.length, pointer).toBeGreaterThan(0);
    }
  });

  it('carries the §4.3 defaults row by row', () => {
    const trans = PENDING_ADVISOR_MAPPING.transType;
    expect(trans['SALE']?.predefinedBasicID).toBe('11001');
    expect(trans['FULL_CANCELLATION']?.predefinedBasicID).toBe('11009');
    expect(trans['PARTIAL_REFUND']?.predefinedBasicID).toBe('11009');
    const ev = PENDING_ADVISOR_MAPPING.eventType;
    expect(ev['sale.finalised']?.predefinedBasicID).toBe('13012');
    for (const other of [
      'sale.started',
      'sale.line_added',
      'sale.discontinued',
      'correction.recorded',
      'system.clock_adjusted',
    ]) {
      expect(ev[other]?.predefinedBasicID, other).toBe('13999');
    }
    expect(ev['training.registration']?.predefinedBasicID).toBe('13017');
    expect(ev['report.x_generated']?.predefinedBasicID).toBe('13008');
    expect(ev['report.z_generated']?.predefinedBasicID).toBe('13009');
    expect(PENDING_ADVISOR_MAPPING.standardVatCode).toEqual({ '2500': '1', '0': '0' });
    expect(PENDING_ADVISOR_MAPPING.systemEmpId).toBeUndefined();
    expect(PENDING_ADVISOR_MAPPING.scope).toEqual({ includeTraining: true, includeVoided: true });
  });

  it('void.recorded maps to 13999, not 13028 (D-200)', () => {
    expect(PENDING_ADVISOR_MAPPING.eventType['void.recorded']?.predefinedBasicID).toBe('13999');
  });

  it('covers every transType the core writes and every journal event type', () => {
    expect(Object.keys(PENDING_ADVISOR_MAPPING.transType).sort()).toEqual(
      Object.values(TRANS_TYPE).sort(),
    );
    expect(Object.keys(PENDING_ADVISOR_MAPPING.eventType).sort()).toEqual([...EVENT_TYPES].sort());
  });

  it('TRANS_ID_REQUIRED_EVENT_CODES is exactly 13010–13016, 13019, 13028', () => {
    expect([...TRANS_ID_REQUIRED_EVENT_CODES].sort()).toEqual(
      ['13010', '13011', '13012', '13013', '13014', '13015', '13016', '13019', '13028'].sort(),
    );
  });

  it('of the default event codes only 13012 needs transID (the D-200 re-check)', () => {
    const needing = Object.entries(PENDING_ADVISOR_MAPPING.eventType)
      .filter(([, row]) => TRANS_ID_REQUIRED_EVENT_CODES.has(row.predefinedBasicID))
      .map(([pointer]) => pointer);
    expect(needing).toEqual(['sale.finalised']);
  });

  it('is frozen — a test or caller cannot mutate the shared defaults', () => {
    expect(Object.isFrozen(PENDING_ADVISOR_MAPPING)).toBe(true);
    expect(Object.isFrozen(PENDING_ADVISOR_MAPPING.transType)).toBe(true);
    expect(Object.isFrozen(PENDING_ADVISOR_MAPPING.eventType)).toBe(true);
    expect(Object.isFrozen(PENDING_ADVISOR_MAPPING.standardVatCode)).toBe(true);
    expect(Object.isFrozen(PENDING_ADVISOR_MAPPING.scope)).toBe(true);
  });
});

/** Every `.ts` under `src/export/`, recursively, as `[relativePath, body]`. */
function exportSources(dir: URL = EXPORT_DIR, prefix = ''): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = `${prefix}${entry.name}`;
    if (entry.isDirectory()) out.push(...exportSources(new URL(`${entry.name}/`, dir), `${rel}/`));
    else if (entry.name.endsWith('.ts')) out.push([rel, readFileSync(new URL(entry.name, dir), 'utf8')]);
  }
  return out;
}

const CODE_LITERAL = /\b1[0-4]\d{3}\b/;

describe('AC-16.7 — Code-list literals are fenced into mapping-defaults.ts', () => {
  it('no file under src/export/ except mapping-defaults.ts names a 1xxxx value', () => {
    const sources = exportSources();
    // The fence is only meaningful if the walk actually saw the module.
    expect(sources.map(([p]) => p)).toEqual(
      expect.arrayContaining(['types.ts', 'mapping-defaults.ts', 'assemble.ts', 'read.ts']),
    );
    const offenders = sources
      .filter(([p]) => p !== 'mapping-defaults.ts')
      .flatMap(([p, body]) =>
        body
          .split('\n')
          .map((line, i) => ({ line, i }))
          .filter(({ line }) => CODE_LITERAL.test(line))
          .map(({ line, i }) => `${p}:${i + 1}: ${line.trim()}`),
      );
    expect(offenders).toEqual([]);
  });

  it('the grep is not vacuous — it does see the codes in mapping-defaults.ts', () => {
    const body = readFileSync(new URL('mapping-defaults.ts', EXPORT_DIR), 'utf8');
    expect(CODE_LITERAL.test(body)).toBe(true);
  });
});

describe('U-2a stubs — signatures only, no behaviour', () => {
  const db = {} as Db;
  const req: SaftExportRequest = {
    companyId: '00000000-0000-0000-0000-000000000000',
    fromDate: '2026-06-01',
    toDate: '2026-06-30',
    createdAt: new Date('2026-07-01T10:00:00.000Z'),
  };
  const snap = {} as SaftSourceSnapshot;
  const doc = {} as SaftDocument;
  const master: SaftMasterData = TEST_ONLY_MASTER_DATA;

  const stubs: Array<[string, () => unknown]> = [
    ['readSaftSnapshot', () => readSaftSnapshot(db, req)],
    ['assembleSaft', () => assembleSaft(snap, master, PENDING_ADVISOR_MAPPING, req)],
    ['serializeSaft', () => serializeSaft(doc, { write: () => undefined })],
    ['saftFileName', () => saftFileName('12345678', req.createdAt)],
    ['exportSaft', () => exportSaft(db, req, master, PENDING_ADVISOR_MAPPING)],
    ['productionMasterData', () => productionMasterData(db, req.companyId, master.software)],
  ];

  it.each(stubs)('%s throws "not implemented"', (_name, call) => {
    expect(call).toThrow(/not implemented/);
  });
});

describe('SaftExportError', () => {
  it('is an Error carrying the refusal rule and subject', () => {
    const e = new SaftExportError('MIXED_CURRENCY', 'company 12345678', 'DKK and EUR in one window');
    expect(e).toBeInstanceOf(Error);
    expect(e).toBeInstanceOf(SaftExportError);
    expect(e.rule).toBe('MIXED_CURRENCY');
    expect(e.subject).toBe('company 12345678');
    expect(e.message).toBe('DKK and EUR in one window');
    expect(e.name).toBe('SaftExportError');
  });
});

describe('TEST-ONLY master-data fixture (D-192, D-195, AC-16.3)', () => {
  const FIXTURE_SOURCE = readFileSync(url('./fixtures/TEST-ONLY-master-data.ts'), 'utf8');

  it('is named TEST-ONLY in its file name, export name and header comment', () => {
    expect(FIXTURE_SOURCE.startsWith('/**')).toBe(true);
    const header = FIXTURE_SOURCE.slice(0, FIXTURE_SOURCE.indexOf('*/'));
    expect(header).toMatch(/TEST-ONLY/);
    expect(FIXTURE_SOURCE).toMatch(/export const TEST_ONLY_MASTER_DATA\b/);
  });

  it('supplies only SaftMasterData fields enumerated in PLAN §4.2', () => {
    const allowed = [
      'software',
      'fiscalYear',
      'periods',
      'company',
      'locationAddresses',
      'employees',
      'articles',
      'basicDesc',
      'vatDesc',
    ];
    for (const key of Object.keys(TEST_ONLY_MASTER_DATA)) expect(allowed).toContain(key);
    expect(Object.keys(TEST_ONLY_MASTER_DATA.software).sort()).toEqual(
      ['softwareCompanyName', 'softwareDesc', 'softwareVersion'].sort(),
    );
  });

  it('every free-text value it supplies is visibly test-only', () => {
    const m = TEST_ONLY_MASTER_DATA;
    const texts: string[] = [
      m.software.softwareDesc,
      m.software.softwareCompanyName ?? '',
      ...(m.company?.streetAddresses ?? []).flatMap((a) => [a.streetname, a.city]),
      ...[...(m.locationAddresses?.values() ?? [])].flat().flatMap((a) => [a.streetname, a.city]),
      ...[...(m.employees?.values() ?? [])].flatMap((e) => [e.firstName, e.surName]),
      ...[...(m.articles?.values() ?? [])].map((a) => a.artDesc),
      ...[...(m.basicDesc?.lineType.values() ?? [])],
      ...[...(m.basicDesc?.paymentType.values() ?? [])],
      ...[...(m.vatDesc?.values() ?? [])],
      ...(m.periods ?? []).map((p) => p.periodDesc ?? 'TEST-ONLY'),
    ];
    expect(texts.length).toBeGreaterThan(10);
    for (const t of texts) expect(t).toMatch(/TEST-ONLY/);
  });

  it('never uses the 0001-01-01 date sentinel (v2.0 O-1, D-198)', () => {
    expect(FIXTURE_SOURCE).not.toMatch(/0001-01-01/);
  });

  it('fills every master-data gap, so an XSD-valid file is reachable in tests', () => {
    const m = TEST_ONLY_MASTER_DATA;
    expect(m.software.softwareCompanyName).toBeDefined();
    expect(m.fiscalYear).toBeDefined();
    expect(m.periods?.length).toBeGreaterThan(0);
    expect(m.company?.streetAddresses.length).toBeGreaterThan(0);
    expect(m.locationAddresses?.size).toBeGreaterThan(0);
    expect(m.employees?.size).toBeGreaterThan(0);
    expect(m.articles?.size).toBeGreaterThan(0);
    expect(m.basicDesc?.lineType.size).toBeGreaterThan(0);
    expect(m.basicDesc?.paymentType.size).toBeGreaterThan(0);
  });
});
