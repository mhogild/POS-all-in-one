/**
 * Z-report core — item 7 groundwork, unit Z-1 (`.planning/z-report/SPEC.md`, PLAN §3, J-48…J-55,
 * review amendments ZA-1…ZA-6).
 *
 * ⚠️ *** THIS IS NOT A STATUTORY Z-REPORT (J-54). *** It journals nothing (no 13009), resets nothing,
 * keeps no grand totals and emits no `eventReport`. It computes the figures those will read, for one
 * `(companyId, cashRegisterId, businessDate)`, and carries `provisional: true` until the advisor
 * answers S5-11…S5-14. No figure here is labelled "gross revenue" (ZA-3).
 *
 * **Every statement is a `SELECT`**, run inside a transaction this function OWNS (ZA-5): the first
 * statement is `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`, so the journal reads and
 * the projection cross-check (J-51) see one snapshot. It therefore takes a root `DbDriver`, never a
 * transaction handle — the same rule as `recordCorrection` (CONTRACT §7.14, F-6).
 *
 * Source is the journal; the projections are only a cross-check (J-51). Training and voided rows
 * are kept out of takings, tenders and VAT, exactly as `INCLUDED` in `src/core/projections/project.ts`,
 * and are shown separately; a row that is both goes under training only (J-49, S5-13).
 */
import type { CorrectionKind, MinorUnits } from '../contract/types';
import type { DbDriver } from '../db/port';
import { minorUnitsFromText } from '../core/money';
import { assertTaxRuleV1 } from '../core/tax';

export interface ZReportQuery {
  readonly companyId: string;
  readonly cashRegisterId: string;
  /** `YYYY-MM-DD`, compared verbatim with `trans_date` (J-50) — a real calendar date (ZA-6). */
  readonly businessDate: string;
}

/**
 * A SIGNED amount in minor units (C adds, D subtracts) — a `net` can be negative. Kept distinct from
 * `MinorUnits`, which is a magnitude everywhere else in the contract.
 */
export type SignedMinorUnits = bigint;

/** Magnitudes, for `sales` / `returns`. */
export interface Amounts {
  readonly inclMinor: MinorUnits;
  readonly exclMinor: MinorUnits;
}

/** Signed, for `net`. */
export interface SignedAmounts {
  readonly inclMinor: SignedMinorUnits;
  readonly exclMinor: SignedMinorUnits;
}

/** ZA-2: the returns split by `correction_kind`. Only kinds that occurred appear. */
export interface ZReturnKind extends Amounts {
  readonly correctionKind: CorrectionKind | null;
  readonly count: number;
}

export interface ZTotals {
  readonly currency: string;
  readonly sales: Amounts & { readonly count: number };
  readonly returns: Amounts & { readonly count: number; readonly byKind: readonly ZReturnKind[] };
  readonly net: SignedAmounts;
  /** `sales.count + returns.count` — equals `proj_register_day_totals.transaction_count` (D-110, J-48). */
  readonly journalTransactionCount: number;
}

export interface ZTenderFigure {
  readonly count: number;
  readonly amountMinor: MinorUnits;
}

export interface ZTender {
  /** The supplier's `basicID` POINTER (`transaction_payment.payment_type`), never a 12xxx code. */
  readonly paymentType: string;
  /** `COALESCE(cur_code, transaction currency)` — keyed as the projection keys it (ZA-1). */
  readonly currency: string;
  readonly sales: ZTenderFigure;
  readonly returns: ZTenderFigure;
  /** `count` = tender rows, as `proj_tender_totals.payment_count`; `amountMinor` is signed. */
  readonly net: { readonly count: number; readonly amountMinor: SignedMinorUnits };
}

export interface ZVatFigure {
  readonly exclMinor: MinorUnits;
  readonly vatMinor: MinorUnits;
}

export interface ZSignedVatFigure {
  readonly exclMinor: SignedMinorUnits;
  readonly vatMinor: SignedMinorUnits;
}

export interface ZVatRate {
  readonly currency: string;
  readonly rateBasisPoints: string;
  /** A pointer to a `vatCodeDetail` row, copied from the line's rule; never a `standardVatCode`. */
  readonly vatCode: string | null;
  readonly sales: ZVatFigure;
  readonly returns: ZVatFigure;
  readonly net: ZSignedVatFigure;
}

export interface ZSideBucket {
  readonly currency: string;
  readonly count: number;
  /** Signed: C adds, D subtracts. */
  readonly netInclMinor: SignedMinorUnits;
}

export interface ZReportCore {
  readonly provisional: true;
  readonly contentVersion: 1;
  readonly companyId: string;
  readonly cashRegisterId: string;
  readonly businessDate: string;
  readonly totals: readonly ZTotals[];
  readonly tenders: readonly ZTender[];
  readonly vatRates: readonly ZVatRate[];
  readonly training: readonly ZSideBucket[];
  readonly voided: readonly ZSideBucket[];
}

export type ZReportErrorCode =
  | 'invalid-business-date'
  | 'invalid-id'
  | 'projection-disagrees-with-journal'
  /** A projection figure is not canonical integer text (a malformed value, not a disagreement). */
  | 'projection-value-malformed'
  /** ZA-5: handed a transaction handle instead of a root driver. */
  | 'needs-a-root-driver'
  /** Z-2 (J-60): a report that is not `provisional: true, contentVersion: 1` is not serialised. */
  | 'unsupported-content-version';

export class ZReportError extends Error {
  constructor(
    readonly code: ZReportErrorCode,
    detail: string,
  ) {
    super(`z-report: ${detail} [${code}]`);
    this.name = 'ZReportError';
  }
}

// ---------------------------------------------------------------------------
// Ingress — refused before any query (AC-Z.9, ZA-6)
// ---------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function acceptId(value: unknown, field: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw new ZReportError('invalid-id', `${field} is not a uuid.`);
  }
  // Postgres returns the canonical lowercase form; compare in that form.
  return value.toLowerCase();
}

function acceptBusinessDate(value: unknown): string {
  const match = typeof value === 'string' ? ISO_DATE.exec(value) : null;
  if (match !== null) {
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    if (year >= 1 && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day) {
      return value as string;
    }
  }
  throw new ZReportError('invalid-business-date', 'businessDate is not a real YYYY-MM-DD calendar date.');
}

// ---------------------------------------------------------------------------
// Queries — every one a SELECT; amounts and counts travel as text (never a JS number)
// ---------------------------------------------------------------------------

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

const PROJ_DAY = `
SELECT currency, total_in_minor::text AS incl, total_ex_minor::text AS excl,
       transaction_count::text AS n
  FROM proj_register_day_totals
 WHERE company_id = $1 AND cash_register_id = $2 AND business_date = $3::date`;

const PROJ_TENDER = `
SELECT payment_type, currency, total_minor::text AS amount, payment_count::text AS n
  FROM proj_tender_totals
 WHERE company_id = $1 AND cash_register_id = $2 AND business_date = $3::date`;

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
interface ProjDayRow { currency: string; incl: string; excl: string; n: string }
interface ProjTenderRow { payment_type: string; currency: string; amount: string; n: string }

const SIGNED = /^-?(?:0|[1-9][0-9]*)$/;
function signedFromText(value: unknown, field: string): bigint {
  if (typeof value !== 'string' || !SIGNED.test(value)) {
    throw new ZReportError('projection-value-malformed', `${field} is not canonical integer text.`);
  }
  return BigInt(value);
}
const count = (value: string, field: string): number => Number(minorUnitsFromText(value, field));

// ---------------------------------------------------------------------------
// The function
// ---------------------------------------------------------------------------

export async function computeZReportCore(db: DbDriver, query: ZReportQuery): Promise<ZReportCore> {
  if (typeof (db as Partial<DbDriver> | null)?.close !== 'function') {
    throw new ZReportError(
      'needs-a-root-driver',
      'db is not a root DbDriver; the report opens its own REPEATABLE READ snapshot and never joins ' +
        "a caller's transaction (ZA-5).",
    );
  }
  const companyId = acceptId(query?.companyId, 'companyId');
  const cashRegisterId = acceptId(query?.cashRegisterId, 'cashRegisterId');
  const businessDate = acceptBusinessDate(query?.businessDate);
  const params = [companyId, cashRegisterId, businessDate];

  const [headers, tenderRows, lineRows, projDay, projTender] = await db.transaction(async (tx) => {
    await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    // Sequential: one connection, one snapshot.
    const h = await tx.query<HeaderRow>(HEADERS, params);
    const t = await tx.query<TenderRow>(TENDERS, params);
    const l = await tx.query<LineRow>(LINES, params);
    const pd = await tx.query<ProjDayRow>(PROJ_DAY, params);
    const pt = await tx.query<ProjTenderRow>(PROJ_TENDER, params);
    return [h, t, l, pd, pt] as const;
  });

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
  const tenders = new Map<string, { paymentType: string; currency: string; c: Fig; d: Fig }>();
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

  // --- J-51: the projections must agree with the journal, including "no row" ---------------
  crossCheck(
    'proj_register_day_totals',
    new Map(
      [...totals].map(([currency, t]) => [
        currency,
        `${t.sales.incl - t.returns.incl}/${t.sales.excl - t.returns.excl}/${t.sales.count + t.returns.count}`,
      ]),
    ),
    new Map(
      projDay.map((r) => [
        r.currency,
        `${signedFromText(r.incl, 'total_in_minor')}/${signedFromText(r.excl, 'total_ex_minor')}/` +
          `${signedFromText(r.n, 'transaction_count')}`,
      ]),
    ),
  );
  crossCheck(
    'proj_tender_totals',
    new Map([...tenders].map(([key, t]) => [key, `${t.c.amount - t.d.amount}/${t.c.count + t.d.count}`])),
    new Map(
      projTender.map((r) => [
        keyOf(r.payment_type, r.currency),
        `${signedFromText(r.amount, 'total_minor')}/${signedFromText(r.n, 'payment_count')}`,
      ]),
    ),
  );

  // --- output, sorted in TypeScript (D-91, AC-Z.8) ----------------------------------------
  return {
    provisional: true,
    contentVersion: 1,
    companyId,
    cashRegisterId,
    businessDate,
    totals: [...totals]
      .sort(([a], [b]) => cmp(a, b))
      .map(([currency, t]) => ({
        currency,
        sales: { count: t.sales.count, inclMinor: t.sales.incl, exclMinor: t.sales.excl },
        returns: {
          count: t.returns.count,
          inclMinor: t.returns.incl,
          exclMinor: t.returns.excl,
          byKind: [...t.byKind]
            .sort(([a], [b]) => cmpNullFirst(a, b))
            .map(([correctionKind, k]) => ({ correctionKind, count: k.count, inclMinor: k.incl, exclMinor: k.excl })),
        },
        net: { inclMinor: t.sales.incl - t.returns.incl, exclMinor: t.sales.excl - t.returns.excl },
        journalTransactionCount: t.sales.count + t.returns.count,
      })),
    tenders: [...tenders.values()]
      .sort((a, b) => cmp(a.currency, b.currency) || cmp(a.paymentType, b.paymentType))
      .map((t) => ({
        paymentType: t.paymentType,
        currency: t.currency,
        sales: { count: t.c.count, amountMinor: t.c.amount },
        returns: { count: t.d.count, amountMinor: t.d.amount },
        net: { count: t.c.count + t.d.count, amountMinor: t.c.amount - t.d.amount },
      })),
    vatRates: [...vat.values()]
      .sort(
        (a, b) =>
          cmp(a.currency, b.currency) ||
          cmpBigDesc(BigInt(a.rateBasisPoints), BigInt(b.rateBasisPoints)) ||
          cmpNullFirst(a.vatCode, b.vatCode),
      )
      .map((v) => ({
        currency: v.currency,
        rateBasisPoints: v.rateBasisPoints,
        vatCode: v.vatCode,
        sales: { exclMinor: v.c.excl, vatMinor: v.c.vat },
        returns: { exclMinor: v.d.excl, vatMinor: v.d.vat },
        net: { exclMinor: v.c.excl - v.d.excl, vatMinor: v.c.vat - v.d.vat },
      })),
    training: sides(training),
    voided: sides(voided),
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface Acc { count: number; incl: bigint; excl: bigint }
interface MutableTotals { sales: Acc; returns: Acc; byKind: Map<CorrectionKind | null, Acc> }
interface MutableSide { count: number; net: bigint }
interface Fig { count: number; amount: bigint }
interface MutableVat {
  currency: string;
  rateBasisPoints: string;
  vatCode: string | null;
  c: { excl: bigint; vat: bigint };
  d: { excl: bigint; vat: bigint };
}

const newTotals = (): MutableTotals => ({
  sales: { count: 0, incl: 0n, excl: 0n },
  returns: { count: 0, incl: 0n, excl: 0n },
  byKind: new Map(),
});

function getOr<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  let value = map.get(key);
  if (value === undefined) {
    value = make();
    map.set(key, value);
  }
  return value;
}

/** Unambiguous composite key: JSON of the parts. */
const keyOf = (...parts: (string | null)[]): string => JSON.stringify(parts);

/** Code-unit order, never locale collation (D-91). */
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const cmpNullFirst = (a: string | null, b: string | null): number =>
  a === b ? 0 : a === null ? -1 : b === null ? 1 : cmp(a, b);
const cmpBigDesc = (a: bigint, b: bigint): number => (a > b ? -1 : a < b ? 1 : 0);

function sides(map: Map<string, MutableSide>): ZSideBucket[] {
  return [...map]
    .sort(([a], [b]) => cmp(a, b))
    .map(([currency, s]) => ({ currency, count: s.count, netInclMinor: s.net }));
}

function crossCheck(table: string, journal: Map<string, string>, projection: Map<string, string>): void {
  const keys = new Set([...journal.keys(), ...projection.keys()]);
  for (const key of [...keys].sort(cmp)) {
    const fromJournal = journal.get(key) ?? 'no row';
    const fromProjection = projection.get(key) ?? 'no row';
    if (fromJournal !== fromProjection) {
      throw new ZReportError(
        'projection-disagrees-with-journal',
        `${table} ${key}: journal ${fromJournal}, projection ${fromProjection} (J-51).`,
      );
    }
  }
}
