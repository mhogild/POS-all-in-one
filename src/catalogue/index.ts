/**
 * The catalogue's public barrel — item 3, build unit U-C4 (PLAN §2.4).
 *
 * What item 4 (the till) and `apps/catalogue-admin` import. Every export is NAMED, never `export *`:
 * `categories.ts` exports `@internal` helpers that `products.ts` shares (isUuid, notFound,
 * reorderMismatch, assertSameSet, single, requireCompany, lockCategory) and they must NOT become
 * public surface (DC-9). `tests/catalogue/import-boundary.test.ts` holds that by reading the
 * `@internal` tags.
 *
 * U-C7 adds the eight presentation setters, `presentation.ts` and the additive till-view types
 * (RECONCILE-PROTO §6.2, §6.3). There is NO `setModifierGroupPresentation`: a group's presentation is
 * fixed at create (D-381).
 *
 * Deliberately not exported: `newArtId` / `newArtGroupId` (article ids are system-assigned at insert,
 * AC-9, and no caller outside the services has a reason to mint one) and `normaliseName` (the services
 * normalise every name themselves).
 */
export type {
  ArticleRow,
  GroupPresentation,
  ModifierRule,
  PriceHistoryRow,
  SelectionResult,
  SelectionRuleSource,
  TillAxis,
  TillAxisValue,
  TillCategory,
  TillModifierGroup,
  TillOption,
  TillProduct,
  TillVariant,
  TillView,
  VatClass,
  VatClassCode,
} from './types';

export { DEFAULT_VAT_CODE, VAT_CLASSES, isVatClassCode, taxRuleFor } from './vat';
export { CatalogueError, type CatalogueErrorCode } from './errors';
export { formatDanishPrice, parseDanishPrice } from './price';
export { normaliseSku, SKU_MAX } from './sku';

export {
  archiveCategory,
  createCategory,
  listCategories,
  renameCategory,
  reorderCategories,
  restoreCategory,
  setCategoryShortLabel,
  type CategoryRow,
} from './categories';

export {
  addAxis,
  addAxisValue,
  archiveAxisValue,
  archiveProduct,
  archiveVariant,
  createProduct,
  getProduct,
  getVariantPriceHistory,
  lockProductForSave,
  listProducts,
  renameAxis,
  renameAxisValue,
  reorderAxisValues,
  reorderProducts,
  restoreAxisValue,
  restoreProduct,
  restoreVariant,
  setAxisValueShortLabel,
  setDefaultAxisValue,
  setProductAvailable,
  setProductShortLabel,
  setVariantPrice,
  setVariantSku,
  setVariantVatOverride,
  updateProduct,
  type AxisRow,
  type ProductDetail,
  type VariantRow,
} from './products';

export {
  addModifierOption,
  archiveModifierGroup,
  archiveModifierOption,
  attachModifierGroup,
  createModifierGroup,
  detachModifierGroup,
  getOptionPriceHistory,
  listModifierGroups,
  renameModifierOption,
  reorderModifierOptions,
  reorderProductModifierGroups,
  restoreModifierGroup,
  restoreModifierOption,
  setDefaultModifierOption,
  setOptionAvailable,
  setOptionDelta,
  setOptionShortLabel,
  updateModifierGroup,
  type GroupDetail,
  type OptionRow,
} from './modifiers';

export {
  REMOVAL_PREFIX_DA,
  SHORT_LABEL_MAX,
  TILL_TILES_PER_CATEGORY,
  isOverTileLimit,
  receiptNameFor,
} from './presentation';
export { validateModifierSelection } from './selection';
export { getTillView } from './till-view';
export { listArticles } from './articles';
export { SEED_COMPANY, seedCafeProve } from './seed';
