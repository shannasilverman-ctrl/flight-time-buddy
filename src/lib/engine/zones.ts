/**
 * Wall-clock time in a named zone, converted to a real instant.
 *
 * The engine had no timezone concept at all. `new Date(y, m, d, hh, mm)` builds
 * an instant in the DEVICE's zone, so "09:00 at JFK" planned from Seattle meant
 * 09:00 Pacific — a countdown three hours wrong and a calendar reminder that
 * fires at the wrong moment. Verified before this existed: LAX, JFK, LHR and
 * NRT all produced the identical instant.
 *
 * Done with Intl rather than a date library. The whole app is 264 KB and works
 * offline; adding a tz-aware date library to move one number is the wrong
 * trade when the platform already ships the IANA database.
 */

/** Wall-clock fields an instant shows when read in a given zone. */
function partsInZone(instant: number, timeZone: string) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const p: Record<string, number> = {};
  for (const { type, value } of fmt.formatToParts(instant)) {
    if (type !== 'literal') p[type] = Number(value);
  }
  // Intl renders midnight as hour 24 in some engines; normalise it.
  if (p.hour === 24) p.hour = 0;
  return p;
}

/** Zone offset in ms at a given instant: (wall clock read in zone) - (UTC). */
function offsetAt(instant: number, timeZone: string): number {
  const p = partsInZone(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - instant;
}

/**
 * True when the zone string is one this runtime actually understands.
 *
 * A bad zone must never be swallowed: silently falling back to the device zone
 * is precisely the bug being fixed, and it would look correct on the machine
 * that wrote the data.
 */
export function isValidZone(timeZone?: string | null): timeZone is string {
  if (!timeZone) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/**
 * The instant at which the given wall clock occurs in `timeZone`.
 *
 * Two passes. The first guesses by treating the wall clock as UTC and
 * measuring the zone's offset there; the second re-measures at the corrected
 * instant, which is what makes DST boundaries come out right — the offset on
 * one side of a transition is not the offset on the other.
 */
export function zonedWallClockToInstant(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const wall = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let instant = wall - offsetAt(wall, timeZone);
  instant = wall - offsetAt(instant, timeZone);
  return new Date(instant);
}

/** The zone the traveller's own device is in. */
export function deviceZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/**
 * Do two zones show the same wall clock at this instant?
 *
 * Compared by rendered offset, not by name: a traveller in Los_Angeles
 * planning a Vancouver flight is in different NAMED zones that agree on the
 * clock, and telling them "times are shown in America/Vancouver" would be
 * noise. What matters is whether the number on screen differs from the number
 * on their phone.
 */
export function zonesAgree(a: string, b: string, at: Date = new Date()): boolean {
  if (a === b) return true;
  if (!isValidZone(a) || !isValidZone(b)) return false;
  return offsetAt(at.getTime(), a) === offsetAt(at.getTime(), b);
}

/** Short label for a zone, e.g. "EDT" — for saying which clock is on screen. */
export function zoneAbbreviation(timeZone: string, at: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'short',
    }).formatToParts(at);
    return parts.find((p) => p.type === 'timeZoneName')?.value ?? '';
  } catch {
    return '';
  }
}

/** Format an instant as a clock time AS READ IN a specific zone. */
export function clockInZone(instant: Date, timeZone: string): string {
  if (Number.isNaN(instant.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  }).format(instant);
}
