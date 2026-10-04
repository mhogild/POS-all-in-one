/**
 * U-C1 · AC-9 — the system-assigned article ids. Pure; no database.
 *
 * `'V'` (variant) / `'M'` (modifier option) + 32 lowercase hex = 33 characters, within SAF-T's
 * `IdentificationString36`. A category's `art_group_id` is `'G'` + 32 hex. The DB CHECKs in the
 * catalogue migration pin the same shapes; `schema.test.ts` proves those.
 */
import { describe, expect, it } from 'vitest';
import { newArtGroupId, newArtId } from '../../src/catalogue/artid';

describe('newArtId', () => {
  it.each([['V' as const], ['M' as const]])('mints %s + 32 lowercase hex (33 chars)', (kind) => {
    const id = newArtId(kind);
    expect(id).toMatch(new RegExp(`^${kind}[0-9a-f]{32}$`));
    expect(id.length).toBe(33);
    expect(id.length).toBeLessThanOrEqual(36);
  });

  it('draws 1 000 unique ids per kind', () => {
    for (const kind of ['V', 'M'] as const) {
      const ids = new Set(Array.from({ length: 1000 }, () => newArtId(kind)));
      expect(ids.size).toBe(1000);
    }
  });

  it('refuses a kind that is not V or M at runtime', () => {
    expect(() => newArtId('G' as unknown as 'V')).toThrow();
    expect(() => newArtId('v' as unknown as 'V')).toThrow();
  });
});

describe('newArtGroupId', () => {
  it("mints 'G' + 32 lowercase hex", () => {
    const id = newArtGroupId();
    expect(id).toMatch(/^G[0-9a-f]{32}$/);
    expect(id.length).toBe(33);
  });

  it('draws 1 000 unique ids', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => newArtGroupId()));
    expect(ids.size).toBe(1000);
  });
});
