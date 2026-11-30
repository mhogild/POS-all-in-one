/**
 * U-2a — the frozen export contract (`.planning/saft-export/PLAN.md` §4, §U-2a).
 *
 * What this file proves, and nothing more (U-2a must not implement behaviour):
 *   - the S-5 mapping is the injected `pendingAdvisor` table (D-194, D-200) and each code sits under
 *     the basic type its prefix requires;
 *   - AC-16.7: no `1xxxx` Code-list literal anywhere under `src/export/` except `mapping-defaults.ts`;
 *   - (the U-2a stub rows are gone: every behaviour module is implemented — U-2b, U-2c, U-2e, U-2d;
 *     `exportSaft` / `productionMasterData` are covered by `write.test.ts`, `production-gaps.test.ts`
 *     and `end-to-end.test.ts`);
 *   - `SaftExportError` carries its rule and subject;
 *   - the TEST-ONLY master-data fixture is visibly test-only and supplies only §4.2 fields (D-192).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PAYMENT_TYPE } from '../../src/checkout/payment';
import { EVENT_TYPES } from '../../src/contract/types';
import { TRANS_TYPE } from '../../src/core/finalise';
import {
  EVENT_REPORT_REQUIRED_EVENT_CODES,
  PAYMENT_REF_REQUIRED_CODES,
  PAYMENT_REQUIRED_TRANS_CODES,
  PENDING_ADVISOR_MAPPING,
  QNT_REQUIRED_TRANS_CODES,
  TRANS_ID_REQUIRED_EVENT_CODES,
} from '../../src/export/mapping-defaults';
import { SaftExportError, type SaftRefusalRule } from '../../src/export/types';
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

  it('item 5 (AUTH-DESIGN §5, D-475): 13003 sign-in, 13004 sign-out, 13999 for approval and account change, with distinct descriptions', () => {
    const ev = PENDING_ADVISOR_MAPPING.eventType;
    expect(ev['staff.signed_in']?.predefinedBasicID).toBe('13003');
    expect(ev['staff.signed_out']?.predefinedBasicID).toBe('13004');
    expect(ev['authority.approved']?.predefinedBasicID).toBe('13999');
    expect(ev['staff.account_changed']?.predefinedBasicID).toBe('13999');
    expect(ev['authority.approved']?.basicDesc).not.toBe(ev['staff.account_changed']?.basicDesc);
  });

  it('item 7 U-D1s (D-630, D-840): both drawer types map to 13999 with distinct descriptions; neither code needs a transID or an eventReport', () => {
    const ev = PENDING_ADVISOR_MAPPING.eventType;
    expect(ev['drawer.opened']?.predefinedBasicID).toBe('13999');
    expect(ev['drawer.closed']?.predefinedBasicID).toBe('13999');
    expect(ev['drawer.opened']?.basicDesc).not.toBe(ev['drawer.closed']?.basicDesc);
    expect(TRANS_ID_REQUIRED_EVENT_CODES.has('13999')).toBe(false);
    expect(EVENT_REPORT_REQUIRED_EVENT_CODES.has('13999')).toBe(false);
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

  it('D-413: covers every payment pointer the till writes, with a basicDesc and NO predefinedBasicID (S-5, B-saft-1)', () => {
    const pt = PENDING_ADVISOR_MAPPING.paymentType;
    expect(Object.keys(pt).sort()).toEqual(
      Object.values(PAYMENT_TYPE).map((t) => t.paymentType).sort(),
    );
    for (const [pointer, row] of Object.entries(pt)) {
      expect(row.basicDesc.length).toBeGreaterThan(0);
      // The 12xxx reading stays with the advisor: no code is hard-wired here, so a production
      // payment row (NULL saft_predefined_basic_id) keeps gap PAYMENT_PREDEFINED.
      expect(row).not.toHaveProperty('predefinedBasicID');
      expect(pointer).not.toMatch(/^1[0-4]\d{3}$/);
    }
  });

  it('D-413: lineType covers the core\'s line pointer (`article`, src/checkout/pricing.ts LINE_TYPE); basicType 05 needs no code', () => {
    expect(Object.keys(PENDING_ADVISOR_MAPPING.lineType).sort()).toEqual(['article']);
    expect(PENDING_ADVISOR_MAPPING.lineType['article']?.basicDesc.length).toBeGreaterThan(0);
  });

  it('D-413: the four vocabulary pointers are distinct basicIDs across all basic types (v1.0.9 resolves by basicID alone, O-20)', () => {
    const ids = [
      ...Object.keys(PENDING_ADVISOR_MAPPING.transType),
      ...Object.keys(PENDING_ADVISOR_MAPPING.eventType),
      ...Object.keys(PENDING_ADVISOR_MAPPING.lineType),
      ...Object.keys(PENDING_ADVISOR_MAPPING.paymentType),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('TRANS_ID_REQUIRED_EVENT_CODES is exactly 13010–13016, 13019, 13028', () => {
    expect([...TRANS_ID_REQUIRED_EVENT_CODES].sort()).toEqual(
      ['13010', '13011', '13012', '13013', '13014', '13015', '13016', '13019', '13028'].sort(),
    );
  });

  // U-2d sweep (J-13): v1.0.9's other mandatory-if-available sets, transcribed exactly.
  it('PAYMENT_REF_REQUIRED_CODES is exactly 12002, 12003, 12011 (v1.0.9 variables_value_test.py:252)', () => {
    expect([...PAYMENT_REF_REQUIRED_CODES].sort()).toEqual(['12002', '12003', '12011']);
  });

  it('EVENT_REPORT_REQUIRED_EVENT_CODES is exactly 13008, 13009 (v1.0.9 variables_value_test.py:174)', () => {
    expect([...EVENT_REPORT_REQUIRED_EVENT_CODES].sort()).toEqual(['13008', '13009']);
  });

  it('QNT_REQUIRED_TRANS_CODES is exactly v1.0.9 variables_value_test.py:266-267 / :337-338', () => {
    expect([...QNT_REQUIRED_TRANS_CODES].sort()).toEqual(
      ['11001', '11002', '11003', '11004', '11006', '11008', '11009', '11012', '11013', '11014', '11015', '11016', '11017', '11999'],
    );
  });

  it('PAYMENT_REQUIRED_TRANS_CODES is exactly v1.0.9 variables_value_test.py:339-340', () => {
    expect([...PAYMENT_REQUIRED_TRANS_CODES].sort()).toEqual(
      ['11001', '11002', '11003', '11004', '11005', '11006', '11008', '11009', '11012', '11015', '11016', '11017', '11999'],
    );
  });

  it('every default transType code requires qnt and a payment, so both gaps can fire on real data', () => {
    for (const [pointer, row] of Object.entries(PENDING_ADVISOR_MAPPING.transType)) {
      expect(QNT_REQUIRED_TRANS_CODES.has(row.predefinedBasicID), pointer).toBe(true);
      expect(PAYMENT_REQUIRED_TRANS_CODES.has(row.predefinedBasicID), pointer).toBe(true);
    }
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

  /**
   * AC-16.30 / A7: the SaftRefusalRule union, pinned exhaustively. `satisfies` refuses a name the union lacks;
   * the conditional type refuses a union member this list lacks — so widening the union fails tsc here until
   * the list (and docs/CONTRACT.md, which documents the same set) is updated.
   */
  it('SaftRefusalRule is exactly the documented set (AC-16.30)', () => {
    const RULES = [
      'NEGATIVE_AMOUNT', 'NEGATIVE_VAT_PERC', 'NEGATIVE_QNT',
      'CURRENCY_NOT_DKK_EUR', 'MIXED_CURRENCY', 'BASIC_ID_COLLISION', 'VAT_CODE_AMBIGUOUS',
      'DANGLING_POINTER', 'EMPTY_ELEMENT', 'LENGTH_EXCEEDED',
      'SIGNED_MESSAGE_MISMATCH', 'UNKNOWN_STANDARD_VAT_RATE',
      'DUPLICATE_PAYMENT_REF', 'NR_NOT_CONTINUOUS',
    ] as const satisfies readonly SaftRefusalRule[];
    const exhaustive: [Exclude<SaftRefusalRule, (typeof RULES)[number]>] extends [never] ? true : false = true;
    expect(exhaustive).toBe(true);
    expect(new Set(RULES).size).toBe(14);
    const contract = readFileSync(url('../../docs/CONTRACT.md'), 'utf8');
    for (const rule of RULES) expect(contract, rule).toContain(`\`${rule}\``);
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
