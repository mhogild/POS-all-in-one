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
  | 'invalid-date-range';

export class ZReportError extends Error {
  constructor(
    readonly code: ZReportErrorCode,
    detail: string,
  ) {
    super(`z-report: ${detail} [${code}]`);
    this.name = 'ZReportError';
  }
}
