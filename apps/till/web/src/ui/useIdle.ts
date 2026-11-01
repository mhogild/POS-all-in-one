// U-A7c: the client's mirror of the server's idle rule (SA-6 (1)). It listens for touches and key presses and fires
// `onIdle` after `seconds` without one. It sends NOTHING: no request is fired by this timer (a poll would keep the
// server session alive forever). The server stays the authority; its 401 NOT_SIGNED_IN is handled by http.ts.
import { useEffect, useRef } from 'react';

const EVENTS = ['pointerdown', 'keydown', 'touchstart'] as const;

export function useIdle(active: boolean, seconds: number, onIdle: () => void): void {
  const cb = useRef(onIdle);
  cb.current = onIdle;
  useEffect(() => {
    if (!active || !(seconds > 0)) return;
    let h = window.setTimeout(() => cb.current(), seconds * 1000);
    const touch = () => {
      window.clearTimeout(h);
      h = window.setTimeout(() => cb.current(), seconds * 1000);
    };
    for (const e of EVENTS) document.addEventListener(e, touch, { capture: true, passive: true });
    return () => {
      window.clearTimeout(h);
      for (const e of EVENTS) document.removeEventListener(e, touch, { capture: true });
    };
  }, [active, seconds]);
}
