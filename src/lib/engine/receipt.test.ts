/**
 * The receipt ledger is presentation over an already-tested model — these
 * tests exist to catch the ledger silently drifting from the arithmetic it
 * claims to explain, not to re-verify the timing model itself (that is
 * estimate.test.ts's job).
 */

import { describe, it, expect } from 'vitest';
import { format } from 'date-fns';
import { buildReceipt } from './receipt';
import { estimateDetailed, estimateQuick } from './estimate';
import { DEFAULT_ACCESSIBILITY } from './defaults';
import type { DetailedInput } from './types';

const fmt = (d: Date) => format(d, 'h:mm a');

function baseDetailed(o: Partial<DetailedInput> = {}): DetailedInput {
  return {
    flightInfo: {
      flightNumber: 'DL100', departureDate: '2026-08-14', departureTime: '14:30',
      originAirportIata: 'SFO', ...(o.flightInfo ?? {}),
    },
    travelPreferences: {
      hasPreCheck: false, hasGlobalEntry: false, hasClearPass: false,
      ...(o.travelPreferences ?? {}),
    },
    transportInfo: {
      method: 'driving', estimatedTravelTime: 35, needsParking: false,
      ...(o.transportInfo ?? {}),
    },
    tripDetails: {
      bagType: 'carry_on_only', numberOfBags: 1, hasOversizedBags: false,
      isInternational: false, airportFamiliarity: 'occasional',
      travelingWithKids: false, numberOfKids: 0, kidsAges: 'child', hasStroller: false,
      hasCarSeat: false, lapInfant: false,
      accessibilityNeeds: { ...DEFAULT_ACCESSIBILITY }, travelStyle: 'balanced',
      ...(o.tripDetails ?? {}),
    },
  };
}

describe('buildReceipt — boarding binds', () => {
  it('subtracts down to leave-by exactly', () => {
    const r = estimateDetailed(baseDetailed());
    const receipt = buildReceipt(r);
    expect(receipt.reconciles).toBe(true);
    expect(receipt.rows.map((row) => row.id)).toEqual(['cutoff', 'terminal', 'transport']);
    expect(receipt.rows.at(-1)!.at.getTime()).toBe(r.leaveBy.getTime());
  });

  it('labels the cutoff row "Boarding begins" in the ordinary case', () => {
    const r = estimateDetailed(baseDetailed());
    const receipt = buildReceipt(r);
    expect(receipt.rows[0].label).toBe('Boarding begins');
    expect(fmt(receipt.rows[0].at)).toBe(fmt(r.boardingAt));
  });

  it('switches the cutoff label to "Gate closes" when that is actually earlier', () => {
    // Delta international: boarding starts T-35, gate closes T-45 — the gate
    // is the real constraint, and calling this row "Boarding begins" would
    // describe the wrong deadline.
    const r = estimateDetailed(baseDetailed({
      flightInfo: { flightNumber: 'DL100', originAirportIata: 'JFK' } as never,
      tripDetails: { bagType: 'carry_on_only', isInternational: true } as never,
    }));
    const receipt = buildReceipt(r);
    expect(receipt.rows[0].label).toBe('Gate closes');
    expect(fmt(receipt.rows[0].at)).toBe(fmt(r.gateCloseAt));
    expect(receipt.rows[0].at.getTime()).toBeLessThan(r.boardingAt.getTime());
  });

  it('cites the airline\'s own policy URL when the airline is known', () => {
    const r = estimateDetailed(baseDetailed());
    const receipt = buildReceipt(r);
    expect(receipt.rows[0].source).toContain(r.airline.source);
    expect(receipt.rows[0].source).toContain('Delta');
  });

  it('flags the default cutoff as an estimate, not the real carrier policy, when no airline is known', () => {
    const r = estimateDetailed(baseDetailed({ flightInfo: { flightNumber: '', originAirportIata: 'SFO' } as never }));
    expect(r.airline.code).toBe('');
    const receipt = buildReceipt(r);
    expect(receipt.rows[0].source).toMatch(/no airline selected/i);
  });

  it('says a tuned airport is tuned, and an untuned one is typical — never the reverse', () => {
    const tuned = buildReceipt(estimateDetailed(baseDetailed({
      flightInfo: { originAirportIata: 'SFO' } as never,
    })));
    expect(tuned.rows[1].source).toMatch(/^Tuned for/);

    // XYZ is not in the tuned 35 nor a resolvable size-class entry in this
    // test environment (world dataset isn't loaded), so it falls back to the
    // conservative "no airport selected" default rather than ever claiming
    // to be tuned.
    const unknown = buildReceipt(estimateDetailed(baseDetailed({
      flightInfo: { originAirportIata: 'ZZZ' } as never,
    })));
    expect(unknown.rows[1].source).not.toMatch(/^Tuned for/);
  });

  it('notes peak-hour TSA data only when the security window is actually peak', () => {
    const peak = buildReceipt(estimateDetailed(baseDetailed({
      flightInfo: { departureTime: '06:30' } as never,
    })));
    expect(peak.rows[1].source).toMatch(/flightqueue\.com/);

    const offPeak = buildReceipt(estimateDetailed(baseDetailed({
      flightInfo: { departureTime: '14:30' } as never,
    })));
    expect(offPeak.rows[1].source).not.toMatch(/flightqueue\.com/);
  });

  it('never sources the drive/wait leg to an external study — it is what the traveller typed', () => {
    const r = estimateDetailed(baseDetailed({ transportInfo: { method: 'uber', estimatedTravelTime: 40, needsParking: false } }));
    const receipt = buildReceipt(r);
    expect(receipt.rows.at(-1)!.source).toMatch(/travel time you gave us/i);
  });

  it('has no aside when boarding/gate-close binds', () => {
    const receipt = buildReceipt(estimateDetailed(baseDetailed()));
    expect(receipt.aside).toBeNull();
  });
});

describe('buildReceipt — bag drop binds', () => {
  it('subtracts down to leave-by exactly, and excludes security/gate from the arithmetic', () => {
    // American international: bags T-90 against boarding T-40 — bag drop is
    // the earlier, binding constraint (see estimate.test.ts's equivalent case).
    const r = estimateDetailed(baseDetailed({
      flightInfo: { flightNumber: 'AA100', originAirportIata: 'SFO' } as never,
      transportInfo: { method: 'driving', estimatedTravelTime: 20, needsParking: false },
      tripDetails: { bagType: 'checked', numberOfBags: 1, isInternational: true } as never,
    }));
    expect(r.binding).toBe('bag-drop');

    const receipt = buildReceipt(r);
    expect(receipt.reconciles).toBe(true);
    expect(receipt.rows.map((row) => row.id)).toEqual(['cutoff', 'prep', 'transport']);
    expect(receipt.rows[0].label).toBe('Bag drop closes');
    expect(fmt(receipt.rows[0].at)).toBe(fmt(r.bagDropDeadline!));
    expect(receipt.rows.at(-1)!.at.getTime()).toBe(r.leaveBy.getTime());
  });

  it('explains why security is missing from the ledger in this case', () => {
    const r = estimateDetailed(baseDetailed({
      flightInfo: { flightNumber: 'AA100', originAirportIata: 'SFO' } as never,
      transportInfo: { method: 'driving', estimatedTravelTime: 20, needsParking: false },
      tripDetails: { bagType: 'checked', numberOfBags: 1, isInternational: true } as never,
    }));
    const receipt = buildReceipt(r);
    expect(receipt.aside).toMatch(/security/i);
    expect(receipt.rows.some((row) => row.id === 'terminal')).toBe(false);
  });
});

describe('buildReceipt — quick mode', () => {
  it('reconciles for a quick-mode result too', () => {
    const r = estimateQuick({
      departureDate: '2026-08-14', departureTime: '14:30', bufferLevel: 3,
      originAirportIata: 'SFO', hasCheckedBags: false,
    });
    const receipt = buildReceipt(r);
    expect(receipt.reconciles).toBe(true);
    expect(receipt.rows.at(-1)!.at.getTime()).toBe(r.leaveBy.getTime());
  });
});

describe('buildReceipt — degenerate input', () => {
  it('returns an empty, reconciling ledger for an unparseable date rather than throwing', () => {
    const r = estimateDetailed(baseDetailed({ flightInfo: { departureDate: 'nope' } as never }));
    expect(() => buildReceipt(r)).not.toThrow();
    const receipt = buildReceipt(r);
    expect(receipt.rows).toEqual([]);
  });
});
