/**
 * `npm run admin` — item 3, build unit U-C5; sign-in since item 5, U-A6.
 *
 * Boots the catalogue admin on http://127.0.0.1:4317/ (or `ADMIN_PORT`). Local only: never deploy
 * it and never tunnel it (D-168). The port is the only setting; the host is fixed in `server.ts`.
 *
 * The dev manager's PIN is typed at the terminal, twice, with no echo (D-578). With no TTY on stdin
 * this refuses to start, before it listens. The PIN is never read from an argument, an environment
 * variable or a file, and never printed (a source-scan test holds that).
 */
import { bootAdmin, parseAdminPort } from './boot';
import { LISTEN_HOST } from './server';

if (process.stdin.isTTY !== true) {
  console.error('Katalog-admin: lederens PIN skal skrives i en terminal (stdin er ikke en terminal). Starter ikke.');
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

const admin = await bootAdmin(parseAdminPort(process.env['ADMIN_PORT']), {
  obtainPin: async (refusal) => {
    if (refusal !== undefined) console.error(`PIN afvist (${refusal}). En leder-PIN er 6 cifre uden mønster. Prøv igen.`);
    const pin = await readHidden('Vælg PIN til lederen (6 cifre): ');
    const confirmation = await readHidden('Gentag PIN: ');
    return { pin, confirmation };
  },
});
console.log(`Katalog-admin: http://${LISTEN_HOST}:${admin.port}/ (kun denne maskine; data nulstilles ved genstart)`);

const stop = (): void => {
  admin.close().then(
    () => process.exit(0),
    () => process.exit(1),
  );
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
