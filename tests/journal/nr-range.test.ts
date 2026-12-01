/**
 * U-D2 · `nrRangeSql`, `NR_DESC`, `compareNr` (item 7, D-654, D-757).
 * Pure SQL over inline values: proven on PGlite (PG 18.3), PG17-UNPROVEN (D-224).
 */
import { afterEach, describe, expect, it } from 'vitest';

import { compareNr, nrRangeSql, NR_DESC } from '../../src/numbering/nr-order';
import { closeAll, LEG, migratedDb } from '../core/finalise-fixture';

afterEach(closeAll);

/** Deterministic pairs: lengths 1..36 incl. 19/20/36, same-length neighbours, and '9' vs '10'. */
function pairs(): Array<[string, string]> {
  let seed = 12345;
  const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const mk = (len: number) => String(1 + rnd(9)) + Array.from({ length: len - 1 }, () => rnd(10)).join('');
  const out: Array<[string, string]> = [['9', '10'], ['10', '9'], ['9'.repeat(19), `1${'0'.repeat(19)}`], [`1${'0'.repeat(35)}`, '9'.repeat(19)]];
  const lens = [1, 2, 9, 10, 18, 19, 20, 21, 35, 36];
  while (out.length < 240) {
    const a = mk(lens[rnd(lens.length)]!);
    out.push([a, rnd(3) === 0 ? a : rnd(2) === 0 ? mk(lens[rnd(lens.length)]!) : a.slice(0, -1) + String((Number(a.at(-1)) + 1) % 10 || 1)]);
  }
  return out;
}

describe(`U-D2 · nr range helpers (${LEG})`, () => {
  it('nrRangeSql builds the tuple predicate, omits null bounds, refuses a bad column or index', () => {
    expect(nrRangeSql('nr', { fromExclusiveParam: 2, throughParam: null })).toBe(
      '(char_length(nr), nr COLLATE "C") > (char_length($2::text), $2::text COLLATE "C")',
    );
    expect(nrRangeSql('t.nr', { fromExclusiveParam: null, throughParam: 3 })).toBe(
      '(char_length(t.nr), t.nr COLLATE "C") <= (char_length($3::text), $3::text COLLATE "C")',
    );
    expect(nrRangeSql('nr', { fromExclusiveParam: 1, throughParam: 2 })).toMatch(/^\(.* > .* AND .* <= .*\)$/);
    expect(nrRangeSql('nr', { fromExclusiveParam: null, throughParam: null })).toBe('TRUE');
    expect(() => nrRangeSql('nr; DROP TABLE x', { fromExclusiveParam: 1, throughParam: null })).toThrow();
    expect(() => nrRangeSql('nr', { fromExclusiveParam: 0, throughParam: null })).toThrow();
    expect(NR_DESC).toBe('char_length(nr) DESC, nr COLLATE "C" DESC');
  });

  it('the SQL predicate and compareNr agree on 240 pairs incl. 19-, 20- and 36-digit nr and 9 < 10', async () => {
    const db = await migratedDb();
    const sql = `SELECT ${nrRangeSql('v.a', { fromExclusiveParam: 1, throughParam: null })} AS gt,
                        ${nrRangeSql('v.a', { fromExclusiveParam: null, throughParam: 1 })} AS le
                   FROM (SELECT $2::text AS a) v`;
    const ps = pairs();
    expect(ps.length).toBeGreaterThanOrEqual(200);
    for (const [a, b] of ps) {
      const [row] = await db.query<{ gt: boolean; le: boolean }>(sql, [b, a]);
      expect(row!.gt, `${a} > ${b}`).toBe(compareNr(a, b) === 1);
      expect(row!.le, `${a} <= ${b}`).toBe(compareNr(a, b) <= 0);
      expect(BigInt(a) > BigInt(b)).toBe(compareNr(a, b) === 1); // oracle
    }
    expect(compareNr('9', '10')).toBe(-1);
    expect(compareNr('7', '7')).toBe(0);
  }, 240_000);

  it('NR_DESC orders 19/20/36-digit values highest first', async () => {
    const db = await migratedDb();
    const vals = ['9', '10', '9'.repeat(19), `1${'0'.repeat(19)}`, `1${'0'.repeat(35)}`];
    const rows = await db.query<{ nr: string }>(
      `SELECT nr FROM (VALUES ${vals.map((_, i) => `($${i + 1}::text)`).join(',')}) v(nr) ORDER BY ${NR_DESC}`,
      vals,
    );
    expect(rows.map((r) => r.nr)).toEqual([...vals].reverse());
  });
});
