import { describe, it, expect, beforeEach } from 'vitest';
import {
  loadPreferences,
  savePreferences,
  familiarityForKnownAirport,
  rememberKnownAirport,
  mergeQuickTripIntoDetailed,
} from './storage';
import { makeDefaultDetailedInput, makeDefaultQuickInput, type QuickInput } from './engine';

/**
 * This test runtime has no native localStorage — Node's is opt-in and this
 * repo doesn't pull in a DOM environment for it. A minimal in-memory
 * stand-in exercises the real save/load round trip instead of the
 * silent-fallback path safeRead/safeWrite take when storage is unavailable.
 */
class MemoryStorage implements Storage {
  private store = new Map<string, string>();
  get length() {
    return this.store.size;
  }
  clear(): void {
    this.store.clear();
  }
  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
}

beforeEach(() => {
  globalThis.localStorage = new MemoryStorage();
});

describe('preferences', () => {
  it('defaults to no accessibility profile, not flying with kids, and no known airports', () => {
    const prefs = loadPreferences();
    expect(prefs.accessibility).toBeUndefined();
    expect(prefs.hasKids).toBe(false);
    expect(prefs.knownAirports).toEqual([]);
  });

  it('round-trips the new remembered fields without disturbing the rest', () => {
    savePreferences({ originAirportIata: 'SEA' });
    savePreferences({
      hasKids: true,
      kidsAges: 'toddler',
      knownAirports: ['SEA'],
      accessibility: {
        enabled: true,
        wheelchairAssistance: 'own_wheelchair',
        mobilityPace: 'slower',
        priorityBoarding: true,
        serviceAnimal: false,
      },
    });

    const prefs = loadPreferences();
    // The airport saved in the first call must survive the second, unrelated
    // call — savePreferences only patches, it never replaces the record.
    expect(prefs.originAirportIata).toBe('SEA');
    expect(prefs.hasKids).toBe(true);
    expect(prefs.kidsAges).toBe('toddler');
    expect(prefs.knownAirports).toEqual(['SEA']);
    expect(prefs.accessibility?.wheelchairAssistance).toBe('own_wheelchair');
  });
});

describe('familiarityForKnownAirport', () => {
  it('elevates the untouched default to frequent for a known airport', () => {
    expect(familiarityForKnownAirport('occasional', 'SEA', ['SEA'])).toBe('frequent');
  });

  it('leaves an explicit non-default choice alone, even for a known airport', () => {
    expect(familiarityForKnownAirport('first_time', 'SEA', ['SEA'])).toBe('first_time');
  });

  it('does nothing for an airport that has never been marked known', () => {
    expect(familiarityForKnownAirport('occasional', 'LAX', ['SEA'])).toBe('occasional');
  });

  it('does nothing when no airport is selected yet', () => {
    expect(familiarityForKnownAirport('occasional', undefined, ['SEA'])).toBe('occasional');
  });
});

describe('mergeQuickTripIntoDetailed', () => {
  const current = makeDefaultDetailedInput(new Date('2026-08-01'));

  it('carries the when/where/travel-time facts a QuickInput actually has', () => {
    const quick: QuickInput = {
      ...makeDefaultQuickInput(),
      departureDate: '2026-09-14',
      departureTime: '06:30',
      originAirportIata: 'SEA',
      travelMinutes: 45,
      transportMethod: 'uber',
    };
    const merged = mergeQuickTripIntoDetailed(current, quick);
    expect(merged.flightInfo.departureDate).toBe('2026-09-14');
    expect(merged.flightInfo.departureTime).toBe('06:30');
    expect(merged.flightInfo.originAirportIata).toBe('SEA');
    expect(merged.transportInfo.estimatedTravelTime).toBe(45);
    expect(merged.transportInfo.method).toBe('uber');
  });

  it('leaves bags, kids, and accessibility exactly as they stood — Quick never asked about them', () => {
    const withKids = {
      ...current,
      tripDetails: { ...current.tripDetails, travelingWithKids: true, numberOfKids: 2 },
    };
    const quick: QuickInput = { ...makeDefaultQuickInput(), departureTime: '08:00' };
    const merged = mergeQuickTripIntoDetailed(withKids, quick);
    expect(merged.tripDetails.travelingWithKids).toBe(true);
    expect(merged.tripDetails.numberOfKids).toBe(2);
    expect(merged.tripDetails.accessibilityNeeds).toEqual(withKids.tripDetails.accessibilityNeeds);
  });

  it('derives bagType/numberOfBags from the single hasCheckedBags flag, the way the current form derives them from its counts', () => {
    const quick: QuickInput = {
      ...makeDefaultQuickInput(),
      departureTime: '08:00',
      hasCheckedBags: true,
    };
    const merged = mergeQuickTripIntoDetailed(current, quick);
    expect(merged.tripDetails.bagType).toBe('checked');
    expect(merged.tripDetails.numberOfBags).toBeGreaterThanOrEqual(1);
  });

  it('zeroes checked bags when Quick said none, even if the current form had some', () => {
    const withBags = {
      ...current,
      tripDetails: { ...current.tripDetails, bagType: 'checked' as const, numberOfBags: 2 },
    };
    const quick: QuickInput = {
      ...makeDefaultQuickInput(),
      departureTime: '08:00',
      hasCheckedBags: false,
    };
    const merged = mergeQuickTripIntoDetailed(withBags, quick);
    expect(merged.tripDetails.numberOfBags).toBe(0);
  });

  it('falls back to whatever is already in state when Quick fields are undefined', () => {
    const quick: QuickInput = { ...makeDefaultQuickInput(), departureTime: '08:00' };
    delete quick.originAirportIata;
    delete quick.transportMethod;
    const seeded = {
      ...current,
      flightInfo: { ...current.flightInfo, originAirportIata: 'LAX' },
      transportInfo: { ...current.transportInfo, method: 'public' as const },
    };
    const merged = mergeQuickTripIntoDetailed(seeded, quick);
    expect(merged.flightInfo.originAirportIata).toBe('LAX');
    expect(merged.transportInfo.method).toBe('public');
  });
});

describe('rememberKnownAirport', () => {
  it('adds an airport marked frequent', () => {
    expect(rememberKnownAirport([], 'SEA', 'frequent')).toEqual(['SEA']);
  });

  it('does not duplicate an airport already known', () => {
    expect(rememberKnownAirport(['SEA'], 'SEA', 'frequent')).toEqual(['SEA']);
  });

  it('does not un-remember an airport just because one trip there was "first time"', () => {
    // A single layover or someone else booking the flight says nothing about
    // whether the traveller still knows their home airport.
    expect(rememberKnownAirport(['SEA'], 'SEA', 'first_time')).toEqual(['SEA']);
  });

  it('ignores a trip with no airport selected', () => {
    expect(rememberKnownAirport(['SEA'], undefined, 'frequent')).toEqual(['SEA']);
  });
});
