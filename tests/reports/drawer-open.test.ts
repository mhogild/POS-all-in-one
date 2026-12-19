/**
 * Item 7, U-D4: drawer state + open (AC-Z.20, 21, 22, 23 open half, 54; D-649/D-650, D-659, D-720, D-749, D-755).
 * One PGlite (or the PG leg's database) per file. Operators come from the real `signIn` (synthetic PINs, TEST ONLY).
 * Double-open uses REAL `drawer.opened` events (D-785). Closes and Zs are simulated: a `drawer.closed` through U-D1's helper,
 * and a `report.z_generated` STAND-IN row (only `zNumber` is read) until U-D7b writes real ones.
 * The concurrent double-open is `it.runIf(ON_PG)`: first run and passed on Postgres 17 in CI run 50522446137, 2026-12-19.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { asEventId } from '../../src/contract/types';
import type { Db } from '../../src/db/port';
import { DrawerError } from '../../src/drawer/errors';
import { isDrawerOpenedV1 } from '../../src/drawer/payload-checks';
import { createDrawerService, isDrawerSessionOpen } from '../../src/drawer/service';
import type { DrawerClosedV1, DrawerService, OpenOrdersView } from '../../src/drawer/types';
import { appendDrawerClosed, appendDrawerOpened } from '../../src/journal/day-end-events';
import {
  createDevTestPepperPort, encodePinCredential, hashNewPin, signIn, type OperatorContext, type OperatorSessionRegistry, type PepperPort,
} from '../../src/staff';
import { createOperatorSessionRegistryWithClock } from '../../src/staff/session';
import { closeTestHandles, freshTestDb, IS_POSTGRES_LEG, type TestHandles } from '../support/db-handles';

const ON_PG = IS_POSTGRES_LEG;
const ID = {
  company: '018f7c00-00d4-7000-8000-000000000001',
  location: '018f7c00-00d4-7000-8000-000000000003',
  register: '018f7c00-00d4-7000-8000-000000000005',
  register2: '018f7c00-00d4-7000-8000-000000000006',
  anna: '018f7c00-00d4-7000-8000-000000000011',
  bo: '018f7c00-00d4-7000-8000-000000000012',
  key: '018f7c00-00d4-7000-8000-000000000021',
  segment: '018f7c00-00d4-7000-8000-000000000022',
} as const;
const PIN = '830516';
const T0 = new Date('2026-11-01T08:00:00.000Z');

let h: TestHandles;
let app: Db;
let pepper: PepperPort;
let registry: OperatorSessionRegistry;

const signedIn = async (employeeId: string, cashRegisterId: string = ID.register): Promise<OperatorContext> => {
  const r = await signIn(app, registry, { companyId: ID.company, cashRegisterId, employeeId, pin: PIN, pepper });
  if (!r.ok) throw new Error(`fixture sign-in refused: ${r.reason}`);
  return r.context;
};
const service = (over: Partial<Parameters<typeof createDrawerService>[0]> = {}): DrawerService =>
  createDrawerService({
    companyId: ID.company, cashRegisterId: ID.register, db: h.app, sessions: registry, locationId: ID.location,
    clock: () => T0, standardFloatMinor: null, openOrders: async () => noOrders, ...over,
  });
const noOrders: OpenOrdersView = { count: 0, openValueMinor: 0n, takenLegsMinor: 0n, latestStartedOrderId: null, orders: [] };

type EventRow = { event_id: string; employee_id: string; cash_register_id: string; location_id: string; event_type: string; saft_event_type: string; saft_predefined_basic_id: string | null; schema_version: number; payload: Record<string, unknown> };
const drawerRows = (): Promise<EventRow[]> =>
  h.owner.query(`SELECT event_id, employee_id, cash_register_id, location_id, event_type, saft_event_type, saft_predefined_basic_id, schema_version, payload
                   FROM journal_event WHERE event_type LIKE 'drawer.%' ORDER BY (payload->>'sessionSeq')::int NULLS LAST, recorded_at, event_id`);
const journalCount = async (): Promise<number> => Number((await h.owner.query<{ n: string }>('SELECT count(*)::text AS n FROM journal_event'))[0]?.n);
let evSeq = 0x500;
const nextId = (): string => `018f7c00-00d4-7000-8000-${String(evSeq++).padStart(12, '0')}`;

async function closeSession(sessionId: string, floatMinor: string): Promise<void> {
  const attempt = { countedMinor: floatMinor, denominations: null, expectedMinor: floatMinor, varianceMinor: '0', throughNr: null, submittedBy: ID.anna };
  const payload: DrawerClosedV1 = {
    schemaVersion: 1, sessionId, cashRegisterId: ID.register, floatMinor, countedMinor: floatMinor, denominations: null, expectedMinor: floatMinor,
    varianceMinor: '0', reasonCode: null, closedThroughNr: null, countAttempts: [attempt], heldCashLegs: [], xReportsInSession: [],
  };
  await app.transaction((tx) => appendDrawerClosed(tx, {
    eventId: asEventId(nextId()), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register, employeeId: ID.anna, occurredAt: T0,
  }, payload));
}

const credentials = new Map<string, string>();
beforeAll(async () => {
  pepper = createDevTestPepperPort({ keys: new Map([[1, Buffer.alloc(32, 0x3c)]]), currentVersion: 1, env: {} });
  for (const [employeeId, role] of [[ID.anna, 'staff'], [ID.bo, 'manager']] as const) {
    const made = await hashNewPin({ pin: PIN, confirmation: PIN, role, companyId: ID.company, employeeId }, pepper);
    if (!made.ok) throw new Error('fixture PIN refused by policy');
    credentials.set(employeeId, encodePinCredential(made.credential));
  }
});

beforeEach(async () => {
  h = await freshTestDb();
  app = h.app;
  registry = createOperatorSessionRegistryWithClock(() => T0);
  const o = h.owner;
  await o.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [ID.company, '15150044', 'TEST-ONLY U-D4 ApS']);
  await o.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [ID.location, ID.company, 'Test']);
  await o.query(
    `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
     VALUES ($1, $3, $4, 'R-1', 'SN-D4-1'), ($2, $3, $4, 'R-2', 'SN-D4-2')`, [ID.register, ID.register2, ID.company, ID.location]);
  await o.query(`INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, role) VALUES
       ($1, $3, '4401', 'Test', 'Anna', 'staff'), ($2, $3, '4402', 'Test', 'Bo', 'manager')`, [ID.anna, ID.bo, ID.company]);
  for (const employeeId of [ID.anna, ID.bo]) {
    await o.query(`INSERT INTO employee_credential (employee_id, company_id, pin_credential, set_at, must_set) VALUES ($1, $2, $3, '2026-10-01T08:00:00Z', false)`,
      [employeeId, ID.company, credentials.get(employeeId)]);
  }
});
afterEach(async () => { await closeTestHandles(); });

describe('openDrawer (AC-Z.20)', () => {
  it('writes exactly one drawer.opened: the row, every key, attributed to the (staff-role) operator', async () => {
    const anna = await signedIn(ID.anna);
    const before = await journalCount();
    const res = await service().openDrawer(anna, { floatMinor: 80000n, denominations: [{ denominationMinor: 10000, count: 8 }] });
    expect(await journalCount()).toBe(before + 1);
    const [row, ...rest] = await drawerRows();
    expect(rest).toEqual([]);
    expect(row).toMatchObject({
      event_id: res.eventId, employee_id: ID.anna, cash_register_id: ID.register, location_id: ID.location, event_type: 'drawer.opened',
      saft_event_type: 'drawer.opened', saft_predefined_basic_id: null, schema_version: 1,
    });
    expect(Object.keys(row!.payload).sort()).toEqual(['carriedInCashLegs', 'cashRegisterId', 'denominations', 'floatDeviationMinor', 'floatMinor',
      'openedAfterNr', 'periodZNumber', 'schemaVersion', 'sessionId', 'sessionSeq', 'standardFloatMinor']);
    expect(row!.payload).toMatchObject({ schemaVersion: 1, sessionSeq: 1, periodZNumber: 1, cashRegisterId: ID.register, floatMinor: '80000',
      denominations: [{ denominationMinor: 10000, count: 8 }], openedAfterNr: null, carriedInCashLegs: [], standardFloatMinor: null, floatDeviationMinor: null });
    expect(isDrawerOpenedV1(row!.payload)).toBe(true);
    expect(res.payload).toEqual(row!.payload);
  });

  it('a manager may open too; a total-only float stores denominations null', async () => {
    const res = await service().openDrawer(await signedIn(ID.bo), { floatMinor: 0n });
    expect(res.payload.denominations).toBeNull();
    expect((await drawerRows())[0]?.employee_id).toBe(ID.bo);
  });

  it('openedAfterNr is the register\'s highest nr by numeric order (10 > 9 > 2), not text order', async () => {
    const o = h.owner;
    await o.query(`INSERT INTO signing_key (id, company_id, cash_register_id, key_version, certificate_pem, valid_from, valid_to)
                   VALUES ($1, $2, $3, 1, 'TEST-ONLY', '2024-01-01T00:00:00Z', NULL)`, [ID.key, ID.company, ID.register]);
    await o.query(`INSERT INTO chain_segment (id, company_id, cash_register_id, signing_key_id, seed_signature, opened_at)
                   VALUES ($1, $2, $3, $4, 'seed', '2024-01-01T00:00:00Z')`, [ID.segment, ID.company, ID.register, ID.key]);
    for (const [i, nr] of ['2', '10', '9'].entries()) {
      const eid = nextId();
      await o.query(`INSERT INTO journal_event (event_id, company_id, location_id, cash_register_id, employee_id, event_type, occurred_at, payload, schema_version, saft_event_type)
                     VALUES ($1, $2, $3, $4, $5, 'sale.finalised', $6, '{}'::jsonb, 1, 'sale.finalised')`, [eid, ID.company, ID.location, ID.register, ID.anna, T0]);
      await o.query(`INSERT INTO journal_transaction
          (id, event_id, company_id, cash_register_id, nr, trans_id, trans_type, trans_date, trans_time, emp_id, trans_amnt_in_minor, trans_amnt_ex_minor,
           currency, amnt_tp, void_transaction, training_id, signature, previous_signature, signed_message, signing_key_id, chain_segment_id, finalised_at)
          VALUES ($1, $1, $2, $3, $4, $5, 'sale', '2026-11-01', '09:00:00', '4401', 100, 80, 'DKK', 'C', false, false, $6, $7, 'm', $8, $9, $10)`,
        [eid, ID.company, ID.register, nr, `T-${nr}`, `sig-${i}`, `prev-${i}`, ID.key, ID.segment, T0]);
    }
    const res = await service().openDrawer(await signedIn(ID.anna), { floatMinor: 50000n });
    expect(res.payload.openedAfterNr).toBe('10');
  });

  it('carriedInCashLegs: the CASH legs of the open orders only, amounts as text', async () => {
    const leg = (id: string, paymentType: string, amountMinor: bigint) => ({ legEventId: id, saleEventId: nextId(), paymentType, amountMinor });
    const a = leg(nextId(), 'CASH', 5000n);
    const view: OpenOrdersView = { ...noOrders, count: 1, orders: [{ orderId: 'o1', active: false, legs: [a, leg(nextId(), 'CARD_MANUAL', 900n)] }] };
    const res = await service({ openOrders: async () => view }).openDrawer(await signedIn(ID.anna), { floatMinor: 10000n });
    expect(res.payload.carriedInCashLegs).toEqual([{ legEventId: a.legEventId, saleEventId: a.saleEventId, amountMinor: '5000' }]);
  });

  it('the open-orders reader sees the transaction handle, not the root driver', async () => {
    let seen: Db | null = null;
    await service({ openOrders: async (db) => { seen = db; return noOrders; } }).openDrawer(await signedIn(ID.anna), { floatMinor: 0n });
    expect(seen).not.toBeNull();
    expect(typeof (seen as unknown as { close?: unknown }).close).not.toBe('function');
  });
});

describe('one session at a time (AC-Z.21) and numbering (D-659)', () => {
  it('a second open is refused drawer-already-open and writes nothing', async () => {
    const svc = service();
    const anna = await signedIn(ID.anna);
    await svc.openDrawer(anna, { floatMinor: 80000n });
    const before = await journalCount();
    const err = await svc.openDrawer(anna, { floatMinor: 80000n }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DrawerError);
    expect(err).toMatchObject({ code: 'drawer-already-open', messageDa: 'Kassen er allerede åben.' });
    expect(await journalCount()).toBe(before);
    expect((await drawerRows()).length).toBe(1);
  });

  it('sessionSeq counts per register across closes; periodZNumber = last zNumber + 1 (1 when there is no Z)', async () => {
    const svc = service();
    const anna = await signedIn(ID.anna);
    const first = await svc.openDrawer(anna, { floatMinor: 80000n });
    expect([first.payload.sessionSeq, first.payload.periodZNumber]).toEqual([1, 1]);
    await closeSession(first.payload.sessionId, '80000');
    const second = await svc.openDrawer(anna, { floatMinor: 60000n });
    expect([second.payload.sessionSeq, second.payload.periodZNumber]).toEqual([2, 1]);   // same period: no Z between
    await closeSession(second.payload.sessionId, '60000');
    // STAND-IN Z (only zNumber is read); a Z of ANOTHER register must not count.
    for (const [reg, z] of [[ID.register, 3], [ID.register2, 9]] as const) {
      await h.owner.query(`INSERT INTO journal_event (event_id, company_id, location_id, cash_register_id, employee_id, event_type, occurred_at, payload, schema_version, saft_event_type)
                           VALUES ($1, $2, $3, $4, $5, 'report.z_generated', $6, $7::jsonb, 1, 'report.z_generated')`,
        [nextId(), ID.company, ID.location, reg, ID.anna, T0, JSON.stringify({ zNumber: z })]);
    }
    const third = await svc.openDrawer(anna, { floatMinor: 60000n });
    expect([third.payload.sessionSeq, third.payload.periodZNumber]).toEqual([3, 4]);
  });

  it('another register\'s sessions do not count and do not block (a second service on register 2)', async () => {
    const anna1 = await signedIn(ID.anna);
    await service().openDrawer(anna1, { floatMinor: 80000n });
    const anna2 = await signedIn(ID.anna, ID.register2);
    const r2 = await service({ cashRegisterId: ID.register2 }).openDrawer(anna2, { floatMinor: 20000n });
    expect(r2.payload).toMatchObject({ sessionSeq: 1, cashRegisterId: ID.register2 });
  });

  it('serialisation: two concurrent opens on PGlite produce exactly one event (the single connection queues them; the lock is the PG proof)', async () => {
    const svc = service();
    const anna = await signedIn(ID.anna);
    const out = await Promise.allSettled([svc.openDrawer(anna, { floatMinor: 50000n }), svc.openDrawer(anna, { floatMinor: 50000n })]);
    expect(out.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((out.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason).toMatchObject({ code: 'drawer-already-open' });
    expect((await drawerRows()).length).toBe(1);
  });

  it.runIf(ON_PG)('[PG] concurrent opens through two service instances: exactly one drawer.opened', async () => {
    const a = await signedIn(ID.anna);
    const out = await Promise.allSettled([service().openDrawer(a, { floatMinor: 50000n }), service().openDrawer(a, { floatMinor: 50000n })]);
    expect(out.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((await drawerRows()).length).toBe(1);
  });

  it('the serial runner wraps the write', async () => {
    let calls = 0;
    await service({ serial: async (fn) => { calls += 1; return fn(); } }).openDrawer(await signedIn(ID.anna), { floatMinor: 0n });
    expect(calls).toBe(1);
  });
});

describe('attribution and register (D-749)', () => {
  it('a context minted for register B is refused context-mismatch by register A\'s service; nothing is written', async () => {
    const onB = await signedIn(ID.anna, ID.register2);
    const before = await journalCount();
    await expect(service().openDrawer(onB, { floatMinor: 0n })).rejects.toMatchObject({ code: 'context-mismatch' });
    await expect(service().state(onB)).rejects.toMatchObject({ code: 'context-mismatch' });
    expect(await journalCount()).toBe(before);
  });

  it('an ended operator context (replaced by another sign-in on the register) is refused session-ended', async () => {
    const anna = await signedIn(ID.anna);
    await signedIn(ID.bo);
    const before = await journalCount();
    await expect(service().openDrawer(anna, { floatMinor: 0n })).rejects.toMatchObject({ code: 'session-ended' });
    expect(await journalCount()).toBe(before);
  });

  it('a look-alike object is refused; the employee is never taken from the input', async () => {
    const fake = { companyId: ID.company, cashRegisterId: ID.register, employeeId: ID.bo, empId: '4402', role: 'manager' } as unknown as OperatorContext;
    await expect(service().openDrawer(fake, { floatMinor: 0n })).rejects.toMatchObject({ code: 'not-an-operator-context' });
    const anna = await signedIn(ID.anna);
    await expect(service().openDrawer({ ...anna } as OperatorContext, { floatMinor: 0n })).rejects.toMatchObject({ code: 'not-an-operator-context' });
    await expect(service().openDrawer(anna, { floatMinor: 0n, employeeId: ID.bo } as never)).rejects.toMatchObject({ code: 'invalid-input' });
  });
});

describe('cash amounts and denominations (AC-Z.23)', () => {
  it.each([
    ['1 000,25 kr', 100025n, undefined, 'not-a-cash-amount'],
    ['negative', -50n, undefined, 'not-a-cash-amount'],
    ['a JS number', 50000 as unknown as bigint, undefined, 'invalid-input'],
    ['25-øre denomination', 50n, [{ denominationMinor: 25, count: 1 }], 'invalid-denomination'],
    ['denomination repeated', 100n, [{ denominationMinor: 50, count: 1 }, { denominationMinor: 50, count: 1 }], 'invalid-denomination'],
    ['sum mismatch', 10000n, [{ denominationMinor: 5000, count: 1 }], 'denomination-sum-mismatch'],
    ['explicit denominations: null', 0n, null, 'invalid-input'],
    ['negative count', 0n, [{ denominationMinor: 50, count: -1 }], 'invalid-input'],
    ['fractional count', 25n * 2n, [{ denominationMinor: 50, count: 1.5 }], 'invalid-input'],
    ['extra key on an entry', 50n, [{ denominationMinor: 50, count: 1, note: 'x' }], 'invalid-input'],
  ])('%s is refused %s-style and nothing is written', async (_n, floatMinor, denominations, code) => {
    const anna = await signedIn(ID.anna);
    const before = await journalCount();
    const err = await service().openDrawer(anna, { floatMinor, denominations: denominations as never }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DrawerError);
    expect((err as DrawerError).code).toBe(code);
    expect((err as DrawerError).messageDa.length).toBeGreaterThan(0);
    expect(await journalCount()).toBe(before);
  });

  it('every coin and note is accepted; an empty breakdown for a zero float is stored as []', async () => {
    const all = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000].map((d) => ({ denominationMinor: d, count: 1 }));
    const sum = BigInt(all.reduce((s, d) => s + d.denominationMinor, 0));
    const svc = service();
    const anna = await signedIn(ID.anna);
    const r1 = await svc.openDrawer(anna, { floatMinor: sum, denominations: all });
    expect(r1.payload.denominations).toEqual(all);
    await closeSession(r1.payload.sessionId, sum.toString());
    expect((await svc.openDrawer(anna, { floatMinor: 0n, denominations: [] })).payload.denominations).toEqual([]);
  });
});

describe('standard float (D-720, D-766, D-709)', () => {
  it('standard 1 000,00 and float 800,00 journals floatDeviationMinor -20000, and never refuses', async () => {
    const res = await service({ standardFloatMinor: 100000n }).openDrawer(await signedIn(ID.anna), { floatMinor: 80000n });
    expect(res.payload).toMatchObject({ standardFloatMinor: '100000', floatDeviationMinor: '-20000', floatMinor: '80000' });
  });
  it('a surplus is a positive deviation; an exact float is "0"; no standard leaves both null', async () => {
    const svc = service({ standardFloatMinor: 100000n });
    const anna = await signedIn(ID.anna);
    const a = await svc.openDrawer(anna, { floatMinor: 105000n });
    expect(a.payload.floatDeviationMinor).toBe('5000');
    await closeSession(a.payload.sessionId, '105000');
    expect((await svc.openDrawer(anna, { floatMinor: 100000n })).payload.floatDeviationMinor).toBe('0');
  });
  it('a standard that is not a multiple of 50 is refused at construction', () => {
    expect(() => service({ standardFloatMinor: 125n })).toThrow(DrawerError);
    expect(() => service({ standardFloatMinor: -50n })).toThrow(DrawerError);
  });
  it('a malformed register or company id is refused at construction', () => {
    expect(() => service({ cashRegisterId: 'reg-1' })).toThrow(DrawerError);
  });
});

describe('state (AC-Z.22, AC-Z.24 shape) and isDrawerSessionOpen', () => {
  it('closed -> open -> closed, derived from the journal; the view never carries an expected figure', async () => {
    const svc = service();
    const anna = await signedIn(ID.anna);
    expect(await svc.state(anna)).toEqual({ open: false, sessionId: null, sessionSeq: null, openedBy: null, floatMinor: null });
    expect(await isDrawerSessionOpen(app, { companyId: ID.company, cashRegisterId: ID.register })).toBe(false);
    const r = await svc.openDrawer(anna, { floatMinor: 80000n });
    const view = await svc.state(anna);
    expect(view).toEqual({ open: true, sessionId: r.payload.sessionId, sessionSeq: 1, openedBy: ID.anna, floatMinor: 80000n });
    expect(Object.keys(view).sort()).toEqual(['floatMinor', 'open', 'openedBy', 'sessionId', 'sessionSeq']);
    expect(await isDrawerSessionOpen(app, { companyId: ID.company, cashRegisterId: ID.register })).toBe(true);
    expect(await isDrawerSessionOpen(app, { companyId: ID.company, cashRegisterId: ID.register2 })).toBe(false);
    await closeSession(r.payload.sessionId, '80000');
    expect((await svc.state(anna)).open).toBe(false);
    expect(await isDrawerSessionOpen(app, { companyId: ID.company, cashRegisterId: ID.register })).toBe(false);
  });

  it('isDrawerSessionOpen writes nothing', async () => {
    const before = await journalCount();
    await isDrawerSessionOpen(app, { companyId: ID.company, cashRegisterId: ID.register });
    expect(await journalCount()).toBe(before);
  });

  it('two unpaired opens are drawer-state-inconsistent (never guessed), for state, the gate and a new open', async () => {
    const mk = (seq: number) => ({
      schemaVersion: 1 as const, sessionId: nextId(), sessionSeq: seq, periodZNumber: 1, cashRegisterId: ID.register, floatMinor: '0', denominations: null,
      openedAfterNr: null, carriedInCashLegs: [], standardFloatMinor: null, floatDeviationMinor: null,
    });
    for (const seq of [1, 2]) {
      await app.transaction((tx) => appendDrawerOpened(tx, {
        eventId: asEventId(nextId()), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register, employeeId: ID.anna, occurredAt: T0,
      }, mk(seq)));
    }
    const anna = await signedIn(ID.anna);
    const q = { companyId: ID.company, cashRegisterId: ID.register };
    await expect(isDrawerSessionOpen(app, q)).rejects.toMatchObject({ code: 'drawer-state-inconsistent' });
    await expect(service().state(anna)).rejects.toMatchObject({ code: 'drawer-state-inconsistent' });
    const before = await journalCount();
    await expect(service().openDrawer(anna, { floatMinor: 0n })).rejects.toMatchObject({ code: 'drawer-state-inconsistent' });
    expect(await journalCount()).toBe(before);
  });

  describe('drawer-state-inconsistent (D-827), each case on its own', () => {
    const opened = (seq: number, sessionId = nextId()) => ({
      schemaVersion: 1 as const, sessionId, sessionSeq: seq, periodZNumber: 1, cashRegisterId: ID.register, floatMinor: '0', denominations: null,
      openedAfterNr: null, carriedInCashLegs: [], standardFloatMinor: null, floatDeviationMinor: null,
    });
    const put = async (seq: number, close: boolean): Promise<void> => {
      const p = opened(seq);
      await app.transaction((tx) => appendDrawerOpened(tx, {
        eventId: asEventId(nextId()), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register, employeeId: ID.anna, occurredAt: T0,
      }, p));
      if (close) await closeSession(p.sessionId, '0');
    };
    const q = { companyId: ID.company, cashRegisterId: ID.register };
    const expectRefused = async (): Promise<void> => {
      const anna = await signedIn(ID.anna);
      await expect(isDrawerSessionOpen(app, q)).rejects.toMatchObject({ code: 'drawer-state-inconsistent' });
      await expect(service().state(anna)).rejects.toMatchObject({ code: 'drawer-state-inconsistent' });
      const before = await journalCount();
      await expect(service().openDrawer(anna, { floatMinor: 0n })).rejects.toMatchObject({ code: 'drawer-state-inconsistent' });
      expect(await journalCount()).toBe(before);
    };
    it('a tie at the top (both closed, so nothing else is wrong)', async () => { await put(1, true); await put(2, true); await put(2, true); await expectRefused(); });
    it('a duplicate further down (all closed)', async () => { await put(1, true); await put(1, true); await put(2, true); await expectRefused(); });
    it('an unpaired older open while the latest is closed', async () => { await put(1, false); await put(2, true); await expectRefused(); });
    it('a non-numeric sessionSeq is an inconsistency, not a driver error', async () => {
      await h.owner.query(`INSERT INTO journal_event (event_id, company_id, location_id, cash_register_id, employee_id, event_type, occurred_at, payload, schema_version, saft_event_type)
                           VALUES ($1, $2, $3, $4, $5, 'drawer.opened', $6, '{"sessionSeq":"abc"}'::jsonb, 1, 'drawer.opened')`,
        [nextId(), ID.company, ID.location, ID.register, ID.anna, T0]);
      await expectRefused();
    });
    it('eleven sessions order numerically (the 11th derives its seq from 10, not from the text-max 9)', async () => {
      // B-U-D4 R-N1: looping to 10 never exercises "10 > 9" — a text-ordered max over '1'…'10' is '9',
      // which still yields seq 10. The 11th open only gets sessionSeq 11 if the max is numeric.
      const svc = service();
      const anna = await signedIn(ID.anna);
      for (let i = 1; i <= 11; i += 1) { const r = await svc.openDrawer(anna, { floatMinor: 0n }); expect(r.payload.sessionSeq).toBe(i); await closeSession(r.payload.sessionId, '0'); }
    });
  });

  it('count and close have bodies since U-D5b: with no open session both are drawer-not-open (their behaviour: drawer-count-close.test.ts)', async () => {
    const anna = await signedIn(ID.anna);
    await expect(service().submitCount(anna, { countedMinor: 0n })).rejects.toMatchObject({ code: 'drawer-not-open' });
    await expect(service().confirmClose(anna, {})).rejects.toMatchObject({ code: 'drawer-not-open' });
  });
});
