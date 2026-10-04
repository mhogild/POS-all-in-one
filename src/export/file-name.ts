/**
 * `saftFileName` — PLAN §4.4, §U-2e. Implemented by U-2e.
 *
 * `SAF-T Cash Register_<cvr>_<YYYYMMDDhhmmss>_1_1.xml`, the timestamp in Copenhagen time,
 * DST-adjusted (technical description v1.5.3 §1.5 and §2.2).
 *
 * The rule enforced here is the one Skattestyrelsen's v1.0.9 naming check applies
 * (`modules/validate_naming.py`, RESEARCH §1): the stem is split on `_` and the first part must
 * be exactly `SAF-T Cash Register`; the CVR must be exactly 8 digits; the timestamp's year must lie in
 * [1970, 2050). The file is always `_1_1` — v2.0 O-4 allows a single file only (D-198). A name
 * v1.0.9 would reject is refused here rather than produced.
 *
 * The rendering reuses `copenhagenRendering` (the same ICU path that renders the SIGNED
 * `transDate`/`transTime`), so the file name and the journal cannot disagree about local time,
 * and the result does not depend on `process.env.TZ`.
 */
import { copenhagenRendering } from '../core/finalise';

const PREFIX = 'SAF-T Cash Register';
/** v2.0 O-4 (D-198): one file per export. */
const FILE_NUMBER = '1_1';

export function saftFileName(cvr: string, createdAt: Date): string {
  if (!/^\d{8}$/.test(cvr)) {
    throw new RangeError(
      `saftFileName: CVR ${JSON.stringify(cvr)} is not exactly 8 digits; v1.0.9's naming check rejects it.`,
    );
  }
  const { transDate, transTime } = copenhagenRendering(createdAt);
  const year = Number(transDate.slice(0, 4));
  if (year < 1970 || year >= 2050) {
    throw new RangeError(
      `saftFileName: year ${year} is outside [1970, 2050), which v1.0.9's naming check rejects.`,
    );
  }
  const stamp = `${transDate.replaceAll('-', '')}${transTime.replaceAll(':', '')}`;
  return `${PREFIX}_${cvr}_${stamp}_${FILE_NUMBER}.xml`;
}
