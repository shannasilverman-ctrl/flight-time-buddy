/**
 * Airport timing profiles.
 *
 * PORTED VERBATIM from the original Flight Time Buddy prototype
 * (src/data/airportProfiles.ts). These numbers are tuned and validated —
 * do not adjust them without re-validating against real travel outcomes.
 */

export interface AirportProfile {
  iata: string;
  name: string;
  city: string;
  /**
   * ISO country code.
   *
   * Added because the engine was granting TSA PreCheck and CLEAR credits — 15
   * minutes each — at airports where those programmes do not exist. A traveller
   * departing Heathrow who ticked both left up to half an hour late. Nothing
   * could branch on location because nothing recorded it.
   */
  country?: string;
  /**
   * IANA zone for the airport.
   *
   * The engine interpreted departure times in the DEVICE's zone, so a 9am JFK
   * flight planned from Seattle was three hours wrong. Absent means unknown,
   * and unknown is disclosed rather than silently defaulted.
   */
  timeZone?: string;
  /** Typical TSA security wait at standard lane during average travel times (minutes). */
  securityBufferMin: number;
  /** Time from security exit to a typical gate (minutes). */
  walkToGateMin: number;
  /** Extra time to budget for international departures (customs/longer security). */
  intlExtraMin: number;
  /** Marked true for hubs known for long lines / sprawling terminals. */
  busy?: boolean;
  notes?: string;
}

// Curated baseline. Numbers reflect rough averages from TSA + airport guidance.
// Conservative-leaning so we never make travellers miss flights.
export const AIRPORT_PROFILES: AirportProfile[] = [
  { iata: 'ATL', country: 'US', timeZone: 'America/New_York', name: 'Hartsfield–Jackson Atlanta', city: 'Atlanta', securityBufferMin: 35, walkToGateMin: 20, intlExtraMin: 25, busy: true, notes: 'Plane train between concourses' },
  { iata: 'LAX', country: 'US', timeZone: 'America/Los_Angeles', name: 'Los Angeles Intl', city: 'Los Angeles', securityBufferMin: 40, walkToGateMin: 20, intlExtraMin: 30, busy: true, notes: 'Heavy traffic around horseshoe' },
  { iata: 'ORD', country: 'US', timeZone: 'America/Chicago', name: "O'Hare Intl", city: 'Chicago', securityBufferMin: 35, walkToGateMin: 20, intlExtraMin: 25, busy: true },
  { iata: 'DFW', country: 'US', timeZone: 'America/Chicago', name: 'Dallas/Fort Worth Intl', city: 'Dallas', securityBufferMin: 30, walkToGateMin: 20, intlExtraMin: 25, busy: true, notes: 'Skylink between terminals' },
  { iata: 'DEN', country: 'US', timeZone: 'America/Denver', name: 'Denver Intl', city: 'Denver', securityBufferMin: 30, walkToGateMin: 20, intlExtraMin: 25, busy: true, notes: 'Train to A/B/C concourses' },
  { iata: 'JFK', country: 'US', timeZone: 'America/New_York', name: 'John F. Kennedy Intl', city: 'New York', securityBufferMin: 40, walkToGateMin: 15, intlExtraMin: 30, busy: true },
  { iata: 'LGA', country: 'US', timeZone: 'America/New_York', name: 'LaGuardia', city: 'New York', securityBufferMin: 30, walkToGateMin: 12, intlExtraMin: 20 },
  { iata: 'EWR', country: 'US', timeZone: 'America/New_York', name: 'Newark Liberty Intl', city: 'Newark', securityBufferMin: 35, walkToGateMin: 15, intlExtraMin: 25, busy: true },
  { iata: 'SFO', country: 'US', timeZone: 'America/Los_Angeles', name: 'San Francisco Intl', city: 'San Francisco', securityBufferMin: 30, walkToGateMin: 15, intlExtraMin: 25 },
  { iata: 'SEA', country: 'US', timeZone: 'America/Los_Angeles', name: 'Seattle–Tacoma Intl', city: 'Seattle', securityBufferMin: 35, walkToGateMin: 15, intlExtraMin: 25, busy: true, notes: 'Known for long TSA lines' },
  { iata: 'MIA', country: 'US', timeZone: 'America/New_York', name: 'Miami Intl', city: 'Miami', securityBufferMin: 35, walkToGateMin: 20, intlExtraMin: 30, busy: true },
  { iata: 'BOS', country: 'US', timeZone: 'America/New_York', name: 'Boston Logan Intl', city: 'Boston', securityBufferMin: 30, walkToGateMin: 15, intlExtraMin: 25 },
  { iata: 'PHX', country: 'US', timeZone: 'America/Phoenix', name: 'Phoenix Sky Harbor', city: 'Phoenix', securityBufferMin: 25, walkToGateMin: 15, intlExtraMin: 20 },
  { iata: 'IAH', country: 'US', timeZone: 'America/Chicago', name: 'Houston George Bush Intl', city: 'Houston', securityBufferMin: 30, walkToGateMin: 20, intlExtraMin: 25, busy: true },
  { iata: 'MCO', country: 'US', timeZone: 'America/New_York', name: 'Orlando Intl', city: 'Orlando', securityBufferMin: 35, walkToGateMin: 15, intlExtraMin: 25, busy: true, notes: 'Tram to airside terminals' },
  { iata: 'LAS', country: 'US', timeZone: 'America/Los_Angeles', name: 'Harry Reid Intl', city: 'Las Vegas', securityBufferMin: 30, walkToGateMin: 15, intlExtraMin: 25 },
  { iata: 'MSP', country: 'US', timeZone: 'America/Chicago', name: 'Minneapolis–Saint Paul Intl', city: 'Minneapolis', securityBufferMin: 25, walkToGateMin: 15, intlExtraMin: 20 },
  { iata: 'DTW', country: 'US', timeZone: 'America/Detroit', name: 'Detroit Metropolitan', city: 'Detroit', securityBufferMin: 25, walkToGateMin: 15, intlExtraMin: 20 },
  { iata: 'PHL', country: 'US', timeZone: 'America/New_York', name: 'Philadelphia Intl', city: 'Philadelphia', securityBufferMin: 30, walkToGateMin: 12, intlExtraMin: 25 },
  { iata: 'BWI', country: 'US', timeZone: 'America/New_York', name: 'Baltimore/Washington Intl', city: 'Baltimore', securityBufferMin: 25, walkToGateMin: 12, intlExtraMin: 20 },
  { iata: 'DCA', country: 'US', timeZone: 'America/New_York', name: 'Ronald Reagan Washington National', city: 'Washington', securityBufferMin: 25, walkToGateMin: 10, intlExtraMin: 20 },
  { iata: 'IAD', country: 'US', timeZone: 'America/New_York', name: 'Washington Dulles Intl', city: 'Washington', securityBufferMin: 30, walkToGateMin: 20, intlExtraMin: 25, busy: true, notes: 'AeroTrain to midfield concourses' },
  { iata: 'SAN', country: 'US', timeZone: 'America/Los_Angeles', name: 'San Diego Intl', city: 'San Diego', securityBufferMin: 25, walkToGateMin: 10, intlExtraMin: 20 },
  { iata: 'PDX', country: 'US', timeZone: 'America/Los_Angeles', name: 'Portland Intl', city: 'Portland', securityBufferMin: 20, walkToGateMin: 12, intlExtraMin: 20 },
  { iata: 'AUS', country: 'US', timeZone: 'America/Chicago', name: 'Austin–Bergstrom Intl', city: 'Austin', securityBufferMin: 30, walkToGateMin: 10, intlExtraMin: 20, busy: true, notes: 'Notoriously slow security' },
  { iata: 'SLC', country: 'US', timeZone: 'America/Denver', name: 'Salt Lake City Intl', city: 'Salt Lake City', securityBufferMin: 20, walkToGateMin: 15, intlExtraMin: 20 },
  { iata: 'CLT', country: 'US', timeZone: 'America/New_York', name: 'Charlotte Douglas Intl', city: 'Charlotte', securityBufferMin: 25, walkToGateMin: 15, intlExtraMin: 20 },
  { iata: 'TPA', country: 'US', timeZone: 'America/New_York', name: 'Tampa Intl', city: 'Tampa', securityBufferMin: 20, walkToGateMin: 12, intlExtraMin: 20 },
  { iata: 'HNL', country: 'US', timeZone: 'Pacific/Honolulu', name: 'Daniel K. Inouye Intl', city: 'Honolulu', securityBufferMin: 30, walkToGateMin: 15, intlExtraMin: 25 },
  { iata: 'LHR', country: 'GB', timeZone: 'Europe/London', name: 'London Heathrow', city: 'London', securityBufferMin: 35, walkToGateMin: 20, intlExtraMin: 30, busy: true },
  { iata: 'CDG', country: 'FR', timeZone: 'Europe/Paris', name: 'Paris Charles de Gaulle', city: 'Paris', securityBufferMin: 35, walkToGateMin: 20, intlExtraMin: 30, busy: true },
  { iata: 'AMS', country: 'NL', timeZone: 'Europe/Amsterdam', name: 'Amsterdam Schiphol', city: 'Amsterdam', securityBufferMin: 30, walkToGateMin: 20, intlExtraMin: 25 },
  { iata: 'FRA', country: 'DE', timeZone: 'Europe/Berlin', name: 'Frankfurt am Main', city: 'Frankfurt', securityBufferMin: 30, walkToGateMin: 20, intlExtraMin: 25, busy: true },
  { iata: 'YYZ', country: 'CA', timeZone: 'America/Toronto', name: 'Toronto Pearson Intl', city: 'Toronto', securityBufferMin: 30, walkToGateMin: 15, intlExtraMin: 25 },
  { iata: 'YVR', country: 'CA', timeZone: 'America/Vancouver', name: 'Vancouver Intl', city: 'Vancouver', securityBufferMin: 25, walkToGateMin: 15, intlExtraMin: 25 },
];

const PROFILE_BY_IATA = new Map(AIRPORT_PROFILES.map((p) => [p.iata, p]));

export function getAirportProfile(iata?: string | null): AirportProfile | null {
  if (!iata) return null;
  return PROFILE_BY_IATA.get(iata.trim().toUpperCase()) ?? null;
}

/**
 * True when we hold hand-tuned timings for this airport rather than
 * size-class defaults. The UI must say which it is — presenting a generic
 * guess as measured data is precisely the false-precision failure the risk
 * model exists to avoid.
 */
export function isTunedAirport(iata?: string | null): boolean {
  if (!iata) return false;
  return PROFILE_BY_IATA.has(iata.trim().toUpperCase());
}

/** Default fallbacks used when no airport is selected. */
export const DEFAULT_AIRPORT_BUFFERS = {
  securityBufferMin: 30,
  walkToGateMin: 15,
  intlExtraMin: 25,
};

/** Case-insensitive search across IATA code, airport name, and city. */
export function searchAirports(query: string, limit = 8): AirportProfile[] {
  const q = query.trim().toLowerCase();
  if (!q) return AIRPORT_PROFILES.slice(0, limit);

  const scored = AIRPORT_PROFILES.map((p) => {
    const iata = p.iata.toLowerCase();
    const city = p.city.toLowerCase();
    const name = p.name.toLowerCase();

    let score = -1;
    if (iata === q) score = 0;
    else if (iata.startsWith(q)) score = 1;
    else if (city.startsWith(q)) score = 2;
    else if (name.startsWith(q)) score = 3;
    else if (city.includes(q)) score = 4;
    else if (name.includes(q)) score = 5;

    return { p, score };
  }).filter((s) => s.score >= 0);

  scored.sort((a, b) => a.score - b.score || a.p.iata.localeCompare(b.p.iata));
  return scored.slice(0, limit).map((s) => s.p);
}
