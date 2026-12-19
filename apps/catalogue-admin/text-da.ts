/**
 * Every owner-facing string of the catalogue admin — item 3, build unit U-C6 (AC-22, AC-35).
 *
 * The pages (`pages/*.ts`) print NO literal text of their own: every word an owner reads comes from
 * here, and `tests/catalogue/admin/text-da.test.ts` scans the pages' `html` templates to hold that.
 * One file, so the wording can be reviewed (and changed after the KR1.3 sessions) in one place.
 *
 * Terms (AC-22): Kategori, Vare, Variant, Tilvalgsgruppe, Tilvalg, Pris, Moms. The selection rule is
 * shown as the three UA-1 presets; raw min/max only under "Avanceret". UA-6's "Gælder fra næste salg"
 * sits on every price field. Owner-supplied names are NEVER part of these strings' static text: the
 * functions below take them as arguments and the pages escape the result (`html.ts`).
 *
 * Service refusals are not translated here: a `CatalogueError` already carries its Danish
 * `messageDa`, and the pages show that next to the field it concerns.
 */
import { formatDanishPrice } from '../../src/catalogue/index';

const kr = (amount: bigint): string => formatDanishPrice(amount);

export const T = Object.freeze({
  // ── Layout ─────────────────────────────────────────────────────────────────────────────────────
  resetBanner: 'Testdata: alt her nulstilles til Café Prøve, når programmet genstartes.',
  siteName: 'Katalog',
  // ── Sign-in (U-A6) ─────────────────────────────────────────────────────────────────────────────
  signInTitle: 'Log ind',
  signInIntro: 'Vælg dig selv og skriv din PIN.',
  signInWho: 'Hvem er du?',
  signInNoManager: 'Der er ingen leder at logge ind som.',
  signInPin: 'PIN',
  signInSubmit: 'Log ind',
  signOut: 'Log ud',
  signedInAs: (name: string): string => `Logget ind som ${name}`,
  signInRefused: 'Forkert PIN, eller ingen adgang.',
  signInLocked: (time: string): string => `Kontoen er låst indtil kl. ${time}.`,
  signInThrottled: (seconds: number): string => `For mange forsøg. Vent ${seconds} sekunder, og prøv igen.`,
  notSignedIn: 'Du er ikke logget ind.',
  toSignIn: 'Til log ind',
  navLabel: 'Hovedmenu',
  navCatalogue: 'Varer',
  navGroups: 'Tilvalgsgrupper',
  navPreview: 'Se i kassen',
  backToCatalogue: 'Tilbage til varerne',
  save: 'Gem',
  readOnlyNote: 'Kan ikke ændres her.',
  formErrorSummary: 'Intet er gemt. Ret det markerede felt, og prøv igen.',
  previewLinkAfterSave: 'Se det i kassen',

  // ── Overview ──────────────────────────────────────────────────────────────────────────────────
  overviewTitle: 'Varer',
  overviewIntro: 'Her opretter og retter du varer, priser og tilvalg. Ændringer kan ses i kassen, så snart de er gemt.',
  newProduct: 'Ny vare',
  newCategory: 'Ny kategori',
  newProductIn: (category: string): string => `Ny vare i ${category}`,
  editCategory: 'Ret kategori',
  emptyCategory: 'Ingen varer endnu.',
  colProduct: 'Vare',
  colPrice: 'Pris',
  colGroups: 'Tilvalg',
  noGroups: 'Ingen',
  notForSale: 'Kan ikke sælges',
  archivedCategories: 'Arkiverede kategorier',
  restore: 'Gendan',
  createCategory: 'Opret kategori',
  categoryName: 'Navn på kategorien',
  categoryNameHint: 'Fx Varme drikke eller Tøj.',
  tileWarning: (category: string, count: number): string =>
    `Kassen har plads til 12 varer pr. kategori. ${category} har ${count}. Overvej at dele kategorien op.`,

  // ── Category page ─────────────────────────────────────────────────────────────────────────────
  categoryTitle: 'Kategori',
  categoryDetails: 'Navn',
  shortLabel: 'Kort navn (kassen)',
  shortLabelHint: (max: number): string => `Vises på knappen i kassen, hvis navnet er for langt. Højst ${max} tegn. Lad feltet stå tomt for at bruge hele navnet.`,
  shortLabelNeeded: (max: number): string => `Navnet er længere end ${max} tegn og kan blive forkortet på knappen i kassen. Skriv et kort navn.`,
  orderHeading: 'Rækkefølge i kassen',
  moveUp: (name: string): string => `Flyt ${name} op`,
  moveDown: (name: string): string => `Flyt ${name} ned`,
  up: 'Op',
  down: 'Ned',
  archiveCategory: 'Arkivér kategorien',
  archiveCategoryHint: 'Kategorien og dens varer forsvinder fra kassen. Intet slettes, og du kan gendanne den igen.',
  archivedProducts: 'Arkiverede varer',
  noArchivedProducts: 'Ingen arkiverede varer.',
  categoryArchivedNote: 'Kategorien er arkiveret og vises ikke i kassen.',
  restoreCategory: 'Gendan kategorien',

  // ── New product ───────────────────────────────────────────────────────────────────────────────
  newProductTitle: 'Ny vare',
  newProductIntro: 'Start med navn og én pris. Størrelser, varianter og tilvalg tilføjer du bagefter.',
  productName: 'Navn på varen',
  productNameHint: 'Sådan står varen på bonen, fx Chai latte.',
  category: 'Kategori',
  chooseCategory: 'Vælg kategori',
  price: 'Pris',
  priceHint: 'I kroner med moms, fx 42 eller 42,50. Gælder fra næste salg.',
  vat: 'Moms',
  vat25: 'Moms 25 % (det normale)',
  vat0: 'Moms 0 %',
  createProduct: 'Opret vare',
  noActiveCategory: 'Opret først en kategori.',

  // ── Product page ──────────────────────────────────────────────────────────────────────────────
  productInCategory: (category: string): string => `Kategori: ${category}`,
  seeInTill: 'Se varen i kassen',
  productDetails: 'Vare',
  saveProduct: 'Gem vare',
  tillSection: 'I kassen',
  availableLabel: 'Kan sælges',
  availableHint: 'Fjern fluebenet, hvis varen er udsolgt. Den bliver stående i kassen, men gråt.',
  saveShortLabel: 'Gem kort navn',
  saveAvailable: 'Gem',
  pricesHeading: 'Pris og SKU',
  pricesHeadingVariants: 'Pris og SKU pr. variant',
  pricesHint: 'I kroner med moms. Gælder fra næste salg. Kvitteringer, der allerede er udstedt, ændres ikke.',
  savePrice: 'Gem pris og SKU',
  savePrices: 'Gem priser og SKU',
  articleId: 'Varenummer',
  sku: 'SKU',
  skuFor: (variant: string): string => `SKU for ${variant}`,
  skuHint: 'SKU er butikkens egen kode for varen, fx TS-M-SORT. Den kan stå tom. Hver kode kan kun bruges én gang.',
  skuTwice: 'Koden står ved mere end én variant.',
  variantsHeading: 'Størrelser og varianter',
  addVariantsHeading: 'Tilføj størrelser/varianter',
  addVariantsIntro: 'Fx størrelserne Lille og Stor, eller S, M og L. Hver kombination bliver en variant med sin egen pris og sit eget varenummer. Den nuværende pris bliver startpris for alle varianterne; ret dem bagefter.',
  addAnotherAxisHeading: 'Tilføj endnu en egenskab',
  addAnotherAxisIntro: 'Fx Farve: Sort og Hvid. Alle eksisterende varianter kombineres med de nye værdier.',
  axisName: 'Navn på egenskaben',
  axisNameHint: 'Fx Størrelse eller Farve.',
  axisValues: 'Værdier',
  axisValuesHint: 'Én pr. felt. Tomme felter springes over.',
  axisValueN: (n: number): string => `Værdi ${n}`,
  createAxis: 'Opret varianter',
  axisLimitReached: 'En vare kan højst have 3 egenskaber.',
  renameAxis: 'Gem navn',
  valueName: 'Navn',
  saveValue: 'Gem',
  standard: 'Standard',
  makeStandard: 'Gør til standard',
  makeStandardFor: (name: string): string => `Gør ${name} til standard`,
  standardHint: 'Standard er det, kassen vælger, hvis kunden ikke siger andet.',
  noStandardChosen: 'Ingen standard valgt: kassen bruger den første værdi.',
  standardMismatch: 'Den valgte standardkombination findes ikke som variant, så kassen bruger den første tilgængelige i stedet.',
  archive: 'Arkivér',
  archiveNamed: (name: string): string => `Arkivér ${name}`,
  restoreNamed: (name: string): string => `Gendan ${name}`,
  archivedValues: 'Arkiverede værdier',
  addValueHeading: (axis: string): string => `Ny værdi i ${axis}`,
  newValuePrice: 'Pris for de nye varianter',
  addValue: 'Tilføj værdi',
  archiveProduct: 'Arkivér varen',
  archiveProductHint: 'Varen forsvinder fra kassen. Intet slettes, og solgte varer på gamle kvitteringer er uændrede.',
  productArchivedNote: 'Varen er arkiveret og vises ikke i kassen.',
  restoreProduct: 'Gendan varen',

  // ── Tilvalg on the product page ───────────────────────────────────────────────────────────────
  groupsOnProduct: 'Tilvalg',
  groupsOnProductIntro: 'Tilvalg er det, kunden kan vælge til eller fra, fx mælk eller ekstra shot. En tilvalgsgruppe kan bruges på mange varer.',
  noGroupsOnProduct: 'Varen har ingen tilvalg.',
  archivedGroupsHidden: 'Arkiverede tilvalgsgrupper vises ikke – gendan dem under Tilvalgsgrupper.',
  detachGroup: 'Fjern fra varen',
  detachGroupNamed: (name: string): string => `Fjern ${name} fra varen`,
  editGroup: 'Ret gruppen',
  attachHeading: 'Tilføj en eksisterende tilvalgsgruppe',
  attachSelect: 'Tilvalgsgruppe',
  attachChoose: 'Vælg tilvalgsgruppe',
  attach: 'Tilføj til varen',
  noGroupsToAttach: 'Alle tilvalgsgrupper er allerede på varen.',
  createInlineHeading: 'Opret en ny tilvalgsgruppe',
  createInlineIntro: 'Gruppen bliver tilføjet varen og kan bagefter vælges på andre varer.',
  notInTillNoGroups: 'Varen vises ikke i kassen lige nu, fordi den eller dens kategori er arkiveret. Gendan den for at ændre dens tilvalg.',

  // ── Tilvalgsgrupper ───────────────────────────────────────────────────────────────────────────
  groupsTitle: 'Tilvalgsgrupper',
  groupsIntro: 'En tilvalgsgruppe, fx Mælk, kan bruges på mange varer. Ændrer du den her, ændres den på alle varerne.',
  noGroupsYet: 'Ingen tilvalgsgrupper endnu.',
  usedOn: (count: number): string => (count === 1 ? 'Bruges på 1 vare' : `Bruges på ${count} varer`),
  /** The same count inside a line, e.g. the attach dropdown (U-C8). */
  usedOnInline: (count: number): string => (count === 1 ? 'bruges på 1 vare' : `bruges på ${count} varer`),
  usedOnList: 'Bruges på',
  usedOnNone: 'Bruges ikke på nogen vare i kassen.',
  archivedGroups: 'Arkiverede tilvalgsgrupper',
  newGroup: 'Ny tilvalgsgruppe',
  groupName: 'Navn på gruppen',
  groupNameHint: 'Fx Mælk.',
  rule: 'Hvad skal kunden vælge?',
  presetOne: 'Vælg præcis én',
  presetOneHint: 'Kunden skal vælge én, fx mælketype.',
  presetUpTo: 'Vælg op til N',
  presetUpToHint: 'Kunden må vælge nogle få, men ikke flere end N.',
  presetUpToN: 'Højst antal (N)',
  presetAny: 'Valgfri, så mange de vil',
  presetAnyHint: 'Kunden må vælge ingen, én eller flere.',
  presetRemoval: 'Fravalg (vises som "Uden …")',
  presetRemovalHint: 'Til ting, der kan tages af, fx løg. Koster ikke noget og står som "Uden løg" på bonen. Kan kun vælges, når gruppen oprettes.',
  advanced: 'Avanceret',
  presetAdvanced: 'Eget antal',
  minSelect: 'Mindst',
  maxSelect: 'Højst',
  maxSelectHint: 'Tomt felt betyder ubegrænset.',
  options: 'Tilvalg i gruppen',
  optionsHint: 'Tomme rækker springes over.',
  optionName: 'Navn',
  optionNameN: (n: number): string => `Navn på tilvalg ${n}`,
  optionDelta: 'Tillæg',
  optionDeltaN: (n: number): string => `Tillæg for tilvalg ${n}`,
  optionDeltaHint: 'I kroner. Tomt felt betyder gratis. Gælder fra næste salg.',
  createGroup: 'Opret tilvalgsgruppe',
  createGroupAndAttach: 'Opret og tilføj til varen',
  // A new group whose name an active group already has (U-C8, D-389 #1): warn, offer both ways.
  duplicateGroup: (name: string): string => `Der findes allerede en tilvalgsgruppe ved navn ${name} — brug den, eller opret alligevel.`,
  /** What the existing group holds, so the owner sees what "Brug den eksisterende" would add (review F2). */
  duplicateContents: (rule: string, options: string): string => (options === '' ? `Den eksisterende: ${rule}.` : `Den eksisterende: ${rule} · ${options}.`),
  useExistingGroup: 'Brug den eksisterende',
  openExistingGroup: 'Åbn den eksisterende',
  duplicateAlreadyOnProduct: 'Den er allerede på varen.',
  createAnyway: 'Opret alligevel',
  groupDetails: 'Gruppen',
  saveGroup: 'Gem gruppen',
  removalReadOnly: 'Fravalgsgruppe: står som "Uden …" på bonen og koster ikke noget. Det kan ikke ændres.',
  defaultHeading: 'Standardvalg',
  defaultIntro: 'Det tilvalg, kassen vælger på forhånd. Baristaen kan altid vælge et andet.',
  defaultNone: 'Intet bestemt (kassen tager det første, der kan sælges)',
  saveDefault: 'Gem standardvalg',
  defaultOnlyForOne: 'Standardvalg kan kun sættes, når kunden skal vælge præcis én.',
  optionsOnGroup: 'Tilvalg',
  addOptionHeading: 'Nyt tilvalg',
  addOption: 'Tilføj tilvalg',
  saveOption: 'Gem tilvalg',
  archivedOptions: 'Arkiverede tilvalg',
  archiveGroup: 'Arkivér gruppen',
  archiveGroupHint: 'Gruppen forsvinder fra alle varer i kassen. Intet slettes, og du kan gendanne den igen.',
  groupArchivedNote: 'Gruppen er arkiveret og vises ikke i kassen.',
  restoreGroup: 'Gendan gruppen',
  free: 'gratis',
  krSuffix: 'kr',
  plus: (amount: bigint): string => `+${kr(amount)}`,

  // ── Rule text (UA-1) ──────────────────────────────────────────────────────────────────────────
  ruleText: (min: number, max: number | null): string => {
    if (min === 1 && max === 1) return 'Vælg præcis én';
    if (min === 0 && max === null) return 'Valgfri, så mange de vil';
    if (min === 0 && max !== null) return `Vælg op til ${max}`;
    if (max === null) return `Vælg mindst ${min}`;
    if (min === max) return `Vælg præcis ${min}`;
    return `Vælg ${min} til ${max}`;
  },
  removalRuleText: 'Fravalg',

  // ── Validation the admin does itself (the service's own refusals carry their messageDa) ────────
  errorChooseCategory: 'Vælg en kategori.',
  errorChoosePreset: 'Vælg, hvad kunden skal vælge.',
  errorUpToN: 'Skriv et helt tal på 1 eller mere.',
  errorWholeNumber: 'Skriv et helt tal på 0 eller mere.',
  errorChooseGroup: 'Vælg en tilvalgsgruppe.',
  errorOptionName: 'Tilvalget mangler et navn.',
  notFoundCategory: 'Kategorien findes ikke.',
  notFoundProduct: 'Varen findes ikke.',
  notFoundGroup: 'Tilvalgsgruppen findes ikke.',
  notFoundOption: 'Tilvalget findes ikke.',

  // ── Confirmation messages after a save (PRG: `?besked=<key>`) ──────────────────────────────────
  flash: Object.freeze({
    oprettet: 'Varen er oprettet.',
    kategori: 'Kategorien er oprettet.',
    gemt: 'Ændringen er gemt.',
    pris: 'Ændringerne er gemt. En ny pris gælder fra næste salg.',
    varianter: 'Varianterne er oprettet med den hidtidige pris. Ret priserne herunder, hvis de skal være forskellige.',
    tilknyttet: 'Tilvalgsgruppen er tilføjet varen.',
    fjernet: 'Tilvalgsgruppen er fjernet fra varen. Selve gruppen findes stadig.',
    arkiveret: 'Arkiveret. Intet er slettet, og du kan gendanne det herunder.',
    gendannet: 'Gendannet.',
    gruppe: 'Tilvalgsgruppen er oprettet.',
    gruppeIkkeTilknyttet: 'Gruppen er oprettet, men ikke tilknyttet varen. Tilføj den fra varens side.',
  } as const),

  // ── Till preview (AC-23) ──────────────────────────────────────────────────────────────────────
  previewTitle: 'Kassen',
  previewIntro: 'Sådan ser baristaen menuen. Tryk på en vare for at se dens valg. Her kan intet ændres.',
  previewCategories: 'Kategorier',
  previewEmptyCategory: 'Ingen varer i denne kategori.',
  previewFrom: 'Pris',
  previewButtonLabel: (label: string): string => `På knappen: ${label}`,
  previewVariantsHeading: 'Varianter',
  previewDefault: 'Standard',
  previewUnavailable: 'Udsolgt',
  previewEdit: 'Ret varen',
  previewCloseItem: 'Luk',
  previewNoChoices: 'Ingen valg: varen sælges direkte.',
  previewBaseNote: 'Med standardvalgene',
  /** After a price that includes priced default choices (AC-32; U-C8): "(med Havre +5,00 kr)". */
  previewPriceIncludes: (choices: string): string => `(med ${choices})`,
} as const);

export type FlashKey = keyof typeof T.flash;

export function isFlashKey(value: string | null): value is FlashKey {
  return value !== null && Object.prototype.hasOwnProperty.call(T.flash, value);
}

/** VAT label as the owner reads it ("Moms 25 %"); the class's own `label` stays the receipt's. */
export function vatLabelDa(vatCode: '1' | '0'): string {
  return vatCode === '1' ? 'Moms 25 %' : 'Moms 0 %';
}
