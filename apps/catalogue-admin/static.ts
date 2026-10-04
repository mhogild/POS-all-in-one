/**
 * Static files — item 3, build unit U-C5 (AC-20).
 *
 * A FIXED, in-memory allow-list keyed by the exact URL path. A request path is only ever a key into
 * this map: it is never joined onto a directory, never decoded, never normalised, and never reaches
 * the filesystem. `/static/../package.json`, `/static/%2e%2e/package.json`, `/static/admin.css/`, and
 * every other path not listed below are simply absent, and the server answers 404.
 */
import { ADMIN_CSS } from './admin-css';

export interface StaticFile {
  readonly body: string;
  readonly contentType: string;
}

const FILES: ReadonlyMap<string, StaticFile> = new Map<string, StaticFile>([
  ['/static/admin.css', Object.freeze({ body: ADMIN_CSS, contentType: 'text/css; charset=utf-8' })],
]);

/** The allow-listed URL paths, for tests and review. */
export const STATIC_PATHS: readonly string[] = Object.freeze([...FILES.keys()]);

export function staticFile(urlPath: string): StaticFile | undefined {
  return FILES.get(urlPath);
}
