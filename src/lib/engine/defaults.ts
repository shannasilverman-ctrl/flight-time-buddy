import type {
  DetailedInput,
  TripDetails,
  TravelPreferences,
  TransportInfo,
  AccessibilityNeeds,
  QuickInput,
} from './types';

export const DEFAULT_ACCESSIBILITY: AccessibilityNeeds = {
  enabled: false,
  wheelchairAssistance: 'none',
  mobilityPace: 'standard',
  priorityBoarding: false,
  serviceAnimal: false,
};

export const DEFAULT_TRAVEL_PREFERENCES: TravelPreferences = {
  hasPreCheck: false,
  hasGlobalEntry: false,
  hasClearPass: false,
};

export const DEFAULT_TRANSPORT: TransportInfo = {
  method: 'driving',
  estimatedTravelTime: 30,
  needsParking: false,
};

export const DEFAULT_TRIP_DETAILS: TripDetails = {
  bagType: 'carry_on_only',
  numberOfBags: 1,
  hasOversizedBags: false,
  isInternational: false,
  airportFamiliarity: 'occasional',
  travelingWithKids: false,
  numberOfKids: 0,
  kidsAges: 'child',
  hasStroller: false,
  hasCarSeat: false,
  lapInfant: false,
  accessibilityNeeds: DEFAULT_ACCESSIBILITY,
  travelStyle: 'balanced',
};

/** Today in local time as YYYY-MM-DD. */
export function todayIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function makeDefaultDetailedInput(now: Date = new Date()): DetailedInput {
  return {
    flightInfo: {
      flightNumber: '',
      departureTime: '',
      departureDate: todayIso(now),
      originAirportIata: '',
    },
    travelPreferences: { ...DEFAULT_TRAVEL_PREFERENCES },
    transportInfo: { ...DEFAULT_TRANSPORT },
    tripDetails: {
      ...DEFAULT_TRIP_DETAILS,
      accessibilityNeeds: { ...DEFAULT_ACCESSIBILITY },
    },
  };
}

export function makeDefaultQuickInput(now: Date = new Date()): QuickInput {
  return {
    departureDate: todayIso(now),
    departureTime: '',
    bufferLevel: 3,
    originAirportIata: '',
    travelMinutes: 30,
  };
}
