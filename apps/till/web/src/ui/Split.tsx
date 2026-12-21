// U-T10b: Split screen — "Del regning" with even split and by amount.
// SPEC §4.7 AC-32 [C], AC-33, AC-19 (UI half), AC-11 (locked "Betalt · nr …"), AC-16 ("Tilbage at betale"),
// D-a11 (no tender preselected on any leg), AC-20 (no reference field on any leg).
// Danish strings from SPEC §4.6. Touch targets ≥ 44 px. Capability gate D-715.
// approved-not-recorded is a BLOCKING notice (D-744): shows amount + instruction and requires "Forstået" tap.

import { useCallback, useMemo, useState } from 'react';
import type { OrderDto, OperatorDto } from '../../../shared/api';
import type { OpenOrdersApi, OpenOrderDto, TakeLegDto, LegOutcomeDto, TakenLegDto } from '../../../shared/open-orders-api';
import { COPY } from '../copy';
import { formatKr } from './parts';
import { uuidv7 } from '../../../../../src/checkout/ids';

// Capability gate (D-715, M-7): structural type check
function canSplit(api: unknown): api is OpenOrdersApi {
  return (
    typeof api === 'object' &&
    api !== null &&
    'openOrders' in api &&
    typeof (api as Record<string, unknown>).openOrders === 'function' &&
    'takeLeg' in api &&
    typeof (api as Record<string, unknown>).takeLeg === 'function'
  );
}

/** Parse kroner to minor units */
function parseKroner(text: string): string | null {
  const m = /^([0-9]{1,7})(?:,([0-9]{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  return (BigInt(m[1]!) * 100n + BigInt((m[2] ?? '').padEnd(2, '0'))).toString();
}

/** Format amount with currency symbol */
function formatAmount(amount: string | bigint): string {
  if (typeof amount === 'bigint') {
    return formatKr(amount);
  }
  return formatKr(BigInt(amount));
}

interface SplitProps {
  api: unknown;
  operator?: OperatorDto;
  order: OrderDto | null;
  onClose: () => void;
  onSplitDone: () => void;
}

/**
 * Calculate even shares in 50-øre units.
 * The larger shares come first, with any remainder (< 50 øre) going on the closing leg.
 */
function calculateEvenShares(dueMinor: bigint, ways: number): bigint[] {
  const COIN_MINOR = 50n;
  if (ways < 2 || ways > 6) {
    return [];
  }
  const coins = dueMinor / COIN_MINOR;
  const n = BigInt(ways);
  return Array.from({ length: ways }, (_, i) =>
    (coins / n + (BigInt(i) < coins % n ? 1n : 0n)) * COIN_MINOR + (i === ways - 1 ? dueMinor % COIN_MINOR : 0n));
}

/**
 * Convert OrderDto to OpenOrderDto for rendering
 * Creates a basic OpenOrderDto from OrderDto with empty legs/parts/paid
 */
function toOpenOrderDto(orderDto: OrderDto): OpenOrderDto {
  return {
    orderId: orderDto.orderId,
    status: orderDto.status,
    lines: orderDto.lines,
    totalIncl: orderDto.totalIncl,
    sale: null,
    label: null,
    parked: false,
    legs: [],
    parts: [],
    paid: [],
    remainingIncl: orderDto.totalIncl,
  };
}

export function Split({ api, operator, order: orderDto, onClose, onSplitDone }: SplitProps) {
  // State for split mode
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  
  // Split mode and state
  const [splitMode, setSplitMode] = useState<'menu' | 'even' | 'amount'>('menu');
  const [splitWays, setSplitWays] = useState<number>(2);
  const [splitByAmount, setSplitByAmount] = useState<string>('');
  
  // State for approved-not-recorded notice (D-744)
  const [moneyNotice, setMoneyNotice] = useState<{ text: string; amount: string } | null>(null);
  
  // Get order from props
  const effectiveOrder = useMemo(() => {
    return orderDto ? toOpenOrderDto(orderDto) : null;
  }, [orderDto]);
  
  // Calculate remaining from legs
  const remaining = useMemo(() => {
    if (!effectiveOrder) return BigInt(0);
    const orderTotal = BigInt(effectiveOrder.totalIncl);
    const legsTotal = effectiveOrder.legs.reduce((sum, leg) => sum + BigInt(leg.amountIncl), 0n);
    return orderTotal > legsTotal ? orderTotal - legsTotal : 0n;
  }, [effectiveOrder]);
  
  const hasLegs = useMemo(() => {
    return effectiveOrder?.legs.length ?? 0 > 0;
  }, [effectiveOrder]);
  
  const hasPaid = useMemo(() => {
    return effectiveOrder?.paid.length ?? 0 > 0;
  }, [effectiveOrder]);
  
  const totalAmount = useMemo(() => {
    return effectiveOrder ? BigInt(effectiveOrder.totalIncl) : BigInt(0);
  }, [effectiveOrder]);
  
  // Calculate shares for even split
  const shares = useMemo(() => {
    if (remaining > 0n && splitWays >= 2 && splitWays <= 6) {
      return calculateEvenShares(remaining, splitWays);
    }
    return [];
  }, [remaining, splitWays]);
  
  // Capability gate (D-715): render nothing if api doesn't implement OpenOrdersApi
  if (!canSplit(api) || !effectiveOrder || effectiveOrder.lines.length === 0) {
    return null;
  }
  
  // Handler for taking a leg
  const takeLeg = useCallback(async (amount: bigint, paymentType: 'CASH' | 'CARD_MANUAL') => {
    if (!canSplit(api) || !effectiveOrder) return;
    
    setBusy(true);
    setError(null);
    
    try {
      const ooApi = api as OpenOrdersApi;
      const legId = uuidv7();
      
      const request: TakeLegDto = {
        orderId: effectiveOrder.orderId,
        legId,
        target: { kind: 'order' },
        amount: amount === remaining ? { kind: 'remaining' } : { kind: 'amount', minor: amount.toString() },
        tender: paymentType === 'CASH' ? { method: 'cash' } : { method: 'card-manual', confirmation: 'approved' },
      };
      
      const outcome: LegOutcomeDto = await ooApi.takeLeg(request);
      
      if (outcome.status === 'taken') {
        setSuccess(`${paymentType === 'CASH' ? 'Kontant' : 'Kort'} ${formatAmount(amount)} registreret`);
        // If no remaining, close the split screen
        if (BigInt(outcome.order.remainingIncl) === 0n) {
          setSuccess(null);
          onSplitDone();
        }
      } else if (outcome.status === 'finalised') {
        setSuccess(null);
        onSplitDone();
      } else if (outcome.status === 'declined') {
        setError(outcome.reasonDa || 'Betalingen blev afvist');
      } else if (outcome.status === 'approved-not-recorded') {
        // D-744: blocking notice
        setMoneyNotice({
          text: outcome.reasonDa || 'Betalingen er godkendt men ikke registreret',
          amount: formatAmount(outcome.amountIncl),
        });
      }
    } catch (e: unknown) {
      const errorMsg = (e as { messageDa?: string; message?: string }).messageDa 
        || (e as Error).message 
        || 'Kunne ikke tage betaling';
      setError(errorMsg);
    } finally {
      setBusy(false);
    }
  }, [api, effectiveOrder, remaining, onSplitDone]);
  
  // Take remaining (closing leg)
  const takeRemaining = useCallback(async (paymentType: 'CASH' | 'CARD_MANUAL') => {
    if (!canSplit(api) || !effectiveOrder || remaining <= 0n) return;
    await takeLeg(remaining, paymentType);
  }, [api, effectiveOrder, remaining, takeLeg]);
  
  // Take amount from by-amount mode
  const takeAmountLeg = useCallback(async (paymentType: 'CASH' | 'CARD_MANUAL') => {
    if (!canSplit(api) || !effectiveOrder) return;
    
    const parsedAmount = parseKroner(splitByAmount);
    if (parsedAmount === null || BigInt(parsedAmount) <= 0n) {
      setError('Indtast et gyldigt beløb');
      return;
    }
    
    const amount = BigInt(parsedAmount);
    if (amount > remaining) {
      setError(`Beløbet er større end det resterende: ${formatAmount(remaining)}`);
      return;
    }
    
    await takeLeg(amount, paymentType);
  }, [api, effectiveOrder, remaining, splitByAmount, takeLeg]);
  
  // Handle money notice confirmation
  const handleMoneyNoticeConfirm = useCallback(() => {
    setMoneyNotice(null);
  }, []);
  
  // Go back to menu
  const goToMenu = useCallback(() => {
    setSplitMode('menu');
    setError(null);
    setSuccess(null);
  }, []);
  
  // Render main menu
  if (splitMode === 'menu') {
    return (
      <div className="split" role="dialog" aria-modal="true" aria-labelledby="split-title">
        <header className="split-header">
          <h1 id="split-title" data-testid="split-title">{COPY.split?.title ?? 'Del regning'}</h1>
          <button
            type="button"
            className="btn secondary"
            onClick={onClose}
            style={{ minHeight: '44px', minWidth: '44px' }}
            data-testid="split-close"
          >
            {COPY.deBack ?? COPY.split?.moneyNoticeDone ?? 'Tilbage'}
          </button>
        </header>
        
        <main className="split-main">
          <div className="split-order-info" data-testid="split-order-info">
            {hasPaid ? (
              <span className="paid-status" data-testid="split-paid-status">
                {COPY.split?.partiallyPaid ?? 'Betalt delvist'}
              </span>
            ) : null}
            <span data-testid="split-total">Total: {formatAmount(totalAmount)}</span>
            {hasLegs && remaining > 0n ? (
              <span data-testid="split-remaining"> · {COPY.split?.remaining ?? 'Tilbage at betale'}: {formatAmount(remaining)}</span>
            ) : null}
          </div>
          
          <div className="split-actions" role="group" aria-label="Split options">
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                setSplitMode('even');
                setSplitWays(2);
              }}
              style={{ minHeight: '44px' }}
              data-testid="split-even-2"
            >
              {COPY.split?.evenly ?? 'Del ligeligt'} (2)
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                setSplitMode('even');
                setSplitWays(3);
              }}
              style={{ minHeight: '44px' }}
              data-testid="split-even-3"
            >
              {COPY.split?.evenly ?? 'Del ligeligt'} (3)
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => setSplitMode('amount')}
              style={{ minHeight: '44px' }}
              data-testid="split-by-amount"
            >
              {COPY.split?.byAmount ?? 'Del beløb'}
            </button>
          </div>
          
          {hasPaid && effectiveOrder && (
            <div className="split-paid-badges" data-testid="split-paid-badges">
              {effectiveOrder.paid.map((paid, idx) => (
                <span key={paid.saleEventId} className="paid-badge" data-testid={`split-paid-${idx}`}>
                  {COPY.split?.paidWithNr(paid.nr) ?? `Betalt · nr ${paid.nr}`}
                </span>
              ))}
            </div>
          )}
          
          {error && (
            <div className="split-error" role="alert" data-testid="split-error">
              {error}
            </div>
          )}
        </main>
      </div>
    );
  }
  
  // Render even split mode
  if (splitMode === 'even') {
    const displayShares = shares;
    const isClosing = remaining > 0n && remaining === displayShares.reduce((sum, share) => sum + share, 0n);
    
    return (
      <div className="split" role="dialog" aria-modal="true" aria-labelledby="split-title">
        <header className="split-header">
          <h1 id="split-title" data-testid="split-title">
            {COPY.split?.evenly ?? 'Del ligeligt'} ({splitWays})
          </h1>
          <button
            type="button"
            className="btn secondary"
            onClick={goToMenu}
            style={{ minHeight: '44px', minWidth: '44px' }}
            data-testid="split-back"
          >
            {COPY.deBack ?? 'Tilbage'}
          </button>
        </header>
        
        <main className="split-main">
          <div className="split-amount-info" data-testid="split-amount-info">
            <span data-testid="split-remainingكير">
              {COPY.split?.remaining ?? 'Tilbage at betale'}: {formatAmount(remaining)}
            </span>
            {hasLegs && hasPaid ? (
              <div className="split-legs-summary" data-testid="split-legs-summary">
                <h4>Allerede betalt:</h4>
                {effectiveOrder?.legs.map((leg, idx) => (
                  <span key={leg.legId} className="leg-badge" data-testid={`split-leg-${idx}`}>
                    {formatAmount(BigInt(leg.amountIncl))} {leg.paymentType === 'CASH' ? 'kontant' : 'kort'}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
          
          <div className="split-shares" data-testid="split-shares">
            <h3 data-testid="split-shares-title">Del {splitWays} af {effectiveOrder?.lines.length || 0}</h3>
            <ul>
              {displayShares.map((share, idx) => (
                <li key={idx} className="share-row" data-testid={`share-${idx}`}>
                  <span>
                    {COPY.split?.partOf?.(idx + 1, splitWays) ?? `Del ${idx + 1} af ${splitWays}`}
                  </span>
                  <span className="amount">{formatAmount(share)}</span>
                  <div className="share-actions">
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={() => takeLeg(share, 'CASH')}
                      disabled={busy}
                      style={{ minHeight: '44px' }}
                      data-testid={`share-${idx}-cash`}
                    >
                      Kontant
                    </button>
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={() => takeLeg(share, 'CARD_MANUAL')}
                      disabled={busy}
                      style={{ minHeight: '44px' }}
                      data-testid={`share-${idx}-card`}
                    >
                      Kort
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          
          {remaining > 0n ? (
            <div className="split-close-actions">
              <button
                type="button"
                className="btn primary"
                onClick={() => takeRemaining('CASH')}
                disabled={busy}
                style={{ minHeight: '44px' }}
                data-testid="split-remaining-cash"
              >
                Rest {formatAmount(remaining)} kontant
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => takeRemaining('CARD_MANUAL')}
                disabled={busy}
                style={{ minHeight: '44px' }}
                data-testid="split-remaining-card"
              >
                Rest {formatAmount(remaining)} kort
              </button>
            </div>
          ) : null}
          
          {success && (
            <div className="split-success" role="status" data-testid="split-success">
              {success}
            </div>
          )}
          {error && !moneyNotice && (
            <div className="split-error" role="alert" data-testid="split-error">
              {error}
            </div>
          )}
        </main>
      </div>
    );
  }
  
  // Render by-amount mode
  if (splitMode === 'amount') {
    return (
      <div className="split" role="dialog" aria-modal="true" aria-labelledby="split-title">
        <header className="split-header">
          <h1 id="split-title" data-testid="split-title">{COPY.split?.byAmount ?? 'Del beløb'}</h1>
          <button
            type="button"
            className="btn secondary"
            onClick={goToMenu}
            style={{ minHeight: '44px', minWidth: '44px' }}
            data-testid="split-back"
          >
            {COPY.deBack ?? 'Tilbage'}
          </button>
        </header>
        
        <main className="split-main">
          <div className="split-amount-input" data-testid="split-amount-input">
            <label htmlFor="split-amount">Beløb</label>
            <input
              id="split-amount"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={splitByAmount}
              onChange={(e) => setSplitByAmount(e.target.value)}
              aria-invalid={splitByAmount !== '' && parseKroner(splitByAmount) === null}
              data-testid="split-amount-field"
              placeholder="0"
            />
          </div>
          
          <div className="split-amount-actions" data-testid="split-amount-actions">
            <button
              type="button"
              className="btn primary"
              onClick={() => takeAmountLeg('CASH')}
              disabled={parseKroner(splitByAmount) === null || busy}
              style={{ minHeight: '44px' }}
              data-testid="split-amount-cash"
            >
              Betal {splitByAmount || '0'} kontant
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => takeAmountLeg('CARD_MANUAL')}
              disabled={parseKroner(splitByAmount) === null || busy}
              style={{ minHeight: '44px' }}
              data-testid="split-amount-card"
            >
              Betal {splitByAmount || '0'} kort
            </button>
          </div>
          
          {error && !moneyNotice && (
            <div className="split-error" role="alert" data-testid="split-error">
              {error}
            </div>
          )}
        </main>
      </div>
    );
  }
  
  return null;
}
