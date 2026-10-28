/**
 * `serializeSaft` — PLAN §4.4, §U-2e. Implemented by U-2e.
 *
 * Writes a `SaftDocument` as SAF-T Cash Register XML (XSD v1.0.4), through an `XmlSink` so the
 * API can stream (R3).
 *
 * - **Element order comes from `SAFT_ELEMENT_ORDER`, an explicit table transcribed from the XSD
 *   — never from TS property order** (D-208: `SaftAddress`, `SaftPeriod`, `SaftEmployeeDetail` and
 *   `SaftArticle` declare their properties in a different order from the XSD sequence).
 *   `tests/export/xml.test.ts` checks the table against the XSD read out of
 *   `tools/authority/saf-t.zip`: order, occurrence bounds, leaf types, every mandatory child.
 * - Absent optionals are omitted; an empty value is refused (`EMPTY_ELEMENT`), never written as
 *   `<x/>` (every XSD string type has `minLength 1`; v2.0 O-2, D-198).
 * - Every value is checked against its XSD length facet (`LENGTH_EXCEEDED`), counted in
 *   characters (code points), as XSD counts them; decimal `totalDigits` likewise.
 * - Amounts (`Amount2decimals`) must already be in `formatAmount` form (dot decimal, exactly two
 *   places, no sign — v2.0 O-3). The serializer re-derives each through `formatAmount` and refuses
 *   a mismatch rather than reformatting, because `transAmntIn`/`transAmntEx` are SIGNED bytes: a
 *   silent reformat would break the signature. A leading `-` is `NEGATIVE_AMOUNT` (`NEGATIVE_QNT`,
 *   `NEGATIVE_VAT_PERC` for `qnt`, `vatPerc`).
 * - A value not in its XSD lexical form (a malformed date, a non-canonical amount, a character
 *   XML 1.0 cannot carry) is the assembler breaking the `SaftDocument` contract, not a data
 *   refusal: it throws `TypeError`. A property the order table does not know is refused the same
 *   way, so nothing the assembler sets is ever silently dropped.
 * - **Validate first, then write.** The whole document is checked before the first chunk reaches
 *   the sink, so a refusal never leaves a half-written file behind.
 *
 * Output: UTF-8, `<?xml version="1.0" encoding="UTF-8"?>`, LF line ends, two-space indentation,
 * the default namespace on the root exactly as the authority sample declares it.
 *
 * AC-16.7: no Code-list value of the `1xxxx` shape may appear in this file.
 */
import { formatAmount } from '../format/canonical';
import { SaftExportError, type SaftDocument, type SaftRefusalRule } from './types';

// src/export/xml.ts — streaming-capable (R3); string sink is the only implementation now
export interface XmlSink { write(chunk: string): void }

export const SAFT_NAMESPACE = 'urn:StandardAuditFile-Taxation-CashRegister:DK';

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// The element-order table
// ─────────────────────────────────────────────────────────────────────────────────────────────────

/** The XSD simple types the writer emits — the `type` attribute exactly as the XSD spells it. */
export type SaftLeafType =
  | 'IdentificationString36'
  | 'String9' | 'String20' | 'String50' | 'String100' | 'String999' | 'String9999'
  | 'Countrycode' | 'Currencycode' | 'Debitcredittype' | 'Flag'
  | 'Amount2decimals' | 'Amount6decimals' | 'Decimal8' | 'Nonnegativeinteger3'
  | 'xsd:date' | 'xsd:time' | 'xsd:string';

/** How often the writer emits an element. Never looser than the XSD (the test checks). */
export type SaftOccurs = '1' | '0..1' | '0..U' | '1..U';

export interface SaftLeafSpec {
  readonly kind: 'leaf';
  readonly element: string;
  /** The `SaftDocument` property holding the value. */
  readonly prop: string;
  readonly occurs: '1' | '0..1';
  readonly type: SaftLeafType;
  /** The refusal for a leading `-`, where the element's meaning names one (AC-16.5). */
  readonly negative?: SaftRefusalRule;
}

export interface SaftGroupSpec {
  readonly kind: 'group';
  readonly element: string;
  /** The property holding the object (`1`/`0..1`) or the array (`0..U`/`1..U`). */
  readonly prop: string;
  readonly occurs: SaftOccurs;
  readonly children: readonly SaftSpecNode[];
}

/** An element emitted exactly once around a non-empty list held in one property. */
export interface SaftWrapperSpec {
  readonly kind: 'wrapper';
  readonly element: string;
  readonly prop: string;
  readonly occurs: '1';
  readonly item: SaftGroupSpec;
}

export type SaftSpecNode = SaftLeafSpec | SaftGroupSpec | SaftWrapperSpec;

const leaf = (
  element: string,
  type: SaftLeafType,
  occurs: '1' | '0..1' = '1',
  negative?: SaftRefusalRule,
): SaftLeafSpec => ({ kind: 'leaf', element, prop: element, occurs, type, ...(negative ? { negative } : {}) });
const opt = (element: string, type: SaftLeafType, negative?: SaftRefusalRule): SaftLeafSpec =>
  leaf(element, type, '0..1', negative);
const group = (
  element: string,
  prop: string,
  occurs: SaftOccurs,
  children: readonly SaftSpecNode[],
): SaftGroupSpec => ({ kind: 'group', element, prop, occurs, children });
const wrapper = (element: string, item: SaftGroupSpec): SaftWrapperSpec =>
  ({ kind: 'wrapper', element, prop: element, occurs: '1', item });

/** company/streetAddress and location/streetAddress — XSD:97-110, XSD:322-335. */
const STREET_ADDRESS: readonly SaftSpecNode[] = [
  leaf('streetname', 'String100'),
  leaf('number', 'String20'),
  opt('building', 'String20'),
  opt('additionalAddressDetails', 'String100'),
  leaf('city', 'String50'),
  leaf('postalCode', 'String20'),
  opt('region', 'String50'),
  leaf('country', 'Countrycode'),
];

/** cashtransaction/ctLine — XSD:872-1002, modelled children only. */
const CT_LINE = group('ctLine', 'ctLines', '0..U', [
  leaf('nr', 'IdentificationString36'),
  leaf('lineID', 'IdentificationString36'),
  leaf('lineType', 'IdentificationString36'),
  // XSD:883-888: artGroupID comes BEFORE artID (D-336) — the one place the XSD order is not the field order.
  opt('artGroupID', 'IdentificationString36'),
  opt('artID', 'IdentificationString36'),
  opt('qnt', 'Amount6decimals', 'NEGATIVE_QNT'),
  leaf('lineAmntIn', 'Amount2decimals'),
  leaf('lineAmntEx', 'Amount2decimals'),
  leaf('amntTp', 'Debitcredittype'),
  // XSD:898: ppu follows amntTp and precedes costPrice … cashTransLineDescr (none of which is modelled).
  opt('ppu', 'Amount6decimals'),
  // XSD:919, after lineAmntInAccID and before lineDate (neither modelled), so before vat (A10, J-44).
  opt('cashTransLineDescr', 'String9999'),
  // ctLine/vat — XSD:926-948. vatCode is always emitted (stricter than XSD; AC-16.6, D-208).
  group('vat', 'vat', '0..1', [
    leaf('vatCode', 'String20'),
    opt('vatPerc', 'Decimal8', 'NEGATIVE_VAT_PERC'),
    leaf('vatAmnt', 'Amount2decimals'),
    opt('vatAmntTp', 'Debitcredittype'),
    opt('vatBasAmnt', 'Amount2decimals'),
    opt('accID', 'IdentificationString36'),
  ]),
]);

/** cashregister/cashtransaction — XSD:840-1130, modelled children only. */
const CASH_TRANSACTION = group('cashtransaction', 'cashtransactions', '0..U', [
  leaf('nr', 'IdentificationString36'),
  leaf('transID', 'IdentificationString36'),
  leaf('transType', 'IdentificationString36'),
  leaf('transAmntIn', 'Amount2decimals'),
  leaf('transAmntEx', 'Amount2decimals'),
  leaf('amntTp', 'Debitcredittype'),
  leaf('empID', 'IdentificationString36'),
  leaf('transDate', 'xsd:date'),
  leaf('transTime', 'xsd:time'),
  CT_LINE,
  // cashtransaction/payment — XSD:1089-1114.
  group('payment', 'payments', '0..U', [
    leaf('paymentType', 'IdentificationString36'),
    leaf('paidAmnt', 'Amount2decimals'),
    leaf('empID', 'IdentificationString36'),
    opt('curCode', 'Currencycode'),
    opt('exchRt', 'Amount6decimals'),
    opt('paymentRefID', 'String999'),
  ]),
  leaf('signature', 'String999'),
  leaf('keyVersion', 'String50'),
  leaf('certificateData', 'xsd:string'),
  leaf('voidTransaction', 'Flag'),
  leaf('trainingID', 'Flag'),
]);

/**
 * The whole tree, in XSD v1.0.4 sequence order. Elements types.ts deliberately does not model
 * (headerComment, regDesc, eventReport, …) are absent here too; the XSD makes each optional.
 */
export const SAFT_ELEMENT_ORDER: SaftGroupSpec = group('auditfile', '', '1', [
  // header — XSD:32-89
  group('header', 'header', '1', [
    leaf('fiscalYear', 'String9'),
    leaf('startDate', 'xsd:date'),
    leaf('endDate', 'xsd:date'),
    leaf('curCode', 'Currencycode'),
    leaf('dateCreated', 'xsd:date'),
    leaf('timeCreated', 'xsd:time'),
    leaf('softwareDesc', 'String100'),
    leaf('softwareVersion', 'String20'),
    leaf('softwareCompanyName', 'String100'),
    leaf('auditfileVersion', 'IdentificationString36'),
  ]),
  // company — XSD:90-1140
  group('company', 'company', '1', [
    leaf('companyIdent', 'IdentificationString36'),
    leaf('companyName', 'String100'),
    leaf('taxRegistrationCountry', 'Countrycode'),
    opt('taxRegIdent', 'String50'),
    group('streetAddress', 'streetAddresses', '1..U', STREET_ADDRESS),
    wrapper('vatCodeDetails', group('vatCodeDetail', '', '1..U', [
      leaf('vatCode', 'String20'),
      leaf('dateOfEntry', 'xsd:date'),
      opt('vatDesc', 'String100'),
      leaf('standardVatCode', 'String9'),
    ])),
    wrapper('periods', group('period', '', '1..U', [
      opt('periodNumber', 'Nonnegativeinteger3'),
      opt('periodDesc', 'String50'),
      leaf('startDatePeriod', 'xsd:date'),
      leaf('startTimePeriod', 'xsd:time'),
      leaf('endDatePeriod', 'xsd:date'),
      leaf('endTimePeriod', 'xsd:time'),
    ])),
    wrapper('employees', group('employee', '', '1..U', [
      leaf('empID', 'IdentificationString36'),
      leaf('dateOfEntry', 'xsd:date'),
      leaf('timeOfEntry', 'xsd:time'),
      leaf('firstName', 'String50'),
      leaf('surName', 'String100'),
      group('employeeRole', 'employeeRoles', '0..U', [
        leaf('roleType', 'String50'),
        opt('roleTypeDesc', 'String100'),
      ]),
    ])),
    wrapper('articles', group('article', '', '1..U', [
      leaf('artID', 'IdentificationString36'),
      leaf('dateOfEntry', 'xsd:date'),
      opt('artGroupID', 'IdentificationString36'),
      leaf('artDesc', 'String999'),
    ])),
    wrapper('basics', group('basic', '', '1..U', [
      leaf('basicType', 'String9'),
      leaf('basicID', 'IdentificationString36'),
      opt('predefinedBasicID', 'String9'),
      leaf('basicDesc', 'String999'),
    ])),
    // location — XSD:319-1136
    group('location', 'locations', '1..U', [
      opt('name', 'String100'),
      group('streetAddress', 'streetAddresses', '1..U', STREET_ADDRESS),
      // cashregister — XSD:338-1133
      group('cashregister', 'cashregisters', '1..U', [
        leaf('registerID', 'String100'),
        // event — XSD:343-839 (eventText, eventReport not modelled)
        group('event', 'events', '0..U', [
          leaf('eventID', 'IdentificationString36'),
          leaf('eventType', 'IdentificationString36'),
          opt('transID', 'IdentificationString36'),
          leaf('empID', 'IdentificationString36'),
          leaf('eventDate', 'xsd:date'),
          leaf('eventTime', 'xsd:time'),
        ]),
        CASH_TRANSACTION,
      ]),
    ]),
  ]),
]);

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Lexical checks
// ─────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * XSD v1.0.4 `Countrycode` enumeration, transcribed (252 values). A value outside it is
 * schema-invalid, so it is refused here rather than written (review F2).
 * `tests/export/xml.test.ts` asserts this list equals the XSD enumeration exactly.
 */
export const SAFT_COUNTRY_CODES: ReadonlySet<string> = new Set([
  'AD', 'AE', 'AF', 'AG', 'AI', 'AL', 'AM', 'AN', 'AO', 'AQ', 'AR', 'AS', 'AT', 'AU', 'AW', 'AX',
  'AZ', 'BA', 'BB', 'BD', 'BE', 'BF', 'BG', 'BH', 'BI', 'BJ', 'BL', 'BM', 'BN', 'BO', 'BQ', 'BR',
  'BS', 'BT', 'BV', 'BW', 'BY', 'BZ', 'CA', 'CC', 'CD', 'CF', 'CG', 'CH', 'CI', 'CK', 'CL', 'CM',
  'CN', 'CO', 'CR', 'CS', 'CU', 'CV', 'CW', 'CX', 'CY', 'CZ', 'DE', 'DJ', 'DK', 'DM', 'DO', 'DZ',
  'EC', 'EE', 'EG', 'EH', 'ER', 'ES', 'ET', 'FI', 'FJ', 'FK', 'FM', 'FO', 'FR', 'GA', 'GB', 'GD',
  'GE', 'GF', 'GG', 'GH', 'GI', 'GL', 'GM', 'GN', 'GP', 'GQ', 'GR', 'GS', 'GT', 'GU', 'GW', 'GY',
  'HK', 'HM', 'HN', 'HR', 'HT', 'HU', 'ID', 'IE', 'IL', 'IM', 'IN', 'IO', 'IQ', 'IR', 'IS', 'IT',
  'JE', 'JM', 'JO', 'JP', 'KE', 'KG', 'KH', 'KI', 'KM', 'KN', 'KP', 'KR', 'KW', 'KY', 'KZ', 'LA',
  'LB', 'LC', 'LI', 'LK', 'LR', 'LS', 'LT', 'LU', 'LV', 'LY', 'MA', 'MC', 'MD', 'ME', 'MF', 'MG',
  'MH', 'MK', 'ML', 'MM', 'MN', 'MO', 'MP', 'MQ', 'MR', 'MS', 'MT', 'MU', 'MV', 'MW', 'MX', 'MY',
  'MZ', 'NA', 'NC', 'NE', 'NF', 'NG', 'NI', 'NL', 'NO', 'NP', 'NR', 'NU', 'NZ', 'OM', 'PA', 'PE',
  'PF', 'PG', 'PH', 'PK', 'PL', 'PM', 'PN', 'PR', 'PS', 'PT', 'PW', 'PY', 'QA', 'RE', 'RO', 'RS',
  'RU', 'RW', 'SA', 'SB', 'SC', 'SD', 'SE', 'SG', 'SH', 'SI', 'SJ', 'SK', 'SL', 'SM', 'SN', 'SO',
  'SR', 'SS', 'ST', 'SV', 'SX', 'SY', 'SZ', 'TC', 'TD', 'TF', 'TG', 'TH', 'TJ', 'TK', 'TL', 'TM',
  'TN', 'TO', 'TR', 'TT', 'TV', 'TW', 'TZ', 'UA', 'UG', 'UK', 'UM', 'US', 'UY', 'UZ', 'VA', 'VC',
  'VE', 'VG', 'VI', 'VN', 'VU', 'WF', 'WS', 'YE', 'YT', 'ZA', 'ZM', 'ZW',
]);

/** XSD `maxLength` per string type (all have `minLength 1`). */
const MAX_LENGTH: Partial<Record<SaftLeafType, number>> = {
  IdentificationString36: 36,
  String9: 9,
  String20: 20,
  String50: 50,
  String100: 100,
  String999: 999,
  String9999: 9999,
};

/** XSD `totalDigits` / `fractionDigits` per decimal type. */
const DECIMAL: Partial<Record<SaftLeafType, { readonly total: number; readonly fraction: number }>> = {
  Amount2decimals: { total: 20, fraction: 2 },
  Amount6decimals: { total: 20, fraction: 6 },
  Decimal8: { total: 8, fraction: 3 },
  Nonnegativeinteger3: { total: 3, fraction: 0 },
};

/** Characters XML 1.0 cannot carry at all (§2.2 `Char`), including lone surrogates. */
const NOT_XML_CHAR = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{010000}-\u{10FFFF}]/u;

function codePointLength(s: string): number {
  let n = 0;
  for (const _ of s) n += 1;
  return n;
}

function malformed(path: string, type: SaftLeafType, value: string): TypeError {
  return new TypeError(
    `serializeSaft: ${path} = ${JSON.stringify(value)} is not in ${type} lexical form ` +
      '(the SaftDocument contract requires every value already in its XSD form).',
  );
}

/** Significant digits as XSD `totalDigits` counts them. */
function significantDigits(intPart: string, fracPart: string): number {
  return intPart.replace(/^0+/, '').length + fracPart.replace(/0+$/, '').length;
}

function isCalendarDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number) as [number, number, number];
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d && y > 0;
}

/** Checks one leaf value and returns the text to write. */
function checkLeaf(spec: SaftLeafSpec, value: unknown, path: string): string {
  if (value === undefined || value === null || value === '') {
    throw new SaftExportError(
      'EMPTY_ELEMENT',
      path,
      `${path} is empty; an empty element is schema-invalid (minLength 1) and is never written.`,
    );
  }
  if (typeof value !== 'string') {
    throw new TypeError(`serializeSaft: ${path} must be a string, got ${typeof value}.`);
  }
  if (NOT_XML_CHAR.test(value)) {
    throw new TypeError(`serializeSaft: ${path} holds a character XML 1.0 cannot represent.`);
  }
  const { type } = spec;

  const max = MAX_LENGTH[type];
  if (max !== undefined) {
    const n = codePointLength(value);
    if (n > max) {
      throw new SaftExportError('LENGTH_EXCEEDED', path, `${path} is ${n} characters; ${type} allows ${max}.`);
    }
    return value;
  }

  const decimal = DECIMAL[type];
  if (decimal !== undefined) {
    if (/^-\d+(\.\d+)?$/.test(value)) {
      throw new SaftExportError(
        spec.negative ?? 'NEGATIVE_AMOUNT',
        path,
        `${path} is negative (${value}); amounts are magnitudes and the sign is carried by amntTp (P-D7).`,
      );
    }
    const shape = decimal.fraction === 0 ? /^(\d+)()$/ : new RegExp(`^(\\d+)(?:\\.(\\d{1,${decimal.fraction}}))?$`);
    const m = shape.exec(value);
    if (m === null) throw malformed(path, type, value);
    const intPart = m[1] ?? '';
    const fracPart = m[2] ?? '';
    if (type === 'Amount2decimals') {
      // Exactly formatAmount's output: digits, a dot, two digits, no leading zeros.
      if (fracPart.length !== 2 || formatAmount(BigInt(intPart + fracPart)) !== value) {
        throw malformed(path, type, value);
      }
    }
    if (significantDigits(intPart, fracPart) > decimal.total) {
      throw new SaftExportError(
        'LENGTH_EXCEEDED',
        path,
        `${path} = ${value} has more than ${decimal.total} digits (${type} totalDigits).`,
      );
    }
    return value;
  }

  switch (type) {
    case 'Currencycode':
      if (value !== 'DKK' && value !== 'EUR') {
        throw new SaftExportError(
          'CURRENCY_NOT_DKK_EUR',
          path,
          `${path} is ${JSON.stringify(value)}; XSD v1.0.4 Currencycode allows DKK and EUR only.`,
        );
      }
      return value;
    case 'Countrycode':
      if (codePointLength(value) > 2) {
        throw new SaftExportError('LENGTH_EXCEEDED', path, `${path} is longer than Countrycode's length 2.`);
      }
      if (!SAFT_COUNTRY_CODES.has(value)) throw malformed(path, type, value);
      return value;
    case 'Debitcredittype':
      if (value !== 'C' && value !== 'D') throw malformed(path, type, value);
      return value;
    case 'Flag':
      if (value !== 'true' && value !== 'false') throw malformed(path, type, value);
      return value;
    case 'xsd:date':
      if (!isCalendarDate(value)) throw malformed(path, type, value);
      return value;
    case 'xsd:time':
      if (!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(value)) throw malformed(path, type, value);
      return value;
    case 'xsd:string':
      return value;
    default:
      throw new TypeError(`serializeSaft: ${path}: no lexical rule for ${type}.`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// The walk — run twice: once to validate (no output), once to write
// ─────────────────────────────────────────────────────────────────────────────────────────────────

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
  '\r': '&#13;', // a raw CR would be normalised to LF by any parser; keep the value byte-exact
};
const escapeXml = (s: string): string => s.replace(/[&<>"'\r]/g, (c) => ESCAPES[c] ?? c);

type Emit = ((chunk: string) => void) | null;

const indent = (depth: number): string => '  '.repeat(depth);

function emptyList(path: string): SaftExportError {
  return new SaftExportError(
    'EMPTY_ELEMENT',
    path,
    `${path} needs at least one entry (XSD 1..U); an empty element is never written.`,
  );
}

function isRecord(v: unknown): v is Readonly<Record<string, unknown>> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function walkGroupContent(spec: SaftGroupSpec, value: unknown, path: string, depth: number, emit: Emit): void {
  if (!isRecord(value)) throw new TypeError(`serializeSaft: ${path} must be an object.`);
  const known = new Set(spec.children.map((c) => c.prop));
  for (const [key, v] of Object.entries(value)) {
    if (v !== undefined && !known.has(key)) {
      throw new TypeError(
        `serializeSaft: ${path}.${key} is not in the XSD order table; refusing to drop it silently.`,
      );
    }
  }
  for (const child of spec.children) walkNode(child, value[child.prop], path, depth, emit);
}

function walkElement(spec: SaftGroupSpec, value: unknown, path: string, depth: number, emit: Emit): void {
  emit?.(`${indent(depth)}<${spec.element}>\n`);
  walkGroupContent(spec, value, path, depth + 1, emit);
  emit?.(`${indent(depth)}</${spec.element}>\n`);
}

function walkNode(spec: SaftSpecNode, value: unknown, parent: string, depth: number, emit: Emit): void {
  const path = `${parent}/${spec.element}`;
  switch (spec.kind) {
    case 'leaf': {
      if (value === undefined && spec.occurs === '0..1') return;
      const text = checkLeaf(spec, value, path);
      emit?.(`${indent(depth)}<${spec.element}>${escapeXml(text)}</${spec.element}>\n`);
      return;
    }
    case 'group': {
      if (spec.occurs === '1' || spec.occurs === '0..1') {
        if (value === undefined) {
          if (spec.occurs === '0..1') return;
          throw new SaftExportError('EMPTY_ELEMENT', path, `${path} is missing; it is mandatory.`);
        }
        walkElement(spec, value, path, depth, emit);
        return;
      }
      if (value === null) throw new TypeError(`serializeSaft: ${path} is null; a list is an array or absent.`);
      const list = value ?? [];
      if (!Array.isArray(list)) throw new TypeError(`serializeSaft: ${path} must be an array.`);
      if (list.length === 0 && spec.occurs === '1..U') throw emptyList(path);
      list.forEach((item: unknown, i) => walkElement(spec, item, `${path}[${i}]`, depth, emit));
      return;
    }
    case 'wrapper': {
      if (!Array.isArray(value)) {
        if (value === undefined) throw emptyList(path);
        throw new TypeError(`serializeSaft: ${path} must be an array.`);
      }
      if (value.length === 0) throw emptyList(path);
      emit?.(`${indent(depth)}<${spec.element}>\n`);
      const itemPath = `${path}/${spec.item.element}`;
      value.forEach((item: unknown, i) => walkElement(spec.item, item, `${itemPath}[${i}]`, depth + 1, emit));
      emit?.(`${indent(depth)}</${spec.element}>\n`);
      return;
    }
  }
}

function walkDocument(doc: SaftDocument, emit: Emit): void {
  const root = SAFT_ELEMENT_ORDER;
  emit?.('<?xml version="1.0" encoding="UTF-8"?>\n');
  emit?.(`<${root.element} xmlns="${SAFT_NAMESPACE}">\n`);
  walkGroupContent(root, doc, root.element, 1, emit);
  emit?.(`</${root.element}>\n`);
}

export function serializeSaft(doc: SaftDocument, sink: XmlSink): void {
  walkDocument(doc, null); // throws before anything is written
  walkDocument(doc, (chunk) => sink.write(chunk));
}
