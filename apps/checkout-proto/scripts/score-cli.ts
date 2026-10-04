// npm run score -- <session-log.json> [more.json ...]
// Prints the ScoreResult JSON (DISCOVERY.md §6.4) for each exported session log. Reads local
// files only; nothing is sent anywhere.
import { readFileSync } from 'node:fs';
import { MENU } from '../src/catalogue/menu';
import type { SessionLog } from '../src/log/types';
import { score } from '../src/scoring/score';
import { SCRIPT_KEY } from '../src/script/key';

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('Usage: npm run score -- <session-P03-A-b1-....json> [more.json ...]');
  process.exit(2);
}

let failed = false;
const results = files.map((file) => {
  try {
    const log = JSON.parse(readFileSync(file, 'utf8')) as SessionLog;
    return score(log, SCRIPT_KEY, MENU);
  } catch (err) {
    failed = true;
    return { file, error: err instanceof Error ? err.message : String(err) };
  }
});

process.stdout.write(`${JSON.stringify(results.length === 1 ? results[0] : results, null, 2)}\n`);
process.exit(failed ? 1 : 0);
