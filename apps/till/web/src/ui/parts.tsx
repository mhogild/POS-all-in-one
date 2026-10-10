// Small shared pieces, copied from apps/checkout-proto/src/ui/parts.tsx (D-408): the category colour
// strip, display-only soft hyphens, and the qty stepper. Money formatting matches the catalogue's
// formatDanishPrice ("1.234,56 kr"), which cannot be bundled (it imports src/core).
import type { CSSProperties } from 'react';
import { COPY } from '../copy';

/** The prototype's six category colours, assigned by category position (real ids are uuids). */
const CATEGORY_COLORS = ['#7A4B2A', '#2F7A4A', '#2368A8', '#B97F1E', '#A63F66', '#5E6B24'];

export function categoryStyle(index: number): CSSProperties {
  return { ['--cat' as string]: CATEGORY_COLORS[index % CATEGORY_COLORS.length] };
}

export function formatKr(ore: string | bigint): string {
  const v = BigInt(ore);
  const abs = v < 0n ? -v : v;
  const kroner = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${v < 0n ? '-' : ''}${kroner},${(abs % 100n).toString().padStart(2, '0')} kr`;
}

/** "+5" / "+5,50" for an option delta; '' for zero. */
export function formatDelta(ore: string): string {
  const v = BigInt(ore);
  if (v === 0n) return '';
  return `+${v % 100n === 0n ? (v / 100n).toString() : formatKr(v).slice(0, -3)}`;
}

/**
 * Display-only soft hyphens for long Danish compounds (FINDINGS must-fix 1), so a tile or chip breaks
 * between word parts instead of mid-syllable. The catalogue's names are untouched. The prototype's
 * list, plus the seed's compounds it did not have.
 */
const SOFT: Record<string, string> = {
  Sødmælk: 'Sød\u00admælk',
  Laktosefri: 'Laktose\u00adfri',
  Vaniljesirup: 'Vanilje\u00adsirup',
  Karamelsirup: 'Karamel\u00adsirup',
  Cappuccino: 'Cappuc\u00adcino',
  Americano: 'Ameri\u00adcano',
  Appelsinjuice: 'Appelsin\u00adjuice',
  Kombucha: 'Kom\u00adbucha',
  Danskvand: 'Dansk\u00advand',
  Croissant: 'Crois\u00adsant',
  Kanelsnegl: 'Kanel\u00adsnegl',
  Gulerodskage: 'Gulerods\u00adkage',
  Chokoladekage: 'Chokolade\u00adkage',
  Hindbærsnitte: 'Hindbær\u00adsnitte',
  Avocadomad: 'Avocado\u00admad',
  Smoothie: 'Smoo\u00adthie',
  Limonade: 'Limo\u00adnade',
};

export function breakable(text: string): string {
  return text
    .split(' ')
    .map((w) => SOFT[w] ?? w)
    .join(' ');
}

export function Stepper({ value, min, max, onDec, onInc }: { value: number; min: number; max: number; onDec(): void; onInc(): void }) {
  return (
    <div className="stepper" role="group" aria-label={COPY.qty}>
      <span className="stepper-label">{COPY.qty}</span>
      <button type="button" className="step" aria-label={COPY.qtyDec} aria-disabled={value <= min} data-testid="qty-dec" onClick={onDec}>
        −
      </button>
      <output className="step-value num" aria-live="polite">
        {value}
      </output>
      <button type="button" className="step" aria-label={COPY.qtyInc} aria-disabled={value >= max} data-testid="qty-inc" onClick={onInc}>
        +
      </button>
    </div>
  );
}
