/**
 * Tendering by legs — item 6. U-T0 freezes the PURE part's signature (PLAN §4); U-T4a implements it.
 * Pure: no `node:`, no DB, so the till's in-browser fake can bundle it (R-9).
 */
import type { MinorUnits } from '../contract/types';

/**
 * AC-15: split `dueMinor` into `ways` shares that sum exactly to it. The first `due % ways` shares get
 * one øre more — deterministic, so a replay or a retry computes the same split. Throws when
 * `ways` is outside [SPLIT_WAYS_MIN, SPLIT_WAYS_MAX] or `dueMinor` is negative (the core's money rule).
 * Implemented by U-T4a; the stub throws until then.
 */
export function evenShares(_dueMinor: MinorUnits, _ways: number): readonly MinorUnits[] {
  throw new Error('tendering: evenShares is not implemented before U-T4a (PLAN §4 U-T0 contract stub)');
}
