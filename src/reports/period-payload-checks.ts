/**
 * Strict v1 checks for the `report.x_generated` / `report.z_generated` period payloads — U-D0 (AC-Z.43). Pure.
 *
 * Exact keys, canonical text for money, and (since U-D7a2, D-921) a DEEP check of the figure arrays inherited from the
 * per-date core (`totals`, `tenders`, `vatRates`, `training`, `voided`): exact keys and canonical text per `Wire<ZTotals>` & co.
 */
import { VARIANCE_REASON_CODES } from '../drawer/types';
import type { XReportV1, ZReportV1 } from './period-types';
import {
  arrayOf, assertNoProblem, exactRecord, firstProblem, minorText, nonEmptyText, nrText, nullable, safeInt, signedMinorText, textMatching, uuidText,
  type Reason,
} from './strict-payload';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isBool = (v: unknown, f: string): Reason => (typeof v === 'boolean' ? null : `${f} must be a boolean`);
function dateText(v: unknown, f: string): Reason {
  if (typeof v !== 'string' || !DATE_RE.test(v)) return `${f} must be YYYY-MM-DD`;
  const [y, m, d] = v.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? null : `${f} is not a real calendar date`;
}

function shape(keys: readonly string[], per: (r: Record<string, unknown>, f: string) => Reason) {
  return (v: unknown, f: string): Reason => {
    const { r, bad } = exactRecord(v, f, keys);
    return r === undefined ? (bad ?? `${f} is malformed`) : per(r, f);
  };
}

// The per-date core's figures on the wire (D-921): bigint -> canonical text, counts stay numbers.
const countFig = (r: unknown, f: string) => shape(['count', 'inclMinor', 'exclMinor'], (x, g) =>
  firstProblem(safeInt(x['count'], `${g}.count`, 0), minorText(x['inclMinor'], `${g}.inclMinor`), minorText(x['exclMinor'], `${g}.exclMinor`)))(r, f);
const returnKind = shape(['correctionKind', 'count', 'inclMinor', 'exclMinor'], (x, g) =>
  firstProblem(nullable(x['correctionKind'], `${g}.correctionKind`, nonEmptyText), safeInt(x['count'], `${g}.count`, 0),
    minorText(x['inclMinor'], `${g}.inclMinor`), minorText(x['exclMinor'], `${g}.exclMinor`)));
const totalsFig = shape(['currency', 'sales', 'returns', 'net', 'journalTransactionCount'], (x, g) => {
  const ret = exactRecord(x['returns'], `${g}.returns`, ['count', 'inclMinor', 'exclMinor', 'byKind']);
  if (ret.r === undefined) return ret.bad ?? `${g}.returns is malformed`;
  const net = exactRecord(x['net'], `${g}.net`, ['inclMinor', 'exclMinor']);
  if (net.r === undefined) return net.bad ?? `${g}.net is malformed`;
  return firstProblem(nonEmptyText(x['currency'], `${g}.currency`), countFig(x['sales'], `${g}.sales`),
    safeInt(ret.r['count'], `${g}.returns.count`, 0), minorText(ret.r['inclMinor'], `${g}.returns.inclMinor`), minorText(ret.r['exclMinor'], `${g}.returns.exclMinor`),
    arrayOf(ret.r['byKind'], `${g}.returns.byKind`, returnKind),
    signedMinorText(net.r['inclMinor'], `${g}.net.inclMinor`), signedMinorText(net.r['exclMinor'], `${g}.net.exclMinor`),
    safeInt(x['journalTransactionCount'], `${g}.journalTransactionCount`, 0));
});
const tenderFig = shape(['paymentType', 'currency', 'sales', 'returns', 'net'], (x, g) => {
  const side = (v: unknown, f: string): Reason => shape(['count', 'amountMinor'], (y, h) =>
    firstProblem(safeInt(y['count'], `${h}.count`, 0), minorText(y['amountMinor'], `${h}.amountMinor`)))(v, f);
  const net = exactRecord(x['net'], `${g}.net`, ['count', 'amountMinor']);
  if (net.r === undefined) return net.bad ?? `${g}.net is malformed`;
  return firstProblem(nonEmptyText(x['paymentType'], `${g}.paymentType`), nonEmptyText(x['currency'], `${g}.currency`),
    side(x['sales'], `${g}.sales`), side(x['returns'], `${g}.returns`),
    safeInt(net.r['count'], `${g}.net.count`, 0), signedMinorText(net.r['amountMinor'], `${g}.net.amountMinor`));
});
/** `exclMinor` of sales/returns is a sum of line amounts under `CHECK (>= 0)`: non-negative. `vatMinor` is `in - ex` per line and may be
 *  signed (a rounding oddity must not make a Z unissuable, D-921). `net` is a difference: both signed. */
const vatSide = (excl: typeof minorText) => (v: unknown, f: string): Reason => shape(['exclMinor', 'vatMinor'], (y, h) =>
  firstProblem(excl(y['exclMinor'], `${h}.exclMinor`), signedMinorText(y['vatMinor'], `${h}.vatMinor`)))(v, f);
const vatGross = vatSide(minorText);
const vatNet = vatSide(signedMinorText);
const vatFig = shape(['currency', 'rateBasisPoints', 'vatCode', 'sales', 'returns', 'net'], (x, g) =>
  firstProblem(nonEmptyText(x['currency'], `${g}.currency`), minorText(x['rateBasisPoints'], `${g}.rateBasisPoints`),
    nullable(x['vatCode'], `${g}.vatCode`, nonEmptyText), vatGross(x['sales'], `${g}.sales`), vatGross(x['returns'], `${g}.returns`), vatNet(x['net'], `${g}.net`)));
const sideBucket = shape(['currency', 'count', 'netInclMinor'], (x, g) =>
  firstProblem(nonEmptyText(x['currency'], `${g}.currency`), safeInt(x['count'], `${g}.count`, 0), signedMinorText(x['netInclMinor'], `${g}.netInclMinor`)));

const seller = shape(['empId', 'currency', 'count', 'netInclMinor'], (r, f) =>
  firstProblem(nonEmptyText(r['empId'], `${f}.empId`), nonEmptyText(r['currency'], `${f}.currency`), safeInt(r['count'], `${f}.count`, 0), signedMinorText(r['netInclMinor'], `${f}.netInclMinor`)));
const empPayment = shape(['empId', 'paymentType', 'currency', 'count', 'netAmountMinor'], (r, f) =>
  firstProblem(nonEmptyText(r['empId'], `${f}.empId`), nonEmptyText(r['paymentType'], `${f}.paymentType`), nonEmptyText(r['currency'], `${f}.currency`),
    safeInt(r['count'], `${f}.count`, 0), signedMinorText(r['netAmountMinor'], `${f}.netAmountMinor`)));
/** D-873: signed decimal text, at most 6 fraction digits, no trailing fraction zero, no `-0`, no leading zeros. */
const SIGNED_DECIMAL_TEXT_RE = /^(?:0|-?(?:0\.[0-9]{0,5}[1-9]|[1-9][0-9]*(?:\.[0-9]{0,5}[1-9])?))$/;
const signedDecimalText = (v: unknown, f: string): Reason => textMatching(v, f, SIGNED_DECIMAL_TEXT_RE, 'canonical signed decimal (<= 6 fraction digits)');
const artGroup = shape(['artGroupId', 'currency', 'lineCount', 'netInclMinor', 'quantity', 'saleCount'], (r, f) =>
  firstProblem(nullable(r['artGroupId'], `${f}.artGroupId`, nonEmptyText), nonEmptyText(r['currency'], `${f}.currency`),
    safeInt(r['lineCount'], `${f}.lineCount`, 0), signedMinorText(r['netInclMinor'], `${f}.netInclMinor`),
    signedDecimalText(r['quantity'], `${f}.quantity`), safeInt(r['saleCount'], `${f}.saleCount`, 0)));
const vatRecon = shape(['currency', 'diffExclMinor', 'diffInclMinor'], (r, f) =>
  firstProblem(nonEmptyText(r['currency'], `${f}.currency`), signedMinorText(r['diffExclMinor'], `${f}.diffExclMinor`), signedMinorText(r['diffInclMinor'], `${f}.diffInclMinor`)));
const FIG_KEYS = ['salesInclMinor', 'returnsInclMinor', 'netInclMinor'] as const;
const grandFigures = shape(FIG_KEYS, (r, f) =>
  firstProblem(minorText(r['salesInclMinor'], `${f}.salesInclMinor`), minorText(r['returnsInclMinor'], `${f}.returnsInclMinor`), signedMinorText(r['netInclMinor'], `${f}.netInclMinor`)));
const grandTotals = shape(['currency', ...FIG_KEYS], (r, f) =>
  firstProblem(nonEmptyText(r['currency'], `${f}.currency`), grandFigures({ salesInclMinor: r['salesInclMinor'], returnsInclMinor: r['returnsInclMinor'], netInclMinor: r['netInclMinor'] }, f)));
const grandCheck = shape(['currency', 'ok', 'journal', 'carried'], (r, f) =>
  firstProblem(nonEmptyText(r['currency'], `${f}.currency`), isBool(r['ok'], `${f}.ok`), grandFigures(r['journal'], `${f}.journal`), grandFigures(r['carried'], `${f}.carried`)));

/** TM-F8 / P-12 (D-777 (4), D-793): an open session carries no count figure at all; a closed one is internally consistent. */
function sessionStateProblem(r: Record<string, unknown>, f: string): Reason {
  const xs = r['xReportsInSession'] as unknown[];
  if (r['closeEventId'] === null) {
    for (const k of ['countedMinor', 'expectedMinor', 'varianceMinor', 'firstCountVarianceMinor', 'reasonCode', 'closedBy']) {
      if (r[k] !== null) return `${f}.${k} must be null while the session is open (TM-F8)`;
    }
    if (r['countAttemptCount'] !== 0) return `${f}.countAttemptCount must be 0 while the session is open (TM-F8)`;
    return xs.length > 0 ? `${f}.xReportsInSession must be [] while the session is open` : null;
  }
  for (const k of ['countedMinor', 'expectedMinor', 'varianceMinor', 'firstCountVarianceMinor', 'closedBy']) {
    if (r[k] === null) return `${f}.${k} must be set once the session is closed`;
  }
  if ((r['countAttemptCount'] as number) < 1) return `${f}.countAttemptCount must be >= 1 once closed`;
  if (BigInt(r['countedMinor'] as string) - BigInt(r['expectedMinor'] as string) !== BigInt(r['varianceMinor'] as string)) {
    return `${f}.varianceMinor must equal countedMinor - expectedMinor`;
  }
  if ((r['varianceMinor'] === '0') !== (r['reasonCode'] === null)) return `${f}.reasonCode is null exactly when varianceMinor is 0`;
  return null;
}

const session = shape(['sessionId', 'sessionSeq', 'openEventId', 'closeEventId', 'openedBy', 'closedBy', 'floatMinor', 'standardFloatMinor',
  'floatDeviationMinor', 'countedMinor', 'expectedMinor', 'varianceMinor', 'reasonCode', 'countAttemptCount', 'firstCountVarianceMinor',
  'xReportsInSession'], (r, f) => firstProblem(
  uuidText(r['sessionId'], `${f}.sessionId`), safeInt(r['sessionSeq'], `${f}.sessionSeq`, 1), uuidText(r['openEventId'], `${f}.openEventId`),
  nullable(r['closeEventId'], `${f}.closeEventId`, uuidText), nonEmptyText(r['openedBy'], `${f}.openedBy`), nullable(r['closedBy'], `${f}.closedBy`, nonEmptyText),
  minorText(r['floatMinor'], `${f}.floatMinor`), nullable(r['standardFloatMinor'], `${f}.standardFloatMinor`, minorText),
  nullable(r['floatDeviationMinor'], `${f}.floatDeviationMinor`, signedMinorText), nullable(r['countedMinor'], `${f}.countedMinor`, minorText),
  nullable(r['expectedMinor'], `${f}.expectedMinor`, signedMinorText), nullable(r['varianceMinor'], `${f}.varianceMinor`, signedMinorText),
  r['reasonCode'] === null || (VARIANCE_REASON_CODES as readonly unknown[]).includes(r['reasonCode']) ? null : `${f}.reasonCode must be null or a closed-list code`,
  safeInt(r['countAttemptCount'], `${f}.countAttemptCount`, 0), nullable(r['firstCountVarianceMinor'], `${f}.firstCountVarianceMinor`, signedMinorText),
  arrayOf(r['xReportsInSession'], `${f}.xReportsInSession`, uuidText),
  sessionStateProblem(r, f),
));

const ZERO_KEYS = ['receiptProformaCount', 'receiptProformaAmountMinor', 'discountCount', 'discountAmountMinor', 'receiptDeliveryCount', 'receiptDeliveryAmountMinor'] as const;
const zeroByAbsence = shape(ZERO_KEYS, (r, f) => {
  for (const k of ZERO_KEYS) if (r[k] !== (k.endsWith('Count') ? 0 : '0')) return `${f}.${k} must be ${k.endsWith('Count') ? '0' : "'0'"}`;
  return null;
});
const openOrders = shape(['count', 'openValueMinor', 'takenLegsMinor'], (r, f) =>
  firstProblem(safeInt(r['count'], `${f}.count`, 0), minorText(r['openValueMinor'], `${f}.openValueMinor`), minorText(r['takenLegsMinor'], `${f}.takenLegsMinor`)));

const COMMON_KEYS = ['schemaVersion', 'contentVersion', 'provisional', 'cashRegisterId', 'periodZNumber', 'fromNrExclusive', 'throughNr', 'firstNr',
  'lastNr', 'transDates', 'totals', 'tenders', 'vatRates', 'training', 'voided', 'vatReconciliation', 'sellers', 'empPayments', 'artGroups',
  'openingFloatMinor', 'drawerSessions', 'openCashBoxCount', 'grandTotals', 'grandTotalCheck', 'zeroByAbsence', 'openOrders', 'cashOutsideSessionsMinor'] as const;

function commonProblem(r: Record<string, unknown>): Reason {
  return firstProblem(
    r['schemaVersion'] === 1 ? null : 'schemaVersion must be 1', r['contentVersion'] === 1 ? null : 'contentVersion must be 1',
    r['provisional'] === true ? null : 'provisional must be true', nonEmptyText(r['cashRegisterId'], 'cashRegisterId'),
    safeInt(r['periodZNumber'], 'periodZNumber', 1),
    nullable(r['fromNrExclusive'], 'fromNrExclusive', nrText), nullable(r['throughNr'], 'throughNr', nrText),
    nullable(r['firstNr'], 'firstNr', nrText), nullable(r['lastNr'], 'lastNr', nrText), arrayOf(r['transDates'], 'transDates', dateText),
    arrayOf(r['totals'], 'totals', totalsFig), arrayOf(r['tenders'], 'tenders', tenderFig), arrayOf(r['vatRates'], 'vatRates', vatFig),
    arrayOf(r['training'], 'training', sideBucket), arrayOf(r['voided'], 'voided', sideBucket),
    arrayOf(r['vatReconciliation'], 'vatReconciliation', vatRecon), arrayOf(r['sellers'], 'sellers', seller),
    arrayOf(r['empPayments'], 'empPayments', empPayment), arrayOf(r['artGroups'], 'artGroups', artGroup),
    nullable(r['openingFloatMinor'], 'openingFloatMinor', minorText), arrayOf(r['drawerSessions'], 'drawerSessions', session),
    safeInt(r['openCashBoxCount'], 'openCashBoxCount', 0), arrayOf(r['grandTotals'], 'grandTotals', grandTotals),
    arrayOf(r['grandTotalCheck'], 'grandTotalCheck', grandCheck), zeroByAbsence(r['zeroByAbsence'], 'zeroByAbsence'),
    openOrders(r['openOrders'], 'openOrders'), signedMinorText(r['cashOutsideSessionsMinor'], 'cashOutsideSessionsMinor'),
  );
}

export function zReportV1Problem(v: unknown): Reason {
  const { r, bad } = exactRecord(v, 'report.z_generated', [...COMMON_KEYS, 'zNumber']);
  if (r === undefined) return bad ?? 'report.z_generated is malformed';
  return firstProblem(commonProblem(r), safeInt(r['zNumber'], 'zNumber', 1), r['zNumber'] === r['periodZNumber'] ? null : 'zNumber must equal periodZNumber');
}
export function xReportV1Problem(v: unknown): Reason {
  const { r, bad } = exactRecord(v, 'report.x_generated', [...COMMON_KEYS, 'xNumber', 'drawerSessionId']);
  if (r === undefined) return bad ?? 'report.x_generated is malformed';
  return firstProblem(commonProblem(r), safeInt(r['xNumber'], 'xNumber', 1), nullable(r['drawerSessionId'], 'drawerSessionId', uuidText));
}

export const isZReportV1 = (v: unknown): v is ZReportV1 => zReportV1Problem(v) === null;
export const isXReportV1 = (v: unknown): v is XReportV1 => xReportV1Problem(v) === null;
export const assertZReportV1 = (v: unknown): ZReportV1 => assertNoProblem<ZReportV1>(v, zReportV1Problem(v), 'report.z_generated v1');
export const assertXReportV1 = (v: unknown): XReportV1 => assertNoProblem<XReportV1>(v, xReportV1Problem(v), 'report.x_generated v1');
