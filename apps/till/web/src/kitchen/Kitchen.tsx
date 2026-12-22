// U-K4 (item 8): the KDS overlay — a "Køkken" screen over the till (SPEC AC-K.9…AC-K.13).
// One card per unsettled line of the open orders, newest first: big type, description, quantity,
// modifiers, order label, added-by name and minutes-since-added (from the journal's addedAt on the
// wire, not the client clock alone). The overlay polls GET /api/kitchen/tickets every ≤ 5 s and on
// returning to the foreground, so a newly added line appears without a reload (AC-K.11). Each card
// has one "Færdig" button calling POST /api/kitchen/tickets/done (AC-K.10): on success the card
// leaves; on refusal it stays and the server's Danish error shows. No confirm modal, no layout shift.
// Closing needs no PIN (D-1466) — and the poll itself does not refresh the session server-side.
// The idle opt-out lives in App.tsx (`useIdle(inTill && !kdsOpen, …)`); this screen is display-only.

import { useCallback, useEffect, useState } from 'react';
import type { ApiErrorDto, KitchenTicketDto, TillApi } from '../../../shared/api';
import { COPY } from '../copy';

const POLL_MS = 5000;

const isApiError = (e: unknown): e is ApiErrorDto => typeof e === 'object' && e !== null && 'messageDa' in e;

/** Capability gate (D-715 pattern): render nothing if the api has no kitchen calls. */
export function canKitchen(api: unknown): api is TillApi {
  return (
    typeof api === 'object' &&
    api !== null &&
    'kitchenTickets' in api &&
    typeof (api as Record<string, unknown>).kitchenTickets === 'function' &&
    'kitchenDone' in api &&
    typeof (api as Record<string, unknown>).kitchenDone === 'function'
  );
}

/** Minutes since the line was added — from the journal time on the wire (`addedAt`), floored at 0. */
function minutesSince(addedAt: string, nowMs: number): number {
  return Math.max(0, Math.floor((nowMs - new Date(addedAt).getTime()) / 60_000));
}

interface KitchenProps {
  api: TillApi;
  onClose: () => void;
}

export function Kitchen({ api, onClose }: KitchenProps) {
  // NOTE: the capability gate returns null AFTER the hooks, not before (rules of hooks).
  const [tickets, setTickets] = useState<KitchenTicketDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [nowMs, setNowMs] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const r = await api.kitchenTickets();
      setTickets(r.tickets);
    } catch {
      // A 401 is handled globally (http.ts drops the token); anything else keeps the last list.
    }
  }, [api]);

  // AC-K.11: fixed interval ≤ 5 s, plus on returning to the foreground.
  useEffect(() => {
    void load();
    const h = window.setInterval(() => {
      setNowMs(Date.now());
      void load();
    }, POLL_MS);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        setNowMs(Date.now());
        void load();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(h);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [load]);

  const markDone = useCallback(async (t: KitchenTicketDto) => {
    setError(null);
    setPending((cur) => new Set(cur).add(t.orderLineId));
    try {
      await api.kitchenDone({ orderId: t.orderId, orderLineId: t.orderLineId });
      setTickets((cur) => (cur ?? []).filter((x) => x.orderLineId !== t.orderLineId));
    } catch (e) {
      // AC-K.10: the card stays, the server's own Danish text shows.
      setError(isApiError(e) ? e.messageDa : COPY.genericError);
    } finally {
      setPending((cur) => {
        const next = new Set(cur);
        next.delete(t.orderLineId);
        return next;
      });
    }
  }, [api]);

  if (!canKitchen(api)) return null;

  return (
    <div className="kds" role="dialog" aria-modal="true" aria-labelledby="kds-title" data-testid="kds-overlay">
      <header className="kds-header">
        <h1 id="kds-title" data-testid="kds-title">{COPY.kitchen.title}</h1>
        <button
          type="button"
          className="btn secondary"
          onClick={onClose}
          style={{ minHeight: '44px', minWidth: '44px' }}
          data-testid="kds-close"
        >
          {COPY.kitchen.close}
        </button>
      </header>
      <main>
        {tickets === null ? (
          <p role="status">{COPY.kitchen.loading}</p>
        ) : tickets.length === 0 ? (
          <p data-testid="kds-empty">{COPY.kitchen.empty}</p>
        ) : (
          <ul className="kds-list" data-testid="kds-list">
            {tickets.map((t) => (
              <li key={t.orderLineId} className="kds-card" data-testid="kds-card">
                <div className="kds-card-main">
                  <span className="kds-qty num" data-testid="kds-qty">{t.quantity}×</span>
                  <span className="kds-desc" data-testid="kds-desc">{t.description}</span>
                  {t.options.length > 0 && (
                    <span className="kds-options" data-testid="kds-options">{t.options.join(', ')}</span>
                  )}
                  <span className="kds-meta">
                    {t.label !== null && <span data-testid="kds-label">{COPY.kitchen.orderLabel(t.label)}</span>}
                    {t.addedByName !== null && <span>{COPY.kitchen.addedBy(t.addedByName)}</span>}
                    <span data-testid="kds-minutes">{COPY.kitchen.minutes(minutesSince(t.addedAt, nowMs))}</span>
                  </span>
                </div>
                <button
                  type="button"
                  className="btn primary"
                  data-testid="kds-done"
                  aria-disabled={pending.has(t.orderLineId)}
                  onClick={() => void markDone(t)}
                  style={{ minHeight: '44px' }}
                >
                  {COPY.kitchen.done}
                </button>
              </li>
            ))}
          </ul>
        )}
        {error !== null && (
          <p className="kds-error" role="alert" data-testid="kds-error">{error}</p>
        )}
      </main>
    </div>
  );
}
