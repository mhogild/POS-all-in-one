// The locked state (D-a12): it holds until "Næste ordre". The receipt is the service's receiptText in a
// <pre>. There is no void, refund, discount or correction control here, not even a disabled one (D-107).
import type { RefObject } from 'react';
import type { SaleDto } from '../../../shared/api';
import { COPY } from '../copy';
import { formatKr } from './parts';

export function LockIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false" className="icon">
      <path
        fill="currentColor"
        d="M8 1a3.5 3.5 0 0 0-3.5 3.5V6H4a1.5 1.5 0 0 0-1.5 1.5v6A1.5 1.5 0 0 0 4 15h8a1.5 1.5 0 0 0 1.5-1.5v-6A1.5 1.5 0 0 0 12 6h-.5V4.5A3.5 3.5 0 0 0 8 1Zm-2 3.5a2 2 0 1 1 4 0V6H6V4.5Z"
      />
    </svg>
  );
}

export function FinalHead({ sale }: { sale: SaleDto }) {
  return (
    <div className="basket-head final" data-testid="final-head">
      <LockIcon size={20} />
      <span className="final-no num">{COPY.saleNo(sale.nr)}</span>
      <span className="chip-registered">{COPY.registeredChip}</span>
    </div>
  );
}

export function FinalBlock({ sale, paidWith, busy, nextRef, onNext }: {
  sale: SaleDto;
  paidWith: 'cash' | 'card' | null;
  busy: boolean;
  nextRef: RefObject<HTMLButtonElement | null>;
  onNext(): void;
}) {
  return (
    <div className="final-block" data-testid="final-block">
      {paidWith ? <p className="paid">{COPY.paidWith(paidWith === 'cash' ? COPY.cash : COPY.card)}</p> : null}
      {sale.cashRounding !== null ? (
        <div className="amount-row sub">
          <span>{COPY.rounding}</span>
          <span className="num">−{formatKr(sale.cashRounding)}</span>
        </div>
      ) : null}
      {sale.change !== null ? (
        <div className="amount-row">
          <span>{COPY.change}</span>
          <span className="num" data-testid="change">{formatKr(sale.change)}</span>
        </div>
      ) : null}
      <div className="locked-msg" data-testid="locked-msg">
        <strong>{COPY.lockedTitle}</strong>
      </div>
      <button type="button" className="btn primary xl" ref={nextRef} aria-disabled={busy} data-testid="next" onClick={() => !busy && onNext()}>
        {COPY.nextOrder}
      </button>
    </div>
  );
}

export function Receipt({ text }: { text: string }) {
  return (
    <div className="panel receipt" role="region" aria-label={COPY.receipt}>
      <h2 className="panel-head">
        <span className="panel-title">{COPY.receipt}</span>
      </h2>
      <pre className="receipt-text" data-testid="receipt" tabIndex={0}>
        {text}
      </pre>
    </div>
  );
}
