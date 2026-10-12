/**
 * The till's DEV entry point — item 4, U-K5b (D-421 under S-1-A). NOT a production entry point: it runs
 * `bootTill()`'s in-memory dev boot with a throwaway key, and no production entry point may reuse
 * `bootTill`/`startTill` (D-437 (10)). Run from the repo root, after
 * `npm run build` in apps/till/web:
 *
 *   npx tsx apps/till/server/main.ts
 *
 * http://127.0.0.1:4318/ (or `TILL_PORT`). LOCAL ONLY: never deploy it, never tunnel it, never put it on a
 * LAN (each is a new S-1 question). The data and the signing key live in memory and die with the process.
 * `TILL_PORT` is the only environment variable this file reads; the host is fixed in `server.ts`.
 */
import { LISTEN_HOST, startTill } from './server';

const DEFAULT_TILL_PORT = 4318;

function parseTillPort(raw: string | undefined): number {
  if (raw === undefined || raw === '') return DEFAULT_TILL_PORT;
  if (!/^[0-9]{1,5}$/.test(raw) || Number(raw) < 1 || Number(raw) > 65535) throw new Error(`TILL_PORT must be 1-65535, got ${JSON.stringify(raw)}`);
  return Number(raw);
}

const running = await startTill(parseTillPort(process.env['TILL_PORT']));
console.log(`Kasse (dev): http://${LISTEN_HOST}:${running.port}/ (kun denne maskine; salg og nøgle nulstilles ved genstart)`);

const stop = (): void => {
  running.close().then(
    () => process.exit(0),
    () => process.exit(1),
  );
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
