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
  toastSheetOpenEdit: 'Tryk Gem eller Annullér først.', // (till) the same, for the edit sheet's "Gem"

  // Tender and the locked state (U-K4b). Prototype strings unmarked; (plan) = PLAN §3 U-K4b verbatim.
  cash: 'Kontant',
  card: 'Kort',
  paymentLabel: 'Betaling', // (proto) aria group label
  commitEmpty: 'Afslut salg',
  commitNoTender: 'Vælg betaling',
  commitReady: (total: string) => `Afslut salg · ${total}`,
  permanenceHint: 'Når salget er afsluttet, kan det ikke ændres.',
  exact: 'Præcist', // (plan)
  given: 'Modtaget', // (plan)
  rounding: 'Afrunding', // U-K2's CASH_ROUNDING label
  payable: 'Til betaling', // (till)
  change: 'Byttepenge', // (till)
  cardApproved: 'Terminalen har godkendt betalingen', // (plan)
  cardDeclined: 'Kort afvist', // (plan)
  finaliseRefusedCard: 'Salget er ikke gennemført. Tilbagefør betalingen på terminalen, eller prøv igen.', // (plan)
  saleNo: (nr: string) => `Salg nr. ${nr}`,
  registeredChip: 'Registreret',
  paidWith: (label: string) => `Betalt: ${label}`,
  lockedTitle: 'Registreret — kan ikke ændres.',
  nextOrder: 'Næste ordre',
  toastFinalisedGrid: 'Salget er afsluttet. Tryk “Næste ordre” for at starte en ny.',
  toastLockedLine: (nr: string) => `Salg nr. ${nr} er registreret og kan ikke ændres.`,
  receipt: 'Kvittering', // (till)
  recordedNoReceipt: 'Salget er registreret — kvittering ikke tilgængelig — tryk Næste ordre', // D-434 (B)

  loading: 'Henter menuen …', // (till)
  loadFailed: 'Menuen kunne ikke hentes.', // (till)
  retry: 'Prøv igen', // (till)
  genericError: 'Noget gik galt. Prøv igen.', // (till) a failure that is not a service refusal
} as const;
