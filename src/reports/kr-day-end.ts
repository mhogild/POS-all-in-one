/**
 * The KR instrument for item 7 — build unit U-D9 (SPEC §2.1 KR2.1, KR2.2(a); D-719/D-720, D-764/P-5, D-625, D-671).
 *
 * PURE LEAF: reads only, via {@link loadDayEndEvents}; no writes, no locks. All money is `bigint` minor units,
 * summed with absolute values where the SPEC says Σ|…|.
 *
 *  - **KR2.1** — count of `report.x_generated` / `report.z_generated` for the register, plus AC-Z.40's contiguity
 *    check (the `verifyZSequence` findings).
 *  - **KR2.2(a)** — `unexplainedVarianceMinor` = Σ|varianceMinor| over `drawer.closed` where `varianceMinor ≠ 0`
 *    and `reasonCode = 'UNKNOWN'`; reported beside it: the all-closes variance, the first-count variance and the
 *    number of closes whose confirmed count differs from the first, the closes with a non-empty
 *    `xReportsInSession[]`, Σ|`floatDeviationMinor|` over sessions with a configured standard float, the latest
 *    Z's `cashOutsideSessionsMinor` (must be 0), and the cash legs taken while no drawer session was open
 *    (D-764/P-5, qualified by D-759: per session, `carriedInCashLegs[]` minus the previous close's
 *    `heldCashLegs[]` by `legEventId`, summed; a leg taken AND finalised outside every session is already in
 *    `cashOutsideSessionsMinor` and is not added again).
 */
import type { Db } from '../db/port';
import { drawerClosedV1Problem, drawerOpenedV1Problem } from '../drawer/payload-checks';
import type { DrawerClosedV1, DrawerOpenedV1, RegisterQuery } from '../drawer/types';
import { zReportV1Problem } from './period-payload-checks';
import type { ZReportV1 } from './period-types';
import { loadDayEndEvents, verifyZSequence, type ZSequenceFinding } from './verify-z';

export interface Kr21 {
  readonly xCount: number;
  readonly zCount: number;
  /** AC-Z.40's Z-number contiguity check, as findings. */
  readonly zFindings: readonly ZSequenceFinding[];
}
export interface Kr22a {
  /** The must-be-0 figure: Σ|varianceMinor| over closes with variance ≠ 0 and reasonCode 'UNKNOWN' (D-625). */
  readonly unexplainedVarianceMinor: bigint;
  /** Σ|varianceMinor| over ALL closes (explained + unexplained). */
  readonly allClosesVarianceMinor: bigint;
  /** Σ|countAttempts[0].varianceMinor| over all closes (D-671). */
  readonly firstCountVarianceMinor: bigint;
  /** Closes whose confirmed (last) count differs from the first attempt (D-671, AC-Z.28). */
  readonly closesWhereConfirmedDiffersFromFirst: number;
  /** Closes with a non-empty `xReportsInSession[]` (D-719/D-720). */
  readonly closesWithXReports: number;
  /** Σ|floatDeviationMinor| over drawer sessions with a configured standard float (D-719/D-720, AC-Z.20). */
  readonly sumAbsFloatDeviationMinor: bigint;
  /** The latest Z's `cashOutsideSessionsMinor` (AC-Z.33; must be 0), 0n before the first Z. */
  readonly cashOutsideSessionsMinor: bigint;
  /** Σ cash legs taken while no drawer session was open (D-764/P-5, qualified by D-759). */
  readonly cashLegsTakenOutsideSessionsMinor: bigint;
}
export interface KrDayEnd { readonly kr21: Kr21; readonly kr22a: Kr22a }

const abs = (v: bigint): bigint => (v < 0n ? -v : v);

export async function krDayEnd(db: Db, q: RegisterQuery): Promise<KrDayEnd> {
  const rows = await loadDayEndEvents(db, q);
  const opens: { p: DrawerOpenedV1 }[] = [];
  const closes: { p: DrawerClosedV1 }[] = [];
  const zs: { p: ZReportV1 }[] = [];
  let xCount = 0;
  for (const r of rows) {
    if (r.type === 'report.x_generated') { xCount += 1; continue; }
    if (r.type === 'drawer.opened') {
      if (drawerOpenedV1Problem(r.payload) !== null) continue;
      opens.push({ p: r.payload as DrawerOpenedV1 });
    } else if (r.type === 'drawer.closed') {
      if (drawerClosedV1Problem(r.payload) !== null) continue;
      closes.push({ p: r.payload as DrawerClosedV1 });
    } else {
      if (zReportV1Problem(r.payload) !== null) continue;
      zs.push({ p: r.payload as ZReportV1 });
    }
  }
  let unexplained = 0n; let allCloses = 0n; let firstCount = 0n; let confirmedDiffers = 0; let withX = 0;
  for (const { p } of closes) {
    const variance = BigInt(p.varianceMinor);
    allCloses += abs(variance);
    if (variance !== 0n && p.reasonCode === 'UNKNOWN') unexplained += abs(variance);
    const attempts = p.countAttempts;
    if (attempts.length > 0) {
      firstCount += abs(BigInt(attempts[0]!.varianceMinor));
      const first = attempts[0]!; const last = attempts[attempts.length - 1]!;
      if (last.countedMinor !== first.countedMinor) confirmedDiffers += 1;
    }
    if (p.xReportsInSession.length > 0) withX += 1;
  }
  opens.sort((a, b) => a.p.sessionSeq - b.p.sessionSeq);
  let floatDev = 0n;
  for (const { p } of opens) if (p.standardFloatMinor !== null && p.floatDeviationMinor !== null) floatDev += abs(BigInt(p.floatDeviationMinor));
  // cash legs taken outside every session: per open, carriedIn minus the previous close's held legs, by legEventId (D-759)
  const closeBySession = new Map(closes.map((c) => [c.p.sessionId, c.p]));
  let outside = 0n;
  opens.forEach(({ p }, i) => {
    const prevClose = i > 0 ? closeBySession.get(opens[i - 1]!.p.sessionId) : undefined;
    const held = new Set((prevClose?.heldCashLegs ?? []).map((l) => l.legEventId));
    for (const leg of p.carriedInCashLegs) if (!held.has(leg.legEventId)) outside += BigInt(leg.amountMinor);
  });
  const latestZ = zs.length === 0 ? null : zs.sort((a, b) => a.p.zNumber - b.p.zNumber)[zs.length - 1]!.p;
  return {
    kr21: { xCount, zCount: zs.length, zFindings: await verifyZSequence(db, q) },
    kr22a: {
      unexplainedVarianceMinor: unexplained, allClosesVarianceMinor: allCloses, firstCountVarianceMinor: firstCount,
      closesWhereConfirmedDiffersFromFirst: confirmedDiffers, closesWithXReports: withX, sumAbsFloatDeviationMinor: floatDev,
      cashOutsideSessionsMinor: latestZ === null ? 0n : BigInt(latestZ.cashOutsideSessionsMinor),
      cashLegsTakenOutsideSessionsMinor: outside,
    },
  };
}
