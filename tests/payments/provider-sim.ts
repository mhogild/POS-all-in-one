/**
 * S-PT1 · a card-provider SIMULATOR over loopback HTTP (node:http, 127.0.0.1, ephemeral port). TEST-ONLY.
 * Its own charge ledger is the ground truth for "what was charged". The wire shape is OUR assumption about a
 * generic provider (idempotent charge by reference, lookup by reference, cancel); no real provider is modelled.
 *   POST /charges {reference, amountMinor}   GET /charges/:ref   POST /charges/:ref/cancel
 * Assumptions item 10 must check against a real provider: same reference + same amount = same charge; same
 * reference + other amount = refused; cancel of an unknown reference leaves a cancelled tombstone.
 */
import { createServer, type IncomingMessage, type ServerResponse, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface Charge { reference: string; amountMinor: number; status: 'pending' | 'approved' | 'declined' | 'cancelled'; providerRef: string }
export type FaultKind =
  | 'drop-request'    // the request never arrives: socket destroyed before any processing
  | 'drop-response'   // the request is processed, then the answer is lost
  | 'hold'            // the request is delayed in the network; processed on release(), answer to a dead socket
  | 'down'            // 503 (a lookup outage)
  | 'decline' | 'pending'
  | 'amount'          // approve, but for `amount` instead of the requested amount
  | 'approve-first';  // on cancel: the customer's approval lands just before the cancel
export interface Fault { on: 'charge' | 'lookup' | 'cancel'; kind: FaultKind; ref?: string; times?: number; amount?: number }
export interface Request { on: 'charge' | 'lookup' | 'cancel'; ref: string; amountMinor?: number }

export interface Sim {
  readonly url: string;
  readonly requests: Request[];
  inject(f: Fault): void;
  release(): void;
  ledger(): Charge[];
  approved(): Charge[];
  close(): Promise<void>;
}

export async function startSim(): Promise<Sim> {
  const charges = new Map<string, Charge>();
  const requests: Request[] = [];
  const faults: Fault[] = [];
  const held: Array<() => void> = [];
  let seq = 0;

  const take = (on: Fault['on'], ref: string): Fault | undefined => {
    const f = faults.find((x) => x.on === on && (x.ref === undefined || x.ref === ref) && (x.times ?? 1) > 0);
    if (f !== undefined) f.times = (f.times ?? 1) - 1;
    return f;
  };
  const record = (reference: string, amountMinor: number, status: Charge['status']): Charge => {
    const c: Charge = { reference, amountMinor, status, providerRef: `ch-${String(++seq).padStart(6, '0')}` };
    charges.set(reference, c);
    return c;
  };
  const answer = (res: ServerResponse, code: number, body: unknown): void => {
    if (res.destroyed || res.writableEnded) return;
    res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  };

  function process(on: Fault['on'], ref: string, amountMinor: number | undefined, f: Fault | undefined): [number, unknown] {
    const existing = charges.get(ref);
    if (on === 'lookup') return existing === undefined ? [404, { status: 'not-found' }] : [200, existing];
    if (on === 'cancel') {
      if (existing === undefined) return [200, record(ref, 0, 'cancelled')];                 // tombstone
      if (existing.status === 'pending' && f?.kind === 'approve-first') existing.status = 'approved';
      if (existing.status === 'pending') existing.status = 'cancelled';
      return [existing.status === 'approved' ? 409 : 200, existing];
    }
    if (existing !== undefined) {
      return existing.amountMinor !== amountMinor && existing.status !== 'cancelled'
        ? [409, { error: 'reference-reuse' }] : [200, existing];                              // idempotent on reference
    }
    const status = f?.kind === 'decline' ? 'declined' : f?.kind === 'pending' ? 'pending' : 'approved';
    return [200, record(ref, f?.kind === 'amount' ? f.amount! : amountMinor!, status)];
  }

  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    let raw = '';
    req.on('data', (d: Buffer) => { raw += d.toString(); });
    req.on('end', () => {
      const m = /^\/charges(?:\/([A-Za-z0-9-]+))?(\/cancel)?$/.exec(req.url ?? '');
      if (m === null) return answer(res, 404, {});
      const body = raw === '' ? {} : (JSON.parse(raw) as { reference?: string; amountMinor?: number });
      const on: Fault['on'] = m[2] !== undefined ? 'cancel' : req.method === 'GET' ? 'lookup' : 'charge';
      const ref = m[1] ?? body.reference ?? '';
      requests.push({ on, ref, ...(body.amountMinor === undefined ? {} : { amountMinor: body.amountMinor }) });
      const f = take(on, ref);
      if (f?.kind === 'drop-request') { req.socket.destroy(); return; }
      if (f?.kind === 'down') return answer(res, 503, { error: 'down' });
      if (f?.kind === 'hold') {
        held.push(() => { const [code, out] = process(on, ref, body.amountMinor, undefined); answer(res, code, out); });
        return;
      }
      const [code, out] = process(on, ref, body.amountMinor, f);
      if (f?.kind === 'drop-response') { req.socket.destroy(); return; }
      answer(res, code, out);
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    inject: (f) => { faults.push({ times: 1, ...f }); },
    release: () => { held.splice(0).forEach((h) => h()); },
    ledger: () => [...charges.values()],
    approved: () => [...charges.values()].filter((c) => c.status === 'approved'),
    close: () => new Promise<void>((ok) => { server.closeAllConnections(); server.close(() => ok()); }),
  };
}
