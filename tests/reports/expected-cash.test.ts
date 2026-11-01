/**
 * U-D5: expected cash over item-4 fixtures (PGlite, one per file). Promotes S-R3's fixture day to the shipped SQL
 * (`src/drawer/expected-cash.ts`) and adds the nr window, the D-787 backstop and SPEC AC-Z.46-V2 falsifiers (3)(4)(5)
 * end to end with the leg terms as inputs (item 6 legs do not exist in the database yet).
 * Hand-computed fixture day (AC-Z.25): float 100000; cash 4500, 3249 (3200 CASH + 49 CASH_ROUNDING), card 6000,
 * cash partial refund 1200; training 2000 and voided 1500 excluded: 100000 + 4500 + 3200 - 1200 = 106500.
 */
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { cashPort, manualCardPort, PAYMENT_TYPE, toFinalisePayments, type TenderLeg } from '../../src/checkout/payment';
import { asPaymentType, asTransId, type MinorUnits } from '../../src/contract/types';
import { computeExpectedCash, DRAWER_PAYMENT_TYPES, type ExpectedCashInput } from '../../src/drawer/expected-cash';
import { DrawerError } from '../../src/drawer/errors';
import type { CashLegRef } from '../../src/drawer/types';
import { harness, type Harness } from '../checkout/checkout-fixture';
import { aSale, closeAll, eventId, ID } from '../core/finalise-fixture';
import { ensureCredential } from '../support/authority';
import { aFullCancellation, aPartialRefund, correct, sell } from '../core/correction-fixture';

afterAll(closeAll);

const FLOAT = 100000n;
let h: Harness;
let n = 0x100;
const nextId = (): ReturnType<typeof eventId> => eventId((n++).toString(16));
const m = (x: bigint): MinorUnits => x as MinorUnits;
/** Requester of every correction: the harness enrols 1002 with its own pepper, so the authority fixture cannot sign it in (as S-R3). */
const RQ = { employeeId: '018f7b00-0004-7000-8000-0000000000ab', empId: '9002' } as const;

async function legs(parts: readonly ['cash' | 'card', bigint][]): Promise<TenderLeg[]> {
  const out: TenderLeg[] = [];
  for (const [kind, due] of parts) {
    const ctx = { dueInclMinor: m(due), currency: 'DKK', saleEventId: nextId() } as const;
    const r = kind === 'cash' ? await cashPort().tender({ method: 'cash' }, ctx)
      : await manualCardPort().tender({ method: 'card-manual', confirmation: 'approved' }, ctx);
    if (r.status !== 'approved') throw new Error('declined');
    out.push(...r.legs);
  }
  return out;
}

async function direct(due: bigint, parts: readonly ['cash' | 'card', bigint][], flags: { training?: boolean; void?: boolean; id?: ReturnType<typeof eventId> } = {}) {
  const ex = due - (due + 2n) / 5n;
  const id = flags.id ?? nextId();
  return sell(h.db, aSale({
    ...RQ, eventId: id, transId: asTransId(String(id)), transAmntInMinor: m(due), transAmntExMinor: m(ex),
    trainingId: flags.training ?? false, voidTransaction: flags.void ?? false,
    lines: [{ nr: '1', lineId: `L-${due}`, lineType: 'article', description: 'Kaffe', lineAmntInMinor: m(due),
      lineAmntExMinor: m(ex), qnt: '1.000000', artId: 'COFFEE', taxRule: aSale().lines[0]!.taxRule }],
    payments: toFinalisePayments(await legs(parts), '1002'),
  }));
}

async function sellInService(names: string[], method: 'cash' | 'card-manual'): Promise<string> {
  const svc = h.service();
  for (const name of names) await svc.addLine(h.line(name));
  const out = await svc.finalise(method === 'cash' ? { method } : { method, confirmation: 'approved' });
  if (out.status !== 'finalised' || out.order.sale === null) throw new Error('not finalised');
  const id = out.order.sale.transactionId;
  await svc.next();
  return id;
}

const maxNr = async (): Promise<string | null> =>
  (await h.db.query<{ nr: string }>(`SELECT nr FROM journal_transaction ORDER BY char_length(nr) DESC, nr COLLATE "C" DESC LIMIT 1`))[0]?.nr ?? null;
const nrOf = async (txId: string): Promise<string> => (await h.db.query<{ nr: string }>(`SELECT nr FROM journal_transaction WHERE id = $1`, [txId]))[0]!.nr;
const lineOf = async (txId: string): Promise<string> =>
  (await h.db.query<{ line_id: string }>(`SELECT line_id FROM transaction_line WHERE transaction_id = $1 ORDER BY nr`, [txId]))[0]!.line_id;
const cashRefund = (amt: bigint, rounding: bigint | null = null) => [
  { nr: '1', paymentType: asPaymentType('CASH'), amountMinor: m(amt), empId: '1002', label: 'Kontant retur' },
  ...(rounding === null ? [] : [{ nr: '2', paymentType: asPaymentType('CASH_ROUNDING'), amountMinor: m(rounding), empId: '1002', label: 'Afrunding' }]),
];
const original = (id: string) => ({ transactionId: id }) as never;

/** Expected cash of the whole register history up to `throughNr` (default: everything), no legs. */
async function expectedMinor(extra: Partial<ExpectedCashInput> = {}): Promise<bigint> {
  const r = await computeExpectedCash(h.db, {
    cashRegisterId: ID.register, floatMinor: FLOAT, afterNr: null, throughNr: await maxNr(), carriedIn: [], prevHeld: [], held: [], ...extra });
  return BigInt(r.expectedMinor);
}

describe('U-D5 expected cash (journal)', () => {
  let sale1: string; let cardSale: string;
  beforeAll(async () => {
    h = await harness();
    await h.db.query(
      `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, role, created_at)
       VALUES ($1, $2, $3, 'Test', 'Anmoder', 'staff', '2026-05-01T08:00:00Z')`, [RQ.employeeId, ID.company, RQ.empId]);
    await ensureCredential(h.db, ID.company, RQ.employeeId, 'staff');
  }, 240_000);

  it('the three payment types the arithmetic knows are exactly the checkout ports\' (backstop list in step)', () => {
    expect([...DRAWER_PAYMENT_TYPES].sort()).toEqual(Object.values(PAYMENT_TYPE).map((p) => p.paymentType).sort());
  });

  it('an empty window and a null through-bound give the float', async () => {
    expect(await expectedMinor()).toBe(FLOAT);
    expect(await expectedMinor({ throughNr: null })).toBe(FLOAT);
  });

  it('fixture day = 106500; rounding, training, void and a rounding-only sale contribute nothing', async () => {
    sale1 = await sellInService(['Chokoladekage'], 'cash');                          // 4500
    await direct(3249n, [['cash', 3249n]]);                                          // 3200 CASH + 49 CASH_ROUNDING
    cardSale = await sellInService(['Hindbærsnitte', 'Danskvand'], 'card-manual');   // card 6000
    expect(await expectedMinor()).toBe(FLOAT + 4500n + 3200n);
    await correct(h.db, aPartialRefund(original(sale1), nextId(),
      [{ lineId: await lineOf(sale1), inMinor: 1200n, exMinor: 960n }], { payments: cashRefund(1200n), ...RQ }));
    await direct(2000n, [['cash', 2000n]], { training: true });
    await direct(1500n, [['cash', 1500n]], { void: true });
    await direct(49n, [['cash', 49n]]);                                              // D-424: rounding leg only
    const r = await computeExpectedCash(h.db, { cashRegisterId: ID.register, floatMinor: FLOAT, afterNr: null, throughNr: await maxNr(), carriedIn: [], prevHeld: [], held: [] });
    expect(r).toEqual({ floatMinor: '100000', cashSalesMinor: '7700', cashRefundsMinor: '1200', heldLegsInMinor: '0', bankedLegsOutMinor: '0', expectedMinor: '106500' });
  });

  it('a mixed sale counts only its CASH leg; a card sale refunded in cash lowers expected', async () => {
    await direct(5000n, [['card', 3000n], ['cash', 2000n]]);
    expect(await expectedMinor()).toBe(108500n);
    await correct(h.db, aPartialRefund(original(cardSale), nextId(),
      [{ lineId: await lineOf(cardSale), inMinor: 1000n, exMinor: 800n }], { payments: cashRefund(1000n), ...RQ }));
    expect(await expectedMinor()).toBe(107500n);
  });

  it('refund shapes (D-653): plain CASH 3249 lowers expected by 3249; CASH 3200 + CASH_ROUNDING 49 by 3200', async () => {
    const s2 = await direct(3249n, [['cash', 3249n]]);
    const before = await expectedMinor();
    await correct(h.db, aFullCancellation(s2, nextId(), { payments: cashRefund(3249n), ...RQ }));
    expect(await expectedMinor() - before).toBe(-3249n);
    const s3 = await direct(3249n, [['cash', 3249n]]);
    const b2 = await expectedMinor();
    await correct(h.db, aFullCancellation(s3, nextId(), { payments: cashRefund(3200n, 49n), ...RQ }));
    expect(await expectedMinor() - b2).toBe(-3200n);
  });

  it('nr window: a sale after throughNr is excluded; afterNr is exclusive; a shorter bound sorts below a longer nr', async () => {
    const through = (await maxNr())!;
    const upTo = await expectedMinor({ throughNr: through });
    const late = await direct(700n, [['cash', 700n]]);
    const lateNr = await nrOf(late.transactionId);
    expect(await expectedMinor({ throughNr: through })).toBe(upTo);                       // late sale is above the bound
    expect(await expectedMinor({ throughNr: lateNr })).toBe(upTo + 700n);                 // through is inclusive
    expect(await expectedMinor({ afterNr: through, throughNr: lateNr })).toBe(FLOAT + 700n); // after is exclusive: only the late sale
    expect(await expectedMinor({ afterNr: lateNr, throughNr: lateNr })).toBe(FLOAT);      // empty window
    // length-aware: nr 10, 11 … compare above '9' (plain text order would put '10' below '9')
    expect(Number(lateNr)).toBeGreaterThan(9);
    const fromNine = await expectedMinor({ afterNr: '9', throughNr: lateNr });
    const all = await expectedMinor({ throughNr: lateNr });
    const upToNine = await expectedMinor({ throughNr: '9' });
    expect(fromNine - FLOAT + (upToNine - FLOAT)).toBe(all - FLOAT);
  });

  it('a 20-digit nr seeded directly is above every shorter bound and inside a 20-digit through (tuple compare)', async () => {
    const tx = await direct(300n, [['cash', 300n]]);
    const id = tx.transactionId;
    const origNr = await nrOf(id);
    await h.db.query('ALTER TABLE journal_transaction DISABLE TRIGGER ALL');
    await h.db.query(`UPDATE journal_transaction SET nr = '10000000000000000000' WHERE id = $1`, [id]);
    await h.db.query('ALTER TABLE journal_transaction ENABLE TRIGGER ALL');
    const base = await expectedMinor({ throughNr: '999999999999999999' });                // 18 digits: below the 20-digit row
    expect(await expectedMinor({ afterNr: '999999999999999999', throughNr: '10000000000000000000' })).toBe(FLOAT + 300n);
    expect(await expectedMinor({ throughNr: '10000000000000000000' })).toBe(base + 300n);
    expect(await expectedMinor({ afterNr: '10000000000000000000', throughNr: '10000000000000000001' })).toBe(FLOAT);
    // restore a short nr so later cases are not mixed with it
    await h.db.query('ALTER TABLE journal_transaction DISABLE TRIGGER ALL');
    await h.db.query(`UPDATE journal_transaction SET nr = $2 WHERE id = $1`, [id, origNr]);
    await h.db.query('ALTER TABLE journal_transaction ENABLE TRIGGER ALL');
  });

  it('D-787 backstop: a payment type outside {CASH, CARD_MANUAL, CASH_ROUNDING} in the window is REFUSED, not counted as 0', async () => {
    const tx = await direct(400n, [['cash', 400n]]);
    const through = (await maxNr())!;
    await h.db.query('ALTER TABLE transaction_payment DISABLE TRIGGER ALL');
    await h.db.query(`UPDATE transaction_payment SET payment_type = 'MOBILEPAY' WHERE transaction_id = $1`, [tx.transactionId]);
    await h.db.query('ALTER TABLE transaction_payment ENABLE TRIGGER ALL');
    const err = await expectedMinor({ throughNr: through }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DrawerError);
    expect((err as DrawerError).code).toBe('drawer-state-inconsistent');
    expect((err as DrawerError).message).toContain('MOBILEPAY');
    // outside the window it does not matter
    const lower = (await nrOf(tx.transactionId));
    expect(await expectedMinor({ afterNr: null, throughNr: String(Number(lower) - 1) })).toBeGreaterThan(0n);
    // a training/void row of an unknown type is not in the arithmetic either
    await h.db.query('ALTER TABLE journal_transaction DISABLE TRIGGER ALL');
    await h.db.query(`UPDATE journal_transaction SET training_id = true WHERE id = $1`, [tx.transactionId]);
    await h.db.query('ALTER TABLE journal_transaction ENABLE TRIGGER ALL');
    await expect(expectedMinor({ throughNr: through })).resolves.toBeGreaterThan(0n);
  });
});

describe('U-D5 AC-Z.46-V2 falsifiers (3)(4)(5) over the journal, legs as inputs', () => {
  const F = 20000n;
  const leg = (sale: string, amt = '5000'): CashLegRef => ({ legEventId: randomUUID(), saleEventId: sale, amountMinor: amt });
  /** a window after everything seeded so far */
  async function from(): Promise<string> { return (await maxNr())!; }
  const run = async (i: Partial<ExpectedCashInput> & Pick<ExpectedCashInput, 'afterNr' | 'carriedIn' | 'prevHeld' | 'held'>): Promise<string> =>
    (await computeExpectedCash(h.db, { cashRegisterId: ID.register, floatMinor: F, throughNr: await maxNr(), ...i })).expectedMinor;

  it('(3) two sessions: held at close 1, finalised in session 2: float+50,00 then float+80,00-50,00', async () => {
    const a = await from();
    const saleId = nextId();
    const L = leg(String(saleId));
    // session 1 closes with the order open: window (a, a], nothing finalised
    expect(await run({ afterNr: a, throughNr: a, carriedIn: [], prevHeld: [], held: [L] })).toBe(String(F + 5000n));
    // the order is finalised: 80,00 cash in ONE payment row (50,00 taken earlier + 30,00 now)
    await direct(8000n, [['cash', 8000n]], { id: saleId });
    expect(await run({ afterNr: a, carriedIn: [L], prevHeld: [L], held: [] })).toBe(String(F + 8000n - 5000n));
  });

  it('(4) setting off: a leg taken with no drawer open, carried in (no previous close), finalised in the session: float+80,00', async () => {
    const a = await from();
    const saleId = nextId();
    const L = leg(String(saleId));
    await direct(8000n, [['cash', 8000n]], { id: saleId });
    const r = await computeExpectedCash(h.db, { cashRegisterId: ID.register, floatMinor: F, afterNr: a, throughNr: await maxNr(), carriedIn: [L], prevHeld: [], held: [] });
    expect(r.expectedMinor).toBe(String(F + 8000n));
    expect(r.bankedLegsOutMinor).toBe('0');
  });

  it('(5) setting off: carried in, still open at close A (+50,00 once), finalised in session B (+80,00-50,00)', async () => {
    const a = await from();
    const saleId = nextId();
    const L = leg(String(saleId));
    expect(await run({ afterNr: a, throughNr: a, carriedIn: [L], prevHeld: [], held: [L] })).toBe(String(F + 5000n));   // C* empty: held counts
    await direct(8000n, [['cash', 8000n]], { id: saleId });
    expect(await run({ afterNr: a, carriedIn: [L], prevHeld: [L], held: [] })).toBe(String(F + 8000n - 5000n));          // C* = {L}
  });

  it('a banked leg whose sale is NOT in the window (still open) subtracts nothing', async () => {
    const a = await from();
    const L = leg(randomUUID());
    expect(await run({ afterNr: a, throughNr: a, carriedIn: [L], prevHeld: [L], held: [L] })).toBe(String(F));
  });

  it('a leg whose sale was finalised in an EARLIER window is not subtracted in this one', async () => {
    const saleId = nextId();
    const L = leg(String(saleId));
    await direct(8000n, [['cash', 8000n]], { id: saleId });
    const b = await from();
    expect(await run({ afterNr: b, throughNr: b, carriedIn: [L], prevHeld: [L], held: [] })).toBe(String(F));
  });

  it('a non-UUID saleEventId or legEventId is refused drawer-state-inconsistent (not a raw cast error)', async () => {
    const a = await from();
    for (const bad of [{ ...leg(randomUUID()), saleEventId: 'not-a-uuid' }, { ...leg(randomUUID()), legEventId: 'x' }]) {
      const e = await run({ afterNr: a, carriedIn: [bad], prevHeld: [bad], held: [] }).catch((x: unknown) => x);
      expect((e as DrawerError).code).toBe('drawer-state-inconsistent');
    }
  });

  it('afterNr set with throughNr null is a caller bug: refused, not silently the float', async () => {
    const e = await run({ afterNr: await from(), throughNr: null, carriedIn: [], prevHeld: [], held: [] }).catch((x: unknown) => x);
    expect((e as DrawerError).code).toBe('drawer-state-inconsistent');
  });

  it('a refund total above float + sales gives a NEGATIVE expected figure (owed to U-D5b: the frozen payload is >= 0)', async () => {
    const earlier = await direct(500n, [['cash', 500n]]);
    const b = await from();
    await correct(h.db, aFullCancellation(earlier, nextId(), { payments: cashRefund(500n), ...RQ }));
    const r = await computeExpectedCash(h.db, { cashRegisterId: ID.register, floatMinor: 0n, afterNr: b, throughNr: await maxNr(), carriedIn: [], prevHeld: [], held: [] });
    expect(r.expectedMinor).toBe('-500');
  });

  it('malformed or contradictory leg inputs are refused drawer-state-inconsistent', async () => {
    const a = await from();
    const L = leg(randomUUID());
    for (const bad of [
      { carriedIn: [{ ...L, amountMinor: '05' }], prevHeld: [], held: [] },
      { carriedIn: [L, L], prevHeld: [], held: [] },
      { carriedIn: [L], prevHeld: [{ ...L, amountMinor: '4000' }], held: [] },
    ]) {
      const e = await run({ afterNr: a, ...bad }).catch((x: unknown) => x);
      expect((e as DrawerError).code).toBe('drawer-state-inconsistent');
    }
  });
});
