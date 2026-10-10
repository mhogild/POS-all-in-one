// All Danish till copy in one place. Unmarked strings are the prototype's (apps/checkout-proto/src/copy.ts,
// DISCOVERY §4–§5 microcopy), carried verbatim. Strings marked "(till)" are new in U-K4a and are listed
// for review in the unit's hand-off. Every refusal the cashier sees otherwise comes from the service's
// own `messageDa`, never from here.
export const COPY = {
  tillName: 'Kasse 1',
  categories: 'Kategorier', // (proto) aria-label
  products: 'Varer', // (proto) aria-label
  options: 'Valg', // (proto) aria-label
  basket: 'Kurv', // (proto) aria-label
  lines: 'Linjer', // (proto) aria-label

  newOrder: 'Ny ordre',
  clearOrder: 'Ryd ordre',
  total: 'I alt',
  emptyBasket: 'Tryk på en vare for at starte.', // (proto)

  qty: 'Antal',
  qtyDec: 'Færre', // (proto) aria-label
  qtyInc: 'Flere', // (proto) aria-label
  addPrefix: 'Tilføj ·',
  cancel: 'Annullér',
  save: 'Gem',
  removeLine: 'Fjern linje',
  maxHint: (n: number) => ` · maks. ${n}`, // (proto)
  toastSheetOpen: 'Tryk Tilføj eller Annullér først.', // (proto) FINDINGS must-fix 2

  loading: 'Henter menuen …', // (till)
  loadFailed: 'Menuen kunne ikke hentes.', // (till)
  retry: 'Prøv igen', // (till)
  genericError: 'Noget gik galt. Prøv igen.', // (till) a failure that is not a service refusal
} as const;
