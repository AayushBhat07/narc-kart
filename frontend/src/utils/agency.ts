/* The updater takes the agency from the headline (NCB, DRI, BSF, "Punjab
   Police", ...) and writes UNKNOWN_AGENCY when the headline doesn't say. */

export const UNKNOWN_AGENCY = 'Not stated';

/** One name per agency: the older records spell out the NCB in several ways. */
export const agencyName = (a: string | undefined): string =>
  !a ? UNKNOWN_AGENCY : /^narcotics control bureau/i.test(a) ? 'NCB' : a;
