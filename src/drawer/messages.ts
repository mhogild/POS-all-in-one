/**
 * Danish strings for the drawer refusals — PROPOSED, the product manager owns the wording (SPEC §5.1, PLAN P-10;
 * the product-designer may refine wording, not meaning). Pure data. Keys follow SPEC §5.1 (`err.*`).
 */
import type { DrawerErrorCode } from './types';

export const DRAWER_ERROR_DA: Readonly<Record<DrawerErrorCode, string>> = {
  'invalid-input': 'Ugyldig indtastning.',                                              // err.invalidInput — NOT in SPEC §5.1: proposed here
  'drawer-already-open': 'Kassen er allerede åben.',                                    // err.drawerOpen
  'drawer-not-open': 'Kassen er ikke åben.',                                            // err.drawerNotOpen
  'not-a-cash-amount': 'Beløbet skal gå op i 50 øre.',                                  // err.notCash
  'invalid-denomination': 'Ukendt mønt eller seddel.',                                  // err.invalidDenomination (P-10)
  'denomination-sum-mismatch': 'Mønter og sedler giver ikke det indtastede beløb.',     // err.denominationSum (P-10)
  'count-required': 'Tæl kassen, før dagen lukkes.',                                    // err.countRequired — NOT in SPEC §5.1: proposed here
  'count-attempts-exhausted': 'Der er talt 20 gange. Bekræft den seneste optælling.',   // err.countExhausted (P-10)
  'count-stale': 'Kassebeholdningen har ændret sig siden optællingen. Tæl igen.',       // err.countStale (P-10)
  'reason-required': 'Vælg en årsag til differencen.',                                  // err.reasonRequired
  'reason-not-applicable': 'Der er ingen difference, så der skal ikke vælges en årsag.', // err.reasonNotApplicable (P-10)
  'drawer-state-inconsistent': 'Kassens tilstand kan ikke læses. Kontakt support.',     // err.drawerState (P-10)
  'not-inconsistent': 'Kassens tilstand er ikke låst. Ingen gendannelse nødvendig.',     // U-D14 err.notInconsistent (proposed, PM owns)
  'not-a-manager': 'Kun en leder kan gendanne kassen.',                                // U-D14 (proposed, PM owns)
};
