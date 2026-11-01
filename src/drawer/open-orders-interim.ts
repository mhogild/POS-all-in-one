/**
 * Item 4's interim open-orders read — signature only (U-D0); the body is U-D6 (D-652, D-723).
 * Item 6's `src/checkout/open-orders.ts` declares the SAME signature (its U-T0) and replaces only the body (U-T2).
 * Read-only: writes nothing.
 */
import type { Db } from '../db/port';
import type { OpenOrdersView, RegisterQuery } from './types';

export function listOpenOrders(_db: Db, _q: RegisterQuery): Promise<OpenOrdersView> {
  return Promise.reject(new Error('listOpenOrders (interim): not implemented — U-D6'));
}
