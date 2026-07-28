/**
 * The departure-timing engine.
 *
 * ## The model
 *
 * An airline enforces TWO independent hard deadlines, and the earlier one
 * governs:
 *
 *   1. **Bag drop** — checked bags must be accepted by T-45 (Delta, United,
 *      American domestic), T-40 (JetBlue), T-50 (Alaska), T-60 (Frontier,
 *      Allegiant), up to T-90 (American international).
 *   2. **The gate** — you must be aboard by gate close (T-10 Southwest,
 *      T-15 most majors, T-45 Delta international), and boarding itself
 *      begins earlier still (T-30 to T-45).
 *
 * The engine computes the latest possible departure-from-home for EACH path
 * and takes the earlier. This matters: a traveller with checked bags on a
 * Frontier flight is governed by a T-60 bag cutoff, not by boarding. Anchoring
 * everything to boarding — as the original prototype did with a flat 30
 * minutes — produces a leave-by time that can be comfortably too late to check
 * a bag, which is how people miss flights.
 *
 * ## What this replaced
 *
 * The prototype worked backwards from a single hardcoded "boarding begins 30
 * minutes before departure" anchor and treated bag drop as an ordinary step in
 * the queue rather than as a deadline. Every constant that describes how long
 * something TAKES (security waits, walk times, kid and accessibility
 * adjustments, travel-style multipliers) is preserved unchanged from that
 * model — those were tuned against real outcomes and remain the best data we
 * have. What changed is which deadline the walk is anchored to.
 *
 * Durations = how long things take (unchanged, tuned).
 * Cutoffs   = when the airline stops accepting you (new, sourced per carrier).
 */

import { subMinutes } from 'date-fns';
import { getAirportProfile, DEFAULT_AIRPORT_BUFFERS } from './airports';
import { getWorldAirport } from './worldAirports';
import { zonedWallClockToInstant, isValidZone } from './zones';
import { transportProfile } from './transport';
import { peakSecurityMultiplier, peakNote } from './peak';
import {
  resolveAirline,
  airlineCodeFromFlightNumber,
  cutoffsFor,
  type AirlineProfile,
} from './airlines';
import type {
  DetailedInput,
  QuickInput,
  TimelineResult,
  TimelineStep,
  BindingConstraint,
  BufferLevel,
  TravelStyle,
  MobilityPace,
} from './types';

// ---------------------------------------------------------------------------
// Duration constants — carried over unchanged from the tuned original
// ---------------------------------------------------------------------------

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

export const MOBILITY_PACE_MULTIPLIERS: Record<MobilityPace, number> = {
  standard: 1.0,
  slower: 1.15,
  requires_extra_time: 1.3,
};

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
 * Explicit construction rather than date-fns `parse` with a `new Date()`
 * reference, which silently inherited "now" for unspecified fields and made
 * results depend on when they ran.
 */
export function parseDepartureDateTime(
  date: string,
  time: string,
  timeZone?: string,
): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);

  if (
    !Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d) ||
    !Number.isFinite(hh) || !Number.isFinite(mm)
  ) {
    return new Date(NaN);
  }

  /**
   * Reject out-of-range components explicitly.
   *
   * `new Date(2026, 12, 45, 99, 99)` does not throw — it rolls over into
   * February 2027 and returns a perfectly valid Date. For this product that
   * is the worst possible failure mode: a typo yields a confident, plausible
   * timeline for the wrong day rather than an error the traveller would
   * notice. Range-check, then verify the constructed date round-trips.
   */
  if (m < 1 || m > 12 || d < 1 || d > 31) return new Date(NaN);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return new Date(NaN);
  if (y < 1970 || y > 9999) return new Date(NaN);

  /*
   * Validate against a DEVICE-local construction first.
   *
   * The round-trip check below catches 31 February and similar roll-overs, and
   * it has to run on a plain local Date — a zoned instant legitimately reads
   * back as a different wall clock, so checking the zoned value would reject
   * every valid time outside the device's zone.
   */
  const local = new Date(y, m - 1, d, hh, mm, 0, 0);
  if (
    local.getFullYear() !== y || local.getMonth() !== m - 1 || local.getDate() !== d ||
    local.getHours() !== hh || local.getMinutes() !== mm
  ) {
    return new Date(NaN);
  }

  /*
   * The departure time is a wall clock AT THE AIRPORT, not on the traveller's
   * phone. Interpreting it device-locally meant a 9am JFK flight planned from
   * Seattle was three hours out — the countdown, the calendar reminder and
   * every step in the timeline. Falls back to device-local only when the zone
   * is genuinely unknown, and the UI says so when that happens.
   */
  if (isValidZone(timeZone)) {
    return zonedWallClockToInstant(y, m, d, hh, mm, timeZone);
  }

  return local;
}

function resolveBuffers(iata?: string | null) {
  // Tuned profile first; fall back to the size-class defaults from the
  // world dataset so 3,271 airports work instead of 35.
  const profile = getAirportProfile(iata) ?? getWorldAirport(iata);
  return {
    profile,
    security: profile?.securityBufferMin ?? DEFAULT_AIRPORT_BUFFERS.securityBufferMin,
    walk: profile?.walkToGateMin ?? DEFAULT_AIRPORT_BUFFERS.walkToGateMin,
    intlExtra: profile?.intlExtraMin ?? DEFAULT_AIRPORT_BUFFERS.intlExtraMin,
  };
}

function emptyResult(departsAt: Date, airline: AirlineProfile): TimelineResult {
  return {
    steps: [],
    leaveBy: departsAt,
    departsAt,
    totalMinutes: 0,
    airport: null,
    airline,
    binding: 'boarding',
    bagDropDeadline: null,
    gateCloseAt: departsAt,
    boardingAt: departsAt,
    transportSigmaMin: 0,
    feasible: true,
    paddingFactor: 1,
  };
}

/**
 * Lay a sequence of durations back from an anchor.
 *
 * Steps arrive in chronological order with their durations; the returned
 * steps carry absolute times and the first one is the leave-by.
 */
interface Leg {
  id: string;
  label: string;
  duration: number;
  icon: TimelineStep['icon'];
  description: string;
}

/**
 * The moment you must already be standing at the gate.
 *
 * Normally boarding starts before the gate closes, so targeting boarding is
 * the stricter goal. But that is not universal: Delta's international gate
 * closes at T-45 while boarding begins at T-35, so anchoring to boarding
 * alone plans an arrival TEN MINUTES AFTER the door has shut — while the UI
 * cheerfully displays the gate-close time in red just below it.
 *
 * Always take whichever comes first.
 */
function gateAnchorFor(boardingAt: Date, gateCloseAt: Date): Date {
  return new Date(Math.min(boardingAt.getTime(), gateCloseAt.getTime()));
}

function layBackwards(anchor: Date, legs: Leg[]): TimelineStep[] {
  const steps: TimelineStep[] = [];
  let cursor = anchor;
  for (let i = legs.length - 1; i >= 0; i--) {
    const leg = legs[i];
    // A leg can never run backwards. Saved trips are restored from
    // localStorage, which anything can write — a negative travel time once
    // produced a leave-by AFTER arriving at the airport.
    leg.duration = Math.max(0, Math.round(leg.duration) || 0);
    cursor = subMinutes(cursor, leg.duration);
    steps.unshift({ ...leg, at: cursor });
  }
  return steps;
}

// ---------------------------------------------------------------------------
// Quick mode
// ---------------------------------------------------------------------------

export function estimateQuick(input: QuickInput): TimelineResult {
  const airline = resolveAirline(input.airlineCode);
  /*
   * Airport first, THEN the departure time — the time is a wall clock at the
   * airport, so it cannot be interpreted before we know which clock it is on.
   * The old order made every departure device-local.
   */
  const { profile, security: baseSecurity, walk: baseWalk } = resolveBuffers(
    input.originAirportIata,
  );
  const departsAt = parseDepartureDateTime(
    input.departureDate,
    input.departureTime,
    profile?.timeZone,
  );
  if (Number.isNaN(departsAt.getTime())) return emptyResult(departsAt, airline);

  const multiplier = BUFFER_LEVELS[input.bufferLevel].multiplier;
  const isIntl = input.isInternational ?? false;
  const { bagDropCutoffMin, gateCloseMin, boardingStartMin } = cutoffsFor(airline, isIntl);

  const rawTravel = input.travelMinutes ?? QUICK_DEFAULT_TRAVEL_MIN;
  const travelMinutes = Number.isFinite(rawTravel) ? Math.max(0, Math.round(rawTravel)) : QUICK_DEFAULT_TRAVEL_MIN;
  const transport = transportProfile(input.transportMethod ?? 'driving');
  const rideWait = Math.round(transport.waitMin * multiplier);
  const arrive = Math.round(QUICK_ARRIVE_MIN * multiplier);
  /**
   * Quick mode gets the same time-of-day pressure as detailed mode.
   *
   * It was missed on the first pass, which mattered more than it sounds:
   * Quick is the DEFAULT mode, so the majority of travellers would have got an
   * un-adjusted queue estimate while the feature looked shipped. Caught by
   * checking the running app rather than the test suite — the parity oracle
   * only covers estimateDetailed, so nothing was failing.
   *
   * Quick mode has no PreCheck question, so it cannot claim the expedited
   * discount: the standard 1.15x is the honest assumption.
   */
  const security = Math.round(baseSecurity * multiplier * peakSecurityMultiplier(departsAt, false, profile?.timeZone));
  const gateWalk = Math.round(baseWalk * multiplier);
  const bagDrop = input.hasCheckedBags ? Math.round(15 * multiplier) : 0;

  const boardingAt = subMinutes(departsAt, boardingStartMin);
  const gateCloseAt = subMinutes(departsAt, gateCloseMin);
  const bagDropDeadline = input.hasCheckedBags
    ? subMinutes(departsAt, bagDropCutoffMin)
    : null;

  // Path A — reach the gate before boarding starts.
  const gateLegs: Leg[] = [
    ...(rideWait
      ? [{ id: 'ride_wait', label: 'Wait for your ride', duration: rideWait,
           icon: 'car' as const, description: transport.note }]
      : []),
    { id: 'travel', label: transport.stepLabel, duration: travelMinutes, icon: 'home',
      description: `~${travelMinutes} min to the airport` },
    { id: 'arrive', label: 'Arrive at the airport', duration: arrive, icon: 'clock',
      description: 'Get inside and oriented' },
    ...(input.hasCheckedBags
      ? [{ id: 'bags', label: 'Check bags', duration: bagDrop, icon: 'luggage' as const,
           description: 'Drop your checked bags' }]
      : []),
    { id: 'security', label: 'Clear security', duration: security, icon: 'security',
      description: profile
        ? `${profile.country === 'US' ? 'TSA' : 'Security'} screening · tuned for ${profile.iata}`
        : 'Security screening' },
    { id: 'gate', label: 'Reach your gate', duration: gateWalk, icon: 'coffee',
      description: 'Restroom, snacks, or a breath' },
  ];
  const gatePathMinutes = gateLegs.reduce((a, l) => a + l.duration, 0);
  const leaveForGate = subMinutes(gateAnchorFor(boardingAt, gateCloseAt), gatePathMinutes);

  // Path B — get the bag accepted before the counter cuts off.
  let leaveForBags = leaveForGate;
  if (bagDropDeadline) {
    // rideWait belongs here too. Omitting it would under-count the journey to
    // the COUNTER while counting it for the gate, so a rideshare traveller
    // with checked bags would be sent to a bag drop that has already shut.
    const bagPathMinutes = rideWait + travelMinutes + arrive + bagDrop;
    leaveForBags = subMinutes(bagDropDeadline, bagPathMinutes);
  }

  const binding: BindingConstraint =
    bagDropDeadline && leaveForBags < leaveForGate ? 'bag-drop' : 'boarding';
  const anchor = binding === 'bag-drop' ? leaveForBags : leaveForGate;

  // Lay the display timeline forward from whichever constraint actually binds,
  // so the steps shown always add up to the leave-by time given.
  const steps = layBackwards(
    new Date(anchor.getTime() + gatePathMinutes * 60000),
    gateLegs,
  );

  return {
    steps,
    leaveBy: anchor,
    departsAt,
    totalMinutes: Math.round((departsAt.getTime() - anchor.getTime()) / 60000),
    airport: profile,
    timeZone: profile?.timeZone,
    airline,
    binding,
    bagDropDeadline,
    gateCloseAt,
    boardingAt,
    transportSigmaMin: transport.sigmaMin,
    feasible: true,
    paddingFactor: multiplier,
  };
}

// ---------------------------------------------------------------------------
// Detailed mode
// ---------------------------------------------------------------------------

export function estimateDetailed(input: DetailedInput, now?: Date): TimelineResult {
  const { flightInfo, travelPreferences, transportInfo, tripDetails } = input;

  const airline = resolveAirline(
    airlineCodeFromFlightNumber(flightInfo.flightNumber) ?? flightInfo.airline,
  );

  const { profile, security: baseSecurity, walk: walkToGate, intlExtra } =
    resolveBuffers(flightInfo.originAirportIata);

  // Airport first: the departure is a wall clock AT THE AIRPORT.
  const departsAt = parseDepartureDateTime(
    flightInfo.departureDate,
    flightInfo.departureTime,
    profile?.timeZone,
  );
  if (Number.isNaN(departsAt.getTime())) return emptyResult(departsAt, airline);

  const styleMultiplier = TRAVEL_STYLE_MULTIPLIERS[tripDetails.travelStyle] ?? 1.0;
  const mobilityMultiplier =
    MOBILITY_PACE_MULTIPLIERS[tripDetails.accessibilityNeeds.mobilityPace] ?? 1.0;
  /**
   * Every duration in the model passes through here, so this is the one place
   * to guarantee a finite, non-negative whole number of minutes. Saved trips
   * are restored from localStorage — which anything can write — and a NaN or
   * negative travel time propagated into an Invalid Date leave-by, or a plan
   * that ran backwards.
   */
  const applyMultiplier = (minutes: number) => {
    const safe = Number.isFinite(minutes) ? Math.max(0, minutes) : 0;
    return Math.round(safe * styleMultiplier * mobilityMultiplier);
  };

  const isIntl = tripDetails.isInternational;
  const { bagDropCutoffMin, gateCloseMin, boardingStartMin } = cutoffsFor(airline, isIntl);

  const boardingAt = subMinutes(departsAt, boardingStartMin);
  const gateCloseAt = subMinutes(departsAt, gateCloseMin);
  const hasCheckedBags = tripDetails.bagType === 'checked';
  const bagDropDeadline = hasCheckedBags ? subMinutes(departsAt, bagDropCutoffMin) : null;

  // --- durations (all preserved from the tuned original) -------------------

  const travelTime = applyMultiplier(transportInfo.estimatedTravelTime);
  const parkingTime = transportInfo.needsParking ? applyMultiplier(20) : 0;

  let arrivalBuffer =
    tripDetails.airportFamiliarity === 'first_time' ? 15
    : tripDetails.airportFamiliarity === 'occasional' ? 10
    : 5;
  if (isIntl) arrivalBuffer += Math.round(intlExtra * 0.4);
  arrivalBuffer = applyMultiplier(arrivalBuffer);

  let kidsBuffer = 0;
  if (tripDetails.travelingWithKids && tripDetails.numberOfKids > 0) {
    kidsBuffer = tripDetails.kidsAges === 'infant' || tripDetails.kidsAges === 'toddler' ? 15 : 10;
    /**
     * A lap infant has no boarding pass of their own — the gate agent has to
     * verify age (birth certificate or passport) and issue a lap-child slip
     * before boarding, on top of the usual settling-in time. An infant with
     * their own seat skips that step.
     */
    if (tripDetails.lapInfant) kidsBuffer += 5;
    kidsBuffer = applyMultiplier(kidsBuffer);
  }

  /**
   * Extra cabin bags cost time at the X-ray, not at the counter.
   *
   * The first cabin bag is already inside the airport's baseline security
   * figure. Each additional one is another bin to load, push through and
   * repack on the far side. Personal items are cheaper — they usually go in
   * with the cabin bag rather than claiming a bin of their own — so they are
   * counted at roughly half.
   *
   * This is why the old single-enum question was wrong: "carry-on" described a
   * family of four with eight bins between them exactly as it described one
   * person with a backpack.
   */
  const carryOns = Math.max(0, tripDetails.carryOnCount ?? (hasCheckedBags ? 0 : 1));
  const personalItems = Math.max(0, tripDetails.personalItemCount ?? 0);
  const extraBinMinutes = Math.max(0, carryOns - 1) * 3 + Math.max(0, personalItems - 1) * 1.5;

  let bagTime = 0;
  if (hasCheckedBags) {
    bagTime = 15 + (isIntl ? Math.round(intlExtra * 0.4) : 0);
    bagTime += (tripDetails.numberOfBags - 1) * 5;
    if (tripDetails.hasOversizedBags) bagTime += 15;
    bagTime = applyMultiplier(bagTime);
  }

  const wheelchairTime =
    tripDetails.accessibilityNeeds.wheelchairAssistance === 'airport_wheelchair'
      ? applyMultiplier(20)
      : 0;

  /**
   * Time-of-day pressure, derived rather than asked.
   *
   * Applied to the airport's BASELINE figure before the personal adjustments
   * below, because the rush inflates the queue itself — it does not make your
   * PreCheck membership or your stroller worth more or less.
   */
  const expedited = travelPreferences.hasPreCheck || travelPreferences.hasGlobalEntry;
  const peakMultiplier = peakSecurityMultiplier(departsAt, expedited, profile?.timeZone);

  let securityTime = Math.round(baseSecurity * peakMultiplier);
  /*
   * PreCheck, Global Entry and CLEAR are US programmes.
   *
   * These credits were applied everywhere, so a traveller departing Heathrow
   * who ticked PreCheck and CLEAR left up to 30 minutes late for lanes that do
   * not exist there. LHR, CDG, AMS, FRA, YYZ and YVR are all hand-tuned
   * airports, so this was not confined to the long tail.
   *
   * An unknown country is treated as NOT eligible. That costs a US traveller at
   * an unlisted airport a credit they had earned — they leave earlier than
   * necessary — which is the survivable direction. The other default sends
   * someone to a gate that has closed.
   */
  const usDeparture = profile?.country === 'US';
  if (usDeparture) {
    if (travelPreferences.hasClearPass) securityTime -= 15;
    if (travelPreferences.hasPreCheck || travelPreferences.hasGlobalEntry) securityTime -= 15;
  }
  if (tripDetails.bagType === 'personal_item_only') securityTime -= 5;
  securityTime += extraBinMinutes;
  if (tripDetails.travelingWithKids) {
    if (tripDetails.kidsAges === 'infant') securityTime += 15;
    else if (tripDetails.kidsAges === 'toddler') securityTime += 20;
    else if (tripDetails.kidsAges === 'mixed') securityTime += 15;
    else securityTime += 10;
    securityTime += (tripDetails.numberOfKids - 1) * 5;
  }
  if (tripDetails.hasStroller) securityTime += 10;
  /**
   * A car seat is a rigid item too large for the belt in one piece, so it
   * goes through the same fold-and-hand-inspect lane as a stroller — a beat
   * faster because there is nothing to unfold. Independent of stroller/kids
   * flags, same as hasStroller above: it can be carried by itself.
   */
  /*
   * Derived from the COUNT, never a separate toggle.
   *
   * There were two fields for one fact: a hasCarSeat toggle adding 8 min here
   * and carSeatCount adding 4 min each at the gate. One physical car seat
   * produced three different leave-by times depending which control you
   * touched, and the count-only path silently dropped 8 minutes AGAINST the
   * traveller. Both costs are real — a bulky item is screened here and tagged
   * at the jet bridge — so both stay, but they now read from one number.
   */
  if ((tripDetails.carSeatCount ?? 0) > 0) securityTime += 8;
  if (tripDetails.accessibilityNeeds.wheelchairAssistance === 'own_wheelchair') securityTime += 10;
  else if (tripDetails.accessibilityNeeds.wheelchairAssistance === 'airport_wheelchair') securityTime += 5;
  if (tripDetails.accessibilityNeeds.serviceAnimal) securityTime += 10;
  securityTime = applyMultiplier(Math.max(SECURITY_FLOOR_MIN, securityTime));

  const familiarityWalk =
    tripDetails.airportFamiliarity === 'first_time' ? walkToGate + 5
    : tripDetails.airportFamiliarity === 'occasional' ? walkToGate
    : Math.max(8, walkToGate - 3);
  /**
   * Gate-checking costs time AT THE GATE, which is where it actually happens.
   *
   * A stroller is wheeled to the jet bridge, collapsed, tagged and handed over;
   * a car seat has to be tagged too. Neither is captured by the security
   * adjustment above, which prices getting the thing through the X-ray, not
   * surrendering it afterwards.
   *
   * Deliberately NOT modelled: a lap infant forcing a check-in counter visit
   * and so making the bag-drop cutoff bind with no checked bags. That was the
   * hypothesis, and the evidence did not support it as a general rule —
   * American allows adding a lap infant online and Southwest allows it at a
   * kiosk. It may hold for some international itineraries, but not tightly
   * enough to source, and inventing a constraint would move real people's
   * leave-by times on a guess.
   */
  const gateCheckMinutes =
    (tripDetails.hasStroller ? 5 : 0) + Math.max(0, tripDetails.carSeatCount ?? 0) * 4;
  const gateBuffer = applyMultiplier(familiarityWalk + gateCheckMinutes);

  let securityDescription = travelPreferences.hasPreCheck
    ? 'PreCheck lane'
    : tripDetails.travelingWithKids ? 'Family lane available' : 'Standard security line';
  if (tripDetails.accessibilityNeeds.serviceAnimal) securityDescription += ' • Service animal screening';
  const rushNote = peakNote(departsAt, expedited, profile?.timeZone);
  if (rushNote) securityDescription += ' • Peak hours';

  // --- the ordered journey -------------------------------------------------

  /**
   * How you travel used to change only this label — same minutes, same spread,
   * whether you drove yourself or waited on a rideshare. The wait is now a leg
   * of its own so it appears in the timeline instead of hiding inside "travel
   * time", which is a number the traveller supplied about the DRIVE, not about
   * standing on the pavement first.
   */
  const transport = transportProfile(transportInfo.method);
  const rideWait = applyMultiplier(transport.waitMin);

  const legs: Leg[] = [
    ...(rideWait
      ? [{ id: 'ride_wait', label: 'Wait for your ride', duration: rideWait,
          icon: 'car' as const, description: transport.note }]
      : []),
    { id: 'travel',
      label: transport.stepLabel,
      duration: travelTime, icon: 'car', description: `${travelTime} min to the airport` },
    ...(parkingTime ? [{ id: 'parking', label: 'Park & shuttle', duration: parkingTime,
      icon: 'parking' as const, description: 'Park and ride the shuttle to the terminal' }] : []),
    { id: 'arrive', label: 'Arrive at the airport', duration: arrivalBuffer, icon: 'clock',
      description: 'Enter the terminal and get oriented' },
    ...(kidsBuffer ? [{ id: 'kids_prep', label: 'Kids prep time', duration: kidsBuffer,
      icon: 'baby' as const, description: 'Bathroom break, snacks, settling in' }] : []),
    ...(wheelchairTime ? [{ id: 'wheelchair', label: 'Request wheelchair', duration: wheelchairTime,
      icon: 'accessibility' as const, description: 'Request assistance at the check-in counter' }] : []),
    ...(bagTime ? [{ id: 'bags', label: 'Check bags', duration: bagTime, icon: 'luggage' as const,
      description: `Drop off ${tripDetails.numberOfBags} checked bag${tripDetails.numberOfBags > 1 ? 's' : ''}` +
                   (tripDetails.hasOversizedBags ? ' (incl. oversized)' : '') }] : []),
    { id: 'security', label: 'Clear security', duration: securityTime, icon: 'security',
      description: securityDescription },
    { id: 'gate', label: 'Reach your gate', duration: gateBuffer, icon: 'coffee',
      description: 'Finding the gate, restroom, snacks' },
  ];

  // Path A — everything, anchored to whichever of boarding/gate-close is first.
  const gatePathMinutes = legs.reduce((a, l) => a + l.duration, 0);
  const leaveForGate = subMinutes(gateAnchorFor(boardingAt, gateCloseAt), gatePathMinutes);

  // Path B — up to and including bag drop, anchored to the bag cutoff.
  let leaveForBags = leaveForGate;
  if (bagDropDeadline) {
    const bagIdx = legs.findIndex((l) => l.id === 'bags');
    const bagPathMinutes = legs.slice(0, bagIdx + 1).reduce((a, l) => a + l.duration, 0);
    leaveForBags = subMinutes(bagDropDeadline, bagPathMinutes);
  }

  const binding: BindingConstraint =
    bagDropDeadline && leaveForBags < leaveForGate ? 'bag-drop' : 'boarding';
  const leaveBy = binding === 'bag-drop' ? leaveForBags : leaveForGate;

  const steps = layBackwards(
    new Date(leaveBy.getTime() + gatePathMinutes * 60000),
    legs,
  );

  return {
    steps,
    leaveBy,
    departsAt,
    totalMinutes: Math.round((departsAt.getTime() - leaveBy.getTime()) / 60000),
    airport: profile,
    timeZone: profile?.timeZone,
    airline,
    binding,
    bagDropDeadline,
    gateCloseAt,
    boardingAt,
    transportSigmaMin: transport.sigmaMin,
    feasible: now ? leaveBy.getTime() >= now.getTime() : true,
    paddingFactor: styleMultiplier * mobilityMultiplier,
  };
}
