/**
 * U-C5 — boot (RESEARCH §6.7, PLAN §1 "Admin data source"; D-168).
 *
 * The admin runs on an IN-MEMORY PGlite it creates itself: `createPGliteDriver` -> `migrate` -> Café
 * Prøve. It never uses the environment-selected driver and never reads the database URL, so even with
 * that variable set to garbage (or, on CI's Postgres leg, to the real `pos_app` database) it boots on
 * PGlite and touches nothing else. Needs no Postgres role: nothing here connects to Postgres.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { DEFAULT_ADMIN_PORT, parseAdminPort } from '../../../apps/catalogue-admin/boot';
import { listCategories, SEED_COMPANY } from '../../../src/catalogue/index';
import { bootSignedIn, expectHardened, send } from './http';

const DIR = fileURLToPath(new URL('../../../apps/catalogue-admin/', import.meta.url));

describe('boot', () => {
  it('with DATABASE_URL=postgres://invalid it still boots on an in-memory PGlite, seeded with Café Prøve', async () => {
    const saved = process.env['DATABASE_URL'];
    process.env['DATABASE_URL'] = 'postgres://invalid:invalid@invalid.invalid:1/invalid';
    try {
      const admin = await bootSignedIn();
      try {
        const [version] = await admin.db.query<{ v: string }>('SELECT pg_catalog.version() AS v');
        expect(version?.v).toMatch(/PGlite/);
        const [company] = await admin.db.query<{ cvr: string; name: string }>('SELECT cvr, name FROM company WHERE id = $1', [admin.companyId]);
        expect(company).toEqual({ cvr: SEED_COMPANY.cvr, name: SEED_COMPANY.name });
        const names = (await listCategories(admin.db, admin.companyId)).map((c) => c.name);
        expect(names).toEqual(expect.arrayContaining(['Varme drikke', 'Kolde drikke', 'Kage', 'Frokost']));
        const res = await send({ port: admin.port });
        expect(res.status).toBe(200);
        for (const name of names) expect(res.body).toContain(name);
        expect(res.body).toContain('nulstilles til Café Prøve');
        expectHardened(res);
      } finally {
        await admin.close();
      }
    } finally {
      if (saved === undefined) delete process.env['DATABASE_URL'];
      else process.env['DATABASE_URL'] = saved;
    }
  }, 90_000);

  it('two boots are two independent in-memory databases (nothing persists, nothing is shared)', async () => {
    const a = await bootSignedIn({ signIn: false });
    const b = await bootSignedIn({ signIn: false });
    try {
      expect(a.port).not.toBe(b.port);
      expect(a.companyId).not.toBe(b.companyId);
      expect(await b.db.query('SELECT id FROM company WHERE id = $1', [a.companyId])).toEqual([]);
    } finally {
      await a.close();
      await b.close();
    }
  }, 90_000);

  it('ADMIN_PORT: unset or empty -> 4317; a port 1..65535 is taken; anything else throws', () => {
    expect(DEFAULT_ADMIN_PORT).toBe(4317);
    expect(parseAdminPort(undefined)).toBe(4317);
    expect(parseAdminPort('')).toBe(4317);
    expect(parseAdminPort('8080')).toBe(8080);
    expect(parseAdminPort('65535')).toBe(65535);
    for (const bad of ['0', '65536', '-1', 'abc', '80 ', ' 80', '1e3', '0x50', '4317.0', '123456']) {
      expect(() => parseAdminPort(bad), bad).toThrow(/ADMIN_PORT/);
    }
  });

  it('no admin file mentions createDb or DATABASE_URL, comments included', () => {
    const files: string[] = [];
    const walk = (rel: string): void => {
      for (const e of readdirSync(join(DIR, rel), { withFileTypes: true })) {
        const p = rel === '' ? e.name : `${rel}/${e.name}`;
        if (e.isDirectory()) walk(p);
        else files.push(p);
      }
    };
    walk('');
    expect(files).toContain('boot.ts');
    for (const file of files) {
      const text = readFileSync(join(DIR, file), 'utf8');
      expect(text, file).not.toMatch(/createDb|DATABASE_URL/);
    }
  });
});
