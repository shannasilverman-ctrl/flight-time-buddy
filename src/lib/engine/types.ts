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
  bagType: BagType;
  numberOfBags: number;
  hasOversizedBags: boolean;
  isInternational: boolean;
  airportFamiliarity: AirportFamiliarity;
  travelingWithKids: boolean;
  numberOfKids: number;
  kidsAges: KidsAges;
  hasStroller: boolean;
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

export interface TimelineResult {
  steps: TimelineStep[];
  /** When to walk out the door. Equals steps[0].at. */
  leaveBy: Date;
  /** Scheduled departure. */
  departsAt: Date;
  /** Total door-to-departure minutes. */
  totalMinutes: number;
  /** Resolved airport profile, if one matched. */
  airport: import('./airports').AirportProfile | null;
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
}
