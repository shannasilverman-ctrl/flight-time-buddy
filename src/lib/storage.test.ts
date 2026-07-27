import { describe, it, expect, beforeEach } from 'vitest';
import {
  loadPreferences,
  savePreferences,
  familiarityForKnownAirport,
  rememberKnownAirport,
} from './storage';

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
