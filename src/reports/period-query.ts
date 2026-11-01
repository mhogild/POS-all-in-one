/**
 * Period query layer — item 7, unit U-D3a (`.planning/day-end-reporting/PLAN.md` §5, D-654). The SQL and the
 * row-to-figure aggregation of the Z core, MOVED out of `z-report.ts` unchanged. Every statement is a `SELECT`
 * run on the `tx` the caller passes (this layer opens no transaction and sets no isolation level), so one
 * snapshot can serve several scopes. Sorting, output shaping and the projection cross-check stay in `z-report.ts`.
 * U-D3b extends `PeriodScope` with an `nr-range` kind and adds the seller / empPayment / artGroup / VAT-reconciliation queries.
 */
import type { CorrectionKind } from '../contract/types';
import type { Db } from '../db/port';
import { minorUnitsFromText } from '../core/money';
import { assertTaxRuleV1 } from '../core/tax';

/** What the figures are computed over. `date`: one `(company, register, businessDate)` — already validated by the caller. */
export type PeriodScope = {
  readonly kind: 'date';
  readonly companyId: string;
  readonly cashRegisterId: string;
  readonly businessDate: string;
};

// Queries — every one a SELECT; amounts and counts travel as text (never a JS number)

/** The scope's WHERE fragment over `journal_transaction t`; parameters are `scopeParams(scope)`. U-D3b adds an `nr-range` kind beside it. */
const SCOPE = `t.company_id = $1 AND t.cash_register_id = $2 AND t.trans_date = $3::date`;
const INCLUDED = `t.training_id = false AND t.void_transaction = false`;

const HEADERS = `
SELECT t.currency, t.amnt_tp, t.correction_kind, t.training_id, t.void_transaction,
       COUNT(*)::text AS n, SUM(t.trans_amnt_in_minor)::text AS incl, SUM(t.trans_amnt_ex_minor)::text AS excl
  FROM journal_transaction t
 WHERE ${SCOPE}
 GROUP BY t.currency, t.amnt_tp, t.correction_kind, t.training_id, t.void_transaction`;

const TENDERS = `
SELECT p.payment_type, COALESCE(p.cur_code, t.currency) AS currency, t.amnt_tp,
       COUNT(*)::text AS n, SUM(p.amount_minor)::text AS amount
  FROM transaction_payment p
  JOIN journal_transaction t ON t.id = p.transaction_id
 WHERE ${SCOPE} AND ${INCLUDED}
 GROUP BY p.payment_type, COALESCE(p.cur_code, t.currency), t.amnt_tp`;

const LINES = `
SELECT t.currency, l.amnt_tp, l.tax_rule,
       SUM(l.line_amnt_in_minor)::text AS incl, SUM(l.line_amnt_ex_minor)::text AS excl
  FROM transaction_line l
  JOIN journal_transaction t ON t.id = l.transaction_id
 WHERE ${SCOPE} AND ${INCLUDED}
 GROUP BY t.currency, l.amnt_tp, l.tax_rule`;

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

/** The aggregated, unsorted figures of one scope. Maps are keyed as `z-report.ts` always keyed them. */
export interface PeriodFigures {
  readonly totals: Map<string, MutableTotals>;
  readonly tenders: Map<string, MutableTender>;
  readonly vat: Map<string, MutableVat>;
  readonly training: Map<string, MutableSide>;
  readonly voided: Map<string, MutableSide>;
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
  return [scope.companyId, scope.cashRegisterId, scope.businessDate];
}

/** HEADERS, TENDERS and LINES over `scope`, sequentially on `tx`, aggregated into the unsorted maps. */
export async function queryPeriodFigures(tx: Db, scope: PeriodScope): Promise<PeriodFigures> {
  const params = scopeParams(scope);
  // Sequential: one connection, one snapshot.
  const headers = await tx.query<HeaderRow>(HEADERS, params);
  const tenderRows = await tx.query<TenderRow>(TENDERS, params);
  const lineRows = await tx.query<LineRow>(LINES, params);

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

  return { totals, tenders, vat, training, voided };
}
