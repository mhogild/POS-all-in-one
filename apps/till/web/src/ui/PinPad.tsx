// U-A7c: the PIN pad (PLAN-AUTH-UNITS §4.3). On-screen digits 0-9, ⌫, OK; masked dots; NO <input> holds the PIN (no
// autofill, no IME, no password manager). The digit buffer lives in this component's state only, and is cleared on submit
// (which covers every refusal, since a refusal can only follow a submit), on cancel and whenever the pad is disabled.
// Keyboard: digits, Backspace, Enter (OK, when no button has focus) and Escape (back) work from the physical keyboard.
import { useCallback, useEffect, useRef, useState } from 'react';
import { COPY } from '../copy';

export const PIN_MIN = 4;
export const PIN_MAX = 6;
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

export interface PinMessage { text: string; tone: 'error' | 'info' }
export interface PinPadProps {
  name: string;
  /** Locked or throttled: the pad ignores input until the caller clears this. */
  disabled: boolean;
  /** A sign-in request is in flight. */
  busy: boolean;
  message: PinMessage | null;
  onSubmit(pin: string): void;
  onCancel(): void;
}

export function PinPad({ name, disabled, busy, message, onSubmit, onCancel }: PinPadProps) {
  const [digits, setDigits] = useState('');
  const digitsRef = useRef('');
  const off = disabled || busy;
  const offRef = useRef(off);
  offRef.current = off;
  const headingRef = useRef<HTMLHeadingElement>(null);

  const set = useCallback((v: string) => {
    digitsRef.current = v;
    setDigits(v);
  }, []);
  const press = useCallback((d: string) => {
    if (!offRef.current && digitsRef.current.length < PIN_MAX) set(digitsRef.current + d);
  }, [set]);
  const back = useCallback(() => {
    if (!offRef.current) set(digitsRef.current.slice(0, -1));
  }, [set]);
  const submit = useCallback(() => {
    const pin = digitsRef.current;
    if (offRef.current || pin.length < PIN_MIN) return;
    set(''); // cleared on submit: the pad never holds a PIN past the call
    onSubmit(pin);
  }, [onSubmit, set]);
  const cancel = useCallback(() => {
    set('');
    onCancel();
  }, [onCancel, set]);

  useEffect(() => {
    if (off) set('');
  }, [off, set]);
  useEffect(() => {
    headingRef.current?.focus(); // focus management: a screen change lands on its heading
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') back();
      else if (e.key === 'Escape') cancel();
      else if (e.key === 'Enter') {
        // N-1: Enter submits from anywhere on the pad, even with a key focused after a click (it must not press that key).
        // "Tilbage" keeps its own Enter.
        if (e.target instanceof HTMLElement && e.target.dataset['testid'] === 'pin-cancel') return;
        submit();
      }
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press, back, submit, cancel]);

  const aria = off ? { 'aria-disabled': true } : {};
  return (
    <main className="signin" data-testid="pin-screen">
      <h1 ref={headingRef} tabIndex={-1} className="signin-title">
        {COPY.pinTitle(name)}
      </h1>
      <div className="pin-dots" data-testid="pin-dots" role="img" aria-label={COPY.pinCount(digits.length)}>
        {Array.from({ length: PIN_MAX }, (_, i) => (
          <span key={i} className={`pin-dot${i < digits.length ? ' on' : ''}`} aria-hidden="true" />
        ))}
      </div>
      <div className="pin-message" role="alert" data-testid="pin-message" data-tone={message?.tone}>
        {busy ? COPY.signingIn : (message?.text ?? '')}
      </div>
      <div className="pin-pad" role="group" aria-label={COPY.pinPadLabel}>
        {DIGITS.map((d) => (
          <button key={d} type="button" className="pin-key" data-testid={`pin-${d}`} aria-label={COPY.pinDigitLabel(d)} {...aria} onClick={() => press(d)}>
            {d}
          </button>
        ))}
        <button type="button" className="pin-key" data-testid="pin-back" aria-label={COPY.pinBackspace} {...aria} onClick={back}>
          ⌫
        </button>
        <button type="button" className="pin-key" data-testid="pin-0" aria-label={COPY.pinDigitLabel('0')} {...aria} onClick={() => press('0')}>
          0
        </button>
        <button
          type="button"
          className="pin-key pin-ok"
          data-testid="pin-ok"
          aria-label={COPY.pinOk}
          aria-disabled={off || digits.length < PIN_MIN}
          onClick={submit}
        >
          {COPY.pinOk}
        </button>
      </div>
      <button type="button" className="btn secondary pin-cancel" data-testid="pin-cancel" onClick={cancel}>
        {COPY.pinBack}
      </button>
    </main>
  );
}
