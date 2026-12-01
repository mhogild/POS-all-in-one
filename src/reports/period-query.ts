/**
 * Period query layer — item 7, unit U-D3a (`.planning/day-end-reporting/PLAN.md` §5, D-654). The SQL and the
 * row-to-figure aggregation of the Z core, MOVED out of `z-report.ts` unchanged. Every statement is a `SELECT`
 * run on the `tx` the caller passes (this layer opens no transaction and sets no isolation level), so one
 * snapshot can serve several scopes. Sorting, output shaping and the projection cross-check stay in `z-report.ts`.
 * U-D3b (D-861…D-866) adds the `nr-range` scope kind and the seller / empPayment / artGroup / VAT-reconciliation figures.
 */
import type { CorrectionKind } from '../contract/types';
import type { Db } from '../db/port';
import { minorUnitsFromText } from '../core/money';
import { assertTaxRuleV1 } from '../core/tax';
import type { NrText } from '../drawer/types';
import { ZReportError } from './errors';
import { NR_TEXT_RE } from './strict-payload';

/**
 * What the figures are computed over.
 * `date`: one `(company, register, businessDate)` — already validated by the caller.
 * `nr-range` (D-603, AC-Z.34): the register's own rows with `afterNr < nr <= throughNr`, compared as `nr` is ordered
 * everywhere (shorter first, then byte order; never `::bigint`). `afterNr: null` = from the register's first transaction.
 */
export type PeriodScope =
  | {
      readonly kind: 'date';
      readonly companyId: string;
      readonly cashRegisterId: string;
      readonly businessDate: string;
    }
  | {
      readonly kind: 'nr-range';
      readonly companyId: string;
      readonly cashRegisterId: string;
      readonly afterNr: NrText | null;
      readonly throughNr: NrText;
    };

/** `nr` columns are `char_length BETWEEN 1 AND 36` and `^[1-9][0-9]*$`. */
const NR_MAX_LENGTH = 36;
const assertNr = (value: unknown, field: string): string => {
  if (typeof value !== 'string' || value.length > NR_MAX_LENGTH || !NR_TEXT_RE.test(value)) {
    throw new ZReportError('invalid-nr', `${field} is not a consecutive number (^[1-9][0-9]*$, at most ${NR_MAX_LENGTH} digits).`);
  }
  return value;
};

/**
 * The `nr` predicate, byte-identical to `nrRangeSql` in `src/numbering/nr-order.ts` (U-D2) and to the S-R1 spike's.
 * Written out here because `src/reports` may not import `../journal/repository` (the boundary test, D-776);
 * `tests/reports/period-nr-range.test.ts` asserts this string equals `nrRangeSql('t.nr', …)` for every bound shape.
 */
export function nrRangePredicate(bounds: { fromExclusiveParam: number | null; throughParam: number }): string {
  const term = (op: '>' | '<=', param: number): string =>
    `(char_length(t.nr), t.nr COLLATE "C") ${op} (char_length($${param}::text), $${param}::text COLLATE "C")`;
  const parts: string[] = [];
  if (bounds.fromExclusiveParam !== null) parts.push(term('>', bounds.fromExclusiveParam));
  parts.push(term('<=', bounds.throughParam));
  return parts.length === 1 ? parts[0]! : `(${parts.join(' AND ')})`;
}

// Queries — every one a SELECT; amounts and counts travel as text (never a JS number)

/** The scope's WHERE fragment over `journal_transaction t`; parameters are `scopeParams(scope)`. */
function scopeSql(scope: PeriodScope): string {
  if (scope.kind === 'date') return `t.company_id = $1 AND t.cash_register_id = $2 AND t.trans_date = $3::date`;
  const nr = nrRangePredicate({ fromExclusiveParam: scope.afterNr === null ? null : 3, throughParam: scope.afterNr === null ? 3 : 4 });
  return `t.company_id = $1 AND t.cash_register_id = $2 AND ${nr}`;
}
const INCLUDED = `t.training_id = false AND t.void_transaction = false`;

const headersSql = (scope: PeriodScope): string => `
SELECT t.currency, t.amnt_tp, t.correction_kind, t.training_id, t.void_transaction,
       COUNT(*)::text AS n, SUM(t.trans_amnt_in_minor)::text AS incl, SUM(t.trans_amnt_ex_minor)::text AS excl
  FROM journal_transaction t
 WHERE ${scopeSql(scope)}
 GROUP BY t.currency, t.amnt_tp, t.correction_kind, t.training_id, t.void_transaction`;

const tendersSql = (scope: PeriodScope): string => `
SELECT p.payment_type, COALESCE(p.cur_code, t.currency) AS currency, t.amnt_tp,
       COUNT(*)::text AS n, SUM(p.amount_minor)::text AS amount
  FROM transaction_payment p
  JOIN journal_transaction t ON t.id = p.transaction_id
 WHERE ${scopeSql(scope)} AND ${INCLUDED}
 GROUP BY p.payment_type, COALESCE(p.cur_code, t.currency), t.amnt_tp`;

const linesSql = (scope: PeriodScope): string => `
SELECT t.currency, l.amnt_tp, l.tax_rule,
       SUM(l.line_amnt_in_minor)::text AS incl, SUM(l.line_amnt_ex_minor)::text AS excl
  FROM transaction_line l
  JOIN journal_transaction t ON t.id = l.transaction_id
 WHERE ${scopeSql(scope)} AND ${INCLUDED}
 GROUP BY t.currency, l.amnt_tp, l.tax_rule`;

// U-D3b sections. INCLUDED rows only (as the tenders and VAT are); sign from the transaction/line `amnt_tp`.

/** Per seller (`journal_transaction.emp_id`, as `proj_seller_totals` keys it) x currency. */
const sellersSql = (scope: PeriodScope): string => `
SELECT t.emp_id, t.currency, t.amnt_tp, COUNT(*)::text AS n, SUM(t.trans_amnt_in_minor)::text AS incl
  FROM journal_transaction t
 WHERE ${scopeSql(scope)} AND ${INCLUDED}
 GROUP BY t.emp_id, t.currency, t.amnt_tp`;

/** Per payment `emp_id` (the tendering employee, not the seller) x `payment_type` x currency. */
const empPaymentsSql = (scope: PeriodScope): string => `
SELECT p.emp_id, p.payment_type, COALESCE(p.cur_code, t.currency) AS currency, t.amnt_tp,
       COUNT(*)::text AS n, SUM(p.amount_minor)::text AS amount
  FROM transaction_payment p
  JOIN journal_transaction t ON t.id = p.transaction_id
 WHERE ${scopeSql(scope)} AND ${INCLUDED}
 GROUP BY p.emp_id, p.payment_type, COALESCE(p.cur_code, t.currency), t.amnt_tp`;

/** Per `transaction_line.art_group_id` (a pointer; NULL is its own bucket) x currency. */
const artGroupsSql = (scope: PeriodScope): string => `
SELECT l.art_group_id, t.currency, l.amnt_tp, COUNT(*)::text AS n, SUM(l.line_amnt_in_minor)::text AS incl,
       COUNT(DISTINCT l.transaction_id)::text AS sales_n,
       COALESCE(SUM(ROUND(l.qnt * 1000000)), 0)::text AS qnt_micro
  FROM transaction_line l
  JOIN journal_transaction t ON t.id = l.transaction_id
 WHERE ${scopeSql(scope)} AND ${INCLUDED}
 GROUP BY l.art_group_id, t.currency, l.amnt_tp`;

interface HeaderRow {
  currency: string;
  amnt_tp: 'C' | 'D';
  correction_kind: CorrectionKind | null;
  training_id: boolean;
  void_transaction: boolean;
  n: string;
  incl: string;
  excl: string;
}
interface SellerRow { emp_id: string; currency: string; amnt_tp: 'C' | 'D'; n: string; incl: string }
interface EmpPaymentRow { emp_id: string; payment_type: string; currency: string; amnt_tp: 'C' | 'D'; n: string; amount: string }
interface ArtGroupRow { art_group_id: string | null; currency: string; amnt_tp: 'C' | 'D'; n: string; incl: string; sales_n: string; qnt_micro: string }
interface TenderRow { payment_type: string; currency: string; amnt_tp: 'C' | 'D'; n: string; amount: string }
interface LineRow { currency: string; amnt_tp: 'C' | 'D'; tax_rule: unknown; incl: string; excl: string }
export interface Acc { count: number; incl: bigint; excl: bigint }
export interface MutableTotals { sales: Acc; returns: Acc; byKind: Map<CorrectionKind | null, Acc> }
export interface MutableSide { count: number; net: bigint }
export interface Fig { count: number; amount: bigint }
export interface MutableTender { paymentType: string; currency: string; c: Fig; d: Fig }
export interface MutableVat {
  currency: string;
  rateBasisPoints: string;
  vatCode: string | null;
  c: { excl: bigint; vat: bigint };
  d: { excl: bigint; vat: bigint };
}

/** Signed net figures: `C` adds, `D` subtracts. `count` counts every row (sales and returns alike), as the projections do. */
export interface MutableSeller { empId: string; currency: string; count: number; net: bigint }
export interface MutableEmpPayment { empId: string; paymentType: string; currency: string; count: number; net: bigint }
/** `artGroupId` is a POINTER (`'G'` + 32 hex) or `null` for lines with no group; never a `1xxxx` literal (G-Z5). */
export interface MutableArtGroup {
  artGroupId: string | null; currency: string; lineCount: number; net: bigint;
  /** Signed net sold quantity in millionths (`qnt` is numeric(24,6); `C` adds, `D` subtracts); a line with no `qnt` adds 0.
   *  Render with {@link quantityMicroToText} (D-873: payload `quantity`). */
  quantityMicro: bigint;
  /** Distinct included transactions with at least one line in the group, counted both directions (D-873: `saleCount`). */
  saleCount: number;
}

/** Canonical signed decimal text of millionths: at most 6 fraction digits, no trailing fraction zeros, never `-0` (D-873). */
export function quantityMicroToText(micro: bigint): string {
  const abs = micro < 0n ? -micro : micro;
  const whole = abs / 1_000_000n;
  const frac = String(abs % 1_000_000n).padStart(6, '0').replace(/0+$/, '');
  return `${micro < 0n ? '-' : ''}${whole}${frac === '' ? '' : `.${frac}`}`;
}
/** AC-Z.36: (sum of the per-rate net figures) - (the header net). Non-zero is a figure to show, never a thrown error. */
export interface MutableVatReconciliation { currency: string; diffExcl: bigint; diffIncl: bigint }

/**
 * The aggregated, unsorted figures of one scope. Maps are keyed as `z-report.ts` always keyed them.
 * `sellers` / `empPayments` / `artGroups` / `vatReconciliation` are U-D3b's (computed for every scope kind).
 */
export interface PeriodFigures {
  readonly totals: Map<string, MutableTotals>;
  readonly tenders: Map<string, MutableTender>;
  readonly vat: Map<string, MutableVat>;
  readonly training: Map<string, MutableSide>;
  readonly voided: Map<string, MutableSide>;
  /** key = `keyOf(empId, currency)` */
  readonly sellers: Map<string, MutableSeller>;
  /** key = `keyOf(empId, paymentType, currency)` */
  readonly empPayments: Map<string, MutableEmpPayment>;
  /** key = `keyOf(artGroupId, currency)` */
  readonly artGroups: Map<string, MutableArtGroup>;
  /** key = currency; one entry per currency seen in the totals or the VAT lines, zero differences included */
  readonly vatReconciliation: Map<string, MutableVatReconciliation>;
}

/**
 * The payment types the checkout ports write (`PAYMENT_TYPE` in `src/checkout/payment.ts`, D-413). Duplicated here
 * because `src/reports` may not import `../checkout/*` (D-776); `tests/reports/period-nr-range.test.ts` fails if the
 * two lists drift. A payment type is a POINTER (D-787): a type outside this list in an `nr-range` period is refused,
 * never summed as zero or passed through unlabelled.
 */
export const KNOWN_PAYMENT_TYPES: readonly string[] = ['CASH', 'CARD_MANUAL', 'CASH_ROUNDING'];

function assertKnownPaymentTypes(rows: readonly { payment_type: string }[]): void {
  const unknown = [...new Set(rows.map((r) => r.payment_type).filter((t) => !KNOWN_PAYMENT_TYPES.includes(t)))].sort();
  if (unknown.length > 0) {
    // The type is a stored pointer, not a secret; it is named so the operator can find the row.
    throw new ZReportError(
      'unknown-payment-type',
      `payment type ${unknown.map((t) => JSON.stringify(t)).join(', ')} is not one the till writes (proposed Danish text: ` +
        '"Rapporten kan ikke udstedes: ukendt betalingsform i perioden.").',
    );
  }
}

const newTotals = (): MutableTotals => ({
  sales: { count: 0, incl: 0n, excl: 0n },
  returns: { count: 0, incl: 0n, excl: 0n },
  byKind: new Map(),
});

export function getOr<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  let value = map.get(key);
  if (value === undefined) {
    value = make();
    map.set(key, value);
  }
  return value;
}

/** Unambiguous composite key: JSON of the parts. */
export const keyOf = (...parts: (string | null)[]): string => JSON.stringify(parts);

const count = (value: string, field: string): number => Number(minorUnitsFromText(value, field));

function scopeParams(scope: PeriodScope): string[] {
  if (scope.kind === 'date') return [scope.companyId, scope.cashRegisterId, scope.businessDate];
  const through = assertNr(scope.throughNr, 'throughNr');
  if (scope.afterNr === null) return [scope.companyId, scope.cashRegisterId, through];
  const after = assertNr(scope.afterNr, 'afterNr');
  // M-1: a swapped pair would read as an empty period (a silent zero, D-787). Same order as `compareNr`: shorter first, then code points.
  if (after.length > through.length || (after.length === through.length && after > through)) {
    throw new ZReportError('invalid-nr', 'afterNr is above throughNr (the bounds are swapped); afterNr == throughNr is the legal empty period.');
  }
  return [scope.companyId, scope.cashRegisterId, after, through];
}

/** The headers, tenders, lines, sellers, employee payments and art groups over `scope`, sequentially on `tx`, aggregated into the unsorted maps. */
export async function queryPeriodFigures(tx: Db, scope: PeriodScope): Promise<PeriodFigures> {
  const params = scopeParams(scope);
  // Sequential: one connection, one snapshot.
  const headers = await tx.query<HeaderRow>(headersSql(scope), params);
  const tenderRows = await tx.query<TenderRow>(tendersSql(scope), params);
  const lineRows = await tx.query<LineRow>(linesSql(scope), params);
  const sellerRows = await tx.query<SellerRow>(sellersSql(scope), params);
  const empPaymentRows = await tx.query<EmpPaymentRow>(empPaymentsSql(scope), params);
  const artGroupRows = await tx.query<ArtGroupRow>(artGroupsSql(scope), params);
  // D-787: only a period report (the Z/X) refuses; the per-date day string keeps showing whatever type was tendered.
  if (scope.kind === 'nr-range') {
    assertKnownPaymentTypes(tenderRows);
    assertKnownPaymentTypes(empPaymentRows);
  }

  // --- totals, training, voided ----------------------------------------------------------
  const totals = new Map<string, MutableTotals>();
  const training = new Map<string, MutableSide>();
  const voided = new Map<string, MutableSide>();
  for (const row of headers) {
    const n = count(row.n, 'count');
    const incl = minorUnitsFromText(row.incl, 'trans_amnt_in_minor');
    const excl = minorUnitsFromText(row.excl, 'trans_amnt_ex_minor');
    const sign = row.amnt_tp === 'C' ? 1n : -1n;
    if (row.training_id || row.void_transaction) {
      // J-49: training wins over void (a presentation choice, S5-13).
      const side = getOr(row.training_id ? training : voided, row.currency, () => ({ count: 0, net: 0n }));
      side.count += n;
      side.net += sign * incl;
      continue;
    }
    const total = getOr(totals, row.currency, newTotals);
    const bucket = row.amnt_tp === 'C' ? total.sales : total.returns;
    bucket.count += n;
    bucket.incl += incl;
    bucket.excl += excl;
    if (row.amnt_tp === 'D') {
      const kind = getOr(total.byKind, row.correction_kind, () => ({ count: 0, incl: 0n, excl: 0n }));
      kind.count += n;
      kind.incl += incl;
      kind.excl += excl;
    }
  }

  // --- tenders (ZA-1: currency keyed as the projection keys it) ----------------------------
  const tenders = new Map<string, MutableTender>();
  for (const row of tenderRows) {
    const tender = getOr(tenders, keyOf(row.payment_type, row.currency), () => ({
      paymentType: row.payment_type,
      currency: row.currency,
      c: { count: 0, amount: 0n },
      d: { count: 0, amount: 0n },
    }));
    const fig = row.amnt_tp === 'C' ? tender.c : tender.d;
    fig.count += count(row.n, 'payment count');
    fig.amount += minorUnitsFromText(row.amount, 'amount_minor');
  }

  // --- VAT (J-53: key = currency × rateBasisPoints × vatCode; VAT = in − ex, never re-derived) --
  const vat = new Map<string, MutableVat>();
  for (const row of lineRows) {
    const rule = assertTaxRuleV1(row.tax_rule, 'transaction_line.tax_rule');
    const vatCode = rule.vatCode ?? null;
    const entry = getOr(vat, keyOf(row.currency, rule.rateBasisPoints, vatCode), () => ({
      currency: row.currency,
      rateBasisPoints: rule.rateBasisPoints,
      vatCode,
      c: { excl: 0n, vat: 0n },
      d: { excl: 0n, vat: 0n },
    }));
    const incl = minorUnitsFromText(row.incl, 'line_amnt_in_minor');
    const excl = minorUnitsFromText(row.excl, 'line_amnt_ex_minor');
    const side = row.amnt_tp === 'C' ? entry.c : entry.d;
    side.excl += excl;
    side.vat += incl - excl;
  }

  // --- sellers, employee payments, art groups (signed: C adds, D subtracts) ------------------
  const sellers = new Map<string, MutableSeller>();
  for (const row of sellerRows) {
    const e = getOr(sellers, keyOf(row.emp_id, row.currency), () => ({ empId: row.emp_id, currency: row.currency, count: 0, net: 0n }));
    e.count += count(row.n, 'seller count');
    e.net += (row.amnt_tp === 'C' ? 1n : -1n) * minorUnitsFromText(row.incl, 'trans_amnt_in_minor');
  }
  const empPayments = new Map<string, MutableEmpPayment>();
  for (const row of empPaymentRows) {
    const e = getOr(empPayments, keyOf(row.emp_id, row.payment_type, row.currency), () => ({
      empId: row.emp_id, paymentType: row.payment_type, currency: row.currency, count: 0, net: 0n,
    }));
    e.count += count(row.n, 'empPayment count');
    e.net += (row.amnt_tp === 'C' ? 1n : -1n) * minorUnitsFromText(row.amount, 'amount_minor');
  }
  const artGroups = new Map<string, MutableArtGroup>();
  for (const row of artGroupRows) {
    const e = getOr(artGroups, keyOf(row.art_group_id, row.currency), () => ({
      artGroupId: row.art_group_id, currency: row.currency, lineCount: 0, net: 0n, quantityMicro: 0n, saleCount: 0,
    }));
    e.lineCount += count(row.n, 'artGroup line count');
    e.net += (row.amnt_tp === 'C' ? 1n : -1n) * minorUnitsFromText(row.incl, 'line_amnt_in_minor');
    e.saleCount += count(row.sales_n, 'artGroup sale count');
    e.quantityMicro += (row.amnt_tp === 'C' ? 1n : -1n) * minorUnitsFromText(row.qnt_micro, 'qnt');
  }

  // --- VAT reconciliation (AC-Z.36 / AC-Z.5): per-rate line figures against the header totals ---
  const vatReconciliation = new Map<string, MutableVatReconciliation>();
  const reconciliation = (currency: string): MutableVatReconciliation =>
    getOr(vatReconciliation, currency, () => ({ currency, diffExcl: 0n, diffIncl: 0n }));
  for (const [currency, t] of totals) {
    const r = reconciliation(currency);
    r.diffExcl -= t.sales.excl - t.returns.excl;
    r.diffIncl -= t.sales.incl - t.returns.incl;
  }
  for (const entry of vat.values()) {
    const r = reconciliation(entry.currency);
    r.diffExcl += entry.c.excl - entry.d.excl;
    r.diffIncl += entry.c.excl + entry.c.vat - entry.d.excl - entry.d.vat;
  }

  return { totals, tenders, vat, training, voided, sellers, empPayments, artGroups, vatReconciliation };
}
