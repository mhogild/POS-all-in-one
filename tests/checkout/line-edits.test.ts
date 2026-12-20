/**
 * U-T3a (PLAN §6, D-641/D-647/D-742) — the line-edits writer and the policy seam, against the REAL
 * journal on a real migrated DB (PGlite leg; PG when DATABASE_URL is set — PG17-unproven, D-224):
 *
 *  1. `addLine` writes `sale.line_added` as a **v2** event (orderSeq 1..n, employee_id never NULL),
 *     one event per transaction, memory after the commit.
 *  2. `updateLine` journals `sale.line_changed` (before/after amounts, orderSeq, operator); a
 *     value-RAISING edit needs no grant.
 *  3. A value-LOWERING edit on the operator's OWN in-session line passes with no grant (AC-8 mistap).
 *  4. A colleague's (post-switch) value-lowering edit or removal is refused `AUTHORITY_REQUIRED`
 *     (DA message) and writes NOTHING (snapshot witness) and changes NO memory.
 *  5. After a switch the starter's own un-parked lines stay theirs (no session watermark, 6-A = A).
 *  6. `removeLine` on an own line journals `sale.line_removed`.
 *  7. `clear` holding only own lines journals `sale.discontinued`; holding a foreign line it is
 *     refused and writes nothing.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { OPEN_ORDER_EVENT_TYPE, PREFINAL_EVENT_TYPE } from '../../src/checkout/events';
import { DA_AUTHORITY_REQUIRED } from '../../src/checkout/order-session';
import type { Db, DbDriver } from '../../src/db/port';
import type { OperatorContext } from '../../src/staff';
import type { TillProduct } from '../../src/catalogue/types';
import { closeAll, ID, LEG } from '../core/finalise-fixture';
import { bindOperator, harness, refusal, type Harness } from './checkout-fixture';

const SECOND = { employeeId: '018f7b00-0004-7000-8000-0000000000b1', empId: '1003' } as const;

let h: Harness;
beforeEach(async () => {
  h = await harness();
}, 120_000);
afterAll(closeAll);

interface Ev {
  event_type: string;
  employee_id: string | null;
  payload: { orderId?: string; orderSeq?: number; orderLineId?: string; qntBefore?: string; line?: { qnt?: string } };
}
const eventsOf = (orderId: string): Promise<Ev[]> =>
  h.db.query<Ev>(
    `SELECT event_type, employee_id, payload FROM journal_event
      WHERE payload->>'orderId' = $1 ORDER BY occurred_at, event_id`,
    [orderId],
  );

/** A DbDriver that counts `transaction` calls: the one-event-per-transaction witness. */
const countingDb = (): { db: DbDriver; txCount: () => number } => {
  let tx = 0;
  const wrapped: DbDriver = {
    ...h.db,
    transaction: <T>(fn: (tx: Db) => Promise<T>): Promise<T> => {
      tx += 1;
      return h.db.transaction(fn);
    },
  };
  return { db: wrapped, txCount: () => tx };
};

const product = (name: string): TillProduct => {
  const p = h.view.categories.flatMap((c) => c.products).find((x) => x.name === name);
  if (p === undefined) throw new Error(`no product ${name}`);
  return p;
};
const variantIdOf = (name: string, variant: number): string => product(name).variants[variant]!.variantId;

const signInSecond = (): Promise<OperatorContext> =>
  h.kit.signInAs({ companyId: ID.company, cashRegisterId: ID.register, employeeId: SECOND.employeeId });
const signInFirst = (): Promise<OperatorContext> =>
  h.kit.signInAs({ companyId: ID.company, cashRegisterId: ID.register, employeeId: ID.employee });

describe(`U-T3a · the line-edits writer and the seam [${LEG}]`, () => {
  it('addLine writes v2 sale.line_added with orderSeq 1..n and the operator, one event per transaction', async () => {
    const cd = countingDb();
    const s = bindOperator(h.raw({ db: cd.db }), h.op);
    const a = await s.addLine(h.line('Espresso'));
    const b = await s.addLine(h.line('Cappuccino', ['Havre']));
    const c = await s.addLine(h.line('Croissant', [], 2));

    const evs = await eventsOf(a.orderId);
    expect(evs.map((e) => e.event_type)).toEqual([
      PREFINAL_EVENT_TYPE.started,
      PREFINAL_EVENT_TYPE.lineAdded, PREFINAL_EVENT_TYPE.lineAdded, PREFINAL_EVENT_TYPE.lineAdded,
    ]);
    expect(evs.every((e) => e.employee_id === ID.employee)).toBe(true);   // never NULL
    const adds = evs.filter((e) => e.event_type === PREFINAL_EVENT_TYPE.lineAdded);
    expect(adds.map((e) => e.payload.orderSeq)).toEqual([1, 2, 3]);
    expect(adds.map((e) => e.payload.orderLineId)).toEqual([
      a.lines[0]!.orderLineId, b.lines[1]!.orderLineId, c.lines[2]!.orderLineId,
    ]);
    expect(cd.txCount()).toBe(4);   // sale.started + 3 lines, each its own db.transaction
  });

  it('updateLine journals sale.line_changed with before/after and operator; a value-raising edit needs no grant', async () => {
    const s = h.service();
    const a = await s.addLine(h.line('Espresso', [], 2));          // 2 × 28 = 56
    const u = await s.updateLine(a.lines[0]!.orderLineId, { quantity: 3 });   // 84: raises
    expect(u.lines[0]!.quantity).toBe(3);

    const evs = await eventsOf(a.orderId);
    const ch = evs.filter((e) => e.event_type === OPEN_ORDER_EVENT_TYPE.lineChanged);
    expect(ch).toHaveLength(1);
    expect(ch[0]!.employee_id).toBe(ID.employee);
    expect(ch[0]!.payload.orderSeq).toBe(2);
    expect(ch[0]!.payload.qntBefore).toBe('2.000000');
    expect(ch[0]!.payload.line!.qnt).toBe('3.000000');
    expect(evs.filter((e) => e.event_type === OPEN_ORDER_EVENT_TYPE.lineRemoved)).toHaveLength(0);
  });

  it('a value-lowering edit on the operator\'s OWN in-session line passes with no grant (AC-8 mistap)', async () => {
    const s = h.service();
    const a = await s.addLine(h.line('Croissant', [], 2));          // 56
    const u = await s.updateLine(a.lines[0]!.orderLineId, { quantity: 1 });   // 28: lowers, own in-session
    expect(u.lines[0]!.quantity).toBe(1);
    let evs = await eventsOf(a.orderId);
    expect(evs.filter((e) => e.event_type === OPEN_ORDER_EVENT_TYPE.lineChanged)).toHaveLength(1);

    // a cheaper VARIANT swap on an own line lowers too — also passes
    const b = await s.addLine(h.line('Americano', [], 1, 1));     // stor 48
    const lille = variantIdOf('Americano', 0);
    const u2 = await s.updateLine(b.lines[1]!.orderLineId, { variantId: lille });   // lille 40: lowers
    expect(u2.lines[1]!.variantId).toBe(lille);
    evs = await eventsOf(a.orderId);
    expect(evs.filter((e) => e.event_type === OPEN_ORDER_EVENT_TYPE.lineChanged)).toHaveLength(2);
  });

  it('a colleague\'s value-lowering swap or removal is AUTHORITY_REQUIRED: nothing written, nothing changed', async () => {
    await h.kit.addEmployee({ companyId: ID.company, ...SECOND });
    const s = h.raw();
    const a = await s.addLine(h.line('Americano', [], 1, 1), h.op);   // stor 36, added by A
    const lineId = a.lines[0]!.orderLineId;

    const b = await signInSecond();
    const before = await h.snapshot();   // after the switch: staff.signed_in/out are already in
    const err = await refusal(s.updateLine(lineId, { variantId: variantIdOf('Americano', 0) }, b), 'AUTHORITY_REQUIRED');
    expect(err.messageDa).toBe(DA_AUTHORITY_REQUIRED);
    await refusal(s.removeLine(lineId, b), 'AUTHORITY_REQUIRED');

    expect(await h.snapshot()).toBe(before);                 // no event, no transaction, nothing
    expect(s.current().lines).toHaveLength(1);               // memory unchanged
    expect(s.current().lines[0]!.variantId).toBe(variantIdOf('Americano', 1));
  });

  it('after a colleague signs in and the starter returns, the starter\'s own un-parked lines are theirs again (6-A = A; was foreign under the D-745 watermark)', async () => {
    await h.kit.addEmployee({ companyId: ID.company, ...SECOND });
    const s = h.raw();
    const a = await s.addLine(h.line('Espresso', [], 2), h.op);   // A starts; line seq 1
    const lineId = a.lines[0]!.orderLineId;
    const b = await signInSecond();
    await s.addLine(h.line('Te'), b);                              // the switch
    const a2 = await signInFirst();                                // A signs back in on the register
    const lowered = await s.updateLine(lineId, { quantity: 1 }, a2);   // lowers; own, no approval
    expect(lowered.lines[0]!.quantity).toBe(1);
    const removed = await s.removeLine(lineId, a2);
    expect(removed.lines.map((l) => l.orderLineId)).not.toContain(lineId);
    const bLine = removed.lines[0]!.orderLineId;                   // B's line is foreign to A
    await refusal(s.removeLine(bLine, a2), 'AUTHORITY_REQUIRED');
  });

  it('removeLine on an own line journals sale.line_removed with orderSeq and operator', async () => {
    const s = h.service();
    const a = await s.addLine(h.line('Croissant'));
    const r = await s.removeLine(a.lines[0]!.orderLineId);
    expect(r.lines).toHaveLength(0);

    const evs = await eventsOf(a.orderId);
    const rm = evs.filter((e) => e.event_type === OPEN_ORDER_EVENT_TYPE.lineRemoved);
    expect(rm).toHaveLength(1);
    expect(rm[0]!.payload.orderLineId).toBe(a.lines[0]!.orderLineId);
    expect(rm[0]!.payload.orderSeq).toBe(2);
    expect(rm[0]!.employee_id).toBe(ID.employee);
  });

  it('clear holding only own lines journals sale.discontinued; holding a foreign line it is refused and writes nothing', async () => {
    await h.kit.addEmployee({ companyId: ID.company, ...SECOND });
    const s = h.raw();

    const a = await s.addLine(h.line('Espresso'), h.op);
    await s.clear(h.op);                                           // all-own: discontinued
    const evs = await eventsOf(a.orderId);
    expect(evs.some((e) => e.event_type === PREFINAL_EVENT_TYPE.discontinued && e.employee_id === ID.employee)).toBe(true);
    expect(s.current().lines).toHaveLength(0);
    expect(s.current().startedAt).toBe(null);

    const b0 = await s.addLine(h.line('Te'), h.op);                // a fresh order holding one own line
    const b = await signInSecond();                                // B did not add it: foreign to B
    const snap = await h.snapshot();
    await refusal(s.clear(b), 'AUTHORITY_REQUIRED');
    expect(await h.snapshot()).toBe(snap);                         // nothing written
    expect(s.current().orderId).toBe(b0.orderId);                  // order not cleared
    expect(s.current().lines).toHaveLength(1);
    const evs2 = await eventsOf(b0.orderId);
    expect(evs2.some((e) => e.event_type === PREFINAL_EVENT_TYPE.discontinued)).toBe(false);
  });
});
