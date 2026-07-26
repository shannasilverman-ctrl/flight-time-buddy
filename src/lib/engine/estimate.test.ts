/**
 * Parity tests.
 *
 * These lock the ported engine against the ORIGINAL arithmetic from the
 * Lovable prototype. The reference implementations below are transcribed
 * directly from the prototype's Timeline.tsx and SimpleMode.tsx — including
 * their use of date-fns `parse(..., new Date())` — so any drift in the port
 * shows up as a failing test rather than as a traveller missing a flight.
 *
 * If you intend to change the timing model, you must change it HERE too,
 * deliberately. That friction is the point.
 */

import { describe, it, expect } from 'vitest';
import { format, parse, subMinutes } from 'date-fns';

import {
  estimateQuick,
  estimateDetailed,
  parseDepartureDateTime,
  QUICK_DEFAULT_TRAVEL_MIN,
} from './estimate';
import { getAirportProfile, DEFAULT_AIRPORT_BUFFERS, AIRPORT_PROFILES } from './airports';
import { DEFAULT_ACCESSIBILITY } from './defaults';
import type {
  DetailedInput,
  QuickInput,
  BufferLevel,
  TravelStyle,
  BagType,
  KidsAges,
  AirportFamiliarity,
  WheelchairAssistance,
  MobilityPace,
} from './types';

// ===========================================================================
// Reference implementations — transcribed from the prototype, unmodified
// ===========================================================================

const travelStyleMultipliers: Record<string, number> = {
  adventurous: 0.75,
  balanced: 1.0,
  conservative: 1.25,
  ultra_conservative: 1.5,
};

const mobilityPaceMultipliers: Record<string, number> = {
  standard: 1.0,
  slower: 1.15,
  requires_extra_time: 1.3,
};

const bufferLabels: Record<number, { multiplier: number }> = {
  1: { multiplier: 0.6 },
  2: { multiplier: 0.75 },
  3: { multiplier: 1 },
  4: { multiplier: 1.25 },
  5: { multiplier: 1.5 },
  6: { multiplier: 1.75 },
};

/** Transcribed from SimpleMode.tsx `generateTimeline`. */
function referenceQuick(input: QuickInput): { times: string[]; leaveBy: string } {
  const flightDateTime = parse(
    `${input.departureDate} ${input.departureTime}`,
    'yyyy-MM-dd HH:mm',
    new Date(),
  );

  const multiplier = bufferLabels[input.bufferLevel].multiplier;
  const profile = getAirportProfile(input.originAirportIata);
  const baseSecurity = profile?.securityBufferMin ?? DEFAULT_AIRPORT_BUFFERS.securityBufferMin;
  const baseWalk = profile?.walkToGateMin ?? DEFAULT_AIRPORT_BUFFERS.walkToGateMin;

  const times: string[] = [];
  let currentTime = flightDateTime;

  const boardingTime = Math.round(30 * multiplier);
  currentTime = subMinutes(currentTime, boardingTime);
  times.unshift(format(currentTime, 'h:mm a'));

  const gateTime = Math.round(baseWalk * multiplier);
  currentTime = subMinutes(currentTime, gateTime);
  times.unshift(format(currentTime, 'h:mm a'));

  const securityTime = Math.round(baseSecurity * multiplier);
  currentTime = subMinutes(currentTime, securityTime);
  times.unshift(format(currentTime, 'h:mm a'));

  const arriveTime = Math.round(10 * multiplier);
  currentTime = subMinutes(currentTime, arriveTime);
  times.unshift(format(currentTime, 'h:mm a'));

  const travelTime = input.travelMinutes ?? 30;
  currentTime = subMinutes(currentTime, travelTime);
  times.unshift(format(currentTime, 'h:mm a'));

  return { times, leaveBy: times[0] };
}

/** Transcribed from Timeline.tsx. */
function referenceDetailed(state: DetailedInput): {
  times: string[];
  durations: number[];
  leaveBy: string;
} {
  const { flightInfo, travelPreferences, transportInfo, tripDetails } = state;

  const airportProfile = getAirportProfile(flightInfo.originAirportIata);
  const baseSecurity = airportProfile?.securityBufferMin ?? DEFAULT_AIRPORT_BUFFERS.securityBufferMin;
  const walkToGate = airportProfile?.walkToGateMin ?? DEFAULT_AIRPORT_BUFFERS.walkToGateMin;
  const intlExtra = airportProfile?.intlExtraMin ?? DEFAULT_AIRPORT_BUFFERS.intlExtraMin;

  const styleMultiplier = travelStyleMultipliers[tripDetails.travelStyle] || 1.0;
  const mobilityMultiplier =
    mobilityPaceMultipliers[tripDetails.accessibilityNeeds.mobilityPace] || 1.0;

  const applyMultiplier = (minutes: number) =>
    Math.round(minutes * styleMultiplier * mobilityMultiplier);

  const flightDateTime = parse(
    `${flightInfo.departureDate} ${flightInfo.departureTime}`,
    'yyyy-MM-dd HH:mm',
    new Date(),
  );

  const entries: { time: string; duration: number }[] = [];
  let currentTime = flightDateTime;

  const boardingTime = applyMultiplier(30);
  currentTime = subMinutes(currentTime, boardingTime);
  entries.unshift({ time: format(currentTime, 'h:mm a'), duration: boardingTime });

  const familiarityWalk =
    tripDetails.airportFamiliarity === 'first_time'
      ? walkToGate + 5
      : tripDetails.airportFamiliarity === 'occasional'
        ? walkToGate
        : Math.max(8, walkToGate - 3);
  let gateBuffer = familiarityWalk;
  gateBuffer = applyMultiplier(gateBuffer);
  currentTime = subMinutes(currentTime, gateBuffer);
  entries.unshift({ time: format(currentTime, 'h:mm a'), duration: gateBuffer });

  let securityTime = baseSecurity;
  if (travelPreferences.hasClearPass) securityTime -= 15;
  if (travelPreferences.hasPreCheck || travelPreferences.hasGlobalEntry) securityTime -= 15;
  if (tripDetails.bagType === 'personal_item_only') securityTime -= 5;
  if (tripDetails.travelingWithKids) {
    if (tripDetails.kidsAges === 'infant') securityTime += 15;
    else if (tripDetails.kidsAges === 'toddler') securityTime += 20;
    else if (tripDetails.kidsAges === 'mixed') securityTime += 15;
    else securityTime += 10;
    securityTime += (tripDetails.numberOfKids - 1) * 5;
  }
  if (tripDetails.hasStroller) securityTime += 10;
  if (tripDetails.accessibilityNeeds.wheelchairAssistance === 'own_wheelchair') {
    securityTime += 10;
  } else if (tripDetails.accessibilityNeeds.wheelchairAssistance === 'airport_wheelchair') {
    securityTime += 5;
  }
  if (tripDetails.accessibilityNeeds.serviceAnimal) securityTime += 10;
  securityTime = applyMultiplier(Math.max(10, securityTime));
  currentTime = subMinutes(currentTime, securityTime);
  entries.unshift({ time: format(currentTime, 'h:mm a'), duration: securityTime });

  if (tripDetails.accessibilityNeeds.wheelchairAssistance === 'airport_wheelchair') {
    const wheelchairTime = applyMultiplier(20);
    currentTime = subMinutes(currentTime, wheelchairTime);
    entries.unshift({ time: format(currentTime, 'h:mm a'), duration: wheelchairTime });
  }

  if (tripDetails.bagType === 'checked') {
    let bagTime = 15 + (tripDetails.isInternational ? Math.round(intlExtra * 0.4) : 0);
    bagTime += (tripDetails.numberOfBags - 1) * 5;
    if (tripDetails.hasOversizedBags) bagTime += 15;
    bagTime = applyMultiplier(bagTime);
    currentTime = subMinutes(currentTime, bagTime);
    entries.unshift({ time: format(currentTime, 'h:mm a'), duration: bagTime });
  }

  if (tripDetails.travelingWithKids && tripDetails.numberOfKids > 0) {
    let kidsBuffer = 10;
    if (tripDetails.kidsAges === 'infant' || tripDetails.kidsAges === 'toddler') kidsBuffer = 15;
    kidsBuffer = applyMultiplier(kidsBuffer);
    currentTime = subMinutes(currentTime, kidsBuffer);
    entries.unshift({ time: format(currentTime, 'h:mm a'), duration: kidsBuffer });
  }

  let arrivalBuffer =
    tripDetails.airportFamiliarity === 'first_time'
      ? 15
      : tripDetails.airportFamiliarity === 'occasional'
        ? 10
        : 5;
  if (tripDetails.isInternational) arrivalBuffer += Math.round(intlExtra * 0.4);
  arrivalBuffer = applyMultiplier(arrivalBuffer);
  currentTime = subMinutes(currentTime, arrivalBuffer);
  entries.unshift({ time: format(currentTime, 'h:mm a'), duration: arrivalBuffer });

  if (transportInfo.needsParking) {
    const parkingTime = applyMultiplier(20);
    currentTime = subMinutes(currentTime, parkingTime);
    entries.unshift({ time: format(currentTime, 'h:mm a'), duration: parkingTime });
  }

  const travelTime = applyMultiplier(transportInfo.estimatedTravelTime);
  currentTime = subMinutes(currentTime, travelTime);
  entries.unshift({ time: format(currentTime, 'h:mm a'), duration: travelTime });

  return {
    times: entries.map((e) => e.time),
    durations: entries.map((e) => e.duration),
    leaveBy: entries[0].time,
  };
}

// ===========================================================================
// Helpers
// ===========================================================================

const fmt = (d: Date) => format(d, 'h:mm a');

function baseDetailed(overrides: Partial<DetailedInput> = {}): DetailedInput {
  return {
    flightInfo: {
      flightNumber: 'AA100',
      departureDate: '2026-08-14',
      departureTime: '14:30',
      originAirportIata: 'SFO',
      ...(overrides.flightInfo ?? {}),
    },
    travelPreferences: {
      hasPreCheck: false,
      hasGlobalEntry: false,
      hasClearPass: false,
      ...(overrides.travelPreferences ?? {}),
    },
    transportInfo: {
      method: 'driving',
      estimatedTravelTime: 35,
      needsParking: false,
      ...(overrides.transportInfo ?? {}),
    },
    tripDetails: {
      bagType: 'carry_on_only',
      numberOfBags: 1,
      hasOversizedBags: false,
      isInternational: false,
      airportFamiliarity: 'occasional',
      travelingWithKids: false,
      numberOfKids: 0,
      kidsAges: 'child',
      hasStroller: false,
      accessibilityNeeds: { ...DEFAULT_ACCESSIBILITY },
      travelStyle: 'balanced',
      ...(overrides.tripDetails ?? {}),
    },
  };
}

// ===========================================================================
// Date parsing equivalence
// ===========================================================================

describe('parseDepartureDateTime', () => {
  it('matches date-fns parse for the format the prototype used', () => {
    const cases: [string, string][] = [
      ['2026-08-14', '14:30'],
      ['2026-01-01', '00:05'],
      ['2026-12-31', '23:59'],
      ['2027-02-28', '06:00'],
      ['2028-02-29', '12:00'],
    ];
    for (const [date, time] of cases) {
      const mine = parseDepartureDateTime(date, time);
      const theirs = parse(`${date} ${time}`, 'yyyy-MM-dd HH:mm', new Date());
      expect(mine.getTime(), `${date} ${time}`).toBe(theirs.getTime());
    }
  });

  it('returns an invalid date for malformed input rather than guessing', () => {
    expect(Number.isNaN(parseDepartureDateTime('', '').getTime())).toBe(true);
    expect(Number.isNaN(parseDepartureDateTime('2026-08-14', '').getTime())).toBe(true);
    expect(Number.isNaN(parseDepartureDateTime('nope', '14:30').getTime())).toBe(true);
  });
});

// ===========================================================================
// Quick mode parity
// ===========================================================================

describe('estimateQuick — parity with the prototype', () => {
  const levels: BufferLevel[] = [1, 2, 3, 4, 5, 6];
  const airports = ['', 'SFO', 'ATL', 'LAX', 'PDX', 'JFK', 'ZZZ'];

  it('matches the reference across every buffer level and airport', () => {
    for (const bufferLevel of levels) {
      for (const iata of airports) {
        const input: QuickInput = {
          departureDate: '2026-08-14',
          departureTime: '14:30',
          bufferLevel,
          originAirportIata: iata,
        };
        const mine = estimateQuick(input);
        const ref = referenceQuick(input);

        expect(mine.steps.map((s) => fmt(s.at)), `L${bufferLevel} ${iata || 'none'}`).toEqual(
          ref.times,
        );
        expect(fmt(mine.leaveBy), `leaveBy L${bufferLevel} ${iata || 'none'}`).toBe(ref.leaveBy);
      }
    }
  });

  it('matches the reference across departure times, including midnight rollover', () => {
    const times = ['00:15', '05:45', '09:00', '14:30', '18:20', '23:50'];
    for (const departureTime of times) {
      const input: QuickInput = {
        departureDate: '2026-08-14',
        departureTime,
        bufferLevel: 3,
        originAirportIata: 'SEA',
      };
      expect(estimateQuick(input).steps.map((s) => fmt(s.at)), departureTime).toEqual(
        referenceQuick(input).times,
      );
    }
  });

  it('rolls back to the previous day when the flight is early morning', () => {
    const result = estimateQuick({
      departureDate: '2026-08-14',
      departureTime: '00:30',
      bufferLevel: 3,
      originAirportIata: 'ATL',
    });
    // 30 boarding + 20 walk + 35 security + 10 arrive + 30 travel = 125 min
    expect(result.totalMinutes).toBe(125);
    expect(result.leaveBy.getDate()).toBe(13);
    expect(result.departsAt.getDate()).toBe(14);
  });

  it('defaults travel time to the prototype value of 30 minutes', () => {
    const withDefault = estimateQuick({
      departureDate: '2026-08-14',
      departureTime: '14:30',
      bufferLevel: 3,
      originAirportIata: 'SFO',
    });
    const withExplicit = estimateQuick({
      departureDate: '2026-08-14',
      departureTime: '14:30',
      bufferLevel: 3,
      originAirportIata: 'SFO',
      travelMinutes: QUICK_DEFAULT_TRAVEL_MIN,
    });
    expect(withDefault.leaveBy.getTime()).toBe(withExplicit.leaveBy.getTime());
  });

  it('honours a custom travel time additively', () => {
    const base = estimateQuick({
      departureDate: '2026-08-14',
      departureTime: '14:30',
      bufferLevel: 3,
      travelMinutes: 30,
    });
    const longer = estimateQuick({
      departureDate: '2026-08-14',
      departureTime: '14:30',
      bufferLevel: 3,
      travelMinutes: 75,
    });
    expect(base.totalMinutes - longer.totalMinutes).toBe(-45);
  });

  it('leaveBy always equals the first step, never a separate computation', () => {
    for (const bufferLevel of levels) {
      const r = estimateQuick({
        departureDate: '2026-08-14',
        departureTime: '14:30',
        bufferLevel,
        originAirportIata: 'ORD',
      });
      expect(r.leaveBy.getTime()).toBe(r.steps[0].at.getTime());
    }
  });
});

// ===========================================================================
// Detailed mode parity
// ===========================================================================

describe('estimateDetailed — parity with the prototype', () => {
  const styles: TravelStyle[] = [
    'adventurous',
    'balanced',
    'conservative',
    'ultra_conservative',
  ];
  const paces: MobilityPace[] = ['standard', 'slower', 'requires_extra_time'];
  const bags: BagType[] = ['personal_item_only', 'carry_on_only', 'checked'];
  const familiarities: AirportFamiliarity[] = ['first_time', 'occasional', 'frequent'];
  const kidAges: KidsAges[] = ['infant', 'toddler', 'child', 'mixed'];
  const chairs: WheelchairAssistance[] = ['none', 'own_wheelchair', 'airport_wheelchair'];

  function assertParity(input: DetailedInput, label: string) {
    const mine = estimateDetailed(input);
    const ref = referenceDetailed(input);
    expect(mine.steps.map((s) => fmt(s.at)), `times: ${label}`).toEqual(ref.times);
    expect(mine.steps.map((s) => s.duration), `durations: ${label}`).toEqual(ref.durations);
    expect(fmt(mine.leaveBy), `leaveBy: ${label}`).toBe(ref.leaveBy);
  }

  it('matches across every travel style', () => {
    for (const travelStyle of styles) {
      assertParity(baseDetailed({ tripDetails: { travelStyle } as never }), travelStyle);
    }
  });

  it('matches across every mobility pace', () => {
    for (const mobilityPace of paces) {
      assertParity(
        baseDetailed({
          tripDetails: {
            accessibilityNeeds: { ...DEFAULT_ACCESSIBILITY, enabled: true, mobilityPace },
          } as never,
        }),
        mobilityPace,
      );
    }
  });

  it('matches across every bag configuration', () => {
    for (const bagType of bags) {
      for (const numberOfBags of [1, 2, 4]) {
        for (const hasOversizedBags of [false, true]) {
          assertParity(
            baseDetailed({
              tripDetails: { bagType, numberOfBags, hasOversizedBags } as never,
            }),
            `${bagType}/${numberOfBags}/oversized=${hasOversizedBags}`,
          );
        }
      }
    }
  });

  it('matches across every familiarity level', () => {
    for (const airportFamiliarity of familiarities) {
      for (const iata of ['SFO', 'DCA', 'ATL', '']) {
        assertParity(
          baseDetailed({
            flightInfo: { originAirportIata: iata } as never,
            tripDetails: { airportFamiliarity } as never,
          }),
          `${airportFamiliarity}@${iata || 'none'}`,
        );
      }
    }
  });

  it('matches across kid configurations', () => {
    for (const kidsAges of kidAges) {
      for (const numberOfKids of [1, 2, 3]) {
        for (const hasStroller of [false, true]) {
          assertParity(
            baseDetailed({
              tripDetails: {
                travelingWithKids: true,
                kidsAges,
                numberOfKids,
                hasStroller,
              } as never,
            }),
            `${kidsAges}/${numberOfKids}/stroller=${hasStroller}`,
          );
        }
      }
    }
  });

  it('matches across accessibility configurations', () => {
    for (const wheelchairAssistance of chairs) {
      for (const serviceAnimal of [false, true]) {
        for (const priorityBoarding of [false, true]) {
          assertParity(
            baseDetailed({
              tripDetails: {
                accessibilityNeeds: {
                  enabled: true,
                  wheelchairAssistance,
                  mobilityPace: 'standard',
                  serviceAnimal,
                  priorityBoarding,
                },
              } as never,
            }),
            `${wheelchairAssistance}/animal=${serviceAnimal}/priority=${priorityBoarding}`,
          );
        }
      }
    }
  });

  it('matches for trusted-traveller combinations', () => {
    for (const hasPreCheck of [false, true]) {
      for (const hasGlobalEntry of [false, true]) {
        for (const hasClearPass of [false, true]) {
          assertParity(
            baseDetailed({
              travelPreferences: { hasPreCheck, hasGlobalEntry, hasClearPass },
            }),
            `pre=${hasPreCheck}/ge=${hasGlobalEntry}/clear=${hasClearPass}`,
          );
        }
      }
    }
  });

  it('matches for international departures at every airport', () => {
    for (const profile of AIRPORT_PROFILES) {
      assertParity(
        baseDetailed({
          flightInfo: { originAirportIata: profile.iata } as never,
          tripDetails: { isInternational: true, bagType: 'checked' } as never,
        }),
        `intl@${profile.iata}`,
      );
    }
  });

  it('matches for transport and parking variants', () => {
    for (const method of ['uber', 'lyft', 'taxi', 'driving', 'dropoff', 'public'] as const) {
      for (const needsParking of [false, true]) {
        for (const estimatedTravelTime of [10, 35, 90]) {
          assertParity(
            baseDetailed({
              transportInfo: { method, needsParking, estimatedTravelTime },
            }),
            `${method}/parking=${needsParking}/${estimatedTravelTime}min`,
          );
        }
      }
    }
  });

  it('matches for a maximally-loaded worst case', () => {
    assertParity(
      baseDetailed({
        flightInfo: { originAirportIata: 'LAX' } as never,
        travelPreferences: { hasPreCheck: false, hasGlobalEntry: false, hasClearPass: false },
        transportInfo: { method: 'driving', estimatedTravelTime: 90, needsParking: true },
        tripDetails: {
          bagType: 'checked',
          numberOfBags: 4,
          hasOversizedBags: true,
          isInternational: true,
          airportFamiliarity: 'first_time',
          travelingWithKids: true,
          numberOfKids: 3,
          kidsAges: 'toddler',
          hasStroller: true,
          accessibilityNeeds: {
            enabled: true,
            wheelchairAssistance: 'airport_wheelchair',
            mobilityPace: 'requires_extra_time',
            priorityBoarding: true,
            serviceAnimal: true,
          },
          travelStyle: 'ultra_conservative',
        } as never,
      }),
      'worst case',
    );
  });
});

// ===========================================================================
// Invariants that protect travellers
// ===========================================================================

describe('engine invariants', () => {
  it('never lets security drop below the 10-minute floor', () => {
    // PDX has the lowest base security (20). Clear (-15) + PreCheck (-15)
    // + personal item only (-5) would land at -15 without the floor.
    const r = estimateDetailed(
      baseDetailed({
        flightInfo: { originAirportIata: 'PDX' } as never,
        travelPreferences: { hasPreCheck: true, hasGlobalEntry: true, hasClearPass: true },
        tripDetails: { bagType: 'personal_item_only', travelStyle: 'adventurous' } as never,
      }),
    );
    const security = r.steps.find((s) => s.id === 'security')!;
    // floor 10, then adventurous 0.75 → 8
    expect(security.duration).toBe(8);
    expect(security.duration).toBeGreaterThan(0);
  });

  it('always orders steps chronologically, ending before departure', () => {
    const r = estimateDetailed(
      baseDetailed({
        tripDetails: { bagType: 'checked', travelingWithKids: true, numberOfKids: 2 } as never,
        transportInfo: { method: 'driving', estimatedTravelTime: 40, needsParking: true },
      }),
    );
    for (let i = 1; i < r.steps.length; i++) {
      expect(r.steps[i].at.getTime()).toBeGreaterThan(r.steps[i - 1].at.getTime());
    }
    expect(r.steps.at(-1)!.at.getTime()).toBeLessThan(r.departsAt.getTime());
  });

  it('produces a later leave-by time as the buffer dial loosens', () => {
    let previous = Infinity;
    for (const level of [6, 5, 4, 3, 2, 1] as BufferLevel[]) {
      const r = estimateQuick({
        departureDate: '2026-08-14',
        departureTime: '14:30',
        bufferLevel: level,
        originAirportIata: 'ATL',
      });
      expect(r.totalMinutes).toBeLessThan(previous);
      previous = r.totalMinutes;
    }
  });

  it('produces a longer runway for more conservative travel styles', () => {
    let previous = 0;
    for (const travelStyle of [
      'adventurous',
      'balanced',
      'conservative',
      'ultra_conservative',
    ] as TravelStyle[]) {
      const r = estimateDetailed(baseDetailed({ tripDetails: { travelStyle } as never }));
      expect(r.totalMinutes).toBeGreaterThan(previous);
      previous = r.totalMinutes;
    }
  });

  it('totalMinutes equals the sum of step durations', () => {
    const r = estimateDetailed(
      baseDetailed({
        tripDetails: {
          bagType: 'checked',
          travelingWithKids: true,
          numberOfKids: 2,
          kidsAges: 'infant',
          accessibilityNeeds: {
            ...DEFAULT_ACCESSIBILITY,
            enabled: true,
            wheelchairAssistance: 'airport_wheelchair',
          },
        } as never,
        transportInfo: { method: 'driving', estimatedTravelTime: 40, needsParking: true },
      }),
    );
    const sum = r.steps.reduce((acc, s) => acc + s.duration, 0);
    expect(r.totalMinutes).toBe(sum);
  });

  it('returns an empty timeline rather than throwing on invalid input', () => {
    const r = estimateQuick({
      departureDate: '',
      departureTime: '',
      bufferLevel: 3,
    });
    expect(r.steps).toEqual([]);
    expect(r.totalMinutes).toBe(0);
  });
});

// ===========================================================================
// Airport data integrity
// ===========================================================================

describe('airport profiles', () => {
  it('has no duplicate IATA codes', () => {
    const codes = AIRPORT_PROFILES.map((p) => p.iata);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('resolves case-insensitively and tolerates whitespace', () => {
    expect(getAirportProfile('sfo')?.iata).toBe('SFO');
    expect(getAirportProfile('  jfk  ')?.iata).toBe('JFK');
    expect(getAirportProfile('ZZZ')).toBeNull();
    expect(getAirportProfile(null)).toBeNull();
    expect(getAirportProfile(undefined)).toBeNull();
  });

  it('keeps every timing value positive and plausible', () => {
    for (const p of AIRPORT_PROFILES) {
      expect(p.securityBufferMin, p.iata).toBeGreaterThan(0);
      expect(p.walkToGateMin, p.iata).toBeGreaterThan(0);
      expect(p.intlExtraMin, p.iata).toBeGreaterThan(0);
      expect(p.securityBufferMin, p.iata).toBeLessThanOrEqual(60);
    }
  });
});
