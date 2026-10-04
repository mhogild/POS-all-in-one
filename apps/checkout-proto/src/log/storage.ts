// §6.3 persistence: the whole log is written to localStorage after every event (coalesced to one
// write per task so a burst of events costs one write), and flushed on pagehide.
import { exportFilename, isUnexported } from './logger';
import { LOG_SCHEMA, STORAGE_KEY, type SessionLog } from './types';

export function readStoredLog(storage: Storage = window.localStorage): SessionLog | null {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const log = JSON.parse(raw) as SessionLog;
    return log && log.schema === LOG_SCHEMA && Array.isArray(log.events) ? log : null;
  } catch {
    return null;
  }
}

export function hasUnexportedLog(storage: Storage = window.localStorage): boolean {
  const log = readStoredLog(storage);
  return log !== null && isUnexported(log);
}

export function createPersister(storage: Storage = window.localStorage): { persist(log: SessionLog): void; flush(): void } {
  let pending: SessionLog | null = null;
  let scheduled = false;
  const flush = () => {
    scheduled = false;
    if (!pending) return;
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(pending));
    } catch {
      // Storage full or unavailable: the in-memory log is still exportable from the ⋯ menu.
    }
    pending = null;
  };
  return {
    persist(log) {
      pending = log;
      if (!scheduled) {
        scheduled = true;
        setTimeout(flush, 0);
      }
    },
    flush,
  };
}

/** Download a file built in memory. Nothing leaves the device: a blob: URL and an <a download>. */
export function downloadJson(filename: string, json: string): void {
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "Eksportér forrige session": export the stored log and mark it exported. */
export function exportStoredLog(storage: Storage = window.localStorage): void {
  const log = readStoredLog(storage);
  if (!log) return;
  const last = log.events[log.events.length - 1];
  log.events.push({
    seq: (last?.seq ?? -1) + 1,
    t: Math.round(((last?.t ?? 0) + 0.1) * 10) / 10,
    orderLabel: last?.orderLabel ?? null,
    type: 'log.exported',
  });
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(log));
  } catch {
    /* still download */
  }
  downloadJson(exportFilename(log), JSON.stringify(log, null, 2));
}
