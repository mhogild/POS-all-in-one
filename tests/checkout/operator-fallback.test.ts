/**
 * U-A7a AC-5 under the D-516 F-1 FALLBACK (PLAN-AUTH-UNITS §4.1, SA-7; D-690). Today a deactivated employee's
 * operator session can still be live (U-A5b, which ends sessions on deactivation, is not on `main`), so every method that
 * journals or moves money re-reads `employee.deactivated_at` and refuses with NOT_SIGNED_IN before it writes or tenders.
 *
 * REMOVE THIS FILE together with `refuseIfDeactivated` in `src/checkout/service.ts` once U-A5b is on `main`; AC 5 is
 * then proved by U-A5b's `endSessionsForEmployee` ending the session (`session-ended`, the cases in operator.test.ts).
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { closeAll, ID, LEG } from '../core/finalise-fixture';
import { count, countingPorts, harness, refusal, type Harness } from './checkout-fixture';

const CARD = { method: 'card-manual', confirmation: 'approved' } as const;
let h: Harness;
beforeEach(async () => {
  h = await harness();
}, 120_000);
afterAll(closeAll);

const deactivate = (): Promise<unknown> =>
  h.db.query('UPDATE employee SET deactivated_at = $2 WHERE id = $1', [ID.employee, new Date('2026-06-01T08:30:00Z')]);

describe(`U-A7a · AC-5 a deactivated operator is refused (F-1 fallback) [${LEG}]`, () => {
  it('addLine, updateLine, removeLine, clear, finalise and next all refuse NOT_SIGNED_IN; nothing journalled, no tender', async () => {
    const ports = countingPorts();
    const s = h.raw({ payments: ports.payments });
    const open = await s.addLine(h.line('Croissant'), h.op);
    const lineId = open.lines[0]!.orderLineId;
    await deactivate();
    const before = await h.snapshot();
    const transactions = await count(h.db, 'journal_transaction');

    await refusal(s.addLine(h.line('Croissant'), h.op), 'NOT_SIGNED_IN');
    await refusal(s.updateLine(lineId, { quantity: 2 }, h.op), 'NOT_SIGNED_IN');
    await refusal(s.removeLine(lineId, h.op), 'NOT_SIGNED_IN');
    await refusal(s.clear(h.op), 'NOT_SIGNED_IN');
    await refusal(s.finalise(CARD, h.op), 'NOT_SIGNED_IN');
    await refusal(s.next(h.op), 'NOT_SIGNED_IN');

    expect(ports.calls).toEqual([]);
    expect(await h.snapshot()).toBe(before);
    expect(await count(h.db, 'journal_transaction')).toBe(transactions);
    expect(s.current().lines).toHaveLength(1);
  });

  it('a first add (which would write sale.started) by a deactivated operator writes nothing', async () => {
    await deactivate();
    const before = await h.snapshot();
    await refusal(h.raw().addLine(h.line('Croissant'), h.op), 'NOT_SIGNED_IN');
    expect(await h.snapshot()).toBe(before);
  });

  it('an active operator is unaffected', async () => {
    const s = h.raw();
    await s.addLine(h.line('Croissant'), h.op);
    expect((await s.finalise(CARD, h.op)).status).toBe('finalised');
  });
});
