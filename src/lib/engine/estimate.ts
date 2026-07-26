/**
 * The departure-timing engine.
 *
 * This is a faithful port of the arithmetic that previously lived inside two
 * React components in the Lovable prototype (Timeline.tsx for detailed mode,
 * SimpleMode.tsx for quick mode). Every constant, multiplier, threshold and
 * rounding step is preserved exactly — the tests in estimate.test.ts lock that
 * parity down.
 *
 * What changed is structure, not numbers:
 *   - the math is pure and returns Dates, not pre-formatted strings
 *   - `leaveBy` falls out of the same walk that builds the steps, instead of
 *     being recomputed by a second, separately-maintained expression
 *   - nothing here touches React, the DOM, or the clock
 *
 * Do not "tidy" the constants. They are tuned to keep travellers from missing
 * flights, and the asymmetry of that error is the whole point.
 */

import { subMinutes } from 'date-fns';
import {
  getAirportProfile,
  DEFAULT_AIRPORT_BUFFERS,
  type AirportProfile,
} from './airports';
import type {
  DetailedInput,
  QuickInput,
  TimelineResult,
  TimelineStep,
  BufferLevel,
  TravelStyle,
  MobilityPace,
} from './types';

// ---------------------------------------------------------------------------
// Tuning constants — ported verbatim
// ---------------------------------------------------------------------------

/** Detailed mode: how much padding the traveller's chosen style applies. */
export const TRAVEL_STYLE_MULTIPLIERS: Record<TravelStyle, number> = {
  adventurous: 0.75,
  balanced: 1.0,
  conservative: 1.25,
  ultra_conservative: 1.5,
};

export const TRAVEL_STYLE_LABELS: Record<TravelStyle, string> = {
  adventurous: 'Adventurous',
  balanced: 'Balanced',
  conservative: 'Conservative',
  ultra_conservative: 'Ultra Safe',
};

/** Detailed mode: pace adjustment stacked on top of travel style. */
export const MOBILITY_PACE_MULTIPLIERS: Record<MobilityPace, number> = {
  standard: 1.0,
  slower: 1.15,
  requires_extra_time: 1.3,
};

/** Quick mode: the 1–6 buffer dial. */
export const BUFFER_LEVELS: Record<
  BufferLevel,
  { label: string; description: string; multiplier: number }
> = {
  1: { label: 'Cutting it close', description: 'Minimum time, no delays allowed', multiplier: 0.6 },
  2: { label: 'Tight schedule', description: 'Light buffer for minor delays', multiplier: 0.75 },
  3: { label: 'Standard', description: 'Recommended for most travelers', multiplier: 1 },
  4: { label: 'Comfortable', description: 'Extra time for peace of mind', multiplier: 1.25 },
  5: { label: 'Relaxed', description: 'Plenty of time to spare', multiplier: 1.5 },
  6: { label: 'Maximum buffer', description: 'Arrive early, no stress at all', multiplier: 1.75 },
};

/** Minutes before departure that boarding begins, before any multiplier. */
const BASE_BOARDING_MIN = 30;

/** Quick mode's fixed "get oriented in the terminal" allowance. */
const QUICK_ARRIVE_MIN = 10;

/** Quick mode's default door-to-terminal travel time. */
export const QUICK_DEFAULT_TRAVEL_MIN = 30;

/** Security time never drops below this, however many perks stack up. */
const SECURITY_FLOOR_MIN = 10;

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/**
 * Parse a YYYY-MM-DD + HH:mm pair into a local-time Date.
 *
 * The prototype used date-fns `parse` with a reference of `new Date()`, which
 * silently inherited "now" for any field the format string didn't cover and
 * made the result depend on when it ran. Constructing the Date explicitly is
 * deterministic and produces the same local wall-clock instant.
 */
export function parseDepartureDateTime(date: string, time: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);

  if (
    !Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d) ||
    !Number.isFinite(hh) || !Number.isFinite(mm)
  ) {
    return new Date(NaN);
  }
  return new Date(y, m - 1, d, hh, mm, 0, 0);
}

function resolveBuffers(iata?: string | null): {
  profile: AirportProfile | null;
  security: number;
  walk: number;
  intlExtra: number;
} {
  const profile = getAirportProfile(iata);
  return {
    profile,
    security: profile?.securityBufferMin ?? DEFAULT_AIRPORT_BUFFERS.securityBufferMin,
    walk: profile?.walkToGateMin ?? DEFAULT_AIRPORT_BUFFERS.walkToGateMin,
    intlExtra: profile?.intlExtraMin ?? DEFAULT_AIRPORT_BUFFERS.intlExtraMin,
  };
}

function finish(
  steps: TimelineStep[],
  departsAt: Date,
  airport: AirportProfile | null,
): TimelineResult {
  const leaveBy = steps.length ? steps[0].at : departsAt;
  return {
    steps,
    leaveBy,
    departsAt,
    totalMinutes: Math.round((departsAt.getTime() - leaveBy.getTime()) / 60000),
    airport,
  };
}

// ---------------------------------------------------------------------------
// Quick mode
// ---------------------------------------------------------------------------

/**
 * Quick mode: date, time, a buffer dial, and optionally an airport.
 *
 * Walks backwards from departure exactly as the prototype did:
 *   boarding(30) → gate walk → security → arrive(10) → travel
 * with every leg except travel scaled by the buffer multiplier.
 */
export function estimateQuick(input: QuickInput): TimelineResult {
  const departsAt = parseDepartureDateTime(input.departureDate, input.departureTime);
  if (Number.isNaN(departsAt.getTime())) {
    return { steps: [], leaveBy: departsAt, departsAt, totalMinutes: 0, airport: null };
  }

  const multiplier = BUFFER_LEVELS[input.bufferLevel].multiplier;
  const { profile, security: baseSecurity, walk: baseWalk } = resolveBuffers(
    input.originAirportIata,
  );

  const travelMinutes = input.travelMinutes ?? QUICK_DEFAULT_TRAVEL_MIN;

  const steps: TimelineStep[] = [];
  let cursor = departsAt;

  const boarding = Math.round(BASE_BOARDING_MIN * multiplier);
  cursor = subMinutes(cursor, boarding);
  steps.unshift({
    id: 'boarding',
    label: 'Boarding begins',
    at: cursor,
    duration: boarding,
    icon: 'plane',
    description: 'Be at your gate, ready to board',
  });

  const gate = Math.round(baseWalk * multiplier);
  cursor = subMinutes(cursor, gate);
  steps.unshift({
    id: 'gate',
    label: 'Reach your gate',
    at: cursor,
    duration: gate,
    icon: 'coffee',
    description: 'Restroom, snacks, or just a breath',
  });

  const securityMin = Math.round(baseSecurity * multiplier);
  cursor = subMinutes(cursor, securityMin);
  steps.unshift({
    id: 'security',
    label: 'Clear security',
    at: cursor,
    duration: securityMin,
    icon: 'security',
    description: profile
      ? `TSA screening · tuned for ${profile.iata}`
      : 'TSA screening and security',
  });

  const arrive = Math.round(QUICK_ARRIVE_MIN * multiplier);
  cursor = subMinutes(cursor, arrive);
  steps.unshift({
    id: 'arrive',
    label: 'Arrive at the airport',
    at: cursor,
    duration: arrive,
    icon: 'clock',
    description: 'Get inside and oriented',
  });

  cursor = subMinutes(cursor, travelMinutes);
  steps.unshift({
    id: 'travel',
    label: 'Leave home',
    at: cursor,
    duration: travelMinutes,
    icon: 'home',
    description: `~${travelMinutes} min to the airport`,
  });

  return finish(steps, departsAt, profile);
}

// ---------------------------------------------------------------------------
// Detailed mode
// ---------------------------------------------------------------------------

/**
 * Detailed mode: the full model — bags, kids, accessibility, transport,
 * familiarity, PreCheck/Clear, international, and travel style.
 *
 * Backwards walk, matching the prototype step for step:
 *   boarding → gate buffer → security → [wheelchair] → [bags] → [kids prep]
 *   → arrive → [parking] → travel
 */
export function estimateDetailed(input: DetailedInput): TimelineResult {
  const { flightInfo, travelPreferences, transportInfo, tripDetails } = input;

  const departsAt = parseDepartureDateTime(
    flightInfo.departureDate,
    flightInfo.departureTime,
  );
  if (Number.isNaN(departsAt.getTime())) {
    return { steps: [], leaveBy: departsAt, departsAt, totalMinutes: 0, airport: null };
  }

  const {
    profile,
    security: baseSecurity,
    walk: walkToGate,
    intlExtra,
  } = resolveBuffers(flightInfo.originAirportIata);

  const styleMultiplier = TRAVEL_STYLE_MULTIPLIERS[tripDetails.travelStyle] ?? 1.0;
  const mobilityMultiplier =
    MOBILITY_PACE_MULTIPLIERS[tripDetails.accessibilityNeeds.mobilityPace] ?? 1.0;

  const applyMultiplier = (minutes: number) =>
    Math.round(minutes * styleMultiplier * mobilityMultiplier);

  const steps: TimelineStep[] = [];
  let cursor = departsAt;

  // --- Boarding ------------------------------------------------------------
  const boarding = applyMultiplier(BASE_BOARDING_MIN);
  cursor = subMinutes(cursor, boarding);
  steps.unshift({
    id: 'boarding',
    label: 'Boarding begins',
    at: cursor,
    duration: boarding,
    icon: 'plane',
    description: tripDetails.accessibilityNeeds.priorityBoarding
      ? 'Priority boarding — board early with assistance'
      : 'Be at the gate, ready to board',
  });

  // --- Gate buffer (familiarity-adjusted walk) -----------------------------
  const familiarityWalk =
    tripDetails.airportFamiliarity === 'first_time'
      ? walkToGate + 5
      : tripDetails.airportFamiliarity === 'occasional'
        ? walkToGate
        : Math.max(8, walkToGate - 3);

  const gateBuffer = applyMultiplier(familiarityWalk);
  cursor = subMinutes(cursor, gateBuffer);
  steps.unshift({
    id: 'gate',
    label: 'Reach your gate',
    at: cursor,
    duration: gateBuffer,
    icon: 'coffee',
    description: 'Finding the gate, restroom, snacks',
  });

  // --- Security ------------------------------------------------------------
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

  securityTime = applyMultiplier(Math.max(SECURITY_FLOOR_MIN, securityTime));

  cursor = subMinutes(cursor, securityTime);

  let securityDescription = travelPreferences.hasPreCheck
    ? 'PreCheck lane'
    : tripDetails.travelingWithKids
      ? 'Family lane available'
      : 'Standard security line';
  if (tripDetails.accessibilityNeeds.serviceAnimal) {
    securityDescription += ' • Service animal screening';
  }

  steps.unshift({
    id: 'security',
    label: 'Clear security',
    at: cursor,
    duration: securityTime,
    icon: 'security',
    description: securityDescription,
  });

  // --- Wheelchair request --------------------------------------------------
  if (tripDetails.accessibilityNeeds.wheelchairAssistance === 'airport_wheelchair') {
    const wheelchairTime = applyMultiplier(20);
    cursor = subMinutes(cursor, wheelchairTime);
    steps.unshift({
      id: 'wheelchair',
      label: 'Request wheelchair',
      at: cursor,
      duration: wheelchairTime,
      icon: 'accessibility',
      description: 'Request assistance at the check-in counter',
    });
  }

  // --- Checked bags --------------------------------------------------------
  if (tripDetails.bagType === 'checked') {
    let bagTime = 15 + (tripDetails.isInternational ? Math.round(intlExtra * 0.4) : 0);
    bagTime += (tripDetails.numberOfBags - 1) * 5;
    if (tripDetails.hasOversizedBags) bagTime += 15;
    bagTime = applyMultiplier(bagTime);
    cursor = subMinutes(cursor, bagTime);

    let bagDescription = `Drop off ${tripDetails.numberOfBags} checked bag${
      tripDetails.numberOfBags > 1 ? 's' : ''
    }`;
    if (tripDetails.hasOversizedBags) bagDescription += ' (incl. oversized)';

    steps.unshift({
      id: 'bags',
      label: 'Check bags',
      at: cursor,
      duration: bagTime,
      icon: 'luggage',
      description: bagDescription,
    });
  }

  // --- Kids prep -----------------------------------------------------------
  if (tripDetails.travelingWithKids && tripDetails.numberOfKids > 0) {
    let kidsBuffer = 10;
    if (tripDetails.kidsAges === 'infant' || tripDetails.kidsAges === 'toddler') {
      kidsBuffer = 15;
    }
    kidsBuffer = applyMultiplier(kidsBuffer);
    cursor = subMinutes(cursor, kidsBuffer);
    steps.unshift({
      id: 'kids_prep',
      label: 'Kids prep time',
      at: cursor,
      duration: kidsBuffer,
      icon: 'baby',
      description: 'Bathroom break, snacks, settling in',
    });
  }

  // --- Arrive at airport ---------------------------------------------------
  let arrivalBuffer =
    tripDetails.airportFamiliarity === 'first_time'
      ? 15
      : tripDetails.airportFamiliarity === 'occasional'
        ? 10
        : 5;
  if (tripDetails.isInternational) arrivalBuffer += Math.round(intlExtra * 0.4);
  arrivalBuffer = applyMultiplier(arrivalBuffer);
  cursor = subMinutes(cursor, arrivalBuffer);
  steps.unshift({
    id: 'arrive',
    label: 'Arrive at the airport',
    at: cursor,
    duration: arrivalBuffer,
    icon: 'clock',
    description: 'Enter the terminal and get oriented',
  });

  // --- Parking -------------------------------------------------------------
  if (transportInfo.needsParking) {
    const parkingTime = applyMultiplier(20);
    cursor = subMinutes(cursor, parkingTime);
    steps.unshift({
      id: 'parking',
      label: 'Park & shuttle',
      at: cursor,
      duration: parkingTime,
      icon: 'parking',
      description: 'Park and ride the shuttle to the terminal',
    });
  }

  // --- Travel to airport ---------------------------------------------------
  const travelTime = applyMultiplier(transportInfo.estimatedTravelTime);
  cursor = subMinutes(cursor, travelTime);
  steps.unshift({
    id: 'travel',
    label:
      transportInfo.method === 'uber' || transportInfo.method === 'lyft'
        ? 'Get picked up'
        : transportInfo.method === 'driving'
          ? 'Leave home'
          : transportInfo.method === 'dropoff'
            ? 'Get dropped off'
            : 'Depart for the airport',
    at: cursor,
    duration: travelTime,
    icon: 'car',
    description: `${travelTime} min to the airport`,
  });

  return finish(steps, departsAt, profile);
}
