/**
 * Grand totals for the X and the Z — item 7, build unit U-D7a2 (AC-Z.38; D-629, D-921, D-922).
 *
 * `grandTotals` = the previous Z's `grandTotals` + this period's included sales, returns and net, per currency (nothing resets;
 * the first Z starts from zero, i.e. from the register's first transaction). `grandTotalCheck` recomputes the same three figures
 * from the whole journal (`nr <= throughNr`, included rows only) and records `ok` per currency; a mismatch is a figure to show,
 * NEVER a refusal (the Z must be issuable) and the carried values stay the reported ones. An X shows the running totals and changes
 * nothing. Read-only: every statement is a SELECT on the caller's `tx`.
 */
import type { Db } from '../db/port';
import { minorUnitsFromText } from '../core/money';
import { ZReportError } from './errors';
import type { PeriodAssembly } from './period-assembly';
import { zReportV1Problem } from './period-payload-checks';
import { nrRangePredicate } from './period-query';
import type { GrandTotalCheckV1, GrandTotalsV1, ZReportV1 } from './period-types';

export interface GrandTotalsResult {
  readonly grandTotals: readonly GrandTotalsV1[];
  readonly grandTotalCheck: readonly GrandTotalCheckV1[];
}

interface Fig { sales: bigint; returns: bigint }
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const wireFig = (f: Fig): { salesInclMinor: string; returnsInclMinor: string; netInclMinor: string } =>
  ({ salesInclMinor: String(f.sales), returnsInclMinor: String(f.returns), netInclMinor: String(f.sales - f.returns) });

/**
 * The previous Z's `grandTotals`, read back from its journal event (the carry). `[]` before the first Z. The payload is re-checked
 * strictly: a previous Z that fails it is `period-state-inconsistent`, never a silent zero carry.
 */
export async function readCarriedGrandTotals(tx: Db, a: Pick<PeriodAssembly, 'companyId' | 'cashRegisterId' | 'previousZ'>): Promise<readonly GrandTotalsV1[]> {
  if (a.previousZ === null) return [];
  const [row] = await tx.query<{ payload: unknown }>(
    `SELECT payload FROM journal_event WHERE event_id = $1 AND company_id = $2 AND cash_register_id = $3 AND event_type = 'report.z_generated'`,
    [a.previousZ.eventId, a.companyId, a.cashRegisterId]);
  if (row === undefined) throw new ZReportError('period-state-inconsistent', `previous Z ${a.previousZ.eventId} cannot be read back for its grand totals`);
  const problem = zReportV1Problem(row.payload);
  if (problem !== null) throw new ZReportError('period-state-inconsistent', `previous Z ${a.previousZ.eventId} fails the v1 check: ${problem}`);
  return (row.payload as ZReportV1).grandTotals;
}

/** The whole-journal recomputation for `nr <= throughNr` (included rows: not training, not void), per currency. */
export async function queryJournalGrandTotals(tx: Db, q: { companyId: string; cashRegisterId: string; throughNr: string }): Promise<Map<string, Fig>> {
  const rows = await tx.query<{ currency: string; amnt_tp: string; incl: string }>(
    `SELECT t.currency, t.amnt_tp, SUM(t.trans_amnt_in_minor)::text AS incl FROM journal_transaction t
      WHERE t.company_id = $1 AND t.cash_register_id = $2 AND t.training_id = false AND t.void_transaction = false
        AND ${nrRangePredicate({ fromExclusiveParam: null, throughParam: 3 })}
      GROUP BY t.currency, t.amnt_tp`, [q.companyId, q.cashRegisterId, q.throughNr]);
  const out = new Map<string, Fig>();
  for (const r of rows) {
    if (r.amnt_tp !== 'C' && r.amnt_tp !== 'D') throw new ZReportError('period-state-inconsistent', 'a transaction has an amnt_tp other than C or D');
    const f = out.get(r.currency) ?? { sales: 0n, returns: 0n };
    if (r.amnt_tp === 'C') f.sales += minorUnitsFromText(r.incl, 'trans_amnt_in_minor'); else f.returns += minorUnitsFromText(r.incl, 'trans_amnt_in_minor');
    out.set(r.currency, f);
  }
  return out;
}

/** Carry + this period, and the check against the journal. Currencies sorted; a never-traded register yields `[]` / `[]`. */
export async function computeGrandTotals(tx: Db, a: PeriodAssembly): Promise<GrandTotalsResult> {
  const carriedIn = await readCarriedGrandTotals(tx, a);
  const journal = a.throughNr === null ? new Map<string, Fig>() : await queryJournalGrandTotals(tx, { companyId: a.companyId, cashRegisterId: a.cashRegisterId, throughNr: a.throughNr });
  return combineGrandTotals(carriedIn, a, journal);
}

/** Pure half, exported so a test can plant a carry or a journal figure that disagrees. */
export function combineGrandTotals(carriedIn: readonly GrandTotalsV1[], a: Pick<PeriodAssembly, 'figures'>, journal: ReadonlyMap<string, Fig>): GrandTotalsResult {
  const carried = new Map<string, Fig>();
  for (const g of carriedIn) {
    if (carried.has(g.currency)) throw new ZReportError('period-state-inconsistent', `the carried grand totals name ${g.currency} twice`);
    carried.set(g.currency, { sales: BigInt(g.salesInclMinor), returns: BigInt(g.returnsInclMinor) });
  }
  for (const [currency, t] of a.figures.totals) {
    const f = carried.get(currency) ?? { sales: 0n, returns: 0n };
    carried.set(currency, { sales: f.sales + t.sales.incl, returns: f.returns + t.returns.incl });
  }
  const currencies = [...new Set([...carried.keys(), ...journal.keys()])].sort(cmp);
  const grandTotals: GrandTotalsV1[] = [];
  const grandTotalCheck: GrandTotalCheckV1[] = [];
  for (const currency of currencies) {
    const c = carried.get(currency) ?? { sales: 0n, returns: 0n };
    const j = journal.get(currency) ?? { sales: 0n, returns: 0n };
    grandTotals.push({ currency, ...wireFig(c) });
    grandTotalCheck.push({ currency, ok: c.sales === j.sales && c.returns === j.returns, journal: wireFig(j), carried: wireFig(c) });
  }
  return { grandTotals, grandTotalCheck };
}
