/**
 * Raw HTTP for the admin tests — item 3, build unit U-C5. Not a test file.
 *
 * `node:http` rather than `fetch`, because the tests must FORGE what a browser would never let a page
 * set: a hostile `Host`, a missing `Host`, an `Origin` of `null`, a body bigger than declared limits.
 */
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { expect } from 'vitest';

import { SECURITY_HEADERS } from '../../../apps/catalogue-admin/headers';

export interface RawResponse {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

export interface RawRequest {
  readonly port: number;
  readonly method?: string;
  readonly path?: string;
  /** `null` sends NO Host header at all; omitted sends `127.0.0.1:<port>`. */
  readonly host?: string | null;
  readonly origin?: string;
  readonly contentType?: string;
  readonly body?: string | Buffer;
  /** Send the body as chunked transfer, without a Content-Length. */
  readonly chunked?: boolean;
  readonly headers?: Readonly<Record<string, string>>;
}

export function send(req: RawRequest): Promise<RawResponse> {
  const headers: Record<string, string> = { ...req.headers };
  if (req.host !== null) headers['Host'] = req.host ?? `127.0.0.1:${req.port}`;
  if (req.origin !== undefined) headers['Origin'] = req.origin;
  if (req.contentType !== undefined) headers['Content-Type'] = req.contentType;
  if (req.body !== undefined && req.chunked !== true) headers['Content-Length'] = String(Buffer.byteLength(req.body));
  return new Promise((resolve, reject) => {
    const r = httpRequest(
      {
        host: '127.0.0.1',
        port: req.port,
        method: req.method ?? 'GET',
        path: req.path ?? '/',
        headers,
        setHost: false,
        agent: false,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
        res.on('error', reject);
      },
    );
    // A server that refuses a large body may close the socket while we are still writing it; the
    // response has usually arrived by then, so a write-side reset is not a test failure by itself.
    r.on('error', reject);
    if (req.body !== undefined) r.write(req.body);
    r.end();
  });
}

/** A form POST from the admin's own origin. */
export function post(port: number, path: string, form: Readonly<Record<string, string>>, host = `127.0.0.1:${port}`): Promise<RawResponse> {
  return send({
    port,
    method: 'POST',
    path,
    host,
    origin: `http://${host}`,
    contentType: 'application/x-www-form-urlencoded',
    body: new URLSearchParams(form).toString(),
  });
}

/** AC-20: the four security headers on this response, and no `Access-Control-*` header. */
export function expectHardened(res: RawResponse): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    expect(res.headers[name.toLowerCase()], `${name} on a ${res.status}`).toBe(value);
  }
  expect(Object.keys(res.headers).filter((h) => h.toLowerCase().startsWith('access-control-')), `CORS on a ${res.status}`).toEqual([]);
}
