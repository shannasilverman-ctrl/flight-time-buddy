import { describe, it, expect } from 'vitest';
import { estimateQuick, estimateDetailed, makeDefaultDetailedInput } from './index';
import { getAirportProfile } from './airports';

const atAirport = (d: Date, iata: string) =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: getAirportProfile(iata)?.timeZone,
    hour: 'numeric', minute: '2-digit',
  }).format(d);

describe('a departure time is a wall clock AT THE AIRPORT', () => {
  const at9 = (iata: string) =>
    estimateQuick({
      departureDate: '2026-08-14', departureTime: '09:00',
      bufferLevel: 3, originAirportIata: iata,
    });

  it('resolves the same clock to DIFFERENT instants in different zones', () => {
    // The bug, in one assertion. Every airport used to yield the identical
    // instant because the time was read on the device's clock.
    const jfk = at9('JFK').departsAt.getTime();
    const lax = at9('LAX').departsAt.getTime();
    const lhr = at9('LHR').departsAt.getTime();
    expect(lax - jfk).toBe(3 * 3600_000);
    expect(jfk - lhr).toBe(5 * 3600_000);
  });

  it('THE CASE: a traveller planning a 9am JFK flight gets 9am AT JFK', () => {
    // Whatever zone this test machine is in, the departure must read 9:00 AM
    // in New York. Before the fix it read 9:00 AM on the machine's own clock.
    const r = at9('JFK');
    expect(atAirport(r.departsAt, 'JFK')).toBe('9:00 AM');
    // And the whole plan sits before it, on the same clock.
    expect(r.leaveBy.getTime()).toBeLessThan(r.departsAt.getTime());
  });

  it('elapsed time still equals the stated plan length, in every zone', () => {
    /*
     * The internal consistency a timezone bug destroys. JFK and LAX plan
     * lengths legitimately DIFFER — different tuned security and walk times —
     * so comparing them across airports was the wrong assertion; what must
     * hold is that the real elapsed time between leaving and departing equals
     * the minutes the app claims, wherever on the world clock it sits.
     */
    for (const iata of ['JFK', 'LAX', 'LHR', 'SEA']) {
      const r = at9(iata);
      const elapsed = (r.departsAt.getTime() - r.leaveBy.getTime()) / 60000;
      expect(elapsed, iata).toBe(r.totalMinutes);
    }
  });

  it('carries the zone on the result so the UI can label the clock', () => {
    expect(at9('JFK').timeZone).toBe('America/New_York');
    expect(at9('LHR').timeZone).toBe('Europe/London');
  });

  it('falls back to the device clock ONLY when the zone is unknown', () => {
    // No airport at all: nothing to be airport-local about. The result must
    // say it has no zone, so the UI can disclose rather than imply precision.
    const r = estimateQuick({
      departureDate: '2026-08-14', departureTime: '09:00', bufferLevel: 3,
    });
    expect(r.timeZone).toBeUndefined();
    expect(r.departsAt.getHours()).toBe(9); // device-local, as stated
  });

  it('applies to the detailed path too', () => {
    const base = makeDefaultDetailedInput();
    const mk = (iata: string) => estimateDetailed({
      ...base,
      flightInfo: { ...base.flightInfo, departureDate: '2026-08-14', departureTime: '09:00', originAirportIata: iata },
    });
    expect(mk('LAX').departsAt.getTime() - mk('JFK').departsAt.getTime()).toBe(3 * 3600_000);
    expect(atAirport(mk('JFK').departsAt, 'JFK')).toBe('9:00 AM');
  });

  it('is correct across a DST boundary in the airport zone', () => {
    // 2027-03-14 is US spring-forward. A 9am flight that day is still 9am
    // local, even though the day is 23 hours long.
    const r = estimateQuick({
      departureDate: '2027-03-14', departureTime: '09:00', bufferLevel: 3, originAirportIata: 'JFK',
    });
    expect(atAirport(r.departsAt, 'JFK')).toBe('9:00 AM');
  });
});

describe('the security rush is the AIRPORT\'s, not the traveller\'s', () => {
  it('does not apply a rush multiplier because the DEVICE is in a busy hour', () => {
    /*
     * Found by a regression gate whose browser sat in America/New_York while
     * the flight was from Seattle. securityHourFor used getHours(), so it read
     * 16:00 Eastern instead of 13:00 Pacific, triggered the evening-rush
     * markup, and moved the leave-by five minutes earlier for a queue that was
     * not busy. The main timezone work was already "done" at that point.
     */
    const seattleAfternoon = estimateQuick({
      departureDate: '2026-08-14', departureTime: '14:30',
      bufferLevel: 3, originAirportIata: 'SEA',
    });
    // 14:30 SEA means security around 13:00 SEA — off-peak, whatever clock the
    // reader's device happens to be on.
    const security = seattleAfternoon.steps.find((s) => s.id === 'security')!;
    const offPeakSea = 35; // SEA's tuned baseline at buffer 3, unmultiplied
    expect(security.duration).toBe(offPeakSea);
  });

  it('DOES apply it when the airport itself is in the rush', () => {
    const seattleEvening = estimateQuick({
      departureDate: '2026-08-14', departureTime: '18:00',
      bufferLevel: 3, originAirportIata: 'SEA',
    });
    const security = seattleEvening.steps.find((s) => s.id === 'security')!;
    expect(security.duration).toBeGreaterThan(35);
  });
});
