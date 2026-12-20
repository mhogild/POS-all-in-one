/**
 * U-D6: the drawer's `listOpenOrders` (D-652, D-723) against the real checkout service on a real PGlite. Since U-T2 it
 * delegates to item 6's projection and since U-T3a the service journals v2 lines, removals and changes, so the two
 * residuals D-652 recorded are gone: what is pinned here is the projection's answer, not the interim SQL's.
 * Ports the S-R4 spike's cases to the shipped function and its `OpenOrdersView` shape. The Z-gate itself
 * (AC-Z.46-V2, an `active` order refuses) is in `src/day-end/report-service.ts`; here only the shape it reads is pinned.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { listOpenOrders } from '../../src/drawer/open-orders-interim';
import { harness, CTX, count, type Harness } from '../checkout/checkout-fixture';
import { closeAll } from '../core/finalise-fixture';

afterAll(closeAll);

let h: Harness;
const q = { companyId: CTX.companyId, cashRegisterId: CTX.cashRegisterId };
const read = () => listOpenOrders(h.db, q);
const events = (type: string): Promise<number> => count(h.db, 'journal_event WHERE event_type = $1', [type]);

describe('U-D6 interim listOpenOrders', () => {
  beforeAll(async () => { h = await harness(); }, 240_000);

  it('a line opens an order; finalised, cleared and never-started orders are not open; the read writes nothing', async () => {
    const svc = h.service();
    expect(await read()).toEqual({ count: 0, openValueMinor: 0n, takenLegsMinor: 0n, latestStartedOrderId: null, orders: [] });
    const o1 = await svc.addLine(h.line('Chokoladekage'));         // 4500
    expect(await read()).toEqual({
      count: 1, openValueMinor: 4500n, takenLegsMinor: 0n, latestStartedOrderId: o1.orderId,
      orders: [{
        orderId: o1.orderId, active: true, legs: [], label: null, parked: false, parkedBy: null,
        lineCount: 1, openValueMinor: 4500n, takenLegsMinor: 0n, startedAt: expect.any(Date) as Date,
      }],
    });
    const before = await h.snapshot();
    await read();
    expect(await h.snapshot()).toBe(before);
    expect((await svc.finalise({ method: 'cash' })).status).toBe('finalised');
    const done = await read();
    expect(done.count).toBe(0);
    expect(done.latestStartedOrderId).toBe(o1.orderId);            // latest started, no longer open
    await svc.next();
    await svc.addLine(h.line('Cookie'));
    expect((await read()).count).toBe(1);
    await svc.clear();
    expect((await read()).count).toBe(0);
  });

  it('works inside a transaction handle', async () => {
    const svc = h.service();
    const o = await svc.addLine(h.line('Espresso'));
    const seen = await h.db.transaction((tx) => listOpenOrders(tx, q));
    expect(seen.orders.map((x) => x.orderId)).toEqual([o.orderId]);
    await svc.clear();
  });

  it('an order whose only line was removed stays reported until cleared, with no line, no value and not active', async () => {
    const svc = h.service();
    const o = await svc.addLine(h.line('Cola'));
    await svc.removeLine(o.lines[0]!.orderLineId);
    expect(svc.current().lines).toHaveLength(0);
    const seen = await read();
    expect(seen.count).toBe(1);
    expect(seen.openValueMinor).toBe(0n);
    expect(seen.orders[0]).toMatchObject({ lineCount: 0, active: false });
    await svc.clear();
    expect((await read()).count).toBe(0);
  });

  it('openValueMinor equals the order total for several lines incl. option lines and quantity 2', async () => {
    const svc = h.service();
    await svc.addLine(h.line('Cookie'));
    const last = await svc.addLine(h.line('Caffè latte', ['Havre', 'Ekstra shot'], 2));
    expect(last.lines).toHaveLength(2);
    const seen = await read();
    expect(seen.openValueMinor).toBe(svc.current().totals.inclMinor);
    expect(seen.openValueMinor > 0n).toBe(true);
    await svc.clear();
  });

  it('updateLine is journalled (sale.line_changed), so quantity 1 -> 3 reports three units', async () => {
    const svc = h.service();
    const o = await svc.addLine(h.line('Chokoladekage'));          // 4500
    const after = await svc.updateLine(o.lines[0]!.orderLineId, { quantity: 3 });
    expect(after.totals.inclMinor).toBe(13500n);
    const seen = await read();
    expect(seen.count).toBe(1);
    expect(seen.openValueMinor).toBe(13500n);                      // as edited
    await svc.clear();
  });

  it('is scoped to the register and the company', async () => {
    const svc = h.service();
    await svc.addLine(h.line('Brownie'));
    const otherRegister = await listOpenOrders(h.db, { ...q, cashRegisterId: '018f7b00-0004-7000-8000-0000000000ff' });
    expect(otherRegister).toEqual({ count: 0, openValueMinor: 0n, takenLegsMinor: 0n, latestStartedOrderId: null, orders: [] });
    const otherCompany = await listOpenOrders(h.db, { ...q, companyId: '018f7b00-0001-7000-8000-0000000000ff' });
    expect(otherCompany.count).toBe(0);
    expect(otherCompany.latestStartedOrderId).toBeNull();
    expect((await read()).count).toBe(1);                          // sanity: the order is there for the right scope
    await svc.clear();
  });

  it('Z-gate shape (AC-Z.46-V2): an `active` order is what the Z refuses on', async () => {
    const svc = h.service();
    const gate = async (): Promise<{ open: boolean }> => ({ open: (await read()).orders.some((o) => o.active) });
    expect(await gate()).toEqual({ open: false });
    await svc.addLine(h.line('Te'));
    expect(await gate()).toEqual({ open: true });
    await svc.clear();
    expect(await gate()).toEqual({ open: false });
  });

  it('after a restart the open order stays reported and is the new service\'s active order (item 6 U-T3b, AC-6); no sweep', async () => {
    h = await harness();   // own database; LAST in the file: on Postgres this resets the shared one
    const left = await h.service().addLine(h.line('Espresso'));
    const started = await events('sale.started');
    const discontinued = await events('sale.discontinued');
    const total = await count(h.db, 'journal_event');
    const second = h.service();                                    // restart: same DB, nothing in memory
    await second.view();
    second.current();
    expect((await read()).orders.map((o) => o.orderId)).toEqual([left.orderId]);
    expect(await events('sale.discontinued')).toBe(discontinued);
    expect(await count(h.db, 'journal_event')).toBe(total);        // restarting and viewing wrote nothing
    const more = await second.addLine(h.line('Te'));               // rung on the same order: no second sale.started, no orphan
    expect(more.orderId).toBe(left.orderId);
    expect(more.lines.map((l) => l.description)).toEqual(['Espresso', 'Te']);
    expect(await events('sale.started')).toBe(started);
    expect((await read()).orders).toMatchObject([{ orderId: left.orderId, lineCount: 2 }]);
    expect((await second.finalise({ method: 'card-manual', confirmation: 'approved' })).status).toBe('finalised');
    expect((await read()).count).toBe(0);                          // selling it unblocks the Z
  });
});
