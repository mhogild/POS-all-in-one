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
  moneyNoticeDone: 'Det er gjort', // PROPOSED (U-T9)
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

  // U-H3 (item 12): the keyboard-wedge scanner (AC-D.3, AC-D.2).
  scanNoMatch: 'Ingen vare med den kode.', // (U-H3) a scanned code with no active variant
  productUnavailable: 'Varen er ikke tilgængelig lige nu.', // (U-H3) the service's PRODUCT_UNAVAILABLE messageDa (src/checkout/pricing.ts)

  loading: 'Henter menuen …', // (till)
  loadFailed: 'Menuen kunne ikke hentes.', // (till)
  retry: 'Prøv igen', // (till)
  genericError: 'Noget gik galt. Prøv igen.', // (till) a failure that is not a service refusal

  // U-A7c sign-in (all PROPOSED Danish copy, (signin); a wrong-PIN/lock/throttle text never reveals why a PIN failed).
  signInTitle: 'Hvem er du?', // (signin)
  staffLabel: 'Medarbejdere', // (signin) aria-label
  staffLoading: 'Henter medarbejdere …', // (signin)
  staffFailed: 'Medarbejdere kunne ikke hentes.', // (signin)
  staffEmpty: 'Ingen medarbejdere at vælge.', // (signin)
  pinTitle: (name: string) => `Indtast PIN, ${name}`, // (signin)
  pinPadLabel: 'Taltastatur', // (signin) aria-label
  pinCount: (n: number) => (n === 0 ? 'Ingen cifre indtastet' : `${n} cifre indtastet`), // (signin)
  pinDigitLabel: (d: string) => `Ciffer ${d}`, // (signin) aria-label
  pinBackspace: 'Slet sidste ciffer', // (signin) aria-label
  pinOk: 'OK', // (signin)
  pinBack: 'Tilbage', // (signin)
  wrongPin: 'Forkert PIN', // (signin) PLAN §4.3
  lockedUntil: (hhmm: string) => `Låst til ${hhmm}`, // (signin) PLAN §4.3
  throttled: 'Vent et øjeblik', // (signin) PLAN §4.3
  signedOut: 'Du er logget ud.', // (signin) PLAN §4.3
  lock: 'Lås', // (signin) PLAN §4.3
  switchOperator: 'Skift medarbejder', // (signin) PLAN §4.3
  operator: 'Medarbejder', // (signin) aria-label of the header name
  signingIn: 'Logger ind …', // (signin)

  // U-D12 day-end (SPEC §5.1 is normative; keys follow it). Screen titles, labels and buttons; every
  // REFUSAL text comes from the server's own `messageDa` (AC-Z.49), never from here — the strings below
  // are also what the in-browser fake answers with, so the two surfaces cannot drift.
  deOpenTitle: 'Åbn kasse', // SPEC 5.1 open.title
  deOpenFloat: 'Byttepenge (startbeløb)', // SPEC 5.1 open.float
  deOpenSubmit: 'Åbn kasse', // the open screen's submit button
  deXTitle: 'X-rapport', // SPEC 5.1 x.title
  deCloseTitle: 'Luk dagen', // SPEC 5.1 close.title
  deCountTitle: 'Optælling af kassen', // SPEC 5.1 count.title (the blind count: NO expected figure is ever rendered)
  deCountInput: 'Optalt beløb', // the count screen's single input
  deCountSubmit: 'Tæl kassen',
  deCountAgain: 'Tæl igen', // back to the count screen from the variance screen (err.countStale says this)
  deExpected: 'Forventet', // SPEC 5.1 count.expected — variance screen only, from the count route's response
  deCounted: 'Optalt', // SPEC 5.1 count.counted
  deDiff: 'Difference', // SPEC 5.1 count.diff
  deReasonTitle: 'Årsag til difference', // SPEC 5.1 count.reason
  deConfirmClose: 'Bekræft lukning', // the close flow's confirm button
  deZTitle: 'Z-rapport', // SPEC 5.1 z.title
  deProvisional: 'Foreløbig – afventer rådgivers bekræftelse', // SPEC 5.1 z.provisional, on X and Z while payload.provisional
  deBack: 'Tilbage', // leave the day-end screen, back to the till
  deZNumber: (n: number | string) => `Z-nr. ${n}`,
  deXNumber: (n: number | string) => `X-nr. ${n}`,
  dePeriod: 'Periode', // report screen: firstNr..lastNr / transDates
  deTenders: 'Betalingsmidler',
  deVat: 'Moms',
  deSellers: 'Sælgere',
  deOpenOrders: 'Åbne ordrer', // SPEC 5.1 z.openOrders: orders not sold yet, never part of the takings
  deOpenOrdersTaken: 'Allerede betalt på åbne ordrer',
  deTenderName: (paymentType: string) => (paymentType === 'CASH' ? 'Kontant' : paymentType === 'CARD_MANUAL' ? 'Kort' : paymentType),
  deVatLabel: (rateBasisPoints: string) => `Moms ${Number(rateBasisPoints) / 100}%`,
  deFloatDeviation: (standard: string, difference: string) => `Byttepenge afviger fra standard (${standard}): ${difference}`, // SPEC 5.1 z.floatDeviation
  deSeller: (empId: string) => `Sælger ${empId.slice(0, 8)}`,
  // SPEC 5.1 reason codes (closed list, D-626; no free text exists in payload v1)
  deReasons: {
    COUNT_ERROR: 'Fejl i optælling',
    CHANGE_GIVEN: 'Forkert byttepenge givet',
    TENDER_MISKEYED: 'Forkert betalingsmiddel slået ind',
    PETTY_CASH: 'Kontanter taget fra kassen (udlæg)',
    OTHER: 'Anden årsag',
    UNKNOWN: 'Ukendt årsag',
  } as const,
  // SPEC 5.1 err.* — the refusal texts. The HTTP surface renders the SERVER's messageDa verbatim
  // (AC-Z.49); the in-browser fake answers with these, so both surfaces show the same Danish.
  deErr: {
    activeOrder: 'Afslut eller ryd den aktive ordre før dagsafslutning.',
    drawerOpen: 'Kassen er allerede åben.',
    drawerNotOpen: 'Kassen er ikke åben.',
    cashNeedsDrawer: 'Åbn kassen før kontant betaling.',
    countFirst: 'Tæl kassen før Z-rapporten.',
    reasonRequired: 'Vælg en årsag til differencen.',
    notCash: 'Beløbet skal gå op i 50 øre.',
    countStale: 'Kassebeholdningen har ændret sig siden optællingen. Tæl igen.',
    countExhausted: 'Der er talt 20 gange. Bekræft den seneste optælling.',
    denominationSum: 'Mønter og sedler giver ikke det indtastede beløb.',
    invalidDenomination: 'Ukendt mønt eller seddel.',
    reasonNotApplicable: 'Der er ingen difference, så der skal ikke vælges en årsag.',
    drawerState: 'Kassens tilstand kan ikke læses. Kontakt support.',
    countRequired: 'Tæl kassen, før dagen lukkes.',
    invalidInput: 'Ugyldig indtastning.',
  } as const,
  // U-T10a open orders screen strings (SPEC §4.6)
  openOrders: {
    title: 'Åbne ordrer',
    park: 'Parkér',
    resume: 'Genoptag',
    empty: 'Ingen parkere ordrer.',
  } as const,
  // U-T13 reprint receipts screen strings (market-critic REVIEW S1)
  receipts: {
    title: 'Kvitteringer',
    empty: 'Ingen salg endnu på denne kasse.',
    reprint: 'Udskriv igen',
    print: 'Udskriv',
    loadingList: 'Henter kvitteringer …',
  } as const,
  // U-T15 correction (full cancellation) from the receipts screen — calls the one approved route (U-A4b, D-1128)
  // U-T16: the partial-refund half of the same flow (line picker on the same screen).
  correction: {
    cancel: 'Annullér bon',
    partial: 'Delvis refundering',
    chooseMethod: 'Hvordan skal pengene tilbage?',
    methodCash: 'Kontant',
    methodCard: 'Kort (manuel)',
    confirmTitle: 'Annullér bon',
    confirmMessage: 'Hele bonnen annulleres og pengene betales tilbage. En leder skal godkende.',
    partialTitle: 'Delvis refundering',
    partialMessage: 'De valgte linjer refunderes. En leder skal godkende.',
    pickLines: 'Vælg de linjer, der skal refunderes:',
    noLines: 'Vælg mindst én linje.',
    selectedTotal: 'Refunderes:',
    loadingLines: 'Henter bonens linjer …',
    done: 'Bonnen er annulleret.',
    partialDone: 'Delvis refundering registreret.',
  } as const,
  // U-T14 86-item screen strings (market-critic REVIEW S1)
  stock: {
    title: 'Varer',
    soldOut: 'Udsolgt',
    inStock: 'På lager',
    markSoldOut: 'Sæt som udsolgt',
    markInStock: 'Sæt som på lager',
    empty: 'Ingen varer i kataloget.',
    notFound: 'Varen blev ikke fundet.',
  } as const,
  // U-T10b split screen strings (SPEC §4.6)
  split: {
    title: 'Del regning',
    byItem: 'Del pr. vare',
    evenly: 'Del ligeligt',
    byAmount: 'Del beløb',
    evenSplit: (n: number) => `Del ligeligt (${n})`,
    partOf: (n: number, ways: number) => `Del i ${ways} veje`,
    partiallyPaid: 'Betalt delvist',
    remaining: 'Tilbage at betale',
    paidLabel: 'Betalt',
    paidWithNr: (nr: string) => `Betalt · nr ${nr}`,
    partLocked: 'Denne del er betalt og kan ikke ændres',
    orderTendering: 'Der er taget betaling, varerne kan ikke ændres',
    takeRemaining: (amount: string) => `Rest ${amount}`,
    legExceedsDue: 'Beløbet er større end det, der mangler at blive betalt.',
    cashLegNot50: 'Et kontant delbeløb skal gå op i 50 øre.',
    moneyNoticeDone: 'Forstået',
  } as const,
  // U-T8c manager approval strings (SPEC §4.6)
  managerApproval: {
    title: 'Godkend ændring',
    message: 'Denne linje er tilføjet af en anden medarbejder. Skal den fjernes?',
    manager: 'Leder',
    selectManager: 'Vælg leder',
    pin: 'PIN-kode',
    enterPin: 'Indtast leder-PIN',
    approve: 'Godkend',
    managerRequired: 'Vælg en leder',
    invalidPin: 'PIN-kode skal være 4-6 cifre',
    close: 'Luk',
    cancel: 'Annullér',
    clear: 'Slet',
  } as const,
  // U-T8b close-unpaid strings
  closeUnpaid: {
    title: 'Luk uden betaling',
    message: 'Denne ordre har ikke modtaget fuld betaling. Vil du lukke den uden betaling?',
    button: 'Luk uden betaling',
    success: 'Ordre lukket uden betaling',
  } as const,
  // U-K4 (item 8) kitchen / KDS overlay strings (SPEC AC-K.9…AC-K.13)
  kitchen: {
    open: 'Køkken',           // header button (L-7 label)
    title: 'Køkken',          // overlay heading
    close: 'Tilbage',         // leave the overlay (no PIN, D-1466)
    empty: 'Ingen åbne varer i køkkenet.',
    loading: 'Henter køkkenordrer …',
    done: 'Færdig',          // the one button on each card (AC-K.10)
    minutes: (n: number) => `${n} min`,
    addedBy: (name: string) => `Tilføjet af ${name}`,
    orderLabel: (label: string) => `Ordre ${label}`,
    loadFailed: 'Køkkenlisten kunne ikke hentes. Prøv igen.',
  } as const,
  // U-H4 (item 12) "Hardware" settings screen strings (SPEC AC-D.7)
  hardware: {
    title: 'Hardware',           // header button + screen heading
    devicesLabel: 'Tilsluttede enheder',
    loading: 'Henter tilsluttede enheder …',
    noDevices: 'Ingen tilsluttede USB-enheder. Tilslut en printer og vælg den nedenfor.',
    choosePrinter: 'Vælg USB-printer',
    printLabel: 'Udskriv kvitteringer via',
    printBrowser: 'Browseren',
    printUsb: 'USB-printer',
    printFailed: 'Udskrivningen fejlede. Prøv igen.',
    drawerFailed: 'Kasseåbningen fejlede — salget er registreret.',
    loadFailed: 'Enhederne kunne ikke hentes. Prøv igen.',
  } as const,
} as const;
