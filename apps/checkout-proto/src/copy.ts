// All Danish UI copy in one place. Strings marked §5 are DISCOVERY.md microcopy, verbatim (AC-P3);
// a test pins them. Strings not given by DISCOVERY.md are marked "(proto)" and are listed in
// README.md so the session-kit author can review them.
import type { TenderId } from './catalogue/types';
import { formatKr } from './catalogue/pricing';

export const TENDER_LABEL: Record<TenderId, string> = {
  card: 'Kort',
  mobilepay: 'MobilePay',
  cash: 'Kontant',
};

export const COPY = {
  // Top bar (§4.1)
  tillName: 'Kasse 1',
  prototypeBadge: 'PROTOTYPE',
  facilitatorOrder: (label: string | null) => (label ? `Ordre ${label}` : 'Ordre –'),
  facilitatorPrev: 'Ordrelabel tilbage', // (proto) aria-label
  facilitatorNext: 'Ordrelabel frem', // (proto) aria-label
  menu: 'Mere', // (proto) aria-label for "⋯"
  facilitatorRelabel: 'Ret ordrelabel', // (proto) aria group label inside the ⋯ menu
  menuTitle: 'Facilitatormenu', // (proto) aria-label of the ⋯ popover
  exportLog: 'Eksportér log (JSON)', // §6.3
  endSession: 'Afslut session', // §6.2

  // Basket, building (§5.1)
  newOrder: 'Ny ordre',
  clearOrder: 'Ryd ordre',
  total: 'I alt',
  commitEmpty: 'Afslut salg',
  commitNoTender: 'Vælg betaling',
  commitReady: (totalOre: number) => `Afslut salg · ${formatKr(totalOre)}`,
  permanenceHint: 'Når salget er afsluttet, kan det ikke ændres.',
  emptyBasket: 'Tryk på en vare for at starte.', // (proto)
  paymentLabel: 'Betaling', // (proto) aria group label

  // Finalised (§5.3)
  saleNo: (n: number) => `Salg nr. ${n}`,
  registeredChip: 'Registreret',
  paidWith: (tender: TenderId) => `Betalt: ${TENDER_LABEL[tender]}`,
  lockedTitle: 'Registreret — kan ikke ændres.',
  lockedBody: 'Salget er nummereret og gemt i kassens log. En fejl kan kun rettes ved at annullere salget, og det kræver en leder.',
  nextOrder: 'Næste ordre',
  voidButton: 'Annullér salg (kræver leder)',
  toastFinalisedGrid: 'Salget er afsluttet. Tryk “Næste ordre” for at starte en ny.',
  toastLockedLine: (n: number) => `Salg nr. ${n} er registreret og kan ikke ændres.`,

  // Void mock (§5.4)
  voidBadge: 'PROTOTYPE · IKKE FORBUNDET',
  voidTitle: (n: number) => `Annullér salg nr. ${n}`,
  voidBody1: 'Dette er kun en prototype. Der sker intet med salget.',
  voidBody2a: (n: number) => `I det rigtige system skal en leder godkende annulleringen med sin PIN-kode. Salg nr. ${n} bliver `,
  voidBody2b: 'ikke slettet',
  voidBody2c: ': der registreres en annulleringspost, som kan ses i kassens log og af revisor. Bagefter slår man det rigtige salg ind som et nyt salg.',
  voidClose: 'Luk',

  // Variant A sheet (§4.2)
  qty: 'Antal',
  qtyDec: 'Færre', // (proto) aria-label
  qtyInc: 'Flere', // (proto) aria-label
  addPrefix: 'Tilføj ·',
  add: (totalOre: number) => `Tilføj · ${formatKr(totalOre)}`,
  cancel: 'Annullér',
  save: 'Gem',
  removeLine: 'Fjern linje',

  toastSheetOpen: 'Tryk Tilføj eller Annullér først.', // (proto) Variant A: tap blocked by the open sheet

  // Variant B rail (§4.3)
  railHint: 'Tryk på en linje for at ændre den',
  railTitle: (lineNo: number, label: string) => `Linje ${lineNo} · ${label}`, // (proto) names the line being edited
  maxHint: (n: number) => ` · maks. ${n}`, // (proto) multi groups with a cap below the option count

  // Start screen (§4.4) — facilitator-facing
  startTitle: 'Ny session', // (proto)
  participantCode: 'Deltagerkode',
  participantCodeHelp: 'P efterfulgt af to cifre, fx P03. Ingen navne.', // (proto)
  variant: 'Variant',
  variantA: 'A',
  variantB: 'B',
  block: 'Blok',
  block0: '0 · Øvelse', // (proto)
  block1: '1',
  block2: '2',
  schedule: (v1: string, v2: string) => `Skema for koden: blok 1 = ${v1}, blok 2 = ${v2}`, // (proto)
  scheduleMismatch: 'Afviger fra skemaet.', // (proto)
  start: 'Start session',
  recoverTitle: 'Der ligger en session, som ikke er eksporteret.', // (proto)
  recoverExport: 'Eksportér forrige session',
  recoverWarn: 'Starter du en ny session, bliver den overskrevet.', // (proto)

  // End screen — facilitator-facing (proto)
  endedTitle: 'Session afsluttet',
  endedBody: 'Eksportér loggen, før du starter en ny session.',
  newSession: 'Ny session',
} as const;
