// U-T13: reprint receipts — list this register's own sales (GET /api/receipts), re-show any stored
// receipt (GET /api/receipts/:transactionId) and print it. Read-only: no sale write, no approval,
// no post-sale action (D-107 untouched). Market-critic REVIEW S1 ("reprint receipt").
// Touch targets ≥ 44 px (D-a10). Danish strings in COPY.receipts.

import { useEffect, useState } from 'react';
import type { ReceiptDto, ReceiptSummaryDto, TillApi } from '../../../shared/api';
import { COPY } from '../copy';
import { Receipt } from './Final';
import { formatKr } from './parts';

interface ReceiptsProps {
  api: TillApi;
  onClose: () => void;
}

export function Receipts({ api, onClose }: ReceiptsProps) {
  const [list, setList] = useState<readonly ReceiptSummaryDto[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [shown, setShown] = useState<ReceiptDto | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api
      .receipts()
      .then((r) => {
        if (live) setList(r.receipts);
      })
      .catch((e: unknown) => {
        if (live) setErr((e as { messageDa?: string } | undefined)?.messageDa ?? COPY.genericError);
      });
    return () => {
      live = false;
    };
  }, [api]);

  const reprint = async (transactionId: string) => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      setShown(await api.receipt(transactionId));
    } catch (e) {
      setErr((e as { messageDa?: string } | undefined)?.messageDa ?? COPY.genericError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="receipts" role="dialog" aria-modal="true" aria-labelledby="receipts-title">
      <header className="receipts-header">
        <h1 id="receipts-title" data-testid="receipts-title">{COPY.receipts.title}</h1>
        <button
          type="button"
          className="btn secondary"
          onClick={onClose}
          style={{ minHeight: '44px', minWidth: '44px' }}
          data-testid="receipts-close"
        >
          {COPY.deBack}
        </button>
      </header>

      <main>
        {err !== null && (
          <div role="alert" data-testid="receipts-error">{err}</div>
        )}
        {list === null ? (
          <p role="status">{COPY.receipts.loadingList}</p>
        ) : list.length === 0 ? (
          <p data-testid="receipts-empty">{COPY.receipts.empty}</p>
        ) : (
          <ul className="receipts-list">
            {list.map((r) => (
              <li key={r.transactionId}>
                <div className="receipts-row">
                  <span data-testid={`receipt-nr-${r.nr}`}>Bon nr. {r.nr}</span>
                  <span data-testid="receipt-time">{r.date} {r.time}</span>
                  <span className="num" data-testid="receipt-total">{formatKr(r.totalIncl)}</span>
                  <button
                    type="button"
                    className="btn secondary"
                    style={{ minHeight: '44px' }}
                    data-testid={`receipt-reprint-${r.nr}`}
                    aria-disabled={busy}
                    onClick={() => void reprint(r.transactionId)}
                  >
                    {COPY.receipts.reprint}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {shown !== null && (
          <section className="receipts-shown" aria-label={COPY.receipt}>
            <Receipt text={shown.receiptText} />
            <button
              type="button"
              className="btn primary"
              style={{ minHeight: '44px' }}
              data-testid="receipt-print"
              onClick={() => window.print()}
            >
              {COPY.receipts.print}
            </button>
          </section>
        )}
      </main>
    </div>
  );
}
