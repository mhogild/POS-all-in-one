/**
 * Spike S-R4 (item 7, day-end PLAN §4): open orders under item 4, read from the journal (D-652). TEST-ONLY;
 * U-D6 promotes `OPEN_ORDER_SQL` as the interim `listOpenOrders({ companyId, cashRegisterId })`.
 *
 * Rule (RESEARCH R-4): the register's most recent `sale.started` (by `event_id`, UUID v7, monotone per process,
 * never `occurred_at`) is open iff it has a `sale.line_added`, no `sale.discontinued` for its `orderId`, and no
 * `journal_transaction.id = saleEventId`. Residuals asserted, not hidden (D-652): an orphan survives a service
 * restart until the next order's first line, and an order whose lines were all removed (D-406 journals nothing)
 * stays reported until cleared. No startup sweep exists. Real PGlite, the real checkout service.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { DbDriver } from '../../src/db/port';
import { harness, CTX, count, type Harness } from '../checkout/checkout-fixture';
import { closeAll } from '../core/finalise-fixture';

afterAll(closeAll);

interface OpenOrder { orderId: string; saleEventId: string; lineCount: number; openValueMinor: bigint }

const OPEN_ORDER_SQL = `
WITH latest AS (
  SELECT payload->>'orderId' AS order_id, payload->>'saleEventId' AS sale_event_id
    FROM journal_event
   WHERE company_id = $1 AND cash_register_id = $2 AND event_type = 'sale.started'
   ORDER BY event_id DESC LIMIT 1)
SELECT l.order_id, l.sale_event_id,
       (SELECT count(*) FROM journal_event a WHERE a.company_id = $1 AND a.event_type = 'sale.line_added'
           AND a.payload->>'orderId' = l.order_id) AS line_count,
       (SELECT COALESCE(SUM((a.payload->>'lineAmntInMinor')::bigint
                          + (SELECT COALESCE(SUM((o->>'lineAmntInMinor')::bigint), 0)
                               FROM jsonb_array_elements(a.payload->'options') o)), 0)
          FROM journal_event a WHERE a.company_id = $1 AND a.event_type = 'sale.line_added'
           AND a.payload->>'orderId' = l.order_id) AS open_value
  FROM latest l
 WHERE EXISTS (SELECT 1 FROM journal_event a WHERE a.company_id = $1 AND a.event_type = 'sale.line_added'
                  AND a.payload->>'orderId' = l.order_id)
   AND NOT EXISTS (SELECT 1 FROM journal_event d WHERE d.company_id = $1 AND d.event_type = 'sale.discontinued'
                  AND d.payload->>'orderId' = l.order_id)
   AND NOT EXISTS (SELECT 1 FROM journal_transaction t WHERE t.id = l.sale_event_id::uuid)`;

async function listOpenOrders(db: DbDriver, a: { companyId: string; cashRegisterId: string }): Promise<OpenOrder[]> {
  const rows = await db.query<{ order_id: string; sale_event_id: string; line_count: bigint; open_value: bigint }>(
    OPEN_ORDER_SQL, [a.companyId, a.cashRegisterId]);
  return rows.map((r) => ({ orderId: r.order_id, saleEventId: r.sale_event_id, lineCount: Number(r.line_count), openValueMinor: BigInt(r.open_value) }));
}

let h: Harness;
const open = (): Promise<OpenOrder[]> => listOpenOrders(h.db, { companyId: CTX.companyId, cashRegisterId: CTX.cashRegisterId });
const events = (type: string): Promise<number> => count(h.db, 'journal_event WHERE event_type = $1', [type]);

describe('S-R4 open orders under item 4', () => {
  beforeAll(async () => { h = await harness(); }, 240_000);

  it('(a) criterion 1: a line opens it; finalised, cleared and never-started orders do not; the read writes nothing', async () => {
    const svc = h.service();
    expect(await open()).toEqual([]);                              // a fresh, empty order was never started
    const o1 = await svc.addLine(h.line('Chokoladekage'));         // 4500
    const [seen] = await open();
    expect(seen).toMatchObject({ orderId: o1.orderId, lineCount: 1, openValueMinor: 4500n });
    const before = await h.snapshot();
    await open();
    expect(await h.snapshot()).toBe(before);                       // criterion 5: nothing written, no system employee
    expect((await svc.finalise({ method: 'cash' })).status).toBe('finalised');
    expect(await open()).toEqual([]);                              // finalised: journal_transaction.id = saleEventId
    await svc.next();
    await svc.addLine(h.line('Cookie'));
    expect(await open()).toHaveLength(1);
    await svc.clear();                                             // sale.discontinued
    expect(await open()).toEqual([]);
  });

  it('(b-i) criteria 2/3, as item 6 U-T3b changed them: after a restart the order still blocks, and is taken up instead of orphaned', async () => {
    const first = h.service();
    const left = await first.addLine(h.line('Espresso'));
    const startedBefore = await events('sale.started');
    const second = h.service();                                    // restart: same DB, nothing in memory
    await second.view();
    expect((await open()).map((o) => o.orderId)).toEqual([left.orderId]);
    expect((await second.addLine(h.line('Te'))).orderId).toBe(left.orderId);
    expect(await events('sale.started')).toBe(startedBefore);
    expect((await open()).map((o) => [o.orderId, o.lineCount])).toEqual([[left.orderId, 2]]);
    await second.finalise({ method: 'cash' });
    expect(await open()).toEqual([]);
  });

  it('(b-ii) criterion 4: an order whose only line was removed stays reported (D-406) until cleared', async () => {
    const svc = h.service();
    const o = await svc.addLine(h.line('Cola'));
    await svc.removeLine(o.lines[0]!.orderLineId);
    expect(svc.current().lines).toHaveLength(0);
    const [seen] = await open();
    expect(seen).toMatchObject({ orderId: o.orderId, lineCount: 1, openValueMinor: 2800n });  // over-statement: the removal is unjournalled
    const discontinued = await events('sale.discontinued');
    await svc.clear();                                             // "ryd" writes sale.discontinued
    expect(await events('sale.discontinued')).toBe(discontinued + 1);
    expect(await open()).toEqual([]);
  });

  it('(c) no startup sweep: restarting the service and viewing writes no event, in particular no sale.discontinued', async () => {
    const svc = h.service();
    await svc.addLine(h.line('Brownie'));
    const total = await count(h.db, 'journal_event');
    const discontinued = await events('sale.discontinued');
    for (let i = 0; i < 3; i++) { const s = h.service(); await s.view(); s.current(); }
    expect(await events('sale.discontinued')).toBe(discontinued);
    expect(await count(h.db, 'journal_event')).toBe(total);
    expect(await open()).toHaveLength(1);                          // the orphan is still there: nothing swept it
  });

  it('orders of another register are not read', async () => {
    expect(await listOpenOrders(h.db, { companyId: CTX.companyId, cashRegisterId: '018f7b00-0004-7000-8000-0000000000ff' })).toEqual([]);
  });
});
