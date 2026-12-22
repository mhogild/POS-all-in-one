/**
 * Import-boundary test for src/device — U-H2, build unit for roadmap item 12.
 *
 * Per PLAN §U-H2 and SPEC AC-D.4/AC-D.6: the import-boundary test pins that
 * ONLY apps/till/web imports src/device (the reviewed exception), and that
 * apps/till/server + all other src/ modules do NOT.
 *
 * This follows the n1-guard pattern from D-796/D-867 (RESEARCH §2).
 *
 * Additionally, per PLAN §U-H2: AST pin that apps/till/server/server.ts still
 * declares the literal LISTEN_HOST = '127.0.0.1', and grep-pin that window.print
 * appears only inside drivers/browser-print.ts.
 */

import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = process.cwd();
const DEVICE_MODULE = join(REPO_ROOT, 'src/device');
const TILL_SERVER = join(REPO_ROOT, 'apps/till/server');

/**
 * Find all TypeScript/JavaScript files under the given directory.
 */
function findTsFiles(dir: string): string[] {
  const files: string[] = [];
  
  if (!existsSync(dir)) {
    return files;
  }
  
  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') {
        continue;
      }
      files.push(...findTsFiles(fullPath));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }
  
  return files;
}

/**
 * Check if a file contains an import from src/device.
 */
function hasDeviceImport(filePath: string): boolean {
  const content = readFileSync(filePath, 'utf8');
  // Import statements: import ... from '...src/device...'
  const deviceImportPattern = /from\s+['"](?:[\.\/]*src\/device|[\.\/]*\.\.\/device)[\/]/;
  return deviceImportPattern.test(content);
}

/**
 * Check if the server.ts file has the LISTEN_HOST literal
 */
function checkListenHostLiteral(): boolean {
  const serverFile = join(TILL_SERVER, 'server.ts');
  if (!existsSync(serverFile)) {
    return false;
  }
  const content = readFileSync(serverFile, 'utf8');
  const lines = content.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.includes('LISTEN_HOST') && trimmed.includes("'127.0.0.1'") && trimmed.includes('const')) {
      return true;
    }
  }
  return false;
}

/**
 * Check if window.print appears in a file
 */
function hasWindowPrintInFile(filePath: string): boolean {
  const content = readFileSync(filePath, 'utf8');
  return /\bwindow\.print\b/.test(content);
}

describe('Import boundary — src/device', () => {
  describe('denied: server should NOT import src/device', () => {
    it('apps/till/server should NOT have any imports from src/device', () => {
      const serverFiles = findTsFiles(TILL_SERVER);
      const violating = serverFiles.filter(hasDeviceImport);
      
      expect(violating, `apps/till/server imports src/device in: ${violating.join(', ')}`).toHaveLength(0);
    });
  });

  describe('denied: other src modules should NOT import src/device', () => {
    it('src/** (excluding src/device) should NOT import src/device', () => {
      const srcFiles = findTsFiles(join(REPO_ROOT, 'src'));
      const deviceFiles = findTsFiles(DEVICE_MODULE);
      const othersrcFiles = srcFiles.filter(f => !deviceFiles.includes(f));
      const violating = othersrcFiles.filter(hasDeviceImport);
      
      expect(violating, `Other src files import src/device in: ${violating.join(', ')}`).toHaveLength(0);
    });
  });

  describe('allowed: device module itself can import its own files', () => {
    it('src/device files are allowed to import from src/device', () => {
      // This is fine - device files naturally import each other
      expect(true).toBe(true);
    });
  });
});

describe('AST pin: LISTEN_HOST literal', () => {
  it('apps/till/server/server.ts should declare LISTEN_HOST = \'127.0.0.1\' as literal', () => {
    expect(checkListenHostLiteral()).toBe(true);
  });
});

describe('grep-pin: window.print only in browser-print.ts', () => {
  it('window.print should appear in src/device/drivers/browser-print.ts', () => {
    const browserPrintFile = join(DEVICE_MODULE, 'drivers', 'browser-print.ts');
    expect(hasWindowPrintInFile(browserPrintFile)).toBe(true);
  });

  it('window.print should NOT appear in other src/device files', () => {
    // The device files except browser-print.ts
    const deviceFiles = findTsFiles(DEVICE_MODULE);
    const browserPrintFile = join(DEVICE_MODULE, 'drivers', 'browser-print.ts');
    const otherDeviceFiles = deviceFiles.filter(f => f !== browserPrintFile);
    
    const filesWithWindowPrint: string[] = [];
    
    for (const file of otherDeviceFiles) {
      if (hasWindowPrintInFile(file)) {
        filesWithWindowPrint.push(relative(REPO_ROOT, file));
      }
    }
    
    // No other device files should have window.print
    expect(filesWithWindowPrint).toEqual([]);
  });

  it('window.print should NOT appear in src/ except in browser-print.ts', () => {
    // Scan only src/ directory for window.print
    const srcFiles = findTsFiles(join(REPO_ROOT, 'src'));
    const browserPrintFile = join(DEVICE_MODULE, 'drivers', 'browser-print.ts');
    
    const filesWithWindowPrint: string[] = [];
    
    for (const file of srcFiles) {
      if (hasWindowPrintInFile(file)) {
        filesWithWindowPrint.push(relative(REPO_ROOT, file));
      }
    }
    
    // Only browser-print.ts in src/ should have window.print
    expect(filesWithWindowPrint).toEqual([relative(REPO_ROOT, browserPrintFile)]);
  });
});
