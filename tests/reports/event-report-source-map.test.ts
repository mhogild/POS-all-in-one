/**
 * U-D10 — AC-Z.45: the `eventReport` source map, pinned (item 7, test-only).
 *
 * What is pinned, and from where:
 *  1. The mandatory children of `eventReport` are read out of the VENDORED XSD (`saf-t.zip`, v1.0.4) in memory.
 *     The source map below (SPEC §8) must have exactly one row per one: a missing row fails, a row for an
 *     element the XSD lacks fails (`diffRows`, shown RED on a mutated map).
 *  2. Each payload-sourced row names a payload field. The field is checked twice: at COMPILE time by a typed
 *     probe over `ZReportV1`/`XReportV1` (`npm run typecheck` is the gate) and at run time against the keys
 *     declared in `src/reports/period-types.ts`.
 *  3. Pointer elements (`artGroupID`, `paymentType`, `vatCode`) are found under the right container in the XSD and
 *     fed from a pointer-valued payload field, never a code. No `1xxxx` literal is allowed in `src/reports/**`
 *     or `src/drawer/**` (AST scan, shown RED on planted sources); `basicID` pointer keys in the defaults are
 *     unique across types and none is a code.
 *  4. docs/CONTRACT.md's "Source of each SAF-T `eventReport` element" paragraph names every payload-sourced row.
 *     Rows the paragraph does not name are PENDING (`it.todo`), not green.
 *  5. The writer (`src/export`) emits NO `eventReport` today (gap ITEM-7). Writing each element is pending.
 *
 * Reads the writer's code and the CONTRACT as text; generates no XML, touches no database.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { PENDING_ADVISOR_MAPPING } from '../../src/export/mapping-defaults';
import type { ReportPayloadCommonV1, XReportV1, ZReportV1 } from '../../src/reports/period-types';
import { readSaftXsd } from '../export/support/authority-zip';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');

// ---------------------------------------------------------------------------------------------- XSD walk
interface XsdNode { readonly name: string; readonly type: string | null; readonly mandatory: boolean; readonly children: XsdNode[] }

/** Minimal tokenizer: the `xsd:element` tree below the first `<xsd:element name="eventReport">`. */
export function eventReportTree(xsd: string): XsdNode {
  const re = /<(\/?)xsd:(element|complexType|sequence|choice|all)\b([^>]*?)(\/?)>/g;
  const stack: { kind: string; node: XsdNode | null }[] = [];
  let root: XsdNode | null = null;
  for (let m = re.exec(xsd); m !== null; m = re.exec(xsd)) {
    const [, close, kind, attrs, self] = m as unknown as [string, string, string, string, string];
    if (close === '/') {
      const top = stack.pop();
      if (top !== undefined && top.node !== null && top.node === root) return root;
      continue;
    }
    let node: XsdNode | null = null;
    if (kind === 'element') {
      const name = /name="([^"]+)"/.exec(attrs)?.[1] ?? null;
      if (name !== null) {
        node = { name, type: /type="([^"]+)"/.exec(attrs)?.[1] ?? null, mandatory: /minOccurs="0"/.exec(attrs) === null, children: [] };
        if (root === null && name === 'eventReport') root = node;
        else if (root !== null) {
          const parent = [...stack].reverse().find((s) => s.node !== null)?.node;
          parent?.children.push(node);
        }
      }
    }
    if (self !== '/') stack.push({ kind, node });
  }
  throw new Error('eventReport not found in the XSD');
}

const xsdRoot = eventReportTree(readSaftXsd());
const mandatoryChildren = xsdRoot.children.filter((c) => c.mandatory).map((c) => c.name);
const child = (path: string): XsdNode | undefined =>
  path.split('/').reduce<XsdNode | undefined>((n, seg) => n?.children.find((c) => c.name === seg), xsdRoot);

// ------------------------------------------------------------------------------------------ source map
type Payload = ReportPayloadCommonV1;
type Source =
  | { readonly kind: 'payload'; readonly fields: readonly string[]; readonly probe: (z: ZReportV1, x: XReportV1) => unknown; readonly gap?: string }
  | { readonly kind: 'zeroByAbsence'; readonly fields: readonly string[]; readonly probe: (z: ZReportV1) => unknown }
  | { readonly kind: 'master'; readonly from: string }
  | { readonly kind: 'event'; readonly from: string }
  | { readonly kind: 'gap'; readonly gap: string; readonly why: string };
interface Row {
  readonly el: string;
  readonly src: Source;
  /** Text the CONTRACT paragraph must contain for this row, or null = the paragraph does not name it (pending). */
  readonly contract: readonly string[] | null;
}

const pl = (fields: string[], probe: (z: ZReportV1, x: XReportV1) => unknown, gap?: string): Source =>
  ({ kind: 'payload', fields, probe, ...(gap === undefined ? {} : { gap }) });
const zero = (field: string, probe: (z: ZReportV1) => unknown): Source => ({ kind: 'zeroByAbsence', fields: [field], probe });

/** SPEC §8, one row per XSD-mandatory child of `eventReport`. Probes are compile-time pins of the field paths. */
export const SOURCE_MAP: readonly Row[] = [
  { el: 'reportID', src: pl(['zNumber', 'periodZNumber', 'xNumber'], (z, x) => [z.zNumber, x.periodZNumber, x.xNumber]), contract: ['reportID', 'zNumber', 'xNumber'] },
  { el: 'reportType', src: { kind: 'event', from: 'event type report.z_generated / report.x_generated -> "Z report" / "X report" (XSD enumeration)' }, contract: null },
  { el: 'companyIdent', src: { kind: 'master', from: 'company master data (0006)' }, contract: null },
  { el: 'companyName', src: { kind: 'master', from: 'company master data (0006)' }, contract: null },
  { el: 'reportDate', src: { kind: 'event', from: 'event occurred_at, Europe/Copenhagen (R-C)' }, contract: null },
  { el: 'reportTime', src: { kind: 'event', from: 'event occurred_at, Europe/Copenhagen (R-C)' }, contract: null },
  { el: 'registerID', src: pl(['cashRegisterId'], (z) => z.cashRegisterId), contract: ['registerID', 'cashRegisterId'] },
  { el: 'reportTotalCashSales', src: pl(['totals[].sales.inclMinor'], (z) => z.totals[0]?.sales.inclMinor), contract: ['reportTotalCashSales', 'totals[].sales.inclMinor'] },
  { el: 'reportArtGroups', src: pl(['artGroups[]'], (z) => z.artGroups[0]?.artGroupId, 'G-Z5, G-Z7'), contract: ['reportArtGroups', 'artGroups[]'] },
  { el: 'reportPayments', src: pl(['tenders[]'], (z) => z.tenders[0]?.paymentType, 'G-Z7'), contract: ['reportPayments', 'tenders[]'] },
  { el: 'reportEmpPayments', src: pl(['empPayments[]'], (z) => z.empPayments[0]?.paymentType, 'G-Z7'), contract: ['reportEmpPayments', 'empPayments[]'] },
  { el: 'reportCashSalesVat', src: pl(['vatRates[]'], (z) => z.vatRates[0]?.vatCode, 'G-Z7'), contract: ['reportCashSalesVat', 'vatRates[]'] },
  { el: 'reportOpeningChangeFloat', src: pl(['openingFloatMinor'], (z) => z.openingFloatMinor, 'G-Z8'), contract: ['reportOpeningChangeFloat', 'openingFloatMinor'] },
  { el: 'reportReceiptNum', src: pl(['totals[].sales.count'], (z) => z.totals[0]?.sales.count), contract: ['reportReceiptNum', 'totals[].sales.count'] },
  { el: 'reportOpenCashBoxNum', src: pl(['openCashBoxCount'], (z) => z.openCashBoxCount, 'G-Z6'), contract: ['reportOpenCashBoxNum', 'openCashBoxCount'] },
  { el: 'reportReceiptCopyNum', src: { kind: 'gap', gap: 'G-Z4', why: 'reprints are not journalled (D-634)' }, contract: null },
  { el: 'reportReceiptCopyAmnt', src: { kind: 'gap', gap: 'G-Z4', why: 'reprints are not journalled (D-634)' }, contract: null },
  { el: 'reportReceiptProformaNum', src: zero('zeroByAbsence.receiptProformaCount', (z) => z.zeroByAbsence.receiptProformaCount), contract: ['reportReceiptProforma', 'zeroByAbsence'] },
  { el: 'reportReceiptProformaAmnt', src: zero('zeroByAbsence.receiptProformaAmountMinor', (z) => z.zeroByAbsence.receiptProformaAmountMinor), contract: ['reportReceiptProforma', 'zeroByAbsence'] },
  { el: 'reportReturnNum', src: pl(['totals[].returns.count'], (z) => z.totals[0]?.returns.count), contract: ['reportReturnNum/Amnt', 'totals[].returns'] },
  { el: 'reportReturnAmnt', src: pl(['totals[].returns.inclMinor'], (z) => z.totals[0]?.returns.inclMinor), contract: ['reportReturnNum/Amnt', 'totals[].returns'] },
  { el: 'reportDiscountNum', src: zero('zeroByAbsence.discountCount', (z) => z.zeroByAbsence.discountCount), contract: ['reportDiscount', 'zeroByAbsence'] },
  { el: 'reportDiscountAmnt', src: zero('zeroByAbsence.discountAmountMinor', (z) => z.zeroByAbsence.discountAmountMinor), contract: ['reportDiscount', 'zeroByAbsence'] },
  { el: 'reportVoidTransNum', src: pl(['voided[]'], (z) => z.voided[0]?.count), contract: ['reportVoidTransNum/Amnt', 'voided[]'] },
  { el: 'reportVoidTransAmnt', src: pl(['voided[]'], (z) => z.voided[0]?.netInclMinor), contract: ['reportVoidTransNum/Amnt', 'voided[]'] },
  { el: 'reportCorrLines', src: { kind: 'gap', gap: 'G-Z1', why: 'line changes before finalisation are not journalled (D-406); item 6' }, contract: null },
  { el: 'reportPriceInquiries', src: { kind: 'gap', gap: 'G-Z2', why: 'price look-ups are not journalled; no feature' }, contract: null },
  { el: 'reportOtherCorrs', src: { kind: 'gap', gap: 'G-Z3', why: 'no such concept' }, contract: null },
  { el: 'reportReceiptDeliveryNum', src: zero('zeroByAbsence.receiptDeliveryCount', (z) => z.zeroByAbsence.receiptDeliveryCount), contract: ['reportReceiptDelivery', 'zeroByAbsence'] },
  { el: 'reportReceiptDeliveryAmnt', src: zero('zeroByAbsence.receiptDeliveryAmountMinor', (z) => z.zeroByAbsence.receiptDeliveryAmountMinor), contract: ['reportReceiptDelivery', 'zeroByAbsence'] },
  { el: 'reportTrainingNum', src: pl(['training[]'], (z) => z.training[0]?.count), contract: ['reportTrainingNum/Amnt', 'training[]'] },
  { el: 'reportTrainingAmnt', src: pl(['training[]'], (z) => z.training[0]?.netInclMinor), contract: ['reportTrainingNum/Amnt', 'training[]'] },
  { el: 'reportGrandTotalSales', src: pl(['grandTotals[].salesInclMinor'], (z) => z.grandTotals[0]?.salesInclMinor), contract: ['reportGrandTotal', 'grandTotals[]'] },
  { el: 'reportGrandTotalReturn', src: pl(['grandTotals[].returnsInclMinor'], (z) => z.grandTotals[0]?.returnsInclMinor), contract: ['reportGrandTotal', 'grandTotals[]'] },
  { el: 'reportGrandTotalSalesNet', src: pl(['grandTotals[].netInclMinor'], (z) => z.grandTotals[0]?.netInclMinor), contract: ['reportGrandTotal', 'grandTotals[]'] },
];

/** XSD leaves that carry a pointer, with the container they sit in and the payload field that feeds them. */
const POINTERS: readonly { readonly container: string; readonly leaf: string; readonly pointsTo: 'basics' | 'vatCodeDetail'; readonly field: string }[] = [
  { container: 'reportArtGroups/reportArtGroup', leaf: 'artGroupID', pointsTo: 'basics', field: 'artGroups[].artGroupId' },
  { container: 'reportPayments/reportPayment', leaf: 'paymentType', pointsTo: 'basics', field: 'tenders[].paymentType' },
  { container: 'reportEmpPayments/reportEmpPayment', leaf: 'paymentType', pointsTo: 'basics', field: 'empPayments[].paymentType' },
  { container: 'reportCashSalesVat/reportCashSaleVat', leaf: 'vatCode', pointsTo: 'vatCodeDetail', field: 'vatRates[].vatCode' },
];

/** Missing and extra rows between the XSD's mandatory set and a source map. */
export function diffRows(xsd: readonly string[], rows: readonly { readonly el: string }[]): { missing: string[]; extra: string[]; duplicate: string[] } {
  const have = rows.map((r) => r.el);
  return {
    missing: xsd.filter((e) => !have.includes(e)),
    extra: have.filter((e) => !xsd.includes(e)),
    duplicate: have.filter((e, i) => have.indexOf(e) !== i),
  };
}

// ----------------------------------------------------------------------------------- 1xxxx literal scan
/**
 * Literals that look like a SAF-T code: any 1xxxx run (not inside a longer digit run) in a string literal, a template
 * piece (head/middle/tail/no-substitution), and a numeric or BigInt literal 11000..19999 (10000 is the DKK 100-krone
 * denomination, 6-digit amounts do not match). Returns offending texts.
 */
const CODE_RUN = /(?<!\d)1\d{4}(?!\d)/;
const inCodeRange = (t: string): boolean => /^\d+$/.test(t) && Number(t) >= 11000 && Number(t) <= 19999;
export function codeLiterals(source: string): string[] {
  const out: string[] = [];
  const sf = ts.createSourceFile('x.ts', source, ts.ScriptTarget.Latest, true);
  const visit = (n: ts.Node): void => {
    const piece = ts.isStringLiteralLike(n) || n.kind === ts.SyntaxKind.TemplateHead || n.kind === ts.SyntaxKind.TemplateMiddle ||
      n.kind === ts.SyntaxKind.TemplateTail;
    if (piece && CODE_RUN.test((n as ts.LiteralLikeNode).text)) out.push((n as ts.LiteralLikeNode).text);
    else if (ts.isNumericLiteral(n) && inCodeRange(n.text)) out.push(n.text);
    else if (ts.isBigIntLiteral(n) && inCodeRange(n.text.replace(/n$/, ''))) out.push(n.text);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}
function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? tsFiles(p) : p.endsWith('.ts') ? [p] : [];
  });
}

// -------------------------------------------------------------------------------------------- helpers
const declaredKeys = ((): Set<string> => {
  const src = read('src/reports/period-types.ts');
  return new Set([...src.matchAll(/readonly (\w+)\??:/g)].map((m) => m[1] as string));
})();
const contractParagraph = ((): string => {
  const c = read('docs/CONTRACT.md');
  const i = c.indexOf('**Source of each SAF-T `eventReport` element**');
  if (i < 0) throw new Error('CONTRACT paragraph "Source of each SAF-T eventReport element" not found');
  return c.slice(i, c.indexOf('\n\n', i));
})();

// ------------------------------------------------------------------------------------------------ tests
describe('AC-Z.45 — XSD mandatory elements vs the source map', () => {
  it('reads the mandatory children of eventReport out of the vendored v1.0.4 XSD', () => {
    expect(mandatoryChildren).toHaveLength(35);
    expect(mandatoryChildren[0]).toBe('reportID');
    expect(mandatoryChildren.at(-1)).toBe('reportGrandTotalSalesNet');
    // optional ones are not mandatory
    for (const opt of ['reportEmpArtGroups', 'reportTip', 'reportEmpOpeningChangeFloats', 'reportCreditSales', 'reportPayIns']) {
      expect(mandatoryChildren).not.toContain(opt);
      expect(xsdRoot.children.map((c) => c.name)).toContain(opt);
    }
  });
  it('has exactly one row per mandatory element (none missing, none invented, none twice)', () => {
    expect(diffRows(mandatoryChildren, SOURCE_MAP)).toEqual({ missing: [], extra: [], duplicate: [] });
  });
  it('falsifier: the comparison goes RED on a dropped row and on a row the XSD lacks', () => {
    expect(diffRows(mandatoryChildren, SOURCE_MAP.slice(1)).missing).toEqual(['reportID']);
    expect(diffRows(mandatoryChildren, [...SOURCE_MAP, { el: 'reportTip' }]).extra).toEqual(['reportTip']);
    expect(diffRows(mandatoryChildren, [...SOURCE_MAP, SOURCE_MAP[0] as Row]).duplicate).toEqual(['reportID']);
  });
  it('every non-payload row carries a named gap, a master-data source or an event source', () => {
    for (const r of SOURCE_MAP) {
      if (r.src.kind === 'gap') expect(r.src.gap).toMatch(/^G-Z\d+$/);
      if (r.src.kind === 'master' || r.src.kind === 'event') expect(r.src.from.length).toBeGreaterThan(5);
    }
  });
});

describe('AC-Z.45 — every payload field the map names exists', () => {
  it('first path segment of each field is a key declared in src/reports/period-types.ts', () => {
    for (const r of SOURCE_MAP) {
      if (r.src.kind !== 'payload' && r.src.kind !== 'zeroByAbsence') continue;
      for (const f of r.src.fields) {
        const first = f.replace(/\[\]/g, '').split('.')[0] as string;
        expect(declaredKeys.has(first), `${r.el}: ${f}`).toBe(true);
      }
    }
  });
  it('the Z and X payloads differ exactly where the map says (zNumber vs xNumber)', () => {
    const src = read('src/reports/period-types.ts');
    expect(src).toMatch(/interface ZReportV1 extends ReportPayloadCommonV1 \{ readonly zNumber: number \}/);
    expect(src).toMatch(/interface XReportV1 extends ReportPayloadCommonV1 \{ readonly xNumber: number; readonly drawerSessionId/);
    const _typePin: Payload | null = null; // keeps the common-payload import honest
    expect(_typePin).toBeNull();
  });
});

describe('AC-Z.45 — pointers, not codes', () => {
  it.each(POINTERS)('$leaf under $container is in the XSD and fed from $field', ({ container, leaf, pointsTo, field }) => {
    const node = child(container);
    expect(node, container).toBeDefined();
    const leafNode = node?.children.find((c) => c.name === leaf);
    expect(leafNode, `${container}/${leaf}`).toBeDefined();
    // The XSD types a pointer as a plain string; what makes it a pointer is the source field, named here.
    expect(leafNode?.type).toMatch(/^(IdentificationString36|String20)$/);
    expect(pointsTo).toBe(leaf === 'vatCode' ? 'vatCodeDetail' : 'basics');
    const first = field.replace(/\[\]/g, '').split('.')[0] as string;
    expect(declaredKeys.has(first)).toBe(true);
  });
  it('payload pointer fields are documented as pointers in the payload sources', () => {
    const z = read('src/reports/z-report.ts');
    expect(z).toMatch(/`basicID` POINTER[^\n]*never a 12xxx code/);
    expect(z).toMatch(/pointer to a `vatCodeDetail` row[^\n]*never a `standardVatCode`/);
  });
  it('no 1xxxx code literal anywhere in src/reports/** or src/drawer/** (AC-Z.44)', () => {
    const offenders = ['src/reports', 'src/drawer'].flatMap((d) => tsFiles(join(ROOT, d)))
      .flatMap((f) => codeLiterals(readFileSync(f, 'utf8')).map((l) => `${f.replace(ROOT, '')}: ${l}`));
    expect(offenders).toEqual([]);
  });
  it('falsifier: the scanner finds planted code literals and ignores amounts and comments', () => {
    expect(codeLiterals(`const a = '13009'; const b = 13008; const c = \`x 12001 y\`;`)).toEqual(['13009', '13008', 'x 12001 y']);
    // template pieces with substitutions, BigInt, glued prefixes, and the 10xxx / 15xxx-19xxx ranges
    expect(codeLiterals('const t = `13009${x}`; const u = `${x}12001`; const v = `a${x}11001${y}b`;')).toEqual(['13009', '12001', '11001']);
    expect(codeLiterals('const n = 13009n; const m = 0x3;')).toEqual(['13009n']);
    expect(codeLiterals(`const p = 'G13009'; const q = 'code_13009'; const r = '10001'; const s = '15001'; const w = '19999';`))
      .toEqual(['G13009', 'code_13009', '10001', '15001', '19999']);
    expect(codeLiterals(`const k = '130090'; const l = 'a213009'; const z = 100000n;`)).toEqual([]);
    expect(codeLiterals(`// 13009 in a comment\nconst d = [50, 100, 10000, 100000];`)).toEqual([]);
  });
  it('mapping defaults: basicID pointer keys are unique across types and none is a code', () => {
    const keys = [...Object.keys(PENDING_ADVISOR_MAPPING.transType), ...Object.keys(PENDING_ADVISOR_MAPPING.eventType)];
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(k).not.toMatch(/^1\d{4}$/);
    // the two report events keep their existing pointers and codes (AC-Z.43)
    expect(PENDING_ADVISOR_MAPPING.eventType['report.x_generated']?.predefinedBasicID).toBe('13008');
    expect(PENDING_ADVISOR_MAPPING.eventType['report.z_generated']?.predefinedBasicID).toBe('13009');
  });
});

describe('AC-Z.45 — docs/CONTRACT.md names the payload-sourced rows', () => {
  for (const r of SOURCE_MAP) {
    if (r.contract === null) {
      it.todo(`${r.el}: CONTRACT row missing (AC-Z.45 wants a row per mandatory element; "docs/CONTRACT.md table fixes only", PLAN U-D10 — a docs edit, outside this test-only commit)`);
    } else {
      const tokens = r.contract;
      it(`${r.el}: the CONTRACT paragraph names ${tokens.join(' + ')}`, () => {
        for (const t of tokens) expect(contractParagraph, t).toContain(t);
      });
    }
  }
});

describe('AC-Z.45 — writer state today (one green pin) and pending emission', () => {
  it('pins today: a report event is gap ITEM-7 and xml.ts models no eventReport', () => {
    expect(read('src/export/assemble.ts')).toMatch(/gaps\.add\('ITEM-7', EL\.eventReport/);
    expect(read('src/export/xml.ts')).not.toMatch(/<eventReport|['"]eventReport['"]|EL\.eventReport|reportID/);
    // When item 16 lands the report writer, this test must flip to the per-element checks below.
  });
  for (const r of SOURCE_MAP) {
    it.todo(`writer (item 16 report writer, after U-D1s mapping rows) emits ${r.el} from ${r.src.kind === 'gap' ? `gap ${r.src.gap}` : r.src.kind}`);
  }
});
