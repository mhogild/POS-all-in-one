/**
 * The till's static files — item 4, U-K5b (PLAN §3 U-K5b, F8/R3).
 *
 * The ONE file in `apps/till/server` that touches the filesystem, and it reads only the built web app:
 * `apps/till/web/dist/index.html` and the files Vite's manifest (`dist/.vite/manifest.json`) names.
 * Everything is read ONCE, at start-up, into an in-memory map keyed by the exact URL path. A request
 * path is only ever a key into that map: never joined onto a directory, decoded or normalised, and it
 * never reaches the filesystem. Anything not in the map is a 404.
 *
 * The allow-list is `/` plus `/assets/<file>` for each manifest file. A manifest entry that is not a
 * plain `assets/<name>` path, or has an unknown extension, refuses the start: the build is wrong.
 */
import { readFileSync } from 'node:fs';

export interface StaticFile {
  readonly body: Buffer;
  readonly contentType: string;
}
export type StaticSite = ReadonlyMap<string, StaticFile>;

/** The built web app, next to this server. The only directory this module reads. */
export const DIST_DIR = new URL('../web/dist/', import.meta.url);

const TYPES: Readonly<Record<string, string>> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};
const ASSET = /^assets\/[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

interface ManifestChunk { file?: unknown; css?: unknown; assets?: unknown }

function manifestFiles(manifest: unknown): string[] {
  if (typeof manifest !== 'object' || manifest === null) throw new Error('till: dist manifest is not an object');
  const out = new Set<string>();
  for (const chunk of Object.values(manifest as Record<string, ManifestChunk>)) {
    const listed = [chunk.file, ...(Array.isArray(chunk.css) ? chunk.css : []), ...(Array.isArray(chunk.assets) ? chunk.assets : [])];
    for (const f of listed) {
      if (f === undefined) continue;
      if (typeof f !== 'string' || !ASSET.test(f) || f.includes('..')) throw new Error(`till: unexpected manifest path ${JSON.stringify(f)}`);
      out.add(f);
    }
  }
  return [...out];
}

/** Reads the built app into memory. Throws if it is not built (`npm run build` in apps/till/web). */
export function loadSite(dist: URL = DIST_DIR): StaticSite {
  const read = (rel: string): Buffer => readFileSync(new URL(rel, dist));
  const site = new Map<string, StaticFile>();
  site.set('/', Object.freeze({ body: read('index.html'), contentType: 'text/html; charset=utf-8' }));
  for (const file of manifestFiles(JSON.parse(read('.vite/manifest.json').toString('utf8')))) {
    const type = TYPES[file.slice(file.lastIndexOf('.'))];
    if (type === undefined) throw new Error(`till: no content type for ${file}`);
    site.set(`/${file}`, Object.freeze({ body: read(file), contentType: type }));
  }
  return site;
}
