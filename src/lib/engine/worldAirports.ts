/**
 * The long tail of airports.
 *
 * We hand-tune security and walk times for 35 airports. Competitors list
 * 500+, and "we don't know your airport" is a losing answer for everyone
 * flying from anywhere else.
 *
 * This adds 3,271 scheduled-service airports with IATA codes, from
 * OurAirports (https://ourairports.com/data/), which releases everything to
 * the **public domain** — deliberately not OpenFlights, whose ODbL
 * share-alike would encumber this codebase.
 *
 * ## Honesty is the whole design
 *
 * A tuned airport gets its measured numbers. An untuned one gets defaults
 * derived from its size class, and the UI says so. Presenting a generic
 * guess as though it were tuned would be exactly the false-precision problem
 * the risk model was built to avoid.
 *
 * Loaded on demand (98 KB gzipped) so it never delays first paint, and
 * precached by the service worker so it survives offline.
 */

import type { AirportProfile } from './airports';

interface WorldAirportRow {
  i: string;  // IATA
  n: string;  // name
  c: string;  // city
  y: string;  // ISO country
  t: 'L' | 'M'; // large | medium
  la: number;
  lo: number;
  /** IANA zone. Absent for the ~3% the source has none for — never guessed. */
  z?: string;
}

/**
 * Defaults by size class.
 *
 * Large hubs mean longer security queues and much longer walks — a concourse
 * train is common. Medium airports are quicker on both. These lean late, as
 * the tuned profiles do: being early costs inconvenience, being late costs
 * the flight.
 */
const CLASS_DEFAULTS = {
  L: { securityBufferMin: 30, walkToGateMin: 18, intlExtraMin: 25 },
  M: { securityBufferMin: 20, walkToGateMin: 10, intlExtraMin: 20 },
} as const;

let cache: WorldAirportRow[] | null = null;
let inflight: Promise<WorldAirportRow[]> | null = null;

/**
 * Whether the dataset failed to load, as distinct from loading and being
 * empty.
 *
 * The catch below sets cache = [] so the app keeps working on the tuned 35.
 * But an empty cache is then indistinguishable from a successful load, and the
 * picker was telling people "No airport matches BOI" when the truth was "we
 * could not download the airport list". Boise exists; we just did not have it.
 * Saying so is the difference between a limitation and a lie.
 */
let loadFailed = false;

/** Fetch once, keep in memory. Safe to call repeatedly. */
export function loadWorldAirports(): Promise<WorldAirportRow[]> {
  if (cache) return Promise.resolve(cache);
  if (inflight) return inflight;

  inflight = fetch('/airports-world.json')
    /*
      A non-ok response is a FAILURE to load, not a list containing no
      airports. Returning [] here without flagging it produced exactly the
      misleading "no airport matches BOI" the flag exists to prevent — the
      offline branch was fixed and this one, one line away, was not.
    */
    .then((r) => {
      if (!r.ok) {
        loadFailed = true;
        return [];
      }
      return r.json();
    })
    .then((rows: WorldAirportRow[]) => {
      cache = Array.isArray(rows) ? rows : [];
      return cache;
    })
    .catch(() => {
      // Offline before the asset was cached — the tuned 35 still work.
      loadFailed = true;
      cache = [];
      return cache;
    })
    .finally(() => {
      inflight = null;
    });

  return inflight;
}

/**
 * Latitude and longitude for an airport, when we have them.
 *
 * The dataset has carried these all along; toProfile simply dropped them
 * because nothing needed them until the drive could be estimated from distance.
 * Returns null rather than a guess — a wrong coordinate would produce a
 * confident, wrong travel time, which is worse than asking.
 */
export function airportCoords(iata?: string | null): { lat: number; lon: number } | null {
  if (!iata || !cache) return null;
  const code = iata.trim().toUpperCase();
  const row = cache.find((r) => r.i === code);
  if (!row || !Number.isFinite(row.la) || !Number.isFinite(row.lo)) return null;
  return { lat: row.la, lon: row.lo };
}

/** True once the dataset is in memory. */
export function worldAirportsReady(): boolean {
  return cache !== null;
}

/**
 * True when the full list could not be fetched, so search is running on the
 * tuned 35 alone. Lets the UI explain a miss instead of denying the airport.
 */
export function worldAirportsUnavailable(): boolean {
  return loadFailed;
}

/** Testing seam — the module holds process-wide state. */
export function __resetWorldAirports(): void {
  cache = null;
  inflight = null;
  loadFailed = false;
}

function toProfile(row: WorldAirportRow): AirportProfile {
  return {
    iata: row.i,
    name: row.n,
    city: row.c || row.n,
    country: row.y,
    timeZone: row.z,
    ...CLASS_DEFAULTS[row.t],
    busy: row.t === 'L',
    notes: undefined,
  };
}

/** Look up an untuned airport by IATA. Returns null before the data loads. */
export function getWorldAirport(iata?: string | null): AirportProfile | null {
  if (!iata || !cache) return null;
  const code = iata.trim().toUpperCase();
  const row = cache.find((r) => r.i === code);
  return row ? toProfile(row) : null;
}

/**
 * Search the long tail.
 *
 * Large airports outrank medium ones at equal match quality — someone typing
 * "PAR" almost certainly wants Charles de Gaulle, not a regional strip.
 */
export function searchWorldAirports(query: string, limit = 6): AirportProfile[] {
  if (!cache) return [];
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const scored: { row: WorldAirportRow; score: number }[] = [];
  for (const row of cache) {
    const iata = row.i.toLowerCase();
    const city = row.c.toLowerCase();
    const name = row.n.toLowerCase();

    let score = -1;
    if (iata === q) score = 0;
    else if (iata.startsWith(q)) score = 1;
    else if (city.startsWith(q)) score = 2;
    else if (name.startsWith(q)) score = 3;
    else if (city.includes(q)) score = 4;
    else if (name.includes(q)) score = 5;
    if (score < 0) continue;

    // Size tiebreak, never a match-quality override.
    scored.push({ row, score: score * 2 + (row.t === 'L' ? 0 : 1) });
  }

  scored.sort((a, b) => a.score - b.score || a.row.i.localeCompare(b.row.i));
  return scored.slice(0, limit).map((s) => toProfile(s.row));
}
