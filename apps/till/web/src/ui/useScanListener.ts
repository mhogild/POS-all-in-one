// U-H3 (item 12, desktop shell + hardware): the keyboard-wedge scan listener (SPEC AC-D.3,
// PLAN .planning/desktop-shell/PLAN.md §U-H3). A wedge types the code as printable keys and
// terminates the burst with Enter. The burst is captured only when the event target is NOT a form
// field, so manual typing (a SKU search, the split amount, the manager PIN dialog's input) is never
// mistaken for a scan (SPEC §6.2 resolved collision rule).
import { useEffect, useRef } from 'react';

/** A wedge payload shorter than this is treated as stray keys, never as a code (AC-D.3). */
const MIN_CODE = 3;

const isFormTarget = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement &&
  (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);

/**
 * Global keydown listener. Accumulates printable characters; resets on any non-printable key; on
 * Enter fires `onScan(code)` when the accumulated burst has length >= MIN_CODE. A burst whose target
 * is a form field is discarded without firing. `onScan` is kept in a ref, so the caller may pass a
 * fresh closure every render.
 */
export function useScanListener(onScan: (code: string) => void): void {
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const buf = useRef('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (isFormTarget(e.target)) {
        buf.current = '';
        return;
      }
      if (e.key === 'Enter') {
        const code = buf.current;
        buf.current = '';
        if (code.length >= MIN_CODE) onScanRef.current(code);
        return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) buf.current += e.key;
      else buf.current = ''; // Shift, arrows, Escape, … break the burst
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
