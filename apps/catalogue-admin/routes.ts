/**
 * The admin's route table — item 3, build unit U-C5 (AC-21, D-107, D-167).
 *
 * EVERY route the admin serves is in `ROUTES` (static files aside, which come from `static.ts`'s fixed
 * allow-list). `tests/catalogue/admin/routes.test.ts` runs over the whole table, so U-C6's additions are
 * covered the moment they land:
 *
 *   * only catalogue and preview paths; no path or handler name that sells, refunds, corrects,
 *     finalises, touches the journal or takes payment (D-107 — `recordCorrection` has no caller
 *     authorisation, so exposing it through any route is an S-1 stop);
 *   * every GET route is `kind: 'read'`, and every `kind: 'write'` route is POST (D-167);
 *   * a write that succeeds answers with Post/Redirect/Get: a `redirect` result, sent as 303. A write
 *     whose input is refused may answer a 400 page instead (U-C6). `server.ts` refuses a write handler
 *     that returns a 200 page, and a read handler that returns a redirect or a 400.
 *
 * U-C5 shipped the shell; U-C6 adds the Danish owner UI (`pages/*.ts`, `text-da.ts`). Handlers live with
 * their pages; this file is only the table. A write that the owner's input fails answers 400 with the
 * form re-rendered and the error next to the field (nothing for PRG to redirect to); a write that
 * succeeds always redirects (303). The preview (`/forhaandsvisning`) is a READ and has no form (AC-23).
 */
import type { Db } from '../../src/db/port';
import type { PepperPort } from '../../src/staff/index';
import type { AdminSessions } from './auth';
import type { SafeHtml } from './html';
import {
  archiveCategoryWrite,
  archiveProductWrite,
  categoryPage,
  createCategoryWrite,
  moveCategoryWrite,
  moveProductWrite,
  restoreCategoryWrite,
  restoreProductWrite,
  saveCategoryWrite,
} from './pages/category';
import {
  addOptionWrite,
  archiveGroupWrite,
  archiveOptionWrite,
  createGroupWrite,
  groupListPage,
  groupPage,
  restoreGroupWrite,
  restoreOptionWrite,
  saveGroupWrite,
  saveOptionWrite,
  setDefaultOptionWrite,
} from './pages/groups';
import { overviewPage } from './pages/overview';
import { previewPage } from './pages/preview';
import {
  addAxisValueWrite,
  archiveAxisValueWrite,
  attachGroupWrite,
  createAxisWrite,
  createProductWrite,
  detachGroupWrite,
  newProductPage,
  productPage,
  renameAxisWrite,
  restoreAxisValueWrite,
  saveAxisValueWrite,
  saveProductWrite,
  setDefaultAxisValueWrite,
  setPricesWrite,
  setProductAvailableWrite,
  setProductShortLabelWrite,
} from './pages/product';

export interface AdminDeps {
  readonly db: Db;
  readonly companyId: string;
  /** U-A6: the cookie sessions of signed-in managers. */
  readonly sessions: AdminSessions;
  /** U-A6: the PIN pepper. Used by `verifyEmployeePin` at sign-in only. */
  readonly pepper: PepperPort;
}

export interface HandlerContext {
  readonly deps: AdminDeps;
  /** U-A6: the signed-in manager. Every route in `ROUTES` runs only with one. */
  readonly operator: { readonly employeeId: string; readonly displayName: string };
  /** The query string of the request URL. */
  readonly query: URLSearchParams;
  /** The parsed form body: present for POST, `null` for GET/HEAD. */
  readonly form: URLSearchParams | null;
}

export type HandlerResult =
  /** 200 from a read; 400 only from a write whose input was refused (the form again, with errors). */
  | { readonly type: 'page'; readonly status?: 200 | 400; readonly body: SafeHtml }
  | { readonly type: 'redirect'; readonly location: string };

export type Handler = (ctx: HandlerContext) => Promise<HandlerResult>;

export interface Route {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly kind: 'read' | 'write';
  readonly handler: Handler;
}

/** The product page's URL. `id` is percent-encoded, so a Location header never carries raw input. */
export const productUrl = (productId: string): string => `/vare?id=${encodeURIComponent(productId)}`;

const read = (path: string, handler: Handler): Route => Object.freeze({ method: 'GET', path, kind: 'read', handler });
const write = (path: string, handler: Handler): Route => Object.freeze({ method: 'POST', path, kind: 'write', handler });

export const ROUTES: readonly Route[] = Object.freeze([
  // Reads: pages only. None of them changes anything.
  read('/', overviewPage),
  read('/kategori', categoryPage),
  read('/vare', productPage),
  read('/vare/ny', newProductPage),
  read('/tilvalgsgruppe/liste', groupListPage),
  read('/tilvalgsgruppe', groupPage),
  read('/forhaandsvisning', previewPage),

  // Kategori
  write('/kategori/opret', createCategoryWrite),
  write('/kategori/gem', saveCategoryWrite),
  write('/kategori/flyt', moveCategoryWrite),
  write('/kategori/arkiver', archiveCategoryWrite),
  write('/kategori/gendan', restoreCategoryWrite),

  // Vare
  write('/vare/opret', createProductWrite),
  write('/vare/gem', saveProductWrite),
  write('/vare/kort-navn', setProductShortLabelWrite),
  write('/vare/kan-saelges', setProductAvailableWrite),
  write('/vare/flyt', moveProductWrite),
  write('/vare/arkiver', archiveProductWrite),
  write('/vare/gendan', restoreProductWrite),
  write('/vare/tilvalgsgruppe/tilknyt', attachGroupWrite),
  write('/vare/tilvalgsgruppe/fjern', detachGroupWrite),

  // Variant prices (one form for every variant of a product)
  write('/variant/priser', setPricesWrite),

  // Akse (størrelser/varianter) and its values
  write('/akse/opret', createAxisWrite),
  write('/akse/omdoeb', renameAxisWrite),
  write('/akse/standard', setDefaultAxisValueWrite),
  write('/akse/vaerdi/opret', addAxisValueWrite),
  write('/akse/vaerdi/gem', saveAxisValueWrite),
  write('/akse/vaerdi/arkiver', archiveAxisValueWrite),
  write('/akse/vaerdi/gendan', restoreAxisValueWrite),

  // Tilvalgsgruppe and tilvalg. NO presentation route: Fravalg is set at create only (D-381).
  write('/tilvalgsgruppe/opret', createGroupWrite),
  write('/tilvalgsgruppe/gem', saveGroupWrite),
  write('/tilvalgsgruppe/standard', setDefaultOptionWrite),
  write('/tilvalgsgruppe/arkiver', archiveGroupWrite),
  write('/tilvalgsgruppe/gendan', restoreGroupWrite),
  write('/tilvalg/opret', addOptionWrite),
  write('/tilvalg/gem', saveOptionWrite),
  write('/tilvalg/arkiver', archiveOptionWrite),
  write('/tilvalg/gendan', restoreOptionWrite),
]);
