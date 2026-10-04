import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { makeEngine } from './fixtures';

const dir = mkdtempSync(join(tmpdir(), 'checkout-proto-score-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function cli(...args: string[]) {
  const tsx = join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs');
  return spawnSync(process.execPath, [tsx, 'scripts/score-cli.ts', ...args], { cwd: process.cwd(), encoding: 'utf8' });
}

describe('npm run score -- <log.json>', () => {
  it('prints the ScoreResult for an exported log', () => {
    const { engine } = makeEngine('B');
    engine.tapTile('cappuccino', 'segment', 'lille');
    engine.selectTender('card');
    engine.finalise();
    const file = join(dir, 'session.json');
    writeFileSync(file, engine.exportLog().json);
    const r = cli(file);
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.participantCode).toBe('P01');
    expect(out.orders[0]).toMatchObject({ label: 'O1', hasDiscrepancy: false });
    expect(out.missing).toHaveLength(11);
  }, 60_000);

  it('exits non-zero with usage when given nothing, and reports unreadable files', () => {
    expect(cli().status).toBe(2);
    const bad = cli(join(dir, 'nope.json'));
    expect(bad.status).toBe(1);
    expect(JSON.parse(bad.stdout).error).toBeTruthy();
  }, 60_000);
});
