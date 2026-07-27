import { describe, it, expect } from 'vitest';
import { estimateQuick, parseDepartureDateTime } from './estimate';

/**
 * Daylight saving.
 *
 * Everything downstream of parseDepartureDateTime works on epoch milliseconds,
 * so a plan that spans a clock change should still produce the right WALL
 * CLOCK leave-by — the traveller reads a clock, not a timestamp. These tests
 * pin that, and pin what happens for a departure time that does not exist.
 *
 * US spring forward 2027: 02:00 -> 03:00 on Sunday 14 March.
 * US fall back 2027:      02:00 -> 01:00 on Sunday 7 November.
 */
const plan = (date: string, time: string) =>
  estimateQuick({ departureDate: date, departureTime: time, bufferLevel: 3, originAirportIata: 'SEA' });

describe('daylight saving', () => {
  it('gives a correct wall-clock leave-by across spring forward', () => {
    // Departure after the jump; the leave-by falls before it.
    const r = plan('2027-03-14', '06:00');
    expect(Number.isNaN(r.leaveBy.getTime())).toBe(false);
    // Whatever the offset does, the gap in real elapsed time must equal the
    // plan length — this is the property that breaks if anything does naive
    // wall-clock subtraction.
    const elapsed = (r.departsAt.getTime() - r.leaveBy.getTime()) / 60000;
    expect(elapsed).toBe(r.totalMinutes);
  });

  it('gives a correct wall-clock leave-by across fall back', () => {
    const r = plan('2027-11-07', '03:00');
    const elapsed = (r.departsAt.getTime() - r.leaveBy.getTime()) / 60000;
    expect(elapsed).toBe(r.totalMinutes);
  });

  it('rejects a departure time that does not exist on the clock', () => {
    // 02:30 never happens on spring-forward morning. JS rolls it silently to
    // 03:30, which would produce a confident plan for a flight an hour later
    // than the traveller typed. The round-trip check catches it.
    const d = parseDepartureDateTime('2027-03-14', '02:30');
    expect(Number.isNaN(d.getTime())).toBe(true);
  });

  it('accepts the ambiguous hour on fall-back morning', () => {
    // 01:30 happens TWICE. Either instant is a defensible reading and both are
    // an hour apart at worst; refusing the flight outright would be worse than
    // picking one, so this must parse rather than error.
    const d = parseDepartureDateTime('2027-11-07', '01:30');
    expect(Number.isNaN(d.getTime())).toBe(false);
    expect(d.getHours()).toBe(1);
    expect(d.getMinutes()).toBe(30);
  });
});
