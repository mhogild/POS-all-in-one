/**
 * Spike S-R3 (item 7, day-end PLAN §4): expected cash over item-4 fixtures. TEST-ONLY; U-D5 promotes the SQL.
 *
 * Hand-computed (AC-Z.25 fixture day): float 100000; cash sales 4500 and 3249 (3200 CASH + 49 CASH_ROUNDING);
 * card 6000; cash partial refund 1200 on the first sale; training cash 2000 and voided cash 1500 (both excluded):
 * 100000 + 4500 + 3200 - 1200 = 106500. Item 6 legs do not exist yet, so this covers item-4 payments only.
 *
 * Sales go through the checkout service where the catalogue can price them (whole kroner); a sale with øre, a
 * rounding-only sale, a mixed tender, a training and a voided sale go through `finaliseSale` with legs from the
 * real `cashPort`/`manualCardPort` (the catalogue sells no øre). Corrections and the voided sale go through the fixtures `correct`/`sell`, which mint one genuine single-spend
 * `AuthorityGrant` per call (U-A4a, tests/support/authority.ts); the arithmetic is unchanged.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { asPaymentType, asTransId, type MinorUnits } from '../../src/contract/types';
import type { FinalisationResult } from '../../src/core/finalise';
import { cashPort, manualCardPort, PAYMENT_TYPE, toFinalisePayments, type TenderLeg } from '../../src/checkout/payment';
import { harness, CTX, type Harness } from '../checkout/checkout-fixture';
import { aSale, closeAll, DKK, eventId, ID } from '../core/finalise-fixture';
import { ensureCredential } from '../support/authority';
import { aFullCancellation, aPartialRefund, correct, sell } from '../core/correction-fixture';

afterAll(closeAll);

const FLOAT = 100000n;
let h: Harness;
let n = 0x100;
const nextId = (): ReturnType<typeof eventId> => eventId((n++).toString(16));
const m = (x: bigint): MinorUnits => x as MinorUnits;
/**
 * The requester of every correction and void. The harness enrols employee 1002 with its own operator kit's pepper,
 * so the authority fixture (`tests/support/authority.ts`, its own pepper) cannot sign 1002 in. Corrections and the
 * voided sale are therefore attributed to a second synthetic employee created here; payment rows keep `empId` 1002.
 */
const RQ = { employeeId: '018f7b00-0004-7000-8000-0000000000ab', empId: '9002' } as const;

/** Σ signed CASH rows of the register (applied amounts, D-403); CASH_ROUNDING never counted (D-402/D-424). */
const EXPECTED_SQL = `
SELECT COALESCE(SUM(CASE t.amnt_tp WHEN 'C' THEN p.amount_minor ELSE -p.amount_minor END), 0)::text AS s
  FROM transaction_payment p JOIN journal_transaction t ON t.id = p.transaction_id
 WHERE t.cash_register_id = $1 AND p.payment_type = 'CASH' AND t.training_id = false AND t.void_transaction = false`;
const expected = async (): Promise<bigint> =>
  FLOAT + BigInt((await h.db.query<{ s: string }>(EXPECTED_SQL, [ID.register]))[0]!.s);

async function legs(parts: readonly ['cash' | 'card', bigint][]): Promise<TenderLeg[]> {
  const out: TenderLeg[] = [];
  for (const [kind, due] of parts) {
    const ctx = { dueInclMinor: m(due), currency: 'DKK', saleEventId: nextId() } as const;
    const r = kind === 'cash'
      ? await cashPort().tender({ method: 'cash' }, ctx)
      : await manualCardPort().tender({ method: 'card-manual', confirmation: 'approved' }, ctx);
    if (r.status !== 'approved') throw new Error('declined');
    out.push(...r.legs);
  }
  return out;
}

/** A one-line direct sale of `due` incl. VAT 25 % with the port legs for `parts`. */
async function direct(due: bigint, parts: readonly ['cash' | 'card', bigint][], flags: { training?: boolean; void?: boolean } = {}):
  Promise<FinalisationResult> {
  const ex = due - (due + 2n) / 5n;                       // 25 % incl. -> ex, half-up on the VAT part
  const id = nextId();
  return sell(h.db, aSale({
    ...RQ, eventId: id, transId: asTransId(String(id)), transAmntInMinor: m(due), transAmntExMinor: m(ex),
    trainingId: flags.training ?? false, voidTransaction: flags.void ?? false,
    lines: [{ nr: '1', lineId: `L-${due}`, lineType: 'article', description: 'Kaffe', lineAmntInMinor: m(due),
      lineAmntExMinor: m(ex), qnt: '1.000000', artId: 'COFFEE', taxRule: aSale().lines[0]!.taxRule }],
    payments: toFinalisePayments(await legs(parts), '1002'),
  }));
}

async function sellInService(names: string[], method: 'cash' | 'card-manual'): Promise<FinalisationResult['transactionId']> {
  const svc = h.service();
  for (const name of names) await svc.addLine(h.line(name));
  const out = await svc.finalise(method === 'cash' ? { method } : { method, confirmation: 'approved' });
  if (out.status !== 'finalised' || out.order.sale === null) throw new Error('not finalised');
  const id = out.order.sale.transactionId;
  await svc.next();
  return id;
}

const original = (id: string): FinalisationResult => ({ transactionId: id } as unknown as FinalisationResult);
const lineOf = async (txId: string): Promise<{ line_id: string; in: bigint; ex: bigint }> => {
  const r = (await h.db.query<{ line_id: string; i: bigint; e: bigint }>(
    `SELECT line_id, line_amnt_in_minor AS i, line_amnt_ex_minor AS e FROM transaction_line WHERE transaction_id = $1 ORDER BY nr`,
    [txId]))[0]!;
  return { line_id: r.line_id, in: BigInt(r.i), ex: BigInt(r.e) };
};
const cashRefund = (amt: bigint, extra: [bigint, string] | null = null) => [
  { nr: '1', paymentType: asPaymentType('CASH'), amountMinor: m(amt), empId: '1002', label: 'Kontant retur' },
  ...(extra === null ? [] : [{ nr: '2', paymentType: asPaymentType('CASH_ROUNDING'), amountMinor: m(extra[0]), empId: '1002', label: extra[1] }]),
];

describe('S-R3 expected cash over item-4 fixtures', () => {
  let sale1: string; let sale2: FinalisationResult; let cardSale: string;

  beforeAll(async () => {
    h = await harness();
    await h.db.query(
      `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, role, created_at)
       VALUES ($1, $2, $3, 'Test', 'Anmoder', 'staff', '2026-05-01T08:00:00Z')`, [RQ.employeeId, ID.company, RQ.empId]);
    await ensureCredential(h.db, ID.company, RQ.employeeId, 'staff');
  }, 240_000);

  it('(a) fixture day = 106500; rounding, training, void and a rounding-only sale contribute nothing', async () => {
    expect(await expected()).toBe(FLOAT);
    sale1 = await sellInService(['Chokoladekage'], 'cash');                              // 4500
    sale2 = await direct(3249n, [['cash', 3249n]]);                                      // 3200 CASH + 49 CASH_ROUNDING
    cardSale = await sellInService(['Hindbærsnitte', 'Danskvand'], 'card-manual');       // 3500 + 2500
    expect(await expected()).toBe(FLOAT + 4500n + 3200n);
    const l = await lineOf(sale1);
    const r = await correct(h.db, aPartialRefund(original(sale1), nextId(),
      [{ lineId: l.line_id, inMinor: 1200n, exMinor: 960n }], { payments: cashRefund(1200n), ...RQ }));
    expect(r.payload.transAmntInMinor).toBe('1200');
    await direct(2000n, [['cash', 2000n]], { training: true });
    await direct(1500n, [['cash', 1500n]], { void: true });
    await direct(49n, [['cash', 49n]]);                                                  // D-424: rounding leg only
    expect(await expected()).toBe(106500n);
    const tenders = await h.db.query<{ payment_type: string; n: string }>(
      `SELECT payment_type, count(*)::text AS n FROM transaction_payment GROUP BY 1 ORDER BY 1`);
    expect(tenders.map((t) => t.payment_type)).toEqual(['CARD_MANUAL', 'CASH', 'CASH_ROUNDING']);
    const rounding = await h.db.query<{ s: string }>(`SELECT sum(amount_minor)::text AS s FROM transaction_payment WHERE payment_type = 'CASH_ROUNDING'`);
    expect(rounding[0]!.s).toBe('98');                                                   // 49 + 49 exist, and are NOT in 106500
    expect(Object.values(PAYMENT_TYPE).map((p) => p.paymentType).sort()).toEqual(['CARD_MANUAL', 'CASH', 'CASH_ROUNDING']);
  });

  it('(a) mixed sale counts only its CASH leg; a card sale refunded in cash lowers expected', async () => {
    await direct(5000n, [['card', 3000n], ['cash', 2000n]]);
    expect(await expected()).toBe(108500n);
    const l = await lineOf(cardSale);
    await correct(h.db, aPartialRefund(original(cardSale), nextId(),
      [{ lineId: l.line_id, inMinor: 1000n, exMinor: 800n }], { payments: cashRefund(1000n), ...RQ }));
    expect(await expected()).toBe(107500n);
  });

  it('(b) refund shapes: plain CASH 3249 is structurally off the 50-øre drawer, CASH 3200 + CASH_ROUNDING 49 is not', async () => {
    // The drawer holds only 50-øre multiples (D-402), so a physical payout is one of those; variance = paid-out change minus expected change.
    const drawerResidual = (delta: bigint): bigint[] => {           // counted - expected, for the two nearest payouts
      const out = -delta; const lo = (out / 50n) * 50n;              // delta is the (negative) change in expected cash
      return [out - lo, out - (lo + 50n)].sort((x, y) => Number(x - y)).map((x) => (x === 0n ? 0n : x));
    };
    const before = await expected();
    await correct(h.db, aFullCancellation(sale2, nextId(), { payments: cashRefund(3249n), ...RQ }));
    const dPlain = (await expected()) - before;
    expect(dPlain).toBe(-3249n);
    expect(drawerResidual(dPlain)).toEqual([-1n, 49n]);               // pay 32,50 -> short 1; pay 32,00 -> over 49: never 0

    const sale3 = await direct(3249n, [['cash', 3249n]]);
    const b2 = await expected();
    await correct(h.db, aFullCancellation(sale3, nextId(), { payments: cashRefund(3200n, [49n, 'Afrunding']), ...RQ }));
    const dRounded = (await expected()) - b2;
    expect(dRounded).toBe(-3200n);                                    // the CASH_ROUNDING 49 leg is excluded
    expect(drawerResidual(dRounded)).toContain(0n);

    // A partial refund of 1234: any øre amount is accepted by recordCorrection (no 50-øre rule), residual within 49.
    const l = await lineOf(sale1);
    const b3 = await expected();
    await correct(h.db, aPartialRefund(original(sale1), nextId(),
      [{ lineId: l.line_id, inMinor: 1234n, exMinor: 987n }], { payments: cashRefund(1234n), ...RQ }));
    const d = (await expected()) - b3;
    expect(d).toBe(-1234n);
    expect(drawerResidual(d)).toEqual([-16n, 34n]);                  // pay 12,50 -> short 16; pay 12,00 -> over 34
  });

  it('(c) no correction line carries art_group_id (G-Z5); the service sale lines do', async () => {
    const corr = await h.db.query<{ n: string; g: string }>(
      `SELECT count(*)::text AS n, count(l.art_group_id)::text AS g FROM transaction_line l
         JOIN journal_transaction t ON t.id = l.transaction_id WHERE t.corrects_transaction_id IS NOT NULL`);
    expect(Number(corr[0]!.n)).toBe(5);
    expect(corr[0]!.g).toBe('0');
    const svc = await h.db.query<{ g: string | null }>(
      `SELECT l.art_group_id AS g FROM transaction_line l WHERE l.transaction_id = $1`, [sale1]);
    expect(svc[0]!.g).not.toBeNull();
    void CTX; void DKK;
  });
});
