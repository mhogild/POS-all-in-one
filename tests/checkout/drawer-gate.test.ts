/**
 * Item 7, U-D8: AC-Z.31 — the checkout refuses a CASH tender while no drawer session is open (D-651, D-754, D-854).
 * One PGlite per test (the checkout harness). The drawer is opened through U-D4's real service with the signed-in operator.
 * The option is off by default; with it off the drawer state is never read (proved with a planted inconsistent journal:
 * a read would throw, and the sale still succeeds). The harness has no `OpenOrdersView` reader of its own, so U-D4's is stubbed
 * empty (D-828: nothing carries in). Timing at the end is printed, never asserted (PLAN D-854: an arbitrary first threshold).
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createCategory } from '../../src/catalogue/categories';
import { createProduct } from '../../src/catalogue/products';
import { asEventId } from '../../src/contract/types';
import { createDrawerService, isDrawerSessionOpen } from '../../src/drawer/service';
import type { DrawerClosedV1, DrawerOpenedV1, OpenOrdersView } from '../../src/drawer/types';
import { appendDrawerClosed, appendDrawerOpened } from '../../src/journal/day-end-events';
import { closeAll, ID, LEG } from '../core/finalise-fixture';
import { count, countingPorts, harness, refusal, type Harness } from './checkout-fixture';

const CASH = { method: 'cash' } as const;
const CARD = { method: 'card-manual', confirmation: 'approved' } as const;
const noOrders: OpenOrdersView = { count: 0, openValueMinor: 0n, takenLegsMinor: 0n, latestStartedOrderId: null, orders: [] };
const T0 = new Date('2026-06-01T08:00:00.000Z');
const NEEDS_DRAWER = 'Åbn kassen før kontant betaling.';
const STATE_UNREADABLE = 'Kassens tilstand kan ikke læses. Kontakt support.';

let h: Harness;
beforeEach(async () => { h = await harness(); }, 120_000);
afterAll(closeAll);

let evSeq = 0x900;
const nextId = (): string => `018f7c00-00d8-7000-8000-${String(evSeq++).padStart(12, '0')}`;
const dctx = () => ({ eventId: asEventId(nextId()), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register, employeeId: ID.employee, occurredAt: T0 });
const opened = (sessionSeq: number): DrawerOpenedV1 => ({
  schemaVersion: 1, sessionId: nextId(), sessionSeq, periodZNumber: 1, cashRegisterId: ID.register, floatMinor: '80000', denominations: null,
  openedAfterNr: null, carriedInCashLegs: [], standardFloatMinor: null, floatDeviationMinor: null,
});
const closed = (sessionId: string): DrawerClosedV1 => ({
  schemaVersion: 1, sessionId, cashRegisterId: ID.register, floatMinor: '80000', countedMinor: '80000', denominations: null, expectedMinor: '80000',
  varianceMinor: '0', reasonCode: null, closedThroughNr: null,
  countAttempts: [{ countedMinor: '80000', denominations: null, expectedMinor: '80000', varianceMinor: '0', submittedBy: ID.employee, throughNr: null }],
  heldCashLegs: [], xReportsInSession: [],
});
const drawer = () => createDrawerService({
  companyId: ID.company, cashRegisterId: ID.register, db: h.db, sessions: h.kit.registry, locationId: ID.location,
  clock: () => T0, standardFloatMinor: null, openOrders: async () => noOrders,
});
/** Rows written by a sale or a drawer open; sign-in rows (`staff.*`) are not the gate's business. */
const journalRows = (): Promise<number> => count(h.db, `journal_event WHERE event_type NOT LIKE 'staff.%'`);
const txRows = (): Promise<number> => count(h.db, 'journal_transaction');

describe(`U-D8 · AC-Z.31 cash gate [${LEG}]`, () => {
  it('option on, no session: cash refused DRAWER_NOT_OPEN with err.cashNeedsDrawer; nothing journalled by the refusal, no port call, no number', async () => {
    const ports = countingPorts();
    const s = h.service({ requireDrawerSession: true, payments: ports.payments });
    await s.addLine(h.line('Croissant'));
    const before = await journalRows();
    const e = await refusal(s.finalise(CASH), 'DRAWER_NOT_OPEN');
    expect(e.messageDa).toBe(NEEDS_DRAWER);
    expect(ports.calls).toEqual([]);   // the payment port was never reached
    expect(await journalRows()).toBe(before);
    expect(await txRows()).toBe(0);
    expect(await count(h.db, 'consecutive_number_counter')).toBe(0);
    expect(s.current().status).toBe('open');   // the order is still open and can be paid by card or after an open
  });

  it('option on: cash allowed after openDrawer (real service, signed-in operator); the same order is then finalised', async () => {
    const s = h.service({ requireDrawerSession: true });
    await s.addLine(h.line('Croissant'));
    await refusal(s.finalise(CASH), 'DRAWER_NOT_OPEN');
    await drawer().openDrawer(h.op, { floatMinor: 80000n });
    const out = await s.finalise(CASH);
    expect(out.status).toBe('finalised');
    expect(await txRows()).toBe(1);
  });

  it('option on: card is allowed with no session', async () => {
    const s = h.service({ requireDrawerSession: true });
    await s.addLine(h.line('Croissant'));
    expect((await s.finalise(CARD)).status).toBe('finalised');
    expect(await txRows()).toBe(1);
  });

  it('option on, no session: a cash sale that would carry rounding (Skæv pris, 47,25 -> 47,00 + 0,25) is refused too; nothing is journalled', async () => {
    const category = await createCategory(h.db, ID.company, { name: 'Testvarer' });
    await createProduct(h.db, ID.company, { categoryId: category.id, name: 'Skæv pris', priceInclMinor: 4725n });
    h.view = await h.service().view();                       // the product is not in the café seed (D-916)
    const s = h.service({ requireDrawerSession: true });
    await s.addLine(h.line('Skæv pris'));
    const before = await journalRows();
    await refusal(s.finalise({ method: 'cash', givenMinor: 5000n }), 'DRAWER_NOT_OPEN');
    expect(await journalRows()).toBe(before);
    expect(await txRows()).toBe(0);
    await drawer().openDrawer(h.op, { floatMinor: 80000n });
    const out = await s.finalise({ method: 'cash', givenMinor: 5000n });
    expect(out.order.sale?.cashRoundingMinor).toBe(25n);
  });

  it('option on: a failure that is not a DrawerError (the read hits a broken database) surfaces as itself, not as a drawer refusal (L-1)', async () => {
    const broken = new Proxy(h.db, {
      get: (t, k) => (k === 'query'
        ? (sql: string, params?: unknown[]) => (sql.includes("'drawer.opened'") ? Promise.reject(new Error('boom: disk')) : t.query(sql, params))
        : Reflect.get(t, k, t) as unknown),
    });
    const s = h.service({ requireDrawerSession: true, db: broken });
    await s.addLine(h.line('Croissant'));
    await expect(s.finalise(CASH)).rejects.toThrow('boom: disk');
    expect((await s.finalise(CARD)).status).toBe('finalised');
  });

  it('serial: calls run inside the injected shared runner, in order, one at a time (D-699)', async () => {
    const log: string[] = [];
    let depth = 0;
    const serial = async <T>(fn: () => Promise<T>): Promise<T> => {
      log.push(`in${++depth}`);
      try { return await fn(); } finally { log.push('out'); depth--; }
    };
    const s = h.raw({ serial });
    const [a, b] = await Promise.all([s.addLine(h.line('Croissant'), h.op), s.addLine(h.line('Croissant'), h.op)]);
    expect(a.lines).toHaveLength(1);
    expect(b.lines).toHaveLength(2);
    expect(log).toEqual(['in1', 'out', 'in1', 'out']);   // never nested, one per call
    const [f1, f2] = await Promise.all([s.finalise(CARD, h.op), s.finalise(CARD, h.op)]);
    expect([f1.status, f2.order.sale?.replayed]).toEqual(['finalised', true]);
    expect(log.slice(4)).toEqual(['in1', 'out', 'in1', 'out']);
  });

  it('option on, drawer closed again: cash refused; the session that was closed does not count', async () => {
    const s = h.service({ requireDrawerSession: true });
    const o = await h.db.transaction(async (tx) => {
      const op = opened(1);
      await appendDrawerOpened(tx, dctx(), op);
      await appendDrawerClosed(tx, dctx(), closed(op.sessionId));
      return op;
    });
    expect(o.sessionSeq).toBe(1);
    await s.addLine(h.line('Croissant'));
    await refusal(s.finalise(CASH), 'DRAWER_NOT_OPEN');
    expect((await s.finalise(CARD)).status).toBe('finalised');
  });

  it('option on, a recorded sale re-finalised after the drawer closed: the first result, never a refusal (idempotent path is before the gate)', async () => {
    const s = h.service({ requireDrawerSession: true });
    await s.addLine(h.line('Croissant'));
    const op = await drawer().openDrawer(h.op, { floatMinor: 80000n });
    const first = await s.finalise(CASH);
    await h.db.transaction((tx) => appendDrawerClosed(tx, dctx(), closed(op.payload.sessionId)));
    const again = await s.finalise(CASH);
    expect(again.status).toBe('finalised');
    expect(again.order.sale?.replayed).toBe(true);
    expect(again.order.sale?.transactionId).toBe(first.order.sale?.transactionId);
    expect(await txRows()).toBe(1);
  });

  it('option on, state unreadable (a planted double open, D-827): cash refused DRAWER_NOT_OPEN with err.drawerState, card still allowed', async () => {
    await h.db.transaction(async (tx) => {
      await appendDrawerOpened(tx, dctx(), opened(1));
      await appendDrawerOpened(tx, dctx(), opened(1));
    });
    await expect(isDrawerSessionOpen(h.db, { companyId: ID.company, cashRegisterId: ID.register })).rejects.toMatchObject({ code: 'drawer-state-inconsistent' });
    const s = h.service({ requireDrawerSession: true });
    await s.addLine(h.line('Croissant'));
    const before = await journalRows();
    const e = await refusal(s.finalise(CASH), 'DRAWER_NOT_OPEN');
    expect(e.messageDa).toBe(STATE_UNREADABLE);
    expect(await journalRows()).toBe(before);
    expect((await s.finalise(CARD)).status).toBe('finalised');
  });

  it('option off (the default, and explicit false): the drawer state is never read — an unreadable journal does not touch a cash sale', async () => {
    await h.db.transaction(async (tx) => {
      await appendDrawerOpened(tx, dctx(), opened(1));
      await appendDrawerOpened(tx, dctx(), opened(1));
    });
    for (const over of [{}, { requireDrawerSession: false }]) {
      const s = h.service(over);
      await s.addLine(h.line('Croissant'));
      expect((await s.finalise(CASH)).status).toBe('finalised');
      await s.next();
    }
    expect(await txRows()).toBe(2);
  });

  it('option on: a malformed tender is INVALID_TENDER, not a drawer refusal; empty order is still EMPTY_ORDER', async () => {
    const s = h.service({ requireDrawerSession: true });
    await refusal(s.finalise(CASH), 'EMPTY_ORDER');
    await s.addLine(h.line('Croissant'));
    await refusal(s.finalise({ method: 'bitcoin' } as never), 'INVALID_TENDER');
  });
});

describe(`U-D8 · isDrawerSessionOpen cost on 365 closed sessions [${LEG}] (D-854: printed, not asserted)`, () => {
  it('times the gate read', async () => {
    for (let i = 1; i <= 365; i++) {
      await h.db.transaction(async (tx) => {
        const op = opened(i);
        await appendDrawerOpened(tx, dctx(), op);
        await appendDrawerClosed(tx, dctx(), closed(op.sessionId));
      });
    }
    const q = { companyId: ID.company, cashRegisterId: ID.register };
    expect(await isDrawerSessionOpen(h.db, q)).toBe(false);   // warm-up, and the answer
    const runs: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t = performance.now();
      await isDrawerSessionOpen(h.db, q);
      runs.push(performance.now() - t);
    }
    runs.sort((a, b) => a - b);
    const median = runs[10]!;
    process.stderr.write(`U-D8 isDrawerSessionOpen on 365 closed sessions: median ${median.toFixed(2)} ms, min ${runs[0]!.toFixed(2)} ms, max ${runs[19]!.toFixed(2)} ms (20 runs, ${LEG})\n`);
    expect(median).toBeGreaterThan(0);
  }, 300_000);
});
