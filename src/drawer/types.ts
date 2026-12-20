/**
 * Day-end drawer types — item 7, build unit U-D0. FROZEN (PLAN `plan/day-end` @ 26c52f9, §3).
 *
 * Types, constants and the event-type NAMES only. The two names are NOT in `EVENT_TYPES` and not in the
 * `journal_event` CHECK: that is U-D1 with migration `0012`. Pure: no node, no I/O.
 * Contract text: `docs/CONTRACT.md` §7.17 "Day-end events" (added in 1.25.0).
 * No SAF-T `1xxxx` code appears in `src/drawer/**` or `src/reports/**` (AC-Z.44): lane saft assigns them.
 */
import type { MinorUnits, NrText } from '../contract/types';
import type { Db, DbDriver } from '../db/port';
import type { OperatorContext, OperatorSessionRegistry } from '../staff/session';

export type MinorText = string;          // canonical base-10, >= 0
export type SignedMinorText = string;    // canonical base-10, optional leading '-', never '-0'
// `NrText` moved to `src/contract/types` (B-U-D2 N-1): the journal imports it from there, not from this
// module. Re-exported so existing `../drawer/types` importers keep working.
export type { NrText };

export const DRAWER_EVENT_TYPES = ['drawer.opened', 'drawer.closed', 'drawer.state_corrected'] as const; // U-D14 adds the corrective event (1.34.0, migration 0013)
export type DrawerEventType = (typeof DRAWER_EVENT_TYPES)[number];
export const DAY_END_PAYLOAD_SCHEMA_VERSION = 1;
export const VARIANCE_REASON_CODES = ['COUNT_ERROR', 'CHANGE_GIVEN', 'TENDER_MISKEYED', 'PETTY_CASH', 'OTHER', 'UNKNOWN'] as const;
export type VarianceReasonCode = (typeof VARIANCE_REASON_CODES)[number];
export const DKK_DENOMINATIONS_MINOR = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000] as const;
export const CASH_UNIT_MINOR = 50n;      // S5-35 default
export const MAX_COUNT_ATTEMPTS = 20;

export interface DenominationCount { readonly denominationMinor: number; readonly count: number }
export interface CashLegRef { readonly legEventId: string; readonly saleEventId: string; readonly amountMinor: MinorText } // D-672, P-1

export interface DrawerOpenedV1 {
  readonly schemaVersion: 1;
  readonly sessionId: string;
  readonly sessionSeq: number;                // 1-based per register, assigned under the lock (D-659)
  readonly periodZNumber: number;             // last zNumber + 1 at the open (D-659)
  readonly cashRegisterId: string;
  readonly floatMinor: MinorText;
  readonly denominations: readonly DenominationCount[] | null;
  readonly openedAfterNr: NrText | null;      // register's highest nr under the lock
  readonly carriedInCashLegs: readonly CashLegRef[];    // cash legs on orders open at the open (D-731)
  readonly standardFloatMinor: MinorText | null;        // host option; null = not configured (D-658)
  readonly floatDeviationMinor: SignedMinorText | null; // floatMinor - standardFloatMinor, null when not configured
}

export interface CountAttemptV1 {
  readonly countedMinor: MinorText;
  readonly denominations: readonly DenominationCount[] | null;
  readonly expectedMinor: SignedMinorText;      // signed (D-879/F-2): a journal-derived figure can be negative after refunds
  readonly varianceMinor: SignedMinorText;
  readonly throughNr: NrText | null;          // the snapshot the expected figure was computed at (D-657)
  readonly submittedBy: string;               // employee_id of the submitting operator (D-750, P-11)
}

/** U-D14 (1.34.0 at merge, migration `0013`): the manager-attributed corrective event. Append-only evidence that the pre-correction journal is waived; declares intent, never figures. */
export interface DrawerStateCorrectedV1 {
  readonly schemaVersion: 1;
  readonly cashRegisterId: string;
  readonly reasonCode: VarianceReasonCode;   // closed list, required — no free text (D-626 pattern)
}

export interface DrawerClosedV1 {
  readonly schemaVersion: 1;
  readonly sessionId: string;
  readonly cashRegisterId: string;
  readonly floatMinor: MinorText;             // = the open's
  readonly countedMinor: MinorText;
  readonly denominations: readonly DenominationCount[] | null;
  readonly expectedMinor: SignedMinorText;      // signed (D-879/F-2)
  readonly varianceMinor: SignedMinorText;
  readonly reasonCode: VarianceReasonCode | null;
  readonly closedThroughNr: NrText | null;
  /** length >= 1, NO upper bound in the type or the strict check: > 20 via the stale exit (D-748). Submission order; last = confirmed (D-671). */
  readonly countAttempts: readonly CountAttemptV1[];
  readonly heldCashLegs: readonly CashLegRef[];       // cash legs on orders still open at the close (D-731)
  readonly xReportsInSession: readonly string[];      // report.x_generated with drawerSessionId = sessionId, by xNumber (D-719, P-2)
}

/** Identical to item 6's `RegisterQuery` (`src/checkout/orders.ts`, its U-T0). */
export interface RegisterQuery { readonly companyId: string; readonly cashRegisterId: string }

/** The consumer view item 7 reads. Item 6's `OpenOrdersRead` (its U-T0) is structurally assignable to it (D-655). */
export interface OpenOrdersView {
  readonly count: number;
  readonly openValueMinor: bigint;
  readonly takenLegsMinor: bigint;
  readonly latestStartedOrderId: string | null;
  readonly orders: readonly {
    readonly orderId: string;
    readonly active: boolean;
    readonly legs: readonly { readonly legEventId: string; readonly saleEventId: string; readonly paymentType: string; readonly amountMinor: bigint }[];
  }[];
}
export type OpenOrdersReader = (db: Db, q: RegisterQuery) => Promise<OpenOrdersView>;
/** NOT re-entrant: never call another service's method inside it (D-757). */
export type SerialRunner = <T>(fn: () => Promise<T>) => Promise<T>;

export type DrawerErrorCode =
  | 'invalid-input' | 'drawer-already-open' | 'drawer-not-open' | 'not-a-cash-amount'
  | 'invalid-denomination' | 'denomination-sum-mismatch' | 'count-required' | 'count-attempts-exhausted' | 'count-stale'
  | 'reason-required' | 'reason-not-applicable' | 'drawer-state-inconsistent'
  | 'not-inconsistent'   // U-D14: recoverState on a readable state is refused, never guessed
  | 'not-a-manager';     // U-D14: recoverState asserts the operator's role in the service too (the route checks first)

export interface DrawerDeps {
  /** The till's OWN register (boot context), never the operator's (D-749). */
  readonly companyId: string;
  readonly cashRegisterId: string;
  readonly db: DbDriver;
  readonly sessions: OperatorSessionRegistry;
  readonly locationId: string;
  readonly clock: () => Date;
  readonly newId?: () => string;
  /** Host option, machine-only (AC-Z.54, D-709): a multiple of 50 øre, validated at construction. No route, IPC or UI sets it. */
  readonly standardFloatMinor: MinorUnits | null;
  readonly openOrders?: OpenOrdersReader;      // default listOpenOrders (interim)
  readonly serial?: SerialRunner;              // shared with the checkout service at till boot (D-699)
}

/** In-process only. The till route returns `{ open }` alone (AC-Z.54, P-12, D-755) — types only here, no route. */
export interface DrawerStateView {
  readonly open: boolean;
  readonly sessionId: string | null;
  readonly sessionSeq: number | null;
  readonly openedBy: string | null;
  readonly floatMinor: MinorUnits | null;      // NEVER an expected figure (AC-Z.24)
}
/** The only body `GET /api/drawer` may return (D-755). Declared so the later route unit has one type to transcribe. */
export interface DrawerStateRouteBody { readonly open: boolean }

export interface DrawerService {
  state(operator: OperatorContext): Promise<DrawerStateView>;
  openDrawer(operator: OperatorContext, input: { floatMinor: MinorUnits; denominations?: readonly DenominationCount[] }):
    Promise<{ eventId: string; payload: DrawerOpenedV1 }>;
  submitCount(operator: OperatorContext, input: { countedMinor: MinorUnits; denominations?: readonly DenominationCount[] }):
    Promise<{ expectedMinor: MinorUnits; varianceMinor: bigint; attempt: number }>;
  /** Input object is strict; 7-B = B/C adds a `grant` key here (GB seam, SPEC §6.7). */
  confirmClose(operator: OperatorContext, input: { reasonCode?: VarianceReasonCode }):
    Promise<{ eventId: string; payload: DrawerClosedV1 }>;
  /**
   * U-D14 (D-1128 YES, D-1132): the ONLY recovery from `drawer-state-inconsistent`. Managers only (asserted here
   * and at the route); refused `not-inconsistent` when the state currently reads — reachable only from the wedged
   * state. Appends ONE `drawer.state_corrected` event attributed to the operator; never updates or deletes anything
   * (append-only, D-852). After it, `state` reads again and the next open continues above `maxSessionSeq`.
   */
  recoverState(operator: OperatorContext, input: { reasonCode: VarianceReasonCode }):
    Promise<{ eventId: string; payload: DrawerStateCorrectedV1 }>;
}

/** Read-only, for the checkout gate (U-D8). Derived from the journal; no table (AC-Z.22). */
export type IsDrawerSessionOpen = (db: Db, q: RegisterQuery) => Promise<boolean>;
