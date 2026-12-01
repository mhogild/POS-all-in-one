/**
 * The till's DEV entry point — item 4, U-K5b (D-421 under S-1-A); PIN sign-in since item 5, U-A7b (D-867).
 * This is NOT a production entry point: it runs `bootTill()`'s in-memory dev boot with a throwaway key, and no production entry point may reuse
 * `bootTill`/`startTill` (D-437 (10)). Run from the repo root, after `npm run build` in apps/till/web:
 *
 *   NODE_ENV=development npx tsx apps/till/server/main.ts
 *
 * `NODE_ENV=development` (or `test`) is REQUIRED: with it unset, or `production`, this exits before it prompts, seeds or
 * listens (SA-5 (7)). http://127.0.0.1:4318/ (or `TILL_PORT`). LOCAL ONLY: never deploy it, never tunnel it, never put it on a
 * LAN (each is a new S-1 question). The data, the staff and the signing key live in memory and die with the process.
 *
 * Three synthetic dev people are created (a manager, two staff). Their PINs are typed at the terminal, twice each, with no
 * echo (D-578 pattern, as the catalogue admin). With no TTY on stdin this refuses to start, before it listens. A PIN is never
 * read from an argument, an environment variable or a file, and never printed (a source-scan test holds that).
 * `TILL_PORT` and `NODE_ENV` are the only environment variables this file reads; the host is fixed in `server.ts`.
 */
import './routes'; // FIRST: tsx keepNames workaround (route modules before server.ts evaluates them)
import { LISTEN_HOST, startTill } from './server';
import type { DevStaffKey } from './dev-staff';

const DEFAULT_TILL_PORT = 4318;

function parseTillPort(raw: string | undefined): number {
  if (raw === undefined || raw === '') return DEFAULT_TILL_PORT;
  if (!/^[0-9]{1,5}$/.test(raw) || Number(raw) < 1 || Number(raw) > 65535) throw new Error(`TILL_PORT must be 1-65535, got ${JSON.stringify(raw)}`);
  return Number(raw);
}

const nodeEnv = process.env['NODE_ENV'];
if (nodeEnv !== 'development' && nodeEnv !== 'test') {
  console.error('Kasse (dev): NODE_ENV skal være "development" (eller "test"). Starter ikke.');
  process.exit(1);
}
if (process.stdin.isTTY !== true) {
  console.error('Kasse (dev): PIN-koderne skal skrives i en terminal (stdin er ikke en terminal). Starter ikke.');
  process.exit(1);
}

const MAX_TYPED = 64;

/** One line from the TTY with no echo. Backspace edits; Ctrl-C aborts. */
function readHidden(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stderr.write(prompt);
    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    stdin.resume();
    let typed = '';
    const finish = (settle: () => void): void => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stderr.write('\n');
      settle();
    };
    const onData = (chunk: string): void => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') return finish(() => resolve(typed));
        if (ch === '\u0003') return finish(() => reject(new Error('afbrudt')));
        if (ch === '\u007f' || ch === '\b') typed = typed.slice(0, -1);
        else if (ch >= ' ' && typed.length < MAX_TYPED) typed += ch;
      }
    };
    stdin.on('data', onData);
  });
}

const WHO: Readonly<Record<DevStaffKey, string>> = {
  manager: 'lederen "Leder D." (6 cifre)',
  'staff-1': 'medarbejderen "Anna D." (4-6 cifre)',
  'staff-2': 'medarbejderen "Bo D." (4-6 cifre)',
};

const running = await startTill(parseTillPort(process.env['TILL_PORT']), {
  obtainPin: async (who, refusal) => {
    if (refusal !== undefined) console.error(`PIN afvist (${refusal}). Ingen gentagelser eller rækker. Prøv igen.`);
    const pin = await readHidden(`Vælg PIN til ${WHO[who]}: `);
    const confirmation = await readHidden('Gentag PIN: ');
    return { pin, confirmation };
  },
});
console.log(`Kasse (dev): http://${LISTEN_HOST}:${running.port}/ (kun denne maskine; salg, medarbejdere og nøgle nulstilles ved genstart)`);

const stop = (): void => {
  running.close().then(
    () => process.exit(0),
    () => process.exit(1),
  );
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
