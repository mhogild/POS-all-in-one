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
const part = (_order: string) => ({ legId: uuidv7(), target: { kind: 'order' }, amount: { kind: 'amount', minor: 500n }, tender: CARD }) as const;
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
    expect(await refusedPayment(a, CARD)).toBe('Betalingen er ikke registreret. Åbn ordre 1, og registrér betalingen dér uden at tage pengene igen.');
    expect(await refusedPayment(a, NO_CARD)).toBe('Betalingen hører til en anden ordre end den, der er åben på kassen.');
    expect(s.current().orderId).toBe(b);
    expect((await s.finalise(CARD, h.op, b.toUpperCase())).status).toBe('finalised');
  });

  it('still open and part-paid by the same type: it may be that payment, so staff compare first; another type is on no record', async () => {
    const a = await add();
    await s.takeLeg(part(a), h.op, a);
    await s.newOrder(h.op);
    await add();
    const same = await refusedPayment(a, CARD);
    expect(same).toBe('Betalingen hører til en anden ordre, som allerede har registreret kort 5,00 kr. Det kan ikke ses, om denne betaling er en af dem. '
      + 'Åbn ordre 1, og sammenlign. Registrér kun betalingen, hvis den mangler, og tag ikke pengene igen.');
    expect(await refusedPayment(a, CASH)).toBe('Betalingen er ikke registreret. Åbn ordre 1, og registrér betalingen dér uden at tage pengene igen.');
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
    const leg = part(a);
    await s.takeLeg(leg, h.op, a);
    await s.newOrder(h.op);
    const b = await add();
    const calls = ports.calls.length;
    expect(await s.takeLeg(leg, h.op, a)).toMatchObject({ status: 'taken', order: { orderId: a } });
    // the same id for B is another payment: "taken" would hide that B's is on no record
    const reused = await refusal(s.takeLeg(leg, h.op, b), 'LEG_ID_REUSED');
    expect(reused.messageDa).toBe('Der er allerede registreret 5,00 kr med kort. Denne betaling er ikke registreret. Er pengene taget: Annullér denne betaling på kortterminalen.');
    // A sold and left: its leg's late retry says the payment is recorded, not "start a new order"
    await s.resume(a, h.op);
    await s.finalise(CARD, h.op, a);
    await s.resume(b, h.op);
    expect((await refusal(s.takeLeg(leg, h.op, a), 'ORDER_LOCKED')).messageDa).toBe('Betalingen er allerede registreret på en anden ordre. Tag ikke pengene igen.');
    expect(ports.calls.length).toBe(calls + 1);
  });

  it('a closing leg id offered again as another payment: LEG_ID_REUSED, never "registreret"; as the same payment it is the sale’s', async () => {
    const a = await add();
    const closing = { legId: uuidv7(), target: { kind: 'order' }, amount: { kind: 'remaining' }, tender: CARD } as const;
    await s.takeLeg(closing, h.op, a);
    await s.next(h.op);
    const b = await add();
    const before = await h.snapshot();
    for (const [req, id, undo] of [[{ ...closing, tender: CASH }, a, 'Giv kontantbeløbet tilbage.'], [closing, b, 'Annullér denne betaling på kortterminalen.']] as const) {
      expect((await refusal(s.takeLeg(req, h.op, id), 'LEG_ID_REUSED')).messageDa).toContain(`Denne betaling er ikke registreret. Er pengene taget: ${undo}`);
    }
    expect((await refusal(s.takeLeg(closing, h.op, a), 'ORDER_LOCKED')).messageDa).toContain('som er betalt og registreret');
    expect(await h.snapshot()).toBe(before);
  });
});

it('a leg above the rest answers for the money: undo it, or compare when the order already holds one of its type', async () => {
  const a = await add();
  const over = { ...part(a), amount: { kind: 'amount', minor: 9_999_900n } } as const;
  const text = async (tender: TenderRequest): Promise<string> => (await refusal(s.takeLeg({ ...over, legId: uuidv7(), tender }, h.op, a), 'LEG_EXCEEDS_DUE')).messageDa;
  expect(await text(CARD)).toBe('Beløbet er større end det, der mangler at blive betalt. Betalingen er ikke registreret. Er pengene taget: Annullér denne betaling på kortterminalen.');
  expect(await text(NO_CARD)).toBe('Beløbet er større end det, der mangler at blive betalt.');
  await s.takeLeg(part(a), h.op, a);
  expect(await text(CARD)).toBe('Beløbet er større end det, der mangler at blive betalt. Ordren har allerede registreret kort 5,00 kr. Er denne betaling en af dem, skal du ikke gøre mere. '
    + 'Er den ikke, og er pengene taget: Annullér denne betaling på kortterminalen.');
  expect(await text(CASH)).toContain('Er pengene taget: Giv kontantbeløbet tilbage.');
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
