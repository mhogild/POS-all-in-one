/**
 * U-2b — `readSaftSnapshot` (`.planning/saft-export/PLAN.md` §4.4, §U-2b; D-201, D-208).
 *
 * Real data only: every transaction here goes through 2b's finaliser (`finaliseSale`) or the public
 * correction path (`recordCorrection`), signed with the in-memory dev certificate. Events that have
 * no transaction (an X report on an events-only register, a register-less clock adjustment) are
 * appended through the journal's own `append`, as any producer would. Runs on whichever driver
 * `DATABASE_URL` selects: PGlite locally, Postgres 17 in CI.
 *
 * The fixture, in Copenhagen time unless stated:
 *   - a sale on register A on 2026-05-20, BEFORE the window (nr 1) — proves VAT first use is global;
 *   - window 2026-05-25 … 2026-06-01;
 *   - register A: 3 sales + 1 full cancellation; register B: 3 sales (one at 12,5 %), interleaved
 *     with A so the CVR-wide `nr` series alternates between registers;
 *   - register C: no transactions at all, one in-window X-report event (the events-only register);
 *   - one `system.clock_adjusted` event with NULL register and NULL employee;
 *   - events either side of both window edges, placed on the Copenhagen calendar (UTC 22:30 on the
 *     day before is already the next Copenhagen day);
 *   - a second location with no register, a second employee WITH a name, and a second company with
 *     its own real sales, correction and event in the same window, none of which may leak in;
 *   - read with their own windows: the DST-change day 2026-10-25 and a winter (CET) day.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { asEventId, asPaymentType, type EventType, type MinorUnits } from '../../src/contract/types';
import type { FinalisationResult } from '../../src/core/finalise';
import type { Db, DbDriver } from '../../src/db/port';
import { readSaftSnapshot } from '../../src/export/read';
import type { SaftExportRequest, SaftSourceSnapshot, SaftSourceTransaction } from '../../src/export/types';
import { appendOnly } from '../../src/journal/append-only';
import { append } from '../../src/journal/repository';
import { asOwnerWithJournalTriggersDisabled } from '../support/journal-tamper';
import {
  aFullCancellation,
  aSale,
  closeAll,
  correct,
  eventId,
  ID,
  LEG,
  migratedDb,
  REDUCED_RATE,
  sell,
} from '../core/correction-fixture';
import { ensureManager, grantFor } from '../support/authority';
import {
  CVR,
  devKey,
  KEY_VERSION,
  otherDevKey,
  privateKeys,
  REGISTER_ID,
  REGISTER_ID_B,
  SELLER_NAME,
} from '../core/finalise-fixture';

const X = {
  registerC: '018f7b00-0004-7000-8000-000000000023',
  locationEmpty: '018f7b00-0004-7000-8000-000000000032',
  employeeNamed: '018f7b00-0004-7000-8000-000000000044',
  otherCompany: '018f7b00-0004-7000-8000-000000000101',
  otherLocation: '018f7b00-0004-7000-8000-000000000102',
  otherRegister: '018f7b00-0004-7000-8000-000000000103',
  otherEmployee: '018f7b00-0004-7000-8000-000000000104',
  otherManager: '018f7b00-0004-7000-8000-0000000001a5',
  otherSigningKey: '018f7b00-0004-7000-8000-000000000105',
} as const;
const REGISTER_ID_C = '123.45678-C';
const EMPLOYEE_NAME = 'Jens Hansen-Testperson';

const REQ: SaftExportRequest = {
  companyId: ID.company,
  fromDate: '2026-05-25',
  toDate: '2026-06-01',
  createdAt: new Date('2026-06-02T08:00:00.000Z'),
};

/** Every SQL statement the reader sends, through a spy that sits OUTSIDE its own appendOnly. */
function spy(db: Db, log: string[]): Db {
  return {
    query: <T>(sql: string, params?: unknown[]): Promise<T[]> => {
      log.push(sql);
      return db.query<T>(sql, params);
    },
    transaction: <T>(fn: (tx: Db) => Promise<T>): Promise<T> => db.transaction((tx) => fn(spy(tx, log))),
  };
}

const json = (value: unknown): string =>
  JSON.stringify(value, (_k, v: unknown) => (typeof v === 'bigint' ? `${v}n` : v));

async function appendEvent(
  db: Db,
  suffix: string,
  eventType: EventType,
  occurredAt: string,
  cashRegisterId: string | null,
  employeeId: string | null,
  companyId: string = ID.company,
): Promise<string> {
  const id = eventId(suffix);
  await db.transaction(async (raw) => {
    await append(appendOnly(raw), {
      eventId: asEventId(String(id)),
      companyId,
      locationId: null,
      cashRegisterId,
      employeeId,
      eventType,
      occurredAt: new Date(occurredAt),
      payload: { fixture: 'U-2b read.test.ts' },
      schemaVersion: 1,
      saftEventType: 'FIXTURE',
    });
  });
  return String(id);
}

let db: DbDriver;
let snap: SaftSourceSnapshot;
const sql: string[] = [];
const sales: Record<string, FinalisationResult> = {};
let correction: FinalisationResult;
const events: Record<string, string> = {};
const other: Record<string, FinalisationResult> = {};

/** A sale for the SECOND company, through the same finaliser, on its own register and key. */
function otherSale(suffix: string, at: string, reduced: boolean) {
  const inMinor = (reduced ? 11_250n : 12_500n) as MinorUnits;
  const base = aSale();
  return aSale({
    eventId: eventId(suffix),
    companyId: X.otherCompany,
    cashRegisterId: X.otherRegister,
    employeeId: X.otherEmployee,
    empId: 'OTHER-EMP',
    occurredAt: new Date(at),
    transAmntInMinor: inMinor,
    transAmntExMinor: 10_000n as MinorUnits,
    lines: [{ ...base.lines[0]!, lineAmntInMinor: inMinor, taxRule: reduced ? REDUCED_RATE : base.lines[0]!.taxRule }],
    payments: [{ ...base.payments[0]!, amountMinor: inMinor, empId: 'OTHER-EMP' }],
  });
}

beforeAll(async () => {
  db = await migratedDb({ withSecondRegister: true });

  // Dimension rows only — no journal table is written by hand.
  await db.query(
    `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
     VALUES ($1, $2, $3, $4, $5)`,
    [X.registerC, ID.company, ID.location, REGISTER_ID_C, 'SN-0003'],
  );
  await db.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [
    X.locationEmpty,
    ID.company,
    'Lager uden kasse',
  ]);
  await db.query(`INSERT INTO employee (id, company_id, emp_id, name, first_name, sur_name) VALUES ($1, $2, $3, $4, 'Test', 'Medarbejder-' || $3::text)`, [
    X.employeeNamed,
    ID.company,
    'E-2',
    EMPLOYEE_NAME,
  ]);
  await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [X.otherCompany, '87654321', 'Anden ApS']);
  await db.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [
    X.otherLocation,
    X.otherCompany,
    'Andet sted',
  ]);
  await db.query(
    `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
     VALUES ($1, $2, $3, $4, $5)`,
    [X.otherRegister, X.otherCompany, X.otherLocation, 'OTHER-1', 'SN-9'],
  );
  await db.query(`INSERT INTO employee (id, company_id, emp_id, first_name, sur_name) VALUES ($1, $2, $3, 'Test', 'Medarbejder-' || $3::text)`, [
    X.otherEmployee,
    X.otherCompany,
    'OTHER-EMP',
  ]);

  // The second company gets real journal data in and around the same window. Its 25 % sale is
  // EARLIER than ours and its 12,5 % sale is earlier than our first 12,5 % use, so a leak into
  // `vatFirstUse` would move both dates.
  const otherKey = otherDevKey();
  await db.query(
    `INSERT INTO signing_key
         (id, company_id, cash_register_id, key_version, certificate_pem, valid_from, valid_to)
     VALUES ($1, $2, $3, $4, $5, $6, NULL)`,
    [
      X.otherSigningKey,
      X.otherCompany,
      X.otherRegister,
      KEY_VERSION,
      otherKey.certificatePem,
      new Date('2024-01-01T00:00:00Z'),
    ],
  );
  privateKeys.set(X.otherCompany, X.otherRegister, KEY_VERSION, otherKey.privateKeyPem);
  other['pre'] = await sell(db, otherSale('ab1', '2026-05-01T09:00:00.000Z', false));
  other['in'] = await sell(db, otherSale('ab2', '2026-05-28T09:00:00.000Z', true));
  // U-A4a: a correction needs a grant. `ensureManager` keys on the fixture manager's id (already present in the first
  // company), so the second company gets its own approving manager — a different id and empID — and the grant names it.
  const otherManager = { id: X.otherManager, empId: '9101' } as const;
  await ensureManager(db, X.otherCompany, otherManager);
  const otherCancellation = aFullCancellation(other['in']!, eventId('ab3'), {
      companyId: X.otherCompany,
      cashRegisterId: X.otherRegister,
      employeeId: X.otherEmployee,
      empId: 'OTHER-EMP',
      occurredAt: new Date('2026-05-28T10:00:00.000Z'),
      payments: [
        {
          nr: '1',
          paymentType: asPaymentType('101'),
          amountMinor: 11_250n as MinorUnits,
          empId: 'OTHER-EMP',
          label: 'Kontant retur',
        },
      ],
  });
  const otherGrant = await grantFor(db, {
    companyId: X.otherCompany,
    cashRegisterId: X.otherRegister,
    requesterEmployeeId: X.otherEmployee,
    action: `correction.${otherCancellation.correctionKind}`,
    forEventId: otherCancellation.eventId,
    bind: { correctsTransactionId: otherCancellation.correctsTransactionId },
    approverEmployeeId: otherManager.id,
  });
  other['corr'] = await correct(db, { ...otherCancellation, authority: otherGrant });
  events['otherCompany'] = await appendEvent(
    db,
    'ab4',
    'report.x_generated',
    '2026-05-28T11:00:00.000Z',
    X.otherRegister,
    X.otherEmployee,
    X.otherCompany,
  );

  // Before the window: nr 1, the first-ever use of 25 %.
  sales['pre'] = await sell(db, aSale({ eventId: eventId('b0'), occurredAt: new Date('2026-05-20T09:00:00.000Z') }));

  // In the window, interleaved A/B so `nr` alternates between registers.
  const plan: Array<[string, string, string]> = [
    ['a1', ID.register, '2026-06-01T08:00:00.000Z'],
    ['b1', ID.registerB, '2026-06-01T08:05:00.000Z'],
    ['a2', ID.register, '2026-06-01T08:10:00.000Z'],
    ['b2', ID.registerB, '2026-06-01T08:15:00.000Z'],
    ['a3', ID.register, '2026-06-01T08:20:00.000Z'],
    ['b3', ID.registerB, '2026-06-01T08:25:00.000Z'],
  ];
  for (const [suffix, register, at] of plan) {
    const reduced = suffix === 'b2';
    sales[suffix] = await sell(
      db,
      aSale({
        eventId: eventId(suffix),
        cashRegisterId: register,
        occurredAt: new Date(at),
        ...(reduced
          ? {
              transAmntInMinor: 11_250n,
              transAmntExMinor: 10_000n,
              lines: [
                {
                  nr: '1',
                  lineId: 'L1',
                  lineType: 'article',
                  description: 'Avis',
                  lineAmntInMinor: 11_250n,
                  lineAmntExMinor: 10_000n,
                  qnt: '1.000000',
                  artId: 'PAPER',
                  taxRule: REDUCED_RATE,
                },
              ],
              payments: [
                {
                  nr: '1',
                  paymentType: asPaymentType('101'),
                  saftPredefinedBasicId: '12001',
                  amountMinor: 11_250n,
                  empId: '1002',
                  label: 'Kontant',
                },
              ],
            }
          : {}),
      }),
    );
  }
  correction = await correct(db, aFullCancellation(sales['a1']!, eventId('c1')));

  // Events with no transaction.
  events['xReportC'] = await appendEvent(db, 'e1', 'report.x_generated', '2026-06-01T09:00:00.000Z', X.registerC, ID.employee);
  events['nullRegister'] = await appendEvent(db, 'e2', 'system.clock_adjusted', '2026-06-01T09:30:00.000Z', null, null);
  // Window edges on the Copenhagen calendar (CEST, UTC+2).
  events['firstDayEarly'] = await appendEvent(db, 'e3', 'report.x_generated', '2026-05-24T22:30:00.000Z', ID.register, ID.employee);
  events['dayBeforeLate'] = await appendEvent(db, 'e4', 'report.x_generated', '2026-05-24T21:30:00.000Z', ID.register, ID.employee);
  events['lastDayLate'] = await appendEvent(db, 'e5', 'report.z_generated', '2026-06-01T21:30:00.000Z', ID.register, ID.employee);
  events['dayAfterEarly'] = await appendEvent(db, 'e6', 'report.z_generated', '2026-06-01T22:30:00.000Z', ID.register, ID.employee);

  snap = await readSaftSnapshot(spy(db, sql), REQ);

  // Outside REQ's window — read by the calendar-edge tests with their own windows.
  // DST change day, 2026-10-25: CEST (UTC+2) until 01:00Z, CET (UTC+1) after.
  const at = (iso: string) => new Date(iso);
  sales['dd1'] = await sell(db, aSale({ eventId: eventId('dd1'), occurredAt: at('2026-10-24T22:30:00.000Z') }));
  sales['dd2'] = await sell(db, aSale({ eventId: eventId('dd2'), occurredAt: at('2026-10-25T22:30:00.000Z') }));
  sales['dd3'] = await sell(db, aSale({ eventId: eventId('dd3'), occurredAt: at('2026-10-25T23:30:00.000Z') }));
  const ev = (suffix: string, type: EventType, iso: string) =>
    appendEvent(db, suffix, type, iso, ID.register, ID.employee);
  events['dstBefore'] = await ev('dd4', 'report.x_generated', '2026-10-24T21:30:00.000Z');
  events['dstCest0230'] = await ev('dd5', 'report.x_generated', '2026-10-25T00:30:00.000Z');
  events['dstCet0230'] = await ev('dd6', 'report.x_generated', '2026-10-25T01:30:00.000Z');
  // Winter (CET, UTC+1).
  sales['ee5'] = await sell(db, aSale({ eventId: eventId('ee5'), occurredAt: at('2026-11-30T23:30:00.000Z') }));
  events['winterDayBeforeLate'] = await ev('ee1', 'report.x_generated', '2026-11-30T22:30:00.000Z');
  events['winterFirstEarly'] = await ev('ee2', 'report.x_generated', '2026-11-30T23:30:00.000Z');
  events['winterLastLate'] = await ev('ee3', 'report.z_generated', '2026-12-01T22:59:59.000Z');
  events['winterDayAfterEarly'] = await ev('ee4', 'report.z_generated', '2026-12-01T23:30:00.000Z');
}, 120_000);

afterAll(async () => {
  await closeAll();
});

const register = (id: string) => {
  const found = snap.registers.find((r) => r.id === id);
  if (found === undefined) throw new Error(`register ${id} missing from the snapshot`);
  return found;
};
const allTransactions = (): SaftSourceTransaction[] => snap.registers.flatMap((r) => [...r.transactions]);

describe(`readSaftSnapshot — population (D-208) [${LEG}]`, () => {
  it('reads the company row', () => {
    expect(snap.company).toEqual({ id: ID.company, cvr: CVR, name: SELLER_NAME });
  });

  it('holds every location of the company, including one without a register, and no other company', () => {
    expect(snap.locations.map((l) => l.id).sort()).toEqual([ID.location, X.locationEmpty].sort());
    expect(Object.keys(snap.locations[0]!).sort()).toEqual(['id', 'name']);
  });

  it('holds every register of the company — ≥2 with sales, and the events-only one with zero transactions', () => {
    expect(snap.registers.map((r) => r.registerId).sort()).toEqual([REGISTER_ID, REGISTER_ID_B, REGISTER_ID_C].sort());
    expect(register(X.registerC).transactions).toEqual([]);
    expect(register(X.registerC).locationId).toBe(ID.location);
    expect(snap.registers.some((r) => r.id === X.otherRegister)).toBe(false);
  });

  it('holds every emp_id of the company, and employee records have exactly the key set { empId } (D-201)', () => {
    // +9001: the approving manager the correction fixtures mint grants from (tests/support/authority.ts, U-A4a) is an employee row of the company and so an emp_id the journal now references.
    expect(snap.employees.map((e) => e.empId).sort()).toEqual(['1002', '9001', 'E-2']);
    for (const e of snap.employees) expect(Object.keys(e)).toEqual(['empId']);
    expect(json(snap)).not.toContain(EMPLOYEE_NAME);
  });
});

describe(`readSaftSnapshot — transactions [${LEG}]`, () => {
  it('reads only in-window transactions: the pre-window sale is absent', () => {
    const ids = allTransactions().map((t) => t.id);
    expect(ids).not.toContain(sales['pre']!.transactionId);
    expect(ids).toHaveLength(7);
  });

  it('orders each register in chain order (each link chains onto the one before)', () => {
    const a = register(ID.register).transactions;
    const b = register(ID.registerB).transactions;
    expect(a.map((t) => t.id)).toEqual([
      sales['a1']!.transactionId,
      sales['a2']!.transactionId,
      sales['a3']!.transactionId,
      correction.transactionId,
    ]);
    expect(b.map((t) => t.id)).toEqual([sales['b1']!.transactionId, sales['b2']!.transactionId, sales['b3']!.transactionId]);
    for (const list of [a, b]) {
      for (let i = 1; i < list.length; i++) expect(list[i]!.previousSignature).toBe(list[i - 1]!.signature);
    }
    expect(a[0]!.previousSignature).toBe(sales['pre']!.signature);
  });

  it('carries a gap-free nr series across the CVR', () => {
    const nrs = allTransactions()
      .map((t) => Number(t.nr))
      .sort((x, y) => x - y);
    expect(nrs).toEqual([2, 3, 4, 5, 6, 7, 8]);
  });

  it('passes the signed fields through unchanged: stored dates, signed message, signature, key', () => {
    const inWindow = ['a1', 'a2', 'a3', 'b1', 'b2', 'b3'];
    const results = [...inWindow.map((k) => sales[k]!), correction];
    for (const r of results) {
      const t = allTransactions().find((x) => x.id === r.transactionId)!;
      expect(t.transDate).toBe(r.transDate);
      expect(t.transTime).toBe(r.transTime);
      expect(t.nr).toBe(String(r.nr));
      expect(t.transId).toBe(String(r.transId));
      expect(t.transType).toBe(r.transType);
      // D-1281 / O-20: the reader carries the transaction's own predefined column; every write site
      // stores NULL today, and the snapshot passes that NULL through (the mapping is the fallback).
      expect(t.saftPredefinedBasicId).toBeNull();
      expect(t.signature).toBe(r.signature);
      expect(t.previousSignature).toBe(r.previousSignature);
      expect(t.signedMessage).toBe(r.signedMessage);
      expect(t.eventId).toBe(String(r.eventId));
      expect(t.keyVersion).toBe(KEY_VERSION);
      expect(t.certificatePem).toBe(devKey().certificatePem);
      // The stored rendering is what was signed: both dates sit inside the signed message verbatim.
      expect(t.signedMessage).toContain(t.transDate);
      expect(t.signedMessage).toContain(t.transTime);
    }
    // 10:00 CEST on 1 June is the Copenhagen rendering of 08:00Z.
    const a1 = allTransactions().find((x) => x.id === sales['a1']!.transactionId)!;
    expect([a1.transDate, a1.transTime]).toEqual(['2026-06-01', '10:00:00']);
  });

  it('keeps amounts bigint and reads the header flags and currency as stored', () => {
    for (const t of allTransactions()) {
      expect(typeof t.transAmntInMinor).toBe('bigint');
      expect(typeof t.transAmntExMinor).toBe('bigint');
      expect(t.currency).toBe('DKK');
      expect(t.voidTransaction).toBe(false);
      expect(t.trainingId).toBe(false);
      expect(t.empId).toBe('1002');
      for (const l of t.lines) {
        expect(typeof l.lineAmntInMinor).toBe('bigint');
        expect(typeof l.lineAmntExMinor).toBe('bigint');
      }
      for (const p of t.payments) expect(typeof p.amountMinor).toBe('bigint');
    }
    const a1 = allTransactions().find((x) => x.id === sales['a1']!.transactionId)!;
    expect(a1.transAmntInMinor).toBe(12_500n);
    expect(a1.amntTp).toBe('C');
  });

  it('reads lines and payments through the repository readers, in nr order', () => {
    const b2 = allTransactions().find((x) => x.id === sales['b2']!.transactionId)!;
    expect(b2.lines).toHaveLength(1);
    expect(b2.lines[0]).toMatchObject({
      nr: '1',
      lineId: 'L1',
      lineType: 'article',
      artId: 'PAPER',
      lineAmntInMinor: 11_250n,
      lineAmntExMinor: 10_000n,
      amntTp: 'C',
    });
    expect(b2.lines[0]!.qnt).toMatch(/^1(\.0+)?$/);
    expect(b2.lines[0]!.taxRule.rateBasisPoints).toBe('1250');
    expect(b2.payments).toEqual([
      {
        nr: '1',
        paymentType: '101',
        saftPredefinedBasicId: '12001',
        amountMinor: 11_250n,
        empId: '1002',
        curCode: null,
        exchRt: null,
        digitalPaymentRef: null,
      },
    ]);
  });

  it('reads the correction with its own payments', () => {
    const c = allTransactions().find((x) => x.id === correction.transactionId)!;
    expect(c.payments.length).toBeGreaterThan(0);
    expect(c.transAmntInMinor).toBe(12_500n);
  });
});

describe(`readSaftSnapshot — VAT first use over ALL history [${LEG}]`, () => {
  it('dates 25 % at the pre-window sale (global minimum), and 12,5 % at its first in-window use', () => {
    const sorted = [...snap.vatFirstUse].sort((x, y) => x.rateBasisPoints.localeCompare(y.rateBasisPoints));
    expect(sorted).toEqual([
      { rateBasisPoints: '1250', vatCode: null, firstUseDate: '2026-06-01' },
      { rateBasisPoints: '2500', vatCode: null, firstUseDate: '2026-05-20' },
    ]);
  });
});

describe(`readSaftSnapshot — events [${LEG}]`, () => {
  const event = (id: string) => snap.events.find((e) => e.eventId === id);

  it('reverse-joins trans_id for sale.finalised and correction.recorded events', () => {
    for (const r of [sales['a1']!, sales['b3']!, correction]) {
      const e = event(String(r.eventId));
      expect(e, String(r.eventId)).toBeDefined();
      expect(e!.transId).toBe(String(r.transId));
      expect(e!.cashRegisterId).not.toBeNull();
    }
    expect(event(String(sales['a1']!.eventId))!.eventType).toBe('sale.finalised');
    expect(event(String(correction.eventId))!.eventType).toBe('correction.recorded');
  });

  it('carries the events-only register’s event, with no transaction', () => {
    expect(event(events['xReportC']!)).toMatchObject({
      eventType: 'report.x_generated',
      saftEventType: 'FIXTURE',
      cashRegisterId: X.registerC,
      empId: '1002',
      transId: null,
    });
  });

  it('carries a NULL-register event with a null register and a null operator, as read', () => {
    const e = event(events['nullRegister']!);
    expect(e).toBeDefined();
    expect(e!.cashRegisterId).toBeNull();
    expect(e!.empId).toBeNull();
    expect(e!.occurredAt).toBeInstanceOf(Date);
    expect(e!.occurredAt.toISOString()).toBe('2026-06-01T09:30:00.000Z');
  });

  it('bounds the window on the Copenhagen calendar, both edges', () => {
    expect(event(events['firstDayEarly']!)).toBeDefined();
    expect(event(events['lastDayLate']!)).toBeDefined();
    expect(event(events['dayBeforeLate']!)).toBeUndefined();
    expect(event(events['dayAfterEarly']!)).toBeUndefined();
    expect(event(String(sales['pre']!.eventId))).toBeUndefined();
  });
});

describe(`readSaftSnapshot — SELECT-only, employee.name fenced [${LEG}]`, () => {
  it('sent statements, all of them reads', () => {
    expect(sql.length).toBeGreaterThan(0);
    for (const s of sql) {
      expect(s.trim(), s).toMatch(/^(SELECT|WITH)\b/i);
      expect(s, s).not.toMatch(/\b(INSERT|UPDATE|DELETE|TRUNCATE|MERGE)\b/i);
    }
  });

  it('never selects employee.name: no statement touching employee mentions a name column', () => {
    const touching = sql.filter((s) => /\bemployee\b/i.test(s));
    expect(touching.length).toBeGreaterThan(0);
    for (const s of touching) expect(s, s).not.toMatch(/\bname\b/i);
  });
});

describe(`readSaftSnapshot — refusals [${LEG}]`, () => {
  it('refuses an unknown company', async () => {
    await expect(
      readSaftSnapshot(db, { ...REQ, companyId: '018f7b00-0004-7000-8000-0000000fffff' }),
    ).rejects.toThrow(/company/);
  });

  it('refuses a malformed or inverted window', async () => {
    await expect(readSaftSnapshot(db, { ...REQ, fromDate: '2026-5-25' })).rejects.toThrow(/fromDate/);
    await expect(readSaftSnapshot(db, { ...REQ, fromDate: '2026-06-02', toDate: '2026-06-01' })).rejects.toThrow(
      /after/,
    );
  });
});

describe(`readSaftSnapshot — the second company leaks nowhere [${LEG}]`, () => {
  it('none of its transactions, events, employees or VAT uses appear', () => {
    const ids = new Set(allTransactions().map((t) => t.id));
    const eventIds = new Set(snap.events.map((e) => e.eventId));
    for (const r of Object.values(other)) {
      expect(ids.has(r.transactionId)).toBe(false);
      expect(eventIds.has(String(r.eventId))).toBe(false);
    }
    expect(eventIds.has(events['otherCompany']!)).toBe(false);
    expect(snap.employees.map((e) => e.empId)).not.toContain('OTHER-EMP');
    // Its 25 % sale (2026-05-01) and 12,5 % sale (2026-05-28) are earlier than ours: a leak moves these.
    const byRate = new Map(snap.vatFirstUse.map((v) => [v.rateBasisPoints, v.firstUseDate]));
    expect(byRate.get('2500')).toBe('2026-05-20');
    expect(byRate.get('1250')).toBe('2026-06-01');
    expect(json(snap)).not.toContain('OTHER-');
  });

  it('the second company reads its own rows when asked (the fixture is real, not empty)', async () => {
    const theirs = await readSaftSnapshot(db, { ...REQ, companyId: X.otherCompany });
    const txIds = theirs.registers.flatMap((r) => r.transactions.map((t) => t.id));
    expect(txIds).toEqual([other['in']!.transactionId, other['corr']!.transactionId]);
    expect(theirs.events.map((e) => e.eventId)).toContain(events['otherCompany']);
    expect(theirs.vatFirstUse.map((v) => [v.rateBasisPoints, v.firstUseDate])).toEqual([
      ['1250', '2026-05-28'],
      ['2500', '2026-05-01'],
    ]);
  });
});

describe(`readSaftSnapshot — Copenhagen calendar edges in winter and on the DST change [${LEG}]`, () => {
  const window = (day: string) => readSaftSnapshot(db, { ...REQ, fromDate: day, toDate: day });
  const regA = (s: SaftSourceSnapshot) => s.registers.find((r) => r.id === ID.register)!;

  it('2026-10-25 (CEST→CET): both edge transactions inside the day, not the one after', async () => {
    const s = await window('2026-10-25');
    expect(regA(s).transactions.map((t) => [t.id, t.transDate, t.transTime])).toEqual([
      [sales['dd1']!.transactionId, '2026-10-25', '00:30:00'],
      [sales['dd2']!.transactionId, '2026-10-25', '23:30:00'],
    ]);
    const ids = new Set(s.events.map((e) => e.eventId));
    expect(ids.has(String(sales['dd1']!.eventId))).toBe(true);
    expect(ids.has(String(sales['dd2']!.eventId))).toBe(true);
    expect(ids.has(String(sales['dd3']!.eventId))).toBe(false);
    expect(ids.has(events['dstBefore']!)).toBe(false);
    expect(ids.has(events['dstCest0230']!)).toBe(true);
    expect(ids.has(events['dstCet0230']!)).toBe(true);
  });

  it('winter (CET, UTC+1): 23:30Z belongs to the next Copenhagen day', async () => {
    const s = await window('2026-12-01');
    expect(regA(s).transactions.map((t) => [t.id, t.transDate, t.transTime])).toEqual([
      [sales['ee5']!.transactionId, '2026-12-01', '00:30:00'],
    ]);
    const ids = new Set(s.events.map((e) => e.eventId));
    expect(ids.has(events['winterDayBeforeLate']!)).toBe(false);
    expect(ids.has(events['winterFirstEarly']!)).toBe(true);
    expect(ids.has(events['winterLastLate']!)).toBe(true);
    expect(ids.has(events['winterDayAfterEarly']!)).toBe(false);
  });
});

// From here on the tests tamper with the shared fixture database: keep them LAST, in this order.
describe(`readSaftSnapshot — an event naming another company's employee is refused [${LEG}]`, () => {
  it('throws rather than reading the foreign employee as "no operator" (gap F-7)', async () => {
    // `journal_event.employee_id` is a single-column FK (0001:145): the schema accepts this row.
    await appendEvent(db, 'ab5', 'report.x_generated', '2026-06-01T09:45:00.000Z', ID.register, X.otherEmployee);
    await expect(readSaftSnapshot(db, REQ)).rejects.toThrow(/names an employee of company/);
  });
});

// LAST in this file: it tampers with the shared fixture database.
describe(`readSaftSnapshot — a chain that does not walk intact is refused, not exported partially [${LEG}]`, () => {
  it('refuses when an owner edited a signed amount (message no longer re-derives)', async () => {
    await asOwnerWithJournalTriggersDisabled(db, 'journal_transaction', (owner) =>
      owner.query(`UPDATE journal_transaction SET trans_amnt_in_minor = 999900 WHERE id = $1`, [
        sales['b1']!.transactionId,
      ]),
    );
    await expect(readSaftSnapshot(db, REQ)).rejects.toThrow(/does not walk intact/);
  });
});

// After the tamper tests above, in this order. Each picks a path the earlier tampering cannot reach.
describe(`readSaftSnapshot — cross-tenant signing key and transaction joins are refused [${LEG}]`, () => {
  it('refuses a transaction signed with another company’s key (checked before the chain walk)', async () => {
    // Register A ('…-A') is read first, so its refusal fires before register B's broken chain.
    await asOwnerWithJournalTriggersDisabled(db, 'journal_transaction', (owner) =>
      owner.query(`UPDATE journal_transaction SET signing_key_id = $1 WHERE id = $2`, [
        X.otherSigningKey,
        sales['a2']!.transactionId,
      ]),
    );
    await expect(readSaftSnapshot(db, REQ)).rejects.toThrow(/signed with a key of company/);
  });

  it('refuses an event of ours that joins a transaction of another company', async () => {
    // A day with no transactions on our registers (so neither earlier tamper is reached) and no
    // foreign-employee event: only the event below is in the window.
    const day = '2026-05-29';
    const ours = await appendEvent(db, 'ab6', 'report.x_generated', '2026-05-29T10:00:00.000Z', ID.register, ID.employee);
    const theirs = other['in']!;
    // A company-B transaction pointing at our event. The schema accepts it: `event_id` is a
    // single-column FK. INSERT is what the journal permits, so no trigger bypass is needed.
    await db.query(
      `INSERT INTO journal_transaction
           (id, event_id, company_id, cash_register_id, nr, trans_id, trans_type, trans_date, trans_time,
            emp_id, trans_amnt_in_minor, trans_amnt_ex_minor, currency, amnt_tp, void_transaction,
            training_id, signature, previous_signature, signed_message, signing_key_id, chain_segment_id,
            finalised_at)
       VALUES ($1, $2, $3, $4, '99', $5, $6, '2026-05-29', '12:00:00', 'OTHER-EMP', 100, 80, 'DKK', 'C',
               false, false, 'tamper-signature', 'tamper-previous', 'tamper-message', $7, $8, $9)`,
      [
        ours,
        ours,
        X.otherCompany,
        X.otherRegister,
        ours,
        theirs.transType,
        X.otherSigningKey,
        theirs.chainSegmentId,
        new Date('2026-05-29T10:00:00.000Z'),
      ],
    );
    await expect(readSaftSnapshot(db, { ...REQ, fromDate: day, toDate: day })).rejects.toThrow(
      /joins a transaction of company/,
    );
  });
});
