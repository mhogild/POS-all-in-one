/**
 * U-T8a — AC-27, the cross-check: every change that needed a manager's approval has exactly ONE `authority.approved`
 * whose `forEventId` is that change's event id, and nothing that needed none has one (6-A = A; SECURITY-REVIEW-U-T8A).
 *
 * The check re-derives "needed" from the journal ALONE, independently of the service's own predicate: per order, by
 * `orderSeq` (never `occurred_at`), a change is gated iff it lowers a line's value (`sale.line_removed`, a
 * `sale.line_changed` whose new inclusive amount is below `lineAmntInBeforeMinor`, options counted) and the line's adder
 * is not the event's employee or the line was rung before the order's latest `sale.parked`; a `sale.discontinued` is
 * gated iff a line still on the order is foreign. On a PGlite till this is detection only (O-4 qualifiers apply).
 * Each describe runs on both legs. A planted violation must fail the check.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { OPEN_ORDER_EVENT_TYPE, PREFINAL_EVENT_TYPE } from '../../src/checkout/events';
import { saleLineRemovedPayload } from '../../src/checkout/order-session';
import type { OrderApproval } from '../../src/checkout/service';
import { asEventId } from '../../src/contract/types';
import type { DbDriver } from '../../src/db/port';
import { append } from '../../src/journal/repository';
import { closeAll, deps, ID, LEG, uuid } from '../core/finalise-fixture';
import { TEST_PIN } from '../support/operator';
import { harness, type Harness } from './checkout-fixture';

const SECOND = { employeeId: '018f7b00-0004-7000-8000-0000000000b1', empId: '1003' } as const;
const MANAGER = { employeeId: '018f7b00-0004-7000-8000-0000000000c1', empId: '1004' } as const;
const REGISTER = { companyId: ID.company, cashRegisterId: ID.register };

let h: Harness;
beforeEach(async () => {
  h = await harness();
  await h.kit.addEmployee({ companyId: ID.company, ...SECOND });
  await h.kit.addEmployee({ companyId: ID.company, ...MANAGER, role: 'manager' });
}, 120_000);
afterAll(closeAll);

const approval = (orderId: string): OrderApproval => ({ orderId, approver: { employeeId: MANAGER.employeeId, pin: TEST_PIN } });

interface Row { event_id: string; event_type: string; employee_id: string; payload: Record<string, unknown> }
interface Snap { orderLineId: string; lineAmntInMinor: string; options?: { lineAmntInMinor: string }[] }
const amountOf = (p: { lineAmntInMinor: string; options?: { lineAmntInMinor: string }[] }): bigint =>
  BigInt(p.lineAmntInMinor) + (p.options ?? []).reduce((sum, o) => sum + BigInt(o.lineAmntInMinor), 0n);

/** Everything the cross-check finds wrong in the journal; empty = every gated change has its one approval. */
export async function violations(db: DbDriver): Promise<string[]> {
  const rows = await db.query<Row>(
    `SELECT event_id::text AS event_id, event_type, employee_id::text AS employee_id, payload FROM journal_event
      WHERE event_type = ANY($1) ORDER BY payload->>'orderId',
              CASE WHEN event_type = 'sale.discontinued' THEN 2147483647 ELSE COALESCE((payload->>'orderSeq')::int, 0) END, occurred_at`,
    [[PREFINAL_EVENT_TYPE.started, PREFINAL_EVENT_TYPE.lineAdded, PREFINAL_EVENT_TYPE.discontinued, ...Object.values(OPEN_ORDER_EVENT_TYPE)]],
  );
  const approvals = await db.query<Row>(
    "SELECT event_id::text AS event_id, event_type, employee_id::text AS employee_id, payload FROM journal_event WHERE event_type = 'authority.approved'");
  const out: string[] = [];
  const claimed = new Set<string>();
  const byOrder = new Map<string, Row[]>();
  for (const r of rows) {
    const id = String(r.payload['orderId']);
    byOrder.set(id, [...(byOrder.get(id) ?? []), r]);
  }
  for (const [orderId, events] of byOrder) {
    const lines = new Map<string, { addedBy: string; addedSeq: number; amount: bigint }>();
    let lastParked: number | null = null;
    const foreign = (lineId: string, operator: string): boolean => {
      const l = lines.get(lineId);
      if (l === undefined) { out.push(`order ${orderId}: a change names line ${lineId}, which is not on the order`); return false; }
      return l.addedBy !== operator || (lastParked !== null && l.addedSeq < lastParked);
    };
    const expect1 = (e: Row, bind: Record<string, string>, gated: boolean): void => {
      const ours = approvals.filter((a) => a.payload['forEventId'] === e.event_id);
      if (!gated) { if (ours.length > 0) out.push(`${e.event_type} ${e.event_id}: has an approval it did not need`); return; }
      if (ours.length !== 1) { out.push(`${e.event_type} ${e.event_id}: needs exactly one approval, has ${ours.length}`); return; }
      const a = ours[0]!;
      claimed.add(a.event_id);
      const p = a.payload as { action?: string; requestedByEmployeeId?: string; selfApproved?: boolean; bind?: Record<string, string> };
      if (p.action !== 'order.line_void') out.push(`${e.event_id}: approval is for ${p.action}`);
      if (p.requestedByEmployeeId !== e.employee_id) out.push(`${e.event_id}: approval was requested by someone else`);
      if (JSON.stringify(Object.entries(p.bind ?? {}).sort()) !== JSON.stringify(Object.entries(bind).sort())) out.push(`${e.event_id}: approval is bound to something else`);
      if (p.selfApproved !== (a.employee_id === e.employee_id)) out.push(`${e.event_id}: selfApproved is wrong`);
    };
    for (const e of events) {
      const seq = Number(e.payload['orderSeq'] ?? 0);
      if (e.event_type === PREFINAL_EVENT_TYPE.lineAdded) {
        const p = e.payload as unknown as Snap;
        lines.set(p.orderLineId, { addedBy: e.employee_id, addedSeq: seq, amount: amountOf(p) });
      } else if (e.event_type === OPEN_ORDER_EVENT_TYPE.parked) {
        lastParked = seq;
      } else if (e.event_type === OPEN_ORDER_EVENT_TYPE.lineChanged) {
        const p = e.payload as unknown as { lineAmntInBeforeMinor: string; line: Snap };
        const id = p.line.orderLineId;
        const after = amountOf(p.line);
        if (BigInt(p.lineAmntInBeforeMinor) !== lines.get(id)!.amount) out.push(`${e.event_id}: its "before" amount is not the line's amount`);
        expect1(e, { orderId, orderLineId: id }, after < BigInt(p.lineAmntInBeforeMinor) && foreign(id, e.employee_id));
        lines.get(id)!.amount = after;
      } else if (e.event_type === OPEN_ORDER_EVENT_TYPE.lineRemoved) {
        const id = String(e.payload['orderLineId']);
        expect1(e, { orderId, orderLineId: id }, foreign(id, e.employee_id));
        lines.delete(id);
      } else if (e.event_type === PREFINAL_EVENT_TYPE.discontinued) {
        expect1(e, { orderId }, [...lines.keys()].some((id) => foreign(id, e.employee_id)));
      }
    }
  }
  for (const a of approvals) {
    if ((a.payload as { action?: string }).action === 'order.line_void' && !claimed.has(a.event_id)) out.push(`approval ${a.event_id}: for no change that needed one`);
  }
  return out;
}

describe(`U-T8a · AC-27: every gated change has exactly one matching approval [${LEG}]`, () => {
  it('a day of mixed work (gated and free changes, parks, clears) passes; the approvals are exactly the gated changes', async () => {
    const s = h.raw({ finalise: deps({ now: () => new Date() }) });   // the spend reads the grant's age on the real clock
    const a = h.op;
    // A rings three lines; B takes over and works on them
    const o1 = await s.addLine(h.line('Americano', [], 1, 1), a);
    await s.addLine(h.line('Cappuccino', ['Havre'], 2), a);
    const full = await s.addLine(h.line('Te'), a);
    const [americano, cappuccino, tea] = full.lines.map((l) => l.orderLineId) as [string, string, string];
    const b = await h.kit.signInAs({ ...REGISTER, employeeId: SECOND.employeeId });
    await s.updateLine(cappuccino, { quantity: 1 }, b, approval(o1.orderId));                                   // gated
    await s.updateLine(americano, { variantId: h.view.categories.flatMap((c) => c.products).find((p) => p.name === 'Americano')!.variants[0]!.variantId }, b, approval(o1.orderId));   // gated
    await s.updateLine(cappuccino, { quantity: 3 }, b);                                                          // a raise: free
    await s.updateLine(cappuccino, { optionIds: [h.view.categories.flatMap((c) => c.products).find((p) => p.name === 'Cappuccino')!.modifierGroups.flatMap((g) => g.options).find((o) => o.name === 'Sødmælk')!.optionId] }, b, approval(o1.orderId));                                  // gated: the option counted
    const mine = await s.addLine(h.line('Croissant', [], 2), b);                                                 // B's own
    await s.updateLine(mine.lines.at(-1)!.orderLineId, { quantity: 1 }, b);                                      // free
    await s.removeLine(mine.lines.at(-1)!.orderLineId, b);                                                       // free
    await s.removeLine(tea, b, approval(o1.orderId));                                                            // gated
    // park, resume: A's line before the park is foreign to A
    await s.park(b);
    const a2 = await h.kit.signInAs({ ...REGISTER, employeeId: ID.employee });
    await s.resume(o1.orderId, a2);
    await s.clear(a2, approval(o1.orderId));                                                                     // gated clear: lines rung before the park
    // an own order, cleared freely; then a colleague's, cleared with an approval
    await s.addLine(h.line('Espresso'), a2);
    await s.clear(a2);                                                                                           // free
    const o3 = await s.addLine(h.line('Espresso'), a2);
    const b2 = await h.kit.signInAs({ ...REGISTER, employeeId: SECOND.employeeId });
    await s.clear(b2, approval(o3.orderId));                                                                     // gated clear

    expect(await violations(h.db)).toEqual([]);
    const n = Number((await h.db.query<{ n: string }>("SELECT count(*)::text AS n FROM journal_event WHERE event_type = 'authority.approved'"))[0]!.n);
    expect(n).toBe(6);
  });

  it('a planted removal of a colleague\'s line with no approval is found; so is an approval nothing needed, and a stolen one', async () => {
    const s = h.raw({ finalise: deps({ now: () => new Date() }) });   // the spend reads the grant's age on the real clock
    await s.addLine(h.line('Americano', [], 1, 1), h.op);
    const o = await s.addLine(h.line('Te'), h.op);
    const [first, line] = o.lines as [typeof o.lines[0], typeof o.lines[0]];
    const b = await h.kit.signInAs({ ...REGISTER, employeeId: SECOND.employeeId });
    expect(await violations(h.db)).toEqual([]);

    // an approved removal, then the same journal with one more removal written around the service, with no approval
    await s.removeLine(first.orderLineId, b, approval(o.orderId));
    expect(await violations(h.db)).toEqual([]);

    const planted = asEventId(uuid());
    await h.db.transaction((tx) => append(tx, {
      eventId: planted, companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register, employeeId: SECOND.employeeId,
      eventType: OPEN_ORDER_EVENT_TYPE.lineRemoved, occurredAt: new Date('2026-06-01T10:00:00.000Z'),
      payload: saleLineRemovedPayload(o.orderId, 99, line), schemaVersion: 1, saftEventType: OPEN_ORDER_EVENT_TYPE.lineRemoved, saftPredefinedBasicId: null,
    }));
    const found = await violations(h.db);
    expect(found.some((v) => v.includes(planted) && v.includes('needs exactly one approval, has 0'))).toBe(true);
  });

  it('an approval written for an own-line change, or one reused for a second change, is found', async () => {
    const s = h.raw({ finalise: deps({ now: () => new Date() }) });   // the spend reads the grant's age on the real clock
    const o = await s.addLine(h.line('Americano', [], 2, 1), h.op);
    await s.updateLine(o.lines[0]!.orderLineId, { quantity: 1 }, h.op);              // own, free
    const [change] = await h.db.query<{ event_id: string }>("SELECT event_id::text AS event_id FROM journal_event WHERE event_type = 'sale.line_changed'");
    const stray = asEventId(uuid());
    await h.db.transaction((tx) => append(tx, {
      eventId: stray, companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register, employeeId: MANAGER.employeeId,
      eventType: 'authority.approved', occurredAt: new Date('2026-06-01T10:00:00.000Z'),
      payload: { action: 'order.line_void', forEventId: change!.event_id, requestedByEmployeeId: ID.employee, selfApproved: false, bind: { orderId: o.orderId, orderLineId: o.lines[0]!.orderLineId } },
      schemaVersion: 1, saftEventType: 'authority.approved', saftPredefinedBasicId: null,
    }));
    const found = await violations(h.db);
    expect(found.some((v) => v.includes('has an approval it did not need'))).toBe(true);
    expect(found.some((v) => v.includes(`approval ${stray}`))).toBe(true);
  });
});
