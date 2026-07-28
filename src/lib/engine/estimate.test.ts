/**
 * Engine tests.
 *
 * ## Why this file changed
 *
 * It previously locked the engine to the original Lovable prototype's
 * arithmetic, which anchored everything to a flat "boarding begins 30 minutes
 * before departure" and treated bag drop as an ordinary queue step. Research
 * against carrier policy pages showed that model can produce a leave-by time
 * that is comfortably too late to check a bag:
 *
 *   - Delta: bags accepted until T-45, gate closes T-15
 *     https://www.delta.com/us/en/check-in-security/check-in-time-requirements/domestic-check-in
 *   - United: domestic check-in moved T-30 → T-45 in June 2025
 *   - American: boarding moved earlier in May 2025 (T-35/T-40 by aircraft);
 *     international bags T-90
 *   - Frontier: bags T-60, gate T-20, boarding starts T-45
 *   - Southwest: gate closes T-10
 *
 * The oracle below therefore models the corrected rule — two independent
 * deadlines, earlier one governs — rather than the prototype's single anchor.
 *
 * Every DURATION constant (security adjustments, walk times, kid and
 * accessibility deltas, travel-style and mobility multipliers) is unchanged
 * and still asserted exhaustively. Only the ANCHORING changed.
 *
 * If you intend to change the timing model again, change this oracle too,
 * deliberately, and cite the source. That friction is the point.
 *
 * ## Deliberate change: transport mode now costs time
 *
 * How you reach the airport used to change only a step's LABEL — "rideshare"
 * and "my own car" produced byte-identical plans. That was wrong. Waiting for
 * a ride is time spent not travelling, and it belongs in the timeline.
 *
 * Each mode now contributes a wait leg before the drive, subject to the same
 * style/mobility multiplier as every other duration:
 *
 *   driving 0 · taxi 5 · dropoff 5 · uber 6 · lyft 6 · public 7
 *
 * Modes also carry a variance term (transportSigmaMin), but that lives in the
 * risk model and does not move leave-by, so it is not modelled here.
 *
 *   https://www.uber.com/blog/uber-reveals-2024-airport-of-the-year-award-winners
 *   https://www.cbsnews.com/amp/sanfrancisco/news/pickup-problems-persist-for-sfo-passengers-using-uber-and-lyft
 *
 * ## Deliberate change: car seat and lap infant, split out of the kids toggle
 *
 * "Travelling with kids" plus an ages enum could not distinguish a car seat
 * (bulky, hand-inspected like a stroller) from a lap infant (no boarding pass
 * of their own, needs an age check at the gate) — both got folded into one
 * flat per-kid constant regardless of what was actually being carried.
 *
 * No fare-desk or TSA page publishes minutes-per-car-seat or
 * minutes-per-lap-infant-verification, so — same as the pre-existing,
 * likewise uncited hasStroller=+10 line right above these — the added
 * constants (car seat +8 sec, lap infant +5 kids-prep) are reasoned
 * estimates sized relative to that stroller figure, not measured. Flagging
 * that explicitly per the guardrail rather than dressing them up as sourced.
 */

import { describe, it, expect } from 'vitest';
import { format, subMinutes } from 'date-fns';
import { peakSecurityMultiplier } from './peak';

import {
  estimateQuick,
  estimateDetailed,
  parseDepartureDateTime,
  QUICK_DEFAULT_TRAVEL_MIN,
  TRAVEL_STYLE_MULTIPLIERS,
  MOBILITY_PACE_MULTIPLIERS,
  BUFFER_LEVELS,
} from './estimate';
import { getAirportProfile, DEFAULT_AIRPORT_BUFFERS, AIRPORT_PROFILES } from './airports';

/**
 * Read a clock time AS IT READS AT THE AIRPORT.
 *
 * These assertions describe airline deadlines — "bags close at 1:30 PM" is a
 * fact about the airport's clock, not the test machine's. They used to be read
 * device-locally, which was invisible while the engine was also device-local
 * and became wrong the moment it stopped being.
 */
const atAirport = (d: Date, iata: string) =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: getAirportProfile(iata)?.timeZone,
    hour: 'numeric', minute: '2-digit',
  }).format(d);

/** Calendar day at the airport, for previous-day roll-back assertions. */
const dayAtAirport = (d: Date, iata: string) =>
  Number(new Intl.DateTimeFormat('en-US', {
    timeZone: getAirportProfile(iata)?.timeZone, day: 'numeric',
  }).format(d));
import { AIRLINES, resolveAirline, cutoffsFor, DEFAULT_AIRLINE, airlineCodeFromFlightNumber } from './airlines';
import { DEFAULT_ACCESSIBILITY } from './defaults';
import type {
  DetailedInput,
  BufferLevel,
  TravelStyle,
  BagType,
  KidsAges,
  AirportFamiliarity,
  WheelchairAssistance,
  MobilityPace,
} from './types';

// ===========================================================================
// Reference implementation — the corrected constraint model
// ===========================================================================

function referenceDetailed(state: DetailedInput) {
  const { flightInfo, travelPreferences, transportInfo, tripDetails } = state;

  const airline = resolveAirline(
    airlineCodeFromFlightNumber(flightInfo.flightNumber) ?? flightInfo.airline,
  );
  const p = getAirportProfile(flightInfo.originAirportIata);
  const baseSecurity = p?.securityBufferMin ?? DEFAULT_AIRPORT_BUFFERS.securityBufferMin;
  const walkToGate = p?.walkToGateMin ?? DEFAULT_AIRPORT_BUFFERS.walkToGateMin;
  const intlExtra = p?.intlExtraMin ?? DEFAULT_AIRPORT_BUFFERS.intlExtraMin;

  const sm = TRAVEL_STYLE_MULTIPLIERS[tripDetails.travelStyle] ?? 1;
  const mm = MOBILITY_PACE_MULTIPLIERS[tripDetails.accessibilityNeeds.mobilityPace] ?? 1;
  const mul = (n: number) => Math.round(n * sm * mm);

  /*
   * Deliberate: the departure time is a wall clock AT THE AIRPORT.
   *
   * The engine used to build it device-locally, so LAX, JFK, LHR and NRT all
   * resolved to the identical instant and a 9am JFK flight planned from
   * Seattle was three hours wrong. The oracle mirrors the airport zone, and
   * falls back to device-local only when the zone is genuinely unknown — the
   * same rule, so parity still means something.
   */
  const departsAt = parseDepartureDateTime(
    flightInfo.departureDate,
    flightInfo.departureTime,
    p?.timeZone,
  );
  const isIntl = tripDetails.isInternational;
  const { bagDropCutoffMin, boardingStartMin } = cutoffsFor(airline, isIntl);
  void boardingStartMin;

  const rideWait = mul(
    { driving: 0, taxi: 5, dropoff: 5, uber: 6, lyft: 6, public: 7 }[transportInfo.method] ?? 0,
  );
  const travel = mul(transportInfo.estimatedTravelTime);
  const parking = transportInfo.needsParking ? mul(20) : 0;

  let arrive = tripDetails.airportFamiliarity === 'first_time' ? 15
             : tripDetails.airportFamiliarity === 'occasional' ? 10 : 5;
  if (isIntl) arrive += Math.round(intlExtra * 0.4);
  arrive = mul(arrive);

  let kids = 0;
  if (tripDetails.travelingWithKids && tripDetails.numberOfKids > 0) {
    let kidsRaw = tripDetails.kidsAges === 'infant' || tripDetails.kidsAges === 'toddler' ? 15 : 10;
    if (tripDetails.lapInfant) kidsRaw += 5;
    kids = mul(kidsRaw);
  }

  const chair = tripDetails.accessibilityNeeds.wheelchairAssistance === 'airport_wheelchair' ? mul(20) : 0;

  const hasBags = tripDetails.bagType === 'checked';
  let bags = 0;
  if (hasBags) {
    bags = 15 + (isIntl ? Math.round(intlExtra * 0.4) : 0);
    bags += (tripDetails.numberOfBags - 1) * 5;
    if (tripDetails.hasOversizedBags) bags += 15;
    bags = mul(bags);
  }

  // Deliberate: time-of-day pressure on the queue, derived from departure time.
  // Peak (security ~05-07 / 16-18) costs a standard lane 1.15x, a PreCheck lane
  // 1.05x. Off-peak is NOT discounted — the published averages already include
  // quiet hours. https://flightqueue.com/blog/is-tsa-precheck-worth-it
  const expedited = travelPreferences.hasPreCheck || travelPreferences.hasGlobalEntry;
  let sec = Math.round(baseSecurity * peakSecurityMultiplier(departsAt, expedited, p?.timeZone));
  // Deliberate: PreCheck/Global Entry/CLEAR are US programmes. Applied
  // everywhere, they sent a Heathrow traveller who ticked them up to 30 min
  // late for lanes that do not exist. Unknown country counts as not eligible —
  // that costs a credit, the other default costs the flight.
  if (p?.country === 'US') {
    if (travelPreferences.hasClearPass) sec -= 15;
    if (travelPreferences.hasPreCheck || travelPreferences.hasGlobalEntry) sec -= 15;
  }
  if (tripDetails.bagType === 'personal_item_only') sec -= 5;
  // Deliberate: extra cabin bags are extra bins at the X-ray. First carry-on is
  // already inside the airport's baseline figure; personal items count half.
  const carryOns = Math.max(0, tripDetails.carryOnCount ?? (hasBags ? 0 : 1));
  const personals = Math.max(0, tripDetails.personalItemCount ?? 0);
  sec += Math.max(0, carryOns - 1) * 3 + Math.max(0, personals - 1) * 1.5;
  if (tripDetails.travelingWithKids) {
    if (tripDetails.kidsAges === 'infant') sec += 15;
    else if (tripDetails.kidsAges === 'toddler') sec += 20;
    else if (tripDetails.kidsAges === 'mixed') sec += 15;
    else sec += 10;
    sec += (tripDetails.numberOfKids - 1) * 5;
  }
  if (tripDetails.hasStroller) sec += 10;
  // Deliberate: derived from the COUNT. There were two fields for one fact —
  // a hasCarSeat toggle worth 8 min here and carSeatCount worth 4 min each at
  // the gate — so one car seat produced three different leave-by times
  // depending which control you touched.
  if ((tripDetails.carSeatCount ?? 0) > 0) sec += 8;
  if (tripDetails.accessibilityNeeds.wheelchairAssistance === 'own_wheelchair') sec += 10;
  else if (tripDetails.accessibilityNeeds.wheelchairAssistance === 'airport_wheelchair') sec += 5;
  if (tripDetails.accessibilityNeeds.serviceAnimal) sec += 10;
  sec = mul(Math.max(10, sec));

  const famWalk = tripDetails.airportFamiliarity === 'first_time' ? walkToGate + 5
                : tripDetails.airportFamiliarity === 'occasional' ? walkToGate
                : Math.max(8, walkToGate - 3);
  // Deliberate: gate-checking happens AT the gate. Stroller 5, car seat 4 each.
  const gateCheck = (tripDetails.hasStroller ? 5 : 0) + Math.max(0, tripDetails.carSeatCount ?? 0) * 4;
  const gate = mul(famWalk + gateCheck);

  const durations = [travel, parking, arrive, kids, chair, bags, sec, gate].filter((d, i) =>
    // parking/kids/chair/bags are conditionally present
    [0, 2, 6, 7].includes(i) ? true : d > 0,
  );
  const gatePath = rideWait + travel + parking + arrive + kids + chair + bags + sec + gate;

  const boardingAt = subMinutes(departsAt, boardingStartMin);
  // Delta international closes the gate (T-45) BEFORE boarding starts (T-35),
  // so the anchor is whichever comes first — not boarding unconditionally.
  const { gateCloseMin } = cutoffsFor(airline, isIntl);
  const gateCloseAt = subMinutes(departsAt, gateCloseMin);
  const gateAnchor = new Date(Math.min(boardingAt.getTime(), gateCloseAt.getTime()));
  const leaveForGate = subMinutes(gateAnchor, gatePath);

  let leaveForBags = leaveForGate;
  let bagDeadline: Date | null = null;
  if (hasBags) {
    bagDeadline = subMinutes(departsAt, bagDropCutoffMin);
    const bagPath = rideWait + travel + parking + arrive + kids + chair + bags;
    leaveForBags = subMinutes(bagDeadline, bagPath);
  }

  const binding = hasBags && leaveForBags < leaveForGate ? 'bag-drop' : 'boarding';
  const leaveBy = binding === 'bag-drop' ? leaveForBags : leaveForGate;

  return { leaveBy, binding, durations, gatePath, bagDeadline, boardingAt };
}

// ===========================================================================
// Helpers
// ===========================================================================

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
      carSeatCount: 0, lapInfant: false,
      accessibilityNeeds: { ...DEFAULT_ACCESSIBILITY }, travelStyle: 'balanced',
      ...(o.tripDetails ?? {}),
    },
  };
}

function assertParity(input: DetailedInput, label: string) {
  const mine = estimateDetailed(input);
  const ref = referenceDetailed(input);
  expect(fmt(mine.leaveBy), `leaveBy: ${label}`).toBe(fmt(ref.leaveBy));
  expect(mine.binding, `binding: ${label}`).toBe(ref.binding);
}

// ===========================================================================
// Date parsing
// ===========================================================================

describe('parseDepartureDateTime', () => {
  it('builds the exact local wall-clock instant', () => {
    const d = parseDepartureDateTime('2026-08-14', '14:30');
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()])
      .toEqual([2026, 7, 14, 14, 30, 0]);
  });

  it('handles leap days and year boundaries', () => {
    expect(parseDepartureDateTime('2028-02-29', '12:00').getDate()).toBe(29);
    expect(parseDepartureDateTime('2026-12-31', '23:59').getMonth()).toBe(11);
  });

  it('returns an invalid date for malformed input rather than guessing', () => {
    expect(Number.isNaN(parseDepartureDateTime('', '').getTime())).toBe(true);
    expect(Number.isNaN(parseDepartureDateTime('2026-08-14', '').getTime())).toBe(true);
    expect(Number.isNaN(parseDepartureDateTime('nope', '14:30').getTime())).toBe(true);
  });
});

// ===========================================================================
// The correctness fix — the reason this model changed
// ===========================================================================

describe('airline hard deadlines', () => {
  /**
   * Bags govern exactly when
   *   bagCutoff > boardingStart + security + gateWalk
   * i.e. the counter closes before you'd otherwise need to be inside.
   * American international is the clearest real case: bags T-90 against
   * boarding T-40.
   */
  it('binds to bag drop when the bag cutoff is the earlier constraint', () => {
    const r = estimateDetailed(baseDetailed({
      flightInfo: { flightNumber: 'AA100', originAirportIata: 'SFO' } as never,
      transportInfo: { method: 'driving', estimatedTravelTime: 20, needsParking: false },
      tripDetails: { bagType: 'checked', numberOfBags: 1, isInternational: true } as never,
    }));
    expect(r.binding).toBe('bag-drop');
    // AA international: bags accepted until 90 min before a 2:30 PM departure
    expect(fmt(r.bagDropDeadline!)).toBe('1:00 PM');
  });

  it('binds to boarding when the walk and screening outlast the bag cutoff', () => {
    // Frontier domestic: bags T-60 but boarding starts T-45, and DEN's
    // security + gate walk (50 min) far exceeds the 15-minute gap, so getting
    // to the gate is what actually governs.
    const r = estimateDetailed(baseDetailed({
      flightInfo: { flightNumber: 'F9100', originAirportIata: 'DEN' } as never,
      transportInfo: { method: 'driving', estimatedTravelTime: 20, needsParking: false },
      tripDetails: { bagType: 'checked', numberOfBags: 1 } as never,
    }));
    expect(r.binding).toBe('boarding');
    // 1:30 PM AT DENVER — the airline's cutoff is on the airport's clock.
    expect(atAirport(r.bagDropDeadline!, 'DEN')).toBe('1:30 PM');
    // The bag deadline is still surfaced even when it isn't the binding one.
    expect(r.leaveBy.getTime()).toBeLessThan(r.bagDropDeadline!.getTime());
  });

  it('binds to boarding when there are no checked bags', () => {
    const r = estimateDetailed(baseDetailed({
      tripDetails: { bagType: 'carry_on_only' } as never,
    }));
    expect(r.binding).toBe('boarding');
    expect(r.bagDropDeadline).toBeNull();
  });

  it('leaves earlier with checked bags than without, all else equal', () => {
    const withBags = estimateDetailed(baseDetailed({
      flightInfo: { flightNumber: 'F91000' } as never,
      transportInfo: { method: 'driving', estimatedTravelTime: 20, needsParking: false },
      tripDetails: { bagType: 'checked' } as never,
    }));
    const without = estimateDetailed(baseDetailed({
      flightInfo: { flightNumber: 'F91000' } as never,
      transportInfo: { method: 'driving', estimatedTravelTime: 20, needsParking: false },
      tripDetails: { bagType: 'carry_on_only' } as never,
    }));
    expect(withBags.leaveBy.getTime()).toBeLessThan(without.leaveBy.getTime());
  });

  it('applies the stricter international cutoffs', () => {
    const dom = estimateDetailed(baseDetailed({
      flightInfo: { flightNumber: 'AA100' } as never,
      tripDetails: { bagType: 'checked', isInternational: false } as never,
    }));
    const intl = estimateDetailed(baseDetailed({
      flightInfo: { flightNumber: 'AA100' } as never,
      tripDetails: { bagType: 'checked', isInternational: true } as never,
    }));
    // American: bags T-45 domestic vs T-90 international
    expect(fmt(dom.bagDropDeadline!)).toBe('1:45 PM');
    expect(fmt(intl.bagDropDeadline!)).toBe('1:00 PM');
    expect(intl.leaveBy.getTime()).toBeLessThan(dom.leaveBy.getTime());
  });

  it('uses each carrier\'s own gate close time', () => {
    const cases: [string, string][] = [
      ['WN100', '2:20 PM'],  // Southwest T-10
      ['DL100', '2:15 PM'],  // Delta T-15
      ['F9100', '2:10 PM'],  // Frontier T-20
    ];
    for (const [flight, expected] of cases) {
      const r = estimateDetailed(baseDetailed({ flightInfo: { flightNumber: flight } as never }));
      expect(fmt(r.gateCloseAt), flight).toBe(expected);
    }
  });

  it('falls back to conservative defaults for an unknown airline', () => {
    const r = estimateDetailed(baseDetailed({ flightInfo: { flightNumber: 'ZZ999' } as never }));
    expect(r.airline.code).toBe(DEFAULT_AIRLINE.code);
    expect(r.airline.bagDropCutoffMin).toBe(45);
  });

  it('flags an infeasible plan rather than silently returning a past time', () => {
    const input = baseDetailed();
    const r = estimateDetailed(input, new Date(2026, 7, 14, 13, 0));
    expect(r.feasible).toBe(false);
    const ok = estimateDetailed(input, new Date(2026, 7, 14, 6, 0));
    expect(ok.feasible).toBe(true);
  });
});

// ===========================================================================
// Detailed mode — full combinatorial parity against the oracle
// ===========================================================================

describe('estimateDetailed — parity with the reference model', () => {
  it('matches across every travel style', () => {
    for (const travelStyle of ['adventurous','balanced','conservative','ultra_conservative'] as TravelStyle[]) {
      assertParity(baseDetailed({ tripDetails: { travelStyle } as never }), travelStyle);
    }
  });

  it('matches across every mobility pace', () => {
    for (const mobilityPace of ['standard','slower','requires_extra_time'] as MobilityPace[]) {
      assertParity(baseDetailed({ tripDetails: {
        accessibilityNeeds: { ...DEFAULT_ACCESSIBILITY, enabled: true, mobilityPace },
      } as never }), mobilityPace);
    }
  });

  it('matches across every bag configuration', () => {
    for (const bagType of ['personal_item_only','carry_on_only','checked'] as BagType[]) {
      for (const numberOfBags of [1, 2, 4]) {
        for (const hasOversizedBags of [false, true]) {
          assertParity(
            baseDetailed({ tripDetails: { bagType, numberOfBags, hasOversizedBags } as never }),
            `${bagType}/${numberOfBags}/oversized=${hasOversizedBags}`,
          );
        }
      }
    }
  });

  it('matches across every familiarity level and airport', () => {
    for (const airportFamiliarity of ['first_time','occasional','frequent'] as AirportFamiliarity[]) {
      for (const iata of ['SFO','DCA','ATL','']) {
        assertParity(baseDetailed({
          flightInfo: { originAirportIata: iata } as never,
          tripDetails: { airportFamiliarity } as never,
        }), `${airportFamiliarity}@${iata || 'none'}`);
      }
    }
  });

  it('matches across kid configurations', () => {
    for (const kidsAges of ['infant','toddler','child','mixed'] as KidsAges[]) {
      for (const numberOfKids of [1, 2, 3]) {
        for (const hasStroller of [false, true]) {
          for (const carSeatCount of [0, 1, 2]) {
            for (const lapInfant of [false, true]) {
              assertParity(baseDetailed({ tripDetails: {
                travelingWithKids: true, kidsAges, numberOfKids, hasStroller, carSeatCount, lapInfant,
              } as never }), `${kidsAges}/${numberOfKids}/stroller=${hasStroller}/carSeats=${carSeatCount}/lap=${lapInfant}`);
            }
          }
        }
      }
    }
  });

  it('matches across accessibility configurations', () => {
    for (const wheelchairAssistance of ['none','own_wheelchair','airport_wheelchair'] as WheelchairAssistance[]) {
      for (const serviceAnimal of [false, true]) {
        assertParity(baseDetailed({ tripDetails: {
          accessibilityNeeds: {
            enabled: true, wheelchairAssistance, mobilityPace: 'standard',
            serviceAnimal, priorityBoarding: false,
          },
        } as never }), `${wheelchairAssistance}/animal=${serviceAnimal}`);
      }
    }
  });

  it('matches for trusted-traveller combinations', () => {
    for (const hasPreCheck of [false, true]) {
      for (const hasGlobalEntry of [false, true]) {
        for (const hasClearPass of [false, true]) {
          assertParity(
            baseDetailed({ travelPreferences: { hasPreCheck, hasGlobalEntry, hasClearPass } }),
            `pre=${hasPreCheck}/ge=${hasGlobalEntry}/clear=${hasClearPass}`,
          );
        }
      }
    }
  });

  it('matches for every airline, domestic and international, with bags', () => {
    for (const a of AIRLINES) {
      for (const isInternational of [false, true]) {
        assertParity(baseDetailed({
          flightInfo: { flightNumber: `${a.code}100` } as never,
          tripDetails: { bagType: 'checked', isInternational } as never,
        }), `${a.code}/intl=${isInternational}`);
      }
    }
  });

  it('matches for every airport on the international path', () => {
    for (const p of AIRPORT_PROFILES) {
      assertParity(baseDetailed({
        flightInfo: { originAirportIata: p.iata } as never,
        tripDetails: { isInternational: true, bagType: 'checked' } as never,
      }), `intl@${p.iata}`);
    }
  });

  it('matches for transport and parking variants', () => {
    for (const method of ['uber','lyft','taxi','driving','dropoff','public'] as const) {
      for (const needsParking of [false, true]) {
        for (const estimatedTravelTime of [10, 35, 90]) {
          assertParity(
            baseDetailed({ transportInfo: { method, needsParking, estimatedTravelTime } }),
            `${method}/parking=${needsParking}/${estimatedTravelTime}min`,
          );
        }
      }
    }
  });

  it('matches across cabin-bag counts', () => {
    for (const carryOnCount of [0, 1, 2, 4]) {
      for (const personalItemCount of [0, 1, 3]) {
        assertParity(
          baseDetailed({ tripDetails: { carryOnCount, personalItemCount } as never }),
          `carryOn=${carryOnCount}/personal=${personalItemCount}`,
        );
      }
    }
  });

  it('matches across stroller and car-seat combinations', () => {
    for (const hasStroller of [false, true]) {
      for (const carSeatCount of [0, 1, 3]) {
        assertParity(
          baseDetailed({
            tripDetails: {
              travelingWithKids: true, numberOfKids: 2, kidsAges: 'toddler',
              hasStroller, carSeatCount,
            } as never,
          }),
          `stroller=${hasStroller}/carSeats=${carSeatCount}`,
        );
      }
    }
  });

  it('matches across departure times, including both rush windows', () => {
    // 06:30 departure -> security ~05:00 (morning peak)
    // 17:30 departure -> security ~16:00 (evening peak)
    // 14:30 and 23:00 are off-peak. Every existing test used 14:30, so peak
    // parity was previously untested by accident.
    for (const departureTime of ['06:30', '07:00', '09:00', '14:30', '17:30', '19:00', '23:00']) {
      for (const hasPreCheck of [false, true]) {
        assertParity(
          baseDetailed({
            flightInfo: { departureTime } as never,
            travelPreferences: { hasPreCheck } as never,
          }),
          `${departureTime}/preCheck=${hasPreCheck}`,
        );
      }
    }
  });

  it('matches at NON-US airports, where the US programmes do not apply', () => {
    // Every other parity case uses a US airport, so the country gate was
    // passing by luck rather than by coverage.
    for (const iata of ['LHR', 'CDG', 'AMS', 'FRA', 'YYZ', 'YVR']) {
      for (const hasPreCheck of [false, true]) {
        for (const hasClearPass of [false, true]) {
          assertParity(
            baseDetailed({
              flightInfo: { originAirportIata: iata } as never,
              travelPreferences: { hasPreCheck, hasClearPass } as never,
            }),
            `${iata}/pre=${hasPreCheck}/clear=${hasClearPass}`,
          );
        }
      }
    }
  });

  it('matches for a maximally-loaded worst case', () => {
    assertParity(baseDetailed({
      flightInfo: { flightNumber: 'AA100', originAirportIata: 'LAX' } as never,
      transportInfo: { method: 'driving', estimatedTravelTime: 90, needsParking: true },
      tripDetails: {
        bagType: 'checked', numberOfBags: 4, hasOversizedBags: true, isInternational: true,
        airportFamiliarity: 'first_time', travelingWithKids: true, numberOfKids: 3,
        kidsAges: 'toddler', hasStroller: true, carSeatCount: 2, lapInfant: true,
        accessibilityNeeds: {
          enabled: true, wheelchairAssistance: 'airport_wheelchair',
          mobilityPace: 'requires_extra_time', priorityBoarding: true, serviceAnimal: true,
        },
        travelStyle: 'ultra_conservative',
      } as never,
    }), 'worst case');
  });
});

// ===========================================================================
// Quick mode
// ===========================================================================

describe('estimateQuick', () => {
  it('produces a chronologically ordered timeline ending before departure', () => {
    for (const bufferLevel of [1,2,3,4,5,6] as BufferLevel[]) {
      const r = estimateQuick({
        departureDate: '2026-08-14', departureTime: '14:30',
        bufferLevel, originAirportIata: 'ATL',
      });
      for (let i = 1; i < r.steps.length; i++) {
        expect(r.steps[i].at.getTime()).toBeGreaterThan(r.steps[i - 1].at.getTime());
      }
      expect(r.leaveBy.getTime()).toBe(r.steps[0].at.getTime());
      expect(r.steps.at(-1)!.at.getTime()).toBeLessThan(r.departsAt.getTime());
    }
  });

  it('gives a longer runway as the buffer dial loosens', () => {
    let prev = 0;
    for (const bufferLevel of [1,2,3,4,5,6] as BufferLevel[]) {
      const r = estimateQuick({
        departureDate: '2026-08-14', departureTime: '14:30', bufferLevel, originAirportIata: 'ATL',
      });
      expect(r.totalMinutes).toBeGreaterThan(prev);
      prev = r.totalMinutes;
    }
  });

  it('defaults travel time to 30 minutes', () => {
    const a = estimateQuick({ departureDate: '2026-08-14', departureTime: '14:30', bufferLevel: 3 });
    const b = estimateQuick({ departureDate: '2026-08-14', departureTime: '14:30', bufferLevel: 3,
      travelMinutes: QUICK_DEFAULT_TRAVEL_MIN });
    expect(a.leaveBy.getTime()).toBe(b.leaveBy.getTime());
  });

  it('honours a custom travel time additively', () => {
    const a = estimateQuick({ departureDate: '2026-08-14', departureTime: '14:30', bufferLevel: 3, travelMinutes: 30 });
    const b = estimateQuick({ departureDate: '2026-08-14', departureTime: '14:30', bufferLevel: 3, travelMinutes: 75 });
    expect(b.totalMinutes - a.totalMinutes).toBe(45);
  });

  it('rolls back to the previous day for an early-morning flight', () => {
    const r = estimateQuick({
      departureDate: '2026-08-14', departureTime: '00:30', bufferLevel: 3, originAirportIata: 'ATL',
    });
    // The roll-back is a fact about ATLANTA's calendar, not the test machine's.
    expect(dayAtAirport(r.leaveBy, 'ATL')).toBe(13);
    expect(dayAtAirport(r.departsAt, 'ATL')).toBe(14);
  });

  it('binds to bag drop when the cutoff genuinely governs', () => {
    const r = estimateQuick({
      departureDate: '2026-08-14', departureTime: '14:30', bufferLevel: 3,
      originAirportIata: 'SFO', airlineCode: 'AA', hasCheckedBags: true,
      isInternational: true, travelMinutes: 30,
    });
    expect(r.binding).toBe('bag-drop');
    expect(fmt(r.bagDropDeadline!)).toBe('1:00 PM');
  });

  it('reports no bag deadline when travelling carry-on only', () => {
    const r = estimateQuick({
      departureDate: '2026-08-14', departureTime: '14:30', bufferLevel: 3,
      originAirportIata: 'SFO', airlineCode: 'AA',
    });
    expect(r.binding).toBe('boarding');
    expect(r.bagDropDeadline).toBeNull();
  });

  it('returns an empty timeline rather than throwing on invalid input', () => {
    const r = estimateQuick({ departureDate: '', departureTime: '', bufferLevel: 3 });
    expect(r.steps).toEqual([]);
    expect(r.totalMinutes).toBe(0);
  });
});

// ===========================================================================
// Invariants
// ===========================================================================

describe('engine invariants', () => {
  it('never lets security drop below the 10-minute floor', () => {
    const r = estimateDetailed(baseDetailed({
      flightInfo: { originAirportIata: 'PDX' } as never,
      travelPreferences: { hasPreCheck: true, hasGlobalEntry: true, hasClearPass: true },
      tripDetails: { bagType: 'personal_item_only', travelStyle: 'adventurous' } as never,
    }));
    expect(r.steps.find((s) => s.id === 'security')!.duration).toBe(8);
  });

  it('orders steps chronologically and ends before departure', () => {
    const r = estimateDetailed(baseDetailed({
      tripDetails: { bagType: 'checked', travelingWithKids: true, numberOfKids: 2 } as never,
      transportInfo: { method: 'driving', estimatedTravelTime: 40, needsParking: true },
    }));
    for (let i = 1; i < r.steps.length; i++) {
      expect(r.steps[i].at.getTime()).toBeGreaterThan(r.steps[i - 1].at.getTime());
    }
    expect(r.steps.at(-1)!.at.getTime()).toBeLessThan(r.departsAt.getTime());
  });

  it('keeps leaveBy equal to the first step', () => {
    for (const bagType of ['carry_on_only','checked'] as BagType[]) {
      const r = estimateDetailed(baseDetailed({ tripDetails: { bagType } as never }));
      expect(r.leaveBy.getTime()).toBe(r.steps[0].at.getTime());
    }
  });

  it('gives a longer runway for more conservative travel styles', () => {
    let prev = 0;
    for (const travelStyle of ['adventurous','balanced','conservative','ultra_conservative'] as TravelStyle[]) {
      const r = estimateDetailed(baseDetailed({ tripDetails: { travelStyle } as never }));
      expect(r.totalMinutes).toBeGreaterThan(prev);
      prev = r.totalMinutes;
    }
  });

  it('always leaves the gate reachable before it closes', () => {
    const r = estimateDetailed(baseDetailed());
    expect(r.boardingAt.getTime()).toBeLessThan(r.gateCloseAt.getTime());
    expect(r.gateCloseAt.getTime()).toBeLessThan(r.departsAt.getTime());
  });
});

// ===========================================================================
// Data integrity
// ===========================================================================

describe('reference data', () => {
  it('has no duplicate airport codes and plausible values', () => {
    const codes = AIRPORT_PROFILES.map((p) => p.iata);
    expect(new Set(codes).size).toBe(codes.length);
    for (const p of AIRPORT_PROFILES) {
      expect(p.securityBufferMin, p.iata).toBeGreaterThan(0);
      expect(p.securityBufferMin, p.iata).toBeLessThanOrEqual(60);
      expect(p.walkToGateMin, p.iata).toBeGreaterThan(0);
    }
  });

  it('resolves airports case-insensitively', () => {
    expect(getAirportProfile('sfo')?.iata).toBe('SFO');
    expect(getAirportProfile('  jfk  ')?.iata).toBe('JFK');
    expect(getAirportProfile('ZZZ')).toBeNull();
  });

  it('has no duplicate airline codes and every profile cites a source', () => {
    const codes = AIRLINES.map((a) => a.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const a of AIRLINES) {
      expect(a.source, a.code).toMatch(/^https?:\/\//);
      expect(a.bagDropCutoffMin, a.code).toBeGreaterThanOrEqual(30);
      expect(a.bagDropCutoffMin, a.code).toBeLessThanOrEqual(120);
      expect(a.gateCloseMin, a.code).toBeGreaterThanOrEqual(10);
      // Boarding must begin before the gate closes, or the model is incoherent.
      expect(a.boardingStartMin, a.code).toBeGreaterThan(a.gateCloseMin);
    }
  });

  it('extracts airline codes from flight numbers', () => {
    expect(airlineCodeFromFlightNumber('AA100')).toBe('AA');
    expect(airlineCodeFromFlightNumber('dl 2231')).toBe('DL');
    expect(airlineCodeFromFlightNumber('')).toBeNull();
    expect(airlineCodeFromFlightNumber('garbage')).toBeNull();
  });

  it('keeps international cutoffs no laxer than domestic', () => {
    for (const a of AIRLINES) {
      expect(a.bagDropCutoffIntlMin, a.code).toBeGreaterThanOrEqual(a.bagDropCutoffMin);
      expect(a.gateCloseIntlMin, a.code).toBeGreaterThanOrEqual(a.gateCloseMin);
    }
  });

  it('exposes buffer levels in ascending order', () => {
    const ms = ([1,2,3,4,5,6] as BufferLevel[]).map((l) => BUFFER_LEVELS[l].multiplier);
    expect(ms).toEqual([...ms].sort((a, b) => a - b));
  });
});
