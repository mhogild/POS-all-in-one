/**
 * U-T9 (D-1420) — `finalise`, `takeLeg` and `clear` with the id of the order the screen shows. A request for another order
 * than the active one takes no payment and writes nothing, and staff are told what to do with money they may hold.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { uuidv7 } from '../../src/checkout/ids';
import type { TenderRequest } from '../../src/checkout/payment';
import type { CheckoutService } from '../../src/checkout/service';
import { closeAll } from '../core/finalise-fixture';
import { countingPorts, harness, refusal, type Harness } from './checkout-fixture';

const CARD = { method: 'card-manual', confirmation: 'approved' } as const;
const NO_CARD = { method: 'card-manual', confirmation: 'declined' } as const;
const CASH = { method: 'cash' } as const;

let h: Harness;
let s: CheckoutService;
let ports: ReturnType<typeof countingPorts>;
beforeEach(async () => {
  h = await harness();
  ports = countingPorts();
  s = h.raw({ payments: ports.payments });
}, 120_000);
afterAll(closeAll);

const add = async (): Promise<string> => (await s.addLine(h.line('Espresso'), h.op)).orderId;
/** Both ways to pay, for order `id`, refused with one text; no port called, nothing written. */
async function refusedPayment(id: string, tender: TenderRequest): Promise<string> {
  const before = await h.snapshot();
  const calls = ports.calls.length;
  const whole = await refusal(s.finalise(tender, h.op, id), 'ORDER_CHANGED');
  const leg = await refusal(s.takeLeg({ legId: uuidv7(), target: { kind: 'order' }, amount: { kind: 'remaining' }, tender }, h.op, id), 'ORDER_CHANGED');
  expect(leg.messageDa).toBe(whole.messageDa);
  expect(ports.calls.length).toBe(calls);
  expect(await h.snapshot()).toBe(before);
  return whole.messageDa;
}

describe('a payment for another order than the one on the counter', () => {
  it('still open: register it there, and do not take the money again', async () => {
    const a = await add();
    await s.newOrder(h.op);
    const b = await add();
    expect(await refusedPayment(a, CARD)).toBe('Betalingen er ikke registreret. Åbn den ordre, den hører til, og registrér betalingen dér uden at tage pengene igen.');
    expect(await refusedPayment(a, NO_CARD)).toBe('Betalingen hører til en anden ordre end den, der er åben på kassen.');
    expect(s.current().orderId).toBe(b);
    expect((await s.finalise(CARD, h.op, b.toUpperCase())).status).toBe('finalised');
  });

  it('sold: judged by what the sale holds, also by a service that did not make the sale', async () => {
    const a = await add();
    await s.finalise(CARD, h.op, a);
    await s.next(h.op);
    for (const svc of [s, h.raw({ payments: ports.payments })]) {
      s = svc;
      await add();
      expect(await refusedPayment(a, CASH)).toBe('Ordren er allerede betalt, og denne betaling er ikke registreret på salget. Giv kontantbeløbet tilbage.');
      expect(await refusedPayment(a, CARD)).toContain('det kan ikke ses, om denne betaling er en af dem');   // it may be the recorded one: never "cancel it"
      await s.clear(h.op);
    }
  });

  it('cleared: the money goes back', async () => {
    const a = await add();
    await s.clear(h.op, undefined, a);
    await add();
    expect(await refusedPayment(a, CASH)).toBe('Betalingen er ikke registreret, og den ordre, den hørte til, er ikke åben længere. Giv kontantbeløbet tilbage.');
    expect(await refusedPayment(a, CARD)).toContain('Annullér denne betaling på kortterminalen');
  });

  it('a leg the journal holds is still answered from any screen, with no payment', async () => {
    const a = await add();
    const leg = { legId: uuidv7(), target: { kind: 'order' }, amount: { kind: 'amount', minor: 500n }, tender: CARD } as const;
    await s.takeLeg(leg, h.op, a);
    await s.newOrder(h.op);
    await add();
    const calls = ports.calls.length;
    expect(await s.takeLeg(leg, h.op, a)).toMatchObject({ status: 'taken', order: { orderId: a } });
    expect(ports.calls.length).toBe(calls);
  });
});

it('clear for another order clears nothing', async () => {
  const a = await add();
  await s.newOrder(h.op);
  const b = await add();
  const before = await h.snapshot();
  await refusal(s.clear(h.op, undefined, a), 'ORDER_CHANGED');
  expect(await h.snapshot()).toBe(before);
  expect((await s.clear(h.op, undefined, b)).orderId).not.toBe(b);
});
