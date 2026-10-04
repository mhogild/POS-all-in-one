/**
 * U-C5 — AC-21: the route table (D-107, D-167).
 *
 * Runs over the WHOLE of `ROUTES`, so every route U-C6 adds is covered without editing this file —
 * unless it introduces a new top-level path segment, which must then be added below on purpose.
 *
 * One of three D-107 backstops (with the AC-17 import-boundary walk and code review): no route may
 * sell, refund, correct, finalise, touch the journal or take payment. `recordCorrection` has no caller
 * authorisation; a route to it before item 5's manager PIN is an S-1 stop.
 */
import { describe, expect, it } from 'vitest';

import { ROUTES } from '../../../apps/catalogue-admin/routes';

const FORBIDDEN = /sale|refund|correct|finali|journal|payment/i;
/** Catalogue and preview paths only. A new first segment is a deliberate edit here. */
const ALLOWED_FIRST_SEGMENTS = new Set(['', 'kategori', 'vare', 'variant', 'akse', 'tilvalg', 'tilvalgsgruppe', 'forhaandsvisning']);

describe('AC-21 · the route table', () => {
  it('is not empty (an empty table would pass every rule below)', () => {
    expect(ROUTES.length).toBeGreaterThanOrEqual(4);
  });

  it('every GET route is kind "read" and every "write" route is POST — and every POST is a write (PRG)', () => {
    for (const route of ROUTES) {
      if (route.method === 'GET') expect(route.kind, `${route.method} ${route.path}`).toBe('read');
      if (route.kind === 'write') expect(route.method, `${route.method} ${route.path}`).toBe('POST');
      if (route.method === 'POST') expect(route.kind, `${route.method} ${route.path}`).toBe('write');
      expect(['GET', 'POST']).toContain(route.method);
    }
  });

  it('no path or handler name sells, refunds, corrects, finalises, touches the journal or takes payment (D-107)', () => {
    for (const route of ROUTES) {
      expect(route.path, route.path).not.toMatch(FORBIDDEN);
      expect(route.handler.name.length, `${route.path} has an anonymous handler; name it so this check means something`).toBeGreaterThan(0);
      expect(route.handler.name, route.path).not.toMatch(FORBIDDEN);
    }
  });

  it('only catalogue and preview paths: absolute, no query, no dots, a known first segment', () => {
    for (const { path } of ROUTES) {
      expect(path, path).toMatch(/^\/[a-z0-9/-]*$/);
      expect(path === '/' || !path.endsWith('/'), path).toBe(true);
      expect(ALLOWED_FIRST_SEGMENTS.has(path.split('/')[1] ?? ''), path).toBe(true);
    }
  });

  it('each (method, path) appears once, and the table cannot be mutated at runtime', () => {
    const keys = ROUTES.map((r) => `${r.method} ${r.path}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(Object.isFrozen(ROUTES)).toBe(true);
    for (const route of ROUTES) expect(Object.isFrozen(route), route.path).toBe(true);
  });

  it('the guard alone would not save a GET that writes: so reads are named as reads', () => {
    // A read handler's name must not look like a write (create/rename/archive/…): catches a mutating
    // handler registered as kind 'read' by mistake, which the kind/method rule cannot see.
    const WRITE_VERB = /create|rename|update|archive|restore|reorder|attach|detach|set|add|write/i;
    for (const route of ROUTES.filter((r) => r.kind === 'read')) {
      expect(route.handler.name, route.path).not.toMatch(WRITE_VERB);
    }
  });
});
