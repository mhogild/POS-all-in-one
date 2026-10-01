// DISCOVERY.md §6.1–6.2: the session log envelope and its events.
import type { TenderId } from '../catalogue/types';
import type { Block, Variant } from '../script/key';

export const LOG_SCHEMA = 'checkout-proto.session-log/1' as const;
export const STORAGE_KEY = 'checkout-proto.log.current';

export interface LineSnapshot {
  lineId: string;
  itemId: string;
  qty: number;
  choices: Record<string, string[]>;
  unitPriceOre: number;
  lineTotalOre: number;
}

/**
 * Tap zones of §6.2. `other` is an addition (see README "Deviations"): a raw pointerdown that lands
 * on no zone at all (a gap between panels). It never counts as a KR1.1 first tap.
 */
export type TapZone =
  | 'tabs'
  | 'grid'
  | 'column'
  | 'basket'
  | 'tender'
  | 'finalise'
  | 'next'
  | 'modal'
  | 'facilitator'
  | 'other';

/** §6.3: zones whose first tap opens the KR1.1 interval. next / facilitator / modal are excluded. */
export const FIRST_TAP_ZONES: ReadonlySet<TapZone> = new Set(['tabs', 'grid', 'column', 'basket', 'tender', 'finalise']);

export type BlockedZone = 'grid' | 'tabs' | 'basket-line' | 'basket' | 'tender' | 'finalise';

export type EventPayload =
  | { type: 'session.started' }
  | { type: 'session.ended' }
  | { type: 'tap'; zone: TapZone; targetId: string; x: number; y: number }
  | { type: 'order.started'; trigger: 'next-button' | 'session-start' }
  | { type: 'facilitator.label_set'; from: string | null; to: string }
  | { type: 'category.selected'; categoryId: string }
  | { type: 'tile.tapped'; itemId: string; target: 'tile' | 'segment'; optionId?: string }
  | { type: 'sheet.opened'; itemId: string; mode: 'add' | 'edit'; lineId?: string }
  | { type: 'sheet.closed'; result: 'added' | 'saved' | 'removed' | 'cancelled' }
  | { type: 'sheet.option_toggled'; groupId: string; optionId: string; selected: boolean }
  | { type: 'sheet.qty_changed'; from: number; to: number }
  | { type: 'line.added'; line: LineSnapshot }
  | { type: 'line.selected'; lineId: string }
  | { type: 'line.deselected'; lineId: string }
  | { type: 'line.option_toggled'; lineId: string; groupId: string; optionId: string; selected: boolean; line: LineSnapshot }
  | { type: 'line.updated'; before: LineSnapshot; after: LineSnapshot }
  | { type: 'line.qty_changed'; lineId: string; from: number; to: number }
  | { type: 'line.removed'; line: LineSnapshot }
  | { type: 'option.rejected_max'; groupId: string; optionId: string }
  | { type: 'basket.cleared'; lines: LineSnapshot[] }
  | { type: 'tender.selected'; tender: TenderId | null; previous: TenderId | null }
  | { type: 'finalise.blocked'; reason: 'empty' | 'no-tender' }
  | {
      type: 'sale.finalised';
      saleNo: number;
      tender: TenderId;
      lines: LineSnapshot[];
      totalOre: number;
      firstTapT: number;
      durationMs: number;
    }
  | { type: 'tap.blocked'; zone: BlockedZone; reason: 'finalised' | 'sheet-open' }
  | { type: 'voidmock.opened'; saleNo: number }
  | { type: 'voidmock.closed'; saleNo: number; dwellMs: number }
  | { type: 'toast.shown'; id: string }
  | { type: 'log.exported' };

export interface BaseEvent {
  seq: number;
  t: number;
  orderLabel: string | null;
}

export type LogEvent = BaseEvent & EventPayload;
export type EventType = EventPayload['type'];

export interface DeviceInfo {
  viewport: { w: number; h: number };
  dpr: number;
  touch: boolean;
  platform: string;
}

export interface SessionLog {
  schema: typeof LOG_SCHEMA;
  appVersion: string;
  scriptId: 'counter-12/v1';
  catalogueVersion: 'menu/v1';
  participantCode: string;
  variant: Variant;
  block: Block;
  sequence: string[];
  device: DeviceInfo;
  startedAtIso: string;
  events: LogEvent[];
  endedAtT: number | null;
}
