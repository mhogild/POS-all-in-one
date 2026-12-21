// U-T10b: Split screen — "Del regning" with even split, by amount, by item [C].
// SPEC §4.7 AC-32 [C], AC-33, AC-19 (UI half), AC-11 (locked "Betalt · nr …"), AC-16 ("Tilbage at betale"),
// D-a11 (no tender preselected on any leg), AC-20 (no reference field on any leg).
// Danish strings from SPEC §4.6. Touch targets ≥ 44 px. Capability gate D-715.
// approved-not-recorded is a BLOCKING notice (D-744): shows amount + instruction and requires "Forstået" tap.

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { OrderDto, OperatorDto, TillApi } from '../../../shared/api';
import type { 
  OpenOrdersApi, 
  OpenOrderDto, 
  TakeLegDto, 
  LegOutcomeDto,
  TakenLegDto,
} from '../../../shared/open-orders-api';
import { COPY } from '../copy';
import { formatKr } from './parts';
import { uuidv7 } from '../../../../../src/checkout/ids';
import { evenShares } from '../../../../../src/checkout/tendering';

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

/** Convert string to bigint safely */
function toBigInt(value: string): bigint {
  return BigInt(value);
}

/** Type guard for OpenOrderDto */
function isOpenOrderDto(obj: unknown): obj is OpenOrderDto {
  return (
    typeof obj === 'object' &&
    obj !== null &&
    'orderId' in obj &&
    'lines' in obj &&
    'totalIncl' in obj &&
    'remainingIncl' in obj &&
    'legs' in obj &&
    'parts' in obj &&
    'paid' in obj
  );
}

interface SplitProps {
  api: unknown;
  operator?: OperatorDto;
  order: OrderDto | null;
  onClose: () => void;
  onSplitDone: () => void;
}

export function Split({ api, operator, order: orderDto, onClose, onSplitDone }: SplitProps) {
  // State for split mode
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  
  // Split mode: menu, even, amount, item
  const [splitMode, setSplitMode] = useState<'menu' | 'even' | 'amount' | 'item'>('menu');
  const [splitWays, setSplitWays] = useState<number>(2);
  const [splitByAmount, setSplitByAmount] = useState<string>('');
  
  // Order state from API (not hardcoded)
  const [orderState, setOrderState] = useState<OpenOrderDto | null>(null);
  
  // State for approved-not-recorded notice (D-744)
  const [moneyNotice, setMoneyNotice] = useState<{ text: string; amount: string } | null>(null);
  
  // State for part assignments in split-by-item mode
  interface PartAssignment {
    partKey: string;
    lines: Set<string>;
  }
  const [parts, setParts] = useState<PartAssignment[]>([]);
  const [activePartIndex, setActivePartIndex] = useState<number>(0);
  
  // Fetch and maintain order state
  const fetchOrderState = useCallback(async (): Promise<OpenOrderDto | null> => {
    if (!canSplit(api) || !orderDto) return null;

    try {
      const combinedApi = api as TillApi & OpenOrdersApi;
      const response = await combinedApi.openOrders();

      // Find our order (the active one or matching orderId)
      const summary = response.orders.find(o => o.orderId === orderDto.orderId);
      if (!summary) return null;

      // Base fields come from the till order; legs/parts/paid/remaining come from the
      // open-orders summary. Legs/parts/paid are NOT on the summary — they arrive via
      // takeLeg outcomes, so a refetch must preserve any state we already hold (merged by
      // the caller's functional setState).
      const base: OrderDto = await combinedApi.order();
      return {
        ...base,
        orderId: summary.orderId,
        label: summary.label,
        parked: summary.parked,
        legs: [],
        parts: [],
        paid: [],
        remainingIncl: (BigInt(summary.openTotalIncl) - BigInt(summary.takenIncl)).toString(),
      };
    } catch {
      return null;
    }
  }, [api, orderDto]);

  useEffect(() => {
    if (!orderDto) return;
    fetchOrderState().then((fetched) => {
      if (!fetched) return;
      setOrderState((prev) =>
        prev ? { ...fetched, legs: prev.legs, parts: prev.parts, paid: prev.paid } : fetched,
      );
    });
  }, [orderDto, fetchOrderState]);
  
  // Derived state
  const totalAmount = useMemo(() => {
    return orderState ? toBigInt(orderState.totalIncl) : (orderDto ? toBigInt(orderDto.totalIncl) : 0n);
  }, [orderState, orderDto]);
  
  const remaining = useMemo(() => {
    return orderState ? toBigInt(orderState.remainingIncl) : totalAmount;
  }, [orderState, totalAmount]);
  
  const hasLegs = useMemo(() => {
    return orderState ? orderState.legs.length > 0 : false;
  }, [orderState]);
  
  const isPartiallyPaid = useMemo(() => {
    return hasLegs && remaining > 0n;
  }, [hasLegs, remaining]);
  
  const hasPaidParts = useMemo(() => {
    return orderState ? orderState.paid.length > 0 : false;
  }, [orderState]);

  // Calculate shares for even split
  const shares = useMemo(() => {
    if (remaining > 0n && splitWays >= 2 && splitWays <= 6) {
      try {
        const sharesResult = evenShares(remaining, splitWays);
        return Array.from(sharesResult);
      } catch {
        return [];
      }
    }
    return [];
  }, [remaining, splitWays]);

  // Handler for taking a leg
  const takeLeg = useCallback(async (
    amount: bigint, 
    paymentType: 'CASH' | 'CARD_MANUAL',
    target?: { kind: 'part'; partKey: string; lines: { orderLineId: string; qnt: string }[] } | { kind: 'order' }
  ) => {
    if (!canSplit(api)) return;
    
    setBusy(true);
    setError(null);
    
    try {
      const ooApi = api as OpenOrdersApi;
      const legId = uuidv7();
      
      const request: TakeLegDto = {
        orderId: orderDto!.orderId,
        legId,
        target: target ?? { kind: 'order' },
        amount: amount === remaining ? { kind: 'remaining' } : { kind: 'amount', minor: amount.toString() },
        tender: paymentType === 'CASH' ? { method: 'cash' } : { method: 'card-manual', confirmation: 'approved' },
      };
      
      const outcome: LegOutcomeDto = await ooApi.takeLeg(request);
      
      // Update state from outcome
      setOrderState(outcome.order);
      
      if (outcome.status === 'taken') {
        setSuccess(`${paymentType === 'CASH' ? 'Kontant' : 'Kort'} ${formatAmount(amount)} registreret`);
        
        // If no remaining, close the split screen
        if (toBigInt(outcome.order.remainingIncl) === 0n) {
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
          text: outcome.reasonDa || `Betalingen er godkendt men ikke registreret.`,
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
  }, [api, orderDto, remaining, onSplitDone]);
  
  // Take remaining (closing leg)
  const takeRemaining = useCallback(async (paymentType: 'CASH' | 'CARD_MANUAL') => {
    if (remaining <= 0n) return;
    await takeLeg(remaining, paymentType);
  }, [remaining, takeLeg]);
  
  // Take amount from by-amount mode
  const takeAmountLeg = useCallback(async (paymentType: 'CASH' | 'CARD_MANUAL') => {
    if (!canSplit(api)) return;
    
    const parsedAmount = parseKroner(splitByAmount);
    if (parsedAmount === null || toBigInt(parsedAmount) <= 0n) {
      setError('Indtast et gyldigt beløb');
      return;
    }
    
    const amount = toBigInt(parsedAmount);
    if (amount > remaining) {
      setError(`Beløbet er større end det resterende: ${formatAmount(remaining)}`);
      return;
    }
    
    await takeLeg(amount, paymentType);
  }, [api, remaining, splitByAmount, takeLeg]);

  // Handle money notice confirmation
  const handleMoneyNoticeConfirm = useCallback(() => {
    setMoneyNotice(null);
  }, []);
  
  // Initialize parts for split-by-item
  const initializeParts = useCallback(() => {
    if (!orderDto) return;
    
    // Create 3 parts for split-by-item
    const numParts = 3;
    const newParts: PartAssignment[] = [];
    
    for (let i = 0; i < numParts; i++) {
      newParts.push({
        partKey: uuidv7(),
        lines: new Set(),
      });
    }
    
    setParts(newParts);
    setActivePartIndex(0);
  }, [orderDto]);
  
  // Assign line to part
  const assignLineToPart = useCallback((lineId: string, partIndex: number) => {
    setParts(prev => {
      const newParts = [...prev];
      
      // Remove from all parts first
      for (const part of newParts) {
        part.lines.delete(lineId);
      }
      
      // Add to selected part
      newParts[partIndex]!.lines.add(lineId);
      
      return newParts;
    });
  }, []);
  
  // Send the existing order metadata - no need for this helper
  // Calculate part due
  const calculatePartDue = useCallback((part: PartAssignment): bigint => {
    if (!orderDto) return 0n;
    let total = 0n;
    for (const lineId of part.lines) {
      const line = orderDto.lines.find(l => l.orderLineId === lineId);
      if (line) {
        total += toBigInt(line.lineTotalIncl);
      }
    }
    return total;
  }, [orderDto]);
  
  // Check if all lines are assigned
  const allLinesAssigned = useMemo(() => {
    if (!orderDto || orderDto.lines.length === 0) return false;
    const assignedLineIds = new Set<string>();
    for (const part of parts) {
      for (const lineId of part.lines) {
        assignedLineIds.add(lineId);
      }
    }
    return assignedLineIds.size === orderDto.lines.length;
  }, [parts, orderDto]);
  
  // Check if part has lines
  const partHasLines = useCallback((partIndex: number): boolean => {
    return partIndex < parts.length && parts[partIndex]!.lines.size > 0;
  }, [parts]);
  
  // Send payment for a part
  const takePartPayment = useCallback(async (
    partIndex: number,
    paymentType: 'CASH' | 'CARD_MANUAL'
  ) => {
    if (!orderDto || !partHasLines(partIndex)) return;
    
    const part = parts[partIndex]!;
    const partDue = calculatePartDue(part);
    
    const target: { kind: 'part'; partKey: string; lines: { orderLineId: string; qnt: string }[] } = {
      kind: 'part',
      partKey: part.partKey,
      lines: Array.from(part.lines).map(lineId => {
        const line = orderDto.lines.find(l => l.orderLineId === lineId);
        return { orderLineId: lineId, qnt: line ? line.quantity.toString() : '1' };
      }),
    };
    
    await takeLeg(partDue, paymentType, target);
  }, [orderDto, parts, calculatePartDue, partHasLines, takeLeg]);

  // Go back to menu
  const goToMenu = useCallback(() => {
    setSplitMode('menu');
    setError(null);
    setSuccess(null);
  }, []);
  
  // Start even split
  const startEvenSplit = useCallback((ways: number) => {
    setSplitMode('even');
    setSplitWays(ways);
    setError(null);
    setSuccess(null);
  }, []);
  
  // Start by amount
  const startByAmount = useCallback(() => {
    setSplitMode('amount');
    setSplitByAmount('');
    setError(null);
    setSuccess(null);
  }, []);
  
  // Start by item
  const startByItem = useCallback(() => {
    setSplitMode('item');
    initializeParts();
    setError(null);
    setSuccess(null);
  }, [initializeParts]);

  // Part dues
  const partDues = useMemo(() => {
    return parts.map(p => calculatePartDue(p));
  }, [parts, calculatePartDue]);

  // Check if a part is paid (from API response)
  const isPartPaidFn = useCallback((partKey: string): boolean => {
    const part = orderState?.parts.find(p => p.partKey === partKey);
    if (!part || !part.saleEventId) return false;
    return orderState?.paid.some(p => p.saleEventId === part.saleEventId) ?? false;
  }, [orderState]);

  // Get paid part for display
  const getPaidPartDisplay = useCallback((partKey: string): string => {
    const part = orderState?.parts.find(p => p.partKey === partKey);
    if (!part || !part.saleEventId) return '';
    const paid = orderState?.paid.find(p => p.saleEventId === part.saleEventId);
    return paid ? `Betalt · nr ${paid.nr}` : '';
  }, [orderState]);
  
  // Render the money notice overlay (D-744)
  if (moneyNotice) {
    return (
      <div className="modal-overlay" role="alertdialog" aria-modal="true" data-testid="money-notice-overlay">
        <div className="money-notice">
          <div className="notice-content">
            <p data-testid="money-notice-text">
              {moneyNotice.text}
              {moneyNotice.amount && (
                <>
                  <br />
                  Beløb: {moneyNotice.amount}
                </>
              )}
            </p>
            <button
              type="button"
              className="btn primary"
              autoFocus
              data-testid="money-notice-understood"
              onClick={handleMoneyNoticeConfirm}
              style={{ minHeight: '44px' }}
            >
              {COPY.split?.moneyNoticeDone ?? 'Forstået'}
            </button>
          </div>
        </div>
      </div>
    );
  }
  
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
            {COPY.deBack ?? 'Tilbage'}
          </button>
        </header>
        
        <main className="split-main">
          <div className="split-order-info" data-testid="split-order-info">
            {hasLegs && isPartiallyPaid ? (
              <span className="paid-partial" data-testid="split-paid-partial">
                {COPY.split?.partiallyPaid ?? 'Betalt delvist'}
              </span>
            ) : null}
            <span data-testid="split-total">
              Total: {formatAmount(totalAmount)}
            </span>
            {hasLegs && remaining > 0n ? (
              <span data-testid="split-remaining"> · {COPY.split?.remaining ?? 'Tilbage at betale'}: {formatAmount(remaining)}</span>
            ) : null}
          </div>
          
          <div className="split-actions" role="group" aria-label="Split options">
            <button
              type="button"
              className="btn primary"
              onClick={() => startEvenSplit(2)}
              style={{ minHeight: '44px' }}
              data-testid="split-even-2"
            >
              Del ligeligt (2)
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => startEvenSplit(3)}
              style={{ minHeight: '44px' }}
              data-testid="split-even-3"
            >
              Del ligeligt (3)
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={startByAmount}
              style={{ minHeight: '44px' }}
              data-testid="split-by-amount"
            >
              {COPY.split?.byAmount ?? 'Del beløb'}
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={startByItem}
              style={{ minHeight: '44px' }}
              data-testid="split-by-item"
            >
              {COPY.split?.byItem ?? 'Del pr. vare'}
            </button>
          </div>
          
          {hasLegs && orderState && (
            <div className="split-legs-summary" data-testid="split-legs-summary">
              <h4>Allerede betalt:</h4>
              {orderState.legs.map((leg, idx) => (
                <span key={leg.legId} className="leg-badge" data-testid={`split-leg-${idx}`}>
                  {formatAmount(BigInt(leg.amountIncl))} {leg.paymentType === 'CASH' ? 'kontant' : 'kort'}
                </span>
              ))}
            </div>
          )}
          
          {hasPaidParts && orderState && (
            <div className="split-paid-badges" data-testid="split-paid-badges">
              {orderState.paid.map((paid, idx) => (
                <span key={paid.saleEventId ?? idx} className="paid-badge" data-testid={`split-paid-${idx}`}>
                  {COPY.split?.paidWithNr?.(paid.nr) ?? `Betalt · nr ${paid.nr}`}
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
    
    return (
      <div className="split" role="dialog" aria-modal="true" aria-labelledby="split-title">
        <header className="split-header">
          <h1 id="split-title" data-testid="split-title">{COPY.split?.evenly ?? 'Del ligeligt'} ({splitWays})</h1>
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
            <span data-testid="split-remaining">
              {COPY.split?.remaining ?? 'Tilbage at betale'}: {formatAmount(remaining)}
            </span>
            {hasLegs && orderState && (
              <div className="split-legs-summary" data-testid="split-legs-summary">
                <h4>Allerede betalt:</h4>
                {orderState.legs.map((leg, idx) => (
                  <span key={leg.legId} className="leg-badge" data-testid={`split-leg-${idx}`}>
                    {formatAmount(BigInt(leg.amountIncl))} {leg.paymentType === 'CASH' ? 'kontant' : 'kort'}
                  </span>
                ))}
              </div>
            )}
          </div>
          
          <div className="split-shares" data-testid="split-shares">
            <h3 data-testid="split-shares-title">{COPY.split?.partOf?.(1, splitWays) ?? `Del i ${splitWays} veje`}</h3>
            <ul>
              {displayShares.map((share, idx) => (
                <li key={idx} className="share-row" data-testid={`share-${idx}`}>
                  <span>
                    Del {idx + 1} af {splitWays}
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
          {error && (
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
          {hasLegs && orderState && (
            <div className="split-legs-summary" data-testid="split-legs-summary">
              <h4>Allerede betalt:</h4>
              {orderState.legs.map((leg, idx) => (
                <span key={leg.legId} className="leg-badge" data-testid={`split-leg-${idx}`}>
                  {formatAmount(BigInt(leg.amountIncl))} {leg.paymentType === 'CASH' ? 'kontant' : 'kort'}
                </span>
              ))}
            </div>
          )}
          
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
              style={{ minHeight: '44px' }}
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
          
          {error && (
            <div className="split-error" role="alert" data-testid="split-error">
              {error}
            </div>
          )}
        </main>
      </div>
    );
  }
  
  // Render by-item mode [C]
  if (splitMode === 'item') {
    return (
      <div className="split" role="dialog" aria-modal="true" aria-labelledby="split-title">
        <header className="split-header">
          <h1 id="split-title" data-testid="split-title">{COPY.split?.byItem ?? 'Del pr. vare'}</h1>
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
          <p data-testid="split-item-hint">
            Fordel varerne på delene. Vælg en del og derefter en vare for at tilføje den.
          </p>
          
          {orderDto && parts.length > 0 && (
            <div className="split-content" data-testid="split-content">
              <div className="part-tabs" data-testid="split-part-tabs">
                {parts.map((part, idx) => {
                  const partDue = partDues[idx]!;
                  const hasLines = partHasLines(idx);
                  const display = getPaidPartDisplay(part.partKey);
                  
                  return (
                    <button
                      key={part.partKey}
                      type="button"
                      className={`btn ${activePartIndex === idx ? 'primary' : 'secondary'}`}
                      onClick={() => setActivePartIndex(idx)}
                      disabled={isPartPaidFn(part.partKey)}
                      style={{ minHeight: '44px' }}
                      data-testid={`split-part-tab-${idx}`}
                      title={display || undefined}
                    >
                      Del {idx + 1}
                      {hasLines && partDue > 0n && (
                        <>
                         · {formatAmount(partDue)}
                        </>
                      )}
                      {display && (
                        <span className="paid-badge" data-testid={`split-part-paid-${idx}`}>
                          {display}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              
              <div className="split-part-details" data-testid="split-part-details">
                <h3 data-testid="split-part-label">
                  Del {activePartIndex + 1} {partDues.length > activePartIndex && partDues[activePartIndex]! > 0n ? `· ${formatAmount(partDues[activePartIndex]!)}` : ''}
                </h3>
                
                <div className="split-lines" data-testid="split-lines">
                  {orderDto.lines.map((line, lineIdx) => {
                    const isInThisPart = activePartIndex < parts.length && parts[activePartIndex]!.lines.has(line.orderLineId);
                    const isPaid = isPartPaidFn(parts.find(p => p.lines.has(line.orderLineId))?.partKey ?? '');
                    const paidDisplay = getPaidPartDisplay(parts.find(p => p.lines.has(line.orderLineId))?.partKey ?? '');
                    
                    return (
                      <button
                        key={line.orderLineId}
                        type="button"
                        className={`line-row ${isInThisPart ? 'in-part' : ''}`}
                        onClick={() => {
                          if (isPaid) {
                            setError(COPY.split?.partLocked ?? 'Denne del er betalt og kan ikke ændres');
                          } else {
                            assignLineToPart(line.orderLineId, activePartIndex);
                          }
                        }}
                        disabled={isPaid}
                        style={{ minHeight: '44px' }}
                        data-testid={`split-line-${lineIdx}`}
                        aria-pressed={isInThisPart}
                      >
                        {paidDisplay ? (
                          <span className="paid-badge" data-testid={`split-line-${lineIdx}-paid`}>
                            {paidDisplay}
                          </span>
                        ) : (
                          <>
                            <span className="line-name">{line.description}</span>
                            <span className="line-amount">{formatAmount(BigInt(line.lineTotalIncl))}</span>
                            {isInThisPart && <span className="checkmark">✓</span>}
                          </>
                        )}
                      </button>
                    );
                  })}
                </div>
                
                {activePartIndex < partDues.length && partDues[activePartIndex]! > 0n && partHasLines(activePartIndex) && (
                  <div className="part-payment-actions" data-testid={`split-part-${activePartIndex}-actions`}>
                    <button
                      type="button"
                      className="btn primary"
                      onClick={() => takePartPayment(activePartIndex, 'CASH')}
                      disabled={busy}
                      style={{ minHeight: '44px' }}
                      data-testid={`split-part-${activePartIndex}-cash`}
                    >
                      Del {activePartIndex + 1} {formatAmount(partDues[activePartIndex]!)} kontant
                    </button>
                    <button
                      type="button"
                      className="btn primary"
                      onClick={() => takePartPayment(activePartIndex, 'CARD_MANUAL')}
                      disabled={busy}
                      style={{ minHeight: '44px' }}
                      data-testid={`split-part-${activePartIndex}-card`}
                    >
                      Del {activePartIndex + 1} {formatAmount(partDues[activePartIndex]!)} kort
                    </button>
                  </div>
                )}
              </div>
              
              {allLinesAssigned && (
                <div className="split-info" role="status" data-testid="split-all-assigned">
                  Alle varer er fordelt. Du kan nu tage betaling for hver del.
                </div>
              )}
              
              {hasPaidParts && (
                <div className="split-notice" role="note" data-testid="split-paid-notice">
                  <p>{COPY.split?.partLocked ?? 'Denne del er betalt og kan ikke ændres'}</p>
                </div>
              )}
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
  
  // Capability gate (D-715): render nothing if api doesn't implement OpenOrdersApi
  if (!canSplit(api) || !orderDto || orderDto.lines.length === 0) {
    return null;
  }
  
  return null;
}
