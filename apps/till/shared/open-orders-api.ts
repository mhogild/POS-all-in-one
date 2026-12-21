/**
 * The open-orders wire contract — item 6 U-T0 (PLAN §4). TYPES ONLY: a separate interface, NOT `TillApi`
 * additions (U-A7b owns `api.ts` first, PLAN-AUTH-UNITS:401; D-712). Since U-T9 `createHttpTillApi`
 * returns `TillApi & OpenOrdersApi`; the web UI renders open-order controls only when
 * the api object implements `OpenOrdersApi` (M-7, D-715). U-T10a's in-browser fake implements it too.
 *
 * JSON-safe like `api.ts`: money is base-10 øre TEXT (`Ore`), `qnt` is "N.000000" text, `startedAt` is ISO.
 * No DTO carries an employee id: `parkedByName` is the display name already shown on tiles (U-A7);
 * attribution comes from the bearer token. A rejected promise carries `ApiErrorDto` — for
 * `AUTHORITY_REQUIRED` the till maps `code` to the SPEC §4.6 'authority-required' code string.
 */
import type { OrderDto, Ore, SaleDto } from './api';

export interface TakenLegDto {
  legId: string;                       // client-minted UUID v7 (D-643)
  paymentType: 'CASH' | 'CARD_MANUAL'; // never CASH_ROUNDING
  amountIncl: Ore;
  orderSeq: number;
}
export interface DeclaredPartDto {
  partKey: string;
  saleEventId: string;
  lines: { orderLineId: string; qnt: string }[];
  dueIncl: Ore;
  legs: TakenLegDto[];
}
export interface PaidPartDto {
  saleEventId: string;
  transactionId: string;
  nr: string;
  totalIncl: Ore;
}
/** `OpenOrderDto extends OrderDto`: label, parked, legs, parts, paid, remainingIncl. */
export interface OpenOrderDto extends OrderDto {
  label: string | null;
  parked: boolean;
  legs: TakenLegDto[];
  parts: DeclaredPartDto[];
  paid: PaidPartDto[];
  remainingIncl: Ore;
}
export interface OpenOrderSummaryDto {
  orderId: string;
  label: string | null;
  parked: boolean;
  active: boolean;
  lineCount: number;
  openTotalIncl: Ore;
  takenIncl: Ore;
  startedAt: string;   // ISO
  parkedByName: string | null;
}
export interface OpenOrdersDto {
  count: number;
  openTotalIncl: Ore;
  takenIncl: Ore;
  latestStartedOrderId: string | null;
  orders: OpenOrderSummaryDto[];
}
export type LegTargetDto =
  | { kind: 'order' }
  | { kind: 'part'; partKey: string; lines: { orderLineId: string; qnt: string }[] };
export interface TakeLegDto {
  orderId: string;     // the order the screen shows (U-T9, D-1420): a late request never pays another customer's order
  legId: string;
  target: LegTargetDto;
  amount: { kind: 'remaining' } | { kind: 'amount'; minor: Ore };
  tender: { method: 'cash'; given?: Ore } | { method: 'card-manual'; confirmation: 'approved' | 'declined' };
}
export type LegOutcomeDto =
  | { status: 'taken'; order: OpenOrderDto }
  | { status: 'finalised'; order: OpenOrderDto; sale: SaleDto }
  | { status: 'declined'; reasonDa: string; order: OpenOrderDto }
  | { status: 'approved-not-recorded'; reason: 'LEG_ALREADY_TAKEN' | 'SALE_SETTLED' | 'ORDER_CHANGED' | 'DRAWER_CLOSED';
      paymentType: 'CASH' | 'CARD_MANUAL'; amountIncl: Ore; reasonDa: string; order: OpenOrderDto };

export interface LineChangeWithApprovalDto {
  /** The line change request - for U-T8c, this carries the change details + manager approval */
  orderLineId: string;
  quantity?: string;
  priceVatId?: string;
  changeKind: 'remove' | 'update';
  managerEmployeeId: string;
  managerPin: string;
}

export interface ClearWithApprovalDto {
  /** U-T8c: clear with approval (variant) */
  managerEmployeeId: string;
  managerPin: string;
}

export interface CloseUnpaidDto {
  /** For U-T8b: close an order with unpaid remainder, manager-gated */
  managerEmployeeId: string;
  managerPin: string;
}

export interface CloseUnpaidOutcomeDto {
  status: 'closed' | 'replayed';
  journalEventId: string;
}

export interface LineChangeWithApprovalOutcomeDto {
  status: 'applied' | 'replayed';
  orderId: string;
  journalEventId: string;
}

export interface OpenOrdersApi {
  openOrders(): Promise<OpenOrdersDto>;
  newOrder(): Promise<OpenOrderDto>;
  park(label?: string): Promise<OpenOrderDto>;
  resume(orderId: string): Promise<OpenOrderDto>;
  takeLeg(req: TakeLegDto): Promise<LegOutcomeDto>;
  /** U-T8c: change a foreign line with manager approval */
  changeLineWithApproval(req: LineChangeWithApprovalDto): Promise<LineChangeWithApprovalOutcomeDto>;
  /** U-T8c: clear with approval (variant) */
  clearWithApproval(req: ClearWithApprovalDto): Promise<LineChangeWithApprovalOutcomeDto>;
  /** U-T8b: close an order with unpaid remainder (stuck-order exit) */
  closeUnpaid(orderId: string, req: CloseUnpaidDto): Promise<CloseUnpaidOutcomeDto>;
}   // a rejected promise carries ApiErrorDto
