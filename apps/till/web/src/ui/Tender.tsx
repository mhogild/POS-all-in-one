// The tender panel (U-K4b). No tender is preselected (D-a11) and "Afslut salg" stays disabled until one
// is chosen and complete. Cash: "Præcist" or a "Modtaget" amount; payable and rounding come from
// U-K2's real roundCashDueDown (D-402). Card: one in-panel confirmation checkbox, no modal (D-a10), and
// NOTHING a card number could be typed into (F4).
//
// U-T10b: Added leg mode support for split billing. In leg mode, no tender is preselected on any leg (D-a11),
// and the panel shows the remaining amount for the current order/part.
import { roundCashDueDown } from '../../../../../src/checkout/payment';
import type { Ore, TenderDto } from '../../../shared/api';
import { COPY } from '../copy';
import { formatKr } from './parts';

export interface TenderState {
  method: 'cash' | 'card' | null;
  exact: boolean;
  given: string; // what the cashier typed, Danish kroner text
  approved: boolean;
}
export const NO_TENDER: TenderState = { method: null, exact: false, given: '', approved: false };

/** "42" | "42,5" | "42,50" -> øre text; anything else -> null. Text only, never a float. */
export function parseKroner(text: string): Ore | null {
  const m = /^([0-9]{1,7})(?:,([0-9]{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  return (BigInt(m[1]!) * 100n + BigInt((m[2] ?? '').padEnd(2, '0'))).toString();
}

/** The tender to send, or null while the choice is incomplete. */
export function tenderOf(t: TenderState): TenderDto | null {
  if (t.method === 'card') return t.approved ? { method: 'card-manual', confirmation: 'approved' } : null;
  if (t.method !== 'cash') return null;
  if (t.exact) return { method: 'cash' };
  const given = parseKroner(t.given);
  return given === null ? null : { method: 'cash', given };
}

export type TenderMode = 'normal' | 'leg';

export function TenderPanel({ 
  total, 
  empty, 
  blocked, 
  busy, 
  state: t, 
  mode = 'normal',
  remaining, 
  onChange, 
  onBlocked, 
  onFinalise, 
  onDeclined 
}: {
  total: Ore;
  empty: boolean;
  blocked: boolean; // the sheet is open
  busy: boolean;
  state: TenderState;
  mode?: TenderMode;
  remaining?: Ore; // for leg mode: the remaining amount to pay
  onChange(t: TenderState): void;
  onBlocked(): void;
  onFinalise(tender: TenderDto): void;
  onDeclined(): void;
}) {
  const ready = tenderOf(t);
  
  // For leg mode, use remaining or total
  const effectiveTotal = mode === 'leg' && remaining !== undefined ? remaining : total;
  const disabled = empty || ready === null || blocked || busy;
  const { payableMinor, roundingMinor } = roundCashDueDown(BigInt(effectiveTotal));
  // Cash collects the rounded-down amount (D-402), so that is what the button names; card takes the total.
  const amount = t.method === 'cash' ? formatKr(payableMinor) : formatKr(effectiveTotal);
  
  // For leg mode, don't preselect any tender (D-a11)
  const isLegMode = mode === 'leg';
  
  // In leg mode, show remaining amount prominently
  const isLegWithRemaining = mode === 'leg' && remaining !== undefined && BigInt(remaining) > 0n;
  
  const label = empty ? COPY.commitEmpty : t.method === null ? COPY.commitNoTender : COPY.commitReady(amount);
  const pick = (method: 'cash' | 'card') => (blocked ? onBlocked() : onChange({ ...t, method }));

  return (
    <div className="commit-block" data-testid="tender-panel" data-mode={mode}>
      {/* Leg mode: show remaining amount at the top */}
      {isLegWithRemaining && (
        <div className="tender-remaining" data-testid="tender-remaining">
          <span>{COPY.openOrders.title === 'Åbne ordrer' ? 'Tilbage at betale' : 'Tilbage at betale'}</span>
          <span className="num">{formatKr(BigInt(remaining))}</span>
        </div>
      )}

      <div className="tenders two" role="group" aria-label={COPY.paymentLabel}>
        {(['cash', 'card'] as const).map((m) => (
          <button 
            key={m} 
            type="button" 
            className={`tender${t.method === m ? ' on' : ''}${isLegMode ? ' no-preselect' : ''}`} 
            aria-pressed={t.method === m} 
            aria-disabled={blocked} 
            data-testid={`tender-${m}`}
            onClick={() => pick(m)}
          >
            {t.method === m ? <span className="check" aria-hidden="true">✓</span> : null}
            {m === 'cash' ? COPY.cash : COPY.card}
          </button>
        ))}
      </div>

      {t.method === 'cash' ? (
        <div className="tender-detail" data-testid="cash-panel">
          <div className="amount-row">
            <span>{COPY.payable}</span>
            <span className="num" data-testid="payable">{formatKr(payableMinor)}</span>
          </div>
          {roundingMinor > 0n ? (
            <div className="amount-row sub">
              <span>{COPY.rounding}</span>
              <span className="num">−{formatKr(roundingMinor)}</span>
            </div>
          ) : null}
          <div className="cash-entry">
            <button type="button" className={`btn secondary${t.exact ? ' on' : ''}`} aria-pressed={t.exact} data-testid="cash-exact" onClick={() => onChange({ ...t, exact: !t.exact, given: '' })}>
              {COPY.exact}
            </button>
            <label className="given">
              <span>{COPY.given}</span>
              <input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={t.given}
                aria-invalid={t.given !== '' && parseKroner(t.given) === null}
                data-testid="cash-given"
                onChange={(e) => onChange({ ...t, exact: false, given: e.target.value })}
              />
            </label>
          </div>
        </div>
      ) : null}

      {t.method === 'card' ? (
        <div className="tender-detail" data-testid="card-panel">
          <label className="confirm">
            <input type="checkbox" checked={t.approved} data-testid="card-approved" onChange={(e) => onChange({ ...t, approved: e.target.checked })} />
            <span>{COPY.cardApproved}</span>
          </label>
          <button type="button" className="btn secondary" aria-disabled={blocked || busy || empty} data-testid="card-declined" onClick={() => (blocked ? onBlocked() : !busy && !empty && onDeclined())}>
            {COPY.cardDeclined}
          </button>
        </div>
      ) : null}

      <button
        type="button"
        className={`btn primary xl commit${ready ? ' ready' : ''}`}
        aria-disabled={disabled}
        data-testid="commit"
        onClick={() => (blocked ? onBlocked() : !disabled && ready && onFinalise(ready))}
      >
        <span className="num">{label}</span>
      </button>
      <p className="hint">{COPY.permanenceHint}</p>
    </div>
  );
}
