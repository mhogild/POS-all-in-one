// DISCOVERY.md §6.4: score one session log against the script key (AC-P15).
// Pure function; also used by `npm run score -- <log.json>`.
import { canonicalChoices, canonicalKey, indexCatalogue, type CatalogueIndex } from '../catalogue/pricing';
import type { Catalogue, LineChoice, TenderId } from '../catalogue/types';
import type { LogEvent, SessionLog } from '../log/types';
import type { ExpectedLine, OrderKind, ScriptKey, ScriptOrder } from '../script/key';

export type DiscrepancyCategory = 'item' | 'variant' | 'modifier' | 'quantity' | 'tender';

export interface Discrepancy {
  category: DiscrepancyCategory;
  itemId?: string;
  groupId?: string;
  expected?: unknown;
  actual?: unknown;
}

export type E2Behaviour = 'void-and-rering' | 'rering-only' | 'difference-sale' | 'void-only' | 'no-till-action';

export interface OrderScore {
  label: string;
  kind: OrderKind;
  saleNo: number | null;
  durationMs: number | null;
  discrepancies: Discrepancy[];
  hasDiscrepancy: boolean;
  extraSales: number;
  /** HEURISTIC count (§6.4 step 8), not an observed intent. */
  preFinalCorrections: number;
  e2?: {
    blockedEditTaps: number; // tap.blocked on a locked basket line (§3 (a))
    blockedOtherTaps: number; // tap.blocked on grid / tabs while the sale is locked
    voidMockOpened: boolean;
    voidMockDwellMs: number | null;
    laterSales: number;
    laterSaleMatchesChanged: boolean;
    laterSaleIsDifferenceOnly: boolean;
    behaviour: E2Behaviour;
  };
}

export interface ScoreResult {
  participantCode: string;
  variant: 'A' | 'B';
  block: 1 | 2;
  scriptId: string;
  orders: OrderScore[];
  missing: string[];
  unlabelledSales: number;
  summary: {
    scored: number;
    withDiscrepancy: number;
    discrepancyRate: number; // KR1.2
    wrongTender: number;
    medianDurationMsTypical: number | null; // KR1.1 numerator (O1–O10 only)
    postFinalisationErrors: number;
    /** HEURISTIC (§6.4 step 8). */
    preFinalCorrections: number;
  };
  notes: string[];
}

interface Unit {
  itemId: string;
  choices: Record<string, string[]>;
  key: string;
}

type SaleEvent = Extract<LogEvent, { type: 'sale.finalised' }>;

function toUnits(idx: CatalogueIndex, lines: { itemId: string; qty: number; choices: LineChoice }[]): Unit[] {
  const units: Unit[] = [];
  for (const l of lines) {
    const choices = canonicalChoices(idx, l.itemId, l.choices);
    const key = canonicalKey(idx, l.itemId, l.choices);
    for (let i = 0; i < l.qty; i++) units.push({ itemId: l.itemId, choices, key });
  }
  return units;
}

const same = (a: string[] | undefined, b: string[] | undefined): boolean =>
  JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

function differingGroups(a: Unit, b: Unit): string[] {
  const keys = [...new Set([...Object.keys(a.choices), ...Object.keys(b.choices)])].sort();
  return keys.filter((g) => !same(a.choices[g], b.choices[g]));
}

/** §6.4 steps 1–5: compare two baskets, unit by unit. */
export function compareBaskets(
  idx: CatalogueIndex,
  expectedLines: ExpectedLine[],
  actualLines: { itemId: string; qty: number; choices: LineChoice }[],
): Discrepancy[] {
  const expected = toUnits(idx, expectedLines);
  const actual = toUnits(idx, actualLines);
  const expectedItems = new Set(expected.map((u) => u.itemId));
  const actualItems = new Set(actual.map((u) => u.itemId));

  // Step 3: remove identical units pairwise.
  let expLeft: Unit[] = [];
  const actLeft = [...actual];
  for (const u of expected) {
    const j = actLeft.findIndex((a) => a.key === u.key);
    if (j >= 0) actLeft.splice(j, 1);
    else expLeft.push(u);
  }

  // Step 4: pair leftovers by itemId, minimal differing-group count, ties by order.
  const out: Discrepancy[] = [];
  const unpairedExp: Unit[] = [];
  for (const u of expLeft) {
    let best = -1;
    let bestCount = Infinity;
    actLeft.forEach((a, j) => {
      if (a.itemId !== u.itemId) return;
      const n = differingGroups(u, a).length;
      if (n < bestCount) {
        bestCount = n;
        best = j;
      }
    });
    if (best === -1) {
      unpairedExp.push(u);
      continue;
    }
    const a = actLeft.splice(best, 1)[0] as Unit;
    for (const gid of differingGroups(u, a)) {
      let kind: 'variant' | 'modifier' = 'modifier';
      try {
        kind = idx.group(gid).kind;
      } catch {
        kind = 'modifier';
      }
      out.push({ category: kind, itemId: u.itemId, groupId: gid, expected: u.choices[gid] ?? [], actual: a.choices[gid] ?? [] });
    }
  }
  expLeft = unpairedExp;

  // Step 5: unpaired leftovers → quantity if the item exists on the other side, else item.
  // One quantity discrepancy per itemId (with total expected/actual unit counts), not one per unit.
  const count = (units: Unit[], itemId: string) => units.filter((x) => x.itemId === itemId).length;
  const quantityDone = new Set<string>();
  const quantity = (itemId: string) => {
    if (quantityDone.has(itemId)) return;
    quantityDone.add(itemId);
    out.push({ category: 'quantity', itemId, expected: count(expected, itemId), actual: count(actual, itemId) });
  };
  for (const u of expLeft) {
    if (actualItems.has(u.itemId)) {
      quantity(u.itemId);
    } else {
      out.push({ category: 'item', itemId: u.itemId, expected: u.choices, actual: null });
    }
  }
  for (const a of actLeft) {
    if (expectedItems.has(a.itemId)) {
      quantity(a.itemId);
    } else {
      out.push({ category: 'item', itemId: a.itemId, expected: null, actual: a.choices });
    }
  }
  return out;
}

function sameBasket(idx: CatalogueIndex, a: ExpectedLine[], b: { itemId: string; qty: number; choices: LineChoice }[]): boolean {
  return compareBaskets(idx, a, b).length === 0;
}

/** Units in `changed` that are not in `original` (multiset difference), as qty-1 lines. */
function differenceLines(idx: CatalogueIndex, original: ExpectedLine[], changed: ExpectedLine[]): ExpectedLine[] {
  const orig = toUnits(idx, original);
  const diff: ExpectedLine[] = [];
  for (const u of toUnits(idx, changed)) {
    const j = orig.findIndex((o) => o.key === u.key);
    if (j >= 0) orig.splice(j, 1);
    else diff.push({ itemId: u.itemId, qty: 1, choices: u.choices });
  }
  return diff;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}

/** §6.4 step 8. A heuristic count of edits made before the label's first sale. */
function preFinalCorrections(events: LogEvent[], label: string, firstSaleSeq: number | null): number {
  let n = 0;
  let lastAddedLineId: string | null = null;
  for (const e of events) {
    if (firstSaleSeq !== null && e.seq >= firstSaleSeq) break;
    if (e.orderLabel !== label) continue;
    switch (e.type) {
      case 'line.added':
        lastAddedLineId = e.line.lineId;
        break;
      case 'line.removed':
      case 'line.updated':
      case 'basket.cleared':
        n++;
        break;
      case 'line.qty_changed':
        if (e.to < e.from) n++;
        break;
      case 'line.option_toggled':
        if (e.lineId !== lastAddedLineId) n++;
        break;
      default:
        break;
    }
  }
  return n;
}

/**
 * §6.3 order labels — one rule, shared with the engine (SessionLogger.relabelCurrentInterval):
 * an interval runs from one `order.started` to the next. If the interval contains a
 * `facilitator.label_set`, the LAST one's `to` is the label of every event in that interval;
 * otherwise each event keeps its own `orderLabel` (so labels edited by hand in the JSON still count).
 * Logs from the current engine already carry the rewritten labels; logs from builds before the
 * rewrite (534b341) are corrected here. Each re-label that came after a sale in the same interval
 * produces a note.
 */
export function effectiveLabels(events: LogEvent[]): { labels: (string | null)[]; notes: string[] } {
  const labels = events.map((e) => e.orderLabel);
  const notes: string[] = [];
  let start = -1;
  const close = (end: number) => {
    if (start < 0) return;
    let last: Extract<LogEvent, { type: 'facilitator.label_set' }> | null = null;
    let saleSeen = false;
    for (let i = start; i < end; i++) {
      const e = events[i] as LogEvent;
      if (e.type === 'sale.finalised') saleSeen = true;
      if (e.type === 'facilitator.label_set') {
        last = e;
        if (saleSeen) {
          notes.push(
            `Interval starting at seq ${(events[start] as LogEvent).seq} was re-labelled ${e.from ?? 'null'} -> ${e.to} ` +
              `after a sale was finalised in it (label_set seq ${e.seq}); that sale is scored under ${e.to}.`,
          );
        }
      }
    }
    if (last) for (let i = start; i < end; i++) labels[i] = last.to;
  };
  events.forEach((e, i) => {
    if (e.type === 'order.started') {
      close(i);
      start = i;
    }
  });
  close(events.length);
  return { labels, notes };
}

export function score(log: SessionLog, key: ScriptKey, catalogue: Catalogue): ScoreResult {
  if (log.block !== 1 && log.block !== 2) {
    throw new Error(`Block ${String(log.block)} is practice and is never scored.`);
  }
  if (log.scriptId !== key.scriptId) throw new Error(`Log script "${log.scriptId}" does not match key "${key.scriptId}".`);
  if (log.catalogueVersion !== catalogue.version) {
    throw new Error(`Log catalogue "${log.catalogueVersion}" does not match "${catalogue.version}".`);
  }
  const idx = indexCatalogue(catalogue);
  const byLabel = new Map<string, ScriptOrder>(key.orders.map((o) => [o.label, o]));
  const relabelled = effectiveLabels(log.events);
  const events: LogEvent[] = log.events.map((e, i) => ({ ...e, orderLabel: relabelled.labels[i] ?? null }) as LogEvent);
  const sales = events.filter((e): e is SaleEvent => e.type === 'sale.finalised');
  const inSequence = new Set(log.sequence);

  const orders: OrderScore[] = [];
  const missing: string[] = [];

  for (const label of log.sequence) {
    const order = byLabel.get(label);
    if (!order) throw new Error(`Sequence label "${label}" is not in the script key.`);
    const labelled = sales.filter((s) => s.orderLabel === label);
    const first = labelled[0];
    if (!first) {
      missing.push(label);
      continue;
    }
    const discrepancies = compareBaskets(idx, order.expected.lines, first.lines);
    if (first.tender !== order.expected.tender) {
      discrepancies.push({ category: 'tender', expected: order.expected.tender, actual: first.tender as TenderId });
    }
    const later = labelled.slice(1);
    const os: OrderScore = {
      label,
      kind: order.kind,
      saleNo: first.saleNo,
      durationMs: first.durationMs,
      discrepancies,
      hasDiscrepancy: discrepancies.length > 0,
      extraSales: order.kind === 'typical' ? later.length : 0, // §6.4 step 7: typical labels only
      preFinalCorrections: preFinalCorrections(events, label, first.seq),
    };

    if (order.kind === 'inject-after') {
      // E2 window: after the first E2 sale, up to (not including) the finalisation of the first later
      // E2 sale. The void mock can only be opened on a finalised sale, so a void opened on the
      // re-ring falls outside the window and cannot turn a re-ring into 'void-and-rering'.
      const windowEnd = later[0]?.seq ?? Infinity;
      const after = events.filter((e) => e.orderLabel === label && e.seq > first.seq && e.seq < windowEnd);
      const blocked = after.filter(
        (e): e is Extract<LogEvent, { type: 'tap.blocked' }> => e.type === 'tap.blocked' && e.reason === 'finalised',
      );
      const blockedEditTaps = blocked.filter((e) => e.zone === 'basket-line').length; // §3 (a): attempted edit
      const blockedOtherTaps = blocked.length - blockedEditTaps; // grid / tabs taps on the locked screen
      const opened = after.filter((e) => e.type === 'voidmock.opened');
      const closed = after.filter((e): e is Extract<LogEvent, { type: 'voidmock.closed' }> => e.type === 'voidmock.closed');
      const voidMockOpened = opened.length > 0;
      const voidMockDwellMs = closed.length > 0 ? closed.reduce((sum, e) => sum + e.dwellMs, 0) : null;
      const changed = order.changed?.lines ?? [];
      const diff = differenceLines(idx, order.expected.lines, changed);
      const laterSale = later[0];
      const laterSaleMatchesChanged = laterSale !== undefined && sameBasket(idx, changed, laterSale.lines);
      const laterSaleIsDifferenceOnly = laterSale !== undefined && diff.length > 0 && sameBasket(idx, diff, laterSale.lines);
      let behaviour: E2Behaviour;
      if (later.length > 0) {
        if (laterSaleIsDifferenceOnly) behaviour = 'difference-sale';
        else behaviour = voidMockOpened ? 'void-and-rering' : 'rering-only';
      } else {
        behaviour = voidMockOpened ? 'void-only' : 'no-till-action';
      }
      os.e2 = {
        blockedEditTaps,
        blockedOtherTaps,
        voidMockOpened,
        voidMockDwellMs,
        laterSales: later.length,
        laterSaleMatchesChanged,
        laterSaleIsDifferenceOnly,
        behaviour,
      };
    }
    orders.push(os);
  }

  const unlabelledSales = sales.filter((s) => s.orderLabel === null || !inSequence.has(s.orderLabel)).length;
  const withDiscrepancy = orders.filter((o) => o.hasDiscrepancy).length;
  const typicalDurations = orders
    .filter((o) => o.kind === 'typical' && o.durationMs !== null)
    .map((o) => o.durationMs as number);

  return {
    participantCode: log.participantCode,
    variant: log.variant,
    block: log.block,
    scriptId: log.scriptId,
    orders,
    missing,
    unlabelledSales,
    summary: {
      scored: orders.length,
      withDiscrepancy,
      discrepancyRate: orders.length === 0 ? 0 : withDiscrepancy / orders.length,
      wrongTender: orders.filter((o) => o.discrepancies.some((d) => d.category === 'tender')).length,
      medianDurationMsTypical: median(typicalDurations),
      postFinalisationErrors: withDiscrepancy,
      preFinalCorrections: orders.reduce((s, o) => s + o.preFinalCorrections, 0),
    },
    notes: [
      ...relabelled.notes,
      'preFinalCorrections is a heuristic count (DISCOVERY.md §6.4 step 8), not observed intent.',
      'discrepancyRate is withDiscrepancy / scored; labels with no sale are listed in `missing`, not counted.',
      'Agent or team walkthroughs are heuristic evidence and must never be reported as KR1.1/KR1.2 results.',
    ],
  };
}
