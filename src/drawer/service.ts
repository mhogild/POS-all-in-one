/**
 * The drawer service — signatures only (U-D0). Bodies: `isDrawerSessionOpen`/`state`/`openDrawer` in U-D4,
 * `submitCount`/`confirmClose` in U-D5. The frozen interface is in `./types`.
 */
import type { Db } from '../db/port';
import type { DrawerDeps, DrawerErrorCode, DrawerService, RegisterQuery } from './types';

export { DrawerError } from './errors';
export type { DrawerDeps, DrawerErrorCode, DrawerService, DrawerStateView } from './types';

export function createDrawerService(_deps: DrawerDeps): DrawerService {
  throw new Error('createDrawerService: not implemented — U-D4/U-D5');
}

/** Read-only, for the checkout gate (U-D8). Derived from the journal; no table (AC-Z.22). */
export function isDrawerSessionOpen(_db: Db, _q: RegisterQuery): Promise<boolean> {
  return Promise.reject(new Error('isDrawerSessionOpen: not implemented — U-D4'));
}
