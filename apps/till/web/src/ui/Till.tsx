// The till's order-entry screen (U-K4a): category tabs, the product grid, Variant A's sheet (D-401)
// and the basket. Layout and classes are the prototype's (D-408); every price shown for the order
// comes from TillApi. Tender, finalise, the locked state and the receipt are U-K4b.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ApiErrorDto, OperatorDto, OrderDto, TenderDto, TillApi, TillProductDto, TillViewDto } from '../../../shared/api';
import type { OpenOrdersApi } from '../../../shared/open-orders-api';
import { fetchTiles } from '../api/session';
import { DayEnd, type DayEndStart } from '../day-end/DayEnd';
import { getDevicePort } from '../device-port';
import { canKitchen, Kitchen } from '../kitchen/Kitchen';
import { COPY } from '../copy';
import { Basket } from './Basket';
import { FinalBlock, FinalHead, Receipt, RecordedBlock } from './Final';
import { ManagerApproval } from './ManagerApproval';
import { OpenOrders } from './OpenOrders';
import { Hardware } from './Hardware';
import { Receipts } from './Receipts';
import { Split } from './Split';
import { Stock } from './Stock';
import { breakable, categoryStyle, formatKr } from './parts';
import { Sheet } from './Sheet';
import * as S from './sheet-model';
import { useScanListener } from './useScanListener';
import { NO_TENDER, TenderPanel, type TenderState } from './Tender';
import { roundCashDueDown } from '../../../../../src/checkout/payment';

const TOAST_MS = 2500;
type Toast = { text: string; nonce: number };
type Load = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; view: TillViewDto };

const isApiError = (e: unknown): e is ApiErrorDto => typeof e === 'object' && e !== null && 'messageDa' in e;

export function Till({ api, operator, onLock, onSwitch, onKdsOpenChange }: { api: TillApi; operator?: OperatorDto; onLock?: () => void; onSwitch?: () => void; onKdsOpenChange?: (open: boolean) => void }) {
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
  // U-T13: reprint receipts screen state
  const [showReceipts, setShowReceipts] = useState(false);
  // U-T14: 86-item (Varer) screen state
  const [showStock, setShowStock] = useState(false);
  // U-H4 (item 12): the Hardware settings screen state
  const [showHardware, setShowHardware] = useState(false);
  const [orderLabel, setOrderLabel] = useState<string | null>(null);
  // U-T10b: split screen state
  const [showSplit, setShowSplit] = useState(false);
  // U-K4 (item 8): the KDS overlay state; reported up so App's idle timer can opt out while open (D-1466/AC-K.12)
  const [showKitchen, setShowKitchen] = useState(false);
  const handleOpenKitchen = useCallback(() => {
    setShowKitchen(true);
    onKdsOpenChange?.(true);
  }, [onKdsOpenChange]);
  const handleCloseKitchen = useCallback(() => {
    setShowKitchen(false);
    onKdsOpenChange?.(false);
  }, [onKdsOpenChange]);
  // U-T8c: manager approval dialog state
  const [showManagerApproval, setShowManagerApproval] = useState(false);
  const [approvalError, setApprovalError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<{
    type: 'update' | 'remove' | 'clear' | 'close-unpaid';
    orderLineId?: string;
    orderId?: string;
    quantity?: number;
    priceVatId?: string;
    change?: { quantity?: number; variantId?: string; optionIds?: string[] };
  } | null>(null);
  // U-T8c: available managers/operators for approval
  const [operators, setOperators] = useState<readonly OperatorDto[]>([]);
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

  // U-T8c: fetch staff tiles and convert to operators for the approval dialog
  useEffect(() => {
    fetchTiles().then(
      (tiles) => {
        // Map StaffTileDto to OperatorDto - tiles don't carry role, so we need to determine managers
        // For the fake and e2e, the manager is "Leder D." with employeeId that has PIN 830516
        // In production, the server marks managers via the session endpoint
        // Since tiles don't have role, we'll fetch the session to get the current operator's role
        // and use the tiles for the dropdown. For approval, we need managers only.
        // The spec says to map tiles to OperatorDto - we'll list all staff as potential managers
        // since the server will validate the PIN and role anyway.
        const ops = tiles.map((t) => ({
          employeeId: t.employeeId,
          displayName: t.displayName,
          // Default to staff; the server will reject non-managers
          // In e2e, the manager tile should have the known dev manager
          role: 'staff' as const,
        }));
        setOperators(ops);
      },
      () => {
        // If fetching tiles fails, leave operators empty
        // The approve button will be disabled
      },
    );
  }, []);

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
      const apiErr = isApiError(e) ? e : null;
      // U-T8c: if authority is required and we have approval capability, rethrow so the caller's
      // catch opens the approval dialog (only the line-change/clear/close-unpaid routes can
      // return this code, and all their call sites catch it; no toast here).
      if (apiErr?.code === 'authority-required' && canApprove()) {
        throw e;
      }
      const text = apiErr ? refusal(apiErr) : COPY.genericError;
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

  // U-H3 (item 12): a keyboard-wedge scan (AC-D.3) looks the code up (U-H1's `GET /api/catalogue/lookup`)
  // and adds the hit as one line with the product's default options. A miss shows the Danish no-match
  // line; an udsolgt product (AC-D.2) shows the service's PRODUCT_UNAVAILABLE text — the scanner is a
  // reader, not a bypass. A burst while a sale is locked is refused like a grid tap.
  const handleScan = async (code: string): Promise<void> => {
    if (order?.status === 'finalised' || recordedHere !== null || order?.noticeDa != null) return say(COPY.toastFinalisedGrid);
    const hit = await call(() => api.lookup(code), () => COPY.scanNoMatch);
    if (!hit) return;
    if (!hit.available) return say(COPY.productUnavailable);
    const optionIds = hit.optionGroups.flatMap((g) => g.options.filter((o) => o.isDefault && o.available).map((o) => o.optionId));
    await run(() => api.addLine({ productId: hit.productId, variantId: hit.variantId, optionIds, quantity: 1 }));
  };
  useScanListener(handleScan);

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
      // U-H5 (item 12, AC-D.9): ONE drawer kick per finalised CASH sale, after the sale is journalled —
      // never per payment leg (only the finalising call returns 'finalised'), never on card/manual.
      // Journal-first: a failed kick is logged and said, it never fails the sale.
      if (r.status === 'finalised' && t.method === 'cash') {
        void getDevicePort().openDrawer().catch((e: unknown) => {
          console.error('drawer kick failed', e);
          say(COPY.hardware.drawerFailed);
        });
      }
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

  // U-T8c: Check if api has approval methods and we have operators to approve
  const canApprove = useCallback(() => (
    typeof api === 'object' &&
    api !== null &&
    'changeLineWithApproval' in api &&
    typeof (api as Record<string, unknown>).changeLineWithApproval === 'function' &&
    'clearWithApproval' in api &&
    typeof (api as Record<string, unknown>).clearWithApproval === 'function' &&
    operators.length > 0
  ), [api, operators.length]);

  // U-T8b: Check if api has closeUnpaid
  const canCloseUnpaid = useCallback(() => (
    typeof api === 'object' &&
    api !== null &&
    'closeUnpaid' in api &&
    typeof (api as Record<string, unknown>).closeUnpaid === 'function'
  ), [api]);

  // U-T8c: Manager approval handlers - DECLARED FIRST so they can be used by other handlers
  const handleOpenApproval = useCallback((action: typeof pendingAction) => {
    setPendingAction(action);
    setShowManagerApproval(true);
    setApprovalError(null);
  }, []);

  const handleCloseApproval = useCallback(() => {
    setShowManagerApproval(false);
    setPendingAction(null);
    setApprovalError(null);
    // PIN state is cleared internally by ManagerApproval component on close
  }, []);

  const handleApprove = useCallback(async (managerEmployeeId: string, managerPin: string) => {
    if (!pendingAction || !canApprove()) return;
    
    setBusy(true);
    try {
      const ooApi = api as unknown as TillApi & OpenOrdersApi;
      
      if (pendingAction.type === 'remove' && pendingAction.orderLineId) {
        const req = {
          orderLineId: pendingAction.orderLineId,
          changeKind: 'remove' as const,
          managerEmployeeId,
          managerPin,
        };
        await ooApi.changeLineWithApproval(req);
      } else if (pendingAction.type === 'update' && pendingAction.orderLineId && pendingAction.change) {
        const req: {
          orderLineId: string;
          changeKind: 'update';
          managerEmployeeId: string;
          managerPin: string;
          quantity?: string;
          priceVatId?: string;
        } = {
          orderLineId: pendingAction.orderLineId,
          changeKind: 'update',
          managerEmployeeId,
          managerPin,
        };
        if (pendingAction.change.quantity !== undefined) {
          // The approval route's strict parser takes quantity as a decimal string "N.000000" (QNT), not a bare integer
          req.quantity = `${pendingAction.change.quantity}.000000`;
        }
        if (pendingAction.change.variantId !== undefined) {
          req.priceVatId = pendingAction.change.variantId;
        }
        await ooApi.changeLineWithApproval(req);
      } else if (pendingAction.type === 'clear') {
        const req = {
          managerEmployeeId,
          managerPin,
        };
        await ooApi.clearWithApproval(req);
      } else if (pendingAction.type === 'close-unpaid' && pendingAction.orderId) {
        const req = {
          managerEmployeeId,
          managerPin,
        };
        await ooApi.closeUnpaid(pendingAction.orderId, req);
        say(COPY.closeUnpaid.success);
      }
      
      // Refresh order and close dialog
      const freshOrder = await api.order();
      setOrder(freshOrder);
      setShowManagerApproval(false);
      setPendingAction(null);
      setApprovalError(null);
      
      // For close-unpaid, also refresh the open orders list if visible
      if (pendingAction.type === 'close-unpaid') {
        await fetchAll();
      }
    } catch (e) {
      const errMsg = isApiError(e) ? e.messageDa : COPY.genericError;
      setApprovalError(errMsg);
      // Don't close the dialog on wrong PIN - but do clear the PIN state
      // The dialog stays open so user can retry
    } finally {
      setBusy(false);
    }
  }, [pendingAction, api, canApprove, say, load]);

  // U-T8b: Handle close-unpaid for the active order
  const handleCloseUnpaid = useCallback(async () => {
    if (!canCloseUnpaid() || !order || order.lines.length === 0) return;
    
    // Open approval dialog for close-unpaid on the current order
    handleOpenApproval({ type: 'close-unpaid', orderId: order.orderId });
  }, [canCloseUnpaid, order, handleOpenApproval]);

  // U-T8b: Handle close-unpaid for a specific parked order
  const handleCloseParkedOrderUnpaid = useCallback(async (orderId: string) => {
    if (!canCloseUnpaid()) return;
    
    // Open approval dialog for close-unpaid on a parked order
    handleOpenApproval({ type: 'close-unpaid', orderId });
  }, [canCloseUnpaid, handleOpenApproval]);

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
            <button
              type="button"
              className="btn secondary"
              data-testid="receipts-open"
              onClick={() => setShowReceipts(true)}
              style={{ minHeight: '44px' }}
            >
              {COPY.receipts.title}
            </button>
            <button
              type="button"
              className="btn secondary"
              data-testid="stock-open"
              onClick={() => setShowStock(true)}
              style={{ minHeight: '44px' }}
            >
              {COPY.stock.title}
            </button>
            <button
              type="button"
              className="btn secondary"
              data-testid="hardware-open"
              onClick={() => setShowHardware(true)}
              style={{ minHeight: '44px' }}
            >
              {COPY.hardware.title}
            </button>
            {canKitchen(api) && (
              <button
                type="button"
                className="btn secondary"
                data-testid="kds-open"
                onClick={handleOpenKitchen}
                style={{ minHeight: '44px' }}
              >
                {COPY.kitchen.open}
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
            {canCloseUnpaid() && operator && order && order.lines.length > 0 && (
              <button
                type="button"
                className="btn secondary"
                data-testid="close-unpaid"
                onClick={handleCloseUnpaid}
                style={{ minHeight: '44px' }}
              >
                {COPY.closeUnpaid.button}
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
          onCloseUnpaid={handleCloseParkedOrderUnpaid}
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
      {showReceipts && (
        // U-T15: the receipts screen's "Annullér bon" reuses the U-T8c staff tiles for the approval dialog.
        <Receipts api={api} operators={operators} onClose={() => setShowReceipts(false)} />
      )}
      {showStock && load.kind === 'ready' && (
        <Stock api={api} view={load.view} onChanged={fetchAll} onClose={() => setShowStock(false)} />
      )}
      {showHardware && (
        <Hardware onClose={() => setShowHardware(false)} />
      )}
      {showKitchen && canKitchen(api) && (
        <Kitchen api={api} onClose={handleCloseKitchen} />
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
                try {
                  if (s.mode === 'add') {
                    const ok = await run(() => api.addLine({ productId: p.productId, variantId, optionIds, quantity: s.quantity }));
                    if (ok) setSheet((cur) => (cur?.openId === s.openId ? null : cur));
                  } else {
                    const line = order.lines.find((l) => l.orderLineId === s.orderLineId)!;
                    const change: { quantity?: number; variantId?: string; optionIds?: string[] } = {};
                    if (s.quantity !== line.quantity) change.quantity = s.quantity;
                    if (variantId !== line.variantId) change.variantId = variantId;
                    if (optionIds.join() !== line.optionIds.join()) change.optionIds = optionIds;
                    if (Object.keys(change).length > 0) {
                      const result = await api.updateLine(line.orderLineId, change);
                      setOrder(result);
                      setSheet((cur) => (cur?.openId === s.openId ? null : cur));
                    } else {
                      setSheet((cur) => (cur?.openId === s.openId ? null : cur));
                    }
                  }
                } catch (e) {
                  const apiErr = isApiError(e) ? e : null;
                  if (apiErr?.code === 'authority-required' && canApprove()) {
                    const line = order.lines.find((l) => l.orderLineId === s.orderLineId)!;
                    const change: { quantity?: number; variantId?: string; optionIds?: string[] } = {};
                    if (s.quantity !== line.quantity) change.quantity = s.quantity;
                    if (variantId !== line.variantId) change.variantId = variantId;
                    if (optionIds.join() !== line.optionIds.join()) change.optionIds = optionIds;
                    handleOpenApproval({
                      type: 'update',
                      orderLineId: line.orderLineId,
                      change,
                    });
                  } else {
                    const text = isApiError(e) ? e.messageDa : COPY.genericError;
                    say(text);
                  }
                }
              }}
              onRemove={async (s) => {
                try {
                  if (await run(() => api.removeLine(s.orderLineId!))) {
                    setSheet((cur) => (cur?.openId === s.openId ? null : cur));
                  }
                } catch (e) {
                  const apiErr = isApiError(e) ? e : null;
                  if (apiErr?.code === 'authority-required' && canApprove()) {
                    handleOpenApproval({
                      type: 'remove',
                      orderLineId: s.orderLineId ?? undefined,
                    });
                  } else {
                    const text = isApiError(e) ? e.messageDa : COPY.genericError;
                    say(text);
                  }
                }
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
          onClear={async () => {
            if (sheetOpen) return blocked();
            if (recorded) return say(COPY.toastFinalisedGrid);
            try {
              await call(() => api.clear(order.orderId), showOpenOrder);
              const freshOrder = await api.order();
              setOrder(freshOrder);
            } catch (e) {
              const apiErr = isApiError(e) ? e : null;
              if (apiErr?.code === 'authority-required' && canApprove()) {
                handleOpenApproval({ type: 'clear' });
              } else {
                const text = isApiError(e) ? e.messageDa : COPY.genericError;
                say(text);
              }
            }
          }}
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

      {/* U-T8c: Manager approval dialog for line changes on foreign lines */}
      {canApprove() && (
        <ManagerApproval
          isOpen={showManagerApproval}
          onClose={handleCloseApproval}
          onApprove={handleApprove}
          title={COPY.managerApproval.title}
          message={pendingAction?.type === 'close-unpaid' ? COPY.closeUnpaid.message : COPY.managerApproval.message}
          externalError={approvalError}
          operators={operators}
        />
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
