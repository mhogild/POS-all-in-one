/**
 * X/Z period report payload v1 types — item 7, build unit U-D0. FROZEN (PLAN §3). Pure: types only.
 * Money is canonical base-10 TEXT of minor units on the wire (`Wire<T>` turns every `bigint` into `string`).
 */
import type { MinorText, NrText, SignedMinorText, VarianceReasonCode } from '../drawer/types';
import type { ZSideBucket, ZTender, ZTotals, ZVatRate } from './z-report';

export type Wire<T> = T extends bigint ? string : T extends readonly (infer U)[] ? readonly Wire<U>[]
  : T extends object ? { readonly [K in keyof T]: Wire<T[K]> } : T;

export interface SellerFigureV1 { readonly empId: string; readonly currency: string; readonly count: number; readonly netInclMinor: SignedMinorText }
export interface EmpPaymentFigureV1 { readonly empId: string; readonly paymentType: string; readonly currency: string; readonly count: number; readonly netAmountMinor: SignedMinorText }
/** Canonical signed decimal, at most 6 fraction digits, no trailing fraction zeros, never `-0` (D-873; the XSD's `Amount6decimals` scale). */
export type SignedDecimalText = string;
/** D-873 (CONTRACT "Changed in 1.29.0"; the PLAN's 1.28.0 was a placeholder): `quantity` and `saleCount` sit beside `lineCount`, which stays. */
export interface ArtGroupFigureV1 {
  readonly artGroupId: string | null; readonly currency: string; readonly lineCount: number; readonly netInclMinor: SignedMinorText;
  readonly quantity: SignedDecimalText; readonly saleCount: number;
}
export interface VatReconciliationV1 { readonly currency: string; readonly diffExclMinor: SignedMinorText; readonly diffInclMinor: SignedMinorText }
export interface GrandTotalFiguresV1 { readonly salesInclMinor: MinorText; readonly returnsInclMinor: MinorText; readonly netInclMinor: SignedMinorText }
export interface GrandTotalsV1 extends GrandTotalFiguresV1 { readonly currency: string }
export interface GrandTotalCheckV1 { readonly currency: string; readonly ok: boolean; readonly journal: GrandTotalFiguresV1; readonly carried: GrandTotalFiguresV1 }

export interface DrawerSessionSummaryV1 {
  readonly sessionId: string; readonly sessionSeq: number; readonly openEventId: string; readonly closeEventId: string | null;
  readonly openedBy: string; readonly closedBy: string | null;
  readonly floatMinor: MinorText; readonly standardFloatMinor: MinorText | null; readonly floatDeviationMinor: SignedMinorText | null;
  readonly countedMinor: MinorText | null; readonly expectedMinor: SignedMinorText | null; readonly varianceMinor: SignedMinorText | null;
  readonly reasonCode: VarianceReasonCode | null; readonly countAttemptCount: number;
  readonly firstCountVarianceMinor: SignedMinorText | null;
  readonly xReportsInSession: readonly string[];   // [] while still open (D-719)
}

/** An X carries no `expectedMinor` for an open session (TM-F8, D-707): only a confirmed close's figures appear (P-12). */
export interface ReportPayloadCommonV1 {
  readonly schemaVersion: 1; readonly contentVersion: 1; readonly provisional: true;
  readonly cashRegisterId: string; readonly periodZNumber: number;
  readonly fromNrExclusive: NrText | null; readonly throughNr: NrText | null;
  readonly firstNr: NrText | null; readonly lastNr: NrText | null; readonly transDates: readonly string[];
  readonly totals: Wire<readonly ZTotals[]>; readonly tenders: Wire<readonly ZTender[]>; readonly vatRates: Wire<readonly ZVatRate[]>;
  readonly training: Wire<readonly ZSideBucket[]>; readonly voided: Wire<readonly ZSideBucket[]>;
  readonly vatReconciliation: readonly VatReconciliationV1[];
  readonly sellers: readonly SellerFigureV1[]; readonly empPayments: readonly EmpPaymentFigureV1[]; readonly artGroups: readonly ArtGroupFigureV1[];
  readonly openingFloatMinor: MinorText | null; readonly drawerSessions: readonly DrawerSessionSummaryV1[];
  readonly openCashBoxCount: number;
  readonly grandTotals: readonly GrandTotalsV1[]; readonly grandTotalCheck: readonly GrandTotalCheckV1[];
  readonly zeroByAbsence: { readonly receiptProformaCount: 0; readonly receiptProformaAmountMinor: '0'; readonly discountCount: 0;
    readonly discountAmountMinor: '0'; readonly receiptDeliveryCount: 0; readonly receiptDeliveryAmountMinor: '0' };
  readonly openOrders: { readonly count: number; readonly openValueMinor: MinorText; readonly takenLegsMinor: MinorText }; // a Z lists the parked orders it rolls forward (AC-Z.46-V2)
  readonly cashOutsideSessionsMinor: SignedMinorText;
}
export interface ZReportV1 extends ReportPayloadCommonV1 { readonly zNumber: number }   // zNumber === periodZNumber
export interface XReportV1 extends ReportPayloadCommonV1 { readonly xNumber: number; readonly drawerSessionId: string | null }
