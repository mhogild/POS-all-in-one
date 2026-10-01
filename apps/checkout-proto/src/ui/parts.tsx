// Small shared presentational pieces: option chips, the qty stepper, icons.
import type { CSSProperties } from 'react';
import { formatDelta, optionText, type CatalogueIndex } from '../catalogue/pricing';
import type { LineChoice } from '../catalogue/types';
import { COPY } from '../copy';

export const CATEGORY_COLOR: Record<string, string> = {
  kaffe: '#7A4B2A',
  varmt: '#2F7A4A',
  kolde: '#2368A8',
  bagvaerk: '#B97F1E',
  kage: '#A63F66',
  frokost: '#5E6B24',
};

export function categoryStyle(categoryId: string): CSSProperties {
  return { ['--cat' as string]: CATEGORY_COLOR[categoryId] ?? '#5B6670' };
}

export function LockIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false" className="icon">
      <path
        fill="currentColor"
        d="M8 1a3.5 3.5 0 0 0-3.5 3.5V6H4a1.5 1.5 0 0 0-1.5 1.5v6A1.5 1.5 0 0 0 4 15h8a1.5 1.5 0 0 0 1.5-1.5v-6A1.5 1.5 0 0 0 12 6h-.5V4.5A3.5 3.5 0 0 0 8 1Zm-2 3.5a2 2 0 1 1 4 0V6H6V4.5Z"
      />
    </svg>
  );
}

export function Check() {
  return (
    <span className="check" aria-hidden="true">
      ✓
    </span>
  );
}

interface GroupChipsProps {
  idx: CatalogueIndex;
  itemId: string;
  choices: LineChoice;
  shake: { groupId: string; optionId: string; nonce: number } | null;
  onToggle(groupId: string, optionId: string): void;
  idPrefix: string; // 'sheet' | 'rail'
}

/** All of an item's option groups, in groupIds order (variants come first in the data). */
export function GroupChips({ idx, itemId, choices, shake, onToggle, idPrefix }: GroupChipsProps) {
  const item = idx.item(itemId);
  return (
    <div className="groups">
      {item.groupIds.map((gid) => {
        const g = idx.group(gid);
        const picked = choices[gid] ?? [];
        const headId = `${idPrefix}-${gid}-head`;
        return (
          <section key={gid} className="group" aria-labelledby={headId}>
            <h3 id={headId} className="group-head">
              {g.label}
              {g.select === 'multi' && g.maxSelect !== undefined && g.maxSelect < g.options.length ? (
                <span className="group-max">{COPY.maxHint(g.maxSelect)}</span>
              ) : null}
            </h3>
            <div className="chips">
              {g.options.map((o) => {
                const on = picked.includes(o.id);
                const shaking = shake && shake.groupId === gid && shake.optionId === o.id;
                const delta = formatDelta(o.priceDeltaOre);
                return (
                  <button
                    key={shaking ? `${o.id}-${shake.nonce}` : o.id}
                    type="button"
                    className={`chip${on ? ' on' : ''}${shaking ? ' shake' : ''}${g.label === 'Uden' ? ' removal' : ''}`}
                    aria-pressed={on}
                    data-log-id={`${idPrefix}:${gid}:${o.id}`}
                    onClick={() => onToggle(gid, o.id)}
                  >
                    {on ? <span className="chip-tick" aria-hidden="true">✓</span> : null}
                    <span className="chip-label">{breakable(optionText(idx, gid, o.id))}</span>
                    {delta ? <span className="chip-delta num">{delta} kr</span> : null}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/**
 * Display-only soft hyphens for long Danish compounds, so a 3-per-row chip breaks between word
 * parts ("Laktose-fri") instead of mid-syllable. The catalogue labels themselves are untouched.
 */
const SOFT: Record<string, string> = {
  Sødmælk: 'Sød\u00admælk',
  Letmælk: 'Let\u00admælk',
  Laktosefri: 'Laktose\u00adfri',
  Koffeinfri: 'Koffein\u00adfri',
  Hasselnød: 'Hassel\u00adnød',
  Flødeskum: 'Fløde\u00adskum',
  Marmelade: 'Marme\u00adlade',
  Honning: 'Hon\u00adning',
  Avocado: 'Avo\u00adcado',
  Hummus: 'Hum\u00admus',
  // Tile labels (heuristic pass r1: no mid-word break without a hyphen at 1024 x 768).
  Filterkaffe: 'Filter\u00adkaffe',
  Macchiato: 'Mac\u00adchiato',
  Cappuccino: 'Cappuc\u00adcino',
  Americano: 'Ameri\u00adcano',
  Kamillete: 'Kamille\u00adte',
  Ingef\u00e6r: 'Inge\u00adf\u00e6r',
  Appelsinjuice: 'Appelsin\u00adjuice',
  Hjemmelavet: 'Hjemme\u00adlavet',
  Kombucha: 'Kom\u00adbucha',
  Danskvand: 'Dansk\u00advand',
  Kildevand: 'Kilde\u00advand',
  Croissant: 'Crois\u00adsant',
  Kanelsnegl: 'Kanel\u00adsnegl',
  Kardemommesnurre: 'Kardemomme\u00adsnurre',
  Tebirkes: 'Te\u00adbirkes',
  Surdejsbolle: 'Surdejs\u00adbolle',
  Rugbr\u00f8dsbolle: 'Rugbr\u00f8ds\u00adbolle',
  Bl\u00e5b\u00e6rmuffin: 'Bl\u00e5b\u00e6r\u00admuffin',
  Chokoladecookie: 'Chokolade\u00adcookie',
  Gulerodskage: 'Gulerods\u00adkage',
  Havregrynskugle: 'Havregryns\u00adkugle',
  Tunsandwich: 'Tun\u00adsandwich',
  Kyllingesandwich: 'Kyllinge\u00adsandwich',
  Serranosandwich: 'Serrano\u00adsandwich',
  Avocadosandwich: 'Avocado\u00adsandwich',
  Sandwich: 'Sand\u00adwich',
  mozzarella: 'mozza\u00adrella',
  chocolat: 'choco\u00adlat',
  rugbr\u00f8d: 'rug\u00adbr\u00f8d',
  granola: 'gra\u00adnola',
  lemonade: 'lemo\u00adnade',
  Smoothie: 'Smoo\u00adthie',
};
export function breakable(text: string): string {
  return text
    .split(' ')
    .map((w) => SOFT[w] ?? w)
    .join(' ');
}

export function Stepper({ value, onDec, onInc, min, max, idPrefix }: {
  value: number;
  onDec(): void;
  onInc(): void;
  min: number;
  max: number;
  idPrefix: string;
}) {
  return (
    <div className="stepper" role="group" aria-label={COPY.qty}>
      <span className="stepper-label">{COPY.qty}</span>
      <button
        type="button"
        className="step"
        aria-label={COPY.qtyDec}
        aria-disabled={value <= min}
        data-log-id={`${idPrefix}:qty:dec`}
        onClick={onDec}
      >
        −
      </button>
      <output className="step-value num" aria-live="polite">
        {value}
      </output>
      <button
        type="button"
        className="step"
        aria-label={COPY.qtyInc}
        aria-disabled={value >= max}
        data-log-id={`${idPrefix}:qty:inc`}
        onClick={onInc}
      >
        +
      </button>
    </div>
  );
}
