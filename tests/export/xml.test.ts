/**
 * U-2e — `serializeSaft` (PLAN §4.4, §U-2e; AC-16.1 well-formed XSD-ordered output; AC-16.5
 * `EMPTY_ELEMENT` / `LENGTH_EXCEEDED` at the serialisation boundary).
 *
 * Gate A (real XSD validation via `xmllint-wasm`) is U-1's and runs on this output in U-2d; it is
 * NOT on this branch. What this file proves instead, against the XSD read straight out of
 * `tools/authority/saf-t.zip`:
 *   1. the serializer's element-order table agrees with the XSD sequence of every complex type it
 *      emits (order, occurrence bounds, leaf types, every mandatory child modelled);
 *   2. a fully populated, hand-built `SaftDocument` (TEST-ONLY values) serializes to a document
 *      that a small structural validator written here accepts: every element's children follow
 *      its XSD sequence, and every leaf satisfies its simple type's facets;
 *   3. the output round-trips through a parser written here — every string the document holds
 *      comes back, and nothing else does.
 * Point 2 is a partial validator (sequences + facets), not a full XSD processor; gate A is the
 * real proof.
 */
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { formatAmount } from '../../src/format/canonical';
import {
  SaftExportError,
  type SaftAddress,
  type SaftDocCashTransaction,
  type SaftDocument,
  type SaftRefusalRule,
} from '../../src/export/types';
import { SAFT_COUNTRY_CODES, SAFT_ELEMENT_ORDER, type SaftSpecNode, serializeSaft } from '../../src/export/xml';

const url = (relative: string): URL => new URL(relative, import.meta.url);

function at<T>(items: readonly T[], index: number): T {
  const value = items[index];
  if (value === undefined) throw new Error(`expected an element at index ${index}`);
  return value;
}

// ── The authoritative XSD, read out of the vendored archive (approach of saft-sufficiency) ──────

/**
 * Minimal ZIP reader, copied from `tests/compliance/saft-sufficiency.test.ts` (`readFromZip`).
 * `saf-t.zip` holds one entry with real sizes in its local header; anything else throws.
 */
function readFromZip(zipPath: URL, wanted: string): string {
  const zip = readFileSync(zipPath);
  let offset = 0;
  while (offset + 30 <= zip.length && zip.readUInt32LE(offset) === 0x04034b50) {
    const flags = zip.readUInt16LE(offset + 6);
    const method = zip.readUInt16LE(offset + 8);
    const compressedSize = zip.readUInt32LE(offset + 18);
    const nameLength = zip.readUInt16LE(offset + 26);
    const extraLength = zip.readUInt16LE(offset + 28);
    const name = zip.toString('utf8', offset + 30, offset + 30 + nameLength);
    const dataStart = offset + 30 + nameLength + extraLength;
    if ((flags & 0x08) !== 0 || compressedSize === 0) {
      throw new Error(`${name}: local header carries no size (data descriptor); cannot read`);
    }
    const data = zip.subarray(dataStart, dataStart + compressedSize);
    if (name === wanted) {
      if (method === 0) return data.toString('utf8');
      if (method === 8) return inflateRawSync(data).toString('utf8');
      throw new Error(`${name}: unsupported ZIP compression method ${method}`);
    }
    offset = dataStart + compressedSize;
  }
  throw new Error(`${wanted} not found in ${zipPath.pathname}`);
}

const XSD_SOURCE = readFromZip(url('../../tools/authority/saf-t.zip'), 'SAF-T.xsd');
const SAMPLE_SOURCE = readFromZip(
  url('../../tools/authority/saf-t-sample-export.zip'),
  'SAF-T Cash Register_12345678_20240101010101_1_1.xml',
);

// ── A small XML parser, written here so the round trip does not trust the serializer ────────────

interface XmlNode {
  readonly name: string;
  readonly attrs: Record<string, string>;
  readonly children: XmlNode[];
  /** Raw decoded character data directly inside this element (whitespace kept). */
  text: string;
}

function decodeEntities(raw: string, where: string): string {
  return raw.replace(/&(#x[0-9A-Fa-f]+|#\d+|amp|lt|gt|quot|apos|[^;]*);?/g, (whole, body: string) => {
    if (!whole.endsWith(';')) throw new Error(`${where}: unterminated entity ${JSON.stringify(whole)}`);
    switch (body) {
      case 'amp': return '&';
      case 'lt': return '<';
      case 'gt': return '>';
      case 'quot': return '"';
      case 'apos': return "'";
    }
    if (body.startsWith('#x')) return String.fromCodePoint(Number.parseInt(body.slice(2), 16));
    if (body.startsWith('#')) return String.fromCodePoint(Number.parseInt(body.slice(1), 10));
    throw new Error(`${where}: unknown entity &${body};`);
  });
}

/** Parses a well-formed, namespace-default, entity-free-but-for-the-five document. Throws on any mismatch. */
function parseXml(source: string): XmlNode {
  const root: XmlNode = { name: '#root', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];
  const tag = /<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*"[^"]*")*)\s*(\/?)>/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = tag.exec(source)) !== null) {
    const between = source.slice(cursor, match.index);
    if (between.includes('<')) throw new Error(`unparsed markup near ${JSON.stringify(between.slice(0, 40))}`);
    at(stack, stack.length - 1).text += decodeEntities(between, 'text');
    cursor = tag.lastIndex;
    const tagName = match[2];
    if (tagName === undefined) continue;
    if (match[1] === '/') {
      const open = stack.pop();
      if (open?.name !== tagName) throw new Error(`</${tagName}> closes <${open?.name ?? '#none'}>`);
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of (match[3] ?? '').matchAll(/([\w.:-]+)\s*=\s*"([^"]*)"/g)) {
      attrs[at(a, 1)] = decodeEntities(at(a, 2), 'attribute');
    }
    const node: XmlNode = { name: tagName, attrs, children: [], text: '' };
    at(stack, stack.length - 1).children.push(node);
    if (match[4] !== '/') stack.push(node);
  }
  if (stack.length !== 1) throw new Error(`unclosed <${at(stack, stack.length - 1).name}>`);
  if (source.slice(cursor).trim() !== '') throw new Error('trailing content after the root');
  return root;
}

const XSD = parseXml(XSD_SOURCE);

// ── XSD lookups by PATH (names like streetAddress recur under several parents) ──────────────────

interface XsdChild {
  readonly name: string;
  readonly type: string; // declared type, or '<complex>' for an inline complexType
  readonly min: number;
  readonly max: number; // Infinity for unbounded
  readonly node: XmlNode;
}

function sequenceOf(element: XmlNode): XsdChild[] {
  const complexType = element.children.find((c) => c.name === 'xsd:complexType');
  const sequence = complexType?.children.find((c) => c.name === 'xsd:sequence');
  if (sequence === undefined) return [];
  return sequence.children
    .filter((c) => c.name === 'xsd:element' && c.attrs.name !== undefined)
    .map((c) => ({
      name: c.attrs.name ?? '',
      type: c.attrs.type ?? '<complex>',
      min: Number(c.attrs.minOccurs ?? '1'),
      max: c.attrs.maxOccurs === 'unbounded' ? Infinity : Number(c.attrs.maxOccurs ?? '1'),
      node: c,
    }));
}

const XSD_ROOT = (() => {
  const schema = XSD.children.find((c) => c.name === 'xsd:schema');
  const auditfile = schema?.children.find((c) => c.name === 'xsd:element' && c.attrs.name === 'auditfile');
  if (auditfile === undefined) throw new Error('XSD has no top-level auditfile element');
  return auditfile;
})();

/** The XSD element declaration at a `/`-separated path starting at `auditfile`. */
function xsdElementAt(path: string): XmlNode {
  const [first, ...rest] = path.split('/');
  if (first !== 'auditfile') throw new Error(`path must start at auditfile: ${path}`);
  let node = XSD_ROOT;
  for (const segment of rest) {
    const child = sequenceOf(node).find((c) => c.name === segment);
    if (child === undefined) throw new Error(`XSD has no ${segment} under ${path}`);
    node = child.node;
  }
  return node;
}

interface Facets {
  readonly base: string;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly length?: number;
  readonly totalDigits?: number;
  readonly fractionDigits?: number;
  readonly enumeration: readonly string[];
}

function facetsOf(typeName: string): Facets {
  if (typeName.startsWith('xsd:')) return { base: typeName, enumeration: [] };
  const schema = XSD.children.find((c) => c.name === 'xsd:schema');
  const simple = schema?.children.find((c) => c.name === 'xsd:simpleType' && c.attrs.name === typeName);
  const restriction = simple?.children.find((c) => c.name === 'xsd:restriction');
  if (restriction === undefined) throw new Error(`XSD has no simpleType ${typeName}`);
  const value = (facet: string): number | undefined => {
    const hit = restriction.children.find((c) => c.name === `xsd:${facet}`)?.attrs.value;
    return hit === undefined ? undefined : Number(hit);
  };
  const base = restriction.attrs.base ?? '';
  // Reporttypestring restricts IdentificationString36; none of ours chain further.
  return {
    base,
    ...(value('minLength') !== undefined ? { minLength: value('minLength') } : {}),
    ...(value('maxLength') !== undefined ? { maxLength: value('maxLength') } : {}),
    ...(value('length') !== undefined ? { length: value('length') } : {}),
    ...(value('totalDigits') !== undefined ? { totalDigits: value('totalDigits') } : {}),
    ...(value('fractionDigits') !== undefined ? { fractionDigits: value('fractionDigits') } : {}),
    enumeration: restriction.children
      .filter((c) => c.name === 'xsd:enumeration')
      .map((c) => c.attrs.value ?? ''),
  };
}

const codePoints = (s: string): number => [...s].length;

/** A leaf value checked against the XSD facets of its declared type. Returns problems, [] if ok. */
function facetProblems(typeName: string, value: string): string[] {
  const f = facetsOf(typeName);
  const problems: string[] = [];
  const base = f.base === '' ? typeName : f.base;
  if (base === 'xsd:string' || base === 'IdentificationString36') {
    const n = codePoints(value);
    if (f.minLength !== undefined && n < f.minLength) problems.push(`length ${n} < minLength ${f.minLength}`);
    if (f.maxLength !== undefined && n > f.maxLength) problems.push(`length ${n} > maxLength ${f.maxLength}`);
    if (f.length !== undefined && n !== f.length) problems.push(`length ${n} ≠ length ${f.length}`);
    if (f.enumeration.length > 0 && !f.enumeration.includes(value)) problems.push(`not in enumeration`);
    if (base === 'xsd:string' && typeName === 'xsd:string' && value === '') problems.push('empty');
  } else if (base === 'xsd:decimal' || base === 'xsd:nonNegativeInteger') {
    const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(value);
    if (m === null || (m[2] === '' && (m[3] ?? '') === '')) return [`not a ${base}`];
    if (base === 'xsd:nonNegativeInteger' && (m[1] === '-' || m[3] !== undefined)) problems.push('not a nonNegativeInteger');
    const intDigits = (m[2] ?? '').replace(/^0+/, '');
    const fracDigits = (m[3] ?? '').replace(/0+$/, '');
    if (f.totalDigits !== undefined && intDigits.length + fracDigits.length > f.totalDigits) problems.push('totalDigits');
    if (f.fractionDigits !== undefined && fracDigits.length > f.fractionDigits) problems.push('fractionDigits');
  } else if (base === 'xsd:date') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) problems.push('not an xsd:date we emit');
  } else if (base === 'xsd:time') {
    if (!/^\d{2}:\d{2}:\d{2}$/.test(value)) problems.push('not an xsd:time we emit');
  } else if (base === 'xsd:boolean') {
    if (!['true', 'false', '1', '0'].includes(value)) problems.push('not an xsd:boolean');
  } else {
    problems.push(`unhandled base ${base}`);
  }
  return problems;
}

/**
 * The structural validator: every element's children follow the XSD sequence of its declaration
 * (order, min/max occurrence), leaves hold text and no children, complex elements hold no text,
 * and every leaf passes its facets. Returns all problems found.
 */
function validateAgainstXsd(node: XmlNode, decl: XmlNode, path: string): string[] {
  const problems: string[] = [];
  const seq = sequenceOf(decl);
  const declaredType = decl.attrs.type;
  if (declaredType !== undefined) {
    if (node.children.length > 0) problems.push(`${path}: simple element has children`);
    for (const p of facetProblems(declaredType, node.text)) problems.push(`${path}: ${p}`);
    return problems;
  }
  if (node.text.trim() !== '') problems.push(`${path}: complex element holds text`);
  let cursor = 0;
  const counts = new Map<string, number>();
  for (const child of node.children) {
    while (cursor < seq.length && at(seq, cursor).name !== child.name) {
      const skipped = at(seq, cursor);
      if ((counts.get(skipped.name) ?? 0) < skipped.min) problems.push(`${path}: missing mandatory ${skipped.name}`);
      cursor += 1;
    }
    if (cursor >= seq.length) {
      problems.push(`${path}: ${child.name} out of XSD sequence order or not allowed`);
      break;
    }
    const entry = at(seq, cursor);
    const n = (counts.get(entry.name) ?? 0) + 1;
    counts.set(entry.name, n);
    if (n > entry.max) problems.push(`${path}: ${entry.name} occurs ${n} > maxOccurs`);
    problems.push(...validateAgainstXsd(child, entry.node, `${path}/${child.name}`));
  }
  for (; cursor < seq.length; cursor += 1) {
    const rest = at(seq, cursor);
    if ((counts.get(rest.name) ?? 0) < rest.min) problems.push(`${path}: missing mandatory ${rest.name}`);
  }
  return problems;
}

// ── Fixtures: TEST-ONLY documents, hand-built ────────────────────────────────────────────────────

const PEM = '-----BEGIN CERTIFICATE-----\nTESTONLYTESTONLY+/=\nTESTONLY\n-----END CERTIFICATE-----\n';
const TRICKY = `TEST-ONLY Smith & Søn <ApS> "q" 'a' > end`;

function fullAddress(label: string): SaftAddress {
  // Keys deliberately in TS declaration order (country BEFORE building), which is NOT XSD order.
  return {
    streetname: `TEST-ONLY Fiktivvej ${label}`,
    number: '0',
    city: 'TEST-ONLY By',
    postalCode: '9999',
    country: 'DK',
    building: 'B',
    additionalAddressDetails: 'TEST-ONLY 2. sal',
    region: 'TEST-ONLY Region',
  };
}

function fullTransaction(): SaftDocCashTransaction {
  return {
    nr: '1',
    transID: 'T-0001',
    transType: 'SALE',
    transAmntIn: formatAmount(12500n),
    transAmntEx: formatAmount(10000n),
    amntTp: 'C',
    empID: '1002',
    transDate: '2026-06-15',
    transTime: '12:00:00',
    ctLines: [
      {
        nr: '1',
        lineID: 'L-1',
        lineType: 'article',
        artID: 'COFFEE',
        qnt: '1.000000',
        lineAmntIn: formatAmount(12500n),
        lineAmntEx: formatAmount(10000n),
        amntTp: 'C',
        cashTransLineDescr: 'TEST-ONLY Rødgrød & "fløde" <stor>\r2 stk',
        vat: {
          vatCode: 'VAT2500',
          vatPerc: '25.000',
          vatAmnt: formatAmount(2500n),
          vatAmntTp: 'C',
          vatBasAmnt: formatAmount(10000n),
          accID: 'ACC-TEST-ONLY',
        },
      },
      {
        nr: '2',
        lineID: 'L-2',
        lineType: 'article',
        artGroupID: `G${'0'.repeat(32)}`,
        lineAmntIn: formatAmount(0n),
        lineAmntEx: formatAmount(0n),
        amntTp: 'D',
        ppu: '0.000000',
        cashTransLineDescr: undefined,
        vat: { vatCode: 'VAT0', vatAmnt: formatAmount(0n) },
      },
    ],
    payments: [
      {
        paymentType: '101',
        paidAmnt: formatAmount(10000n),
        empID: '1002',
        curCode: 'DKK',
        exchRt: '1.000000',
        paymentRefID: 'REF-TEST-ONLY-1',
      },
      { paymentType: '102', paidAmnt: formatAmount(2500n), empID: '1002' },
    ],
    signature: 'VEVTVC1PTkxZ+/=',
    keyVersion: '1',
    certificateData: PEM,
    voidTransaction: 'false',
    trainingID: 'false',
  };
}

/** Every modelled optional present; every list with two members where the XSD allows it. */
function fullDoc(): SaftDocument {
  return {
    header: {
      fiscalYear: '2026',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      curCode: 'DKK',
      dateCreated: '2026-10-01',
      timeCreated: '14:30:00',
      softwareDesc: 'TEST-ONLY POS software',
      softwareVersion: '0.0.0-test-only',
      softwareCompanyName: 'TEST-ONLY Fixture ApS',
      auditfileVersion: '1.0.4',
    },
    company: {
      companyIdent: '12345678',
      companyName: TRICKY,
      taxRegistrationCountry: 'DK',
      taxRegIdent: '12345678',
      streetAddresses: [fullAddress('company'), fullAddress('company 2')],
      vatCodeDetails: [
        { vatCode: 'VAT2500', dateOfEntry: '2026-01-01', vatDesc: 'TEST-ONLY VAT 25', standardVatCode: '1' },
        { vatCode: 'VAT0', dateOfEntry: '2026-01-01', standardVatCode: '0' },
      ],
      periods: [
        {
          startDatePeriod: '2026-01-01',
          startTimePeriod: '00:00:00',
          endDatePeriod: '2026-06-30',
          endTimePeriod: '23:59:59',
          periodNumber: '1',
          periodDesc: 'TEST-ONLY H1',
        },
        { startDatePeriod: '2026-07-01', startTimePeriod: '00:00:00', endDatePeriod: '2026-12-31', endTimePeriod: '23:59:59' },
      ],
      employees: [
        {
          empID: '1002',
          firstName: 'TEST-ONLY',
          surName: 'TEST-ONLY Employee',
          dateOfEntry: '2026-01-01',
          timeOfEntry: '08:00:00',
          employeeRoles: [{ roleType: 'TEST-ONLY cashier', roleTypeDesc: 'TEST-ONLY role' }, { roleType: 'TEST-ONLY manager' }],
        },
        { empID: '1003', firstName: 'TEST-ONLY', surName: 'TEST-ONLY Two', dateOfEntry: '2026-01-02', timeOfEntry: '09:00:00' },
      ],
      articles: [
        { artID: 'COFFEE', dateOfEntry: '2026-01-01', artDesc: 'TEST-ONLY coffee', artGroupID: 'DRINKS' },
        { artID: 'TEA', dateOfEntry: '2026-01-01', artDesc: 'TEST-ONLY tea' },
      ],
      basics: [
        { basicType: '05', basicID: 'article', basicDesc: 'TEST-ONLY line type' },
        { basicType: '11', basicID: 'SALE', predefinedBasicID: '11001', basicDesc: 'TEST-ONLY sale' },
        { basicType: '12', basicID: '101', predefinedBasicID: '12001', basicDesc: 'TEST-ONLY cash' },
        { basicType: '13', basicID: 'sale.finalised', predefinedBasicID: '13012', basicDesc: 'TEST-ONLY event' },
      ],
      locations: [
        {
          name: 'TEST-ONLY Shop',
          streetAddresses: [fullAddress('shop')],
          cashregisters: [
            {
              registerID: 'REG-1',
              events: [
                { eventID: 'E-1', eventType: 'sale.finalised', transID: 'T-0001', empID: '1002', eventDate: '2026-06-15', eventTime: '12:00:00' },
                { eventID: 'E-2', eventType: 'sale.finalised', empID: '1002', eventDate: '2026-06-15', eventTime: '12:01:00' },
              ],
              cashtransactions: [fullTransaction(), { ...fullTransaction(), nr: '2', transID: 'T-0002' }],
            },
            { registerID: 'REG-2', events: [], cashtransactions: [] },
          ],
        },
        { streetAddresses: [fullAddress('shop 2')], cashregisters: [{ registerID: 'REG-3', events: [], cashtransactions: [] }] },
      ],
    },
  };
}

/** No optional anywhere; every list at its minimum. */
function minimalDoc(): SaftDocument {
  const full = fullDoc();
  const address: SaftAddress = { streetname: 'TEST-ONLY Vej', number: '1', city: 'TEST-ONLY By', postalCode: '9999', country: 'DK' };
  return {
    header: full.header,
    company: {
      companyIdent: '12345678',
      companyName: 'TEST-ONLY Company',
      taxRegistrationCountry: 'DK',
      streetAddresses: [address],
      vatCodeDetails: [{ vatCode: 'VAT0', dateOfEntry: '2026-01-01', standardVatCode: '0' }],
      periods: [{ startDatePeriod: '2026-01-01', startTimePeriod: '00:00:00', endDatePeriod: '2026-12-31', endTimePeriod: '23:59:59' }],
      employees: [{ empID: '1', firstName: 'TEST-ONLY', surName: 'TEST-ONLY', dateOfEntry: '2026-01-01', timeOfEntry: '08:00:00' }],
      articles: [{ artID: 'A', dateOfEntry: '2026-01-01', artDesc: 'TEST-ONLY' }],
      basics: [{ basicType: '05', basicID: 'article', basicDesc: 'TEST-ONLY' }],
      locations: [{ streetAddresses: [address], cashregisters: [{ registerID: 'R', events: [], cashtransactions: [] }] }],
    },
  };
}

function serialize(doc: SaftDocument): string {
  let out = '';
  serializeSaft(doc, { write: (chunk) => { out += chunk; } });
  return out;
}

function expectRefusal(call: () => unknown, rule: SaftRefusalRule, subject?: RegExp): void {
  let thrown: unknown;
  try {
    call();
  } catch (e) {
    thrown = e;
  }
  expect(thrown, `expected ${rule}`).toBeInstanceOf(SaftExportError);
  const err = thrown as SaftExportError;
  expect(err.rule).toBe(rule);
  if (subject !== undefined) expect(err.subject).toMatch(subject);
}

/** Deep-copies a document and applies `edit` to the copy (documents are readonly; tests mutate). */
function variant(edit: (doc: any) => void, base: SaftDocument = fullDoc()): SaftDocument {
  const copy = structuredClone(base) as any;
  edit(copy);
  return copy as SaftDocument;
}

// ── 1. The order table, checked against the XSD ─────────────────────────────────────────────────

interface FlatSpec {
  readonly path: string;
  readonly node: SaftSpecNode;
}

function flatten(node: SaftSpecNode, parentPath: string | null): FlatSpec[] {
  const path = parentPath === null ? node.element : `${parentPath}/${node.element}`;
  const out: FlatSpec[] = [{ path, node }];
  if (node.kind === 'group') for (const c of node.children) out.push(...flatten(c, path));
  if (node.kind === 'wrapper') out.push(...flatten(node.item, path));
  return out;
}

const SPEC = flatten(SAFT_ELEMENT_ORDER, null);
const occursBounds = (o: string): [number, number] => {
  switch (o) {
    case '1': return [1, 1];
    case '0..1': return [0, 1];
    case '0..U': return [0, Infinity];
    case '1..U': return [1, Infinity];
  }
  throw new Error(`unknown occurs ${o}`);
};

describe('the element-order table agrees with XSD v1.0.4 (D-208: never TS property order)', () => {
  it('reads the pinned 1.0.4 XSD', () => {
    expect(XSD_SOURCE).toMatch(/<doc:Number>1\.0\.4<\/doc:Number>/);
    expect(SAFT_ELEMENT_ORDER.element).toBe('auditfile');
  });

  const complexEntries = SPEC.filter(({ node }) => node.kind !== 'leaf');

  it.each(complexEntries.map((e) => [e.path, e] as const))(
    '%s: children are in XSD sequence order, and every mandatory child is modelled',
    (path, { node }) => {
      const xsdSeq = sequenceOf(xsdElementAt(path));
      expect(xsdSeq.length, `${path} has an XSD sequence`).toBeGreaterThan(0);
      const modelled =
        node.kind === 'group' ? node.children.map((c) => c.element) : node.kind === 'wrapper' ? [node.item.element] : [];
      const xsdNames = xsdSeq.map((c) => c.name);
      const indices = modelled.map((name) => xsdNames.indexOf(name));
      expect(indices.every((i) => i >= 0), `${path}: every modelled child exists in the XSD`).toBe(true);
      expect(indices, `${path}: modelled order follows XSD order`).toEqual([...indices].sort((a, b) => a - b));
      expect(new Set(modelled).size).toBe(modelled.length);
      const mandatory = xsdSeq.filter((c) => c.min >= 1).map((c) => c.name);
      for (const name of mandatory) expect(modelled, `${path}: mandatory ${name} is modelled`).toContain(name);
    },
  );

  it.each(SPEC.filter(({ path }) => path !== 'auditfile').map((e) => [e.path, e] as const))(
    '%s: occurrence within XSD bounds, and leaf type equals the XSD type',
    (path, { node }) => {
      const parentPath = path.slice(0, path.lastIndexOf('/'));
      const decl = sequenceOf(xsdElementAt(parentPath)).find((c) => c.name === node.element);
      expect(decl, path).toBeDefined();
      if (decl === undefined) return;
      const [min, max] = occursBounds(node.occurs);
      expect(min, `${path}: min ≥ XSD minOccurs`).toBeGreaterThanOrEqual(decl.min);
      expect(max, `${path}: max ≤ XSD maxOccurs`).toBeLessThanOrEqual(decl.max);
      if (node.kind === 'leaf') expect(node.type, path).toBe(decl.type);
      else expect(decl.type, path).toBe('<complex>');
    },
  );

  it('models exactly the elements types.ts says it models (spot checks on the reordered types)', () => {
    const childrenAt = (p: string): string[] => {
      const hit = SPEC.find((e) => e.path === p)?.node;
      if (hit?.kind === 'group') return hit.children.map((c) => c.element);
      throw new Error(`no group at ${p}`);
    };
    expect(childrenAt('auditfile/company/streetAddress')).toEqual([
      'streetname', 'number', 'building', 'additionalAddressDetails', 'city', 'postalCode', 'region', 'country',
    ]);
    expect(childrenAt('auditfile/company/periods/period')).toEqual([
      'periodNumber', 'periodDesc', 'startDatePeriod', 'startTimePeriod', 'endDatePeriod', 'endTimePeriod',
    ]);
    expect(childrenAt('auditfile/company/employees/employee')).toEqual([
      'empID', 'dateOfEntry', 'timeOfEntry', 'firstName', 'surName', 'employeeRole',
    ]);
    expect(childrenAt('auditfile/company/articles/article')).toEqual(['artID', 'dateOfEntry', 'artGroupID', 'artDesc']);
  });
});

// ── 2. A fully populated document is structurally XSD-valid ─────────────────────────────────────

describe('serializeSaft — a fully populated TEST-ONLY document', () => {
  const xml = serialize(fullDoc());
  const tree = parseXml(xml);
  const root = at(tree.children, 0);

  it('starts with the UTF-8 declaration and uses LF line ends only', () => {
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<auditfile')).toBe(true);
    expect(xml).not.toContain('\r');
    expect(xml.endsWith('\n')).toBe(true);
  });

  it('declares the default namespace exactly as the authority sample does, and nothing else', () => {
    const sampleRoot = at(parseXml(SAMPLE_SOURCE).children, 0);
    expect(root.name).toBe('auditfile');
    expect(root.attrs).toEqual({ xmlns: sampleRoot.attrs.xmlns });
    expect(root.attrs.xmlns).toBe('urn:StandardAuditFile-Taxation-CashRegister:DK');
    expect(tree.children).toHaveLength(1);
  });

  it('passes the structural validator: XSD sequences and simple-type facets, everywhere', () => {
    expect(validateAgainstXsd(root, XSD_ROOT, 'auditfile')).toEqual([]);
  });

  it('the structural validator is not vacuous — it rejects the order the TS types declare', () => {
    // Swap building before country is fine in TS; put `country` before `building` in the XML.
    const swapped = xml.replace(
      /(<country>DK<\/country>)/,
      '$1<building>X</building>',
    );
    expect(validateAgainstXsd(at(parseXml(swapped).children, 0), XSD_ROOT, 'auditfile')).not.toEqual([]);
    const tooLong = xml.replace('<keyVersion>1</keyVersion>', `<keyVersion>${'k'.repeat(51)}</keyVersion>`);
    expect(validateAgainstXsd(at(parseXml(tooLong).children, 0), XSD_ROOT, 'auditfile').join()).toMatch(/maxLength/);
    const badCountry = xml.replace('<country>DK</country>', '<country>XX</country>');
    expect(validateAgainstXsd(at(parseXml(badCountry).children, 0), XSD_ROOT, 'auditfile').join()).toMatch(/enumeration/);
  });

  it('emits every element the order table models (the full document covers the whole table)', () => {
    const emitted = new Set<string>();
    const walk = (n: XmlNode, p: string): void => {
      emitted.add(p);
      for (const c of n.children) walk(c, `${p}/${c.name}`);
    };
    walk(root, 'auditfile');
    expect(SPEC.map((e) => e.path).filter((p) => !emitted.has(p))).toEqual([]);
  });

  it('round-trips: every string value in the document comes back, and nothing else', () => {
    const fromDoc: string[] = [];
    const collect = (v: unknown): void => {
      if (typeof v === 'string') fromDoc.push(v);
      else if (Array.isArray(v)) v.forEach(collect);
      else if (v !== null && typeof v === 'object') Object.values(v).forEach(collect);
    };
    collect(fullDoc());
    const fromXml: string[] = [];
    const leaves = (n: XmlNode): void => {
      if (n.children.length === 0) fromXml.push(n.text);
      else n.children.forEach(leaves);
    };
    leaves(root);
    expect([...fromXml].sort()).toEqual([...fromDoc].sort());
  });

  it('escapes & < > " \' and round-trips them, and keeps a PEM byte-exact', () => {
    expect(xml).toContain('TEST-ONLY Smith &amp; Søn &lt;ApS&gt; &quot;q&quot; &apos;a&apos; &gt; end');
    const company = root.children.find((c) => c.name === 'company');
    expect(company?.children.find((c) => c.name === 'companyName')?.text).toBe(TRICKY);
    expect(xml).toContain(`<certificateData>${PEM}</certificateData>`);
  });

  it('never writes a self-closed or an empty element', () => {
    expect(xml).not.toMatch(/<[A-Za-z][^>]*\/>/);
    expect(xml).not.toMatch(/<([A-Za-z]+)>\s*<\/\1>/);
  });

  it('amounts reach the file in formatAmount form: dot decimal, exactly 2 places', () => {
    expect(xml).toContain('<transAmntIn>125.00</transAmntIn>');
    expect(xml).toContain('<lineAmntIn>0.00</lineAmntIn>');
    expect(xml).toContain('<vatAmnt>25.00</vatAmnt>');
  });

  it('streams through the sink in more than one chunk, and the chunks are the document', () => {
    const chunks: string[] = [];
    serializeSaft(fullDoc(), { write: (c) => chunks.push(c) });
    expect(chunks.length).toBeGreaterThan(10);
    expect(chunks.join('')).toBe(xml);
  });

  it('is deterministic', () => {
    expect(serialize(fullDoc())).toBe(xml);
  });
});

describe('serializeSaft — ctLine/cashTransLineDescr (P3-2, AC-16.31/16.33)', () => {
  const xml = serialize(fullDoc());
  const lines = () => {
    const tx = at(parseXml(xml).children, 0).children
      .find((c) => c.name === 'company')!.children.find((c) => c.name === 'location')!
      .children.find((c) => c.name === 'cashregister')!.children.find((c) => c.name === 'cashtransaction')!;
    return tx.children.filter((c) => c.name === 'ctLine');
  };

  it('is escaped on the wire and round-trips æ ø & " < and CR (as &#13;, J-9)', () => {
    expect(xml).toContain('<cashTransLineDescr>TEST-ONLY Rødgrød &amp; &quot;fløde&quot; &lt;stor&gt;&#13;2 stk</cashTransLineDescr>');
    expect(xml).not.toContain('\r');
    expect(lines()[0]!.children.find((c) => c.name === 'cashTransLineDescr')?.text).toBe('TEST-ONLY Rødgrød & "fløde" <stor>\r2 stk');
  });

  it('sits after amntTp and before vat (XSD: before lineDate); an undefined one is not written', () => {
    const [first, second] = lines();
    const names = first!.children.map((c) => c.name);
    expect(names.slice(names.indexOf('amntTp'), names.indexOf('amntTp') + 3)).toEqual(['amntTp', 'cashTransLineDescr', 'vat']);
    expect(second!.children.map((c) => c.name)).not.toContain('cashTransLineDescr');
  });

  it('AC-16.32: without it, the bytes are the same document minus exactly that one element line', () => {
    const without = serialize(variant((d) => { d.company.locations[0].cashregisters[0].cashtransactions[0].ctLines[0].cashTransLineDescr = undefined; }));
    // The first occurrence is transaction [0]'s line [0], the one cleared above.
    const minusOne = xml.replace(/^ *<cashTransLineDescr>[^\n]*\n/m, '');
    expect(minusOne).not.toBe(xml);
    expect(without).toBe(minusOne);
  });

  it('is String9999: 9999 characters pass, 10000 are LENGTH_EXCEEDED', () => {
    const set = (v: string) => variant((d) => { d.company.locations[0].cashregisters[0].cashtransactions[0].ctLines[0].cashTransLineDescr = v; });
    expect(() => serialize(set('æ'.repeat(9999)))).not.toThrow();
    expectRefusal(() => serialize(set('æ'.repeat(10000))), 'LENGTH_EXCEEDED');
  });
});

describe('serializeSaft — a minimal document (no optionals)', () => {
  const xml = serialize(minimalDoc());

  it('is structurally valid and omits every absent optional', () => {
    expect(validateAgainstXsd(at(parseXml(xml).children, 0), XSD_ROOT, 'auditfile')).toEqual([]);
    for (const tag of ['taxRegIdent', 'building', 'additionalAddressDetails', 'region', 'vatDesc', 'periodNumber',
      'periodDesc', 'employeeRole', 'artGroupID', 'predefinedBasicID', 'name', 'event', 'cashtransaction']) {
      expect(xml, tag).not.toContain(`<${tag}>`);
    }
  });

  it('treats an explicitly undefined optional as absent', () => {
    const doc = variant((d) => { d.company.taxRegIdent = undefined; }, minimalDoc());
    expect(serialize(doc)).toBe(xml);
  });
});

// ── 3. Refusals at the boundary (AC-16.5) ────────────────────────────────────────────────────────

describe('serializeSaft — refusals (AC-16.5)', () => {
  it('EMPTY_ELEMENT: an empty optional string', () => {
    expectRefusal(
      () => serialize(variant((d) => { d.company.streetAddresses[0].building = ''; })),
      'EMPTY_ELEMENT',
      /auditfile\/company\/streetAddress\[0\]\/building/,
    );
  });

  it('EMPTY_ELEMENT: an empty mandatory string', () => {
    expectRefusal(() => serialize(variant((d) => { d.header.softwareCompanyName = ''; })), 'EMPTY_ELEMENT', /softwareCompanyName/);
  });

  it('EMPTY_ELEMENT: a missing mandatory value', () => {
    expectRefusal(() => serialize(variant((d) => { delete d.company.companyName; })), 'EMPTY_ELEMENT', /companyName/);
  });

  it('EMPTY_ELEMENT: an empty 1..U list (would be an empty wrapper)', () => {
    expectRefusal(() => serialize(variant((d) => { d.company.basics = []; })), 'EMPTY_ELEMENT', /basics/);
    expectRefusal(() => serialize(variant((d) => { d.company.locations = []; })), 'EMPTY_ELEMENT', /location/);
  });

  it('LENGTH_EXCEEDED: a 101-character companyName (String100); 100 passes', () => {
    expect(() => serialize(variant((d) => { d.company.companyName = 'x'.repeat(100); }))).not.toThrow();
    expectRefusal(() => serialize(variant((d) => { d.company.companyName = 'x'.repeat(101); })), 'LENGTH_EXCEEDED', /companyName/);
  });

  it('LENGTH_EXCEEDED counts characters, not bytes or UTF-16 units', () => {
    expect(() => serialize(variant((d) => { d.company.companyName = 'æ'.repeat(100); }))).not.toThrow();
    expect(() => serialize(variant((d) => { d.company.companyName = '😀'.repeat(100); }))).not.toThrow();
    expectRefusal(() => serialize(variant((d) => { d.company.companyName = '😀'.repeat(101); })), 'LENGTH_EXCEEDED');
  });

  it('LENGTH_EXCEEDED: a 37-character IdentificationString36, deep in the tree', () => {
    expectRefusal(
      () => serialize(variant((d) => { d.company.locations[0].cashregisters[0].cashtransactions[1].ctLines[0].lineID = 'L'.repeat(37); })),
      'LENGTH_EXCEEDED',
      /location\[0\]\/cashregister\[0\]\/cashtransaction\[1\]\/ctLine\[0\]\/lineID/,
    );
  });

  it('LENGTH_EXCEEDED: an amount over totalDigits 20 (trailing fraction zeros do not count)', () => {
    expect(() => serialize(variant((d) => {
      d.company.locations[0].cashregisters[0].cashtransactions[0].transAmntIn = `${'9'.repeat(19)}.00`;
    }))).not.toThrow();
    expectRefusal(
      () => serialize(variant((d) => { d.company.locations[0].cashregisters[0].cashtransactions[0].transAmntIn = `${'9'.repeat(19)}.99`; })),
      'LENGTH_EXCEEDED',
      /transAmntIn/,
    );
  });

  it('NEGATIVE_AMOUNT / NEGATIVE_QNT / NEGATIVE_VAT_PERC are refused, never emitted', () => {
    const ct = (d: any) => d.company.locations[0].cashregisters[0].cashtransactions[0];
    expectRefusal(() => serialize(variant((d) => { ct(d).transAmntIn = '-125.00'; })), 'NEGATIVE_AMOUNT');
    expectRefusal(() => serialize(variant((d) => { ct(d).payments[0].paidAmnt = '-1.00'; })), 'NEGATIVE_AMOUNT');
    expectRefusal(() => serialize(variant((d) => { ct(d).ctLines[0].qnt = '-1'; })), 'NEGATIVE_QNT');
    expectRefusal(() => serialize(variant((d) => { ct(d).ctLines[0].vat.vatPerc = '-25'; })), 'NEGATIVE_VAT_PERC');
  });

  it('SAFT_COUNTRY_CODES equals the XSD v1.0.4 Countrycode enumeration exactly', () => {
    const xsd = facetsOf('Countrycode').enumeration;
    expect(xsd.length).toBe(252);
    expect([...SAFT_COUNTRY_CODES].sort()).toEqual([...xsd].sort());
  });

  it('a Countrycode outside the XSD enumeration is refused, not written (review F2)', () => {
    expect(() => serialize(variant((d) => { d.company.taxRegistrationCountry = 'ZZ'; }))).toThrow(TypeError);
    expect(() => serialize(variant((d) => { d.company.locations[0].streetAddresses[0].country = 'ZZ'; }))).toThrow(/Countrycode/);
    expect(() => serialize(variant((d) => { d.company.taxRegistrationCountry = 'SE'; }))).not.toThrow();
  });

  it('a null list is refused like a null leaf, never read as empty (review F4)', () => {
    const reg = (d: any) => d.company.locations[0].cashregisters[0];
    expect(() => serialize(variant((d) => { reg(d).events = null; }))).toThrow(TypeError);
    expect(() => serialize(variant((d) => { reg(d).cashtransactions[0].payments = null; }))).toThrow(/payment/);
    expect(() => serialize(variant((d) => { d.company.basics = null; }))).toThrow();
  });

  it('CURRENCY_NOT_DKK_EUR at the boundary', () => {
    expectRefusal(() => serialize(variant((d) => { d.header.curCode = 'SEK'; })), 'CURRENCY_NOT_DKK_EUR');
  });

  it('an amount not in formatAmount form is a contract violation, not silently reformatted', () => {
    const ct = (d: any) => d.company.locations[0].cashregisters[0].cashtransactions[0];
    for (const bad of ['125', '125.0', '125.000', '0125.00', '1,25', '+125.00', ' 125.00']) {
      expect(() => serialize(variant((d) => { ct(d).transAmntIn = bad; })), bad).toThrow(TypeError);
    }
  });

  it('a malformed date, time or flag is a contract violation', () => {
    expect(() => serialize(variant((d) => { d.header.dateCreated = '01-10-2026'; }))).toThrow(TypeError);
    expect(() => serialize(variant((d) => { d.header.timeCreated = '14:30'; }))).toThrow(TypeError);
    expect(() => serialize(variant((d) => {
      d.company.locations[0].cashregisters[0].cashtransactions[0].voidTransaction = 'no';
    }))).toThrow(TypeError);
  });

  it('a character XML 1.0 cannot carry is refused rather than written', () => {
    expect(() => serialize(variant((d) => { d.company.companyName = 'TEST\u0001ONLY'; }))).toThrow(TypeError);
    expect(() => serialize(variant((d) => { d.company.companyName = 'TEST\uD800ONLY'; }))).toThrow(TypeError);
  });

  it('a property the order table does not know is refused, never silently dropped', () => {
    expect(() => serialize(variant((d) => { d.company.headerComment = 'x'; }))).toThrow(/not in the XSD order table/);
  });

  it('a refusal writes NOTHING to the sink (validated before the first chunk)', () => {
    const chunks: string[] = [];
    const doc = variant((d) => { d.company.locations[1].cashregisters[0].registerID = 'R'.repeat(101); });
    expect(() => serializeSaft(doc, { write: (c) => chunks.push(c) })).toThrow(SaftExportError);
    expect(chunks).toEqual([]);
  });
});
