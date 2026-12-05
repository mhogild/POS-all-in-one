/**
 * U-2c — the assembler (`.planning/saft-export/PLAN.md` §U-2c, §4.4; AC-16.4…AC-16.6).
 *
 * Pure: hand-built `SaftSourceSnapshot` objects plus the TEST-ONLY master-data fixture. No DB.
 * One test per gap code and one per refusal rule the assembler owns. `EMPTY_ELEMENT` for a string
 * value and `LENGTH_EXCEEDED` are the serializer's (U-2e) and are not tested here.
 */
import { describe, expect, it } from 'vitest';
import type { AmountType, CanonicalTransactionFields, ConsecutiveNumber, TransId } from '../../src/contract/types';
import { assembleSaft } from '../../src/export/assemble';
import { PENDING_ADVISOR_MAPPING, type SaftCodeMapping } from '../../src/export/mapping-defaults';
import {
  SaftExportError,
  type SaftBasicType,
  type SaftDocument,
  type SaftExportRequest,
  type SaftGap,
  type SaftGapCode,
  type SaftMasterData,
  type SaftRefusalRule,
  type SaftSourceEvent,
  type SaftSourceLine,
  type SaftSourcePayment,
  type SaftSourceRegister,
  type SaftSourceSnapshot,
  type SaftSourceTransaction,
} from '../../src/export/types';
import { serializeSaft } from '../../src/export/xml';
import { canonicalMessage } from '../../src/format/canonical';
import { buildTestOnlyMasterData, TEST_ONLY_MASTER_DATA } from './fixtures/TEST-ONLY-master-data';
import { ID } from '../core/finalise-fixture';

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Hand-built snapshot. Keys follow the TEST-ONLY fixture: location ID.location, empID 1002,
// artID COFFEE, lineType 'article', paymentType '101', minted vatCode VAT2500.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

const CVR = '12345678';
const REGISTER_A = '123.45678-A';
const REGISTER_B = '123.45678-B';
const REG_UUID_A = ID.register;
const REG_UUID_B = ID.registerB;
const LOCATION_EMPTY = '018f7b00-0004-7000-8000-0000000000ff';
/** A tender's stored predefined code. Data, not a code constant: it is what the row carries. */
const PAYMENT_PREDEFINED_FROM_ROW = '12001';

const REQ: SaftExportRequest = {
  companyId: ID.company,
  fromDate: '2026-06-01',
  toDate: '2026-06-30',
  createdAt: new Date('2026-07-01T10:00:00.000Z'), // 12:00:00 CEST
};

function line(over: Partial<SaftSourceLine> = {}): SaftSourceLine {
  return {
    nr: '1',
    lineId: 'L1',
    lineType: 'article',
    artId: 'COFFEE',
    qnt: '1.000000',
    lineAmntInMinor: 5000n,
    lineAmntExMinor: 4000n,
    amntTp: 'C',
    taxRule: { schemaVersion: 1, label: 'Moms 25%', rateBasisPoints: '2500' },
    description: null,
    ...over,
  };
}

function payment(over: Partial<SaftSourcePayment> = {}): SaftSourcePayment {
  return {
    nr: '1',
    paymentType: '101',
    saftPredefinedBasicId: PAYMENT_PREDEFINED_FROM_ROW,
    amountMinor: 5000n,
    empId: '1002',
    curCode: null,
    exchRt: null,
    digitalPaymentRef: null,
    ...over,
  };
}

function signedFields(
  t: Omit<SaftSourceTransaction, 'signedMessage'>, registerId: string, companyIdent: string,
): CanonicalTransactionFields {
  return {
    previousSignature: t.previousSignature,
    nr: t.nr as ConsecutiveNumber,
    transId: t.transId as TransId,
    transType: t.transType,
    transDate: t.transDate,
    transTime: t.transTime,
    empId: t.empId,
    transAmntIn: t.transAmntInMinor,
    transAmntEx: t.transAmntExMinor,
    registerId,
    companyIdent,
  };
}

interface TxSpec extends Partial<Omit<SaftSourceTransaction, 'signedMessage'>> {
  readonly signedMessage?: string;
}

/** A transaction whose `signedMessage` is the canonical message of its own fields. */
function tx(nr: string, registerId: string, previousSignature: string, over: TxSpec = {}): SaftSourceTransaction {
  const base: Omit<SaftSourceTransaction, 'signedMessage'> = {
    id: `tx-${nr}`,
    eventId: `ev-fin-${nr}`,
    nr,
    transId: `T-${nr}`,
    transType: 'SALE',
    transDate: '2026-06-15',
    transTime: '10:00:00',
    empId: '1002',
    transAmntInMinor: 5000n,
    transAmntExMinor: 4000n,
    currency: 'DKK',
    amntTp: 'C' as AmountType,
    voidTransaction: false,
    trainingId: false,
    signature: `SIG-${nr}`,
    previousSignature,
    keyVersion: 'dev-1',
    certificatePem: '-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----',
    lines: [line()],
    payments: [payment()],
  };
  const merged = { ...base, ...over };
  const signedMessage =
    over.signedMessage ??
    canonicalMessage(signedFields(merged, registerId, CVR));
  return { ...merged, signedMessage };
}

function event(over: Partial<SaftSourceEvent> = {}): SaftSourceEvent {
  return {
    eventId: 'ev-fin-1',
    eventType: 'sale.finalised',
    saftEventType: 'sale.finalised',
    cashRegisterId: REG_UUID_A,
    empId: '1002',
    occurredAt: new Date('2026-06-15T08:00:00.000Z'),
    transId: 'T-1',
    ...over,
  };
}

function registerA(txs?: readonly SaftSourceTransaction[]): SaftSourceRegister {
  return {
    id: REG_UUID_A,
    locationId: ID.location,
    registerId: REGISTER_A,
    transactions: txs ?? [tx('1', REGISTER_A, '0'), tx('3', REGISTER_A, 'SIG-1')],
  };
}

function registerB(txs?: readonly SaftSourceTransaction[]): SaftSourceRegister {
  return {
    id: REG_UUID_B,
    locationId: ID.location,
    registerId: REGISTER_B,
    transactions: txs ?? [tx('2', REGISTER_B, '0'), tx('4', REGISTER_B, 'SIG-2')],
  };
}

function snapshot(over: Partial<SaftSourceSnapshot> = {}): SaftSourceSnapshot {
  return {
    company: { id: ID.company, cvr: CVR, name: 'TEST-ONLY Café ApS' },
    locations: [
      { id: ID.location, name: 'TEST-ONLY Nørrebro' },
      // A location with no register: XSD cashregister is 1..U, so it must not be emitted (D-208).
      { id: LOCATION_EMPTY, name: 'TEST-ONLY empty location' },
    ],
    registers: [registerA(), registerB()],
    employees: [{ empId: '1002' }, { empId: '7777' }],
    events: [
      event(),
      event({ eventId: 'ev-start-1', eventType: 'sale.started', saftEventType: 'sale.started', transId: null }),
      event({ eventId: 'ev-fin-2', cashRegisterId: REG_UUID_B, transId: 'T-2' }),
    ],
    // First use BEFORE the window: dateOfEntry is over all history (D-199).
    vatFirstUse: [{ rateBasisPoints: '2500', vatCode: null, firstUseDate: '2026-02-03' }],
    ...over,
  };
}

/** TEST-ONLY master data plus an employee the file never references (D-196). */
const MASTER: SaftMasterData = {
  ...TEST_ONLY_MASTER_DATA,
  employees: new Map([
    ...(TEST_ONLY_MASTER_DATA.employees ?? new Map()),
    [
      '7777',
      { empID: '7777', firstName: 'TEST-ONLY', surName: 'Unreferenced TEST-ONLY', dateOfEntry: '2026-01-01', timeOfEntry: '08:00:00' },
    ],
  ]),
};

function assemble(
  snap: SaftSourceSnapshot = snapshot(),
  master: SaftMasterData = MASTER,
  mapping: SaftCodeMapping = PENDING_ADVISOR_MAPPING,
): ReturnType<typeof assembleSaft> {
  return assembleSaft(snap, master, mapping, REQ);
}

function doc(snap?: SaftSourceSnapshot, master?: SaftMasterData, mapping?: SaftCodeMapping): SaftDocument {
  const r = assemble(snap, master, mapping);
  if (r.kind !== 'document') throw new Error(`expected a document, got gaps: ${JSON.stringify(r.gaps, null, 2)}`);
  return r.doc;
}

function gaps(snap?: SaftSourceSnapshot, master?: SaftMasterData, mapping?: SaftCodeMapping): readonly SaftGap[] {
  const r = assemble(snap, master, mapping);
  if (r.kind !== 'gaps') throw new Error('expected gaps, got a document');
  return r.gaps;
}

function gapsOf(code: SaftGapCode, all: readonly SaftGap[]): readonly SaftGap[] {
  return all.filter((g) => g.code === code);
}

function refusal(call: () => unknown): SaftExportError {
  try {
    call();
  } catch (e) {
    if (e instanceof SaftExportError) return e;
    throw e;
  }
  throw new Error('expected a SaftExportError, nothing was thrown');
}

function expectRefusal(rule: SaftRefusalRule, call: () => unknown, subject?: RegExp): void {
  const e = refusal(call);
  expect(e.rule).toBe(rule);
  if (subject !== undefined) expect(e.subject).toMatch(subject);
}

function withMaster(over: Partial<SaftMasterData>): SaftMasterData {
  return { ...MASTER, ...over };
}

/** Production composition today: only the software identity, and no company name (AC-16.4 shape). */
const PRODUCTION_LIKE: SaftMasterData = {
  software: { softwareDesc: 'TEST-ONLY desc', softwareVersion: '0.0.0' },
};

const POINTER_CODE = /^1[0-4]\d{3}$/;

// ─────────────────────────────────────────────────────────────────────────────────────────────────

describe('assembleSaft — a complete snapshot with TEST-ONLY master data', () => {
  it('returns a document', () => {
    expect(assemble().kind).toBe('document');
  });

  it('header: fiscal year from master data, currency from the window, created-at in Copenhagen time', () => {
    const h = doc().header;
    expect(h).toEqual({
      fiscalYear: '2026',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      curCode: 'DKK',
      dateCreated: '2026-07-01',
      timeCreated: '12:00:00',
      softwareDesc: 'TEST-ONLY POS software description',
      softwareVersion: '0.0.0-test-only',
      softwareCompanyName: 'TEST-ONLY Fixture ApS',
      auditfileVersion: '1.0.4',
    });
  });

  it('company identity comes from the snapshot, not the fixture', () => {
    const c = doc().company;
    expect(c.companyIdent).toBe(CVR);
    expect(c.companyName).toBe('TEST-ONLY Café ApS');
    expect(c.taxRegistrationCountry).toBe('DK');
  });

  it('drops a location that has no register (XSD cashregister 1..U, D-208)', () => {
    const locs = doc().company.locations;
    expect(locs).toHaveLength(1);
    expect(locs[0].name).toBe('TEST-ONLY Nørrebro');
    expect(locs[0].cashregisters.map((r) => r.registerID)).toEqual([REGISTER_A, REGISTER_B]);
  });

  it('emits a register with no activity in the window (it is a real register)', () => {
    const idle: SaftSourceRegister = { id: 'reg-idle', locationId: ID.location, registerId: 'IDLE-1', transactions: [] };
    const d = doc(snapshot({ registers: [registerA(), registerB(), idle] }));
    const regs = d.company.locations[0].cashregisters;
    expect(regs.map((r) => r.registerID)).toEqual([REGISTER_A, REGISTER_B, 'IDLE-1']);
    expect(regs[2]).toEqual({ registerID: 'IDLE-1', events: [], cashtransactions: [] });
  });

  it('keeps transactions in chain order per register and the signed fields byte-identical', () => {
    const regs = doc().company.locations[0].cashregisters;
    expect(regs[0].cashtransactions.map((t) => t.nr)).toEqual(['1', '3']);
    expect(regs[1]!.cashtransactions.map((t) => t.nr)).toEqual(['2', '4']);
    const t = regs[0].cashtransactions[0]!;
    expect(t).toMatchObject({
      transID: 'T-1',
      transType: 'SALE',
      transAmntIn: '50.00',
      transAmntEx: '40.00',
      amntTp: 'C',
      empID: '1002',
      transDate: '2026-06-15',
      transTime: '10:00:00',
      signature: 'SIG-1',
      keyVersion: 'dev-1',
      voidTransaction: 'false',
      trainingID: 'false',
    });
    expect(t.certificateData).toContain('BEGIN CERTIFICATE');
  });

  it('ctLine: amounts formatted, VAT derived, vatCode minted VAT<bp> and pointing at vatCodeDetail (D-199)', () => {
    const t = doc().company.locations[0].cashregisters[0].cashtransactions[0]!;
    expect(t.ctLines).toEqual([
      {
        nr: '1',
        lineID: 'L1',
        lineType: 'article',
        artID: 'COFFEE',
        qnt: '1.000000',
        lineAmntIn: '50.00',
        lineAmntEx: '40.00',
        amntTp: 'C',
        vat: { vatCode: 'VAT2500', vatPerc: '25.00', vatAmnt: '10.00', vatAmntTp: 'C', vatBasAmnt: '40.00' },
      },
    ]);
    expect(t.payments).toEqual([{ paymentType: '101', paidAmnt: '50.00', empID: '1002' }]);
  });

  it('vatCodeDetail: one row per code, dateOfEntry is first use over all history, standardVatCode 1 for 2500 bp (never 25)', () => {
    const v = doc().company.vatCodeDetails;
    expect(v).toEqual([
      { vatCode: 'VAT2500', dateOfEntry: '2026-02-03', vatDesc: 'TEST-ONLY VAT VAT2500', standardVatCode: '1' },
    ]);
    expect(v[0].standardVatCode).not.toBe('25');
  });

  it("standardVatCode is '0' for a 0 bp rate", () => {
    const zero = line({ taxRule: { schemaVersion: 1, label: 'Momsfri', rateBasisPoints: '0' }, lineAmntExMinor: 5000n });
    const snap = snapshot({
      registers: [registerA([tx('1', REGISTER_A, '0', { lines: [zero] })])],
      events: [event()],
      vatFirstUse: [{ rateBasisPoints: '0', vatCode: null, firstUseDate: '2026-05-01' }],
    });
    const v = doc(snap).company.vatCodeDetails;
    expect(v).toEqual([{ vatCode: 'VAT0', dateOfEntry: '2026-05-01', standardVatCode: '0' }]);
  });

  it('an explicit vatCode on the rule is used in both places', () => {
    const explicit = line({ taxRule: { schemaVersion: 1, label: 'Moms 25%', rateBasisPoints: '2500', vatCode: 'S25' } });
    const snap = snapshot({
      registers: [registerA([tx('1', REGISTER_A, '0', { lines: [explicit] })])],
      events: [event()],
      vatFirstUse: [{ rateBasisPoints: '2500', vatCode: 'S25', firstUseDate: '2026-04-04' }],
    });
    const d = doc(snap);
    expect(d.company.vatCodeDetails.map((v) => [v.vatCode, v.dateOfEntry])).toEqual([['S25', '2026-04-04']]);
    expect(d.company.locations[0].cashregisters[0].cashtransactions[0]?.ctLines[0]?.vat?.vatCode).toBe('S25');
  });

  it('basics: one row per distinct pointer value per type, predefined only on 11/12/13, from the mapping or the row', () => {
    const b = doc().company.basics;
    expect(b).toEqual([
      { basicType: '05', basicID: 'article', basicDesc: 'TEST-ONLY line type article' },
      { basicType: '11', basicID: 'SALE', predefinedBasicID: PENDING_ADVISOR_MAPPING.transType['SALE']?.predefinedBasicID, basicDesc: 'Sale' },
      { basicType: '12', basicID: '101', predefinedBasicID: PAYMENT_PREDEFINED_FROM_ROW, basicDesc: 'TEST-ONLY payment type 101' },
      { basicType: '13', basicID: 'sale.finalised', predefinedBasicID: PENDING_ADVISOR_MAPPING.eventType['sale.finalised']?.predefinedBasicID, basicDesc: 'Sale finalised' },
      { basicType: '13', basicID: 'sale.started', predefinedBasicID: PENDING_ADVISOR_MAPPING.eventType['sale.started']?.predefinedBasicID, basicDesc: 'Sale started' },
    ]);
  });

  it('item 5 U-A2a (AUTH-DESIGN §5): the four audit event types export complete, each with its own basics row; the two 13999 types get two DISTINCT rows', () => {
    const audit = [
      ['ev-in', 'staff.signed_in'],
      ['ev-out', 'staff.signed_out'],
      ['ev-approve', 'authority.approved'],
      ['ev-account', 'staff.account_changed'],
    ] as const;
    const snap = snapshot({
      events: [
        ...snapshot().events,
        ...audit.map(([eventId, type]) => event({ eventId, eventType: type, saftEventType: type, transId: null })),
      ],
    });
    const d = doc(snap); // a document, not gaps: every new type is mapped and needs no transID or eventReport
    const rows13 = d.company.basics.filter((b) => b.basicType === '13');
    const byId = new Map(rows13.map((b) => [b.basicID, b]));
    expect(byId.get('staff.signed_in')).toEqual({ basicType: '13', basicID: 'staff.signed_in', predefinedBasicID: '13003', basicDesc: 'Employee signed in' });
    expect(byId.get('staff.signed_out')).toEqual({ basicType: '13', basicID: 'staff.signed_out', predefinedBasicID: '13004', basicDesc: 'Employee signed out' });
    expect(byId.get('authority.approved')).toEqual({ basicType: '13', basicID: 'authority.approved', predefinedBasicID: '13999', basicDesc: 'Manager approval' });
    expect(byId.get('staff.account_changed')).toEqual({ basicType: '13', basicID: 'staff.account_changed', predefinedBasicID: '13999', basicDesc: 'Staff account changed' });
    // basicID is unique across ALL types (v1.0.9 resolves by basicID alone), and the pointer is never the code.
    const allIds = d.company.basics.map((b) => b.basicID);
    expect(new Set(allIds).size).toBe(allIds.length);
    for (const [, type] of audit) expect(type).not.toMatch(/^1[0-9]{4}$/);
    // Each event's eventType element holds its own pointer, which resolves to exactly one basics row.
    const exported = d.company.locations.flatMap((l) => l.cashregisters.flatMap((r) => r.events)).map((e) => e.eventType);
    for (const [, type] of audit) {
      expect(exported).toContain(type);
      expect(rows13.filter((b) => b.basicID === type)).toHaveLength(1);
    }
  });

  it('AC-16.6: pointer elements never hold a Code-list value, and each resolves in the same document', () => {
    const d = doc();
    const basicIds = new Set(d.company.basics.map((b) => b.basicID));
    const vatCodes = new Set(d.company.vatCodeDetails.map((v) => v.vatCode));
    const pointers: string[] = [];
    for (const loc of d.company.locations) {
      for (const reg of loc.cashregisters) {
        for (const e of reg.events) pointers.push(e.eventType);
        for (const t of reg.cashtransactions) {
          pointers.push(t.transType);
          for (const p of t.payments) pointers.push(p.paymentType);
          for (const l of t.ctLines) {
            pointers.push(l.lineType);
            expect(l.vat?.vatCode).toBeDefined();
            expect(l.vat?.vatCode).not.toMatch(POINTER_CODE);
            expect(vatCodes.has(l.vat?.vatCode ?? '')).toBe(true);
          }
        }
      }
    }
    expect(pointers.length).toBeGreaterThan(5);
    for (const p of pointers) {
      expect(p).not.toMatch(POINTER_CODE);
      expect(basicIds.has(p), p).toBe(true);
    }
  });

  it('events: placed under their own register, rendered in Copenhagen time, transID from the reverse join', () => {
    const regs = doc().company.locations[0].cashregisters;
    expect(regs[0].events).toEqual([
      { eventID: 'ev-fin-1', eventType: 'sale.finalised', transID: 'T-1', empID: '1002', eventDate: '2026-06-15', eventTime: '10:00:00' },
      { eventID: 'ev-start-1', eventType: 'sale.started', empID: '1002', eventDate: '2026-06-15', eventTime: '10:00:00' },
    ]);
    expect(regs[1]!.events.map((e) => e.eventID)).toEqual(['ev-fin-2']);
  });

  it("events keep the reader's order, never re-sorted by occurredAt (J-5; review F2)", () => {
    const snap = snapshot({
      events: [
        event({ eventId: 'ev-fin-1', occurredAt: new Date('2026-06-15T09:00:00.000Z') }),
        // Earlier timestamp, later in the reader's order (e.g. after a clock adjustment).
        event({ eventId: 'ev-start-1', eventType: 'sale.started', saftEventType: 'sale.started', transId: null, occurredAt: new Date('2026-06-15T07:00:00.000Z') }),
      ],
    });
    const regs = doc(snap).company.locations[0].cashregisters;
    expect(regs[0].events.map((e) => [e.eventID, e.eventTime])).toEqual([
      ['ev-fin-1', '11:00:00'],
      ['ev-start-1', '09:00:00'],
    ]);
  });

  it('employees: only those referenced by the file (D-196); articles: only referenced', () => {
    const c = doc().company;
    expect(c.employees.map((e) => e.empID)).toEqual(['1002']);
    expect(c.articles.map((a) => a.artID)).toEqual(['COFFEE']);
    expect(c.periods).toEqual(TEST_ONLY_MASTER_DATA.periods);
  });

  it('carries training and void flags, and a payment currency/exchange rate/ref when stored', () => {
    const p = payment({ curCode: 'EUR', exchRt: '7.460000', digitalPaymentRef: 'REF-1' });
    const snap = snapshot({
      registers: [registerA([tx('1', REGISTER_A, '0', { trainingId: true, voidTransaction: true, payments: [p] })])],
      events: [event()],
    });
    const t = doc(snap).company.locations[0].cashregisters[0].cashtransactions[0]!;
    expect(t.trainingID).toBe('true');
    expect(t.voidTransaction).toBe('true');
    expect(t.payments[0]).toEqual({ paymentType: '101', paidAmnt: '50.00', empID: '1002', curCode: 'EUR', exchRt: '7.460000', paymentRefID: 'REF-1' });
  });

  it('basicType is a closed union of Code-list values (U-1 verify F2)', () => {
    const allowed: readonly SaftBasicType[] = ['05', '11', '12', '13'];
    // @ts-expect-error — '10' is not a basicType the writer emits; the union must reject it.
    const outside: SaftBasicType = '10';
    // @ts-expect-error — an arbitrary string cannot be a basicType either.
    const free: SaftBasicType = 'lineType' as string;
    expect([outside, free]).toHaveLength(2);
    for (const b of doc().company.basics) expect(allowed).toContain(b.basicType);
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Gaps — one test per code. Missing master data is a named gap, never a default.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

describe('assembleSaft — ctLine/cashTransLineDescr (P3-2, J-44)', () => {
  const TRICKY = 'TEST-ONLY Rødgrød & "fløde" <stor>';
  const ctLine = (description: string | null) => {
    const t = tx('1', REGISTER_A, '0', { lines: [line({ description })] });
    return doc(snapshot({ registers: [registerA([t])], events: [event()] }))
      .company.locations[0].cashregisters[0].cashtransactions[0]!.ctLines[0]!;
  };

  it('AC-16.31: a stored description is emitted verbatim, unescaped in the document (the serializer escapes)', () => {
    expect(ctLine(TRICKY).cashTransLineDescr).toBe(TRICKY);
    expect(ctLine('Uden TEST-ONLY Løg').cashTransLineDescr).toBe('Uden TEST-ONLY Løg');
  });

  it('AC-16.32: NULL omits the element; no fallback to artDesc, artID or lineID', () => {
    const l = ctLine(null);
    expect(l.cashTransLineDescr).toBeUndefined();
    expect(l.artID).toBe('COFFEE');
    expect(l.lineID).toBe('L1');
  });

  it('AC-16.34: the description is in no signed field; the signed self-check passes either way', () => {
    const fields = (description: string | null): CanonicalTransactionFields => {
      const { signedMessage: _s, ...rest } = tx('1', REGISTER_A, '0', { lines: [line({ description })] });
      return signedFields(rest, REGISTER_A, CVR);
    };
    expect(canonicalMessage(fields(TRICKY))).toBe(canonicalMessage(fields(null)));
    expect(Object.values(fields(TRICKY)).map(String).join('|')).not.toContain('Rødgrød');
    // The stored signed_message (made without any description) still reproduces with one present.
    const t = tx('1', REGISTER_A, '0');
    const withDescr = { ...t, lines: [line({ description: TRICKY })] };
    expect(assemble(snapshot({ registers: [registerA([withDescr])], events: [event()] })).kind).toBe('document');
  });
});

describe('assembleSaft — gaps (D-192: missing is a gap, never a default)', () => {
  it('F-4: company address and tax registration country', () => {
    const g = gapsOf('F-4', gaps(undefined, withMaster({ company: undefined })));
    expect(g).toEqual([
      { code: 'F-4', element: 'auditfile/company/streetAddress', subject: `company ${CVR}`, owner: 'saft-schema' },
      { code: 'F-4', element: 'auditfile/company/taxRegistrationCountry', subject: `company ${CVR}`, owner: 'saft-schema' },
    ]);
  });

  // S-U-A (J-22 / D-303): the country gap and the address gap fire independently.
  it('F-4: addresses but no country → the country gap only', () => {
    const company = { streetAddresses: TEST_ONLY_MASTER_DATA.company!.streetAddresses };
    expect(gapsOf('F-4', gaps(undefined, withMaster({ company })))).toEqual([
      { code: 'F-4', element: 'auditfile/company/taxRegistrationCountry', subject: `company ${CVR}`, owner: 'saft-schema' },
    ]);
  });

  it('F-4: a country but no address → the address gap only', () => {
    const company = { taxRegistrationCountry: 'DK', streetAddresses: [] };
    expect(gapsOf('F-4', gaps(undefined, withMaster({ company })))).toEqual([
      { code: 'F-4', element: 'auditfile/company/streetAddress', subject: `company ${CVR}`, owner: 'saft-schema' },
    ]);
  });

  it('F-4: a company present with neither → both gaps', () => {
    expect(gapsOf('F-4', gaps(undefined, withMaster({ company: { streetAddresses: [] } })))).toEqual([
      { code: 'F-4', element: 'auditfile/company/streetAddress', subject: `company ${CVR}`, owner: 'saft-schema' },
      { code: 'F-4', element: 'auditfile/company/taxRegistrationCountry', subject: `company ${CVR}`, owner: 'saft-schema' },
    ]);
  });

  it('F-5: location address, only for locations that are emitted', () => {
    const g = gapsOf('F-5', gaps(undefined, withMaster({ locationAddresses: undefined })));
    expect(g).toEqual([
      { code: 'F-5', element: 'auditfile/company/location/streetAddress', subject: `location ${ID.location}`, owner: 'saft-schema' },
    ]);
  });

  it('F-6: referenced employee without master detail; the PII-free snapshot never fills it', () => {
    const g = gapsOf('F-6', gaps(undefined, withMaster({ employees: undefined })));
    expect(g).toEqual([
      { code: 'F-6', element: 'auditfile/company/employees/employee', subject: 'empID 1002', owner: 'item-5' },
    ]);
  });

  it('F-7: event without an operator and no systemEmpId (S5-3)', () => {
    const snap = snapshot({ events: [event(), event({ eventId: 'ev-x', saftEventType: 'sale.started', transId: null, empId: null })] });
    expect(gapsOf('F-7', gaps(snap))).toEqual([
      { code: 'F-7', element: 'auditfile/company/location/cashregister/event/empID', subject: 'event ev-x', owner: 'advisor' },
    ]);
  });

  it('F-7 is closed by a mapping systemEmpId, which is then a referenced employee', () => {
    const snap = snapshot({
      employees: [{ empId: '1002' }, { empId: 'SYS' }],
      events: [event(), event({ eventId: 'ev-x', saftEventType: 'sale.started', transId: null, empId: null })],
    });
    const mapping: SaftCodeMapping = { ...PENDING_ADVISOR_MAPPING, systemEmpId: 'SYS' };
    const master = buildTestOnlyMasterData({
      locationIds: [ID.location], empIds: ['1002', 'SYS'], artIds: ['COFFEE'], lineTypes: ['article'], paymentTypes: ['101'], vatCodes: ['VAT2500'],
    });
    const d = doc(snap, master, mapping);
    expect(d.company.employees.map((e) => e.empID)).toEqual(['1002', 'SYS']);
  });

  it('CAT: referenced article without master detail', () => {
    const g = gapsOf('CAT', gaps(undefined, withMaster({ articles: undefined })));
    expect(g).toEqual([
      { code: 'CAT', element: 'auditfile/company/articles/article', subject: 'artID COFFEE', owner: 'catalogue' },
    ]);
  });

  it('CAT: a line without artID (mandatory-if-available for the mapped sale codes)', () => {
    const snap = snapshot({ registers: [registerA([tx('1', REGISTER_A, '0', { lines: [line({ artId: null })] })])], events: [event()] });
    expect(gapsOf('CAT', gaps(snap))).toEqual([
      { code: 'CAT', element: 'auditfile/company/location/cashregister/cashtransaction/ctLine/artID', subject: 'transaction nr 1 line nr 1', owner: 'catalogue' },
    ]);
  });

  it('FISCAL_YEAR: never derived from the request window (D-197)', () => {
    expect(gapsOf('FISCAL_YEAR', gaps(undefined, withMaster({ fiscalYear: undefined })))).toEqual([
      { code: 'FISCAL_YEAR', element: 'auditfile/header/fiscalYear', subject: `company ${CVR}`, owner: 'saft-schema' },
    ]);
  });

  it('PERIODS: no periods at all', () => {
    expect(gapsOf('PERIODS', gaps(undefined, withMaster({ periods: undefined })))).toEqual([
      { code: 'PERIODS', element: 'auditfile/company/periods/period', subject: `company ${CVR}`, owner: 'saft-schema' },
    ]);
  });

  it('PERIODS: an exported date that no period covers', () => {
    const periods = [{ startDatePeriod: '2026-06-01', startTimePeriod: '00:00:00', endDatePeriod: '2026-06-15', endTimePeriod: '09:59:59' }];
    const g = gapsOf('PERIODS', gaps(undefined, withMaster({ periods })));
    expect(g.map((x) => x.subject)).toEqual([
      'event ev-fin-1',
      'event ev-fin-2',
      'event ev-start-1',
      'transaction nr 1',
      'transaction nr 2',
      'transaction nr 3',
      'transaction nr 4',
    ]);
    expect(new Set(g.map((x) => x.element))).toEqual(new Set(['auditfile/company/periods/period']));
  });

  it('SOFTWARE_COMPANY_NAME: the human\'s fact, never invented (D-195)', () => {
    const master = withMaster({ software: { softwareDesc: 'TEST-ONLY', softwareVersion: '0.0.0' } });
    expect(gapsOf('SOFTWARE_COMPANY_NAME', gaps(undefined, master))).toEqual([
      { code: 'SOFTWARE_COMPANY_NAME', element: 'auditfile/header/softwareCompanyName', subject: `company ${CVR}`, owner: 'human' },
    ]);
  });

  it('BASIC_DESC: a pointer neither saft_basic nor the D-413 mapping vocabulary knows is still a gap', () => {
    // `article` resolves from the mapping (D-413) even with no master basicDesc; TEST-ONLY `101` is
    // outside the till's vocabulary, so only it stays gapped.
    const g = gapsOf('BASIC_DESC', gaps(undefined, withMaster({ basicDesc: undefined })));
    expect(g).toEqual([
      { code: 'BASIC_DESC', element: 'auditfile/company/basics/basic/basicDesc', subject: 'paymentType 101', owner: 'saft-schema' },
    ]);
  });

  it('D-413: the built-in payment/line vocabulary gets its basics rows from the mapping when saft_basic is empty — no BASIC_DESC', () => {
    const snap = snapshot({
      registers: [registerA([tx('1', REGISTER_A, '0', {
        payments: [
          payment({ paymentType: 'CASH', saftPredefinedBasicId: null }),
          payment({ nr: '2', paymentType: 'CARD_MANUAL', saftPredefinedBasicId: null }),
          payment({ nr: '3', paymentType: 'CASH_ROUNDING', saftPredefinedBasicId: null }),
        ],
      })])],
      events: [event()],
    });
    const all = gaps(snap, withMaster({ basicDesc: undefined }));
    expect(gapsOf('BASIC_DESC', all)).toEqual([]);
    // The 12xxx code is still the advisor's: NULL saft_predefined_basic_id keeps gap PAYMENT_PREDEFINED.
    expect(gapsOf('PAYMENT_PREDEFINED', all).map((g) => g.subject).sort()).toEqual([
      'paymentType CARD_MANUAL', 'paymentType CASH', 'paymentType CASH_ROUNDING',
    ]);
  });

  it('D-413: the basics rows carry the mapping basicDesc; an operator saft_basic row still wins when present', () => {
    const snap = snapshot({
      registers: [registerA([tx('1', REGISTER_A, '0', {
        payments: [payment({ paymentType: 'CASH', saftPredefinedBasicId: PAYMENT_PREDEFINED_FROM_ROW })],
      })])],
      events: [event()],
    });
    const byId = new Map(doc(snap, withMaster({ basicDesc: undefined })).company.basics.map((b) => [b.basicID, b]));
    expect(byId.get('CASH')).toEqual({
      basicType: '12', basicID: 'CASH', predefinedBasicID: PAYMENT_PREDEFINED_FROM_ROW,
      basicDesc: PENDING_ADVISOR_MAPPING.paymentType['CASH']?.basicDesc,
    });
    expect(byId.get('article')).toEqual({
      basicType: '05', basicID: 'article', basicDesc: PENDING_ADVISOR_MAPPING.lineType['article']?.basicDesc,
    });
    const overridden = new Map(doc(snap, withMaster({
      basicDesc: {
        lineType: new Map([['article', 'TEST-ONLY operator line type']]),
        paymentType: new Map([['CASH', 'TEST-ONLY operator payment type']]),
      },
    })).company.basics.map((b) => [b.basicID, b]));
    expect(overridden.get('CASH')?.basicDesc).toBe('TEST-ONLY operator payment type');
    expect(overridden.get('article')?.basicDesc).toBe('TEST-ONLY operator line type');
  });

  it('PAYMENT_PREDEFINED: a tender row with no saft_predefined_basic_id', () => {
    const p = payment({ saftPredefinedBasicId: null });
    const snap = snapshot({ registers: [registerA([tx('1', REGISTER_A, '0', { payments: [p] })])], events: [event()] });
    expect(gapsOf('PAYMENT_PREDEFINED', gaps(snap))).toEqual([
      // Owner 'advisor' since S-U-A (J-24 / D-304): an S5-1-family reading, not a schema gap.
      { code: 'PAYMENT_PREDEFINED', element: 'auditfile/company/basics/basic/predefinedBasicID', subject: 'paymentType 101', owner: 'advisor' },
    ]);
  });

  it('S5_MAPPING: a transType or eventType the mapping has no row for', () => {
    const mapping: SaftCodeMapping = {
      ...PENDING_ADVISOR_MAPPING,
      transType: {},
      eventType: { 'sale.finalised': PENDING_ADVISOR_MAPPING.eventType['sale.finalised']! },
    };
    expect(gapsOf('S5_MAPPING', gaps(undefined, undefined, mapping))).toEqual([
      { code: 'S5_MAPPING', element: 'auditfile/company/basics/basic/predefinedBasicID', subject: 'eventType sale.started', owner: 'advisor' },
      { code: 'S5_MAPPING', element: 'auditfile/company/basics/basic/predefinedBasicID', subject: 'transType SALE', owner: 'advisor' },
    ]);
  });

  it('D-1281 / O-20: a stored journal saft_predefined_basic_id wins over the pendingAdvisor mapping on the basicType 11 row', () => {
    const snap = snapshot({
      registers: [
        registerA([tx('1', REGISTER_A, '0', { saftPredefinedBasicId: '11009' })]),
        registerB([tx('2', REGISTER_B, '0', { saftPredefinedBasicId: '11009' })]),
      ],
      events: [event()],
    });
    const row = doc(snap).company.basics.find((b) => b.basicType === '11');
    expect(row).toEqual({ basicType: '11', basicID: 'SALE', predefinedBasicID: '11009', basicDesc: 'Sale' });
  });

  it('D-1281: a NULL column falls back to the mapping code — production today, every write site stores NULL (O-20)', () => {
    const row = doc().company.basics.find((b) => b.basicType === '11');
    expect(row?.predefinedBasicID).toBe(PENDING_ADVISOR_MAPPING.transType['SALE']?.predefinedBasicID);
  });

  it('D-1281: a stored code with no mapping row fails closed as S5_MAPPING on basicDesc (saft_basic holds 05/12 only, J-23) — never an invented description', () => {
    const snap = snapshot({
      registers: [
        registerA([tx('1', REGISTER_A, '0', { transType: 'MYSTERY', saftPredefinedBasicId: '11001' })]),
        registerB([tx('2', REGISTER_B, '0', { transType: 'MYSTERY', saftPredefinedBasicId: '11001' })]),
      ],
      events: [event()],
    });
    expect(gapsOf('S5_MAPPING', gaps(snap))).toEqual([
      { code: 'S5_MAPPING', element: 'auditfile/company/basics/basic/basicDesc', subject: 'transType MYSTERY', owner: 'advisor' },
    ]);
  });

  it('D-1281: two stored codes for one transType in one file is BASIC_ID_COLLISION (one basic row carries one code)', () => {
    const snap = snapshot({
      registers: [
        registerA([tx('1', REGISTER_A, '0', { saftPredefinedBasicId: '11001' })]),
        registerB([tx('2', REGISTER_B, '0', { saftPredefinedBasicId: '11009' })]),
      ],
      events: [event()],
    });
    expectRefusal('BASIC_ID_COLLISION', () => assemble(snap));
  });

  it('S5_MAPPING: a hand-built snapshot event with a NULL saftEventType has no pointer to map (unreachable from a DB past S-U-6; guard kept, J-37)', () => {
    const snap = snapshot({ events: [event(), event({ eventId: 'ev-null', saftEventType: null, transId: null })] });
    expect(gapsOf('S5_MAPPING', gaps(snap))).toEqual([
      { code: 'S5_MAPPING', element: 'auditfile/company/location/cashregister/event/eventType', subject: 'event ev-null', owner: 'saft-schema' },
    ]);
  });

  it('NO_REGISTER: an event with a NULL register is a gap, never attached to an arbitrary register (D-201)', () => {
    const snap = snapshot({ events: [event(), event({ eventId: 'ev-floating', saftEventType: 'sale.started', transId: null, cashRegisterId: null })] });
    const r = assemble(snap);
    expect(r.kind).toBe('gaps');
    expect(gapsOf('NO_REGISTER', r.kind === 'gaps' ? r.gaps : [])).toEqual([
      { code: 'NO_REGISTER', element: 'auditfile/company/location/cashregister/event', subject: 'event ev-floating', owner: 'advisor' },
    ]);
  });

  it('TRANS_ID_REQUIRED: a mapping that sends a transaction-less event to a transID-requiring code', () => {
    const requiring = PENDING_ADVISOR_MAPPING.eventType['sale.finalised']!; // in TRANS_ID_REQUIRED_EVENT_CODES
    const mapping: SaftCodeMapping = {
      ...PENDING_ADVISOR_MAPPING,
      eventType: { ...PENDING_ADVISOR_MAPPING.eventType, 'void.recorded': { ...requiring, basicDesc: 'Void recorded' } },
    };
    const snap = snapshot({ events: [event(), event({ eventId: 'ev-void', eventType: 'void.recorded', saftEventType: 'void.recorded', transId: null })] });
    expect(gapsOf('TRANS_ID_REQUIRED', gaps(snap, undefined, mapping))).toEqual([
      { code: 'TRANS_ID_REQUIRED', element: 'auditfile/company/location/cashregister/event/transID', subject: 'event ev-void', owner: 'advisor' },
    ]);
  });

  it('ITEM-7: a report event (eventReport is item 7\'s)', () => {
    const snap = snapshot({ events: [event(), event({ eventId: 'ev-z', eventType: 'report.z_generated', saftEventType: 'report.z_generated', transId: null })] });
    expect(gapsOf('ITEM-7', gaps(snap))).toEqual([
      { code: 'ITEM-7', element: 'auditfile/company/location/cashregister/event/eventReport', subject: 'event ev-z', owner: 'item-7' },
    ]);
  });

  it('collects ALL gaps before returning, sorted by (code, element, subject), with no document', () => {
    const snap = snapshot({
      events: [...snapshot().events, event({ eventId: 'ev-floating', saftEventType: 'sale.started', transId: null, cashRegisterId: null, empId: null })],
    });
    const r = assemble(snap, PRODUCTION_LIKE);
    expect(r.kind).toBe('gaps');
    expect('doc' in r).toBe(false);
    const all = r.kind === 'gaps' ? r.gaps : [];
    expect([...new Set(all.map((g) => g.code))].sort()).toEqual(
      ['BASIC_DESC', 'CAT', 'F-4', 'F-5', 'F-6', 'F-7', 'FISCAL_YEAR', 'NO_REGISTER', 'PERIODS', 'SOFTWARE_COMPANY_NAME'].sort(),
    );
    const sorted = [...all].sort((a, b) =>
      a.code !== b.code ? (a.code < b.code ? -1 : 1) : a.element !== b.element ? (a.element < b.element ? -1 : 1) : a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : 0,
    );
    expect(all).toEqual(sorted);
    // No duplicates.
    expect(new Set(all.map((g) => `${g.code}|${g.element}|${g.subject}`)).size).toBe(all.length);
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Refusals — data present but wrong (AC-16.5). One test per rule the assembler owns.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

describe('assembleSaft — refusals (AC-16.5)', () => {
  const one = (t: SaftSourceTransaction): SaftSourceSnapshot => snapshot({ registers: [registerA([t])], events: [event()] });

  it('NEGATIVE_AMOUNT: transaction amount', () => {
    expectRefusal('NEGATIVE_AMOUNT', () => assemble(one(tx('1', REGISTER_A, '0', { transAmntInMinor: -5000n, signedMessage: 'x' }))), /transaction nr 1/);
  });

  it('NEGATIVE_AMOUNT: line amount, and a line whose ex exceeds in (negative VAT)', () => {
    expectRefusal('NEGATIVE_AMOUNT', () => assemble(one(tx('1', REGISTER_A, '0', { lines: [line({ lineAmntExMinor: -1n })] }))), /line nr 1/);
    expectRefusal('NEGATIVE_AMOUNT', () => assemble(one(tx('1', REGISTER_A, '0', { lines: [line({ lineAmntExMinor: 6000n })] }))), /line nr 1/);
  });

  it('NEGATIVE_AMOUNT: payment amount', () => {
    expectRefusal('NEGATIVE_AMOUNT', () => assemble(one(tx('1', REGISTER_A, '0', { payments: [payment({ amountMinor: -1n })] }))), /payment nr 1/);
  });

  it('NEGATIVE_VAT_PERC', () => {
    const neg = line({ taxRule: { schemaVersion: 1, label: 'x', rateBasisPoints: '-2500' } });
    expectRefusal('NEGATIVE_VAT_PERC', () => assemble(one(tx('1', REGISTER_A, '0', { lines: [neg] }))));
  });

  it('NEGATIVE_QNT', () => {
    expectRefusal('NEGATIVE_QNT', () => assemble(one(tx('1', REGISTER_A, '0', { lines: [line({ qnt: '-1.000000' })] }))));
  });

  it('CURRENCY_NOT_DKK_EUR: transaction currency and payment currency', () => {
    expectRefusal('CURRENCY_NOT_DKK_EUR', () => assemble(one(tx('1', REGISTER_A, '0', { currency: 'USD' }))));
    expectRefusal('CURRENCY_NOT_DKK_EUR', () => assemble(one(tx('1', REGISTER_A, '0', { payments: [payment({ curCode: 'SEK' })] }))));
  });

  it('MIXED_CURRENCY: one DKK sale plus one EUR sale (D-201)', () => {
    const snap = snapshot({ registers: [registerA([tx('1', REGISTER_A, '0'), tx('3', REGISTER_A, 'SIG-1', { currency: 'EUR' })]), registerB()] });
    expectRefusal('MIXED_CURRENCY', () => assemble(snap), new RegExp(`company ${CVR}`));
  });

  it('BASIC_ID_COLLISION: a lineType equal to a paymentType value (v1.0.9 ignores basicType)', () => {
    const l = line({ lineType: '101' });
    expectRefusal('BASIC_ID_COLLISION', () => assemble(one(tx('1', REGISTER_A, '0', { lines: [l] }))), /101/);
  });

  it('BASIC_ID_COLLISION: one paymentType stored with two different predefined codes', () => {
    const t = tx('1', REGISTER_A, '0', { payments: [payment(), payment({ nr: '2', saftPredefinedBasicId: '12002', amountMinor: 0n })] });
    expectRefusal('BASIC_ID_COLLISION', () => assemble(one(t)), /101/);
  });

  it('VAT_CODE_AMBIGUOUS: one vatCode used for two rates', () => {
    const a = line({ taxRule: { schemaVersion: 1, label: 'a', rateBasisPoints: '2500', vatCode: 'S' } });
    const b = line({ nr: '2', lineId: 'L2', taxRule: { schemaVersion: 1, label: 'b', rateBasisPoints: '0', vatCode: 'S' }, lineAmntExMinor: 5000n });
    const t = tx('1', REGISTER_A, '0', { lines: [a, b], transAmntInMinor: 10000n, transAmntExMinor: 9000n, payments: [payment({ amountMinor: 10000n })] });
    expectRefusal('VAT_CODE_AMBIGUOUS', () => assemble(one(t)), /S/);
  });

  it('DANGLING_POINTER: an event on a register the company does not have', () => {
    const snap = snapshot({ events: [event({ cashRegisterId: 'no-such-register' })] });
    expectRefusal('DANGLING_POINTER', () => assemble(snap), /no-such-register/);
  });

  it('DANGLING_POINTER: a register on a location the company does not have', () => {
    const snap = snapshot({ registers: [{ ...registerA(), locationId: 'no-such-location' }], events: [event()] });
    expectRefusal('DANGLING_POINTER', () => assemble(snap), /no-such-location/);
  });

  it('DANGLING_POINTER: an empID with no employee row', () => {
    const snap = snapshot({ employees: [{ empId: '7777' }] });
    expectRefusal('DANGLING_POINTER', () => assemble(snap), /1002/);
  });

  it('DANGLING_POINTER: a VAT key used in the window with no first-use row', () => {
    expectRefusal('DANGLING_POINTER', () => assemble(snapshot({ vatFirstUse: [] })), /VAT2500/);
  });

  it('SIGNED_MESSAGE_MISMATCH: the emitted signed fields do not reproduce signed_message', () => {
    const t = tx('1', REGISTER_A, '0', { signedMessage: 'tampered' });
    expectRefusal('SIGNED_MESSAGE_MISMATCH', () => assemble(one(t)), /transaction nr 1/);
  });

  it('SIGNED_MESSAGE_MISMATCH: a stored field the canonical form rejects', () => {
    const t = tx('1', REGISTER_A, '0', { signedMessage: 'x' });
    expectRefusal('SIGNED_MESSAGE_MISMATCH', () => assemble(one({ ...t, empId: ' 1002' })), /transaction nr 1/);
  });

  it('SIGNED_MESSAGE_MISMATCH: the register ID is part of the signed string', () => {
    const snap = snapshot({ registers: [{ ...registerA(), registerId: 'OTHER' }, registerB()] });
    expectRefusal('SIGNED_MESSAGE_MISMATCH', () => assemble(snap));
  });

  it('UNKNOWN_STANDARD_VAT_RATE: 1250 bp has no Code-list §3 value', () => {
    const l = line({ taxRule: { schemaVersion: 1, label: 'x', rateBasisPoints: '1250' }, lineAmntExMinor: 4444n });
    const snap = snapshot({
      registers: [registerA([tx('1', REGISTER_A, '0', { lines: [l] })])],
      events: [event()],
      vatFirstUse: [{ rateBasisPoints: '1250', vatCode: null, firstUseDate: '2026-01-01' }],
    });
    expectRefusal('UNKNOWN_STANDARD_VAT_RATE', () => assemble(snap), /1250/);
  });

  it('EMPTY_ELEMENT: a window with no transactions cannot fill header/curCode or the 1..U lists', () => {
    const snap = snapshot({ registers: [{ ...registerA(), transactions: [] }], events: [] });
    expectRefusal('EMPTY_ELEMENT', () => assemble(snap));
  });

  it('DANGLING_POINTER: event/transID naming a training sale filtered out by scope.includeTraining=false (review F1)', () => {
    // The filtered sale is the file's last nr, so no hole precedes the pointer check (NR_NOT_CONTINUOUS, A1).
    const snap = snapshot({
      registers: [registerA(), registerB([tx('2', REGISTER_B, '0'), tx('4', REGISTER_B, 'SIG-2', { trainingId: true })])],
      events: [event(), event({ eventId: 'ev-fin-4', cashRegisterId: REG_UUID_B, transId: 'T-4' })],
    });
    const mapping: SaftCodeMapping = { ...PENDING_ADVISOR_MAPPING, scope: { includeTraining: false, includeVoided: true } };
    expectRefusal('DANGLING_POINTER', () => assemble(snap, MASTER, mapping), /event ev-fin-4 → transID T-4/);
    // With training included the same snapshot assembles: the refusal is about the filter, not the data.
    expect(assemble(snap).kind).toBe('document');
  });

  it('DANGLING_POINTER: event/transID naming a voided sale filtered out by scope.includeVoided=false', () => {
    const snap = snapshot({
      registers: [registerA(), registerB([tx('2', REGISTER_B, '0'), tx('4', REGISTER_B, 'SIG-2', { voidTransaction: true })])],
      events: [event(), event({ eventId: 'ev-fin-4', cashRegisterId: REG_UUID_B, transId: 'T-4' })],
    });
    const mapping: SaftCodeMapping = { ...PENDING_ADVISOR_MAPPING, scope: { includeTraining: true, includeVoided: false } };
    expectRefusal('DANGLING_POINTER', () => assemble(snap, MASTER, mapping), /transID T-4/);
  });

  it('structural refusals run before the gap return: an empty window is refused even with every master gap open (review F6)', () => {
    const snap = snapshot({ registers: [{ ...registerA(), transactions: [] }], events: [] });
    expectRefusal('EMPTY_ELEMENT', () => assemble(snap, PRODUCTION_LIKE));
  });

  it('a dangling event/transID is refused even when gaps exist', () => {
    const snap = snapshot({ events: [event({ transId: 'T-NOWHERE' })] });
    expectRefusal('DANGLING_POINTER', () => assemble(snap, PRODUCTION_LIKE), /T-NOWHERE/);
  });

  it('a refusal is raised even when gaps exist (corrupt is never hidden behind incomplete)', () => {
    const t = tx('1', REGISTER_A, '0', { signedMessage: 'tampered' });
    expectRefusal('SIGNED_MESSAGE_MISMATCH', () => assemble(one(t), PRODUCTION_LIKE));
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// U-2d sweep (J-13): v1.0.9's mandatory-if-available rules that a gate-B run found or that the sweep
// found reachable. Each would have produced an XSD-valid file that fails v1.0.9's value check.
// Codes below are test DATA (what a stored row or an injected mapping carries), not code constants.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

describe('assembleSaft — U-2d sweep: v1.0.9 mandatory-if-available rules (J-13)', () => {
  const one = (t: SaftSourceTransaction): SaftSourceSnapshot => snapshot({ registers: [registerA([t])], events: [event()] });
  const card = (code: string, ref: string | null, nr = '1'): SaftSourcePayment =>
    payment({ nr, saftPredefinedBasicId: code, digitalPaymentRef: ref });

  it.each(['12002', '12003', '12011'])('PAYMENT_REF: a %s payment with no paymentRefID is a gap (variables_value_test.py:252)', (code) => {
    const snap = one(tx('1', REGISTER_A, '0', { payments: [card(code, null)] }));
    expect(gapsOf('PAYMENT_REF', gaps(snap))).toEqual([
      {
        code: 'PAYMENT_REF',
        element: 'auditfile/company/location/cashregister/cashtransaction/payment/paymentRefID',
        subject: 'transaction nr 1 payment nr 1',
        owner: 'item-10',
      },
    ]);
  });

  it('PAYMENT_REF: closed by a stored reference, which is emitted as paymentRefID; a 12001 tender needs none', () => {
    const withRef = doc(one(tx('1', REGISTER_A, '0', { payments: [card('12002', 'TERM-0001')] })));
    expect(withRef.company.locations[0]!.cashregisters[0]!.cashtransactions[0]!.payments[0]!.paymentRefID).toBe('TERM-0001');
    expect(doc(one(tx('1', REGISTER_A, '0', { payments: [card('12001', null)] }))).company.basics.length).toBeGreaterThan(0);
  });

  it('QNT_MISSING: a line with NULL qnt under a qnt-requiring transType code (variables_value_test.py:447-456)', () => {
    const t = tx('1', REGISTER_A, '0', { lines: [line({ qnt: null })] });
    expect(gapsOf('QNT_MISSING', gaps(one(t)))).toEqual([
      {
        code: 'QNT_MISSING',
        element: 'auditfile/company/location/cashregister/cashtransaction/ctLine/qnt',
        subject: 'transaction nr 1 line nr 1',
        owner: 'catalogue',
      },
    ]);
  });

  it('NO_PAYMENT: a transaction with no payment under a payment-requiring code (variables_value_test.py:467-471)', () => {
    const t = tx('1', REGISTER_A, '0', { payments: [] });
    expect(gapsOf('NO_PAYMENT', gaps(one(t)))).toEqual([
      {
        code: 'NO_PAYMENT',
        element: 'auditfile/company/location/cashregister/cashtransaction/payment',
        subject: 'transaction nr 1',
        owner: 'advisor',
      },
    ]);
  });

  it('QNT_MISSING and NO_PAYMENT are waived for a void transaction, as v1.0.9 waives them (:449-450, :469-470)', () => {
    const t = tx('1', REGISTER_A, '0', { voidTransaction: true, lines: [line({ qnt: null })], payments: [] });
    const d = doc(one(t));
    const emitted = d.company.locations[0]!.cashregisters[0]!.cashtransactions[0]!;
    expect(emitted.voidTransaction).toBe('true');
    expect(emitted.ctLines[0]!.qnt).toBeUndefined();
    expect(emitted.payments).toEqual([]);
  });

  it('ITEM-7 by code: a mapping that sends a non-report pointer to an eventReport-requiring code still gaps', () => {
    const z = PENDING_ADVISOR_MAPPING.eventType['report.z_generated']!; // its code is in EVENT_REPORT_REQUIRED_EVENT_CODES
    const mapping: SaftCodeMapping = {
      ...PENDING_ADVISOR_MAPPING,
      eventType: { ...PENDING_ADVISOR_MAPPING.eventType, 'sale.started': { ...z, basicDesc: 'Sale started' } },
    };
    expect(gapsOf('ITEM-7', gaps(snapshot(), undefined, mapping))).toEqual([
      { code: 'ITEM-7', element: 'auditfile/company/location/cashregister/event/eventReport', subject: 'event ev-start-1', owner: 'item-7' },
    ]);
  });

  it('DUPLICATE_PAYMENT_REF: one paymentRefID on two ref-requiring payments is refused (validate_value_test.py:485-507, O-7)', () => {
    const snap = snapshot({
      registers: [registerA([
        tx('1', REGISTER_A, '0', { payments: [card('12002', 'TERM-0001')] }),
        tx('3', REGISTER_A, 'SIG-1', { payments: [card('12002', 'TERM-0001')] }),
      ])],
      events: [event()],
    });
    expectRefusal('DUPLICATE_PAYMENT_REF', () => assemble(snap), /transaction nr 3 payment nr 1/);
    // Refused even when master-data gaps exist (F6 ordering).
    expectRefusal('DUPLICATE_PAYMENT_REF', () => assemble(snap, PRODUCTION_LIKE));
  });

  it('DUPLICATE_PAYMENT_REF: scoped as v1.0.9 scopes it — a repeated reference on 12001 tenders is not refused', () => {
    const snap = snapshot({
      registers: [registerA([
        tx('1', REGISTER_A, '0', { payments: [card('12001', 'SAME')] }),
        tx('2', REGISTER_A, 'SIG-1', { payments: [card('12001', 'SAME')] }),
      ])],
      events: [event()],
    });
    expect(assemble(snap).kind).toBe('document');
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// P3-1 — nr continuity (PLAN §6.4, J-40…J-43, §6.4.6 A1/A3/A4/A9; AC-16.25…AC-16.28, AC-16.36)
// ─────────────────────────────────────────────────────────────────────────────────────────────────

describe('assembleSaft — NR_NOT_CONTINUOUS (J-40, J-41)', () => {
  /** One register holding the given nrs, each chained to the previous one's signature. */
  const regOf = (base: SaftSourceRegister, nrs: readonly string[]): SaftSourceRegister => ({
    ...base,
    transactions: nrs.map((nr, i) => tx(nr, base.registerId, i === 0 ? '0' : `SIG-${nrs[i - 1]!}`)),
  });
  const snapOf = (a: readonly string[], b?: readonly string[]): SaftSourceSnapshot =>
    snapshot({
      registers: b === undefined ? [regOf(registerA(), a)] : [regOf(registerA(), a), regOf(registerB(), b)],
      events: [event({ transId: `T-${a[0]!}` })],
    });

  it('AC-16.25: nr 1, 2, 4 is refused, the subject naming the first hole', () => {
    const e = refusal(() => assemble(snapOf(['1', '2', '4'])));
    expect(e.rule).toBe('NR_NOT_CONTINUOUS');
    expect(e.subject).toBe('nr 2 → 4');
    expect(e.message).toMatch(/1 counter value\(s\) between nr 1 and nr 4 are missing/);
  });

  it('AC-16.26: the check spans the whole file across registers', () => {
    expect(assemble(snapOf(['1', '4', '5'], ['2', '3', '6'])).kind).toBe('document');
    const e = refusal(() => assemble(snapOf(['1', '4', '5'], ['2', '6'])));
    expect([e.rule, e.subject]).toEqual(['NR_NOT_CONTINUOUS', 'nr 2 → 4']);
  });

  it('J-43: the file need not start at nr 1', () => {
    expect(assemble(snapOf(['5', '6'], ['7'])).kind).toBe('document');
  });

  it('AC-16.27 / AC-16.36 (A1): a training sale filtered out mid-window is NR_NOT_CONTINUOUS, not DANGLING_POINTER', () => {
    const snap = snapshot({
      registers: [registerA([tx('1', REGISTER_A, '0'), tx('2', REGISTER_A, 'SIG-1', { trainingId: true }), tx('3', REGISTER_A, 'SIG-2')])],
      events: [event(), event({ eventId: 'ev-fin-2', transId: 'T-2' })],
    });
    const noTraining: SaftCodeMapping = { ...PENDING_ADVISOR_MAPPING, scope: { includeTraining: false, includeVoided: true } };
    expectRefusal('NR_NOT_CONTINUOUS', () => assemble(snap, MASTER, noTraining), /^nr 1 → 3$/);
    // Also when the export has gaps (production composition): the refusal precedes the gap return.
    expectRefusal('NR_NOT_CONTINUOUS', () => assemble(snap, PRODUCTION_LIKE, noTraining), /^nr 1 → 3$/);
    // Default scope: the same journal assembles.
    expect(assemble(snap).kind).toBe('document');
  });

  it('a voided sale filtered out mid-window is refused the same way', () => {
    const snap = snapshot({
      registers: [registerA([tx('1', REGISTER_A, '0'), tx('2', REGISTER_A, 'SIG-1', { voidTransaction: true }), tx('3', REGISTER_A, 'SIG-2')])],
      events: [event()],
    });
    const noVoided: SaftCodeMapping = { ...PENDING_ADVISOR_MAPPING, scope: { includeTraining: true, includeVoided: false } };
    expectRefusal('NR_NOT_CONTINUOUS', () => assemble(snap, MASTER, noVoided), /^nr 1 → 3$/);
  });

  it('AC-16.36: a holey export with gaps is refused NR_NOT_CONTINUOUS, never returned as gaps', () => {
    expectRefusal('NR_NOT_CONTINUOUS', () => assemble(snapOf(['1', '3']), PRODUCTION_LIKE), /^nr 1 → 3$/);
  });

  it.each([
    ['a duplicate nr across registers', ['1', '2'], ['2'], /^nr 2 appears more than once$/],
    ['nr "01"', ['01'], undefined, /^nr 01 is not a decimal counter value$/],
    ['nr "7-2"', ['7-2'], undefined, /^nr 7-2 is not a decimal counter value$/],
    ['nr "0" (A3: the schema pattern ^[1-9][0-9]*$)', ['0', '1'], undefined, /^nr 0 is not a decimal counter value$/],
    ['a single nr above 2^53-1 (A4)', ['9007199254740993'], undefined, /^nr 9007199254740993 exceeds 2\^53-1$/],
    ['…993 then …995', ['9007199254740993', '9007199254740995'], undefined, /^nr 9007199254740993 exceeds 2\^53-1$/],
  ] as const)('AC-16.28: %s is refused', (_label, a, b, subject) => {
    expectRefusal('NR_NOT_CONTINUOUS', () => assemble(snapOf(a, b)), subject);
  });

  it('BigInt, not float: 2^53-2 → 2^53-1 is continuous (the largest pair v1.0.9 also compares exactly)', () => {
    expect(assemble(snapOf(['9007199254740990', '9007199254740991'])).kind).toBe('document');
  });

  it('A9: only cashtransaction/nr is checked — line and payment nr are not', () => {
    const t = tx('1', REGISTER_A, '0', { lines: [line({ nr: '7' })], payments: [payment({ nr: '9' })] });
    expect(assemble(snapshot({ registers: [registerA([t])], events: [event()] })).kind).toBe('document');
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// D-336 — ctLine/artGroupID (a pointer to basics type 04) and ctLine/ppu, from `0011`'s columns.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

describe('D-336: ctLine artGroupID and ppu', () => {
  const GROUP_A = `G${'a'.repeat(32)}`;
  const GROUP_B = `G${'b'.repeat(32)}`;
  const masterWithGroups = (): SaftMasterData =>
    withMaster({
      basicDesc: {
        ...MASTER.basicDesc!,
        artGroup: new Map([[GROUP_A, 'TEST-ONLY Varme drikke'], [GROUP_B, 'TEST-ONLY Brød']]),
      },
    });
  const groupedSnapshot = (lines: readonly SaftSourceLine[]): SaftSourceSnapshot =>
    snapshot({ registers: [registerA([tx('1', REGISTER_A, '0', { lines })]) ], events: [event()] });

  it('a line with neither value is byte-for-byte as before: no artGroupID, no ppu, no type 04 row', () => {
    const d = doc(groupedSnapshot([line()]), masterWithGroups());
    const l = d.company.locations[0]!.cashregisters[0]!.cashtransactions[0]!.ctLines[0]!;
    expect('artGroupID' in l).toBe(false);
    expect('ppu' in l).toBe(false);
    expect(d.company.basics.filter((b) => b.basicType === '04')).toEqual([]);
  });

  it('emits both on the line, verbatim, and one type 04 row per DISTINCT group (not per category)', () => {
    const d = doc(
      groupedSnapshot([
        line({ nr: '1', lineId: 'L1', artGroupId: GROUP_A, ppu: '50.000000', qnt: '1.000000', lineAmntInMinor: 5000n }),
        line({ nr: '2', lineId: 'L2', artGroupId: GROUP_A, ppu: '25.000000', qnt: '2.000000', lineAmntInMinor: 5000n, artId: 'COFFEE' }),
      ]),
      masterWithGroups(),
    );
    const [l1, l2] = d.company.locations[0]!.cashregisters[0]!.cashtransactions[0]!.ctLines;
    expect(l1).toMatchObject({ artGroupID: GROUP_A, ppu: '50.000000' });
    expect(l2).toMatchObject({ artGroupID: GROUP_A, ppu: '25.000000' });
    expect(d.company.basics.filter((b) => b.basicType === '04')).toEqual([
      { basicType: '04', basicID: GROUP_A, basicDesc: 'TEST-ONLY Varme drikke' },
    ]);
  });

  it('a group no line in the window names gets no row, even though the master data knows it', () => {
    const d = doc(groupedSnapshot([line({ artGroupId: GROUP_A })]), masterWithGroups());
    expect(d.company.basics.map((b) => b.basicID)).not.toContain(GROUP_B);
  });

  it('a ppu alone (no group), and a group alone (no ppu), are each emitted independently', () => {
    const d = doc(groupedSnapshot([line({ nr: '1', ppu: '50.000000' }), line({ nr: '2', lineId: 'L2', artGroupId: GROUP_B })]), masterWithGroups());
    const [l1, l2] = d.company.locations[0]!.cashregisters[0]!.cashtransactions[0]!.ctLines;
    expect(l1).toMatchObject({ ppu: '50.000000' });
    expect('artGroupID' in l1!).toBe(false);
    expect(l2).toMatchObject({ artGroupID: GROUP_B });
    expect('ppu' in l2!).toBe(false);
  });

  it('null is the same as absent (the reader returns null for a v1 line)', () => {
    const d = doc(groupedSnapshot([line({ artGroupId: null, ppu: null })]), masterWithGroups());
    const l = d.company.locations[0]!.cashregisters[0]!.cashtransactions[0]!.ctLines[0]!;
    expect('artGroupID' in l || 'ppu' in l).toBe(false);
  });

  it('a group with no known description is gap BASIC_DESC (owner catalogue), never a dropped pointer', () => {
    const g = gapsOf('BASIC_DESC', gaps(groupedSnapshot([line({ artGroupId: GROUP_A })]), withMaster({})));
    expect(g).toEqual([
      { code: 'BASIC_DESC', element: 'auditfile/company/basics/basic/basicDesc', subject: `artGroupID ${GROUP_A}`, owner: 'catalogue' },
    ]);
  });

  it('a group id that is also a different basic type is BASIC_ID_COLLISION (basicID is unique across types)', () => {
    const clash = withMaster({
      basicDesc: { ...MASTER.basicDesc!, lineType: new Map([[GROUP_A, 'clash']]), artGroup: new Map([[GROUP_A, 'g']]) },
    });
    const snap = groupedSnapshot([line({ lineType: GROUP_A, artGroupId: GROUP_A })]);
    expectRefusal('BASIC_ID_COLLISION', () => assemble(snap, clash));
  });

  it('a negative ppu is refused NEGATIVE_AMOUNT (a unit price is a magnitude)', () => {
    expectRefusal('NEGATIVE_AMOUNT', () => assemble(groupedSnapshot([line({ ppu: '-1.000000' })]), masterWithGroups()), /line nr 1$/);
  });

  it('the serializer writes artGroupID BEFORE artID and ppu AFTER amntTp (XSD order, not field order)', () => {
    const d = doc(groupedSnapshot([line({ artGroupId: GROUP_A, ppu: '50.000000' })]), masterWithGroups());
    let out = '';
    serializeSaft(d, { write: (c) => { out += c; } });
    const names = [...out.slice(out.indexOf('<ctLine>'), out.indexOf('</ctLine>')).matchAll(/^ {0,20}<([A-Za-z]+)>/gm)].map((m) => m[1]);
    const lineNames = names.slice(1, names.indexOf('vat'));
    expect(lineNames).toEqual(['nr', 'lineID', 'lineType', 'artGroupID', 'artID', 'qnt', 'lineAmntIn', 'lineAmntEx', 'amntTp', 'ppu']);
  });
});
