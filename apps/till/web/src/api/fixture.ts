// The seeded till view the fake serves: src/catalogue's real "Café Prøve" seed projected by the real
// getTillView (scripts/gen-till-view.ts). JSON holds the bigints as text; they are revived here.
import type { TillView } from '../../../../../src/catalogue/types';
import raw from './till-view.json';

const MONEY_KEYS = new Set(['unitPriceInclMinor', 'deltaInclMinor', 'basePriceInclMinor']);

export function reviveTillView(json: unknown): TillView {
  return JSON.parse(JSON.stringify(json), (key, value: unknown) =>
    MONEY_KEYS.has(key) && typeof value === 'string' ? BigInt(value) : value,
  ) as TillView;
}

export const SEED_VIEW: TillView = reviveTillView(raw);

/** The seed's seller: src/catalogue/seed.ts SEED_COMPANY (not bundleable: seed.ts reaches the DB). Pinned by a test. */
export const SEED_SELLER = { name: 'Café Prøve', cvr: '12345678' } as const;
