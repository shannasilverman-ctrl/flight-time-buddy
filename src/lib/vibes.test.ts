import { describe, it, expect } from 'vitest';
import { VIBES, getVibe, vibeForBufferLevel, vibeForTravelStyle, applyVibe } from './vibes';
import { makeDefaultDetailedInput } from './engine/defaults';

describe('vibeForBufferLevel', () => {
  it('round-trips every vibe through its buffer level', () => {
    // The migration must never change the leave-by time of someone who saved a
    // preference before vibes existed — so the derived vibe has to produce the
    // same buffer they already had.
    for (const v of VIBES) {
      expect(getVibe(vibeForBufferLevel(v.bufferLevel)).bufferLevel).toBe(v.bufferLevel);
    }
  });

  it('falls back to standard for a level no vibe uses', () => {
    expect(vibeForBufferLevel(2)).toBe('standard');
    expect(vibeForBufferLevel(99)).toBe('standard');
  });
});

describe('applyVibe', () => {
  it('never silently clears a perk the traveller already set', () => {
    // Picking a vibe expresses how you like to travel, not that you gave up
    // your PreCheck membership.
    const base = makeDefaultDetailedInput();
    const withPerks = {
      ...base,
      travelPreferences: { ...base.travelPreferences, hasPreCheck: true, hasClearPass: true },
    };
    for (const v of VIBES) {
      const out = applyVibe(withPerks, v.id);
      expect(out.travelPreferences.hasPreCheck, v.id).toBe(true);
      expect(out.travelPreferences.hasClearPass, v.id).toBe(true);
    }
  });

  it('does not discard the flight already entered', () => {
    const base = makeDefaultDetailedInput();
    const filled = {
      ...base,
      flightInfo: { ...base.flightInfo, departureDate: '2026-08-14', departureTime: '14:30', originAirportIata: 'SEA' },
    };
    for (const v of VIBES) {
      const out = applyVibe(filled, v.id);
      expect(out.flightInfo.departureTime, v.id).toBe('14:30');
      expect(out.flightInfo.originAirportIata, v.id).toBe('SEA');
    }
  });
});

describe('vibeForTravelStyle', () => {
  it('round-trips every vibe through its travel style', () => {
    // A reopened detailed trip is matched on style; the highlighted card must
    // agree with the plan on screen.
    for (const v of VIBES) {
      expect(getVibe(vibeForTravelStyle(v.travelStyle)).travelStyle).toBe(v.travelStyle);
    }
  });

  it('falls back to standard for an unknown style', () => {
    expect(vibeForTravelStyle('nonsense' as never)).toBe('standard');
  });
});
