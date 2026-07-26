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
}

/** Remembered answers so a returning traveller re-enters as little as possible. */
export interface Preferences {
  originAirportIata: string;
  travelMinutes: number;
  bufferLevel: number;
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

export function loadTrips(): SavedTrip[] {
  const trips = safeRead<SavedTrip[]>(TRIPS_KEY, []);
  if (!Array.isArray(trips)) return [];
  return trips
    .filter((t) => t && typeof t.id === 'string' && typeof t.departsAt === 'string')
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
