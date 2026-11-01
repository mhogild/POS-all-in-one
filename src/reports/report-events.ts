/**
 * X and Z payload builders — item 7, build unit U-D7a2 (AC-Z.36, 37, 38, 43; D-629, D-710, D-921…D-926).
 *
 * PURE: `buildXReportV1` / `buildZReportV1` turn a {@link PeriodAssembly} (U-D7a1) plus the grand totals (`grand-totals.ts`) and the
 * open-orders view into the frozen payloads. They append nothing (U-D7b writes), take no lock and read nothing. Every list is sorted
 * here in TypeScript (code-unit order, never locale collation) so the same journal replays to the same bytes (S-R2 C3); the assembly's
 * maps are unsorted and carry `bigint`, the payload carries text (`Wire`).
 *
 * Before returning, the builder checks the figure sections against one another (`period-state-inconsistent`, never a silently
 * wrong payload) and runs the strict v1 check (`period-payload-checks`) on its own output. The VAT reconciliation difference and a
 * `grandTotalCheck.ok = false` are figures to SHOW, not refusals (AC-Z.36, AC-Z.38: the Z must be issuable).
 */
import type { OpenOrdersView } from '../drawer/types';
import { ZReportError } from './errors';
import type { GrandTotalsResult } from './grand-totals';
import type { PeriodAssembly } from './period-assembly';
import { assertXReportV1, assertZReportV1 } from './period-payload-checks';
import { quantityMicroToText, type PeriodFigures } from './period-query';
import type {
  ArtGroupFigureV1, EmpPaymentFigureV1, ReportPayloadCommonV1, SellerFigureV1, VatReconciliationV1, Wire, XReportV1, ZReportV1,
} from './period-types';
import type { ZSideBucket, ZTender, ZTotals, ZVatRate } from './z-report';

const bad = (detail: string): ZReportError => new ZReportError('period-state-inconsistent', detail);
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const cmpNullFirst = (a: string | null, b: string | null): number => (a === b ? 0 : a === null ? -1 : b === null ? 1 : cmp(a, b));
const cmpBigDesc = (a: bigint, b: bigint): number => (a > b ? -1 : a < b ? 1 : 0);
const s = (v: bigint): string => v.toString();

function totalsOf(f: PeriodFigures): Wire<ZTotals>[] {
  return [...f.totals].sort(([a], [b]) => cmp(a, b)).map(([currency, t]) => ({
    currency,
    sales: { count: t.sales.count, inclMinor: s(t.sales.incl), exclMinor: s(t.sales.excl) },
    returns: {
      count: t.returns.count, inclMinor: s(t.returns.incl), exclMinor: s(t.returns.excl),
      byKind: [...t.byKind].sort(([a], [b]) => cmpNullFirst(a, b))
        .map(([correctionKind, k]) => ({ correctionKind, count: k.count, inclMinor: s(k.incl), exclMinor: s(k.excl) })),
    },
    net: { inclMinor: s(t.sales.incl - t.returns.incl), exclMinor: s(t.sales.excl - t.returns.excl) },
    journalTransactionCount: t.sales.count + t.returns.count,
  }));
}
function tendersOf(f: PeriodFigures): Wire<ZTender>[] {
  return [...f.tenders.values()].sort((a, b) => cmp(a.currency, b.currency) || cmp(a.paymentType, b.paymentType)).map((t) => ({
    paymentType: t.paymentType, currency: t.currency,
    sales: { count: t.c.count, amountMinor: s(t.c.amount) }, returns: { count: t.d.count, amountMinor: s(t.d.amount) },
    net: { count: t.c.count + t.d.count, amountMinor: s(t.c.amount - t.d.amount) },
  }));
}
function vatOf(f: PeriodFigures): Wire<ZVatRate>[] {
  return [...f.vat.values()].sort((a, b) => cmp(a.currency, b.currency) || cmpBigDesc(BigInt(a.rateBasisPoints), BigInt(b.rateBasisPoints)) || cmpNullFirst(a.vatCode, b.vatCode))
    .map((v) => ({
      currency: v.currency, rateBasisPoints: v.rateBasisPoints, vatCode: v.vatCode,
      sales: { exclMinor: s(v.c.excl), vatMinor: s(v.c.vat) }, returns: { exclMinor: s(v.d.excl), vatMinor: s(v.d.vat) },
      net: { exclMinor: s(v.c.excl - v.d.excl), vatMinor: s(v.c.vat - v.d.vat) },
    }));
}
const sidesOf = (m: ReadonlyMap<string, { count: number; net: bigint }>): Wire<ZSideBucket>[] =>
  [...m].sort(([a], [b]) => cmp(a, b)).map(([currency, x]) => ({ currency, count: x.count, netInclMinor: s(x.net) }));
const sellersOf = (f: PeriodFigures): SellerFigureV1[] => [...f.sellers.values()].sort((a, b) => cmp(a.empId, b.empId) || cmp(a.currency, b.currency))
  .map((x) => ({ empId: x.empId, currency: x.currency, count: x.count, netInclMinor: s(x.net) }));
const empPaymentsOf = (f: PeriodFigures): EmpPaymentFigureV1[] => [...f.empPayments.values()]
  .sort((a, b) => cmp(a.empId, b.empId) || cmp(a.paymentType, b.paymentType) || cmp(a.currency, b.currency))
  .map((x) => ({ empId: x.empId, paymentType: x.paymentType, currency: x.currency, count: x.count, netAmountMinor: s(x.net) }));
const artGroupsOf = (f: PeriodFigures): ArtGroupFigureV1[] => [...f.artGroups.values()].sort((a, b) => cmpNullFirst(a.artGroupId, b.artGroupId) || cmp(a.currency, b.currency))
  .map((x) => ({ artGroupId: x.artGroupId, currency: x.currency, lineCount: x.lineCount, netInclMinor: s(x.net), quantity: quantityMicroToText(x.quantityMicro), saleCount: x.saleCount }));
const vatReconOf = (f: PeriodFigures): VatReconciliationV1[] => [...f.vatReconciliation.values()].sort((a, b) => cmp(a.currency, b.currency))
  .map((x) => ({ currency: x.currency, diffExclMinor: s(x.diffExcl), diffInclMinor: s(x.diffIncl) }));

/** Per-currency sums of a keyed figure set, `bigint` net and count. */
function sumBy<T>(items: Iterable<T>, cur: (x: T) => string, net: (x: T) => bigint, n: (x: T) => number): Map<string, { net: bigint; n: number }> {
  const out = new Map<string, { net: bigint; n: number }>();
  for (const x of items) {
    const e = out.get(cur(x)) ?? { net: 0n, n: 0 };
    e.net += net(x); e.n += n(x); out.set(cur(x), e);
  }
  return out;
}
function sameSums(what: string, a: Map<string, { net: bigint; n: number }>, b: Map<string, { net: bigint; n: number }>, withCount: boolean): void {
  for (const cur of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(cur) ?? { net: 0n, n: 0 }; const y = b.get(cur) ?? { net: 0n, n: 0 };
    if (x.net !== y.net || (withCount && x.n !== y.n)) {
      throw bad(`${what} disagree for ${cur}: ${x.net}/${x.n} against ${y.net}/${y.n}`);
    }
  }
}

/**
 * The internal consistency of the assembly. Each pair below is the SAME included rows grouped two ways, so a difference is a query
 * or tamper fault, never a business state:
 *  - sellers (per `emp_id`) against totals: net incl and transaction count;
 *  - employee payments (per payment `emp_id`) against tenders: signed amount and tender-row count;
 *  - art groups (per line) against the VAT lines (per rate): signed incl (excl + vat);
 *  - a VAT reconciliation row for every totals currency;
 *  - bounds: `neverTraded` <=> `throughNr = null`; `firstNr`/`lastNr`/`transDates` empty exactly for an empty or never-traded period;
 *    session count, opening float and open-session id against the session list.
 */
export function assertAssemblyConsistent(a: PeriodAssembly): void {
  const f = a.figures;
  if (a.neverTraded !== (a.throughNr === null)) throw bad('neverTraded does not match throughNr');
  const empty = a.throughNr === null || a.afterNr === a.throughNr;
  if (empty !== (a.firstNr === null) || empty !== (a.lastNr === null) || empty !== (a.transDates.length === 0)) throw bad('firstNr/lastNr/transDates do not match the period bounds');
  if (empty && (f.totals.size + f.tenders.size + f.sellers.size + f.empPayments.size + f.artGroups.size + f.vat.size + f.training.size + f.voided.size) !== 0) throw bad('an empty period carries figures');
  sameSums('sellers and totals',
    sumBy(f.sellers.values(), (x) => x.currency, (x) => x.net, (x) => x.count),
    sumBy(f.totals, ([c]) => c, ([, t]) => t.sales.incl - t.returns.incl, ([, t]) => t.sales.count + t.returns.count), true);
  sameSums('employee payments and tenders',
    sumBy(f.empPayments.values(), (x) => x.currency, (x) => x.net, (x) => x.count),
    sumBy(f.tenders.values(), (x) => x.currency, (x) => x.c.amount - x.d.amount, (x) => x.c.count + x.d.count), true);
  sameSums('art groups and VAT lines',
    sumBy(f.artGroups.values(), (x) => x.currency, (x) => x.net, () => 0),
    sumBy(f.vat.values(), (x) => x.currency, (x) => x.c.excl + x.c.vat - x.d.excl - x.d.vat, () => 0), false);
  for (const c of [...f.totals.keys(), ...[...f.vat.values()].map((v) => v.currency)]) {
    if (!f.vatReconciliation.has(c)) throw bad(`no VAT reconciliation row for ${c}`);
  }
  const seqs = a.drawerSessions.map((x) => x.sessionSeq);
  if (seqs.some((q, i) => i > 0 && q <= seqs[i - 1]!)) throw bad('drawerSessions are not in strictly ascending sessionSeq order');
  if (a.openCashBoxCount !== a.drawerSessions.length) throw bad('openCashBoxCount does not match the sessions');
  if ((a.openingFloatMinor ?? null) !== (a.drawerSessions[0]?.floatMinor ?? null)) throw bad('openingFloatMinor is not the first session\'s float');
  const unclosed = a.drawerSessions.filter((x) => x.closeEventId === null);
  if (unclosed.length > 1 || (unclosed[0]?.sessionId ?? null) !== a.openSessionId) throw bad('openSessionId does not match the unclosed session');
}

export function buildReportCommonV1(a: PeriodAssembly, grand: GrandTotalsResult, openOrders: OpenOrdersView): ReportPayloadCommonV1 {
  assertAssemblyConsistent(a);
  if (openOrders.count < 0 || openOrders.openValueMinor < 0n || openOrders.takenLegsMinor < 0n) throw bad('openOrders carries a negative figure');
  const f = a.figures;
  return {
    schemaVersion: 1, contentVersion: 1, provisional: true, cashRegisterId: a.cashRegisterId, periodZNumber: a.periodZNumber,
    fromNrExclusive: a.afterNr, throughNr: a.throughNr, firstNr: a.firstNr, lastNr: a.lastNr, transDates: [...a.transDates].sort(cmp),
    totals: totalsOf(f), tenders: tendersOf(f), vatRates: vatOf(f), training: sidesOf(f.training), voided: sidesOf(f.voided),
    vatReconciliation: vatReconOf(f), sellers: sellersOf(f), empPayments: empPaymentsOf(f), artGroups: artGroupsOf(f),
    openingFloatMinor: a.openingFloatMinor,
    drawerSessions: [...a.drawerSessions].sort((x, y) => x.sessionSeq - y.sessionSeq).map((x) => ({ ...x, xReportsInSession: [...x.xReportsInSession] })),
    openCashBoxCount: a.openCashBoxCount,
    grandTotals: [...grand.grandTotals].sort((x, y) => cmp(x.currency, y.currency)),
    grandTotalCheck: [...grand.grandTotalCheck].sort((x, y) => cmp(x.currency, y.currency)),
    zeroByAbsence: { receiptProformaCount: 0, receiptProformaAmountMinor: '0', discountCount: 0, discountAmountMinor: '0', receiptDeliveryCount: 0, receiptDeliveryAmountMinor: '0' },
    openOrders: { count: openOrders.count, openValueMinor: s(openOrders.openValueMinor), takenLegsMinor: s(openOrders.takenLegsMinor) },
    cashOutsideSessionsMinor: s(a.cashOutsideSessionsMinor),
  };
}

/**
 * The Z payload. A Z over a still-open drawer is refused here too (`period-state-inconsistent`), though U-D7b refuses it first with
 * `drawer-open` (AC-Z.32): the builder never emits a Z whose sessions are not all closed.
 */
export function buildZReportV1(a: PeriodAssembly, grand: GrandTotalsResult, openOrders: OpenOrdersView): ZReportV1 {
  if (a.openSessionId !== null) throw bad('a Z cannot be built while a drawer session is open');
  return assertZReportV1({ ...buildReportCommonV1(a, grand, openOrders), zNumber: a.periodZNumber });
}

/** The X payload. `xNumber` is U-D7b's (Xs of this period + 1); `drawerSessionId` is the open session or null. Changes nothing. */
export function buildXReportV1(a: PeriodAssembly, grand: GrandTotalsResult, openOrders: OpenOrdersView, input: { readonly xNumber: number }): XReportV1 {
  return assertXReportV1({ ...buildReportCommonV1(a, grand, openOrders), xNumber: input.xNumber, drawerSessionId: a.openSessionId });
}
