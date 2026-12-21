// The till's order-entry screen (U-K4a): category tabs, the product grid, Variant A's sheet (D-401)
// and the basket. Layout and classes are the prototype's (D-408); every price shown for the order
// comes from TillApi. Tender, finalise, the locked state and the receipt are U-K4b.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ApiErrorDto, OperatorDto, OrderDto, TenderDto, TillApi, TillProductDto, TillViewDto } from '../../../shared/api';
import type { OpenOrdersApi } from '../../../shared/open-orders-api';
import { DayEnd, type DayEndStart } from '../day-end/DayEnd';
import { COPY } from '../copy';
import { Basket } from './Basket';
import { FinalBlock, FinalHead, Receipt, RecordedBlock } from './Final';
import { OpenOrders } from './OpenOrders';
import { Split } from './Split';
import { breakable, categoryStyle, formatKr } from './parts';
import { Sheet } from './Sheet';
import * as S from './sheet-model';
import { NO_TENDER, TenderPanel, type TenderState } from './Tender';
import { roundCashDueDown } from '../../../../../src/checkout/payment';

const TOAST_MS = 2500;
type Toast = { text: string; nonce: number };
type Load = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; view: TillViewDto };

const isApiError = (e: unknown): e is ApiErrorDto => typeof e === 'object' && e !== null && 'messageDa' in e;

export function Till({ api, operator, onLock, onSwitch }: { api: TillApi; operator?: OperatorDto; onLock?: () => void; onSwitch?: () => void }) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [order, setOrder] = useState<OrderDto | null>(null);
  const [cat, setCat] = useState(0);
  const [sheet, setSheet] = useState<S.SheetState | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [nudge, setNudge] = useState(0);
  const [shake, setShake] = useState<string | null>(null);
  // animationend clears the shake; under prefers-reduced-motion there is no animation, so a timer does.
  useEffect(() => {
    if (shake === null) return;
    const h = window.setTimeout(() => setShake(null), 400);
    return () => window.clearTimeout(h);
  }, [shake]);
  const [busy, setBusy] = useState(false);
  const [tender, setTender] = useState<TenderState>(NO_TENDER);
  const [paidWith, setPaidWith] = useState<'cash' | 'card' | null>(null);
  // D-434 (B): recorded in the journal, receipt not available; holds the change from our own tender.
  const [recordedHere, setRecorded] = useState<{ change: string | null; notice?: string } | null>(null);
  // U-T4c: an open order with a notice is sold but cannot be shown. The service keeps the notice, so it survives a new sign-in.
  const notice = order?.noticeDa ?? null;
  const recorded = recordedHere ?? (notice !== null && order?.status === 'open' ? { change: null, notice } : null);
  // U-D12: the day-end screens (Åbn kasse / X-rapport / Luk dagen) replace the main area while open.
  const [dayEnd, setDayEnd] = useState<DayEndStart | null>(null);
  // U-D12 (D-854 review F-6): a cash finalise refused DRAWER_NOT_OPEN offers "Åbn kasse" ONLY after a
  // drawer-state read answered { open: false } without error — never on the code alone (the gate reuses
  // the code for the inconsistent state, whose messageDa is the support text and gets no offer).
  const [openOffer, setOpenOffer] = useState<string | null>(null);
  // U-T9: what staff must do with money the server refused for this screen's order. Over the till until they confirm it.
  const [moneyNotice, setMoneyNotice] = useState<string | null>(null);
  // U-T10a: open orders screen state
  const [showOpenOrders, setShowOpenOrders] = useState(false);
  const [orderLabel, setOrderLabel] = useState<string | null>(null);
  // U-T10b: split screen state
  const [showSplit, setShowSplit] = useState(false);
  const inFlight = useRef(false); // the synchronous guard; `busy` is its rendered twin
  const opener = useRef<HTMLElement | null>(null);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const gridRef = useRef<HTMLElement | null>(null);
  const wasLocked = useRef(false);
  const nonce = useRef(0);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  // U-A7c focus management: after a sign-in the first ready render lands on the till's heading.
  const focused = useRef(false);
  useEffect(() => {
    if (load.kind === 'ready' && !focused.current) {
      focused.current = true;
      headingRef.current?.focus();
    }
  }, [load.kind]);

  // Review S5: when the sheet closes, focus returns to the tile or line that opened it (if still there).
  const sheetOpen = sheet !== null;
  useEffect(() => {
    if (sheetOpen) return;
    const el = opener.current;
    opener.current = null;
    if (el?.isConnected) el.focus();
  }, [sheetOpen]);

  // Review 4: on lock, focus goes to "Næste ordre"; after it, to the first tile.
  const saleNr = order?.status === 'finalised' ? (order.sale?.nr ?? null) : null;
  useEffect(() => {
    if (saleNr !== null) {
      wasLocked.current = true;
      nextRef.current?.focus();
    } else if (wasLocked.current) {
      wasLocked.current = false;
      gridRef.current?.querySelector<HTMLElement>('[data-testid="tile"]')?.focus();
    }
  }, [saleNr]);

  const isRecorded = recorded !== null;
  useEffect(() => {
    if (isRecorded) nextRef.current?.focus();
  }, [isRecorded]);

  const fetchAll = useCallback(() => {
    setLoad({ kind: 'loading' });
    Promise.all([api.view(), api.order()]).then(
      ([view, o]) => {
        setOrder(o);
        setLoad({ kind: 'ready', view });
      },
      () => setLoad({ kind: 'failed' }),
    );
  }, [api]);
  useEffect(fetchAll, [fetchAll]);

  useEffect(() => {
    if (!toast) return;
    const h = window.setTimeout(() => setToast((t) => (t?.nonce === toast.nonce ? null : t)), TOAST_MS);
    return () => window.clearTimeout(h);
  }, [toast]);

  const say = (text: string) => setToast({ text, nonce: ++nonce.current });

  /** One API call at a time (AC-7: a double tap sends one). A refusal shows the service's own Danish text (null: no toast). */
  const call = async <T,>(fn: () => Promise<T>, refusal = (e: ApiErrorDto): string | null => e.messageDa): Promise<T | null> => {
    if (inFlight.current) return null;
    inFlight.current = true;
    setBusy(true);
    try {
      return await fn();
    } catch (e) {
      const text = isApiError(e) ? refusal(e) : COPY.genericError;
      if (text !== null) say(text);
      return null;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const run = async (fn: () => Promise<OrderDto>): Promise<boolean> => {
    const o = await call(fn);
    if (o) setOrder(o);
    return o !== null;
  };

  /** U-T9: the server refused because another order is open there than the one on screen: show that one, with no tender chosen. */
  const showOpenOrder = (e: ApiErrorDto): string => {
    if (e.code === 'ORDER_CHANGED') {
      setTender(NO_TENDER);
      void api.order().then(setOrder, () => undefined);
    }
    return e.messageDa;
  };

  /** A refused payment for an order that is no longer the open one: a declined card has no money to answer for, anything else may. */
  const refusedPayment = (e: ApiErrorDto, t: TenderDto): string | null => {
    const text = showOpenOrder(e);
    if (e.code !== 'ORDER_CHANGED' || (t.method === 'card-manual' && t.confirmation === 'declined')) return text;
    setMoneyNotice(text);
    return null;
  };

  const finalise = async (shown: OrderDto, t: TenderDto) => {
    // R-6: a refusal after the terminal approved the card leaves money taken and no sale; say so.
    // D-434 (B): RECEIPT_MISSING, or ORDER_LOCKED on finalise, means the journal holds this sale but it
    // cannot be shown. Lock the screen on "registered, receipt unavailable" with our own tender's change.
    // FINALISE_REFUSED stays R-6's "not completed" (the core refused before committing, or a retry answers
    // ORDER_LOCKED if it had committed, CHECK_PAYMENT if money was taken); D-557 (U-K5b hand-off).
    const r = await call(() => api.finalise(shown.orderId, t), (e) => {
      if (e.code === 'RECEIPT_MISSING' || e.code === 'ORDER_LOCKED') {
        setRecorded({ change: changeOf(t, shown) });
        setTender(NO_TENDER);
        return null;
      }
      // U-T4c: the order is sold, and this payment is not on the sale, or may not be. No change: it may have to go back.
      if (e.code === 'CHECK_PAYMENT') {
        setRecorded({ change: null, notice: e.messageDa });
        setTender(NO_TENDER);
        return null;
      }
      if (e.code === 'DRAWER_NOT_OPEN') {
        // F-6 (D-854): render the server's messageDa, and offer "Åbn kasse" only if GET /api/drawer
        // answers { open: false } without error. A wedged register (drawer-state-inconsistent) gets the
        // support message alone — no offer, no retry loop.
        void api.drawerState().then(
          (st) => {
            if (!st.open) setOpenOffer(e.messageDa);
          },
          () => undefined,
        );
        return e.messageDa;
      }
      return e.code === 'FINALISE_REFUSED' && t.method === 'card-manual' ? COPY.finaliseRefusedCard : refusedPayment(e, t);
    });
    if (!r) return;
    setOrder(r.order);
    if (r.status === 'declined') {
      say(r.reasonDa);
      setTender((cur) => ({ ...cur, approved: false }));
    } else {
      // A sale that was already there was not paid by this payment, or may not have been: do not say it was.
      setPaidWith(r.order.sale?.replayed !== false ? null : t.method === 'cash' ? 'cash' : 'card');
      setTender(NO_TENDER);
    }
  };

  // FINDINGS must-fix 2: a tap blocked by the open sheet pulses its buttons and says why.
  const blocked = () => {
    setNudge((n) => n + 1);
    say(sheet?.mode === 'edit' ? COPY.toastSheetOpenEdit : COPY.toastSheetOpen);
  };

  // U-T10a: OpenOrders handlers
  const canOO = useCallback(() => (
    typeof api === 'object' &&
    api !== null &&
    'openOrders' in api &&
    typeof (api as Record<string, unknown>).openOrders === 'function' &&
    'park' in api &&
    typeof (api as Record<string, unknown>).park === 'function' &&
    'resume' in api &&
    typeof (api as Record<string, unknown>).resume === 'function' &&
    'newOrder' in api &&
    typeof (api as Record<string, unknown>).newOrder === 'function'
  ), [api]);
  const ooApi = (api as unknown) as TillApi & OpenOrdersApi | null;
  
  const handleOpenOO = useCallback(() => {
    if (canOO()) setShowOpenOrders(true);
  }, [canOO]);
  const handleCloseOO = useCallback(() => setShowOpenOrders(false), []);
  
  const handlePark = useCallback(async () => {
    if (!canOO() || !order || order.lines.length === 0) return;
    try {
      const result = await ooApi!.park();
      setOrderLabel(result.label);
      setOrder({ ...result, label: result.label } as unknown as OrderDto);
      say(`Ordre ${result.label} parkeret`);
      setShowOpenOrders(false);
    } catch (e) {
      const t = isApiError(e) ? e.messageDa : COPY.genericError;
      say(t);
    }
  }, [canOO, ooApi, order, say]);
  
  const handleResume = useCallback(async (id: string) => {
    if (!canOO()) return;
    try {
      const result = await ooApi!.resume(id);
      setOrderLabel(result.label);
      setOrder({ ...result, label: result.label } as unknown as OrderDto);
      say(`Ordre ${result.label} genoptaget`);
    } catch (e) {
      const t = isApiError(e) ? e.messageDa : COPY.genericError;
      say(t);
    }
  }, [canOO, ooApi, say]);
  
  const handleNew = useCallback(async () => {
    if (!canOO()) return;
    try {
      const result = await ooApi!.newOrder();
      setOrderLabel(result.label);
      setOrder({ ...result, label: result.label } as unknown as OrderDto);
      say('Ny ordre startet');
    } catch (e) {
      const t = isApiError(e) ? e.messageDa : COPY.genericError;
      say(t);
    }
  }, [canOO, ooApi, say]);
  
  const handleSwitch = useCallback(async (orderId: string | 'new') => {
    if (orderId === 'new') {
      await handleNew();
    } else {
      await handleResume(orderId);
    }
    setShowOpenOrders(false);
  }, [handleNew, handleResume]);

  // U-T10b: Split handlers
  const canSplit = useCallback(() => (
    typeof api === 'object' &&
    api !== null &&
    'openOrders' in api &&
    typeof (api as Record<string, unknown>).openOrders === 'function' &&
    'takeLeg' in api &&
    typeof (api as Record<string, unknown>).takeLeg === 'function'
  ), [api]);

  const ooSplitApi = (api as unknown) as TillApi & OpenOrdersApi | null;
  
  const handleOpenSplit = useCallback(() => {
    if (canSplit()) setShowSplit(true);
  }, [canSplit]);
  
  const handleCloseSplit = useCallback(() => setShowSplit(false), []);
  const handleSplitDone = useCallback(() => {
    setShowSplit(false);
    // Refresh the order state
    void api.order().then(setOrder, () => undefined);
  }, [api]);

  if (load.kind !== 'ready' || !order) {
    return (
      <main className="till-status">
        <h1 className="sr-only">{COPY.tillName}</h1>
        {load.kind === 'failed' ? (
          <div role="alert">
            <p>{COPY.loadFailed}</p>
            <button type="button" className="btn primary" onClick={fetchAll}>
              {COPY.retry}
            </button>
          </div>
        ) : (
          <p role="status">{COPY.loading}</p>
        )}
      </main>
    );
  }

  const { view } = load;
  const products = new Map(view.categories.flatMap((c) => c.products.map((p) => [p.productId, p] as const)));
  const catIndex = new Map(view.categories.map((c, i) => [c.categoryId, i]));
  const sale = order.status === 'finalised' ? order.sale : null; // D-a12: locked until "Næste ordre"
  const locked = sale !== null || recorded !== null;
  const tapTile = (p: TillProductDto, el: HTMLElement) => {
    if (locked) return say(COPY.toastFinalisedGrid);
    if (sheetOpen) return blocked();
    if (p.available && (p.axes.length > 0 || p.modifierGroups.length > 0)) {
      opener.current = el;
      setNudge(0);
      return setSheet({ ...S.openForAdd(p), openId: ++nonce.current });
    }
    // No choices to make (or unavailable: the service says why).
    void run(() => api.addLine({ productId: p.productId, variantId: p.defaultVariantId, optionIds: S.selectedOptionIds(p, S.openForAdd(p)), quantity: 1 }));
  };

  const tapLine = (orderLineId: string, el: HTMLElement) => {
    if (sale) return say(COPY.toastLockedLine(sale.nr));
    if (recorded) return say(COPY.toastFinalisedGrid);
    if (sheetOpen) return blocked();
    const line = order.lines.find((l) => l.orderLineId === orderLineId);
    const p = line && products.get(line.productId);
    if (line && p) {
      opener.current = el;
      setNudge(0);
      setSheet({ ...S.openForEdit(p, line), openId: ++nonce.current });
    }
  };

  return (
    <div className={`till${locked ? ' final' : ''}`}>
      <header className="topbar">
        <h1 className="brand-name" ref={headingRef} tabIndex={-1}>
          {COPY.tillName}
        </h1>
        {operator ? (
          <div className="operator-bar">
            <span className="operator-name" data-testid="operator" aria-label={`${COPY.operator}: ${operator.displayName}`}>
              {operator.displayName}
            </span>
            {/* U-D12: the day-end entry points on the till screen (SPEC 5.1: Åbn kasse / X-rapport / Luk dagen). */}
            <button type="button" className="btn secondary" data-testid="dayend-open" aria-disabled={dayEnd !== null} onClick={() => setDayEnd('open')}>
              {COPY.deOpenTitle}
            </button>
            <button type="button" className="btn secondary" data-testid="dayend-x" aria-disabled={dayEnd !== null} onClick={() => setDayEnd('x')}>
              {COPY.deXTitle}
            </button>
            <button type="button" className="btn secondary" data-testid="dayend-close" aria-disabled={dayEnd !== null} onClick={() => setDayEnd('close')}>
              {COPY.deCloseTitle}
            </button>
            <button type="button" className="btn secondary" data-testid="lock" onClick={onLock}>
              {COPY.lock}
            </button>
            <button type="button" className="btn secondary" data-testid="switch" onClick={onSwitch}>
              {COPY.switchOperator}
            </button>
            {canOO() && operator && (
              <button
                type="button"
                className="btn secondary"
                data-testid="open-orders"
                onClick={handleOpenOO}
                style={{ minHeight: '44px' }}
              >
                {COPY.openOrders.title}
              </button>
            )}
            {canSplit() && operator && order?.lines.length && order?.lines.length > 0 && (
              <button
                type="button"
                className="btn secondary"
                data-testid="split-bill"
                onClick={handleOpenSplit}
                style={{ minHeight: '44px' }}
              >
                {COPY.split?.title ?? 'Del regning'}
              </button>
            )}
          </div>
        ) : null}
      </header>
      {showOpenOrders && canOO() && (
        <OpenOrders
          api={api}
          operator={operator}
          order={order}
          label={orderLabel}
          onPark={handlePark}
          onSwitch={handleSwitch}
          onClose={handleCloseOO}
        />
      )}
      {showSplit && canSplit() && (
        <Split
          api={api}
          operator={operator}
          order={order}
          onClose={handleCloseSplit}
          onSplitDone={handleSplitDone}
        />
      )}
      {dayEnd !== null ? (
        <DayEnd api={api} start={dayEnd} onDone={() => setDayEnd(null)} />
      ) : (
      <main className="till-main">
        <nav className={`tabs${sheetOpen || locked ? ' locked' : ''}`} aria-label={COPY.categories}>
          {view.categories.map((c, i) => (
            <button
              key={c.categoryId}
              type="button"
              className={`tab${i === cat ? ' on' : ''}`}
              style={categoryStyle(i)}
              aria-pressed={i === cat}
              aria-disabled={sheetOpen || locked}
              onClick={() => (locked ? say(COPY.toastFinalisedGrid) : sheetOpen ? blocked() : setCat(i))}
            >
              {c.shortLabel ?? c.name}
            </button>
          ))}
        </nav>

        <section ref={gridRef} className={`grid${sheetOpen || locked ? ' locked' : ''}`} aria-label={COPY.products}>
          {(view.categories[cat]?.products ?? []).map((p) => (
            <button
              key={p.productId}
              type="button"
              className="tile"
              style={categoryStyle(cat)}
              aria-disabled={sheetOpen || locked || !p.available}
              data-testid="tile"
              onClick={(e) => tapTile(p, e.currentTarget)}
            >
              <TileLabel text={p.shortLabel ?? p.name} />
              <span className="tile-price num">{formatKr(p.basePriceInclMinor)}</span>
            </button>
          ))}
        </section>

        <section className="column" aria-label={COPY.options}>
          {sale ? (
            <Receipt text={sale.receiptText} />
          ) : sheet ? (
            <Sheet
              product={products.get(sheet.productId)!}
              state={sheet}
              nudge={nudge}
              busy={busy}
              shake={shake}
              onChange={(next) => !inFlight.current && setSheet(next)}
              onShake={setShake}
              onBlocked={say}
              onCancel={() => setSheet(null)}
              onCommit={async (p, s) => {
                const variantId = S.variantFor(p, s.axisValueIds)!.variantId;
                const optionIds = S.selectedOptionIds(p, s);
                const ok = await run(() => {
                  if (s.mode === 'add') return api.addLine({ productId: p.productId, variantId, optionIds, quantity: s.quantity });
                  const line = order.lines.find((l) => l.orderLineId === s.orderLineId)!;
                  const change: { quantity?: number; variantId?: string; optionIds?: string[] } = {};
                  if (s.quantity !== line.quantity) change.quantity = s.quantity;
                  if (variantId !== line.variantId) change.variantId = variantId;
                  if (optionIds.join() !== line.optionIds.join()) change.optionIds = optionIds;
                  return Object.keys(change).length ? api.updateLine(line.orderLineId, change) : Promise.resolve(order);
                });
                // Review S4: close only the sheet this commit came from; a newer sheet stays open.
                if (ok) setSheet((cur) => (cur?.openId === s.openId ? null : cur));
              }}
              onRemove={async (s) => {
                if (await run(() => api.removeLine(s.orderLineId!))) setSheet((cur) => (cur?.openId === s.openId ? null : cur));
              }}
            />
          ) : (
            <div className="column-empty" />
          )}
        </section>

        <Basket
          order={order}
          sheet={sheet}
          catIndex={catIndex}
          products={products}
          head={sale ? <FinalHead sale={sale} /> : null}
          onLine={tapLine}
          onClear={() => (sheetOpen ? blocked() : recorded ? say(COPY.toastFinalisedGrid) : void call(() => api.clear(order.orderId), showOpenOrder).then((o) => o && setOrder(o)))}
        >
          {recorded ? (
            <RecordedBlock
              change={recorded.change}
              notice={recorded.notice ?? null}
              busy={busy}
              nextRef={nextRef}
              onNext={async () => {
                if (await run(() => api.next())) setRecorded(null);
              }}
            />
          ) : sale ? (
            <FinalBlock
              sale={sale}
              paidWith={paidWith}
              notice={notice}
              busy={busy}
              nextRef={nextRef}
              onNext={async () => {
                if (await run(() => api.next())) setPaidWith(null);
              }}
            />
          ) : (
            <TenderPanel
              total={order.totalIncl}
              empty={order.lines.length === 0}
              blocked={sheetOpen}
              busy={busy}
              state={tender}
              onChange={setTender}
              onBlocked={blocked}
              onFinalise={(t) => void finalise(order, t)}
              onDeclined={() => void finalise(order, { method: 'card-manual', confirmation: 'declined' })}
            />
          )}
        </Basket>
      </main>
      )}

      {/* U-D12 (F-6, D-854): the "Åbn kasse" offer after a cash finalise was refused DRAWER_NOT_OPEN and the
          drawer-state read answered { open: false } — never on the refusal code alone. */}
      {moneyNotice !== null ? (
        <div className="money-notice" role="alertdialog" aria-modal="true" aria-describedby="money-notice-text" data-testid="money-notice">
          <div>
            <p id="money-notice-text" className="payment-notice">{moneyNotice}</p>
            <button type="button" className="btn primary" autoFocus data-testid="money-notice-done" onClick={() => setMoneyNotice(null)}>
              {COPY.moneyNoticeDone}
            </button>
          </div>
        </div>
      ) : null}
      {openOffer !== null && dayEnd === null ? (
        <div className="dayend-offer" role="alert" data-testid="dayend-offer">
          <span>{openOffer}</span>
          <button
            type="button"
            className="btn primary"
            data-testid="offer-open-drawer"
            onClick={() => {
              setOpenOffer(null);
              setDayEnd('open');
            }}
          >
            {COPY.deOpenTitle}
          </button>
        </div>
      ) : null}

      {/* Review 5: one persistent live region, so the lock is announced the moment it happens. */}
      <div className="sr-only" role="status" aria-live="polite" data-testid="live">
        {sale ? `${COPY.lockedTitle}${sale.change !== null ? ` ${COPY.change} ${formatKr(sale.change)}` : ''}` : ''}
      </div>
      {toast ? (
        <div className="toast" role="status" key={toast.nonce}>
          {toast.text}
        </div>
      ) : null}
    </div>
  );
}

/** D-434 (B): the change the till's own tender implies (display only, D-403); null for card. */
function changeOf(t: TenderDto, order: OrderDto | null): string | null {
  if (t.method !== 'cash' || !order) return null;
  if (t.given === undefined) return '0';
  const change = BigInt(t.given) - roundCashDueDown(BigInt(order.totalIncl)).payableMinor;
  return change >= 0n ? change.toString() : null;
}

/**
 * The prototype's tile label: soft hyphens only (`hyphens: manual`), and a label that would need a
 * third line, or overflow, drops one font step. Re-measured on resize.
 */
function TileLabel({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.classList.remove('small');
      const lines = () => Math.round(el.scrollHeight / parseFloat(getComputedStyle(el).lineHeight));
      if (lines() > 2 || el.scrollWidth > el.clientWidth) el.classList.add('small');
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [text]);
  return (
    <span className="tile-label" ref={ref}>
      {breakable(text)}
    </span>
  );
}
