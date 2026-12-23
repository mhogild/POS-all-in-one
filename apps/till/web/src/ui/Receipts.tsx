// U-T13: reprint receipts — list this register's own sales (GET /api/receipts), re-show any stored
// receipt (GET /api/receipts/:transactionId) and print it. Read-only: no sale write, no approval,
// no post-sale action (D-107 untouched). Market-critic REVIEW S1 ("reprint receipt").
// U-T15: the correction UI (market-critic PLAN P1 item 6, "refund/void UI") — "Annullér bon" per row opens
// the manager-approval dialog (U-T8c's component) and calls the ONE approved correction route
// POST /api/corrections (U-A4b, D-1128; SPEC §4.8 AC-35…AC-39) as a full cancellation: the refund method is
// chosen here, the amount is the original's total from the list (Σ lines = Σ refund tenders, core-enforced),
// the manager tile + PIN ride in the same request (shape 1). No new route, no void/discount (D-107 as narrowed).
// U-T16: "Delvis refundering" per row opens a line picker fed by the NEW read-only route
// GET /api/receipts/:transactionId/lines (the original sale's lineIds, this register's own sales only) and calls
// the SAME one correction route with kind 'partial_refund' — the server recomputes the header as Σ lines.
// Touch targets ≥ 44 px (D-a10). Danish strings in COPY.receipts / COPY.correction.

import { useCallback, useEffect, useState } from 'react';
import type { OperatorDto, ReceiptDto, ReceiptLineDto, ReceiptSummaryDto, TillApi } from '../../../shared/api';
import { uuidv7 } from '../../../../../src/checkout/ids';
import { COPY } from '../copy';
import { getDevicePort } from '../device-port';
import { Receipt } from './Final';
import { ManagerApproval } from './ManagerApproval';
import { formatKr } from './parts';

interface ReceiptsProps {
  api: TillApi;
  operators: readonly OperatorDto[];
  onClose: () => void;
}

/** Approval failures that keep the dialog open (the manager can retry); anything else closes it. */
const RETRYABLE = new Set(['PIN_REJECTED', 'NOT_A_MANAGER', 'EMPLOYEE_LOCKED', 'THROTTLED']);

export function Receipts({ api, operators, onClose }: ReceiptsProps) {
  const [list, setList] = useState<readonly ReceiptSummaryDto[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [shown, setShown] = useState<ReceiptDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<ReceiptSummaryDto | null>(null);
  const [refundMethod, setRefundMethod] = useState<'cash' | 'card-manual'>('cash');
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [approvalError, setApprovalError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // U-T16: partial-refund mode — 'full' is U-T15's flow; 'partial' adds the line picker.
  const [mode, setMode] = useState<'full' | 'partial'>('full');
  const [origLines, setOrigLines] = useState<readonly ReceiptLineDto[] | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [linesErr, setLinesErr] = useState<string | null>(null);

  const refresh = useCallback(() => {
    api
      .receipts()
      .then((r) => setList(r.receipts))
      .catch((e: unknown) => setErr((e as { messageDa?: string } | undefined)?.messageDa ?? COPY.genericError));
  }, [api]);

  useEffect(() => {
    let live = true;
    api
      .receipts()
      .then((r) => {
        if (live) setList(r.receipts);
      })
      .catch((e: unknown) => {
        if (live) setErr((e as { messageDa?: string } | undefined)?.messageDa ?? COPY.genericError);
      });
    return () => {
      live = false;
    };
  }, [api]);

  const reprint = async (transactionId: string) => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      setShown(await api.receipt(transactionId));
    } catch (e) {
      setErr((e as { messageDa?: string } | undefined)?.messageDa ?? COPY.genericError);
    } finally {
      setBusy(false);
    }
  };

  const openCancel = (r: ReceiptSummaryDto, m: 'full' | 'partial') => {
    if (busy) return;
    setDone(null);
    setErr(null);
    setApprovalError(null);
    setApprovalOpen(false);
    setCancelTarget(r);
    setMode(m);
    setOrigLines(null);
    setSelected(new Set());
    setLinesErr(null);
    if (m === 'partial') {
      // U-T16: fetch the original's lines (the new read-only route) for the picker.
      api
        .receiptLines(r.transactionId)
        .then((res) => setOrigLines(res.lines))
        .catch((e: unknown) => setLinesErr((e as { messageDa?: string } | undefined)?.messageDa ?? COPY.genericError));
    }
  };

  const closeCancel = () => {
    setCancelTarget(null);
    setApprovalOpen(false);
    setApprovalError(null);
    setOrigLines(null);
    setSelected(new Set());
    setLinesErr(null);
  };

  // U-T16: the selected lines' Σ (the partial refund's amount and header — the server recomputes it too).
  const selectedTotal = (origLines ?? [])
    .filter((l) => selected.has(l.lineId))
    .reduce((sum, l) => sum + BigInt(l.lineAmntInMinor), 0n);

  const toggleLine = (lineId: string) => {
    const next = new Set(selected);
    if (next.has(lineId)) next.delete(lineId);
    else next.add(lineId);
    setSelected(next);
    setLinesErr(null);
  };

  // U-T15: the full cancellation — one refund leg for the original's total, manager tile + PIN in the same
  // request. eventId is minted here (UUID v7) and is the service's dedup key (AC-38).
  // U-T16: the partial refund — the selected original lines (by their lineIds) and one refund leg for their Σ.
  const submitCorrection = async (managerEmployeeId: string, managerPin: string) => {
    if (!cancelTarget || busy) return;
    if (mode === 'partial' && selected.size === 0) {
      setLinesErr(COPY.correction.noLines);
      return;
    }
    setBusy(true);
    setApprovalError(null);
    try {
      const partial = mode === 'partial'
        ? (origLines ?? []).filter((l) => selected.has(l.lineId)).map((l) => ({
            correctsLineId: l.lineId,
            lineAmntInMinor: l.lineAmntInMinor,
            lineAmntExMinor: l.lineAmntExMinor,
            ...(l.qnt !== null ? { qnt: l.qnt } : {}),
          }))
        : undefined;
      const res = await api.correct({
        eventId: uuidv7(),
        correctsTransactionId: cancelTarget.transactionId,
        kind: mode === 'partial' ? 'partial_refund' : 'full_cancellation',
        ...(partial !== undefined ? { lines: partial } : {}),
        payments: [{ type: refundMethod, amountMinor: (mode === 'partial' ? selectedTotal : BigInt(cancelTarget.totalIncl)).toString() }],
        approver: { employeeId: managerEmployeeId, pin: managerPin },
      });
      setShown({ transactionId: res.transactionId, receiptText: res.receiptText });
      setDone(`${mode === 'partial' ? COPY.correction.partialDone : COPY.correction.done} (Bon nr. ${cancelTarget.nr} → ${res.nr})`);
      setCancelTarget(null);
      setApprovalOpen(false);
      refresh();
    } catch (e) {
      const code = (e as { code?: string } | undefined)?.code ?? '';
      const messageDa = (e as { messageDa?: string } | undefined)?.messageDa ?? COPY.genericError;
      if (RETRYABLE.has(code)) {
        setApprovalError(messageDa); // keep the dialog open; the manager can retry (AC-39)
      } else {
        setCancelTarget(null);
        setApprovalOpen(false);
        setErr(messageDa);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="receipts" role="dialog" aria-modal="true" aria-labelledby="receipts-title">
      <header className="receipts-header">
        <h1 id="receipts-title" data-testid="receipts-title">{COPY.receipts.title}</h1>
        <button
          type="button"
          className="btn secondary"
          onClick={onClose}
          style={{ minHeight: '44px', minWidth: '44px' }}
          data-testid="receipts-close"
        >
          {COPY.deBack}
        </button>
      </header>

      <main>
        {err !== null && (
          <div role="alert" data-testid="receipts-error">{err}</div>
        )}
        {done !== null && (
          <div role="status" data-testid="correction-done">{done}</div>
        )}
        {list === null ? (
          <p role="status">{COPY.receipts.loadingList}</p>
        ) : list.length === 0 ? (
          <p data-testid="receipts-empty">{COPY.receipts.empty}</p>
        ) : (
          <ul className="receipts-list">
            {list.map((r) => (
              <li key={r.transactionId}>
                <div className="receipts-row">
                  <span data-testid={`receipt-nr-${r.nr}`}>Bon nr. {r.nr}</span>
                  <span data-testid="receipt-time">{r.date} {r.time}</span>
                  <span className="num" data-testid="receipt-total">{formatKr(r.totalIncl)}</span>
                  <button
                    type="button"
                    className="btn secondary"
                    style={{ minHeight: '44px' }}
                    data-testid={`receipt-reprint-${r.nr}`}
                    aria-disabled={busy}
                    onClick={() => void reprint(r.transactionId)}
                  >
                    {COPY.receipts.reprint}
                  </button>
                  <button
                    type="button"
                    className="btn secondary"
                    style={{ minHeight: '44px' }}
                    data-testid={`receipt-cancel-${r.nr}`}
                    aria-disabled={busy}
                    onClick={() => openCancel(r, 'full')}
                  >
                    {COPY.correction.cancel}
                  </button>
                  <button
                    type="button"
                    className="btn secondary"
                    style={{ minHeight: '44px' }}
                    data-testid={`receipt-partial-${r.nr}`}
                    aria-disabled={busy}
                    onClick={() => openCancel(r, 'partial')}
                  >
                    {COPY.correction.partial}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {shown !== null && (
          <section className="receipts-shown" aria-label={COPY.receipt}>
            <Receipt text={shown.receiptText} />
            <button
              type="button"
              className="btn primary"
              style={{ minHeight: '44px' }}
              data-testid="receipt-print"
              onClick={() => {
                // U-H4 (AC-D.8): print goes through the device port — USB printer when selected,
                // browser fallback otherwise. A failed print never touches the sale.
                void getDevicePort().print(shown.receiptText).catch(() => setErr(COPY.hardware.printFailed));
              }}
            >
              {COPY.receipts.print}
            </button>
          </section>
        )}
      </main>

      {cancelTarget !== null && (
        <section className="correction-method" aria-label={COPY.correction.chooseMethod}>
          <p>{COPY.correction.chooseMethod} <strong data-testid="correction-target">Bon nr. {cancelTarget.nr} ({formatKr(cancelTarget.totalIncl)})</strong></p>
          {mode === 'partial' && (
            <div className="partial-lines" data-testid="partial-lines">
              <p>{COPY.correction.pickLines}</p>
              {linesErr !== null && (
                <div role="alert" data-testid="partial-lines-error">{linesErr}</div>
              )}
              {origLines === null ? (
                <p role="status">{COPY.correction.loadingLines}</p>
              ) : (
                <ul>
                  {origLines.map((l) => (
                    <li key={l.lineId}>
                      <label style={{ minHeight: '44px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <input
                          type="checkbox"
                          style={{ minHeight: '44px', minWidth: '44px' }}
                          data-testid={`partial-line-${l.lineId}`}
                          checked={selected.has(l.lineId)}
                          onChange={() => toggleLine(l.lineId)}
                        />
                        <span>{l.nr}. {l.description ?? l.lineId} — {formatKr(l.lineAmntInMinor)}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              <p>{COPY.correction.selectedTotal} <strong className="num" data-testid="partial-total">{formatKr(selectedTotal.toString())}</strong></p>
            </div>
          )}
          <div role="group" aria-label={COPY.correction.chooseMethod}>
            <button
              type="button"
              className={refundMethod === 'cash' ? 'btn primary' : 'btn secondary'}
              style={{ minHeight: '44px' }}
              data-testid="correction-method-cash"
              aria-pressed={refundMethod === 'cash'}
              onClick={() => setRefundMethod('cash')}
            >
              {COPY.correction.methodCash}
            </button>
            <button
              type="button"
              className={refundMethod === 'card-manual' ? 'btn primary' : 'btn secondary'}
              style={{ minHeight: '44px' }}
              data-testid="correction-method-card"
              aria-pressed={refundMethod === 'card-manual'}
              onClick={() => setRefundMethod('card-manual')}
            >
              {COPY.correction.methodCard}
            </button>
            <button
              type="button"
              className="btn primary"
              style={{ minHeight: '44px' }}
              data-testid="correction-continue"
              onClick={() => {
                if (mode === 'partial' && selected.size === 0) {
                  setLinesErr(COPY.correction.noLines);
                  return;
                }
                setApprovalError(null);
                setApprovalOpen(true);
              }}
            >
              {mode === 'partial' ? COPY.correction.partialTitle : COPY.correction.confirmTitle}
            </button>
          </div>
        </section>
      )}

      <ManagerApproval
        isOpen={approvalOpen && cancelTarget !== null}
        onClose={closeCancel}
        onApprove={(id, pin) => void submitCorrection(id, pin)}
        title={mode === 'partial' ? COPY.correction.partialTitle : COPY.correction.confirmTitle}
        message={cancelTarget !== null
          ? (mode === 'partial'
            ? `${COPY.correction.partialMessage} Bon nr. ${cancelTarget.nr}: ${formatKr(selectedTotal.toString())}.`
            : `${COPY.correction.confirmMessage} Bon nr. ${cancelTarget.nr} (${formatKr(cancelTarget.totalIncl)}).`)
          : ''}
        operators={operators}
        externalError={approvalError}
      />
    </div>
  );
}
