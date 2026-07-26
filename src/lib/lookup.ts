/**
 * Flight number lookup.
 *
 * Type "AA100" and we fill in the origin airport, destination and airline.
 * Origin is the field that selects the airport profile driving the entire
 * estimate, so this measurably improves accuracy as well as saving typing.
 *
 * Uses adsbdb.com: free, no API key, CORS-open, MIT-licensed. Because it needs
 * no secret it can be called straight from the browser — nothing is proxied,
 * so this app's server (there isn't one) never sees your flight number.
 *
 * What it does NOT provide is the scheduled date and time. Those need a paid
 * flight-schedule API, so they stay manual. That is a deliberate trade: the
 * app remains free, keyless and serverless.
 *
 * Lookup is strictly an enhancement. Every field it fills can be typed by
 * hand, and the app is fully usable with no network at all.
 */

import { AIRLINES } from './engine/airlines';

/**
 * IATA → ICAO airline codes.
 *
 * adsbdb keys on ICAO callsigns (AAL100), not the IATA flight numbers printed
 * on tickets (AA100). This covers the carriers a US-focused traveller is
 * realistically flying; anything unmapped falls through to the raw code, which
 * simply misses rather than erroring.
 */
const IATA_TO_ICAO: Record<string, string> = {
  AA: 'AAL', AS: 'ASA', B6: 'JBU', DL: 'DAL', F9: 'FFT', G4: 'AAY',
  HA: 'HAL', NK: 'NKS', UA: 'UAL', WN: 'SWA', SY: 'SCX', MX: 'MXY',
  AC: 'ACA', WS: 'WJA', WG: 'SWG', TS: 'TSC',
  BA: 'BAW', VS: 'VIR', AF: 'AFR', KL: 'KLM', LH: 'DLH', IB: 'IBE',
  AY: 'FIN', SK: 'SAS', LX: 'SWR', OS: 'AUA', SN: 'BEL', TP: 'TAP',
  EI: 'EIN', FR: 'RYR', U2: 'EZY', VY: 'VLG', W6: 'WZZ',
  EK: 'UAE', QR: 'QTR', EY: 'ETD', TK: 'THY', SV: 'SVA',
  SQ: 'SIA', CX: 'CPA', JL: 'JAL', NH: 'ANA', KE: 'KAL', OZ: 'AAR',
  CI: 'CAL', BR: 'EVA', TG: 'THA', MH: 'MAS', QF: 'QFA', NZ: 'ANZ',
  AM: 'AMX', CM: 'CMP', AV: 'AVA', LA: 'LAN', AR: 'ARG', G3: 'GLO',
  ET: 'ETH', SA: 'SAA', MS: 'MSR', AI: 'AIC', '6E': 'IGO',
};

export interface FlightLookupResult {
  originAirportIata: string;
  destinationIata: string | null;
  destinationName: string | null;
  airlineName: string | null;
  /** The normalized flight number we looked up, e.g. "AA100". */
  flightNumber: string;
  /** True when the route crosses a border, inferred from the two countries. */
  likelyInternational: boolean;
}

export type LookupOutcome =
  | { status: 'ok'; result: FlightLookupResult }
  | { status: 'not-found' }
  | { status: 'invalid' }
  | { status: 'offline' }
  | { status: 'error' };

const CACHE_KEY = 'ftb.lookup.v1';

function readCache(): Record<string, FlightLookupResult> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
  } catch {
    return {};
  }
}

function writeCache(map: Record<string, FlightLookupResult>) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(map));
  } catch {
    // A full or unavailable localStorage must never break lookup.
  }
}

/** Split "AA 100" / "aa100" into its airline code and numeric part. */
export function parseFlightNumber(
  input: string,
): { iata: string; digits: string; normalized: string } | null {
  const m = input.trim().toUpperCase().replace(/\s+/g, '').match(/^([A-Z0-9]{2})(\d{1,4})$/);
  if (!m) return null;
  // The code must contain a letter, else "12345" parses as airline "12".
  if (!/[A-Z]/.test(m[1])) return null;
  return { iata: m[1], digits: m[2], normalized: `${m[1]}${m[2]}` };
}

/** True when we recognise the airline well enough to use its real cutoffs. */
export function isKnownAirline(iata: string): boolean {
  return AIRLINES.some((a) => a.code === iata);
}

export async function lookupFlight(
  input: string,
  signal?: AbortSignal,
): Promise<LookupOutcome> {
  const parsed = parseFlightNumber(input);
  if (!parsed) return { status: 'invalid' };

  const cache = readCache();
  const hit = cache[parsed.normalized];
  if (hit) return { status: 'ok', result: hit };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { status: 'offline' };
  }

  const icao = IATA_TO_ICAO[parsed.iata] ?? parsed.iata;

  try {
    const res = await fetch(`https://api.adsbdb.com/v0/callsign/${icao}${parsed.digits}`, {
      signal,
      headers: { Accept: 'application/json' },
    });

    if (res.status === 404) return { status: 'not-found' };
    if (!res.ok) return { status: 'error' };

    const body = await res.json();
    const route = body?.response?.flightroute;
    if (!route?.origin?.iata_code) return { status: 'not-found' };

    const originCountry = route.origin?.country_iso_name;
    const destCountry = route.destination?.country_iso_name;

    const result: FlightLookupResult = {
      originAirportIata: route.origin.iata_code,
      destinationIata: route.destination?.iata_code ?? null,
      destinationName: route.destination?.name ?? null,
      airlineName: route.airline?.name ?? null,
      flightNumber: parsed.normalized,
      likelyInternational: Boolean(
        originCountry && destCountry && originCountry !== destCountry,
      ),
    };

    cache[parsed.normalized] = result;
    writeCache(cache);
    return { status: 'ok', result };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { status: 'error' };
    }
    return { status: 'offline' };
  }
}
