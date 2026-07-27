import { describe, it, expect } from 'vitest';
import { isPeakHour, securityHourFor, peakSecurityMultiplier, peakNote } from './peak';
import { estimateDetailed, estimateQuick } from './estimate';
import { makeDefaultDetailedInput } from './defaults';

const at = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return new Date(2026, 7, 14, h, m, 0, 0);
};

describe('isPeakHour', () => {
  it('covers the morning and evening banks and nothing else', () => {
    expect([5, 6, 16, 17].every(isPeakHour)).toBe(true);
    expect([0, 4, 7, 8, 12, 15, 18, 20, 23].some(isPeakHour)).toBe(false);
  });

  it('treats the windows as half-open so they do not overlap the next hour', () => {
    expect(isPeakHour(7)).toBe(false);
    expect(isPeakHour(18)).toBe(false);
  });
});

describe('securityHourFor', () => {
  it('works back from departure to when you are actually in the line', () => {
    // 06:30 departure -> at security around 05:00, which is the rush.
    expect(securityHourFor(at('06:30'))).toBe(5);
    // 14:30 -> 13:00, comfortably outside it.
    expect(securityHourFor(at('14:30'))).toBe(13);
  });

  it('handles a departure that walks back across midnight', () => {
    expect(securityHourFor(at('00:30'))).toBe(23);
  });

  it('refuses to guess from an invalid date', () => {
    expect(securityHourFor(new Date(NaN))).toBeNull();
  });
});

describe('peakSecurityMultiplier', () => {
  it('marks up the rush', () => {
    expect(peakSecurityMultiplier(at('06:30'), false)).toBeCloseTo(1.15);
    expect(peakSecurityMultiplier(at('17:30'), false)).toBeCloseTo(1.15);
  });

  it('marks PreCheck up far less, because those lanes flex better', () => {
    // 6.1 vs 5.8 min at peak for PreCheck, against 28.3 vs 24.7 standard.
    expect(peakSecurityMultiplier(at('06:30'), true)).toBeCloseTo(1.05);
    expect(peakSecurityMultiplier(at('06:30'), true)).toBeLessThan(
      peakSecurityMultiplier(at('06:30'), false),
    );
  });

  it('never discounts off-peak', () => {
    // The published averages already blend quiet hours in; discounting would
    // remove the same quiet period twice. And being early is cheap, being late
    // is not.
    for (const t of ['09:00', '12:00', '14:30', '20:00', '23:00']) {
      expect(peakSecurityMultiplier(at(t), false), t).toBe(1);
      expect(peakSecurityMultiplier(at(t), true), t).toBe(1);
    }
  });

  it('is neutral on an invalid departure rather than inventing a penalty', () => {
    expect(peakSecurityMultiplier(new Date(NaN), false)).toBe(1);
  });
});

describe('peakNote', () => {
  it('explains itself only when it actually applied', () => {
    expect(peakNote(at('06:30'), false)).toContain('rush');
    expect(peakNote(at('14:30'), false)).toBeNull();
  });
});

describe('end to end', () => {
  it('makes a rush-hour departure leave earlier than a midday one', () => {
    const base = makeDefaultDetailedInput();
    const leadMinutes = (departureTime: string) => {
      const r = estimateDetailed({
        ...base,
        flightInfo: {
          ...base.flightInfo,
          departureDate: '2026-08-14', departureTime, originAirportIata: 'SEA',
        },
      });
      return (r.departsAt.getTime() - r.leaveBy.getTime()) / 60000;
    };
    // Same flight, same everything, an hour that puts you in the morning bank.
    expect(leadMinutes('06:30')).toBeGreaterThan(leadMinutes('12:30'));
  });

  it('applies to QUICK mode too — the default most people use', () => {
    // Shipped without this on the first pass. The parity oracle only covers
    // estimateDetailed, so no test failed; only running the app revealed it.
    const lead = (departureTime: string) => {
      const r = estimateQuick({
        departureDate: '2026-08-14', departureTime, bufferLevel: 3,
        originAirportIata: 'SEA',
      });
      return (r.departsAt.getTime() - r.leaveBy.getTime()) / 60000;
    };
    expect(lead('06:30')).toBeGreaterThan(lead('12:30'));
    expect(lead('17:30')).toBeGreaterThan(lead('12:30'));
  });
});
