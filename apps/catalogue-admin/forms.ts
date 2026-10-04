/**
 * Form bodies — item 3, build unit U-C5.
 *
 * Writes are plain HTML form posts (`application/x-www-form-urlencoded`). The body is capped at
 * 64 KiB: a declared `Content-Length` above the cap is refused (413) before a byte is read, and a body
 * that streams past the cap is refused as soon as it does. Nothing beyond the cap is ever held in
 * memory. Either way the request still has body bytes on the wire when the 413 goes out, so
 * `server.ts`'s `send()` adds `Connection: close` and Node ends the socket rather than draining the
 * rest. Until that close happens, a streamed remainder is read and discarded (never kept), and past 16×
 * the cap the socket is destroyed outright. Any other content type is 415; there is no JSON, multipart
 * or file upload.
 */
import type { IncomingMessage } from 'node:http';

export const FORM_BODY_LIMIT_BYTES = 64 * 1024;
/** A streamed body past the cap is discarded until the socket closes; past this many times the cap it is cut. */
const DISCARD_CEILING_FACTOR = 16;

export type FormResult =
  | { readonly ok: true; readonly form: URLSearchParams }
  | { readonly ok: false; readonly status: 400 | 413 | 415 };

export function isFormContentType(header: string | undefined): boolean {
  if (header === undefined) return false;
  const [type] = header.split(';');
  return type?.trim().toLowerCase() === 'application/x-www-form-urlencoded';
}

export function readForm(req: IncomingMessage, limit: number = FORM_BODY_LIMIT_BYTES): Promise<FormResult> {
  if (!isFormContentType(req.headers['content-type'])) return Promise.resolve({ ok: false, status: 415 });
  const declared = req.headers['content-length'];
  if (declared !== undefined && (!/^\d+$/.test(declared) || Number(declared) > limit)) {
    return Promise.resolve({ ok: false, status: /^\d+$/.test(declared) ? 413 : 400 });
  }
  return new Promise<FormResult>((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    const finish = (result: FormResult): void => {
      if (settled) return;
      settled = true;
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      resolve(result);
    };
    const onData = (chunk: Buffer): void => {
      total += chunk.length;
      if (total > limit) {
        chunks.length = 0;
        finish({ ok: false, status: 413 });
        // Until the 413 (sent with `Connection: close`) ends the socket, whatever still arrives is
        // DISCARDED, never kept. Past DISCARD_CEILING_FACTOR × the cap the socket is destroyed outright.
        let discarded = total;
        req.on('data', (more: Buffer) => {
          discarded += more.length;
          if (discarded > limit * DISCARD_CEILING_FACTOR) req.socket.destroy();
        });
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = (): void => {
      finish({ ok: true, form: new URLSearchParams(Buffer.concat(chunks).toString('utf8')) });
    };
    const onError = (): void => finish({ ok: false, status: 400 });
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
  });
}
