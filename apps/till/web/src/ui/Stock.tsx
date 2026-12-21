// U-T14: the 86-item screen — list every catalogue product and mark it sold out ("Udsolgt") or back
// in stock ("På lager"). Calls POST /api/products/:productId/availability (catalogue master data, NOT a
// post-sale action: no approval, D-107 untouched), then asks the till to reload its view so the tile
// greys immediately. Market-critic REVIEW S1 ("86-item"). Touch targets ≥ 44 px (D-a10).
// Danish strings in COPY.stock.

import { useState } from 'react';
import type { ProductAvailabilityDto, TillApi, TillProductDto, TillViewDto } from '../../../shared/api';
import { COPY } from '../copy';

interface StockProps {
  api: TillApi;
  view: TillViewDto;
  /** Reload the till's own view after a toggle, so the grid reflects the new flag. */
  onChanged: () => void;
  onClose: () => void;
}

export function Stock({ api, view, onChanged, onClose }: StockProps) {
  const [flags, setFlags] = useState<ReadonlyMap<string, boolean>>(
    () => new Map(view.categories.flatMap((c) => c.products.map((p) => [p.productId, p.available] as const))),
  );
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const toggle = async (p: TillProductDto) => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      const next = !(flags.get(p.productId) ?? p.available);
      const done: ProductAvailabilityDto = await api.setProductAvailable(p.productId, next);
      setFlags((prev) => new Map(prev).set(done.productId, done.available));
      onChanged(); // the grid behind the dialog must show the grey tile right away
    } catch (e) {
      setErr((e as { messageDa?: string } | undefined)?.messageDa ?? COPY.genericError);
    } finally {
      setBusy(false);
    }
  };

  const products = view.categories.flatMap((c) => c.products.map((p) => ({ ...p, categoryName: c.name })));

  return (
    <div className="stock" role="dialog" aria-modal="true" aria-labelledby="stock-title">
      <header className="stock-header">
        <h1 id="stock-title" data-testid="stock-title">{COPY.stock.title}</h1>
        <button
          type="button"
          className="btn secondary"
          onClick={onClose}
          style={{ minHeight: '44px', minWidth: '44px' }}
          data-testid="stock-close"
        >
          {COPY.deBack}
        </button>
      </header>

      <main>
        {err !== null && (
          <div role="alert" data-testid="stock-error">{err}</div>
        )}
        {products.length === 0 ? (
          <p data-testid="stock-empty">{COPY.stock.empty}</p>
        ) : (
          <ul className="stock-list">
            {products.map((p) => {
              const available = flags.get(p.productId) ?? p.available;
              return (
                <li key={p.productId}>
                  <div className="stock-row">
                    <span data-testid={`stock-name-${p.productId}`}>{p.name}</span>
                    <span className="stock-cat">{p.categoryName}</span>
                    <span data-testid={`stock-state-${p.productId}`}>{available ? COPY.stock.inStock : COPY.stock.soldOut}</span>
                    <button
                      type="button"
                      className={`btn ${available ? 'secondary' : 'primary'}`}
                      style={{ minHeight: '44px' }}
                      data-testid={`stock-toggle-${p.productId}`}
                      aria-disabled={busy}
                      aria-label={`${available ? COPY.stock.markSoldOut : COPY.stock.markInStock}: ${p.name}`}
                      onClick={() => void toggle(p)}
                    >
                      {available ? COPY.stock.soldOut : COPY.stock.inStock}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}
