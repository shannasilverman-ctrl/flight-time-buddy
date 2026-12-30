import { describe, it, expect } from 'vitest';
import {
  zonedWallClockToInstant, isValidZone, zonesAgree, clockInZone, deviceZone,
} from './zones';

/** What wall clock does this instant show in a zone? */
const reads = (d: Date, tz: string) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(d);

describe('zonedWallClockToInstant', () => {
  it('round-trips: the instant reads back as the wall clock it was built from', () => {
    // The property that matters. If this holds for every zone, the engine can
    // trust "09:00 at JFK" to mean 09:00 at JFK.
    for (const tz of [
      'America/New_York', 'America/Los_Angeles', 'Europe/London', 'Asia/Tokyo',
      'Australia/Sydney', 'Asia/Kolkata', 'Pacific/Auckland', 'America/Sao_Paulo',
    ]) {
      const d = zonedWallClockToInstant(2026, 8, 14, 9, 0, tz);
      expect(reads(d, tz), tz).toBe('14/08/2026, 09:00');
    }
  });

  it('gives DIFFERENT instants for the same clock in different zones', () => {
    // The bug in one line: every airport used to resolve to the same instant.
    const jfk = zonedWallClockToInstant(2026, 8, 14, 9, 0, 'America/New_York');
    const lax = zonedWallClockToInstant(2026, 8, 14, 9, 0, 'America/Los_Angeles');
    const lhr = zonedWallClockToInstant(2026, 8, 14, 9, 0, 'Europe/London');
    expect(lax.getTime() - jfk.getTime()).toBe(3 * 3600_000);
    expect(jfk.getTime() - lhr.getTime()).toBe(5 * 3600_000);
  });

  it('handles a half-hour zone', () => {
    const kol = zonedWallClockToInstant(2026, 8, 14, 9, 0, 'Asia/Kolkata');
    expect(reads(kol, 'Asia/Kolkata')).toBe('14/08/2026, 09:00');
  });

  it('is correct on both sides of a DST transition', () => {
    // US spring forward 2027: 02:00 -> 03:00 on 14 March.
    const before = zonedWallClockToInstant(2027, 3, 13, 12, 0, 'America/New_York');
    const after = zonedWallClockToInstant(2027, 3, 15, 12, 0, 'America/New_York');
    expect(reads(before, 'America/New_York')).toBe('13/03/2027, 12:00');
    expect(reads(after, 'America/New_York')).toBe('15/03/2027, 12:00');
    // Noon to noon across the change is 47 hours, not 48 — the day lost an hour.
    expect((after.getTime() - before.getTime()) / 3600_000).toBe(47);
  });

  it('is correct across a southern-hemisphere transition too', () => {
    const a = zonedWallClockToInstant(2026, 10, 3, 12, 0, 'Australia/Sydney');
    const b = zonedWallClockToInstant(2026, 10, 5, 12, 0, 'Australia/Sydney');
    expect(reads(a, 'Australia/Sydney')).toBe('03/10/2026, 12:00');
    expect(reads(b, 'Australia/Sydney')).toBe('05/10/2026, 12:00');
  });
});

describe('isValidZone', () => {
  it('accepts real zones and rejects junk', () => {
    expect(isValidZone('America/New_York')).toBe(true);
    expect(isValidZone('Not/AZone')).toBe(false);
    expect(isValidZone(undefined)).toBe(false);
    expect(isValidZone('')).toBe(false);
  });
});

describe('zonesAgree', () => {
  /*
   * Pinned instants, because this block used to read the clock.
   *
   * The "same clock" case paired America/Los_Angeles with America/Vancouver
   * and let `at` default to `new Date()`. It passed when it was written, in
   * July, when both zones sat at UTC-7 — and started failing at the November
   * fallback, because tzdata 2026e puts British Columbia on permanent daylight
   * time. Vancouver now holds UTC-7 all year while Los Angeles returns to
   * UTC-8, so the pair agrees for roughly half the year and which half decided
   * whether the suite passed.
   *
   * README.md's porting notes name this exact shape as a defect already fixed
   * once in this project: seeding a date calculation with `new Date()` makes
   * the result depend on when it ran. A test is not exempt from that.
   *
   * Tijuana replaces Vancouver because it has followed US DST rules since
   * 2010, so it tracks Los Angeles in both directions and the assertion does
   * not turn on which tzdata vintage the runner happens to ship.
   */
  const WINTER = new Date('2026-12-30T18:00:00Z');
  const SUMMER = new Date('2026-07-15T18:00:00Z');

  it('is true for different names that show the same clock', () => {
    // Telling a Los Angeles traveller that times are "in America/Tijuana"
    // would be noise — the clock is identical, on both sides of a transition.
    expect(zonesAgree('America/Los_Angeles', 'America/Tijuana', WINTER)).toBe(true);
    expect(zonesAgree('America/Los_Angeles', 'America/Tijuana', SUMMER)).toBe(true);
  });

  it('is false when the clock genuinely differs', () => {
    expect(zonesAgree('America/Los_Angeles', 'America/New_York', WINTER)).toBe(false);
    expect(zonesAgree('America/Los_Angeles', 'America/New_York', SUMMER)).toBe(false);
  });
});

describe('clockInZone', () => {
  it('renders an instant as the local clock of a chosen zone', () => {
    const d = zonedWallClockToInstant(2026, 8, 14, 9, 0, 'America/New_York');
    expect(clockInZone(d, 'America/New_York')).toBe('9:00 AM');
    expect(clockInZone(d, 'America/Los_Angeles')).toBe('6:00 AM');
  });

  it('survives an invalid date', () => {
    expect(clockInZone(new Date(NaN), 'UTC')).toBe('');
  });
});

describe('deviceZone', () => {
  it('returns something usable', () => {
    expect(isValidZone(deviceZone())).toBe(true);
  });
});
