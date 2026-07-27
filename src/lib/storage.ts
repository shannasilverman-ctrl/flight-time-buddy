/**
 * Local-first persistence.
 *
 * No account, no server, no third-party service. Trips live in this browser
 * only — which is why the UI says so plainly rather than implying a sync that
 * does not exist.
 */

import {
  DEFAULT_TRIP_DETAILS,
  type AccessibilityNeeds,
  type AirportFamiliarity,
  type DetailedInput,
  type KidsAges,
  type QuickInput,
} from './engine';

const TRIPS_KEY = 'ftb.trips.v1';
const PREFS_KEY = 'ftb.prefs.v1';

export type TripMode = 'quick' | 'detailed';

export interface SavedTrip {
  id: string;
  title: string;
  mode: TripMode;
  /** ISO strings — Dates do not survive JSON. */
  departsAt: string;
  leaveBy: string;
  flightNumber: string | null;
  originAirportIata: string | null;
  createdAt: string;
  input: QuickInput | DetailedInput;
  /**
   * Manual ±10 min adjustment to the computed leave-by, applied on top of the
   * plan (see `applyNudge` in the engine). Remembered per trip, not globally
   * — a traveller who nudges one flight later isn't saying they always want
   * to.
   */
  nudgeMinutes: number;
}

/** Remembered answers so a returning traveller re-enters as little as possible. */
export interface Preferences {
  originAirportIata: string;
  travelMinutes: number;
  bufferLevel: number;
  /** Which traveller vibe is selected. Absent for prefs saved before vibes. */
  vibe?: string;
  hasPreCheck: boolean;
  hasGlobalEntry: boolean;
  hasClearPass: boolean;
  theme: 'light' | 'dark' | 'system';
  /**
   * A traveller's accessibility needs and mobility pace are traits of the
   * PERSON, not facts about one trip — unlike bags or headcount, they don't
   * change flight to flight. Re-asking them every time was pure friction, and
   * mobility pace alone is worth up to 79 minutes of accuracy. Absent for
   * prefs saved before this existed.
   */
  accessibility?: AccessibilityNeeds;
  /** Whether this traveller usually flies with kids. How many, and their exact ages, are still asked fresh per trip. */
  hasKids: boolean;
  kidsAges?: KidsAges;
  /**
   * Airports this traveller has told us they know well (picked "frequent"
   * familiarity for), so a home-airport trip doesn't ask again. Only ever
   * grown, never trip-specific.
   */
  knownAirports: string[];
}

export const DEFAULT_PREFERENCES: Preferences = {
  originAirportIata: '',
  travelMinutes: 30,
  bufferLevel: 3,
  hasPreCheck: false,
  hasGlobalEntry: false,
  hasClearPass: false,
  theme: 'system',
  hasKids: false,
  knownAirports: [],
};

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    // Corrupt or unavailable storage must never break the app.
    return fallback;
  }
}

function safeWrite(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function isStorageAvailable(): boolean {
  try {
    const probe = '__ftb_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

// --- Trips ------------------------------------------------------------------

/**
 * Reject a stored trip whose shape or numbers cannot be trusted.
 *
 * localStorage is writable by anything — a browser extension, a stale schema,
 * a hand-edited devtools value. This JSON is fed straight into the timing
 * engine, so a negative travel time became a leave-by AFTER arriving at the
 * airport. Validate at the boundary rather than defending everywhere.
 */
function isUsableTrip(t: unknown): t is SavedTrip {
  if (!t || typeof t !== 'object') return false;
  const trip = t as SavedTrip;
  if (typeof trip.id !== 'string' || typeof trip.departsAt !== 'string') return false;
  if (Number.isNaN(new Date(trip.departsAt).getTime())) return false;
  if (Number.isNaN(new Date(trip.leaveBy).getTime())) return false;
  if (!trip.input || typeof trip.input !== 'object') return false;

  // Any duration-shaped field must be a sane, non-negative number of minutes.
  const minutes = [
    (trip.input as { travelMinutes?: unknown }).travelMinutes,
    (trip.input as { transportInfo?: { estimatedTravelTime?: unknown } })
      .transportInfo?.estimatedTravelTime,
  ];
  for (const m of minutes) {
    if (m === undefined) continue;
    if (typeof m !== 'number' || !Number.isFinite(m) || m < 0 || m > 24 * 60) return false;
  }

  // Trips saved before the nudge feature shipped simply lack the field.
  const nudge = (trip as { nudgeMinutes?: unknown }).nudgeMinutes;
  if (nudge !== undefined) {
    if (typeof nudge !== 'number' || !Number.isFinite(nudge) || Math.abs(nudge) > 10) return false;
  }
  return true;
}

export function loadTrips(): SavedTrip[] {
  const trips = safeRead<SavedTrip[]>(TRIPS_KEY, []);
  if (!Array.isArray(trips)) return [];
  return trips
    .filter(isUsableTrip)
    .map((t) => ({ ...t, nudgeMinutes: t.nudgeMinutes ?? 0 }))
    .sort((a, b) => new Date(a.departsAt).getTime() - new Date(b.departsAt).getTime());
}

export function saveTrip(trip: Omit<SavedTrip, 'id' | 'createdAt'>): SavedTrip | null {
  const trips = loadTrips();
  const record: SavedTrip = {
    ...trip,
    id: makeId(),
    createdAt: new Date().toISOString(),
  };
  const next = [...trips, record];
  return safeWrite(TRIPS_KEY, next) ? record : null;
}

export function deleteTrip(id: string): void {
  safeWrite(
    TRIPS_KEY,
    loadTrips().filter((t) => t.id !== id),
  );
}

/** Trips whose departure has already passed. */
export function partitionTrips(trips: SavedTrip[], now: Date = new Date()) {
  const upcoming: SavedTrip[] = [];
  const past: SavedTrip[] = [];
  for (const t of trips) {
    (new Date(t.departsAt).getTime() >= now.getTime() ? upcoming : past).push(t);
  }
  return { upcoming, past: past.reverse() };
}

// --- Preferences ------------------------------------------------------------

export function loadPreferences(): Preferences {
  return { ...DEFAULT_PREFERENCES, ...safeRead<Partial<Preferences>>(PREFS_KEY, {}) };
}

export function savePreferences(prefs: Partial<Preferences>): void {
  safeWrite(PREFS_KEY, { ...loadPreferences(), ...prefs });
}

/**
 * Whether a returning traveller already told us they know this airport.
 *
 * Only elevates familiarity above the untouched default — an explicit choice
 * made on the form this session always wins over a remembered one, so
 * changing your mind about an airport is never overridden by a stale memory.
 */
export function familiarityForKnownAirport(
  current: AirportFamiliarity,
  iata: string | undefined,
  knownAirports: string[],
): AirportFamiliarity {
  if (!iata || current !== DEFAULT_TRIP_DETAILS.airportFamiliarity) return current;
  return knownAirports.includes(iata) ? 'frequent' : current;
}

/**
 * Fold a trip saved by the old two-mode build onto the current form state.
 *
 * The app used to offer separate Quick and Detailed modes with different
 * input shapes; that toggle is gone, but a trip saved under Quick mode still
 * carries a `QuickInput` — only when, where, travel time, transport, and a
 * bag/international flag. Everything else in `DetailedInput` (bags count,
 * security passes, kids, accessibility) has no counterpart in the old shape,
 * so it is left exactly as it already stands in `current` rather than being
 * reset to a bare default — a returning traveller's remembered preferences
 * should survive reopening an old trip.
 */
export function mergeQuickTripIntoDetailed(
  current: DetailedInput,
  quick: QuickInput,
): DetailedInput {
  return {
    ...current,
    flightInfo: {
      ...current.flightInfo,
      departureDate: quick.departureDate,
      departureTime: quick.departureTime,
      originAirportIata: quick.originAirportIata ?? current.flightInfo.originAirportIata,
    },
    transportInfo: {
      ...current.transportInfo,
      method: quick.transportMethod ?? current.transportInfo.method,
      estimatedTravelTime: quick.travelMinutes ?? current.transportInfo.estimatedTravelTime,
    },
    tripDetails: {
      ...current.tripDetails,
      isInternational: quick.isInternational ?? current.tripDetails.isInternational,
      // bagType/numberOfBags are derived from the single hasCheckedBags flag
      // Quick mode asked, the same way the current form derives them from
      // its own bag counts.
      bagType: quick.hasCheckedBags ? 'checked' : current.tripDetails.bagType,
      numberOfBags: quick.hasCheckedBags ? Math.max(1, current.tripDetails.numberOfBags) : 0,
    },
  };
}

/**
 * Grow the known-airports list when a traveller marks one "frequent".
 *
 * One-directional by design: picking "first time" for an airport you once
 * knew well doesn't erase it, because that single trip (a layover, someone
 * else booking) says nothing about whether you still know your home airport.
 */
export function rememberKnownAirport(
  knownAirports: string[],
  iata: string | undefined,
  familiarity: AirportFamiliarity,
): string[] {
  if (!iata || familiarity !== 'frequent' || knownAirports.includes(iata)) return knownAirports;
  return [...knownAirports, iata];
}

// --- utils ------------------------------------------------------------------

function makeId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
