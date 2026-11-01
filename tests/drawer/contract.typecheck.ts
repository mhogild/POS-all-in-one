/**
 * Type-level agreement between item 6's `OpenOrdersRead` (its U-T0, `src/checkout/open-orders.ts`) and item 7's
 * `OpenOrdersView`. Item 6's U-T0 is not on `main` yet, so the shape is a LOCAL COPY transcribed from
 * `plan/open-tabs` PLAN §4 (@ 462c846). When item 6 lands, replace the copy with an import. Compiled by `npm run
 * typecheck` (no runtime: the file has no test and exports nothing but a marker).
 */
import type { OpenOrdersReader, OpenOrdersView, RegisterQuery } from '../../src/drawer/types';
import { listOpenOrders } from '../../src/drawer/open-orders-interim';

type EventId = string;
type MinorUnits = bigint;
type LegPaymentType = 'CASH' | 'CARD_MANUAL';
interface TakenLeg {
  readonly legEventId: EventId; readonly legId: string; readonly saleEventId: EventId; readonly paymentType: LegPaymentType;
  readonly amountMinor: MinorUnits; readonly takenBy: string; readonly orderSeq: number;
}
interface OpenOrderSummary {
  readonly orderId: string; readonly label: string | null; readonly parked: boolean; readonly active: boolean;
  readonly lineCount: number; readonly startedAt: Date; readonly parkedBy: string | null;
  readonly openValueMinor: MinorUnits; readonly takenLegsMinor: MinorUnits; readonly legs: readonly TakenLeg[];
}
interface OpenOrdersRead {
  readonly count: number; readonly openValueMinor: MinorUnits; readonly takenLegsMinor: MinorUnits;
  readonly latestStartedOrderId: string | null; readonly orders: readonly OpenOrderSummary[];
}
interface ItemSixRegisterQuery { readonly companyId: string; readonly cashRegisterId: string }

declare const itemSix: OpenOrdersRead;
export const viewFromItemSix: OpenOrdersView = itemSix;                       // D-655: structurally assignable
declare const itemSixReader: (db: import('../../src/db/port').Db, q: ItemSixRegisterQuery) => Promise<OpenOrdersRead>;
export const readerFromItemSix: OpenOrdersReader = itemSixReader;             // a reader of item 6 is a reader item 7 accepts
export const queryAgrees: RegisterQuery = { companyId: 'c', cashRegisterId: 'r' } satisfies ItemSixRegisterQuery;
export const interimIsAReader: OpenOrdersReader = listOpenOrders;             // the interim has the object form (D-655)

// @ts-expect-error a leg must carry its sale id: item 7 needs it for C* (P-1)
export const legWithoutSaleId: OpenOrdersView['orders'][number]['legs'][number] = { legEventId: 'a', paymentType: 'CASH', amountMinor: 1n };
