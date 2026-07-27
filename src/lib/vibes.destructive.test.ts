import { describe, it, expect } from 'vitest';
import { applyVibe, VIBES } from './vibes';
import { makeDefaultDetailedInput } from './engine/defaults';

describe('a vibe must never destroy what the traveller entered', () => {
  it('does not silently downgrade a checked bag', () => {
    const withBag = (() => {
      const b = makeDefaultDetailedInput();
      return { ...b, tripDetails: { ...b.tripDetails, bagType: 'checked' as const, numberOfBags: 2 } };
    })();
    for (const v of VIBES) {
      const out = applyVibe(withBag, v.id);
      expect(out.tripDetails.bagType, `${v.id} changed bagType`).toBe('checked');
      expect(out.tripDetails.numberOfBags, `${v.id} changed bag count`).toBe(2);
    }
  });

  it('does not overwrite a stated airport familiarity', () => {
    const b = makeDefaultDetailedInput();
    const firstTime = { ...b, tripDetails: { ...b.tripDetails, airportFamiliarity: 'first_time' as const } };
    for (const v of VIBES) {
      expect(applyVibe(firstTime, v.id).tripDetails.airportFamiliarity, v.id).toBe('first_time');
    }
  });
});
