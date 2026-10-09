/**
 * AC-16.15 — the articles adapter's pure mapping (item 16 A-U-1, PLAN §6.2.2 J-30 / J-31, D-309).
 *
 * `toSaftArticle` over hand-built TEST-ONLY `ArticleRow`s, no database: `artID` verbatim, `dateOfEntry`
 * the Copenhagen calendar date (never the UTC one) including both DST-transition days, `artDesc`
 * verbatim and untruncated, and never an `artGroupID`. A repeated `artId` throws by name.
 */
import { describe, expect, it } from 'vitest';

import type { ArticleRow } from '../../src/catalogue';
import { toSaftArticle, toSaftArticles } from '../../src/export/production-master-data';

/** TEST-ONLY article ids, shaped like the catalogue's (`V`/`M` + 32 hex). */
const VARIANT_ID = 'V0123456789abcdef0123456789abcdef';
const OPTION_ID = 'Mfedcba9876543210fedcba9876543210';

function variant(createdAt: string, overrides: Partial<ArticleRow> = {}): ArticleRow {
  return {
    artId: VARIANT_ID,
    kind: 'variant',
    description: 'TEST-ONLY Kaffe, Stor',
    categoryId: '018f7b00-0007-7000-8000-0000000000c1',
    artGroupId: 'G0123456789abcdef0123456789abcdef',
    createdAt: new Date(createdAt),
    archived: false,
    ...overrides,
  };
}

function option(createdAt: string): ArticleRow {
  return {
    artId: OPTION_ID,
    kind: 'option',
    description: 'TEST-ONLY Havremælk',
    categoryId: null,
    artGroupId: null,
    createdAt: new Date(createdAt),
    archived: false,
  };
}

describe('AC-16.15 — artID is the article id, byte for byte', () => {
  it('for a variant and for an option', () => {
    expect(toSaftArticle(variant('2026-06-01T10:00:00Z')).artID).toBe(VARIANT_ID);
    expect(toSaftArticle(option('2026-06-01T10:00:00Z')).artID).toBe(OPTION_ID);
  });
});

describe('AC-16.15 — dateOfEntry is the Copenhagen calendar date of createdAt', () => {
  it.each([
    ['2026-06-01T22:30:00Z', '2026-06-02', 'CEST: past local midnight, UTC still the 1st'],
    ['2026-01-15T23:30:00Z', '2026-01-16', 'CET: past local midnight, UTC still the 15th'],
    ['2026-06-01T21:59:59Z', '2026-06-01', 'CEST: one second before local midnight'],
    ['2026-03-28T22:59:59Z', '2026-03-28', 'eve of spring-forward: 23:59:59 CET'],
    ['2026-03-29T01:00:00Z', '2026-03-29', 'spring-forward instant: 03:00 CEST'],
    ['2026-10-25T00:30:00Z', '2026-10-25', 'fall-back day: 02:30 CEST, before the repeat hour'],
  ])('%s → %s (%s)', (instant, expected) => {
    expect(toSaftArticle(variant(instant)).dateOfEntry).toBe(expected);
  });
});

describe('AC-16.15 — artDesc is the description, verbatim', () => {
  it('a 326-character description is neither trimmed nor truncated', () => {
    const long = ` TEST-ONLY ${'æøå'.repeat(100)}${'x'.repeat(14)} `;
    expect(long).toHaveLength(326);
    expect(toSaftArticle(variant('2026-06-01T10:00:00Z', { description: long })).artDesc).toBe(long);
  });
});

describe('AC-16.15 — no artGroupID, ever (J-31)', () => {
  it('a variant whose artGroupId is set has no artGroupID key', () => {
    const row = variant('2026-06-01T10:00:00Z');
    expect(row.artGroupId).not.toBeNull();
    const a = toSaftArticle(row);
    expect(a).not.toHaveProperty('artGroupID');
    expect(Object.keys(a).sort()).toEqual(['artDesc', 'artID', 'dateOfEntry']);
  });

  it('an option has no artGroupID key', () => {
    expect(toSaftArticle(option('2026-06-01T10:00:00Z'))).not.toHaveProperty('artGroupID');
  });
});

describe('AC-16.15 — one artId twice is refused (artIDKey, fail-closed)', () => {
  it('throws a plain Error naming the id', () => {
    const rows = [variant('2026-06-01T10:00:00Z'), variant('2026-06-02T10:00:00Z', { description: 'TEST-ONLY other' })];
    expect(() => toSaftArticles(rows)).toThrow(Error);
    expect(() => toSaftArticles(rows)).toThrow(new RegExp(VARIANT_ID));
  });

  it('distinct ids map one to one, keyed by artID', () => {
    const map = toSaftArticles([variant('2026-06-01T10:00:00Z'), option('2026-06-01T10:00:00Z')]);
    expect([...map.keys()]).toEqual([VARIANT_ID, OPTION_ID]);
  });
});
