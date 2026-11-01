/** `DrawerError` — a refusal of the CALL, with the proposed Danish string (SPEC §5.1, PLAN P-10). Its own file: cash-amount.ts and service.ts both throw it. */
import { DRAWER_ERROR_DA } from './messages';
import type { DrawerErrorCode } from './types';

export class DrawerError extends Error {
  readonly messageDa: string;
  constructor(readonly code: DrawerErrorCode, detail: string, options?: { cause?: unknown }) {
    super(`${code}: ${detail}`, options);
    this.name = 'DrawerError';
    this.messageDa = DRAWER_ERROR_DA[code];
  }
}
