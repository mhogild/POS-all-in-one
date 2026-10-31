/**
 * `npm run staff:bootstrap` — the host-only entry point for `cli.ts` (AUTH-DESIGN §6.3; U-A5b, D-524).
 *
 * Wiring only. The refusals (non-TTY, no/remote database, no pepper) live in `runStaffCli` and are tested there.
 * THIS FILE CONFIGURES NO PEPPER SOURCE ON PURPOSE: where the production pepper lives is `ESCALATION.md` S-2 (credential
 * custody) and is not decided. `loadPepper` therefore always throws `PepperSourceNotConfiguredError`, and the real
 * command stops with `pepper-source-not-configured` until the human answers S-2 and that one function is filled in.
 * It reads no key file and no pepper environment variable, and invents no default location.
 */
import { createDb, type DbDriver } from '../db/port';
import { runStaffCli, type CliHost } from './cli';
import type { PepperPort } from './pepper';

class PepperSourceNotConfiguredError extends Error {
  constructor() {
    super('no PIN pepper source is configured on this host (S-2 open)');
    this.name = 'PepperSourceNotConfiguredError';
  }
}

/** Characters that arrived after a line's Enter (a pasted "PIN⏎PIN⏎"); the next `readSecret` consumes them first. */
let carry = '';

/**
 * Reads one line from the TTY without echo (raw mode); Ctrl-C and Ctrl-D abort, backspace edits, and bytes after the
 * Enter stay for the next read. Nothing is written back.
 */
function readSecret(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stdout.write(prompt);
    let line = '';
    let settled = false;
    const finish = (): void => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      process.stdout.write('\n');
    };
    const consume = (text: string): void => {
      const chars = [...text];
      for (let i = 0; i < chars.length && !settled; i += 1) {
        const ch = chars[i]!;
        if (ch === '\r' || ch === '\n') {
          settled = true;
          carry = chars.slice(i + 1).join('').replace(/^\n/, '');
          finish();
          resolve(line);
        } else if (ch === '\u0003' || ch === '\u0004') {
          settled = true;
          carry = '';
          finish();
          reject(new Error('aborted'));
        } else if (ch === '\u007f' || ch === '\b') line = line.slice(0, -1);
        else line += ch;
      }
    };
    const onData = (chunk: Buffer): void => consume(chunk.toString('utf8'));
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
    if (carry !== '') {
      const pending = carry;
      carry = '';
      consume(pending);
    }
  });
}

const host: CliHost = {
  env: process.env,
  io: {
    stdinIsTTY: process.stdin.isTTY === true,
    stdoutIsTTY: process.stdout.isTTY === true,
    out: (line) => console.log(line),
    err: (line) => console.error(line),
    readSecret,
  },
  openDb: (): Promise<DbDriver> => createDb(process.env['DATABASE_URL'], { purpose: 'app' }),
  loadPepper: (): PepperPort => {
    throw new PepperSourceNotConfiguredError();
  },
};

process.exitCode = await runStaffCli(process.argv.slice(2), host);
