/**
 * Item 7, U-D7a1: the period assembly (AC-Z.33, 34, 36, 37, 41/42, 45; D-787, D-875, P-5, P-9). One PGlite (the checkout harness).
 * Fixture, period 1 (no Z yet): cash 1000 outside any session; S1 float 100000 with cash 4500 and a cash refund of 1200, closed clean;
 * cash 300 outside; S2 float 50000 with a card sale of 2000, left OPEN. Period 2 (after a stand-in Z): P-9 empty period, then the AC-Z.33
 * falsifier (a 50,00 leg held at a close, its order finalised between sessions for 80,00 of cash: 3000, not 8000), a leg held at TWO closes
 * (subtracted once), a leg whose sale is training (not subtracted, D-875), another register excluded, an unknown tender, inverted bounds.
 * Order matters: the destructive cases run last. Nothing here runs on Postgres (PG17-unproven, D-224).
 */
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { cashPort, manualCardPort, toFinalisePayments, type TenderLeg } from '../../src/checkout/payment';
import { asEventId, asPaymentType, asTransId, type MinorUnits } from '../../src/contract/types';
import { listOpenOrders } from '../../src/drawer/open-orders-interim';
import { createDrawerService } from '../../src/drawer/service';
import type { OpenOrdersView } from '../../src/drawer/types';
import { NR_DESC } from '../../src/journal/repository';
import { appendDrawerClosed, appendDrawerOpened, appendZReport } from '../../src/journal/day-end-events';
import { append } from '../../src/journal/repository';
import { ZReportError } from '../../src/reports/errors';
import { assemblePeriod, NR_DESC_SQL, type PeriodAssembly } from '../../src/reports/period-assembly';
import type { ZReportV1 } from '../../src/reports/period-types';
import { harness, type Harness } from '../checkout/checkout-fixture';
import type { DrawerClosedV1, DrawerOpenedV1 } from '../../src/drawer/types';
import { aPartialRefund, correct, sell } from '../core/correction-fixture';
import { aSale, closeAll, eventId, ID, installSigningKey, devKey, KEY_VERSION, REGISTER_ID_B } from '../core/finalise-fixture';
import { ensureCredential } from '../support/authority';

afterAll(closeAll);

const REG = { companyId: ID.company, cashRegisterId: ID.register } as const;
const STAFF = ID.employee;
const RQ = { employeeId: '018f7b00-0004-7000-8000-0000000000ab', empId: '9002' } as const;
const T0 = new Date('2026-11-01T08:00:00.000Z');

let h: Harness;
let n = 0x500;
let legsNow: { legEventId: string; saleEventId: string; paymentType: string; amountMinor: bigint }[] = [];
const nextId = (): ReturnType<typeof eventId> => eventId((n++).toString(16));
const m = (x: bigint): MinorUnits => x as MinorUnits;
const reader = async (db: Parameters<typeof listOpenOrders>[0], q: Parameters<typeof listOpenOrders>[1]): Promise<OpenOrdersView> =>
  legsNow.length === 0 ? listOpenOrders(db, q)
    : { count: 1, openValueMinor: 0n, takenLegsMinor: 0n, latestStartedOrderId: 'o', orders: [{ orderId: 'o', active: true, legs: legsNow }] };
let svc: ReturnType<typeof createDrawerService>;
const signed = (employeeId: string) => h.kit.signInAs({ ...REG, employeeId });
const open = async (floatMinor: bigint) => svc.openDrawer(await signed(STAFF), { floatMinor });
const count = async (countedMinor: bigint) => svc.submitCount(await signed(STAFF), { countedMinor });
async function closeClean(): Promise<void> {
  const probe = await count(0n);
  await count(probe.expectedMinor);
  await svc.confirmClose(await signed(STAFF), {});
}

async function legs(parts: readonly ['cash' | 'card', bigint][]): Promise<TenderLeg[]> {
  const out: TenderLeg[] = [];
  for (const [kind, due] of parts) {
    const ctx = { dueInclMinor: m(due), currency: 'DKK', saleEventId: nextId() } as const;
    const r = kind === 'cash' ? await cashPort().tender({ method: 'cash' }, ctx) : await manualCardPort().tender({ method: 'card-manual', confirmation: 'approved' }, ctx);
    if (r.status !== 'approved') throw new Error('declined');
    out.push(...r.legs);
  }
  return out;
}
async function direct(due: bigint, parts: readonly ['cash' | 'card', bigint][], flags: { training?: boolean; id?: string; registerId?: string; at?: Date } = {}) {
  const ex = due - (due + 2n) / 5n;
  const id = flags.id === undefined ? nextId() : asEventId(flags.id);
  return sell(h.db, aSale({
    ...RQ, eventId: id, transId: asTransId(String(id)), transAmntInMinor: m(due), transAmntExMinor: m(ex), trainingId: flags.training ?? false,
    ...(flags.registerId === undefined ? {} : { cashRegisterId: flags.registerId }),
    ...(flags.at === undefined ? {} : { occurredAt: flags.at }),
    lines: [{ nr: '1', lineId: `L-${due}`, lineType: 'article', description: 'Kaffe', lineAmntInMinor: m(due),
      lineAmntExMinor: m(ex), qnt: '1.000000', artId: 'COFFEE', taxRule: aSale().lines[0]!.taxRule }],
    payments: toFinalisePayments(await legs(parts), '1002'),
  }));
}
const maxNr = async (): Promise<string> => (await h.db.query<{ nr: string }>(`SELECT nr FROM journal_transaction WHERE cash_register_id = $1 ORDER BY ${NR_DESC} LIMIT 1`, [ID.register]))[0]!.nr;
const heldLeg = (sale: string, amt: bigint) => ({ legEventId: randomUUID(), saleEventId: sale, paymentType: 'CASH', amountMinor: amt });
const assemble = (): Promise<PeriodAssembly> => h.db.transaction((tx) => assemblePeriod(tx, REG));
const refused = async (p: Promise<unknown>): Promise<ZReportError> => {
  const e = await p.then(() => null, (x: unknown) => x);
  expect(e).toBeInstanceOf(ZReportError);
  return e as ZReportError;
};
const salesCount = (a: PeriodAssembly): number => [...a.figures.totals.values()].reduce((s, t) => s + t.sales.count, 0);

/** A stand-in `report.z_generated` row (a strict, empty-figure ZReportV1): U-D7b writes the real ones. */
async function standInZ(zNumber: number, fromNr: string | null, throughNr: string | null, regId: string = ID.register): Promise<void> {
  const payload: ZReportV1 = {
    schemaVersion: 1, contentVersion: 1, provisional: true, cashRegisterId: regId, periodZNumber: zNumber, zNumber,
    fromNrExclusive: fromNr, throughNr, firstNr: null, lastNr: null, transDates: [], totals: [], tenders: [], vatRates: [], training: [], voided: [],
    vatReconciliation: [], sellers: [], empPayments: [], artGroups: [], openingFloatMinor: null, drawerSessions: [], openCashBoxCount: 0,
    grandTotals: [], grandTotalCheck: [],
    zeroByAbsence: { receiptProformaCount: 0, receiptProformaAmountMinor: '0', discountCount: 0, discountAmountMinor: '0', receiptDeliveryCount: 0, receiptDeliveryAmountMinor: '0' },
    openOrders: { count: 0, openValueMinor: '0', takenLegsMinor: '0' }, cashOutsideSessionsMinor: '0',
  };
  await h.db.transaction((tx) => appendZReport(tx, {
    eventId: asEventId(randomUUID()), companyId: ID.company, locationId: ID.location, cashRegisterId: regId, employeeId: ID.employee, occurredAt: T0,
  }, payload));
}

beforeAll(async () => {
  h = await harness();
  svc = createDrawerService({ ...REG, db: h.db, sessions: h.kit.registry, locationId: ID.location, clock: () => T0, standardFloatMinor: null, openOrders: reader });
  await h.db.query(
    `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, role, created_at) VALUES ($1, $2, $3, 'Test', 'Anmoder', 'staff', '2026-05-01T08:00:00Z')`,
    [RQ.employeeId, ID.company, RQ.empId]);
  await ensureCredential(h.db, ID.company, RQ.employeeId, 'staff');
  await h.db.query(
    `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number) VALUES ($1, $2, $3, $4, 'SN-0002')`,
    [ID.registerB, ID.company, ID.location, REGISTER_ID_B]);
  await installSigningKey(h.db, { id: ID.signingKeyB, cashRegisterId: ID.registerB, keyVersion: KEY_VERSION, key: devKey(), validFrom: '2024-01-01T00:00:00Z' });
}, 240_000);

describe('pins', () => {
  it('NR_DESC_SQL is the repository rule verbatim (src/reports may not import it)', () => {
    expect(NR_DESC_SQL).toBe(NR_DESC);
  });
});

describe('P-9: a register that never traded', () => {
  it('returns empty figures, null bounds, no sessions and 0 outside cash without calling the figures layer', async () => {
    const a = await assemble();
    expect(a).toMatchObject({ neverTraded: true, previousZ: null, periodZNumber: 1, afterNr: null, throughNr: null, firstNr: null, lastNr: null,
      transDates: [], drawerSessions: [], openSessionId: null, openingFloatMinor: null, openCashBoxCount: 0, cashOutsideSessionsMinor: 0n, heldLegsFinalisedOutside: [] });
    expect(a.figures.totals.size + a.figures.tenders.size + a.figures.artGroups.size + a.figures.vatReconciliation.size).toBe(0);
  });
});

describe('first period (AC-Z.34, 36, 37, 41/42): afterNr null, two sessions, one still open', () => {
  let first: PeriodAssembly;
  it('assembles bounds, figures, both sessions and the outside cash', async () => {
    await direct(1000n, [['cash', 1000n]]);                                   // outside (before S1)
    await open(100000n);
    const sale = await direct(4500n, [['cash', 4500n]]);
    const lineId = (await h.db.query<{ line_id: string }>(`SELECT line_id FROM transaction_line WHERE transaction_id = $1 ORDER BY nr`, [sale.transactionId]))[0]!.line_id;
    await correct(h.db, aPartialRefund(sale, nextId(), [{ lineId, inMinor: 1200n, exMinor: 960n }], {
      payments: [{ nr: '1', paymentType: asPaymentType('CASH'), amountMinor: m(1200n), empId: '1002', label: 'Kontant retur' }], ...RQ }));
    await closeClean();
    await direct(300n, [['cash', 300n]]);                                     // outside (between S1 and S2)
    await open(50000n);
    await direct(2000n, [['card', 2000n]]);                                   // card: no cash

    first = await assemble();
    expect(first).toMatchObject({ neverTraded: false, previousZ: null, periodZNumber: 1, afterNr: null, throughNr: await maxNr(), firstNr: '1', openCashBoxCount: 2, openingFloatMinor: '100000' });
    expect(first.lastNr).toBe(first.throughNr);
    expect(first.transDates.length).toBeGreaterThan(0);
    const [tot] = await h.db.query<{ n: string }>(`SELECT count(*)::text AS n FROM journal_transaction WHERE cash_register_id = $1 AND amnt_tp = 'C'`, [ID.register]);
    expect(salesCount(first)).toBe(Number(tot!.n));                           // the figures cover every sale of the period (direct SQL)
  });

  it('S1 closed with a signed expected figure and its counts; S2 open with its close side null and no expected figure (TM-F8)', () => {
    const [s1, s2] = first.drawerSessions;
    expect(first.drawerSessions).toHaveLength(2);
    expect(s1).toMatchObject({ sessionSeq: 1, floatMinor: '100000', countedMinor: s1!.expectedMinor, varianceMinor: '0', reasonCode: null, countAttemptCount: 2, xReportsInSession: [], openedBy: STAFF, closedBy: STAFF });
    expect(s1!.closeEventId).not.toBeNull();
    expect(s2).toMatchObject({ sessionSeq: 2, floatMinor: '50000', closeEventId: null, closedBy: null, countedMinor: null, expectedMinor: null, varianceMinor: null, countAttemptCount: 0, xReportsInSession: [] });
    expect(first.openSessionId).toBe(s2!.sessionId);
  });

  it('AC-Z.33 legacy shape: the two cash sales outside any session (1000 + 300) are reported, the in-session cash is not', () => {
    expect(first.cashOutsideSessionsMinor).toBe(1300n);
    expect(first.heldLegsFinalisedOutside).toEqual([]);
  });

  it('once S2 is closed the same period reads with two closed sessions and nothing open', async () => {
    await closeClean();
    const a = await assemble();
    expect(a.openSessionId).toBeNull();
    expect(a.drawerSessions.map((s) => s.closeEventId !== null)).toEqual([true, true]);
    expect(a.cashOutsideSessionsMinor).toBe(1300n);
  });
});

describe('second period, after a stand-in Z', () => {
  let z1Through: string;
  it('afterNr = the previous Z throughNr; an empty period (P-9 shape: after == through) has empty figures and increments the number', async () => {
    z1Through = await maxNr();
    await standInZ(1, null, z1Through);
    const a = await assemble();
    expect(a).toMatchObject({ neverTraded: false, periodZNumber: 2, afterNr: z1Through, throughNr: z1Through, firstNr: null, lastNr: null, transDates: [],
      drawerSessions: [], cashOutsideSessionsMinor: 0n });
    expect(a.previousZ).toMatchObject({ zNumber: 1, throughNr: z1Through });
    expect(a.figures.totals.size).toBe(0);
  });

  it('AC-Z.33 falsifier: a 50,00 leg held at a close, its order finalised between sessions with 80,00 cash -> 3000, not 8000; held at TWO closes counts once', async () => {
    const L = heldLeg(randomUUID(), 5000n);
    await open(20000n);                                                       // S3: nothing carried in
    legsNow = [L];
    await closeClean();                                                       // held at close 1 (expected = 20000 + 5000, counted clean)
    await open(20000n);                                                       // S4 carries L in (C* with close 1) ...
    await closeClean();                                                       // ... and holds it again at close 2
    legsNow = [];
    await direct(8000n, [['cash', 8000n]], { id: L.saleEventId });            // finalised outside every session
    const a = await assemble();
    expect(a.periodZNumber).toBe(2);
    expect(a.drawerSessions.map((s) => s.sessionSeq)).toEqual([3, 4]);
    expect(a.heldLegsFinalisedOutside).toEqual([{ legEventId: L.legEventId, saleEventId: L.saleEventId, amountMinor: '5000' }]);
    expect(a.cashOutsideSessionsMinor).toBe(3000n);
    expect(a.cashOutsideSessionsMinor).not.toBe(8000n);                       // the falsifier: the double report
    expect(a.firstNr).not.toBeNull();
  });

  it('D-875: a leg whose sale is finalised as TRAINING is not subtracted (its payment rows are not in the raw sum either)', async () => {
    const T = heldLeg(randomUUID(), 4000n);
    await open(20000n);
    legsNow = [T];
    await closeClean();
    legsNow = [];
    await direct(4000n, [['cash', 4000n]], { id: T.saleEventId, training: true });
    const a = await assemble();
    expect(a.cashOutsideSessionsMinor).toBe(3000n);
    expect(a.heldLegsFinalisedOutside).toHaveLength(1);                       // only the 50,00 leg
  });

  it('another register is excluded: its sale changes neither the figures, the nr bounds nor the outside cash', async () => {
    const before = await assemble();
    await direct(9900n, [['cash', 9900n]], { registerId: ID.registerB });
    const after = await assemble();
    expect(after.throughNr).toBe(before.throughNr);
    expect(salesCount(after)).toBe(salesCount(before));
    expect(after.cashOutsideSessionsMinor).toBe(before.cashOutsideSessionsMinor);
    const b = await h.db.transaction((tx) => assemblePeriod(tx, { companyId: ID.company, cashRegisterId: ID.registerB }));
    expect(b).toMatchObject({ neverTraded: false, previousZ: null, periodZNumber: 1, cashOutsideSessionsMinor: 9900n, drawerSessions: [] });
  });
});

describe('refusals (D-787, D-851): last, because they plant bad rows', () => {
  it('an unknown tender in the period surfaces as unknown-payment-type, never as zero; fixed once the type is known', async () => {
    const [row] = await h.db.query<{ transaction_id: string }>(
      `SELECT p.transaction_id FROM transaction_payment p JOIN journal_transaction t ON t.id = p.transaction_id
        WHERE t.cash_register_id = $1 AND p.payment_type = 'CASH' AND t.training_id = false AND t.void_transaction = false ORDER BY char_length(t.nr) DESC, t.nr COLLATE "C" DESC LIMIT 1`, [ID.register]);
    await h.db.query('ALTER TABLE transaction_payment DISABLE TRIGGER ALL');
    await h.db.query(`UPDATE transaction_payment SET payment_type = 'MOBILEPAY' WHERE transaction_id = $1`, [row!.transaction_id]);
    await h.db.query('ALTER TABLE transaction_payment ENABLE TRIGGER ALL');
    expect((await refused(assemble())).code).toBe('unknown-payment-type');
    await h.db.query('ALTER TABLE transaction_payment DISABLE TRIGGER ALL');
    await h.db.query(`UPDATE transaction_payment SET payment_type = 'CASH' WHERE transaction_id = $1`, [row!.transaction_id]);
    await h.db.query('ALTER TABLE transaction_payment ENABLE TRIGGER ALL');
    await expect(assemble()).resolves.toBeDefined();
  });

  it('a previous Z ending above the register\'s highest nr (inverted bounds) is invalid-nr', async () => {
    await standInZ(2, await maxNr(), '9999999');
    expect((await refused(assemble())).code).toBe('invalid-nr');
  });

});

/** M-1 / N-2 (review): states the rules cannot produce, each on its OWN register because the journal is append-only. */
describe('refuse, never flag (D-894): impossible journals; AC-Z.34 past midnight', () => {
  const newRegister = async (withKey = false): Promise<string> => {
    const id = randomUUID();
    await h.db.query(`INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number) VALUES ($1, $2, $3, $4, 'SN-X')`,
      [id, ID.company, ID.location, `X-${id.slice(0, 8)}`]);
    if (withKey) await installSigningKey(h.db, { id: randomUUID(), cashRegisterId: id, keyVersion: KEY_VERSION, key: devKey(), validFrom: '2024-01-01T00:00:00Z' });
    return id;
  };
  const ctx = (reg: string) => ({ eventId: asEventId(randomUUID()), companyId: ID.company, locationId: ID.location, cashRegisterId: reg, employeeId: ID.employee, occurredAt: T0 });
  const opened = (reg: string, sessionId: string, periodZNumber: number): DrawerOpenedV1 => ({
    schemaVersion: 1, sessionId, sessionSeq: 1, periodZNumber, cashRegisterId: reg, floatMinor: '10000', denominations: null, openedAfterNr: null,
    carriedInCashLegs: [], standardFloatMinor: null, floatDeviationMinor: null });
  const closedOf = (reg: string, sessionId: string): DrawerClosedV1 => {
    const attempt = { countedMinor: '10000', denominations: null, expectedMinor: '10000', varianceMinor: '0', throughNr: null, submittedBy: ID.employee };
    return { schemaVersion: 1, sessionId, cashRegisterId: reg, floatMinor: '10000', countedMinor: '10000', denominations: null, expectedMinor: '10000', varianceMinor: '0',
      reasonCode: null, closedThroughNr: null, countAttempts: [attempt], heldCashLegs: [], xReportsInSession: [] };
  };
  const inconsistent = async (reg: string): Promise<ZReportError> => {
    const e = await refused(h.db.transaction((tx) => assemblePeriod(tx, { companyId: ID.company, cashRegisterId: reg })));
    expect(e.code).toBe('period-state-inconsistent');
    return e;
  };

  it('a session of an earlier period that was never closed -> period-state-inconsistent', async () => {
    const reg = await newRegister();
    await h.db.transaction((tx) => appendDrawerOpened(tx, ctx(reg), opened(reg, randomUUID(), 1)));
    await standInZ(1, null, null, reg);                                        // a Z over an open drawer: the rules never write one
    expect((await inconsistent(reg)).message).toMatch(/never closed/);
  });

  it('a drawer.closed without its drawer.opened -> refused', async () => {
    const reg = await newRegister();
    await h.db.transaction((tx) => appendDrawerClosed(tx, ctx(reg), closedOf(reg, randomUUID())));
    expect((await inconsistent(reg)).message).toMatch(/has no drawer\.opened/);
  });

  it('a malformed previous Z (fails the v1 check) -> refused, never read leniently', async () => {
    const reg = await newRegister();
    await h.db.transaction((tx) => append(tx, { ...ctx(reg), eventType: 'report.z_generated', payload: { schemaVersion: 1, cashRegisterId: reg, zNumber: 1, throughNr: '5' },
      schemaVersion: 1, saftEventType: 'report.z_generated', saftPredefinedBasicId: null }));
    expect((await inconsistent(reg)).message).toMatch(/fails the v1 check/);
  });

  it('two previous Zs sharing the top zNumber -> refused (N-2)', async () => {
    const reg = await newRegister();
    await standInZ(1, null, null, reg);
    await standInZ(1, null, null, reg);
    expect((await inconsistent(reg)).message).toMatch(/share zNumber 1/);
  });

  describe('the narrowed drawer read (U-D8c, D-950): history two Zs back', () => {
    const twoZs = async (reg: string): Promise<void> => { await standInZ(1, null, null, reg); await standInZ(2, null, null, reg); };   // current period is 3
    it('a period-1 session left unclosed behind Zs 1 and 2 is still refused (not read as history)', async () => {
      const reg = await newRegister();
      await h.db.transaction((tx) => appendDrawerOpened(tx, ctx(reg), opened(reg, randomUUID(), 1)));
      await twoZs(reg);
      expect((await inconsistent(reg)).message).toMatch(/never closed/);
    });
    it('an orphan close behind two Zs is still refused', async () => {
      const reg = await newRegister();
      await h.db.transaction((tx) => appendDrawerClosed(tx, ctx(reg), closedOf(reg, randomUUID())));
      await twoZs(reg);
      expect((await inconsistent(reg)).message).toMatch(/has no drawer\.opened/);
    });
    it('a session id opened twice (both closed, period 1) behind two Zs is still refused', async () => {
      const reg = await newRegister();
      const sid = randomUUID();
      await h.db.transaction(async (tx) => {
        await appendDrawerOpened(tx, ctx(reg), opened(reg, sid, 1));
        await appendDrawerOpened(tx, ctx(reg), { ...opened(reg, sid, 1), sessionSeq: 2 });
        await appendDrawerClosed(tx, ctx(reg), closedOf(reg, sid));
      });
      await twoZs(reg);
      expect((await inconsistent(reg)).message).toMatch(/more than one drawer\.opened/);
    });
    it('a closed period-1 session with a malformed close payload behind two Zs is NOT refused here: the payload check on older history is U-D9\'s (D-950)', async () => {
      const reg = await newRegister();
      const sid = randomUUID();
      await h.db.transaction((tx) => appendDrawerOpened(tx, ctx(reg), opened(reg, sid, 1)));
      await h.db.transaction((tx) => append(tx, { ...ctx(reg), eventType: 'drawer.closed', payload: { schemaVersion: 1, sessionId: sid },
        schemaVersion: 1, saftEventType: 'drawer.closed', saftPredefinedBasicId: null }));
      await twoZs(reg);
      const a = await h.db.transaction((tx) => assemblePeriod(tx, { companyId: ID.company, cashRegisterId: reg }));
      expect(a.periodZNumber).toBe(3);
      expect(a.drawerSessions).toEqual([]);
    });
  });

  it('AC-Z.34: a period trading past midnight lists both trans_dates, ascending (exact)', async () => {
    const reg = await newRegister(true);
    await direct(1000n, [['cash', 1000n]], { registerId: reg, at: new Date('2026-06-01T21:30:00.000Z') });   // 23:30 Copenhagen, 1 June
    await direct(1000n, [['cash', 1000n]], { registerId: reg, at: new Date('2026-06-01T22:30:00.000Z') });   // 00:30 Copenhagen, 2 June
    const a = await h.db.transaction((tx) => assemblePeriod(tx, { companyId: ID.company, cashRegisterId: reg }));
    expect(a.transDates).toEqual(['2026-06-01', '2026-06-02']);
    expect(a.afterNr).toBeNull();                                              // `nr` is the company counter, so only the shape is fixed
    expect(a.firstNr).not.toBe(a.lastNr);
    expect(a.lastNr).toBe(a.throughNr);
  });
});
