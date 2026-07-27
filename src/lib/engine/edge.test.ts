/**
 * Adversarial edge cases.
 *
 * The dangerous failure for this product is not a crash — it is a plausible
 * but wrong time. Someone reads it, believes it, and misses a flight. These
 * tests exist to hunt for exactly that.
 */

import { describe, it, expect } from 'vitest';
import { estimateQuick, estimateDetailed } from './estimate';
import { makeDefaultDetailedInput } from './defaults';
import { AIRPORT_PROFILES } from './airports';
import { AIRLINES } from './airlines';
import { riskProfile } from './risk';
import type { DetailedInput } from './types';

function mk(o: Partial<DetailedInput> = {}): DetailedInput {
  const b = makeDefaultDetailedInput();
  return {
    flightInfo: { ...b.flightInfo, departureDate: '2026-08-14', departureTime: '14:30',
      originAirportIata: 'SFO', flightNumber: 'DL100', ...(o.flightInfo ?? {}) },
    travelPreferences: { ...b.travelPreferences, ...(o.travelPreferences ?? {}) },
    transportInfo: { ...b.transportInfo, ...(o.transportInfo ?? {}) },
    tripDetails: { ...b.tripDetails, ...(o.tripDetails ?? {}) },
  };
}

describe('midnight and date boundaries', () => {
  it('rolls to the previous day for a very early departure', () => {
    const r = estimateDetailed(mk({ flightInfo: { departureTime: '00:05' } as never }));
    expect(r.leaveBy.getDate()).toBe(13);
    expect(r.departsAt.getDate()).toBe(14);
    expect(r.leaveBy.getTime()).toBeLessThan(r.departsAt.getTime());
  });

  it('rolls across a month boundary', () => {
    const r = estimateDetailed(mk({
      flightInfo: { departureDate: '2026-09-01', departureTime: '01:00' } as never,
    }));
    expect(r.leaveBy.getMonth()).toBe(7); // August
    expect(r.leaveBy.getDate()).toBe(31);
  });

  it('rolls across a year boundary', () => {
    const r = estimateDetailed(mk({
      flightInfo: { departureDate: '2027-01-01', departureTime: '00:30' } as never,
    }));
    expect(r.leaveBy.getFullYear()).toBe(2026);
    expect(r.leaveBy.getMonth()).toBe(11);
    expect(r.leaveBy.getDate()).toBe(31);
  });

  it('keeps every step strictly ordered across a midnight roll', () => {
    const r = estimateDetailed(mk({
      flightInfo: { departureTime: '00:30' } as never,
      tripDetails: { bagType: 'checked', travelingWithKids: true, numberOfKids: 2 } as never,
      transportInfo: { method: 'driving', estimatedTravelTime: 60, needsParking: true },
    }));
    for (let i = 1; i < r.steps.length; i++) {
      expect(r.steps[i].at.getTime()).toBeGreaterThan(r.steps[i - 1].at.getTime());
    }
  });
});

describe('daylight saving transitions', () => {
  // US DST 2026: forward Sun 8 Mar, back Sun 1 Nov.
  it('produces a sane plan across the spring-forward morning', () => {
    const r = estimateDetailed(mk({
      flightInfo: { departureDate: '2026-03-08', departureTime: '06:00' } as never,
    }));
    expect(Number.isNaN(r.leaveBy.getTime())).toBe(false);
    expect(r.leaveBy.getTime()).toBeLessThan(r.departsAt.getTime());
    // Wall-clock arithmetic must not silently produce a negative runway.
    expect(r.totalMinutes).toBeGreaterThan(0);
  });

  it('produces a sane plan across the fall-back morning', () => {
    const r = estimateDetailed(mk({
      flightInfo: { departureDate: '2026-11-01', departureTime: '06:00' } as never,
    }));
    expect(Number.isNaN(r.leaveBy.getTime())).toBe(false);
    expect(r.totalMinutes).toBeGreaterThan(0);
  });
});

describe('hostile and contradictory inputs', () => {
  it('never returns a leave-by after departure, for any airport or airline', () => {
    for (const p of AIRPORT_PROFILES) {
      for (const a of AIRLINES) {
        const r = estimateDetailed(mk({
          flightInfo: { originAirportIata: p.iata, flightNumber: `${a.code}100` } as never,
          tripDetails: { bagType: 'checked', isInternational: true } as never,
          transportInfo: { method: 'driving', estimatedTravelTime: 240, needsParking: true },
        }));
        expect(r.leaveBy.getTime(), `${p.iata}/${a.code}`).toBeLessThan(r.departsAt.getTime());
        expect(r.totalMinutes, `${p.iata}/${a.code}`).toBeGreaterThan(0);
      }
    }
  });

  it('ignores a bag count when the traveller is not checking bags', () => {
    const a = estimateDetailed(mk({ tripDetails: { bagType: 'carry_on_only', numberOfBags: 1 } as never }));
    const b = estimateDetailed(mk({ tripDetails: { bagType: 'carry_on_only', numberOfBags: 4 } as never }));
    expect(a.leaveBy.getTime()).toBe(b.leaveBy.getTime());
    expect(a.bagDropDeadline).toBeNull();
  });

  it('ignores kid settings when not travelling with kids', () => {
    const a = estimateDetailed(mk({ tripDetails: { travelingWithKids: false, numberOfKids: 0 } as never }));
    const b = estimateDetailed(mk({
      tripDetails: {
        travelingWithKids: false, numberOfKids: 3, kidsAges: 'infant', hasStroller: true,
        lapInfant: true,
      } as never,
    }));
    // Stroller is independent of travellingWithKids, so only compare the kid legs.
    // lapInfant lives inside the kids-prep block and needs travelingWithKids +
    // numberOfKids > 0 to do anything, same as kidsAges.
    expect(a.steps.some((s) => s.id === 'kids_prep')).toBe(false);
    expect(b.steps.some((s) => s.id === 'kids_prep')).toBe(false);
  });

  it('car seat adds security time independent of travelling with kids', () => {
    const a = estimateDetailed(mk({ tripDetails: { hasCarSeat: false } as never }));
    const b = estimateDetailed(mk({
      tripDetails: { travelingWithKids: false, numberOfKids: 0, hasCarSeat: true } as never,
    }));
    expect(b.leaveBy.getTime()).toBeLessThan(a.leaveBy.getTime());
  });

  it('survives absurd travel times without producing nonsense', () => {
    for (const minutes of [0, 1, 600, 1440]) {
      const r = estimateDetailed(mk({
        transportInfo: { method: 'driving', estimatedTravelTime: minutes, needsParking: false },
      }));
      expect(Number.isNaN(r.leaveBy.getTime()), `${minutes}`).toBe(false);
      expect(r.leaveBy.getTime(), `${minutes}`).toBeLessThan(r.departsAt.getTime());
    }
  });

  it('never emits a step with a negative or NaN duration', () => {
    for (const style of ['adventurous', 'ultra_conservative'] as const) {
      for (const bagType of ['personal_item_only', 'checked'] as const) {
        const r = estimateDetailed(mk({
          travelPreferences: { hasPreCheck: true, hasGlobalEntry: true, hasClearPass: true },
          tripDetails: { travelStyle: style, bagType } as never,
        }));
        for (const s of r.steps) {
          expect(Number.isFinite(s.duration), `${style}/${bagType}/${s.id}`).toBe(true);
          expect(s.duration, `${style}/${bagType}/${s.id}`).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it('handles an invalid date without throwing or lying', () => {
    for (const [d, t] of [['', ''], ['2026-13-45', '99:99'], ['abc', 'def']] as const) {
      const r = estimateDetailed(mk({ flightInfo: { departureDate: d, departureTime: t } as never }));
      expect(r.steps).toEqual([]);
      expect(r.totalMinutes).toBe(0);
    }
  });
});

/**
 * These three invariants were all violated by shipped code. Each one produced
 * a plausible, confident, wrong answer rather than an error — the failure mode
 * that actually makes someone miss a flight.
 */
describe('safety invariants', () => {
  it('never plans arrival at the gate after the gate has closed', () => {
    for (const p of AIRPORT_PROFILES) {
      for (const a of AIRLINES) {
        for (const isInternational of [false, true]) {
          const r = estimateDetailed(mk({
            flightInfo: { originAirportIata: p.iata, flightNumber: `${a.code}100` } as never,
            tripDetails: { isInternational, bagType: 'checked' } as never,
          }));
          const gate = r.steps.find((s) => s.id === 'gate')!;
          const atGate = gate.at.getTime() + gate.duration * 60000;
          expect(atGate, `${p.iata}/${a.code}/intl=${isInternational}`)
            .toBeLessThanOrEqual(r.gateCloseAt.getTime());
        }
      }
    }
  });

  it('reports lower risk for more cautious travel styles, never higher', () => {
    const styles = ['adventurous', 'balanced', 'conservative', 'ultra_conservative'] as const;
    // Durations are rounded to whole minutes, so adjacent styles can differ by
    // a hair in the noise. The defect this guards against was a 3x INVERSION,
    // not a rounding wobble — allow half a percentage point.
    const EPS = 0.005;
    for (const iata of ['LAX', 'ATL', 'SEA', 'MIA', 'SFO', 'PDX', 'JFK', 'DEN']) {
      let previous = Infinity;
      for (const travelStyle of styles) {
        const r = riskProfile(estimateDetailed(mk({
          flightInfo: { originAirportIata: iata } as never,
          tripDetails: { travelStyle } as never,
        })));
        expect(r.recommended.risk, `${iata}/${travelStyle}`).toBeLessThanOrEqual(previous + EPS);
        previous = r.recommended.risk;
      }
    }
  });

  it('leaves the most cautious style far safer than the least', () => {
    // The end-to-end direction must be unambiguous, whatever the rounding.
    for (const iata of ['LAX', 'ATL', 'SEA', 'JFK']) {
      const loose = riskProfile(estimateDetailed(mk({
        flightInfo: { originAirportIata: iata } as never,
        tripDetails: { travelStyle: 'adventurous' } as never,
      }))).recommended.risk;
      const tight = riskProfile(estimateDetailed(mk({
        flightInfo: { originAirportIata: iata } as never,
        tripDetails: { travelStyle: 'ultra_conservative' } as never,
      }))).recommended.risk;
      expect(tight, iata).toBeLessThan(loose);
    }
  });

  it('never offers a "leave later" option that lands past a hard deadline', () => {
    const cases: DetailedInput[] = [
      mk({ flightInfo: { originAirportIata: 'LAX', flightNumber: 'AA100' } as never,
           tripDetails: { bagType: 'checked', airportFamiliarity: 'first_time' } as never,
           transportInfo: { method: 'driving', estimatedTravelTime: 60, needsParking: false } }),
      mk({ flightInfo: { originAirportIata: 'ATL' } as never,
           tripDetails: { travelingWithKids: true, numberOfKids: 2, hasStroller: true,
                          travelStyle: 'ultra_conservative' } as never }),
      mk({ flightInfo: { originAirportIata: 'JFK', flightNumber: 'AA100' } as never,
           tripDetails: { bagType: 'checked', isInternational: true,
                          travelStyle: 'conservative' } as never }),
      mk({ flightInfo: { originAirportIata: 'DEN', flightNumber: 'DL100' } as never,
           tripDetails: { isInternational: true } as never }),
    ];

    for (const input of cases) {
      const r = estimateDetailed(input);
      const rp = riskProfile(r);
      const shiftLater = r.leaveBy.getTime() - rp.tighter.leaveBy.getTime();
      const gate = r.steps.find((s) => s.id === 'gate')!;
      const atGate = gate.at.getTime() + gate.duration * 60000 + shiftLater;

      const label = `${input.flightInfo.originAirportIata}/${input.flightInfo.flightNumber}`;
      expect(atGate, `${label} at gate`).toBeLessThanOrEqual(r.gateCloseAt.getTime());

      // And the bag must still be accepted — check when the counter is
      // actually reached, not when the traveller leaves home.
      const bags = r.steps.find((s) => s.id === 'bags');
      if (r.bagDropDeadline && bags) {
        const bagDone = bags.at.getTime() + bags.duration * 60000 + shiftLater;
        expect(bagDone, `${label} bag drop`).toBeLessThanOrEqual(r.bagDropDeadline.getTime());
      }
    }
  });
});

describe('hostile restored state', () => {
  it('never emits a backwards leg from a corrupt travel time', () => {
    for (const bad of [-60, -1, Number.NaN]) {
      const r = estimateDetailed(mk({
        transportInfo: { method: 'driving', estimatedTravelTime: bad as number, needsParking: false },
      }));
      for (const s of r.steps) {
        expect(s.duration, `${bad}/${s.id}`).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(s.duration), `${bad}/${s.id}`).toBe(true);
      }
      // And the plan still runs forwards.
      for (let i = 1; i < r.steps.length; i++) {
        expect(r.steps[i].at.getTime()).toBeGreaterThanOrEqual(r.steps[i - 1].at.getTime());
      }
      expect(r.leaveBy.getTime()).toBeLessThanOrEqual(r.departsAt.getTime());
    }
  });

  it('keeps the visible steps adding up to the headline figure', () => {
    // The column must reconcile by eye: walked legs + gate wait + boarding
    // should equal door-to-departure.
    const cases = [
      mk(),
      mk({ tripDetails: { bagType: 'checked', travelingWithKids: true, numberOfKids: 2 } as never }),
      mk({ flightInfo: { flightNumber: 'AA100' } as never,
           tripDetails: { bagType: 'checked', isInternational: true } as never }),
      mk({ transportInfo: { method: 'driving', estimatedTravelTime: 90, needsParking: true } }),
    ];
    for (const input of cases) {
      const r = estimateDetailed(input);
      const walked = r.steps.reduce((a, s) => a + s.duration, 0);
      const last = r.steps[r.steps.length - 1];
      const atGate = last.at.getTime() + last.duration * 60000;
      const gateWait = Math.max(0, Math.round((r.boardingAt.getTime() - atGate) / 60000));
      const boarding = Math.max(
        0, Math.round((r.departsAt.getTime() - r.boardingAt.getTime()) / 60000),
      );
      expect(walked + gateWait + boarding, input.flightInfo.flightNumber ?? 'base')
        .toBe(r.totalMinutes);
    }
  });
});

describe('risk model robustness', () => {
  it('produces finite, bounded probabilities for every airport', () => {
    for (const p of AIRPORT_PROFILES) {
      const r = riskProfile(estimateQuick({
        departureDate: '2026-08-14', departureTime: '14:30',
        bufferLevel: 3, originAirportIata: p.iata,
      }));
      for (const o of [r.tighter, r.recommended, r.safer]) {
        expect(Number.isFinite(o.risk), `${p.iata}/${o.label}`).toBe(true);
        expect(o.risk, `${p.iata}/${o.label}`).toBeGreaterThan(0);
        expect(o.risk, `${p.iata}/${o.label}`).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it('keeps risk monotonic in leave time at every airport', () => {
    for (const p of AIRPORT_PROFILES) {
      const r = riskProfile(estimateQuick({
        departureDate: '2026-08-14', departureTime: '14:30',
        bufferLevel: 3, originAirportIata: p.iata,
      }));
      expect(r.tighter.risk, p.iata).toBeGreaterThanOrEqual(r.recommended.risk);
      expect(r.recommended.risk, p.iata).toBeGreaterThanOrEqual(r.safer.risk);
    }
  });

  it('does not blow up on a degenerate plan', () => {
    const r = riskProfile(estimateQuick({ departureDate: '', departureTime: '', bufferLevel: 3 }));
    for (const o of [r.tighter, r.recommended, r.safer]) {
      expect(Number.isFinite(o.risk)).toBe(true);
    }
  });
});
