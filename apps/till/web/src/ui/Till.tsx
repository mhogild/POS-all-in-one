// The till's order-entry screen (U-K4a): category tabs, the product grid, Variant A's sheet (D-401)
// and the basket. Layout and classes are the prototype's (D-408); every price shown for the order
// comes from TillApi. Tender, finalise, the locked state and the receipt are U-K4b.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { QUANTITY_MAX } from '../../../../../src/checkout/types';
import type { ApiErrorDto, OrderDto, TillApi, TillModifierGroupDto, TillProductDto, TillViewDto } from '../../../shared/api';
import { COPY } from '../copy';
import { Stepper, breakable, categoryStyle, formatDelta, formatKr } from './parts';
import * as S from './sheet';

const TOAST_MS = 2500;
type Toast = { text: string; nonce: number };
type Load = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; view: TillViewDto };

const isApiError = (e: unknown): e is ApiErrorDto => typeof e === 'object' && e !== null && 'messageDa' in e;

export function Till({ api }: { api: TillApi }) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [order, setOrder] = useState<OrderDto | null>(null);
  const [cat, setCat] = useState(0);
  const [sheet, setSheet] = useState<S.SheetState | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [nudge, setNudge] = useState(0);
  const [shake, setShake] = useState<{ id: string; nonce: number } | null>(null);
  const busy = useRef(false);
  const nonce = useRef(0);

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

  /** One API call at a time; a refusal is shown as the service's own Danish text. */
  const run = async (fn: () => Promise<OrderDto>): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    try {
      setOrder(await fn());
      return true;
    } catch (e) {
      say(isApiError(e) ? e.messageDa : COPY.loadFailed);
      return false;
    } finally {
      busy.current = false;
    }
  };

  // FINDINGS must-fix 2: a tap blocked by the open sheet pulses its buttons and says why.
  const blocked = () => {
    setNudge((n) => n + 1);
    say(COPY.toastSheetOpen);
  };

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
  const sheetOpen = sheet !== null;

  const tapTile = (p: TillProductDto) => {
    if (sheetOpen) return blocked();
    if (p.available && (p.axes.length > 0 || p.modifierGroups.length > 0)) {
      setNudge(0);
      return setSheet(S.openForAdd(p));
    }
    // No choices to make (or unavailable: the service says why).
    void run(() => api.addLine({ productId: p.productId, variantId: p.defaultVariantId, optionIds: S.selectedOptionIds(p, S.openForAdd(p)), quantity: 1 }));
  };

  const tapLine = (orderLineId: string) => {
    if (sheetOpen) return blocked();
    const line = order.lines.find((l) => l.orderLineId === orderLineId);
    const p = line && products.get(line.productId);
    if (line && p) {
      setNudge(0);
      setSheet(S.openForEdit(p, line));
    }
  };

  return (
    <div className="till">
      <header className="topbar">
        <h1 className="brand-name">{COPY.tillName}</h1>
      </header>
      <main className="till-main">
        <nav className={`tabs${sheetOpen ? ' locked' : ''}`} aria-label={COPY.categories}>
          {view.categories.map((c, i) => (
            <button
              key={c.categoryId}
              type="button"
              className={`tab${i === cat ? ' on' : ''}`}
              style={categoryStyle(i)}
              aria-pressed={i === cat}
              aria-disabled={sheetOpen}
              onClick={() => (sheetOpen ? blocked() : setCat(i))}
            >
              {c.shortLabel ?? c.name}
            </button>
          ))}
        </nav>

        <section className={`grid${sheetOpen ? ' locked' : ''}`} aria-label={COPY.products}>
          {(view.categories[cat]?.products ?? []).map((p) => (
            <button
              key={p.productId}
              type="button"
              className="tile"
              style={categoryStyle(cat)}
              aria-disabled={sheetOpen || !p.available}
              data-testid="tile"
              onClick={() => tapTile(p)}
            >
              <TileLabel text={p.shortLabel ?? p.name} />
              <span className="tile-price num">{formatKr(p.basePriceInclMinor)}</span>
            </button>
          ))}
        </section>

        <section className="column" aria-label={COPY.options}>
          {sheet ? (
            <Sheet
              product={products.get(sheet.productId)!}
              state={sheet}
              nudge={nudge}
              shake={shake}
              onChange={setSheet}
              onShake={(id) => setShake({ id, nonce: ++nonce.current })}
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
                if (ok) setSheet(null);
              }}
              onRemove={async (id) => {
                if (await run(() => api.removeLine(id))) setSheet(null);
              }}
            />
          ) : (
            <div className="column-empty" />
          )}
        </section>

        <Basket order={order} sheet={sheet} catIndex={catIndex} products={products} onLine={tapLine} onClear={() => (sheetOpen ? blocked() : void run(() => api.clear()))} />
      </main>

      {toast ? (
        <div className="toast" role="status" key={toast.nonce}>
          {toast.text}
        </div>
      ) : null}
    </div>
  );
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

interface SheetProps {
  product: TillProductDto;
  state: S.SheetState;
  nudge: number;
  shake: { id: string; nonce: number } | null;
  onChange(s: S.SheetState): void;
  onShake(optionId: string): void;
  onBlocked(text: string): void;
  onCancel(): void;
  onCommit(p: TillProductDto, s: S.SheetState): void;
  onRemove(orderLineId: string): void;
}

function Sheet({ product: p, state: s, nudge, shake, onChange, onShake, onBlocked, onCancel, onCommit, onRemove }: SheetProps) {
  const headRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headRef.current?.focus(), [s.productId, s.orderLineId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const unit = S.previewUnit(p, s);
  const block = S.blocker(p, s);
  const commit = () => (block ? onBlocked(block.messageDa) : onCommit(p, s));
  const toggle = (g: TillModifierGroupDto, optionId: string) => {
    const r = S.toggleOption(g, s, optionId);
    if (r.kind === 'changed') onChange(r.state);
    else if (r.kind === 'rejected-max') onShake(optionId);
  };

  return (
    <div className={`panel sheet${s.mode === 'edit' ? ' edit' : ''}`} role="region" aria-label={p.name} data-testid="sheet">
      <h2 className="panel-head" ref={headRef} tabIndex={-1}>
        <span className="panel-title">{p.name}</span>
        <span className="panel-price num">{formatKr(unit)}</span>
      </h2>
      <div className="panel-body">
        <div className="groups">
          {p.axes.map((axis, a) => (
            <ChipGroup key={axis.axisId} id={axis.axisId} label={axis.name} hint={null} missing={false}>
              {axis.values.map((v) => {
                const on = s.axisValueIds[a] === v.valueId;
                const enabled = S.axisValueEnabled(p, s, a, v.valueId);
                return (
                  <Chip key={v.valueId} on={on} disabled={!enabled} label={v.shortLabel ?? v.name} delta="" shaking={false} onClick={() => onChange(S.pickAxisValue(p, s, a, v.valueId))} />
                );
              })}
            </ChipGroup>
          ))}
          {p.modifierGroups.map((g) => (
            <ChipGroup
              key={g.groupId}
              id={g.groupId}
              label={g.name}
              hint={g.select === 'multi' && g.max !== null && g.max < g.options.length ? COPY.maxHint(g.max) : null}
              missing={block?.groupId === g.groupId && g.required}
            >
              {g.options.map((o) => (
                <Chip
                  key={shake?.id === o.optionId ? `${o.optionId}-${shake.nonce}` : o.optionId}
                  on={(s.picked[g.groupId] ?? []).includes(o.optionId)}
                  disabled={!o.available}
                  removal={g.presentation === 'removal'}
                  label={o.shortLabel ?? o.name}
                  delta={formatDelta(o.deltaInclMinor)}
                  shaking={shake?.id === o.optionId}
                  onClick={() => toggle(g, o.optionId)}
                />
              ))}
            </ChipGroup>
          ))}
        </div>
      </div>
      <div className="panel-foot">
        <Stepper
          value={s.quantity}
          min={1}
          max={QUANTITY_MAX}
          onDec={() => s.quantity > 1 && onChange({ ...s, quantity: s.quantity - 1 })}
          onInc={() => s.quantity < QUANTITY_MAX && onChange({ ...s, quantity: s.quantity + 1 })}
        />
        {s.mode === 'add' ? (
          <div className={`foot-row two${nudge > 0 ? ' nudge' : ''}`} key={`add-${nudge}`}>
            <button type="button" className="btn secondary" onClick={onCancel}>
              {COPY.cancel}
            </button>
            <button type="button" className="btn primary tall add" aria-disabled={block !== null} data-testid="sheet-add" onClick={commit}>
              <span>
                {COPY.addPrefix} <span className="money num">{formatKr(unit * BigInt(s.quantity))}</span>
              </span>
            </button>
          </div>
        ) : (
          <>
            <div className="foot-row one">
              <button type="button" className="btn destructive" data-testid="sheet-remove" onClick={() => onRemove(s.orderLineId!)}>
                {COPY.removeLine}
              </button>
            </div>
            <div className={`foot-row halves${nudge > 0 ? ' nudge' : ''}`} key={`edit-${nudge}`}>
              <button type="button" className="btn secondary" onClick={onCancel}>
                {COPY.cancel}
              </button>
              <button type="button" className="btn primary tall" aria-disabled={block !== null} data-testid="sheet-save" onClick={commit}>
                {COPY.save}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function ChipGroup({ id, label, hint, missing, children }: { id: string; label: string; hint: string | null; missing: boolean; children: ReactNode }) {
  return (
    <section className={`group${missing ? ' missing' : ''}`} aria-labelledby={`h-${id}`}>
      <h3 id={`h-${id}`} className="group-head">
        {label}
        {hint ? <span className="group-max">{hint}</span> : null}
      </h3>
      <div className="chips">{children}</div>
    </section>
  );
}

function Chip({ on, disabled, removal, label, delta, shaking, onClick }: {
  on: boolean; disabled: boolean; removal?: boolean; label: string; delta: string; shaking: boolean; onClick(): void;
}) {
  return (
    <button
      type="button"
      className={`chip${on ? ' on' : ''}${shaking ? ' shake' : ''}${removal ? ' removal' : ''}`}
      aria-pressed={on}
      aria-disabled={disabled}
      onClick={onClick}
    >
      {on ? <span className="chip-tick" aria-hidden="true">✓</span> : null}
      <span className="chip-label">{breakable(label)}</span>
      {delta ? <span className="chip-delta num">{delta} kr</span> : null}
    </button>
  );
}

function Basket({ order, sheet, catIndex, products, onLine, onClear }: {
  order: OrderDto;
  sheet: S.SheetState | null;
  catIndex: Map<string, number>;
  products: Map<string, TillProductDto>;
  onLine(id: string): void;
  onClear(): void;
}) {
  const listRef = useRef<HTMLOListElement>(null);
  const count = order.lines.length;
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight; // keep the newest line in view
  }, [count]);

  return (
    <aside className="basket" aria-label={COPY.basket}>
      <div className="basket-head">
        <span className="basket-title">{COPY.newOrder}</span>
        <button type="button" className="btn-text" aria-disabled={sheet !== null || count === 0} data-testid="clear" onClick={onClear}>
          {COPY.clearOrder}
        </button>
      </div>
      <ol className="lines" ref={listRef} aria-label={COPY.lines}>
        {count === 0 ? <li className="lines-empty">{COPY.emptyBasket}</li> : null}
        {order.lines.map((l) => {
          const detail = l.options.map((o) => o.description).join(', ');
          const p = products.get(l.productId);
          return (
            <li key={l.orderLineId}>
              <button
                type="button"
                className={`line${sheet?.orderLineId === l.orderLineId ? ' selected' : ''}`}
                style={categoryStyle(p ? (catIndex.get(p.categoryId) ?? 0) : 0)}
                data-testid="basket-line"
                onClick={() => onLine(l.orderLineId)}
              >
                <span className="line-main">
                  <span className="line-label">
                    {l.quantity > 1 ? <span className="line-qty num">{l.quantity} × </span> : null}
                    {l.description}
                  </span>
                  {detail ? <span className="line-detail">{detail}</span> : null}
                </span>
                <span className="line-total num">{formatKr(l.lineTotalIncl)}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="total-row">
        <span className="total-label">{COPY.total}</span>
        <span className="total-amount num" data-testid="total">
          {formatKr(order.totalIncl)}
        </span>
      </div>
    </aside>
  );
}
