/**
 * Ingress validation shared by Z-1 and Z-3 (PLAN §10.3). INTERNAL: never re-exported from `./index`.
 * Moved here unchanged from `z-report.ts`; refused before any query (AC-Z.9, ZA-6).
 */
import { ZReportError } from './z-report';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function acceptId(value: unknown, field: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw new ZReportError('invalid-id', `${field} is not a uuid.`);
  }
  // Postgres returns the canonical lowercase form; compare in that form.
  return value.toLowerCase();
}

export function acceptBusinessDate(value: unknown, field = 'businessDate'): string {
  const match = typeof value === 'string' ? ISO_DATE.exec(value) : null;
  if (match !== null) {
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    if (year >= 1 && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day) {
      return value as string;
    }
  }
  throw new ZReportError('invalid-business-date', `${field} is not a real YYYY-MM-DD calendar date.`);
}
