// The basket: lines (tap to edit), "Ryd ordre" and the total. Moved out of Till.tsx unchanged (review N3).
import { useEffect, useRef, type ReactNode } from 'react';
import type { OrderDto, TillProductDto } from '../../../shared/api';
import { COPY } from '../copy';
import { LockIcon } from './Final';
import { categoryStyle, formatKr } from './parts';
import type { SheetState } from './sheet-model';

export function Basket({ order, sheet, catIndex, products, head, onLine, onClear, children }: {
  order: OrderDto;
  sheet: SheetState | null;
  catIndex: Map<string, number>;
  products: Map<string, TillProductDto>;
  onLine(id: string, opener: HTMLElement): void;
  head: ReactNode; // the locked head (U-K4b), or null for the building head
  onClear(): void;
  children: ReactNode; // the tender panel, or the locked block
}) {
  const locked = head !== null;
  const listRef = useRef<HTMLOListElement>(null);
  const count = order.lines.length;
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight; // keep the newest line in view
  }, [count]);

  return (
    <aside className={`basket${locked ? ' is-final' : ''}`} aria-label={COPY.basket}>
      {head ?? (
        <div className="basket-head">
          <span className="basket-title">{COPY.newOrder}</span>
          <button type="button" className="btn-text" aria-disabled={sheet !== null || count === 0} data-testid="clear" onClick={onClear}>
            {COPY.clearOrder}
          </button>
        </div>
      )}
      <ol className="lines" ref={listRef} aria-label={COPY.lines}>
        {count === 0 ? <li className="lines-empty">{COPY.emptyBasket}</li> : null}
        {order.lines.map((l) => {
          const detail = l.options.map((o) => o.description).join(', ');
          const p = products.get(l.productId);
          return (
            <li key={l.orderLineId}>
              <button
                type="button"
                className={`line${sheet?.orderLineId === l.orderLineId ? ' selected' : ''}${locked ? ' locked' : ''}`}
                style={categoryStyle(p ? (catIndex.get(p.categoryId) ?? 0) : 0)}
                data-testid="basket-line"
                onClick={(e) => onLine(l.orderLineId, e.currentTarget)}
              >
                <span className="line-main">
                  <span className="line-label">
                    {l.quantity > 1 ? <span className="line-qty num">{l.quantity} × </span> : null}
                    {l.description}
                  </span>
                  {detail ? <span className="line-detail">{detail}</span> : null}
                </span>
                <span className="line-total num">
                  {locked ? <LockIcon size={13} /> : null}
                  {formatKr(l.lineTotalIncl)}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="total-row">
        <span className="total-label">{COPY.total}</span>
        <span className="total-amount num" data-testid="total">
          {formatKr(order.totalIncl)}
        </span>
      </div>
      {children}
    </aside>
  );
}
