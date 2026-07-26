/**
 * Airline cutoff profiles.
 *
 * These are HARD DEADLINES, not estimates. An airline will refuse a bag after
 * its cutoff and close the gate on schedule regardless of how long the
 * traveller has been in the building. Modelling them is the difference
 * between a timeline that is merely optimistic and one that makes someone
 * miss a flight.
 *
 * Every number below is sourced from the carrier's own published policy.
 * Where a carrier publishes airport-specific overrides (Delta requires 60 min
 * at JFK, 90 at STT), those are NOT encoded here — see `airportOverrides` in
 * airports.ts for that layer. When in doubt this table leans late (a larger
 * cutoff), because the cost of being early is inconvenience and the cost of
 * being late is a missed flight.
 *
 * Verified 2026-07-26 against carrier policy pages. Re-check periodically:
 * United moved its domestic cutoff 30 → 45 in June 2025 and Delta moved its
 * checked-bag cutoff to 45 in April 2025, so these do change.
 */

export interface AirlineProfile {
  /** IATA airline code, e.g. "DL". */
  code: string;
  name: string;
  /** Checked bags must be accepted this many minutes before departure. */
  bagDropCutoffMin: number;
  /** Same, for international departures. */
  bagDropCutoffIntlMin: number;
  /** Traveller must be AT the gate this many minutes before departure. */
  gateCloseMin: number;
  /** Same, for international departures. */
  gateCloseIntlMin: number;
  /** Boarding begins this many minutes before departure. */
  boardingStartMin: number;
  /** Source URL for the published policy. */
  source: string;
  notes?: string;
}

/**
 * Conservative fallback for any airline not listed.
 *
 * Deliberately at the strict end of the observed range: an unknown carrier
 * gets treated roughly like the tightest major so the answer errs early.
 */
export const DEFAULT_AIRLINE: AirlineProfile = {
  code: '',
  name: 'Your airline',
  bagDropCutoffMin: 45,
  bagDropCutoffIntlMin: 60,
  gateCloseMin: 15,
  gateCloseIntlMin: 30,
  boardingStartMin: 35,
  source: 'Conservative default across major US carriers',
};

export const AIRLINES: AirlineProfile[] = [
  {
    code: 'DL',
    name: 'Delta Air Lines',
    bagDropCutoffMin: 45,
    bagDropCutoffIntlMin: 60,
    gateCloseMin: 15,
    gateCloseIntlMin: 45,
    boardingStartMin: 35,
    source: 'https://www.delta.com/us/en/check-in-security/check-in-time-requirements/domestic-check-in',
    notes: 'Bag cutoff moved to 45 min in April 2025. Intl: be at gate 45 min prior.',
  },
  {
    code: 'UA',
    name: 'United Airlines',
    bagDropCutoffMin: 45,
    bagDropCutoffIntlMin: 60,
    gateCloseMin: 15,
    gateCloseIntlMin: 30,
    boardingStartMin: 35,
    source: 'https://www.united.com/en/us/fly/travel/airport/check-in.html',
    notes: 'Domestic check-in moved 30 → 45 min effective June 3, 2025, with or without bags.',
  },
  {
    code: 'AA',
    name: 'American Airlines',
    bagDropCutoffMin: 45,
    bagDropCutoffIntlMin: 90,
    gateCloseMin: 15,
    gateCloseIntlMin: 30,
    boardingStartMin: 40,
    source: 'https://www.aa.com/i18n/travel-info/airport-information.jsp',
    notes: 'Boarding moved earlier May 2025: 35 min narrowbody, 40 min 737/A321/widebody. Uses the later figure.',
  },
  {
    code: 'WN',
    name: 'Southwest Airlines',
    bagDropCutoffMin: 45,
    bagDropCutoffIntlMin: 60,
    gateCloseMin: 10,
    gateCloseIntlMin: 30,
    boardingStartMin: 30,
    source: 'https://www.southwest.com/help/booking/check-in',
    notes: 'Latest gate close of the majors at 10 min.',
  },
  {
    code: 'B6',
    name: 'JetBlue',
    bagDropCutoffMin: 40,
    bagDropCutoffIntlMin: 60,
    gateCloseMin: 15,
    gateCloseIntlMin: 30,
    boardingStartMin: 35,
    source: 'https://www.jetblue.com/help/check-in',
  },
  {
    code: 'AS',
    name: 'Alaska Airlines',
    bagDropCutoffMin: 50,
    bagDropCutoffIntlMin: 60,
    gateCloseMin: 15,
    gateCloseIntlMin: 30,
    boardingStartMin: 35,
    source: 'https://www.alaskaair.com/content/travel-info/policies/check-in-requirements',
  },
  {
    code: 'NK',
    name: 'Spirit Airlines',
    bagDropCutoffMin: 45,
    bagDropCutoffIntlMin: 60,
    gateCloseMin: 15,
    gateCloseIntlMin: 30,
    boardingStartMin: 35,
    source: 'https://customersupport.spirit.com/en-us/category/article/KA-01169',
  },
  {
    code: 'F9',
    name: 'Frontier Airlines',
    bagDropCutoffMin: 60,
    bagDropCutoffIntlMin: 60,
    gateCloseMin: 20,
    gateCloseIntlMin: 30,
    boardingStartMin: 45,
    source: 'https://faq.flyfrontier.com/help/airport-information-what-times-do-i-need-to-keep-in-mind-to-ensure-i-make-my-flight',
    notes: 'Strictest of the US carriers: bags 60 min, gate 20 min, boarding starts 45 min out.',
  },
  {
    code: 'G4',
    name: 'Allegiant Air',
    bagDropCutoffMin: 60,
    bagDropCutoffIntlMin: 60,
    gateCloseMin: 15,
    gateCloseIntlMin: 30,
    boardingStartMin: 35,
    source: 'https://www.allegiantair.com/popup/airport-check-in',
  },
  {
    code: 'HA',
    name: 'Hawaiian Airlines',
    bagDropCutoffMin: 45,
    bagDropCutoffIntlMin: 60,
    gateCloseMin: 15,
    gateCloseIntlMin: 30,
    boardingStartMin: 35,
    source: 'https://www.hawaiianairlines.com/legal/contract-of-carriage',
  },
];

const BY_CODE = new Map(AIRLINES.map((a) => [a.code, a]));

export function getAirline(code?: string | null): AirlineProfile | null {
  if (!code) return null;
  return BY_CODE.get(code.trim().toUpperCase()) ?? null;
}

/** Resolve to a usable profile, falling back to the conservative default. */
export function resolveAirline(code?: string | null): AirlineProfile {
  return getAirline(code) ?? DEFAULT_AIRLINE;
}

/**
 * Extract the airline code from a flight number like "AA100" or "DL 2231".
 *
 * IATA airline codes are two alphanumeric characters and many contain a digit
 * — F9 (Frontier), B6 (JetBlue), G4 (Allegiant), 9E (Endeavor). Requiring two
 * letters silently dropped those carriers to the default profile, which is
 * exactly backwards: F9 has the strictest cutoffs of any US carrier.
 */
export function airlineCodeFromFlightNumber(flightNumber?: string | null): string | null {
  if (!flightNumber) return null;
  const m = flightNumber.trim().toUpperCase().match(/^([A-Z0-9]{2})\s*(\d{1,4})$/);
  if (!m) return null;
  // A code must contain at least one letter, else "12345" parses as code "12".
  return /[A-Z]/.test(m[1]) ? m[1] : null;
}

/** The two hard deadlines for a given trip, in minutes before departure. */
export function cutoffsFor(
  airline: AirlineProfile,
  isInternational: boolean,
): { bagDropCutoffMin: number; gateCloseMin: number; boardingStartMin: number } {
  return {
    bagDropCutoffMin: isInternational ? airline.bagDropCutoffIntlMin : airline.bagDropCutoffMin,
    gateCloseMin: isInternational ? airline.gateCloseIntlMin : airline.gateCloseMin,
    boardingStartMin: airline.boardingStartMin,
  };
}
