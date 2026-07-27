import { describe, it, expect } from 'vitest';
import { haversineKm, estimateTravelMinutes } from './journey';

// Real coordinates, so the sanity checks are against reality rather than maths.
const SEA = { lat: 47.4502, lon: -122.3088 };   // Seattle-Tacoma
const SEATTLE_DOWNTOWN = { lat: 47.6062, lon: -122.3321 };
const SFO = { lat: 37.6188, lon: -122.3750 };

describe('haversineKm', () => {
  it('matches a known distance', () => {
    // Downtown Seattle to SEA is about 17-18 km straight line.
    expect(haversineKm(SEATTLE_DOWNTOWN, SEA)).toBeGreaterThan(15);
    expect(haversineKm(SEATTLE_DOWNTOWN, SEA)).toBeLessThan(20);
  });

  it('is zero for the same point and symmetric', () => {
    expect(haversineKm(SEA, SEA)).toBeCloseTo(0);
    expect(haversineKm(SEA, SFO)).toBeCloseTo(haversineKm(SFO, SEA), 6);
  });
});

describe('estimateTravelMinutes', () => {
  const at = (h: number) => new Date(2026, 7, 14, h, 0, 0, 0);

  it('produces a plausible city-to-airport figure', () => {
    // Downtown Seattle to SEA is a widely quoted 25-40 min drive.
    const e = estimateTravelMinutes(SEATTLE_DOWNTOWN, SEA, at(12))!;
    expect(e.minutes).toBeGreaterThanOrEqual(25);
    expect(e.minutes).toBeLessThanOrEqual(45);
  });

  it('charges more when the drive lands in the rush', () => {
    const mid = estimateTravelMinutes(SEATTLE_DOWNTOWN, SEA, at(12))!;
    const rush = estimateTravelMinutes(SEATTLE_DOWNTOWN, SEA, at(18))!; // security ~16:30
    expect(rush.minutes).toBeGreaterThan(mid.minutes);
    expect(rush.peak).toBe(true);
    expect(mid.peak).toBe(false);
  });

  it('never returns an implausibly short journey', () => {
    // Standing on the runway still means finding a car and a terminal.
    expect(estimateTravelMinutes(SEA, SEA, at(12))!.minutes).toBeGreaterThanOrEqual(10);
  });

  it('grows with distance but not linearly', () => {
    // The far leg runs at motorway speed, so doubling the distance must cost
    // less than doubling the time — a flat average would get this wrong.
    const near = estimateTravelMinutes({ lat: 47.50, lon: -122.31 }, SEA, at(12))!;
    const far = estimateTravelMinutes({ lat: 47.90, lon: -122.31 }, SEA, at(12))!;
    expect(far.minutes).toBeGreaterThan(near.minutes);
    expect(far.minutes / near.minutes).toBeLessThan(far.km / near.km);
  });

  it('rounds to five minutes so it never implies false precision', () => {
    for (const lat of [47.5, 47.7, 48.1, 46.9]) {
      const e = estimateTravelMinutes({ lat, lon: -122.3 }, SEA, at(12))!;
      expect(e.minutes % 5).toBe(0);
    }
  });

  it('refuses to guess from junk coordinates', () => {
    expect(estimateTravelMinutes({ lat: NaN, lon: 0 }, SEA)).toBeNull();
    expect(estimateTravelMinutes(SEA, { lat: Infinity, lon: 0 })).toBeNull();
  });

  it('applies circuity — the road is longer than the crow flies', () => {
    const straight = haversineKm(SEATTLE_DOWNTOWN, SEA);
    const e = estimateTravelMinutes(SEATTLE_DOWNTOWN, SEA, at(12))!;
    expect(e.km).toBeGreaterThan(straight);
  });
});
