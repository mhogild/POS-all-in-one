/**
 * The open-orders projection — item 6. U-T0 declares the FROZEN signatures (PLAN §4); U-T2 lands the
 * bodies (promoting S-T1's prototype). Until then every function throws: nothing on `main` calls these
 * yet — item 7 reads through its own interim `src/drawer/open-orders-interim.ts` (D-652), which U-T2
 * replaces.
 *
 * Rules the bodies must follow (U-T2's DoR): apply per order by `orderSeq`, never by `occurred_at` (D-641);
 * a gap or duplicate `orderSeq` raises `OpenOrdersRebuildError`; a v1 `line_added` on an open order raises
 * `V1_LINE_ON_OPEN_ORDER`; settled iff `journal_transaction.id = saleEventId` (F16); the rebuild reads
 * `journal_event`, `journal_transaction` and `employee` only, never the catalogue; read-only.
 */
import type { EventId } from '../contract/types';
import type { Db } from '../db/port';
import type { LegPaymentLink, OpenOrder, OpenOrdersRead, RegisterQuery } from './orders';

const notImplemented = (fn: string): never => {
  throw new Error(`open-orders: ${fn} is not implemented before U-T2 (PLAN §4 U-T0 contract stub)`);
};

export async function rebuildOpenOrders(_db: Db, _q: RegisterQuery): Promise<readonly OpenOrder[]> {
  return notImplemented('rebuildOpenOrders');
}

/** Read-only; writes nothing. */
export async function listOpenOrders(_db: Db, _q: RegisterQuery): Promise<OpenOrdersRead> {
  return notImplemented('listOpenOrders');
}

export async function legPaymentLinks(
  _db: Db,
  _q: { companyId: string; saleEventId: EventId },
): Promise<readonly LegPaymentLink[]> {
  return notImplemented('legPaymentLinks');
}

export class OpenOrdersRebuildError extends Error {
  constructor(
    readonly code: 'V1_LINE_ON_OPEN_ORDER' | 'SEQ_GAP' | 'SEQ_DUPLICATE' | 'ORPHAN_EVENT',
    detail: string,
  ) {
    super(`${code}: ${detail}`);
    this.name = 'OpenOrdersRebuildError';
  }
}
