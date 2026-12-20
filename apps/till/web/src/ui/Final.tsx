// The locked state (D-a12): it holds until "Næste ordre". The receipt is the service's receiptText in a
// <pre>. There is no void, refund, discount or correction control here, not even a disabled one (D-107).
import { useEffect, useState, type RefObject } from 'react';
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

// Verifier (double tap): "Næste ordre" mounts where "Afslut salg" was, so the second tap of a double tap
// (or a key repeat) landed on it and skipped the change and the receipt. It ignores activation for this
// long after it mounts. aria-disabled, not disabled, so focus still lands on it on lock (review 4).
export const NEXT_GUARD_MS = 700;

/** "Næste ordre", with the NEXT_GUARD_MS arming window (D-432) in its own reduced-emphasis style. */
function NextButton({ busy, nextRef, onNext }: { busy: boolean; nextRef: RefObject<HTMLButtonElement | null>; onNext(): void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const h = window.setTimeout(() => setArmed(true), NEXT_GUARD_MS);
    return () => window.clearTimeout(h);
  }, []);
  const inert = busy || !armed;
  return (
    <button type="button" className={`btn primary xl${armed ? '' : ' arming'}`} ref={nextRef} aria-disabled={inert} data-testid="next" onClick={() => !inert && onNext()}>
      {COPY.nextOrder}
    </button>
  );
}

function ChangeRow({ change }: { change: string | null }) {
  return change !== null ? (
    <div className="amount-row">
      <span>{COPY.change}</span>
      <span className="num" data-testid="change">{formatKr(change)}</span>
    </div>
  ) : null;
}

/** U-T4c: the service's own text about a payment offered on an order that was already sold. */
function PaymentNotice({ text }: { text: string | null }) {
  return text !== null ? (
    <p className="payment-notice" role="alert" data-testid="payment-notice">
      {text}
    </p>
  ) : null;
}

export function FinalBlock({ sale, paidWith, notice, busy, nextRef, onNext }: {
  sale: SaleDto;
  paidWith: 'cash' | 'card' | null;
  notice: string | null;
  busy: boolean;
  nextRef: RefObject<HTMLButtonElement | null>;
  onNext(): void;
}) {
  return (
    <div className="final-block" data-testid="final-block">
      <PaymentNotice text={notice} />
      {paidWith ? <p className="paid">{COPY.paidWith(paidWith === 'cash' ? COPY.cash : COPY.card)}</p> : null}
      {sale.cashRounding !== null ? (
        <div className="amount-row sub">
          <span>{COPY.rounding}</span>
          <span className="num">−{formatKr(sale.cashRounding)}</span>
        </div>
      ) : null}
      {/* With a notice the money in hand is not settled: change beside "give it back" could be paid out twice. */}
      <ChangeRow change={notice === null ? sale.change : null} />
      <div className="locked-msg" data-testid="locked-msg">
        <strong>{COPY.lockedTitle}</strong>
      </div>
      <NextButton busy={busy} nextRef={nextRef} onNext={onNext} />
    </div>
  );
}

/**
 * D-434 (B): the journal holds the sale but the till could not show it (RECEIPT_MISSING, or ORDER_LOCKED
 * when finalising). The change comes from the till's own tender call, so the cashier still sees it.
 */
export function RecordedBlock({ change, notice, busy, nextRef, onNext }: {
  change: string | null;
  notice: string | null;
  busy: boolean;
  nextRef: RefObject<HTMLButtonElement | null>;
  onNext(): void;
}) {
  return (
    <div className="final-block" data-testid="recorded-block">
      <PaymentNotice text={notice} />
      <ChangeRow change={change} />
      <div className="locked-msg" role="alert" data-testid="recorded-msg">
        <strong>{COPY.recordedNoReceipt}</strong>
      </div>
      <NextButton busy={busy} nextRef={nextRef} onNext={onNext} />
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
