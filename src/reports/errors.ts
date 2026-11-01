/**
 * The `src/reports` error class (Z-1, Z-2, Z-3). Its own module so that `./dates` can throw it
 * without importing `./z-report`, which imports `./dates` (P3-5: removes that import cycle).
 * Re-exported unchanged from `./z-report` and `./index`.
 */
export type ZReportErrorCode =
  | 'invalid-business-date'
  | 'invalid-id'
  | 'projection-disagrees-with-journal'
  /** A projection figure is not canonical integer text (a malformed value, not a disagreement). */
  | 'projection-value-malformed'
  /** ZA-5: handed a transaction handle instead of a root driver. */
  | 'needs-a-root-driver'
  /** Z-2 (J-60): a report that is not `provisional: true, contentVersion: 1` is not serialised. */
  | 'unsupported-content-version'
  /** Z-3 (J-61, ZB-1): `fromDate > toDate`, or an inclusive span over `Z_RANGE_MAX_DAYS`. */
  | 'invalid-date-range'
  /** U-D3b: an `nr` bound that is not a consecutive number (`^[1-9][0-9]*$`, at most 36 digits). */
  | 'invalid-nr'
  /** U-D3b (D-787): a period holds a `payment_type` outside the ports' `PAYMENT_TYPE`; refused, never summed as zero. */
  | 'unknown-payment-type'
  /** U-D7a1 (D-851 style: refuse, never flag): the drawer events or the previous Z cannot be a period the rules produce. */
  | 'period-state-inconsistent';

export class ZReportError extends Error {
  constructor(
    readonly code: ZReportErrorCode,
    detail: string,
  ) {
    super(`z-report: ${detail} [${code}]`);
    this.name = 'ZReportError';
  }
}
