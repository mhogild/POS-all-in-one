// The till's behaviour, independent of React: variant A (§4.2), variant B (§4.3), finalisation
// (§5), the void mock (§5.4) and every semantic log event (§6.2). The UI renders `state` and calls
// these methods; raw `tap` events come from a document-level pointerdown listener (see App.tsx).
//
// Nothing here talks to a server, a database or the repo's src/. The void is a mock: it changes no
// sale state (D-107, S-1).
import { MENU } from '../catalogue/menu';
import {
  defaultChoices,
  indexCatalogue,
  lineTotalOre,
  basketTotalOre,
  toggleOption,
  unitPriceOre,
  type CatalogueIndex,
} from '../catalogue/pricing';
import type { Catalogue, Line, LineChoice, TenderId } from '../catalogue/types';
import { COPY } from '../copy';
import { SessionLogger, exportFilename, type LoggerDeps, type LoggerInit } from '../log/logger';
import type { BlockedZone, LineSnapshot, TapZone } from '../log/types';
import type { Block, Variant } from '../script/key';

export const FIRST_SALE_NO = 1001;
export const QTY_MIN = 1;
export const QTY_MAX = 20;
export const DEFAULT_CATEGORY = 'kaffe';

export interface SheetState {
  mode: 'add' | 'edit';
  itemId: string;
  lineId?: string;
  choices: LineChoice;
  qty: number;
}

export interface FinalisedSale {
  saleNo: number;
  tender: TenderId;
  totalOre: number;
}

export interface ToastState {
  id: 'finalised-grid' | 'finalised-line' | 'sheet-open';
  text: string;
  nonce: number;
}

export interface TillState {
  phase: 'running' | 'ended';
  variant: Variant;
  block: Block;
  participantCode: string;
  sequence: string[];
  orderLabel: string | null;
  category: string;
  lines: Line[];
  tender: TenderId | null;
  sheet: SheetState | null; // variant A only
  selectedLineId: string | null; // variant B only
  finalised: FinalisedSale | null;
  voidOpen: boolean;
  toast: ToastState | null;
  shake: { groupId: string; optionId: string; nonce: number } | null;
  /**
   * Variant A: blocked taps since THIS sheet opened (reset to 0 on every open). The sheet buttons pulse
   * only when it rises above 0, so a sheet never replays an earlier sheet's pulse on mount (review r3 M-1).
   */
  nudge: number;
}

export type CommitState =
  | { kind: 'empty'; label: string }
  | { kind: 'no-tender'; label: string }
  | { kind: 'ready'; label: string };

export class TillEngine {
  readonly idx: CatalogueIndex;
  readonly logger: SessionLogger;
  private s: TillState;
  private listeners = new Set<() => void>();
  private nextSaleNo = FIRST_SALE_NO;
  private nextLineNo = 1;
  private nonce = 0;
  private voidOpenedAt: number | null = null;

  constructor(init: LoggerInit, deps: LoggerDeps, catalogue: Catalogue = MENU) {
    this.idx = indexCatalogue(catalogue);
    this.logger = new SessionLogger(init, deps);
    this.s = {
      phase: 'running',
      variant: init.variant,
      block: init.block,
      participantCode: init.participantCode,
      sequence: [...init.sequence],
      orderLabel: init.sequence[0] ?? null,
      category: DEFAULT_CATEGORY,
      lines: [],
      tender: null,
      sheet: null,
      selectedLineId: null,
      finalised: null,
      voidOpen: false,
      toast: null,
      shake: null,
      nudge: 0,
    };
    this.logger.orderLabel = this.s.orderLabel;
    this.logger.emit({ type: 'session.started' });
    this.logger.emit({ type: 'order.started', trigger: 'session-start' });
  }

  // ── store plumbing (useSyncExternalStore) ────────────────────────────────────────────────────
  get state(): TillState {
    return this.s;
  }
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSnapshot = (): TillState => this.s;
  private set(patch: Partial<TillState>): void {
    this.s = { ...this.s, ...patch };
    for (const fn of this.listeners) fn();
  }

  // ── derived ─────────────────────────────────────────────────────────────────────────────────
  snapshot(line: Line): LineSnapshot {
    const unit = unitPriceOre(this.idx, line.itemId, line.choices);
    return {
      lineId: line.lineId,
      itemId: line.itemId,
      qty: line.qty,
      choices: structuredClone(line.choices),
      unitPriceOre: unit,
      lineTotalOre: unit * line.qty,
    };
  }
  get totalOre(): number {
    return basketTotalOre(this.idx, this.s.lines);
  }
  get commit(): CommitState {
    if (this.s.lines.length === 0) return { kind: 'empty', label: COPY.commitEmpty };
    if (this.s.tender === null) return { kind: 'no-tender', label: COPY.commitNoTender };
    return { kind: 'ready', label: COPY.commitReady(this.totalOre) };
  }
  get sheetUnitOre(): number | null {
    const sh = this.s.sheet;
    return sh ? unitPriceOre(this.idx, sh.itemId, sh.choices) : null;
  }
  get sheetTotalOre(): number | null {
    const sh = this.s.sheet;
    return sh ? lineTotalOre(this.idx, sh) : null;
  }
  get selectedLine(): Line | null {
    return this.s.lines.find((l) => l.lineId === this.s.selectedLineId) ?? null;
  }

  // ── raw input ───────────────────────────────────────────────────────────────────────────────
  tap(zone: TapZone, targetId: string, x: number, y: number): void {
    if (this.s.phase !== 'running') return;
    this.logger.emit({ type: 'tap', zone, targetId, x: Math.round(x), y: Math.round(y) });
  }

  private blocked(zone: BlockedZone, reason: 'finalised' | 'sheet-open'): void {
    this.logger.emit({ type: 'tap.blocked', zone, reason });
  }

  /**
   * Variant A's open sheet blocks the rest of the till (D-128 (1)). The block is never silent: the
   * sheet's Tilføj / Annullér pulse and a toast says what to do.
   */
  private sheetBlocked(zone: BlockedZone): void {
    this.blocked(zone, 'sheet-open');
    this.toast('sheet-open', COPY.toastSheetOpen);
    this.set({ nudge: this.s.nudge + 1 });
  }

  private toast(id: ToastState['id'], text: string): void {
    this.logger.emit({ type: 'toast.shown', id });
    this.set({ toast: { id, text, nonce: ++this.nonce } });
  }

  dismissToast(nonce: number): void {
    if (this.s.toast?.nonce === nonce) this.set({ toast: null });
  }

  /** Common guard for grid and tabs: finalised → toast; A's open sheet → inert. */
  private guardMenu(zone: 'grid' | 'tabs'): boolean {
    if (this.s.finalised) {
      this.blocked(zone, 'finalised');
      this.toast('finalised-grid', COPY.toastFinalisedGrid);
      return false;
    }
    if (this.s.sheet) {
      this.sheetBlocked(zone);
      return false;
    }
    return true;
  }

  // ── menu ────────────────────────────────────────────────────────────────────────────────────
  selectCategory(categoryId: string): void {
    if (!this.guardMenu('tabs')) return;
    this.logger.emit({ type: 'category.selected', categoryId });
    this.set({ category: categoryId });
  }

  tapTile(itemId: string, target: 'tile' | 'segment' = 'tile', optionId?: string): void {
    if (!this.guardMenu('grid')) return;
    const item = this.idx.item(itemId);
    this.logger.emit(
      optionId === undefined ? { type: 'tile.tapped', itemId, target } : { type: 'tile.tapped', itemId, target, optionId },
    );
    const choices = defaultChoices(this.idx, itemId);

    if (this.s.variant === 'A') {
      if (item.groupIds.length === 0) {
        this.addLine(itemId, choices, 1);
        return;
      }
      this.logger.emit({ type: 'sheet.opened', itemId, mode: 'add' });
      this.set({ sheet: { mode: 'add', itemId, choices, qty: 1 }, nudge: 0 }); // a new sheet starts un-nudged
      return;
    }

    // Variant B: commit, then modify.
    if (optionId !== undefined) {
      const vg = item.groupIds.map((g) => this.idx.group(g)).find((g) => g.kind === 'variant');
      if (!vg) throw new Error(`Item "${itemId}" has no variant group`);
      this.idx.option(vg.id, optionId);
      choices[vg.id] = [optionId];
    }
    const line = this.addLine(itemId, choices, 1);
    this.logger.emit({ type: 'line.selected', lineId: line.lineId });
    this.set({ selectedLineId: line.lineId });
  }

  private addLine(itemId: string, choices: LineChoice, qty: number): Line {
    const line: Line = { lineId: `L${this.nextLineNo++}`, itemId, qty, choices };
    this.logger.emit({ type: 'line.added', line: this.snapshot(line) });
    this.set({ lines: [...this.s.lines, line] });
    return line;
  }

  // ── basket lines ────────────────────────────────────────────────────────────────────────────
  tapLine(lineId: string): void {
    const fin = this.s.finalised;
    if (fin) {
      this.blocked('basket-line', 'finalised');
      this.toast('finalised-line', COPY.toastLockedLine(fin.saleNo));
      return;
    }
    if (this.s.sheet) {
      this.sheetBlocked('basket-line');
      return;
    }
    const line = this.s.lines.find((l) => l.lineId === lineId);
    if (!line) return;

    if (this.s.variant === 'A') {
      this.logger.emit({ type: 'sheet.opened', itemId: line.itemId, mode: 'edit', lineId });
      this.set({ sheet: { mode: 'edit', itemId: line.itemId, lineId, choices: structuredClone(line.choices), qty: line.qty }, nudge: 0 });
      return;
    }
    if (this.s.selectedLineId === lineId) {
      this.logger.emit({ type: 'line.deselected', lineId });
      this.set({ selectedLineId: null });
      return;
    }
    this.logger.emit({ type: 'line.selected', lineId });
    this.set({ selectedLineId: lineId });
  }

  clearBasket(): void {
    if (this.s.finalised) return; // not rendered in the finalised state
    if (this.s.sheet) {
      this.sheetBlocked('basket');
      return;
    }
    if (this.s.lines.length === 0) return;
    this.logger.emit({ type: 'basket.cleared', lines: this.s.lines.map((l) => this.snapshot(l)) });
    this.set({ lines: [], tender: null, selectedLineId: null });
  }

  private reject(groupId: string, optionId: string): void {
    this.logger.emit({ type: 'option.rejected_max', groupId, optionId });
    this.set({ shake: { groupId, optionId, nonce: ++this.nonce } });
  }

  // ── variant A: the sheet ────────────────────────────────────────────────────────────────────
  sheetToggle(groupId: string, optionId: string): void {
    const sh = this.s.sheet;
    if (!sh) return;
    const r = toggleOption(this.idx, sh.choices, groupId, optionId);
    if (r.kind === 'noop') return;
    if (r.kind === 'rejected-max') return this.reject(groupId, optionId);
    this.logger.emit({ type: 'sheet.option_toggled', groupId, optionId, selected: r.selected });
    this.set({ sheet: { ...sh, choices: r.choices } });
  }

  sheetQty(delta: 1 | -1): void {
    const sh = this.s.sheet;
    if (!sh) return;
    const to = Math.min(QTY_MAX, Math.max(QTY_MIN, sh.qty + delta));
    if (to === sh.qty) return;
    this.logger.emit({ type: 'sheet.qty_changed', from: sh.qty, to });
    this.set({ sheet: { ...sh, qty: to } });
  }

  sheetCommit(): void {
    const sh = this.s.sheet;
    if (!sh) return;
    if (sh.mode === 'add') {
      this.set({ sheet: null });
      this.addLine(sh.itemId, sh.choices, sh.qty);
      this.logger.emit({ type: 'sheet.closed', result: 'added' });
      return;
    }
    const before = this.s.lines.find((l) => l.lineId === sh.lineId);
    if (!before) return this.sheetCancel();
    const after: Line = { ...before, qty: sh.qty, choices: sh.choices };
    if (JSON.stringify(this.snapshot(before)) !== JSON.stringify(this.snapshot(after))) {
      this.logger.emit({ type: 'line.updated', before: this.snapshot(before), after: this.snapshot(after) });
    }
    this.logger.emit({ type: 'sheet.closed', result: 'saved' });
    this.set({ sheet: null, lines: this.s.lines.map((l) => (l.lineId === before.lineId ? after : l)) });
  }

  sheetCancel(): void {
    if (!this.s.sheet) return;
    this.logger.emit({ type: 'sheet.closed', result: 'cancelled' });
    this.set({ sheet: null });
  }

  sheetRemove(): void {
    const sh = this.s.sheet;
    if (!sh || sh.mode !== 'edit') return;
    const line = this.s.lines.find((l) => l.lineId === sh.lineId);
    if (line) this.logger.emit({ type: 'line.removed', line: this.snapshot(line) });
    this.logger.emit({ type: 'sheet.closed', result: 'removed' });
    this.set({ sheet: null, lines: this.s.lines.filter((l) => l.lineId !== sh.lineId) });
  }

  // ── variant B: the rail ─────────────────────────────────────────────────────────────────────
  railToggle(groupId: string, optionId: string): void {
    const line = this.selectedLine;
    if (!line || this.s.finalised) return;
    const r = toggleOption(this.idx, line.choices, groupId, optionId);
    if (r.kind === 'noop') return;
    if (r.kind === 'rejected-max') return this.reject(groupId, optionId);
    const updated: Line = { ...line, choices: r.choices };
    this.logger.emit({
      type: 'line.option_toggled',
      lineId: line.lineId,
      groupId,
      optionId,
      selected: r.selected,
      line: this.snapshot(updated),
    });
    this.set({ lines: this.s.lines.map((l) => (l.lineId === line.lineId ? updated : l)) });
  }

  railQty(delta: 1 | -1): void {
    const line = this.selectedLine;
    if (!line || this.s.finalised) return;
    const to = Math.min(QTY_MAX, Math.max(QTY_MIN, line.qty + delta));
    if (to === line.qty) return;
    this.logger.emit({ type: 'line.qty_changed', lineId: line.lineId, from: line.qty, to });
    this.set({ lines: this.s.lines.map((l) => (l.lineId === line.lineId ? { ...l, qty: to } : l)) });
  }

  railRemove(): void {
    const line = this.selectedLine;
    if (!line || this.s.finalised) return;
    this.logger.emit({ type: 'line.removed', line: this.snapshot(line) });
    this.set({ lines: this.s.lines.filter((l) => l.lineId !== line.lineId), selectedLineId: null });
  }

  // ── tender and finalisation (§5) ────────────────────────────────────────────────────────────
  selectTender(tender: TenderId): void {
    if (this.s.finalised) return;
    if (this.s.sheet) {
      this.sheetBlocked('tender');
      return;
    }
    const previous = this.s.tender;
    const next = previous === tender ? null : tender; // tapping the selected tender deselects it
    this.logger.emit({ type: 'tender.selected', tender: next, previous });
    this.set({ tender: next });
  }

  finalise(): void {
    if (this.s.finalised) return;
    if (this.s.sheet) {
      this.sheetBlocked('finalise');
      return;
    }
    const c = this.commit;
    if (c.kind === 'empty' || c.kind === 'no-tender') {
      this.logger.emit({ type: 'finalise.blocked', reason: c.kind });
      return;
    }
    const tender = this.s.tender as TenderId;
    const saleNo = this.nextSaleNo++;
    const totalOre = this.totalOre;
    this.logger.emit({
      type: 'sale.finalised',
      saleNo,
      tender,
      lines: this.s.lines.map((l) => this.snapshot(l)),
      totalOre,
      firstTapT: 0, // filled in by the logger (§6.3)
      durationMs: 0,
    });
    this.set({ finalised: { saleNo, tender, totalOre }, selectedLineId: null });
  }

  /** §5.3 / §6.3: the order boundary. The only way out of the finalised state. */
  nextOrder(): void {
    if (!this.s.finalised || this.s.voidOpen) return;
    const seq = this.s.sequence;
    const i = this.s.orderLabel === null ? -1 : seq.indexOf(this.s.orderLabel);
    const label = i === -1 ? null : (seq[i + 1] ?? null);
    this.logger.orderLabel = label;
    this.set({
      orderLabel: label,
      category: DEFAULT_CATEGORY,
      lines: [],
      tender: null,
      sheet: null,
      selectedLineId: null,
      finalised: null,
      toast: null,
    });
    this.logger.emit({ type: 'order.started', trigger: 'next-button' });
  }

  // ── void mock (§5.4): UI only, wired to nothing ─────────────────────────────────────────────
  openVoid(): void {
    const fin = this.s.finalised;
    if (!fin || this.s.voidOpen) return;
    const e = this.logger.emit({ type: 'voidmock.opened', saleNo: fin.saleNo });
    this.voidOpenedAt = e.t;
    this.set({ voidOpen: true });
  }

  closeVoid(): void {
    const fin = this.s.finalised;
    if (!fin || !this.s.voidOpen) return;
    const now = this.logger.now();
    const dwellMs = Math.max(0, Math.round((now - (this.voidOpenedAt ?? now)) * 10) / 10);
    this.logger.emit({ type: 'voidmock.closed', saleNo: fin.saleNo, dwellMs });
    this.voidOpenedAt = null;
    this.set({ voidOpen: false });
  }

  // ── facilitator strip (§6.3) ────────────────────────────────────────────────────────────────
  relabel(direction: -1 | 1): void {
    const seq = this.s.sequence;
    if (seq.length === 0) return;
    const i = this.s.orderLabel === null ? -1 : seq.indexOf(this.s.orderLabel);
    let j: number;
    if (direction === -1) j = i === -1 ? seq.length - 1 : i - 1;
    else j = i === -1 ? -1 : i + 1;
    const to = seq[j];
    if (to === undefined) return;
    const from = this.s.orderLabel;
    this.logger.relabelCurrentInterval(to);
    this.logger.emit({ type: 'facilitator.label_set', from, to });
    this.set({ orderLabel: to });
  }

  // ── session ─────────────────────────────────────────────────────────────────────────────────
  endSession(): void {
    if (this.s.phase !== 'running') return;
    if (this.s.voidOpen) this.closeVoid();
    this.logger.emit({ type: 'session.ended' });
    this.set({ phase: 'ended', toast: null });
  }

  /** Logs `log.exported` and returns the file to download. Nothing leaves the device. */
  exportLog(): { filename: string; json: string } {
    this.logger.emit({ type: 'log.exported' });
    return { filename: exportFilename(this.logger.log), json: JSON.stringify(this.logger.log, null, 2) };
  }
}
