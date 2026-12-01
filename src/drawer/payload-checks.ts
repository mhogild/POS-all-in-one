/**
 * Strict v1 checks for `drawer.opened` / `drawer.closed` payloads — U-D0 (AC-Z.43). Pure.
 *
 * A missing key, an unknown key, a JSON number where text is required, or a broken cross-field rule is refused.
 * `DrawerClosedV1.countAttempts` needs >= 1 element and has NO upper bound (D-748: more than 20 is lawful via the
 * stale exit). The behavioural rules (50-øre multiples, the sum check, the expected figure) are U-D4/U-D5's.
 */
import {
  arrayOf, assertNoProblem, exactRecord, firstProblem, minorText, nonEmptyText, nrText, nullable, safeInt,
  signedMinorText, uuidText, type Reason,
} from '../reports/strict-payload';
import {
  DKK_DENOMINATIONS_MINOR, VARIANCE_REASON_CODES,
  type CashLegRef, type CountAttemptV1, type DenominationCount, type DrawerClosedV1, type DrawerOpenedV1, type DrawerStateCorrectedV1,
} from './types';

const DENOM_KEYS = ['denominationMinor', 'count'] as const;
function denominationProblem(v: unknown, f: string): Reason {
  const { r, bad } = exactRecord(v, f, DENOM_KEYS);
  if (r === undefined) return bad ?? `${f} is malformed`;
  const d = r['denominationMinor'];
  if (typeof d !== 'number' || !(DKK_DENOMINATIONS_MINOR as readonly number[]).includes(d)) {
    return `${f}.denominationMinor must be one of the DKK denominations`;
  }
  return safeInt(r['count'], `${f}.count`, 0);
}
/** Each denomination at most once; the array itself may be empty only as `[]` (a count of nothing), never null here. */
function denominationsProblem(v: unknown, f: string): Reason {
  const bad = arrayOf(v, f, denominationProblem);
  if (bad !== null) return bad;
  const seen = new Set<number>();
  for (const d of v as DenominationCount[]) {
    if (seen.has(d.denominationMinor)) return `${f} repeats denomination ${d.denominationMinor}`;
    seen.add(d.denominationMinor);
  }
  return null;
}
const denominationsOrNull = (v: unknown, f: string): Reason => nullable(v, f, denominationsProblem);

const LEG_KEYS = ['legEventId', 'saleEventId', 'amountMinor'] as const;
export function cashLegProblem(v: unknown, f: string): Reason {
  const { r, bad } = exactRecord(v, f, LEG_KEYS);
  if (r === undefined) return bad ?? `${f} is malformed`;
  return firstProblem(uuidText(r['legEventId'], `${f}.legEventId`), uuidText(r['saleEventId'], `${f}.saleEventId`),
    minorText(r['amountMinor'], `${f}.amountMinor`));
}
/** A leg appears at most once by `legEventId` (C* is a set over leg ids). */
export function cashLegsProblem(v: unknown, f: string): Reason {
  const bad = arrayOf(v, f, cashLegProblem);
  if (bad !== null) return bad;
  const seen = new Set<string>();
  for (const l of v as CashLegRef[]) {
    if (seen.has(l.legEventId)) return `${f} repeats leg ${l.legEventId}`;
    seen.add(l.legEventId);
  }
  return null;
}

const varianceIs = (counted: string, expected: string, variance: string): boolean => BigInt(counted) - BigInt(expected) === BigInt(variance);

const OPENED_KEYS = ['schemaVersion', 'sessionId', 'sessionSeq', 'periodZNumber', 'cashRegisterId', 'floatMinor', 'denominations',
  'openedAfterNr', 'carriedInCashLegs', 'standardFloatMinor', 'floatDeviationMinor'] as const;

export function drawerOpenedV1Problem(v: unknown): Reason {
  const { r, bad } = exactRecord(v, 'drawer.opened', OPENED_KEYS);
  if (r === undefined) return bad ?? 'drawer.opened is malformed';
  const p = firstProblem(
    r['schemaVersion'] === 1 ? null : 'schemaVersion must be 1',
    uuidText(r['sessionId'], 'sessionId'), safeInt(r['sessionSeq'], 'sessionSeq', 1), safeInt(r['periodZNumber'], 'periodZNumber', 1),
    nonEmptyText(r['cashRegisterId'], 'cashRegisterId'), minorText(r['floatMinor'], 'floatMinor'),
    denominationsOrNull(r['denominations'], 'denominations'), nullable(r['openedAfterNr'], 'openedAfterNr', nrText),
    cashLegsProblem(r['carriedInCashLegs'], 'carriedInCashLegs'),
    nullable(r['standardFloatMinor'], 'standardFloatMinor', minorText), nullable(r['floatDeviationMinor'], 'floatDeviationMinor', signedMinorText),
  );
  if (p !== null) return p;
  const std = r['standardFloatMinor'];
  const dev = r['floatDeviationMinor'];
  if ((std === null) !== (dev === null)) return 'standardFloatMinor and floatDeviationMinor are both null or both set';
  if (std !== null && dev !== null && BigInt(r['floatMinor'] as string) - BigInt(std as string) !== BigInt(dev as string)) {
    return 'floatDeviationMinor must equal floatMinor - standardFloatMinor';
  }
  return null;
}

const ATTEMPT_KEYS = ['countedMinor', 'denominations', 'expectedMinor', 'varianceMinor', 'throughNr', 'submittedBy'] as const;
function attemptProblem(v: unknown, f: string): Reason {
  const { r, bad } = exactRecord(v, f, ATTEMPT_KEYS);
  if (r === undefined) return bad ?? `${f} is malformed`;
  const p = firstProblem(
    minorText(r['countedMinor'], `${f}.countedMinor`), denominationsOrNull(r['denominations'], `${f}.denominations`),
    signedMinorText(r['expectedMinor'], `${f}.expectedMinor`), signedMinorText(r['varianceMinor'], `${f}.varianceMinor`),
    nullable(r['throughNr'], `${f}.throughNr`, nrText), nonEmptyText(r['submittedBy'], `${f}.submittedBy`),
  );
  if (p !== null) return p;
  return varianceIs(r['countedMinor'] as string, r['expectedMinor'] as string, r['varianceMinor'] as string)
    ? null : `${f}.varianceMinor must equal countedMinor - expectedMinor`;
}

const CLOSED_KEYS = ['schemaVersion', 'sessionId', 'cashRegisterId', 'floatMinor', 'countedMinor', 'denominations', 'expectedMinor',
  'varianceMinor', 'reasonCode', 'closedThroughNr', 'countAttempts', 'heldCashLegs', 'xReportsInSession'] as const;

export function drawerClosedV1Problem(v: unknown): Reason {
  const { r, bad } = exactRecord(v, 'drawer.closed', CLOSED_KEYS);
  if (r === undefined) return bad ?? 'drawer.closed is malformed';
  const p = firstProblem(
    r['schemaVersion'] === 1 ? null : 'schemaVersion must be 1',
    uuidText(r['sessionId'], 'sessionId'), nonEmptyText(r['cashRegisterId'], 'cashRegisterId'), minorText(r['floatMinor'], 'floatMinor'),
    minorText(r['countedMinor'], 'countedMinor'), denominationsOrNull(r['denominations'], 'denominations'),
    signedMinorText(r['expectedMinor'], 'expectedMinor'), signedMinorText(r['varianceMinor'], 'varianceMinor'),
    r['reasonCode'] === null || (VARIANCE_REASON_CODES as readonly unknown[]).includes(r['reasonCode']) ? null : 'reasonCode must be null or a closed-list code',
    nullable(r['closedThroughNr'], 'closedThroughNr', nrText),
    arrayOf(r['countAttempts'], 'countAttempts', attemptProblem, 1),         // >= 1, no upper bound (D-748)
    cashLegsProblem(r['heldCashLegs'], 'heldCashLegs'),
    arrayOf(r['xReportsInSession'], 'xReportsInSession', uuidText),
  );
  if (p !== null) return p;
  if (!varianceIs(r['countedMinor'] as string, r['expectedMinor'] as string, r['varianceMinor'] as string)) {
    return 'varianceMinor must equal countedMinor - expectedMinor';
  }
  const attempts = r['countAttempts'] as CountAttemptV1[];
  const last = attempts[attempts.length - 1] as CountAttemptV1;
  if (last.countedMinor !== r['countedMinor'] || last.expectedMinor !== r['expectedMinor'] || last.varianceMinor !== r['varianceMinor']) {
    return 'the last countAttempt must be the confirmed count (D-671)';
  }
  if ((r['varianceMinor'] === '0') !== (r['reasonCode'] === null)) {
    return 'reasonCode is null exactly when varianceMinor is 0 (AC-Z.27)';
  }
  if (new Set(r['xReportsInSession'] as string[]).size !== (r['xReportsInSession'] as string[]).length) return 'xReportsInSession repeats an id';
  return null;
}

const CORRECTED_KEYS = ['schemaVersion', 'cashRegisterId', 'reasonCode'] as const;

/** U-D14: `drawer.state_corrected` v1 — intent only: the register, and a closed-list reason. No figures, no free text. */
export function drawerStateCorrectedV1Problem(v: unknown): Reason {
  const { r, bad } = exactRecord(v, 'drawer.state_corrected', CORRECTED_KEYS);
  if (r === undefined) return bad ?? 'drawer.state_corrected is malformed';
  return firstProblem(
    r['schemaVersion'] === 1 ? null : 'schemaVersion must be 1',
    nonEmptyText(r['cashRegisterId'], 'cashRegisterId'),
    (VARIANCE_REASON_CODES as readonly unknown[]).includes(r['reasonCode']) ? null : 'reasonCode must be a closed-list code',
  );
}

export const isDrawerOpenedV1 = (v: unknown): v is DrawerOpenedV1 => drawerOpenedV1Problem(v) === null;
export const isDrawerClosedV1 = (v: unknown): v is DrawerClosedV1 => drawerClosedV1Problem(v) === null;
export const assertDrawerOpenedV1 = (v: unknown): DrawerOpenedV1 => assertNoProblem<DrawerOpenedV1>(v, drawerOpenedV1Problem(v), 'drawer.opened v1');
export const assertDrawerClosedV1 = (v: unknown): DrawerClosedV1 => assertNoProblem<DrawerClosedV1>(v, drawerClosedV1Problem(v), 'drawer.closed v1');
export const isDrawerStateCorrectedV1 = (v: unknown): v is DrawerStateCorrectedV1 => drawerStateCorrectedV1Problem(v) === null;
export const assertDrawerStateCorrectedV1 = (v: unknown): DrawerStateCorrectedV1 => assertNoProblem<DrawerStateCorrectedV1>(v, drawerStateCorrectedV1Problem(v), 'drawer.state_corrected v1');
