/**
 * Time-of-day pressure on the security queue.
 *
 * This is the best kind of input: one we never have to ask for. The traveller
 * already told us the departure time, and the departure time tells us roughly
 * when they will be standing in the screening line.
 *
 * ## The numbers
 *
 * FlightQueue's 2025 aggregation of TSA checkpoint data:
 *
 *              all airports   20 busiest   peak hours
 *   standard      19.4 min      24.7 min     28.3 min
 *   PreCheck       4.2 min       5.8 min      6.1 min
 *
 * Peak hours are 05:00-07:00 and 16:00-18:00 — the morning business bank and
 * the evening one.
 *
 * So peak costs a standard lane about 28.3/24.7 = 1.15x, and a PreCheck lane
 * only 6.1/5.8 = 1.05x. That asymmetry is the interesting part and worth
 * modelling separately: PreCheck lanes absorb a rush far better than the main
 * checkpoint, because the throughput constraint is divesting laptops and
 * liquids rather than raw staffing.
 *
 * https://flightqueue.com/blog/is-tsa-precheck-worth-it
 *
 * ## Deliberately asymmetric
 *
 * Peak hours are marked up; off-peak hours are NOT marked down. The published
 * averages already blend quiet hours in, so discounting a 2pm departure would
 * be taking the same quiet period out twice. And the cost of being wrong is
 * not symmetric: an over-estimate costs a magazine in the terminal, an
 * under-estimate costs the flight.
 */

import { isValidZone } from './zones';

/** Peak windows, in local clock hours, as half-open intervals. */
const PEAK_WINDOWS: Array<[number, number]> = [
  [5, 7],
  [16, 18],
];

/**
 * How long before departure the traveller is typically at the checkpoint.
 *
 * An approximation, and knowingly so. What actually matters is the clock time
 * at SECURITY, but security duration is itself an input to the layout that
 * decides when they arrive — solving that exactly would need a fixed-point
 * iteration for a term whose own precision is +/- several minutes. Ninety
 * minutes is about where a domestic traveller on a standard plan reaches the
 * line, and the windows are two hours wide, so the approximation only matters
 * for departures within ~30 minutes of a boundary.
 */
const SECURITY_LEAD_MIN = 90;

export function isPeakHour(hour: number): boolean {
  return PEAK_WINDOWS.some(([from, to]) => hour >= from && hour < to);
}

/**
 * The clock hour at which this traveller probably reaches security.
 * Returns null when the departure time is not usable.
 */
export function securityHourFor(departsAt: Date, timeZone?: string): number | null {
  if (Number.isNaN(departsAt.getTime())) return null;
  const at = new Date(departsAt.getTime() - SECURITY_LEAD_MIN * 60000);
  /*
   * The rush hour is the AIRPORT's, not the traveller's.
   *
   * getHours() reads the device clock, so planning a Seattle flight from New
   * York saw hour 16 instead of 13 and applied the evening-rush multiplier to
   * a queue that was not in a rush — leaving five minutes early for no reason.
   * Caught by a regression gate whose browser happened to sit in a different
   * zone, after the main timezone work was already "done".
   */
  if (isValidZone(timeZone)) {
    const h = new Intl.DateTimeFormat('en-US', {
      timeZone, hour: 'numeric', hour12: false,
    }).format(at);
    const n = Number(h);
    return Number.isFinite(n) ? n % 24 : null;
  }
  return at.getHours();
}

/**
 * Multiplier to apply to the airport's baseline security figure.
 *
 * `expedited` covers PreCheck and Global Entry, whose lanes flex far better
 * under load. CLEAR is not counted here: it shortens the document-check queue
 * rather than the screening queue, so it does not change how a rush propagates.
 */
export function peakSecurityMultiplier(
  departsAt: Date,
  expedited: boolean,
  timeZone?: string,
): number {
  const hour = securityHourFor(departsAt, timeZone);
  if (hour === null || !isPeakHour(hour)) return 1;
  return expedited ? 1.05 : 1.15;
}

/** Plain-language reason, shown so the number is never unexplained. */
export function peakNote(
  departsAt: Date,
  expedited: boolean,
  timeZone?: string,
): string | null {
  const hour = securityHourFor(departsAt, timeZone);
  if (hour === null || !isPeakHour(hour)) return null;
  return expedited
    ? 'You hit security during the rush, though a PreCheck lane rides it out better.'
    : 'You hit security during the morning or evening rush, when lines run longest.';
}
