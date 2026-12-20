// U-D12 — the till's day-end screens (PLAN §U-D12): "Åbn kasse" (float input), "X-rapport", and the
// "Luk dagen" flow: blind count screen → variance screen → reason picker → confirm → Z screen.
//
// Bindings honoured here:
//  - The count screen renders NO expected figure anywhere (AC-Z.48; the verifier inspects the DOM and the
//    network log): Forventet/Optalt/Difference appear only on the variance screen, and only from the count
//    route's response (7-A condition 3, D-769) — the drawer-state read answers { open } only (AC-Z.54).
//  - A close answered COUNT_REQUIRED routes back to the count screen (D-908); DRAWER_STATE_INCONSISTENT
//    shows its messageDa with NO retry loop (a wedged register reaches the support message in ≤ 2 taps
//    from "Luk dagen": tap "Luk dagen", tap "Tæl kassen").
//  - Screen order default (D-914): count first; the Z refusal (err.activeOrder) says what to do with the order.
//  - Danish only; every refusal renders the server's own messageDa (AC-Z.49) in a role="alert" — never a
//    raw code, never a local rewording.
//  - The X and Z screens show the provisional banner while payload.provisional (SPEC 5.1 z.provisional).
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiErrorDto, DrawerCountResponseDto, StoredReportDto, TillApi } from '../../../shared/api';
import { COPY } from '../copy';
import { formatKr } from '../ui/parts';
import { parseKroner } from '../ui/Tender';
import { ReportView } from './ReportView';

export type DayEndStart = 'open' | 'x' | 'close';

type Screen =
  | { kind: 'open' }
  | { kind: 'x'; eventId: string | null; report: StoredReportDto | null }
  | { kind: 'close'; step: 'count' | 'variance' | 'reason' | 'z'; count: DrawerCountResponseDto | null; reason: string | null; report: StoredReportDto | null };

const isApiError = (e: unknown): e is ApiErrorDto =>
  typeof e === 'object' && e !== null && typeof (e as ApiErrorDto).code === 'string' && typeof (e as ApiErrorDto).messageDa === 'string';
const errOf = (e: unknown): ApiErrorDto => (isApiError(e) ? e : { code: 'INTERNAL', messageDa: COPY.genericError });

/** The reason codes' closed list, in SPEC 5.1 order (D-626; no free text exists). */
const REASONS = Object.keys(COPY.deReasons) as (keyof typeof COPY.deReasons)[];

export function DayEnd({ api, start, onDone }: { api: TillApi; start: DayEndStart; onDone(): void }) {
  const [screen, setScreen] = useState<Screen>(
    start === 'open' ? { kind: 'open' } : start === 'x' ? { kind: 'x', eventId: null, report: null } : { kind: 'close', step: 'count', count: null, reason: null, report: null },
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [floatText, setFloatText] = useState('');
  const [countText, setCountText] = useState('');

  const fail = (e: unknown): void => setError(errOf(e).messageDa); // AC-Z.49: the server's Danish text, nothing else

  // ── open drawer ─────────────────────────────────────────────────────────────────────────────
  const openDrawer = async () => {
    const float = parseKroner(floatText);
    if (float === null) {
      setError(COPY.deErr.notCash); // the only local pre-check: the input is not a cash amount at all
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.openDrawer({ floatMinor: float });
      onDone();
    } catch (e) {
      fail(e); // DRAWER_ALREADY_OPEN / NOT_A_CASH_AMOUNT / DRAWER_STATE_INCONSISTENT — no retry loop
    } finally {
      setBusy(false);
    }
  };

  // ── X report (generates, then reads the stored report back) ──────────────────────────────────
  const runX = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const gen = await api.generateX();
      const report = await api.report(gen.eventId);
      setScreen({ kind: 'x', eventId: gen.eventId, report });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }, [api]);

  // Entering the X screen runs the report once (a tap on "X-rapport" is the trigger). A ref, not state:
  // StrictMode runs the effect twice in dev, and two X reports would journal two events.
  const xRan = useRef(false);
  useEffect(() => {
    if (screen.kind === 'x' && !xRan.current) {
      xRan.current = true;
      void runX();
    }
  }, [screen, runX]);

  // ── the close-day flow ───────────────────────────────────────────────────────────────────────
  const submitCount = async () => {
    const counted = parseKroner(countText);
    if (counted === null) {
      setError(COPY.deErr.notCash);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const count = await api.submitCount({ countedMinor: counted });
      // The ONLY place figures enter the UI before a confirm (7-A condition 3). The count screen itself
      // never rendered them.
      setScreen({ kind: 'close', step: 'variance', count, reason: null, report: null });
    } catch (e) {
      fail(e); // DRAWER_NOT_OPEN / NOT_A_CASH_AMOUNT / COUNT_ATTEMPTS_EXHAUSTED / DRAWER_STATE_INCONSISTENT
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (reason: string | null) => {
    setBusy(true);
    setError(null);
    try {
      await api.confirmClose(reason === null ? {} : { reasonCode: reason });
      const z = await api.generateZ();
      const report = await api.report(z.eventId);
      setScreen({ kind: 'close', step: 'z', count: null, reason, report });
    } catch (e) {
      const err = errOf(e);
      if (screen.kind === 'close' && err.code === 'COUNT_REQUIRED') {
        // D-908: the close's answer routes the operator back to the count step.
        setScreen({ kind: 'close', step: 'count', count: null, reason: null, report: null });
        setError(err.messageDa);
      } else if (screen.kind === 'close' && err.code === 'REASON_REQUIRED') {
        // AC-Z.48: the Z (the close) is refused until a reason is picked.
        setScreen({ kind: 'close', step: 'reason', count: screen.count, reason: null, report: null });
        setError(err.messageDa);
      } else if (screen.kind === 'close' && err.code === 'COUNT_STALE') {
        setScreen({ kind: 'close', step: 'count', count: null, reason: null, report: null });
        setError(err.messageDa);
      } else {
        // err.activeOrder says what to do with the order (D-914); DRAWER_STATE_INCONSISTENT is the support message —
        // shown as-is, with NO retry loop.
        fail(e);
      }
    } finally {
      setBusy(false);
    }
  };

  const backToCount = () => setScreen({ kind: 'close', step: 'count', count: null, reason: null, report: null });

  // ── render ───────────────────────────────────────────────────────────────────────────────────
  return (
    <main className="dayend" data-testid="dayend">
      <div className="dayend-head">
        <h2>{screen.kind === 'open' ? COPY.deOpenTitle : screen.kind === 'x' ? COPY.deXTitle : screen.kind === 'close' && screen.step === 'z' ? COPY.deZTitle : COPY.deCloseTitle}</h2>
        <button type="button" className="btn secondary" data-testid="dayend-back" onClick={onDone}>
          {COPY.deBack}
        </button>
      </div>

      {error !== null ? (
        <p className="dayend-error" role="alert" data-testid="dayend-error">
          {error}
        </p>
      ) : null}

      {screen.kind === 'open' ? (
        <section className="dayend-panel" data-testid="de-open" aria-label={COPY.deOpenTitle}>
          <label className="given">
            <span>{COPY.deOpenFloat}</span>
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={floatText}
              aria-invalid={floatText !== '' && parseKroner(floatText) === null}
              data-testid="de-float"
              onChange={(e) => setFloatText(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn primary"
            aria-disabled={busy || parseKroner(floatText) === null}
            data-testid="de-open-submit"
            onClick={() => void openDrawer()}
          >
            {COPY.deOpenSubmit}
          </button>
        </section>
      ) : null}

      {screen.kind === 'x' ? (
        screen.report !== null ? (
          <ReportView report={screen.report} onDone={onDone} />
        ) : (
          <p role="status" data-testid="de-x-loading">{COPY.loading}</p>
        )
      ) : null}

      {screen.kind === 'close' ? (
        screen.step === 'count' ? (
          // The BLIND count screen: no expected figure is rendered anywhere on it (AC-Z.48).
          <section className="dayend-panel" data-testid="de-count" aria-label={COPY.deCountTitle}>
            <h3>{COPY.deCountTitle}</h3>
            <label className="given">
              <span>{COPY.deCountInput}</span>
              <input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={countText}
                aria-invalid={countText !== '' && parseKroner(countText) === null}
                data-testid="de-count-input"
                onChange={(e) => setCountText(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="btn primary"
              aria-disabled={busy || parseKroner(countText) === null}
              data-testid="de-count-submit"
              onClick={() => void submitCount()}
            >
              {COPY.deCountSubmit}
            </button>
          </section>
        ) : screen.step === 'variance' && screen.count !== null ? (
          <section className="dayend-panel" data-testid="de-variance" aria-label={COPY.deCountTitle}>
            <h3>{COPY.deCountTitle}</h3>
            <dl className="amount-rows">
              <div className="amount-row"><dt>{COPY.deExpected}</dt><dd className="num" data-testid="de-expected">{formatKr(screen.count.expectedMinor)}</dd></div>
              <div className="amount-row"><dt>{COPY.deCounted}</dt><dd className="num" data-testid="de-counted">{formatKr((BigInt(screen.count.expectedMinor) + BigInt(screen.count.varianceMinor)).toString())}</dd></div>
              <div className="amount-row"><dt>{COPY.deDiff}</dt><dd className="num" data-testid="de-diff">{formatKr(screen.count.varianceMinor)}</dd></div>
            </dl>
            <div className="foot-row two">
              <button type="button" className="btn secondary" data-testid="de-count-again" onClick={backToCount}>
                {COPY.deCountAgain}
              </button>
              {BigInt(screen.count.varianceMinor) !== 0n ? (
                <button
                  type="button"
                  className="btn secondary"
                  data-testid="de-to-reason"
                  onClick={() => setScreen({ kind: 'close', step: 'reason', count: screen.count, reason: null, report: null })}
                >
                  {COPY.deReasonTitle}
                </button>
              ) : null}
              <button
                type="button"
                className="btn primary"
                aria-disabled={busy}
                data-testid="de-confirm"
                onClick={() => void confirm(screen.reason)}
              >
                {COPY.deConfirmClose}
              </button>
            </div>
          </section>
        ) : screen.step === 'reason' && screen.count !== null ? (
          <section className="dayend-panel" data-testid="de-reason" aria-label={COPY.deReasonTitle}>
            <h3>{COPY.deReasonTitle}</h3>
            <div className="tenders" role="group" aria-label={COPY.deReasonTitle}>
              {REASONS.map((code) => (
                <button
                  key={code}
                  type="button"
                  className={`tender${screen.reason === code ? ' on' : ''}`}
                  aria-pressed={screen.reason === code}
                  data-testid={`de-reason-${code}`}
                  onClick={() => setScreen({ kind: 'close', step: 'reason', count: screen.count, reason: code, report: null })}
                >
                  {screen.reason === code ? <span className="check" aria-hidden="true">✓</span> : null}
                  {COPY.deReasons[code]}
                </button>
              ))}
            </div>
            <div className="foot-row two">
              <button type="button" className="btn secondary" data-testid="de-reason-back" onClick={() => setScreen({ kind: 'close', step: 'variance', count: screen.count, reason: screen.reason, report: null })}>
                {COPY.deBack}
              </button>
              <button
                type="button"
                className="btn primary"
                aria-disabled={busy || screen.reason === null}
                data-testid="de-confirm"
                onClick={() => void confirm(screen.reason)}
              >
                {COPY.deConfirmClose}
              </button>
            </div>
          </section>
        ) : screen.step === 'z' && screen.report !== null ? (
          <ReportView report={screen.report} onDone={onDone} />
        ) : (
          <p role="status">{COPY.loading}</p>
        )
      ) : null}
    </main>
  );
}
