import { isPeakHour, securityHourFor } from './peak';

/**
 * Estimating the drive to the airport, without a maps API.
 *
 * "How many minutes to the airport?" is the largest single term in the whole
 * calculation and the only one we hand back to the traveller to guess. People
 * answer it with the time it took once, on a good day, which is exactly the
 * optimistic-anchor problem the rest of this engine exists to correct.
 *
 * A routing API would answer it properly and costs money, a key and a server —
 * none of which this product has, and the last of which would break the promise
 * that nothing leaves the device. So this estimates from geometry instead:
 * great-circle distance to the airport, corrected for the fact that roads are
 * not straight, divided by a speed that varies with how far you are going.
 *
 * ## The numbers
 *
 * CIRCUITY 1.30 — road distance over straight-line distance. Reported values
 * for urban road networks cluster around 1.2-1.4; 1.3 is the usual midpoint and
 * the conservative choice here, since underestimating distance costs a flight.
 *
 * SPEED is deliberately piecewise, not a single average. An airport journey is
 * two different journeys: a slow start through streets and lights, then an
 * arterial or motorway run. A flat average badly underestimates a 5 km hop and
 * badly overestimates a 60 km one — and those errors point in opposite
 * directions, so no single figure fixes both.
 *
 *   first 8 km   25 km/h   surface streets, signals, the ramp
 *   beyond that  70 km/h   arterial and motorway
 *
 * PEAK adds 25%. Departure time already tells us whether the drive lands in a
 * rush window, so this costs the traveller no extra question. It is applied to
 * the whole journey because congestion delays both legs.
 *
 * ## What this is not
 *
 * It is not a route. It cannot see a bridge, a toll plaza, a closed motorway or
 * the fact that the only road in crosses a river eight kilometres upstream. It
 * is offered as a starting number the traveller can correct, never silently
 * substituted for one they have already given, and it says on screen that it is
 * an estimate from distance.
 */

const CIRCUITY = 1.3;
const URBAN_KM = 8;
const URBAN_KMH = 25;
const OPEN_KMH = 70;
const PEAK_MULTIPLIER = 1.25;

/** Great-circle distance in kilometres. */
export function haversineKm(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface JourneyEstimate {
  minutes: number;
  km: number;
  /** True when a rush-hour surcharge was applied, so the UI can say why. */
  peak: boolean;
}

/**
 * Minutes from a coordinate to an airport, rounded to the nearest 5 so the
 * number never implies precision the method does not have.
 */
export function estimateTravelMinutes(
  from: { lat: number; lon: number },
  airport: { lat: number; lon: number },
  departsAt?: Date,
): JourneyEstimate | null {
  if (
    !Number.isFinite(from.lat) || !Number.isFinite(from.lon) ||
    !Number.isFinite(airport.lat) || !Number.isFinite(airport.lon)
  ) {
    return null;
  }

  const straight = haversineKm(from, airport);
  if (!Number.isFinite(straight)) return null;

  const road = straight * CIRCUITY;

  const urban = Math.min(road, URBAN_KM);
  const open = Math.max(0, road - URBAN_KM);
  let minutes = (urban / URBAN_KMH + open / OPEN_KMH) * 60;

  const hour = departsAt ? securityHourFor(departsAt) : null;
  const peak = hour !== null && isPeakHour(hour);
  if (peak) minutes *= PEAK_MULTIPLIER;

  /*
   * A floor, not because the maths says so but because no airport journey takes
   * four minutes door to kerb — there is a car to reach, a car park to leave and
   * a terminal to find even when you live beside the runway.
   */
  const rounded = Math.max(10, Math.round(minutes / 5) * 5);

  return { minutes: rounded, km: Math.round(road), peak };
}
