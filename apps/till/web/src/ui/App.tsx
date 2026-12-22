// U-A7c: tiles -> PIN pad -> till (PLAN-AUTH-UNITS §4.3). The order lives on the server, so leaving the till for the tile
// screen (Lås, Skift, idle, any 401) never touches it: the next sign-in remounts <Till>, which reads it again. What is
// lost is only the screen-local state (an open option sheet, a half-typed cash amount). That is D-885.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { OperatorDto, StaffTileDto, TillApi } from '../../../shared/api';
import { createHttpTillApi } from '../api/http';
import { dropToken, onSignedOutByServer, signIn, signOut } from '../api/session';
import { COPY } from '../copy';
import { PinPad, type PinMessage } from './PinPad';
import { SignIn } from './SignIn';
import { Till } from './Till';
import { useIdle } from './useIdle';

type Screen =
  | { kind: 'tiles' }
  | { kind: 'pin'; tile: StaffTileDto }
  | { kind: 'till'; operator: OperatorDto; idleSeconds: number };

/** "HH:MM" in the shop's own time zone. */
export const clock = (ms: number): string =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Copenhagen', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));

export function App({ fetchImpl, makeApi }: { fetchImpl?: typeof fetch; makeApi?: () => TillApi }) {
  const api = useMemo(() => makeApi?.() ?? createHttpTillApi(fetchImpl), [fetchImpl, makeApi]);
  const [screen, setScreen] = useState<Screen>({ kind: 'tiles' });
  const [notice, setNotice] = useState<string | null>(null);
  const [message, setMessage] = useState<PinMessage | null>(null);
  const [busy, setBusy] = useState(false);
  // Learned from 423 / 429 this page load (in memory only); the pad stays disabled until the instant has passed.
  const [locks, setLocks] = useState<Record<string, number>>({});
  const [throttleUntil, setThrottleUntil] = useState(0);
  const [, tick] = useState(0);
  const sending = useRef(false);

  const toTiles = useCallback((text: string | null) => {
    dropToken();
    setNotice(text);
    setMessage(null);
    setScreen({ kind: 'tiles' });
  }, []);

  // Any 401 NOT_SIGNED_IN from any call (the token is already dropped by http.ts).
  useEffect(() => onSignedOutByServer(() => toTiles(COPY.signedOut)), [toTiles]);
  const inTill = screen.kind === 'till';
  // U-K4 (AC-K.12, D-1466): with the KDS overlay open the idle timer does not fire — display-only opt-out,
  // never auth (the kitchen poll itself is validate-only server-side, so the session still ends on idle).
  const [kdsOpen, setKdsOpen] = useState(false);
  useIdle(inTill && !kdsOpen, screen.kind === 'till' ? screen.idleSeconds : 0, () => toTiles(COPY.signedOut));

  // Re-enable the pad the moment a lock / throttle ends (a render timer, not a request).
  const pinId = screen.kind === 'pin' ? screen.tile.employeeId : null;
  const lockEnd = pinId ? Math.max(locks[pinId] ?? 0, throttleUntil) : 0;
  useEffect(() => {
    if (lockEnd <= Date.now()) return;
    const h = window.setTimeout(() => {
      setMessage(null);
      tick((n) => n + 1);
    }, lockEnd - Date.now() + 20);
    return () => window.clearTimeout(h);
  }, [lockEnd]);

  const attempt = async (tile: StaffTileDto, pin: string) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const r = await signIn(tile.employeeId, pin, fetchImpl); // ONE attempt; never retried
      if (r.kind === 'ok') {
        setNotice(null);
        setScreen({ kind: 'till', operator: r.operator, idleSeconds: r.idleSeconds });
      } else if (r.kind === 'rejected') setMessage({ text: COPY.wrongPin, tone: 'error' });
      else if (r.kind === 'locked') {
        setLocks((l) => ({ ...l, [tile.employeeId]: r.lockedUntil }));
        setMessage({ text: COPY.lockedUntil(clock(r.lockedUntil)), tone: 'error' });
      } else if (r.kind === 'throttled') {
        setThrottleUntil(Date.now() + r.retryAfterMs);
        setMessage({ text: COPY.throttled, tone: 'info' });
      } else setMessage({ text: COPY.genericError, tone: 'error' });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  if (screen.kind === 'till') {
    return (
      <Till
        api={api}
        operator={screen.operator}
        onLock={() => void signOut(fetchImpl).then(() => toTiles(null))}
        onSwitch={() => toTiles(null)}
        onKdsOpenChange={setKdsOpen}
      />
    );
  }
  if (screen.kind === 'pin') {
    const tile = screen.tile;
    const now = Date.now();
    const lockedFor = locks[tile.employeeId] ?? 0;
    const disabled = lockEnd > now;
    const shown = message ?? (lockedFor > now ? { text: COPY.lockedUntil(clock(lockedFor)), tone: 'error' as const } : null);
    return (
      <PinPad
        name={tile.displayName}
        disabled={disabled}
        busy={busy}
        message={shown}
        onSubmit={(pin) => void attempt(tile, pin)}
        onCancel={() => {
          setMessage(null);
          setScreen({ kind: 'tiles' });
        }}
      />
    );
  }
  const lockedText = Object.fromEntries(Object.entries(locks).filter(([, t]) => t > Date.now()).map(([id, t]) => [id, COPY.lockedUntil(clock(t))]));
  return (
    <SignIn
      notice={notice}
      lockedUntil={lockedText}
      fetchImpl={fetchImpl}
      onPick={(tile) => {
        setNotice(null);
        setMessage(null);
        setScreen({ kind: 'pin', tile });
      }}
    />
  );
}
