/**
 * Domain types for the departure-timing engine.
 *
 * Ported from the original prototype's src/types/flight.ts, with the
 * view-layer concerns stripped out. Everything here is serializable.
 */

export type TransportMethod =
  | 'uber'
  | 'lyft'
  | 'taxi'
  | 'driving'
  | 'dropoff'
  | 'public';

export type BagType = 'personal_item_only' | 'carry_on_only' | 'checked';

export type AirportFamiliarity = 'first_time' | 'occasional' | 'frequent';

export type KidsAges = 'infant' | 'toddler' | 'child' | 'mixed';

export type WheelchairAssistance = 'none' | 'own_wheelchair' | 'airport_wheelchair';

export type MobilityPace = 'standard' | 'slower' | 'requires_extra_time';

export type TravelStyle =
  | 'adventurous'
  | 'balanced'
  | 'conservative'
  | 'ultra_conservative';

/** Quick-mode buffer dial, 1 (tightest) through 6 (most padded). */
export type BufferLevel = 1 | 2 | 3 | 4 | 5 | 6;

export interface FlightInfo {
  flightNumber: string;
  /** HH:mm, 24-hour. */
  departureTime: string;
  /** YYYY-MM-DD. */
  departureDate: string;
  airline?: string;
  destination?: string;
  terminal?: string;
  /** IATA code of the origin airport (e.g. SFO). Drives airport-aware timing. */
  originAirportIata?: string;
}

export interface TravelPreferences {
  hasPreCheck: boolean;
  hasGlobalEntry: boolean;
  hasClearPass: boolean;
}

export interface TransportInfo {
  method: TransportMethod;
  /** Door-to-terminal travel time in minutes. */
  estimatedTravelTime: number;
  needsParking: boolean;
}

export interface AccessibilityNeeds {
  enabled: boolean;
  wheelchairAssistance: WheelchairAssistance;
  mobilityPace: MobilityPace;
  priorityBoarding: boolean;
  serviceAnimal: boolean;
}

export interface TripDetails {
  /**
   * Derived from the counts below, never asked for directly any more.
   *
   * A single enum could not describe the ordinary case of a carry-on AND a
   * checked bag — the traveller had to pick the one that felt most true, and
   * the model then priced only that one.
   */
  bagType: BagType;
  /** Checked bags. Drives the bag-drop leg and the T-45-ish counter cutoff. */
  numberOfBags: number;
  /**
   * Cabin bags, counted separately.
   *
   * Two people with "carry-on" can mean one backpack or a roller plus a laptop
   * bag per person, and that is two more bins through the X-ray. Optional so
   * trips saved before this existed still load.
   */
  carryOnCount?: number;
  /** Personal items — under-seat only. Cheapest to screen. */
  personalItemCount?: number;
  hasOversizedBags: boolean;
  isInternational: boolean;
  airportFamiliarity: AirportFamiliarity;
  travelingWithKids: boolean;
  numberOfKids: number;
  kidsAges: KidsAges;
  hasStroller: boolean;
  /**
   * Car seats travelling with you.
   *
   * They do not vanish at the kerb: each one is either checked at the counter
   * or gate-checked, and gate-checking means tagging it and handing it over at
   * the jet bridge rather than simply walking on.
   */
  carSeatCount?: number;
  /**
   * A car seat is bulky enough that it can't go through the X-ray folded
   * like a stroller — hand inspection, same lane. Optional so trips saved
   * before this existed still load.
   */
  hasCarSeat?: boolean;
  /**
   * True if an infant flies on an adult's lap rather than in their own seat.
   * The gate agent has to verify age and issue a lap-child boarding slip,
   * which own-seat infants skip. Optional for the same reason as above.
   */
  lapInfant?: boolean;
  accessibilityNeeds: AccessibilityNeeds;
  travelStyle: TravelStyle;
}

/** Icon keys the UI maps to concrete components — kept out of the engine. */
export type StepIcon =
  | 'home'
  | 'car'
  | 'parking'
  | 'plane'
  | 'security'
  | 'luggage'
  | 'coffee'
  | 'clock'
  | 'baby'
  | 'accessibility'
  | 'dog';

export interface TimelineStep {
  id: string;
  label: string;
  /** Absolute wall-clock moment for this step. */
  at: Date;
  /** Minutes this step consumes before the next one. */
  duration: number;
  icon: StepIcon;
  description: string;
}

/**
 * Which hard deadline determined the leave-by time.
 *
 * Airlines enforce two separate cutoffs and the earlier one wins. Telling the
 * traveller WHICH one is driving their timeline is genuinely useful: "your bag
 * drop closes at 1:45" is actionable in a way that a bare time is not.
 */
export type BindingConstraint = 'bag-drop' | 'boarding';

export interface TimelineResult {
  steps: TimelineStep[];
  /** When to walk out the door. Equals steps[0].at. */
  leaveBy: Date;
  /** Scheduled departure. */
  departsAt: Date;
  /** Total door-to-departure minutes. */
  totalMinutes: number;
  /**
   * The zone every displayed time is on.
   *
   * Undefined when the airport's zone is unknown, in which case times fall
   * back to the device's clock and the UI must say so rather than implying
   * airport-local precision it does not have.
   */
  timeZone?: string;
  /** Resolved airport profile, if one matched. */
  airport: import('./airports').AirportProfile | null;
  /** Resolved airline profile driving the cutoffs. */
  airline: import('./airlines').AirlineProfile;
  /** Which deadline set the leave-by time. */
  binding: BindingConstraint;
  /** Absolute deadline: bags must be accepted by this moment (null if no checked bags). */
  bagDropDeadline: Date | null;
  /** Absolute deadline: you must be at the gate by this moment. */
  gateCloseAt: Date;
  /** When boarding is expected to begin. */
  boardingAt: Date;
  /**
   * Extra uncertainty contributed by HOW you get to the airport, one standard
   * deviation in minutes. A rideshare is not slower than your own car on
   * average — it is less predictable, and the risk model needs to see that as
   * spread rather than as a longer journey.
   */
  transportSigmaMin: number;
  /**
   * False when the computed leave-by is already in the past relative to a
   * supplied "now" — i.e. the trip as described cannot be made.
   */
  feasible: boolean;
  /**
   * How much the traveller's chosen style inflated every duration.
   *
   * 1.0 means no padding. The risk model needs this: without it, a more
   * cautious style makes the journey longer, which inflated the variance and
   * made the app report HIGHER risk for a safer plan.
   */
  paddingFactor: number;
}

/** Detailed-mode input. */
export interface DetailedInput {
  flightInfo: FlightInfo;
  travelPreferences: TravelPreferences;
  transportInfo: TransportInfo;
  tripDetails: TripDetails;
}

/** Quick-mode input. */
export interface QuickInput {
  /** YYYY-MM-DD. */
  departureDate: string;
  /** HH:mm, 24-hour. */
  departureTime: string;
  bufferLevel: BufferLevel;
  originAirportIata?: string;
  /**
   * Door-to-terminal travel minutes. The original prototype hard-coded 30 and
   * gave the traveller no way to change it; exposing it here is additive —
   * the default reproduces the original result exactly.
   */
  travelMinutes?: number;
  /** Optional airline code, so quick mode can use real cutoffs when known. */
  airlineCode?: string;
  /**
   * How they're reaching the airport.
   *
   * Quick mode did not ask, which was defensible while the answer changed
   * nothing. Now that each mode carries its own wait and its own spread,
   * omitting it silently assumes the most predictable option — your own car —
   * for everyone, including the traveller standing on a kerb waiting on a
   * rideshare. Optional, defaulting to driving, so old saved trips are
   * unaffected.
   */
  transportMethod?: TransportMethod;
  /** Whether checked bags are involved — changes which deadline binds. */
  hasCheckedBags?: boolean;
  isInternational?: boolean;
}
