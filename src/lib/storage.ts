/**
 * Local-first persistence.
 *
 * No account, no server, no third-party service. Trips live in this browser
 * only — which is why the UI says so plainly rather than implying a sync that
 * does not exist.
 */

import type { DetailedInput, QuickInput } from './engine';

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
}

export const DEFAULT_PREFERENCES: Preferences = {
  originAirportIata: '',
  travelMinutes: 30,
  bufferLevel: 3,
  hasPreCheck: false,
  hasGlobalEntry: false,
  hasClearPass: false,
  theme: 'system',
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

// --- utils ------------------------------------------------------------------

function makeId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
