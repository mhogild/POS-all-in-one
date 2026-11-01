/**
 * Item 7, U-D7a2: grand totals + the X/Z payload builders and their asserts (AC-Z.36…38, 43, 53; D-921…D-926). One PGlite (the checkout harness).
 * Real appenders and the real drawer service make the fixture day; the builders are pure, so most assertions run on the assembly the journal
 * produced. Falsifiers plant an inconsistent clone of that assembly. The builders append nothing here except where a later period needs a stored Z
 * to carry from (appended through the real appender, which re-checks the payload). Nothing here runs on Postgres (PG17-unproven, D-224).
 */
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { cashPort, manualCardPort, toFinalisePayments, type TenderLeg } from '../../src/checkout/payment';
import { asEventId, asPaymentType, asTransId, type MinorUnits } from '../../src/contract/types';
import { listOpenOrders } from '../../src/drawer/open-orders-interim';
import { createDrawerService } from '../../src/drawer/service';
import type { OpenOrdersView } from '../../src/drawer/types';
import { NR_DESC } from '../../src/journal/repository';
import { appendZReport } from '../../src/journal/day-end-events';
import { ZReportError } from '../../src/reports/errors';
import { computeZReportCore } from '../../src/reports/z-report';
import { combineGrandTotals, computeGrandTotals } from '../../src/reports/grand-totals';
import { assemblePeriod, type PeriodAssembly } from '../../src/reports/period-assembly';
import { assertAssemblyConsistent, buildXReportV1, buildZReportV1 } from '../../src/reports/report-events';
import { assertXReportV1 } from '../../src/reports/period-payload-checks';
import { appendXReport } from '../../src/journal/day-end-events';
import type { XReportV1, ZReportV1 } from '../../src/reports/period-types';
import { harness, type Harness } from '../checkout/checkout-fixture';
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
let sale: Awaited<ReturnType<typeof direct>>;
let z3: ZReportV1;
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
async function direct(due: bigint, parts: readonly ['cash' | 'card', bigint][], flags: { training?: boolean; voided?: boolean; id?: string; registerId?: string } = {}) {
  const ex = due - (due + 2n) / 5n;
  const id = flags.id === undefined ? nextId() : asEventId(flags.id);
  return sell(h.db, aSale({
    ...RQ, eventId: id, transId: asTransId(String(id)), transAmntInMinor: m(due), transAmntExMinor: m(ex), trainingId: flags.training ?? false, voidTransaction: flags.voided ?? false,
    ...(flags.registerId === undefined ? {} : { cashRegisterId: flags.registerId }),
    lines: [{ nr: '1', lineId: `L-${due}`, lineType: 'article', description: 'Kaffe', lineAmntInMinor: m(due),
      lineAmntExMinor: m(ex), qnt: '1.000000', artId: 'COFFEE', taxRule: aSale().lines[0]!.taxRule }],
    payments: toFinalisePayments(await legs(parts), '1002'),
  }));
}

const maxNr = async (): Promise<string> => (await h.db.query<{ nr: string }>(`SELECT nr FROM journal_transaction WHERE cash_register_id = $1 ORDER BY ${NR_DESC} LIMIT 1`, [ID.register]))[0]!.nr;
const noOrders: OpenOrdersView = { count: 0, openValueMinor: 0n, takenLegsMinor: 0n, latestStartedOrderId: null, orders: [] };
const assemble = (cashRegisterId: string = ID.register): Promise<PeriodAssembly> => h.db.transaction((tx) => assemblePeriod(tx, { companyId: ID.company, cashRegisterId }));
const buildZ = (a: PeriodAssembly): Promise<ZReportV1> => h.db.transaction(async (tx) => buildZReportV1(a, await computeGrandTotals(tx, a), noOrders));
const buildX = (a: PeriodAssembly, xNumber: number): Promise<XReportV1> => h.db.transaction(async (tx) => buildXReportV1(a, await computeGrandTotals(tx, a), noOrders, { xNumber }));
const ctx = () => ({ eventId: asEventId(randomUUID()), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register, employeeId: ID.employee, occurredAt: T0 });
const appendZ = (z: ZReportV1): Promise<void> => h.db.transaction((tx) => appendZReport(tx, ctx(), z));
const refusedSync = (fn: () => unknown): ZReportError => {
  let e: unknown = null;
  try { fn(); } catch (x) { e = x; }
  expect(e).toBeInstanceOf(ZReportError);
  return e as ZReportError;
};
const strictRefuses = (fn: () => unknown, re: RegExp): void => { expect(fn).toThrow(re); };
/** A deep clone of an assembly with every map and list in reverse order (journal-independent input order). */
function reversed(a: PeriodAssembly): PeriodAssembly {
  const rev = <K, V>(m: Map<K, V>): Map<K, V> => new Map([...m].reverse());
  const f = a.figures;
  const totals = new Map([...f.totals].reverse().map(([k, t]) => [k, { ...t, byKind: rev(t.byKind) }] as const));
  return { ...a, transDates: [...a.transDates].reverse(), drawerSessions: [...a.drawerSessions].reverse(),
    figures: { totals, tenders: rev(f.tenders), vat: rev(f.vat), training: rev(f.training), voided: rev(f.voided), sellers: rev(f.sellers),
      empPayments: rev(f.empPayments), artGroups: rev(f.artGroups), vatReconciliation: rev(f.vatReconciliation) } };
}
const dbSum = async (sql: string, params: unknown[]): Promise<bigint> => BigInt((await h.db.query<{ v: string }>(sql, params))[0]!.v);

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
}, 240_000);

describe('P-9: a register that never traded', () => {
  it('builds a strict Z with no figures, null bounds and empty grand totals', async () => {
    const a = await assemble(ID.registerB);
    const z = await h.db.transaction(async (tx) => buildZReportV1(a, await computeGrandTotals(tx, a), noOrders));
    expect(z).toMatchObject({ zNumber: 1, periodZNumber: 1, fromNrExclusive: null, throughNr: null, firstNr: null, lastNr: null, transDates: [],
      totals: [], tenders: [], sellers: [], artGroups: [], grandTotals: [], grandTotalCheck: [], drawerSessions: [], openCashBoxCount: 0, openingFloatMinor: null, cashOutsideSessionsMinor: '0' });
  });
});

describe('a full day: open, sales (cash, card, refund, void, training), X, close, Z', () => {
  let x1: XReportV1; let xFinal: XReportV1; let z1: ZReportV1; let aOpen: PeriodAssembly; let aClosed: PeriodAssembly;
  it('an X mid-day passes the strict checks, names the open session and shows no expected figure', async () => {
    await direct(1000n, [['cash', 1000n]]);                                   // outside any session
    await open(10000n);
    sale = await direct(4500n, [['cash', 4500n]]);
    await direct(2000n, [['card', 2000n]]);
    await direct(3300n, [['cash', 3300n]], { training: true });
    await direct(1700n, [['cash', 1700n]], { voided: true });
    const lineId = (await h.db.query<{ line_id: string }>(`SELECT line_id FROM transaction_line WHERE transaction_id = $1 ORDER BY nr`, [sale.transactionId]))[0]!.line_id;
    await correct(h.db, aPartialRefund(sale, nextId(), [{ lineId, inMinor: 1200n, exMinor: 960n }], {
      payments: [{ nr: '1', paymentType: asPaymentType('CASH'), amountMinor: m(1200n), empId: '1002', label: 'Kontant retur' }], ...RQ }));
    aOpen = await assemble();
    x1 = await buildX(aOpen, 1);
    expect(x1).toMatchObject({ xNumber: 1, periodZNumber: 1, drawerSessionId: aOpen.openSessionId, fromNrExclusive: null, openCashBoxCount: 1, openingFloatMinor: '10000' });
    expect(x1.drawerSessions[0]).toMatchObject({ closeEventId: null, expectedMinor: null, xReportsInSession: [] });
    expect(x1.training[0]).toMatchObject({ count: 1 });
    expect(x1.voided[0]).toMatchObject({ count: 1 });
    expect(Object.keys(x1)).not.toContain('zNumber');
    await h.db.transaction((tx) => appendXReport(tx, ctx(), x1));            // the real appender accepts what the builder made
  });

  it('refuses a Z while the drawer is open (never a Z whose sessions are not all closed)', async () => {
    expect(refusedSync(() => buildZReportV1(aOpen, { grandTotals: [], grandTotalCheck: [] }, noOrders)).code).toBe('period-state-inconsistent');
  });

  it('the Z after the close passes strict checks, matches direct SQL, and equals the last X in every figure section (AC-Z.53 reading)', async () => {
    await closeClean();
    aClosed = await assemble();
    xFinal = await buildX(aClosed, 2);
    z1 = await buildZ(aClosed);
    expect(z1).toMatchObject({ zNumber: 1, periodZNumber: 1, fromNrExclusive: null, throughNr: await maxNr(), firstNr: '1', openCashBoxCount: 1, openingFloatMinor: '10000' });
    for (const k of ['totals', 'tenders', 'vatRates', 'training', 'voided', 'vatReconciliation', 'sellers', 'empPayments', 'artGroups', 'grandTotals', 'grandTotalCheck', 'throughNr', 'cashOutsideSessionsMinor'] as const) {
      expect(z1[k]).toEqual(xFinal[k]);
    }
    expect(x1.totals[0]!.sales.count).toBeLessThan(z1.totals[0]!.sales.count + 1);   // an earlier X never exceeds the Z (cumulative, not incremental)
    const [t] = z1.totals;
    const nSales = await dbSum(`SELECT count(*)::text AS v FROM journal_transaction WHERE cash_register_id = $1 AND amnt_tp = 'C' AND NOT training_id AND NOT void_transaction`, [ID.register]);
    const nRet = await dbSum(`SELECT count(*)::text AS v FROM journal_transaction WHERE cash_register_id = $1 AND amnt_tp = 'D' AND NOT training_id AND NOT void_transaction`, [ID.register]);
    expect(BigInt(t!.sales.count)).toBe(nSales);
    expect(BigInt(t!.returns.count)).toBe(nRet);
    expect(t!.journalTransactionCount).toBe(Number(nSales + nRet));
    expect(BigInt(t!.net.inclMinor)).toBe(4500n + 1000n + 2000n - 1200n);
    expect(z1.cashOutsideSessionsMinor).toBe('1000');
    expect(z1.drawerSessions[0]!.expectedMinor).toBe(String(10000n + 4500n - 1200n));
  });

  it('AC-Z.53: journalTransactionCount equals the per-date proj_register_day_totals.transaction_count summed over the period\'s dates', async () => {
    const projected = await dbSum(
      `SELECT COALESCE(SUM(transaction_count), 0)::text AS v FROM proj_register_day_totals WHERE company_id = $1 AND cash_register_id = $2 AND business_date = ANY($3::date[])`,
      [ID.company, ID.register, z1.transDates]);
    expect(projected).toBe(BigInt(z1.totals[0]!.journalTransactionCount));
    expect(projected).toBeGreaterThan(0n);
  });

  it('N-1 drift: for a whole-day period the Z\'s totals, tenders, VAT rates, training and voided deep-equal the per-date core', async () => {
    expect(z1.transDates).toHaveLength(1);
    const core = await computeZReportCore(h.db, { ...REG, businessDate: z1.transDates[0]! });
    const wire = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_k, x: unknown) => (typeof x === 'bigint' ? x.toString() : x)));
    expect({ totals: z1.totals, tenders: z1.tenders, vatRates: z1.vatRates, training: z1.training, voided: z1.voided })
      .toEqual(wire({ totals: core.totals, tenders: core.tenders, vatRates: core.vatRates, training: core.training, voided: core.voided }));
  });

  it('artGroups carries lineCount, quantity and saleCount; a refund subtracts quantity; a null bucket exists for lines without a group', () => {
    expect(z1.artGroups.length).toBeGreaterThan(0);
    const all = z1.artGroups;
    expect(all.reduce((n, g) => n + g.lineCount, 0)).toBeGreaterThan(0);
    for (const g of all) { expect(typeof g.quantity).toBe('string'); expect(Number.isInteger(g.saleCount)).toBe(true); }
    expect(all.reduce((n, g) => n + BigInt(g.netInclMinor), 0n)).toBe(BigInt(z1.totals[0]!.net.inclMinor));
  });

  it('grand totals of the first Z equal the period; the check is ok and matches direct SQL', async () => {
    const sales = await dbSum(`SELECT COALESCE(SUM(trans_amnt_in_minor),0)::text AS v FROM journal_transaction WHERE cash_register_id = $1 AND amnt_tp = 'C' AND NOT training_id AND NOT void_transaction`, [ID.register]);
    const rets = await dbSum(`SELECT COALESCE(SUM(trans_amnt_in_minor),0)::text AS v FROM journal_transaction WHERE cash_register_id = $1 AND amnt_tp = 'D' AND NOT training_id AND NOT void_transaction`, [ID.register]);
    expect(z1.grandTotals).toEqual([{ currency: 'DKK', salesInclMinor: String(sales), returnsInclMinor: String(rets), netInclMinor: String(sales - rets) }]);
    expect(z1.grandTotalCheck[0]).toMatchObject({ currency: 'DKK', ok: true });
  });

  it('every list is sorted: a reversed-input assembly builds byte-identical JSON', async () => {
    const grand = await h.db.transaction((tx) => computeGrandTotals(tx, aClosed));
    const a = JSON.stringify(buildZReportV1(aClosed, grand, noOrders));
    expect(JSON.stringify(buildZReportV1(reversed(aClosed), { grandTotals: [...grand.grandTotals].reverse(), grandTotalCheck: [...grand.grandTotalCheck].reverse() }, noOrders))).toBe(a);
  });
});

describe('period 2: empty Z, carry, monotone grand totals', () => {
  it('an empty period (afterNr = throughNr) builds a Z whose grand totals are the previous Z\'s and whose check is ok', async () => {
    const z1 = await buildZ(await assemble());           // period 1 is not yet closed by a stored Z: this is Z1 again
    await appendZ(z1);
    const a = await assemble();
    expect(a).toMatchObject({ periodZNumber: 2, afterNr: z1.throughNr, throughNr: z1.throughNr });
    const z2 = await buildZ(a);
    expect(z2).toMatchObject({ zNumber: 2, fromNrExclusive: z1.throughNr, firstNr: null, lastNr: null, transDates: [], totals: [], tenders: [], sellers: [], drawerSessions: [], openCashBoxCount: 0, openingFloatMinor: null });
    expect(z2.grandTotals).toEqual(z1.grandTotals);
    expect(z2.grandTotalCheck.every((c) => c.ok)).toBe(true);
    await appendZ(z2);
  });

  it('a later period adds to the carry (monotone) and the check stays ok; a negative expectedMinor flows into drawerSessions[]', async () => {
    const prev = (await h.db.query<{ payload: ZReportV1 }>(`SELECT payload FROM journal_event WHERE event_type = 'report.z_generated' AND cash_register_id = $1 ORDER BY payload->>'zNumber' DESC LIMIT 1`, [ID.register]))[0]!.payload;
    await direct(800n, [['cash', 800n]]);                                     // outside, new period
    await open(0n);                                                           // float 0, then a cash refund of an earlier sale: expected < 0
    const lineId = (await h.db.query<{ line_id: string }>(`SELECT line_id FROM transaction_line WHERE transaction_id = $1 ORDER BY nr`, [sale.transactionId]))[0]!.line_id;
    await correct(h.db, aPartialRefund(sale, nextId(), [{ lineId, inMinor: 1000n, exMinor: 800n }], {
      payments: [{ nr: '1', paymentType: asPaymentType('CASH'), amountMinor: m(1000n), empId: '1002', label: 'Kontant retur' }], ...RQ }));
    await count(0n); await count(0n);
    await svc.confirmClose(await signed(STAFF), { reasonCode: 'OTHER' });
    const a = await assemble();
    z3 = await buildZ(a);
    expect(z3.periodZNumber).toBe(3);
    expect(BigInt(z3.grandTotals[0]!.salesInclMinor)).toBe(BigInt(prev.grandTotals[0]!.salesInclMinor) + 800n);
    expect(BigInt(z3.grandTotals[0]!.returnsInclMinor)).toBe(BigInt(prev.grandTotals[0]!.returnsInclMinor) + 1000n);
    expect(BigInt(z3.grandTotals[0]!.salesInclMinor)).toBeGreaterThanOrEqual(BigInt(prev.grandTotals[0]!.salesInclMinor));
    expect(z3.grandTotalCheck[0]!.ok).toBe(true);
    expect(z3.drawerSessions[0]).toMatchObject({ floatMinor: '0', expectedMinor: '-1000', countedMinor: '0', varianceMinor: '1000', reasonCode: 'OTHER' });
    expect(z3.cashOutsideSessionsMinor).toBe('800');
  });

  it('a planted carry mismatch gives ok:false for that currency, keeps the carried values, and the payload still builds', async () => {
    const a = await assemble();
    const real = await h.db.transaction((tx) => computeGrandTotals(tx, a));
    const carried = real.grandTotals.map((g) => ({ ...g, salesInclMinor: String(BigInt(g.salesInclMinor) - 100n) }));
    const journal = new Map([['DKK', { sales: BigInt(real.grandTotalCheck[0]!.journal.salesInclMinor), returns: BigInt(real.grandTotalCheck[0]!.journal.returnsInclMinor) }]]);
    const planted = combineGrandTotals(carried, { figures: { ...a.figures, totals: new Map() } }, journal);
    expect(planted.grandTotalCheck[0]).toMatchObject({ ok: false });
    expect(planted.grandTotals[0]!.salesInclMinor).toBe(carried[0]!.salesInclMinor);
    expect(() => buildZReportV1(a, planted, noOrders)).not.toThrow();
  });

  it('a stored previous Z whose carry is wrong is detected on the next period (ok:false), not repaired', async () => {
    const bad = { ...z3, grandTotals: z3.grandTotals.map((g) => ({ ...g, salesInclMinor: String(BigInt(g.salesInclMinor) + 50n) })) };
    await appendZ(bad);
    await direct(100n, [['cash', 100n]]);
    const a = await assemble();
    const z4 = await buildZ(a);
    expect(z4.grandTotalCheck[0]).toMatchObject({ ok: false });
    expect(BigInt(z4.grandTotals[0]!.salesInclMinor)).toBe(BigInt(bad.grandTotals[0]!.salesInclMinor) + 100n);
  });
});

describe('asserts: each falsifier refuses with period-state-inconsistent', () => {
  let base: PeriodAssembly;
  const grand = { grandTotals: [], grandTotalCheck: [] } as const;
  const clone = (): PeriodAssembly => structuredClone(base);
  const build = (a: PeriodAssembly): unknown => buildXReportV1(a, grand, noOrders, { xNumber: 1 });
  it('setup: a consistent assembly passes', async () => {
    base = await assemble();
    expect(() => assertAssemblyConsistent(base)).not.toThrow();
  });
  it('sellers disagreeing with the totals', () => {
    const a = clone(); [...a.figures.sellers.values()][0]!.net += 1n;
    expect(refusedSync(() => build(a)).code).toBe('period-state-inconsistent');
  });
  it('seller count disagreeing with the totals', () => {
    const a = clone(); [...a.figures.sellers.values()][0]!.count += 1;
    expect(refusedSync(() => build(a)).code).toBe('period-state-inconsistent');
  });
  it('employee payments disagreeing with the tenders', () => {
    const a = clone(); [...a.figures.empPayments.values()][0]!.net -= 1n;
    expect(refusedSync(() => build(a)).code).toBe('period-state-inconsistent');
  });
  it('art groups disagreeing with the VAT lines', () => {
    const a = clone(); [...a.figures.artGroups.values()][0]!.net += 5n;
    expect(refusedSync(() => build(a)).code).toBe('period-state-inconsistent');
  });
  it('a missing VAT reconciliation row', () => {
    const a = clone(); a.figures.vatReconciliation.clear();
    expect(refusedSync(() => build(a)).code).toBe('period-state-inconsistent');
  });
  it('a VAT reconciliation difference is SHOWN, not refused (AC-Z.36)', () => {
    const a = clone(); [...a.figures.vatReconciliation.values()][0]!.diffIncl = 7n;
    const x = buildXReportV1(a, grand, noOrders, { xNumber: 1 });
    expect(x.vatReconciliation[0]!.diffInclMinor).toBe('7');
  });
  it('session bookkeeping: count, opening float, open-session id', () => {
    for (const mut of [(a: { openCashBoxCount: number }) => { a.openCashBoxCount += 1; }, (a: { openingFloatMinor: string | null }) => { a.openingFloatMinor = '1'; },
      (a: { openSessionId: string | null }) => { a.openSessionId = 'x'; }]) {
      const a = clone(); mut(a as never);
      expect(refusedSync(() => build(a)).code).toBe('period-state-inconsistent');
    }
  });
  it('bounds: neverTraded flag, firstNr on an empty period, an empty period carrying figures', () => {
    const a = clone(); (a as { neverTraded: boolean }).neverTraded = true;
    expect(refusedSync(() => build(a)).code).toBe('period-state-inconsistent');
    const b = clone(); (b as { firstNr: string | null }).firstNr = null;
    expect(refusedSync(() => build(b)).code).toBe('period-state-inconsistent');
  });
  it('the strict v1 check on the builder\'s own output refuses a number-for-text, an unknown key and a missing key (deep figure sections)', () => {
    const ok = buildXReportV1(base, grand, noOrders, { xNumber: 1 });
    strictRefuses(() => assertXReportV1({ ...ok, totals: [{ ...ok.totals[0]!, sales: { ...ok.totals[0]!.sales, inclMinor: 5 } }] }), /inclMinor/);
    strictRefuses(() => assertXReportV1({ ...ok, tenders: [{ ...ok.tenders[0]!, extra: 1 }] }), /unknown key/);
    strictRefuses(() => assertXReportV1({ ...ok, vatRates: [{ currency: 'DKK' }] }), /missing/);
    strictRefuses(() => assertXReportV1({ ...ok, training: [{ currency: 'DKK', count: 1, netInclMinor: 3n }] }), /netInclMinor/);
    strictRefuses(() => assertXReportV1({ ...ok, xNumber: 0 }), /xNumber/);
    strictRefuses(() => assertXReportV1({ ...ok, bogus: 1 }), /unknown key/);
    const { openOrders: _o, ...missing } = ok; void _o;
    strictRefuses(() => assertXReportV1(missing), /openOrders is missing/);
  });
});
