/**
 * Item 7, U-D7b: the X and Z writers (AC-Z.32, 35, 39, 41, 46-V1, 47-GA; AC-Z.21/22; D-706, D-748, D-939…D-945). ONE PGlite per file (the
 * checkout harness). Real sales through `sell`, the real drawer service for open/count/close, the real operator sign-in. The last describe tampers
 * with the journal (owner bypass on PGlite) and therefore runs LAST. Nothing here runs on Postgres (PG17-unproven, D-224); the PG race is
 * `it.runIf(ON_PG)` and has never run.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { cashPort, manualCardPort, toFinalisePayments, type TenderLeg } from '../../src/checkout/payment';
import { asEventId, asTransId, type MinorUnits } from '../../src/contract/types';
import { createReportService } from '../../src/day-end/report-service';
import { listOpenOrders } from '../../src/drawer/open-orders-interim';
import { createDrawerService } from '../../src/drawer/service';
import { deriveDrawerState } from '../../src/drawer/state';
import type { OpenOrdersView } from '../../src/drawer/types';
import { NR_DESC } from '../../src/journal/repository';
import { computePeriodReport, DayEndReportError } from '../../src/reports/day-end';
import { ZReportError } from '../../src/reports/errors';
import { isXReportV1, isZReportV1 } from '../../src/reports/period-payload-checks';
import type { XReportV1, ZReportV1 } from '../../src/reports/period-types';
import { harness, type Harness } from '../checkout/checkout-fixture';
import { sell } from '../core/correction-fixture';
import { aSale, closeAll, eventId, ID, REGISTER_ID_B } from '../core/finalise-fixture';
import { ensureCredential } from '../support/authority';
import { asOwnerWithJournalTriggersDisabled } from '../support/journal-tamper';
import { ON_PG } from '../sync/verify-batch-fixtures';

afterAll(closeAll);

const REG = { companyId: ID.company, cashRegisterId: ID.register } as const;
const STAFF = ID.employee;                                                    // role staff: GA lets it issue (AC-Z.47-GA)
const T0 = new Date('2026-11-01T08:00:00.000Z');
const RQ = { employeeId: '018f7b00-0004-7000-8000-0000000000ab', empId: '9002' } as const;

let h: Harness;
let n = 0x700;
let orders: OpenOrdersView | null = null;
const nextId = (): ReturnType<typeof eventId> => eventId((n++).toString(16));
const m = (x: bigint): MinorUnits => x as MinorUnits;
const reader = async (db: Parameters<typeof listOpenOrders>[0], q: Parameters<typeof listOpenOrders>[1]): Promise<OpenOrdersView> => orders ?? listOpenOrders(db, q);
const oneOrder = (id: string): OpenOrdersView => ({ count: 1, openValueMinor: 0n, takenLegsMinor: 0n, latestStartedOrderId: id, orders: [{ orderId: id, active: false, legs: [] }] });

let drawer: ReturnType<typeof createDrawerService>;
let rpt: ReturnType<typeof createReportService>;
const signed = (employeeId = STAFF, cashRegisterId = ID.register) => h.kit.signInAs({ companyId: ID.company, cashRegisterId, employeeId });
const gx = async () => rpt.generateX(await signed());
const gz = async () => rpt.generateZ(await signed());
const open = async (floatMinor: bigint) => drawer.openDrawer(await signed(), { floatMinor });
async function closeClean(): Promise<void> {
  const probe = await drawer.submitCount(await signed(), { countedMinor: 0n });
  await drawer.submitCount(await signed(), { countedMinor: probe.expectedMinor });
  await drawer.confirmClose(await signed(), {});
}
async function leg(kind: 'cash' | 'card', due: bigint): Promise<TenderLeg[]> {
  const c = { dueInclMinor: m(due), currency: 'DKK', saleEventId: nextId() } as const;
  const r = kind === 'cash' ? await cashPort().tender({ method: 'cash' }, c) : await manualCardPort().tender({ method: 'card-manual', confirmation: 'approved' }, c);
  if (r.status !== 'approved') throw new Error('declined');
  return [...r.legs];
}
async function saleOf(due: bigint, kind: 'cash' | 'card' = 'cash') {
  const ex = due - (due + 2n) / 5n;
  const id = nextId();
  return sell(h.db, aSale({
    ...RQ, eventId: id, transId: asTransId(String(id)), transAmntInMinor: m(due), transAmntExMinor: m(ex),
    lines: [{ nr: '1', lineId: `L-${due}`, lineType: 'article', description: 'Kaffe', lineAmntInMinor: m(due), lineAmntExMinor: m(ex), qnt: '1.000000', artId: 'COFFEE', taxRule: aSale().lines[0]!.taxRule }],
    payments: toFinalisePayments(await leg(kind, due), '1002'),
  }));
}
const count = async (type: 'report.x_generated' | 'report.z_generated', register: string = ID.register): Promise<number> =>
  Number((await h.db.query<{ n: string }>(`SELECT count(*)::text AS n FROM journal_event WHERE event_type = $1 AND cash_register_id = $2`, [type, register]))[0]!.n);
const dayEndRows = async (): Promise<number> =>
  Number((await h.db.query<{ n: string }>(`SELECT count(*)::text AS n FROM journal_event WHERE event_type IN ('report.x_generated','report.z_generated','drawer.opened','drawer.closed')`))[0]!.n);
const maxNr = async (): Promise<string> => (await h.db.query<{ nr: string }>(`SELECT nr FROM journal_transaction WHERE cash_register_id = $1 ORDER BY ${NR_DESC} LIMIT 1`, [ID.register]))[0]!.nr;
async function refusal(p: Promise<unknown>): Promise<unknown> { try { await p; } catch (e) { return e; } throw new Error('expected a refusal'); }

beforeAll(async () => {
  h = await harness();
  drawer = createDrawerService({ ...REG, db: h.db, sessions: h.kit.registry, locationId: ID.location, clock: () => T0, standardFloatMinor: null, openOrders: reader });
  rpt = createReportService({ ...REG, db: h.db, sessions: h.kit.registry, locationId: ID.location, clock: () => T0, openOrders: reader });
  await h.db.query(
    `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, role, created_at) VALUES ($1, $2, $3, 'Test', 'Anmoder', 'staff', '2026-05-01T08:00:00Z')`,
    [RQ.employeeId, ID.company, RQ.empId]);
  await ensureCredential(h.db, ID.company, RQ.employeeId, 'staff');
  await h.db.query(
    `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number) VALUES ($1, $2, $3, $4, 'SN-0002')`,
    [ID.registerB, ID.company, ID.location, REGISTER_ID_B]);
}, 240_000);

describe('a full day: open, sell, X, Z refused over the open drawer, X, count, close, Z, sale, X (AC-Z.32, 39, 41, 48 sequence)', () => {
  let x1: { eventId: string; payload: XReportV1 }; let z1: { eventId: string; payload: ZReportV1 };
  it('an X mid-day passes the strict checks, is numbered 1, names the open session and moves nothing', async () => {
    await saleOf(1000n);                                            // outside any session
    await open(10000n);
    await saleOf(4500n); await saleOf(2000n, 'card');
    const before = await deriveDrawerState(h.db, REG);
    x1 = await gx();
    expect(isXReportV1(x1.payload)).toBe(true);
    expect(x1.payload).toMatchObject({ xNumber: 1, periodZNumber: 1, fromNrExclusive: null, throughNr: await maxNr(), drawerSessionId: before.latest!.opened.sessionId });
    expect(await deriveDrawerState(h.db, REG)).toEqual(before);     // AC-Z.39: the drawer is unchanged
    expect(await count('report.z_generated')).toBe(0);
    const [row] = await h.db.query<{ employee_id: string; payload: unknown; saft_event_type: string }>(`SELECT employee_id, payload, saft_event_type FROM journal_event WHERE event_id = $1`, [x1.eventId]);
    expect(row).toMatchObject({ employee_id: STAFF, saft_event_type: 'report.x_generated' });
    expect(row!.payload).toEqual(JSON.parse(JSON.stringify(x1.payload)));
  });
  it('a second X is numbered 2', async () => {
    expect((await gx()).payload.xNumber).toBe(2);
  });
  it('a Z over the open drawer is refused drawer-open with the Danish string, and nothing is written', async () => {
    const rows = await dayEndRows();
    const e = await refusal(gz());
    expect(e).toBeInstanceOf(DayEndReportError);
    expect(e).toMatchObject({ code: 'drawer-open', messageDa: 'Tæl kassen før Z-rapporten.' });
    expect(await dayEndRows()).toBe(rows);
    expect(await count('report.z_generated')).toBe(0);
  });
  it('after the close the Z is written: zNumber 1, whole register, the close lists both Xs, strict, employee on the row', async () => {
    await closeClean();
    z1 = await gz();
    expect(isZReportV1(z1.payload)).toBe(true);
    expect(z1.payload).toMatchObject({ zNumber: 1, periodZNumber: 1, fromNrExclusive: null, throughNr: await maxNr(), openCashBoxCount: 1 });
    expect(await count('report.z_generated')).toBe(1);
    expect(z1.payload.drawerSessions[0]!.xReportsInSession).toHaveLength(2);
    expect((await deriveDrawerState(h.db, REG)).open).toBe(false);
    const [row] = await h.db.query<{ employee_id: string }>(`SELECT employee_id FROM journal_event WHERE event_id = $1`, [z1.eventId]);
    expect(row!.employee_id).toBe(STAFF);
  });
  it('the event sequence in journal order is drawer.opened, report.x_generated x2, drawer.closed, report.z_generated', async () => {
    const seq = await h.db.query<{ event_type: string }>(
      `SELECT event_type FROM journal_event WHERE event_type IN ('report.x_generated','report.z_generated','drawer.opened','drawer.closed') AND cash_register_id = $1 ORDER BY recorded_at, event_id`, [ID.register]);
    expect(seq.map((r) => r.event_type)).toEqual(['drawer.opened', 'report.x_generated', 'report.x_generated', 'drawer.closed', 'report.z_generated']);
  });
  it('a sale after the Z lands in the next period, and the X numbering restarts at 1 (AC-Z.41)', async () => {
    const zThrough = z1.payload.throughNr!;
    await saleOf(3000n);
    const x = (await gx()).payload;
    expect(x).toMatchObject({ xNumber: 1, periodZNumber: 2, fromNrExclusive: zThrough, drawerSessionId: null });
    expect(x.throughNr).toBe(await maxNr());
    expect(x.totals.length).toBe(1);
    expect(x.totals[0]!.sales.count).toBe(1);
    expect((await gx()).payload.xNumber).toBe(2);
  });
});

describe('Z refusals write nothing', () => {
  it('open orders refuse the Z naming the order, with the drawer closed (AC-Z.46-V1)', async () => {
    orders = oneOrder('order-42');
    const rows = await dayEndRows();
    const e = await refusal(gz());
    expect(e).toBeInstanceOf(DayEndReportError);
    expect(e).toMatchObject({ code: 'open-order', messageDa: 'Der er en åben ordre. Afslut eller ryd den før dagsafslutning.' });
    expect((e as Error).message).toContain('order-42');
    expect(await dayEndRows()).toBe(rows);
    // The X is not refused by an open order (AC-Z.39) and reports it.
    const x = (await gx()).payload;
    expect(x.openOrders.count).toBe(1);
    orders = null;
  });
  it('the drawer outranks the order: both present -> drawer-open', async () => {
    await open(5000n);
    orders = oneOrder('order-43');
    expect(await refusal(gz())).toMatchObject({ code: 'drawer-open' });
    orders = null;
    await closeClean();
  });
  it('generateZ takes no input', async () => {
    const op = await signed();
    expect(await refusal(rpt.generateZ(op, { grant: 'x' } as never))).toMatchObject({ code: 'invalid-input' });
    expect(await refusal(rpt.generateZ(op, [] as never))).toMatchObject({ code: 'invalid-input' });
  });
});

describe('Z numbering, empty periods and who may issue', () => {
  it('Zs run 1, 2, 3, 4 with fromNrExclusive = the previous throughNr; the period with no sale between is an empty-period Z (D-706, D-942)', async () => {
    const a = await gz();                                          // the period holds the sale made after Z1
    const b = await gz();                                          // nothing new
    const c = await gz();
    expect([a.payload.zNumber, b.payload.zNumber, c.payload.zNumber]).toEqual([2, 3, 4]);
    expect(b.payload).toMatchObject({ fromNrExclusive: a.payload.throughNr, throughNr: a.payload.throughNr, firstNr: null, lastNr: null, totals: [], tenders: [], transDates: [] });
    expect(c.payload.fromNrExclusive).toBe(b.payload.throughNr);
    expect(c.payload.grandTotals).toEqual(a.payload.grandTotals);   // nothing moves on an empty period
    expect(c.payload.grandTotalCheck.every((g) => g.ok)).toBe(true);
    expect(await count('report.z_generated')).toBe(4);
  });
  it('a staff-role operator may issue (GA); an operator signed in on another register is refused (D-749)', async () => {
    const role = (await h.db.query<{ role: string }>(`SELECT role FROM employee WHERE id = $1`, [STAFF]))[0]!.role;
    expect(role).toBe('staff');
    const other = await h.kit.signInAs({ companyId: ID.company, cashRegisterId: ID.registerB, employeeId: STAFF });
    const rows = await dayEndRows();
    await expect(rpt.generateZ(other)).rejects.toMatchObject({ code: 'context-mismatch' });
    await expect(rpt.generateX(other)).rejects.toMatchObject({ code: 'context-mismatch' });
    expect(await dayEndRows()).toBe(rows);
  });
  it('a register that never traded may issue an X and a Z (P-9)', async () => {
    const b = createReportService({ companyId: ID.company, cashRegisterId: ID.registerB, db: h.db, sessions: h.kit.registry, locationId: ID.location, clock: () => T0 });
    const op = await h.kit.signInAs({ companyId: ID.company, cashRegisterId: ID.registerB, employeeId: STAFF });
    const x = (await b.generateX(op)).payload;
    expect(x).toMatchObject({ xNumber: 1, throughNr: null, totals: [], grandTotals: [] });
    const z = (await b.generateZ(await h.kit.signInAs({ companyId: ID.company, cashRegisterId: ID.registerB, employeeId: STAFF }))).payload;
    expect(z).toMatchObject({ zNumber: 1, fromNrExclusive: null, throughNr: null });
    expect((await b.generateZ(await h.kit.signInAs({ companyId: ID.company, cashRegisterId: ID.registerB, employeeId: STAFF }))).payload.zNumber).toBe(2);
  });
});

describe('the lock (AC-Z.35)', () => {
  it('two concurrent Zs from two service instances (no shared serial), one operator context: both are written, consecutive, the second an empty-period Z', async () => {
    const other = createReportService({ ...REG, db: h.db, sessions: h.kit.registry, locationId: ID.location, clock: () => T0, openOrders: reader });
    const last = Number((await h.db.query<{ z: string }>(`SELECT max((payload->>'zNumber')::int)::text AS z FROM journal_event WHERE event_type = 'report.z_generated' AND cash_register_id = $1`, [ID.register]))[0]!.z);
    const op = await signed();
    const r = await Promise.all([rpt.generateZ(op), other.generateZ(op)]);
    expect(r.map((x) => x.payload.zNumber).sort((a, b) => a - b)).toEqual([last + 1, last + 2]);
    const [first, second] = [...r].sort((a, b) => a.payload.zNumber - b.payload.zNumber);
    expect(second!.payload.fromNrExclusive).toBe(first!.payload.throughNr);
    expect(second!.payload).toMatchObject({ firstNr: null, lastNr: null, totals: [] });
    expect(await count('report.z_generated')).toBe(last + 2);
    // PGlite is ONE connection: this proves the two calls serialise and number correctly, NOT that lockCompanyCounter blocks (U-D2's PG-only test, never run).
  });
  it.runIf(ON_PG)('[PG, PG17-UNPROVEN, never run] five concurrent Zs on separate pooled connections come out as five consecutive Zs', async () => {
    const svcs = Array.from({ length: 5 }, () => createReportService({ ...REG, db: h.db, sessions: h.kit.registry, locationId: ID.location, clock: () => T0, openOrders: reader }));
    const last = Number((await h.db.query<{ z: string }>(`SELECT max((payload->>'zNumber')::int)::text AS z FROM journal_event WHERE event_type = 'report.z_generated' AND cash_register_id = $1`, [ID.register]))[0]!.z);
    const op = await signed();
    const r = await Promise.all(svcs.map((s) => s.generateZ(op)));
    expect(r.map((x) => x.payload.zNumber).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5].map((k) => last + k));
  });
});

describe('computePeriodReport (the pure composition)', () => {
  it('equals an X at the same journal state minus xNumber, drawerSessionId and the constants; a wrong openSessionId is refused', async () => {
    await saleOf(900n);
    const x = (await gx()).payload;
    const body = await h.db.transaction((tx) => computePeriodReport(tx, { ...REG, openOrders: { count: 0, openValueMinor: 0n, takenLegsMinor: 0n, latestStartedOrderId: null, orders: [] }, openSessionId: null }));
    const { xNumber: _x, drawerSessionId: _d, schemaVersion: _s, contentVersion: _c, provisional: _p, ...expected } = x;
    void [_x, _d, _s, _c, _p];
    expect(body).toEqual(expected);
    await expect(h.db.transaction((tx) => computePeriodReport(tx, { ...REG, openOrders: { count: 0, openValueMinor: 0n, takenLegsMinor: 0n, latestStartedOrderId: null, orders: [] }, openSessionId: 'nope' })))
      .rejects.toMatchObject({ code: 'period-state-inconsistent' });
  });
});

describe('errors propagate unchanged (D-938)', () => {
  it('a planted unknown payment type -> ZReportError unknown-payment-type from generateZ and generateX; the journal is unchanged; fixed once the type is known', async () => {
    await saleOf(1100n);
    const [row] = await h.db.query<{ transaction_id: string }>(
      `SELECT p.transaction_id FROM transaction_payment p JOIN journal_transaction t ON t.id = p.transaction_id
        WHERE t.cash_register_id = $1 AND p.payment_type = 'CASH' AND t.training_id = false AND t.void_transaction = false ORDER BY char_length(t.nr) DESC, t.nr COLLATE "C" DESC LIMIT 1`, [ID.register]);
    const plant = async (type: string): Promise<void> => {
      await h.db.query('ALTER TABLE transaction_payment DISABLE TRIGGER ALL');
      await h.db.query(`UPDATE transaction_payment SET payment_type = $2 WHERE transaction_id = $1`, [row!.transaction_id, type]);
      await h.db.query('ALTER TABLE transaction_payment ENABLE TRIGGER ALL');
    };
    await plant('MOBILEPAY');
    try {
      const rows = await dayEndRows();
      for (const call of [gz, gx]) {
        const e = await refusal(call());
        expect(e).toBeInstanceOf(ZReportError);
        expect(e).toMatchObject({ code: 'unknown-payment-type' });
      }
      expect(await dayEndRows()).toBe(rows);
    } finally { await plant('CASH'); }
    expect((await gx()).payload.xNumber).toBeGreaterThan(0);
  });
});

describe('an inconsistent journal refuses with the support message and writes nothing (runs last: it tampers)', () => {
  it('a stored Z with a malformed zNumber -> ZReportError period-state-inconsistent from generateZ and generateX; no row is added; restored afterwards', async () => {
    const [z] = await h.db.query<{ event_id: string; z: string }>(`SELECT event_id, payload->>'zNumber' AS z FROM journal_event WHERE event_type = 'report.z_generated' AND cash_register_id = $1 ORDER BY char_length(payload->>'zNumber') DESC, payload->>'zNumber' DESC LIMIT 1`, [ID.register]);
    const set = (v: string) => asOwnerWithJournalTriggersDisabled(h.db, 'journal_event', (o) => o.query(`UPDATE journal_event SET payload = jsonb_set(payload, '{zNumber}', $2::jsonb) WHERE event_id = $1`, [z!.event_id, JSON.stringify(v)]));
    await set('x7');
    try {
      const rows = await dayEndRows();
      for (const call of [gz, gx]) {
        const e = await refusal(call());
        expect(e).toBeInstanceOf(ZReportError);
        expect(e).toMatchObject({ code: 'period-state-inconsistent' });
      }
      expect(await dayEndRows()).toBe(rows);
    } finally {
      await asOwnerWithJournalTriggersDisabled(h.db, 'journal_event', (o) => o.query(`UPDATE journal_event SET payload = jsonb_set(payload, '{zNumber}', $2::jsonb) WHERE event_id = $1`, [z!.event_id, z!.z]));
    }
    expect((await gz()).payload.zNumber).toBe(Number(z!.z) + 1);   // restored: the register is usable again
  });
});
