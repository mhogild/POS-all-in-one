// The till screen (§4.1 shared layout). Variant A and B differ only in the tile and the option
// column; everything else is identical so the only thing measured is the modifier pattern.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { formatAmount, formatKr, lineDetail } from '../catalogue/pricing';
import type { Item, TenderId } from '../catalogue/types';
import { COPY, TENDER_LABEL } from '../copy';
import { QTY_MAX, QTY_MIN, type TillEngine } from '../till/engine';
import { Check, GroupChips, LockIcon, Stepper, breakable, categoryStyle } from './parts';

const TENDERS: TenderId[] = ['card', 'mobilepay', 'cash'];
const TOAST_MS = 2500;

export function Till({ engine, onExport, onEnd }: { engine: TillEngine; onExport(): void; onEnd(): void }) {
  const s = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const menuLocked = s.finalised !== null || s.sheet !== null;

  // Toast auto-dismiss (2.5 s, §5.3).
  useEffect(() => {
    if (!s.toast) return;
    const n = s.toast.nonce;
    const h = window.setTimeout(() => engine.dismissToast(n), TOAST_MS);
    return () => window.clearTimeout(h);
  }, [engine, s.toast]);

  return (
    <div className={`till variant-${s.variant}`} data-variant={s.variant}>
      <TopBar engine={engine} onExport={onExport} onEnd={onEnd} inert={s.voidOpen} />
      <main className="till-main" inert={s.voidOpen}>
        <nav className={`tabs${menuLocked ? ' locked' : ''}`} data-log-zone="tabs" aria-label="Kategorier">
          {engine.idx.catalogue.categories.map((c) => {
            const on = c.id === s.category;
            return (
              <button
                key={c.id}
                type="button"
                className={`tab${on ? ' on' : ''}`}
                style={categoryStyle(c.id)}
                aria-pressed={on}
                aria-disabled={menuLocked}
                data-log-id={`tab:${c.id}`}
                onClick={() => engine.selectCategory(c.id)}
              >
                {c.label}
              </button>
            );
          })}
        </nav>

        <section className={`grid${menuLocked ? ' locked' : ''}`} data-log-zone="grid" aria-label="Varer">
          {engine.idx.itemsIn(s.category).map((item) => (
            <Tile key={item.id} engine={engine} item={item} locked={menuLocked} />
          ))}
        </section>

        <section className="column" data-log-zone="column" aria-label="Valg">
          {s.variant === 'A' ? <Sheet engine={engine} /> : <Rail engine={engine} />}
        </section>

        <Basket engine={engine} />
      </main>

      {s.toast ? (
        <div className="toast" role="status" key={s.toast.nonce}>
          {s.toast.text}
        </div>
      ) : null}
      {s.voidOpen && s.finalised ? <VoidMock engine={engine} saleNo={s.finalised.saleNo} /> : null}
    </div>
  );
}

function TopBar({ engine, onExport, onEnd, inert }: { engine: TillEngine; onExport(): void; onEnd(): void; inert: boolean }) {
  const s = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close the ⋯ menu on any tap outside it, or on Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof Node) || !menuRef.current?.contains(e.target)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);
  const hasSeq = s.sequence.length > 0;
  return (
    <header className="topbar" data-log-zone="facilitator" inert={inert}>
      <div className="brand">
        <h1 className="brand-name">{COPY.tillName}</h1>
        <span className="badge-proto">{COPY.prototypeBadge}</span>
      </div>
      <div className="fac">
        <span className="fac-label num" data-testid="order-label">
          {COPY.facilitatorOrder(s.orderLabel)}
        </span>
        <div className="menu-wrap" ref={menuRef}>
          <button
            type="button"
            className="fac-btn"
            aria-label={COPY.menu}
            aria-haspopup="dialog"
            aria-controls="fac-menu"
            aria-expanded={menuOpen}
            data-log-id="fac:menu"
            onClick={() => setMenuOpen((v) => !v)}
          >
            ⋯
          </button>
          {menuOpen ? (
            <div className="menu" id="fac-menu" role="dialog" aria-label={COPY.menuTitle}>
              {/* A plain labelled popover with ordinary buttons: no menu/menuitem semantics (review r3 NIT). */}
              {/* Facilitator only (§6.3): re-label the current interval. Off the always-visible bar so a
                  participant cannot mis-tap it; still zone "facilitator". */}
              <div className="menu-relabel" role="group" aria-label={COPY.facilitatorRelabel}>
                <span className="menu-relabel-label num" data-testid="menu-order-label">
                  {COPY.facilitatorOrder(s.orderLabel)}
                </span>
                <button
                  type="button"
                  className="fac-btn"
                  aria-label={COPY.facilitatorPrev}
                  aria-disabled={!hasSeq}
                  data-log-id="fac:prev"
                  onClick={() => engine.relabel(-1)}
                >
                  ◀
                </button>
                <button
                  type="button"
                  className="fac-btn"
                  aria-label={COPY.facilitatorNext}
                  aria-disabled={!hasSeq}
                  data-log-id="fac:next"
                  onClick={() => engine.relabel(1)}
                >
                  ▶
                </button>
              </div>
              <button
                type="button"
                data-log-id="fac:export"
                onClick={() => {
                  setMenuOpen(false);
                  onExport();
                }}
              >
                {COPY.exportLog}
              </button>
              <button
                type="button"
                data-log-id="fac:end"
                onClick={() => {
                  setMenuOpen(false);
                  onEnd();
                }}
              >
                {COPY.endSession}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}

/**
 * A tile label: Danish compounds get display-only soft hyphens (breakable), hyphens are manual so
 * the browser never breaks a word anywhere else, and a label that would need a third
 * line, or overflow, drops one font step (17 → 15 px). Re-measured on resize.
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

function Tile({ engine, item, locked }: { engine: TillEngine; item: Item; locked: boolean }) {
  const variantGroup = item.groupIds.map((g) => engine.idx.group(g)).find((g) => g.kind === 'variant');
  const segmented = engine.state.variant === 'B' && variantGroup !== undefined;

  if (!segmented) {
    return (
      <button
        type="button"
        className="tile"
        style={categoryStyle(item.categoryId)}
        aria-disabled={locked}
        data-log-id={`tile:${item.id}`}
        onClick={() => engine.tapTile(item.id, 'tile')}
      >
        <TileLabel text={item.tileLabel ?? item.label} />
        <span className="tile-price num">{formatKr(item.basePriceOre)}</span>
      </button>
    );
  }

  // Variant B: the bottom 56 px is a segmented control, one segment per variant option (§4.3).
  // The upper area adds the default; there is no dead zone.
  const def = variantGroup.defaultOptionIds[0];
  // Option labels longer than "Lille"/"Stor" (e.g. Toast: "Skinke & ost") get the compact segment
  // layout so a segment never outgrows its 56 px slot (verifier r3, 1024 x 768). Display-only.
  const longOptions = variantGroup.options.some((o) => o.label.length > 5);
  return (
    <div className="tile tile-seg" style={categoryStyle(item.categoryId)} role="group" aria-label={item.label}>
      <button
        type="button"
        className="tile-upper"
        aria-disabled={locked}
        data-log-id={`tile:${item.id}`}
        onClick={() => engine.tapTile(item.id, 'tile')}
      >
        <TileLabel text={item.tileLabel ?? item.label} />
      </button>
      <div className={`segs${longOptions ? ' long' : ''}`}>
        {variantGroup.options.map((o) => (
          <button
            key={o.id}
            type="button"
            className="seg"
            aria-disabled={locked}
            aria-label={`${item.label}, ${o.label}, ${formatKr(item.basePriceOre + o.priceDeltaOre)}`}
            data-log-id={`tile:${item.id}:seg:${o.id}`}
            onClick={() => engine.tapTile(item.id, 'segment', o.id)}
          >
            <span className="seg-label">{o.label}</span>{' '}
            <span className="seg-price num">
              {o.id === def ? <span className="seg-std" aria-hidden="true" /> : null}
              {wholeKr(item.basePriceOre + o.priceDeltaOre)}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** "Lille 47" | "Stor 57" (§4.3): whole kroner on segments, full "47,00 kr" everywhere else. */
function wholeKr(ore: number): string {
  return ore % 100 === 0 ? String(ore / 100) : formatAmount(ore);
}

function Sheet({ engine }: { engine: TillEngine }) {
  const s = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const sh = s.sheet;
  if (!sh) return <div className="column-empty" />;
  const item = engine.idx.item(sh.itemId);
  const unit = engine.sheetUnitOre ?? 0;
  const total = engine.sheetTotalOre ?? 0;
  return (
    <div className={`panel sheet${sh.mode === 'edit' ? ' edit' : ''}`} role="region" aria-label={item.label}>
      <h2 className="panel-head">
        <span className="panel-title">{item.label}</span>
        <span className="panel-price num">{formatKr(unit)}</span>
      </h2>
      <div className="panel-body">
        <GroupChips
          idx={engine.idx}
          itemId={sh.itemId}
          choices={sh.choices}
          shake={s.shake}
          idPrefix="sheet"
          onToggle={(g, o) => engine.sheetToggle(g, o)}
        />
      </div>
      <div className="panel-foot">
        <Stepper
          value={sh.qty}
          min={QTY_MIN}
          max={QTY_MAX}
          idPrefix="sheet"
          onDec={() => engine.sheetQty(-1)}
          onInc={() => engine.sheetQty(1)}
        />
        {sh.mode === 'add' ? (
          <div className={`foot-row two${s.nudge > 0 ? ' nudge' : ''}`} key={`add-${s.nudge}`}>
            <button type="button" className="btn secondary" data-log-id="sheet:cancel" onClick={() => engine.sheetCancel()}>
              {COPY.cancel}
            </button>
            <button type="button" className="btn primary tall add" data-log-id="sheet:add" onClick={() => engine.sheetCommit()}>
              <span>
                {COPY.addPrefix} <span className="money num">{formatKr(total)}</span>
              </span>
            </button>
          </div>
        ) : (
          <>
            <div className="foot-row one">
              <button type="button" className="btn destructive" data-log-id="sheet:remove" onClick={() => engine.sheetRemove()}>
                {COPY.removeLine}
              </button>
            </div>
            <div className={`foot-row halves${s.nudge > 0 ? ' nudge' : ''}`} key={`edit-${s.nudge}`}>
              <button type="button" className="btn secondary" data-log-id="sheet:cancel" onClick={() => engine.sheetCancel()}>
                {COPY.cancel}
              </button>
              <button type="button" className="btn primary tall" data-log-id="sheet:save" onClick={() => engine.sheetCommit()}>
                {COPY.save}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Rail({ engine }: { engine: TillEngine }) {
  const s = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const line = s.selectedLineId ? (s.lines.find((l) => l.lineId === s.selectedLineId) ?? null) : null;
  if (s.finalised) return <div className="column-empty" />;
  if (!line) {
    return (
      <div className="column-empty">
        <p className="rail-hint">{COPY.railHint}</p>
      </div>
    );
  }
  const item = engine.idx.item(line.itemId);
  const snap = engine.snapshot(line);
  const lineNo = s.lines.findIndex((l) => l.lineId === line.lineId) + 1; // position in the basket
  const title = COPY.railTitle(lineNo, item.label);
  return (
    <div className="panel rail" role="region" aria-label={title}>
      <h2 className="panel-head">
        <span className="panel-title" data-testid="rail-title">
          {title}
        </span>
        <span className="panel-price num">{formatKr(snap.unitPriceOre)}</span>
      </h2>
      <div className="panel-body">
        {item.groupIds.length > 0 ? (
          <GroupChips
            idx={engine.idx}
            itemId={line.itemId}
            choices={line.choices}
            shake={s.shake}
            idPrefix="rail"
            onToggle={(g, o) => engine.railToggle(g, o)}
          />
        ) : null}
      </div>
      <div className="panel-foot">
        <Stepper
          value={line.qty}
          min={QTY_MIN}
          max={QTY_MAX}
          idPrefix="rail"
          onDec={() => engine.railQty(-1)}
          onInc={() => engine.railQty(1)}
        />
        <div className="foot-row one">
          <button type="button" className="btn destructive" data-log-id="rail:remove" onClick={() => engine.railRemove()}>
            {COPY.removeLine}
          </button>
        </div>
      </div>
    </div>
  );
}

function Basket({ engine }: { engine: TillEngine }) {
  const s = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const fin = s.finalised;
  const commit = engine.commit;
  const sheetOpen = s.sheet !== null;
  const listRef = useRef<HTMLOListElement>(null);
  const lineCount = s.lines.length;

  // Keep the newest line in view when the list scrolls internally.
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lineCount]);

  return (
    <aside className={`basket${fin ? ' is-final' : ''}`} data-log-zone="basket" aria-label="Kurv">
      {fin ? (
        <div className="basket-head final" data-testid="final-head">
          <LockIcon size={20} />
          <span className="final-no num">{COPY.saleNo(fin.saleNo)}</span>
          <span className="chip-registered">{COPY.registeredChip}</span>
        </div>
      ) : (
        <div className="basket-head">
          <span className="basket-title">{COPY.newOrder}</span>
          <button
            type="button"
            className="btn-text"
            aria-disabled={sheetOpen || lineCount === 0}
            data-log-id="basket:clear"
            onClick={() => engine.clearBasket()}
          >
            {COPY.clearOrder}
          </button>
        </div>
      )}

      <ol className="lines" ref={listRef} aria-label="Linjer">
        {lineCount === 0 ? <li className="lines-empty">{COPY.emptyBasket}</li> : null}
        {s.lines.map((l) => {
          const snap = engine.snapshot(l);
          const item = engine.idx.item(l.itemId);
          const detail = lineDetail(engine.idx, l.itemId, l.choices);
          const selected = s.selectedLineId === l.lineId || s.sheet?.lineId === l.lineId;
          return (
            <li key={l.lineId}>
              <button
                type="button"
                className={`line${selected ? ' selected' : ''}${fin ? ' locked' : ''}`}
                style={categoryStyle(item.categoryId)}
                aria-pressed={s.variant === 'B' ? selected : undefined}
                data-log-id={`line:${l.lineId}`}
                data-testid="basket-line"
                onClick={() => engine.tapLine(l.lineId)}
              >
                <span className="line-main">
                  <span className="line-label">
                    {l.qty > 1 ? <span className="line-qty num">{l.qty} × </span> : null}
                    {item.label}
                  </span>
                  {detail ? <span className="line-detail">{detail}</span> : null}
                </span>
                <span className="line-total num">
                  {fin ? <LockIcon size={13} /> : null}
                  {formatKr(snap.lineTotalOre)}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="total-row">
        <span className="total-label">{COPY.total}</span>
        <span className="total-amount num" data-testid="total">
          {formatKr(fin ? fin.totalOre : engine.totalOre)}
        </span>
      </div>

      {fin ? (
        <div className="final-block">
          <p className="paid">{COPY.paidWith(fin.tender)}</p>
          <div className="locked-msg" data-testid="locked-msg">
            <strong>{COPY.lockedTitle}</strong>
            <p>{COPY.lockedBody}</p>
          </div>
          <div data-log-zone="next">
            <button type="button" className="btn primary xl" data-log-id="next" onClick={() => engine.nextOrder()}>
              {COPY.nextOrder}
            </button>
          </div>
          <button type="button" className="btn outline void" data-log-id="void:open" onClick={() => engine.openVoid()}>
            {COPY.voidButton}
          </button>
        </div>
      ) : (
        <div className="commit-block">
          <div className="tenders" role="group" aria-label={COPY.paymentLabel} data-log-zone="tender">
            {TENDERS.map((t) => {
              const on = s.tender === t;
              return (
                <button
                  key={t}
                  type="button"
                  className={`tender${on ? ' on' : ''}`}
                  aria-pressed={on}
                  aria-disabled={sheetOpen}
                  data-log-id={`tender:${t}`}
                  onClick={() => engine.selectTender(t)}
                >
                  {on ? <Check /> : null}
                  {TENDER_LABEL[t]}
                </button>
              );
            })}
          </div>
          <div data-log-zone="finalise">
            <button
              type="button"
              className={`btn primary xl commit ${commit.kind}`}
              aria-disabled={commit.kind !== 'ready' || sheetOpen}
              data-log-id="finalise"
              data-testid="commit"
              onClick={() => engine.finalise()}
            >
              <span className="num">{commit.label}</span>
            </button>
          </div>
          <p className="hint">{COPY.permanenceHint}</p>
        </div>
      )}
    </aside>
  );
}

function VoidMock({ engine, saleNo }: { engine: TillEngine; saleNo: number }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') engine.closeVoid();
      if (e.key === 'Tab') {
        e.preventDefault(); // Luk is the only control in the dialog
        closeRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [engine]);
  return (
    <div className="scrim" data-log-zone="modal">
      <div className="voidmock" role="dialog" aria-modal="true" aria-labelledby="void-title" data-testid="voidmock">
        <span className="void-badge">{COPY.voidBadge}</span>
        <h2 id="void-title">{COPY.voidTitle(saleNo)}</h2>
        <p>{COPY.voidBody1}</p>
        <p>
          {COPY.voidBody2a(saleNo)}
          <strong>{COPY.voidBody2b}</strong>
          {COPY.voidBody2c}
        </p>
        <div className="void-actions">
          <button ref={closeRef} type="button" className="btn primary" data-log-id="void:close" onClick={() => engine.closeVoid()}>
            {COPY.voidClose}
          </button>
        </div>
      </div>
    </div>
  );
}
