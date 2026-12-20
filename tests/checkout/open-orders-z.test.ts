/**
 * U-T12 (item 6, PLAN §6) — the Z beside open orders, with the real checkout, drawer and report services and their shipped
 * open-orders read. AC-28 as amended (A-5), item 7 AC-Z.46-V2: only an un-parked order with lines refuses the Z (D-673);
 * parked orders are listed and roll forward (D-619). Falsifiers (1)…(5) of AC-Z.46-V2 run end to end here (D-731), plus
 * D-764's order finalised between two sessions. Every count is the cash a cashier would really find in the drawer.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { createCategory } from '../../src/catalogue/categories';
import { createProduct } from '../../src/catalogue/products';
import { uuidv7 } from '../../src/checkout/ids';
import type { TakeLegRequest } from '../../src/checkout/orders';
import type { CheckoutDeps, CheckoutService } from '../../src/checkout/service';
import { createReportService } from '../../src/day-end/report-service';
import { createDrawerService } from '../../src/drawer/service';
import type { DrawerClosedV1 } from '../../src/drawer/types';
import type { ReportService } from '../../src/reports/day-end';
import { krDayEnd } from '../../src/reports/kr-day-end';
import type { XReportV1, ZReportV1 } from '../../src/reports/period-types';
import { verifyZSequence } from '../../src/reports/verify-z';
import { closeAll, ID, LEG } from '../core/finalise-fixture';
import { count, harness, type Harness } from './checkout-fixture';

const REGISTER = { companyId: ID.company, cashRegisterId: ID.register } as const;
const CASH = { method: 'cash' } as const;
const CARD = { method: 'card-manual', confirmation: 'approved' } as const;
const FLOAT = 100000n;

let h: Harness;
let drawer: ReturnType<typeof createDrawerService>;
let reports: ReportService;

beforeEach(async () => {
  h = await harness();
  const category = await createCategory(h.db, ID.company, { name: 'Testvarer' });
  await createProduct(h.db, ID.company, { categoryId: category.id, name: 'Frokost', priceInclMinor: 8000n });
  h.view = await h.service().view();
  let tick = Date.parse('2026-06-01T12:00:00.000Z');
  const shared = { ...REGISTER, db: h.db, sessions: h.kit.registry, locationId: ID.location, clock: () => new Date((tick += 1000)) };
  drawer = createDrawerService({ ...shared, standardFloatMinor: null });
  reports = createReportService(shared);
}, 120_000);
afterAll(closeAll);

const leg = (minor: bigint | 'remaining', tender: TakeLegRequest['tender'] = CASH): TakeLegRequest => ({
  legId: uuidv7(), target: { kind: 'order' }, amount: minor === 'remaining' ? { kind: 'remaining' } : { kind: 'amount', minor }, tender,
});
const open = async (): Promise<void> => { await drawer.openDrawer(h.op, { floatMinor: FLOAT }); };
/** Counts what is really in the drawer. The close must accept it with no variance. */
async function closeWith(countedMinor: bigint): Promise<DrawerClosedV1> {
  expect(await drawer.submitCount(h.op, { countedMinor })).toMatchObject({ expectedMinor: countedMinor, varianceMinor: 0n });
  return (await drawer.confirmClose(h.op, {})).payload;
}
const z = async (): Promise<ZReportV1> => (await reports.generateZ(h.op)).payload;
const x = async (): Promise<XReportV1> => (await reports.generateX(h.op)).payload;
const zCount = (): Promise<number> => count(h.db, `journal_event WHERE event_type = 'report.z_generated'`);
const takings = (r: ZReportV1): string => (r.totals.length === 0 ? '0' : r.totals[0]!.net.inclMinor);
const cashOf = (r: ZReportV1): string => r.tenders.find((t) => t.paymentType === 'CASH')?.net.amountMinor ?? '0';

/** Frokost 80,00 with 50,00 cash taken, parked. Returns the order id. */
async function partPaid(s: CheckoutService): Promise<string> {
  const { orderId } = await s.addLine(h.line('Frokost'), h.op);
  expect(await s.takeLeg(leg(5000n), h.op)).toMatchObject({ status: 'taken' });
  await s.park(h.op);
  return orderId;
}
async function payRest(s: CheckoutService, orderId: string): Promise<void> {
  await s.resume(orderId, h.op);
  expect(await s.takeLeg(leg('remaining'), h.op)).toMatchObject({ status: 'finalised', sale: { totalInclMinor: 8000n } });
  await s.next(h.op);
}
async function refused(orderId: string): Promise<void> {
  const before = await h.snapshot();
  const e: unknown = await reports.generateZ(h.op).then(() => undefined, (err: unknown) => err);
  expect(e).toMatchObject({ code: 'active-order', messageDa: 'Afslut eller ryd den aktive ordre før dagsafslutning.' });
  expect((e as Error).message).toContain(orderId);
  expect(await h.snapshot()).toBe(before);   // nothing written: the Z does not park the order either
}

describe(`U-T12 · which orders refuse a Z (AC-Z.46-V2, AC-28) [${LEG}]`, () => {
  it('an un-parked order with a line refuses, naming it, and writes nothing; parked, the same order is listed', async () => {
    const s = h.raw();
    const a = await s.addLine(h.line('Frokost'), h.op);
    await refused(a.orderId);
    expect((await x()).openOrders).toEqual({ count: 1, openValueMinor: '8000', takenLegsMinor: '0' });   // an X never refuses
    await s.park(h.op);
    expect((await z()).openOrders).toEqual({ count: 1, openValueMinor: '8000', takenLegsMinor: '0' });
  });

  it('a resumed order refuses again, and only it is named beside a parked one', async () => {
    const s = h.raw();
    const a = await s.addLine(h.line('Frokost'), h.op);
    await s.park(h.op);
    const b = await s.addLine(h.line('Te'), h.op);
    await s.park(h.op);
    await s.resume(a.orderId, h.op);
    await refused(a.orderId);
    const e: unknown = await reports.generateZ(h.op).catch((err: unknown) => err);
    expect((e as Error).message).not.toContain(b.orderId);
  });

  it('an active order whose lines were all removed does not refuse; it is listed with value 0', async () => {
    const s = h.raw();
    const a = await s.addLine(h.line('Frokost'), h.op);
    await s.removeLine(a.lines[0]!.orderLineId, h.op);
    expect((await z()).openOrders).toEqual({ count: 1, openValueMinor: '0', takenLegsMinor: '0' });
  });

  it('after a till restart an un-parked order still refuses, and the new service can sell it', async () => {
    const a = await h.raw().addLine(h.line('Frokost'), h.op);
    const s = h.raw();
    await s.view();
    await refused(a.orderId);
    await s.finalise(CARD, h.op);
    const r = await z();
    expect(r.openOrders.count).toBe(0);
    expect(takings(r)).toBe('8000');
  });

  it('an order parked before a Z falls in the period it is sold in', async () => {
    const s = h.raw();
    const a = await s.addLine(h.line('Frokost'), h.op);
    await s.park(h.op);
    const first = await z();
    expect(takings(first)).toBe('0');
    await s.resume(a.orderId, h.op);
    await s.finalise(CARD, h.op);
    const second = await z();
    expect(second).toMatchObject({ zNumber: 2, fromNrExclusive: first.throughNr, openOrders: { count: 0, openValueMinor: '0', takenLegsMinor: '0' } });
    expect(takings(second)).toBe('8000');
  });
});

describe(`U-T12 · part-paid orders across drawer sessions and Zs (D-731, D-764) [${LEG}]`, () => {
  it.each([{ requireDrawerSession: true }, { requireDrawerSession: false }])(
    'falsifiers (1) and (3): 50,00 taken in session 1, the Z lists it, 30,00 paid in session 2: no variance in either ($requireDrawerSession)',
    async (setting: Partial<CheckoutDeps>) => {
      const s = h.raw(setting);
      await open();
      const orderId = await partPaid(s);
      const held = (await closeWith(FLOAT + 5000n)).heldCashLegs;
      expect(held).toEqual([expect.objectContaining({ amountMinor: '5000' })]);
      const first = await z();
      expect(first.openOrders).toEqual({ count: 1, openValueMinor: '8000', takenLegsMinor: '5000' });
      expect([takings(first), cashOf(first)]).toEqual(['0', '0']);   // shown apart, never as takings (S5-32 default)

      await open();   // the 50,00 went to the bank; the drawer holds the float again
      await payRest(s, orderId);
      expect((await closeWith(FLOAT + 3000n)).heldCashLegs).toEqual([]);
      const second = await z();
      expect(second).toMatchObject({ openOrders: { count: 0 }, cashOutsideSessionsMinor: '0' });
      expect([takings(second), cashOf(second)]).toEqual(['8000', '8000']);
    });

  it('falsifier (4): setting off, 50,00 taken with no drawer open, the order sold in the next session: the 50,00 is expected there', async () => {
    const s = h.raw();
    const orderId = await partPaid(s);
    await open();
    await payRest(s, orderId);
    await closeWith(FLOAT + 8000n);
    expect(await z()).toMatchObject({ cashOutsideSessionsMinor: '0', openOrders: { count: 0 } });
  });

  it('falsifier (5): setting off, the same payment held over one close and sold in the session after it is counted once', async () => {
    const s = h.raw();
    const orderId = await partPaid(s);
    await open();
    await closeWith(FLOAT + 5000n);
    await z();
    await open();
    await payRest(s, orderId);
    await closeWith(FLOAT + 3000n);
    expect((await z()).cashOutsideSessionsMinor).toBe('0');
  });

  it('D-764: held at a close and sold with no drawer open, only the new 30,00 is cash outside sessions', async () => {
    const s = h.raw();
    await open();
    const orderId = await partPaid(s);
    await closeWith(FLOAT + 5000n);
    await z();
    await payRest(s, orderId);
    const second = await z();
    expect(second.cashOutsideSessionsMinor).toBe('3000');
    expect(cashOf(second)).toBe('8000');
  });

  it('held over a Z whose period had no session, then sold by card with no drawer open: nothing is cash outside sessions', async () => {
    const s = h.raw({ requireDrawerSession: true });
    await open();
    const orderId = await partPaid(s);
    await closeWith(FLOAT + 5000n);
    await z();
    await z();   // a day nobody opened the drawer
    await s.resume(orderId, h.op);
    expect(await s.takeLeg(leg('remaining', CARD), h.op)).toMatchObject({ status: 'finalised' });
    expect((await z()).cashOutsideSessionsMinor).toBe('0');
    expect((await krDayEnd(h.db, REGISTER)).kr22a.cashOutsideSessionsMinor).toBe(0n);
    expect(await verifyZSequence(h.db, REGISTER)).toEqual([]);
  });

  it('the same with the setting off and the rest in cash: only the new 30,00 is cash outside sessions', async () => {
    const s = h.raw();
    await open();
    const orderId = await partPaid(s);
    await closeWith(FLOAT + 5000n);
    await z();
    await z();
    await payRest(s, orderId);
    expect((await z()).cashOutsideSessionsMinor).toBe('3000');
  });

  it('held at closes of two periods, then sold with no drawer open: the 50,00 is taken out once', async () => {
    const s = h.raw();
    await open();
    const orderId = await partPaid(s);
    expect((await closeWith(FLOAT + 5000n)).heldCashLegs).toHaveLength(1);
    await z();
    await open();
    expect((await closeWith(FLOAT)).heldCashLegs).toHaveLength(1);
    await z();
    await payRest(s, orderId);
    expect((await z()).cashOutsideSessionsMinor).toBe('3000');
  });

  it('held over two sessions and two Zs, sold in a third: no variance, the Z check finds nothing, the KR figures are 0', async () => {
    const s = h.raw({ requireDrawerSession: true });
    await open();
    const orderId = await partPaid(s);
    await closeWith(FLOAT + 5000n);
    await z();
    await open();
    await closeWith(FLOAT);
    await z();
    await open();
    await payRest(s, orderId);
    await closeWith(FLOAT + 3000n);
    const third = await z();
    expect([takings(third), cashOf(third), third.cashOutsideSessionsMinor]).toEqual(['8000', '8000', '0']);
    expect(third.grandTotalCheck.every((g) => g.ok)).toBe(true);
    expect(await verifyZSequence(h.db, REGISTER)).toEqual([]);
    expect((await krDayEnd(h.db, REGISTER)).kr22a).toMatchObject({ cashOutsideSessionsMinor: 0n, cashLegsTakenOutsideSessionsMinor: 0n, unexplainedVarianceMinor: 0n });
  });

  it('a part payment by card is listed on the Z and never enters the drawer', async () => {
    const s = h.raw();
    await open();
    await s.addLine(h.line('Frokost'), h.op);
    await s.takeLeg(leg(5000n, CARD), h.op);
    await s.park(h.op);
    expect((await closeWith(FLOAT)).heldCashLegs).toEqual([]);
    expect((await z()).openOrders).toEqual({ count: 1, openValueMinor: '8000', takenLegsMinor: '5000' });
  });
});
