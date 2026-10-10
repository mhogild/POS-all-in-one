/**
 * The till's API contract — item 4, build unit U-K4a. FROZEN (PLAN §3, U-K4a).
 *
 * JSON-safe: money is base-10 øre TEXT (`Ore`), never a JS number and never a bigint. The web UI talks
 * to this through either the in-browser fake (U-K4a/b) or HTTP (U-K5b). There is deliberately no
 * employee field (item 5) and no correction, void, refund or discount method (D-107).
 *
 * The UI imports this file type-only, so it is erased and never bundled.
 */
export type Ore = string;

/** `TillView` (src/catalogue/types.ts) field-for-field: MinorUnits -> Ore, taxRule -> { label } only. */
export interface TillViewDto {
  companyId: string;
  currency: 'DKK';
  categories: TillCategoryDto[];
}
export interface TillCategoryDto {
  categoryId: string;
  artGroupId: string;
  name: string;
  products: TillProductDto[];
  shortLabel: string | null;
}
export interface TillProductDto {
  productId: string;
  categoryId: string;
  name: string;
  variants: TillVariantDto[];
  modifierGroups: TillModifierGroupDto[];
  shortLabel: string | null;
  available: boolean;
  axes: TillAxisDto[];
  defaultVariantId: string;
  basePriceInclMinor: Ore;
}
export interface TillAxisDto {
  kind: 'variant';
  axisId: string;
  name: string;
  position: 1 | 2 | 3;
  values: TillAxisValueDto[];
}
export interface TillAxisValueDto { valueId: string; name: string; shortLabel: string | null; isDefault: boolean }
export interface TillVariantDto {
  variantId: string;
  productId: string;
  categoryId: string;
  artGroupId: string;
  artId: string;
  description: string;
  axisValues: string[];
  unitPriceInclMinor: Ore;
  vatCode: '1' | '0';
  taxRule: { label: string };
  axisValueIds: string[];
}
export interface TillModifierGroupDto {
  groupId: string;
  name: string;
  min: number;
  max: number | null;
  options: TillOptionDto[];
  kind: 'modifier';
  presentation: 'standard' | 'removal';
  select: 'single' | 'multi';
  required: boolean;
  defaultOptionIds: string[];
}
export interface TillOptionDto {
  optionId: string;
  groupId: string;
  artId: string;
  name: string;
  deltaInclMinor: Ore;
  shortLabel: string | null;
  available: boolean;
  receiptName: string;
}

// unitPriceIncl: the VARIANT's unit price only, options excluded.
// lineTotalIncl: the WHOLE order line, its options included, × quantity (Σ lineTotalIncl = OrderDto.totalIncl);
// options[].lineTotalIncl: that option's delta × quantity. Comment only; the shape is the frozen one.
export interface OrderLineDto { orderLineId: string; productId: string; variantId: string; optionIds: string[];
  quantity: number; description: string; unitPriceIncl: Ore; lineTotalIncl: Ore;
  options: { optionId: string; description: string; lineTotalIncl: Ore }[] }
export interface SaleDto { nr: string; transactionId: string; totalIncl: Ore; cashRounding: Ore | null;
  change: Ore | null; receiptText: string; replayed: boolean }
export interface OrderDto { orderId: string; status: 'open' | 'finalised'; lines: OrderLineDto[]; totalIncl: Ore;
  sale: SaleDto | null }
export type TenderDto = { method: 'cash'; given?: Ore } | { method: 'card-manual'; confirmation: 'approved' | 'declined' };
export type FinaliseDto = { status: 'finalised'; order: OrderDto } | { status: 'declined'; reasonDa: string; order: OrderDto };
export interface ApiErrorDto { code: string; messageDa: string }   // CheckoutErrorCode; never a stack or SQL
export interface TillApi {
  view(): Promise<TillViewDto>;
  order(): Promise<OrderDto>;
  addLine(req: { productId: string; variantId: string; optionIds: string[]; quantity: number }): Promise<OrderDto>;
  updateLine(orderLineId: string, change: { quantity?: number; variantId?: string; optionIds?: string[] }): Promise<OrderDto>;
  removeLine(orderLineId: string): Promise<OrderDto>;
  clear(): Promise<OrderDto>;
  finalise(tender: TenderDto): Promise<FinaliseDto>;
  next(): Promise<OrderDto>;
}   // a rejected promise carries ApiErrorDto
