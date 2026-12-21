// U-T10a: Open orders screen — park, resume, switch, open-orders list.
// SPEC §4.1 AC-31, AC-3, AC-5. Capability gate D-715. Danish strings from SPEC §4.6.
// Touch targets ≥ 44 px (D-a10). No confirm modal (D-a10).
// Header label L-7: resumed/once-parked = "Ordre {label}"; never-parked = "Ny ordre".

import { useCallback, useEffect, useRef, useState } from 'react';
import type { OperatorDto, OrderDto, TillApi } from '../../../shared/api';
import type { OpenOrdersApi, OpenOrderSummaryDto } from '../../../shared/open-orders-api';
import { COPY } from '../copy';
import { formatKr } from './parts';

// Capability gate (D-715, M-7): structural type check
function canOpenOrders(api: unknown): api is TillApi & OpenOrdersApi {
  return (
    typeof api === 'object' &&
    api !== null &&
    'openOrders' in api &&
    typeof (api as Record<string, unknown>).openOrders === 'function' &&
    'park' in api &&
    typeof (api as Record<string, unknown>).park === 'function' &&
    'resume' in api &&
    typeof (api as Record<string, unknown>).resume === 'function' &&
    'newOrder' in api &&
    typeof (api as Record<string, unknown>).newOrder === 'function'
  );
}

// Capability check for closeUnpaid
function canCloseUnpaid(api: unknown): boolean {
  return (
    typeof api === 'object' &&
    api !== null &&
    'closeUnpaid' in api &&
    typeof (api as Record<string, unknown>).closeUnpaid === 'function'
  );
}

/** Format minutes since start. */
function formatMinutes(startedAt: string): number {
  return Math.floor((Date.now() - new Date(startedAt).getTime()) / 60000);
}

interface OpenOrdersProps {
  api: TillApi;
  operator?: OperatorDto;
  order: OrderDto | null;
  label: string | null;
  onPark: () => Promise<void>;
  onSwitch: (target: string | 'new') => Promise<void>;
  onClose: () => void;
  onCloseUnpaid: (orderId: string) => void;
}

export function OpenOrders({
  api,
  operator,
  order,
  label,
  onPark,
  onSwitch,
  onClose,
  onCloseUnpaid,
}: OpenOrdersProps) {
  // NOTE: the capability gate returns null AFTER the hooks below, not before —
  // an early return above the useState/useCallback calls would violate the rules of hooks.
  const [list, setList] = useState<OpenOrderSummaryDto[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const headerLabel = label ? `Ordre ${label}` : COPY.newOrder;

  const load = useCallback(async () => {
    if (!canOpenOrders(api)) return;
    setBusy(true);
    setErr(null);
    try {
      const { orders } = await api.openOrders();
      setList(orders.filter((o) => o.parked));
    } catch {
      setErr('Kunne ikke hente ordrer.');
    } finally {
      setBusy(false);
    }
  }, [api]);

  useEffect(() => { load(); }, [load]);

  const handlePark = useCallback(async () => {
    if (!order || order.lines.length === 0) return;
    await onPark();
  }, [order, onPark]);

  const handleNew = useCallback(async () => {
    await onSwitch('new');
  }, [onSwitch]);

  const handleCloseUnpaid = useCallback((orderId: string) => {
    onCloseUnpaid(orderId);
  }, [onCloseUnpaid]);

  // Capability gate (D-715): render nothing if api doesn't implement OpenOrdersApi
  if (!canOpenOrders(api)) return null;

  return (
    <div className="open-orders" role="dialog" aria-modal="true" aria-labelledby="oo-title">
      <header className="open-orders-header">
        <h1 id="oo-title" data-testid="open-orders-title">{headerLabel}</h1>
        <button
          type="button"
          className="btn secondary"
          onClick={onClose}
          style={{ minHeight: '44px', minWidth: '44px' }}
          data-testid="open-orders-close"
        >
          {COPY.deBack}
        </button>
      </header>

      <main>
        <h2>{COPY.openOrders.title}</h2>

        {busy ? (
          <p role="status">{COPY.loading}</p>
        ) : err ? (
          <div role="alert">{err}</div>
        ) : list.length === 0 ? (
          <p>{COPY.openOrders.empty}</p>
        ) : (
          <ul className="open-orders-list">
            {list.map((o) => (
              <li key={o.orderId}>
                <button
                  type="button"
                  className="open-orders-row"
                  onClick={() => onSwitch(o.orderId)}
                  style={{ minHeight: '64px' }}
                  data-testid={`open-order-${o.label || o.orderId}`}
                >
                  <span data-testid="order-label">{o.label ? `Ordre ${o.label}` : COPY.newOrder}</span>
                  <span data-testid="order-lines">{o.lineCount} {o.lineCount === 1 ? 'linje' : 'linjer'}</span>
                  <span data-testid="order-total">{formatKr(o.openTotalIncl)}</span>
                  <span data-testid="order-minutes">{formatMinutes(o.startedAt)} min</span>
                  {o.parkedByName && <span data-testid="order-parked-by">{o.parkedByName}</span>}
                  <span data-testid="order-genoptag">{COPY.openOrders.resume}</span>
                </button>
                {canCloseUnpaid(api) && operator && (
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCloseUnpaid(o.orderId);
                    }}
                    style={{ minHeight: '44px' }}
                    data-testid={`close-unpaid-${o.label || o.orderId}`}
                  >
                    {COPY.closeUnpaid.button}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        <div className="open-orders-actions">
          {order?.lines.length ? (
            <button
              type="button"
              className="btn primary"
              onClick={handlePark}
              style={{ minHeight: '44px' }}
              data-testid="open-orders-park"
            >
              {COPY.openOrders.park}
            </button>
          ) : null}
          <button
            type="button"
            className="btn secondary"
            onClick={handleNew}
            style={{ minHeight: '44px' }}
            data-testid="open-orders-new"
          >
            {COPY.newOrder}
          </button>
        </div>
      </main>
    </div>
  );
}
