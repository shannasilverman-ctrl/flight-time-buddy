import type { BufferLevel, DetailedInput, TravelStyle } from './engine';

/**
 * Traveller vibes.
 *
 * The underlying model has ~25 independent knobs — travel style, bag type,
 * familiarity, kids, stroller, mobility pace. Asking someone to set all of them
 * is asking them to do our job, and the words we used for the most important
 * one ("adventurous", "conservative") describe a risk posture, not a person.
 *
 * Nobody thinks "I am ultra-conservative about airports". They think "I want to
 * sit down with a coffee" or "I'm doing this with a toddler". So the vibe IS
 * the question: pick the sentence that sounds like your morning, and we set the
 * knobs. Every one of them stays adjustable underneath for anyone who wants it.
 */
export type VibeId = 'sprint' | 'standard' | 'coffee' | 'lounge' | 'kids' | 'slow';

export interface Vibe {
  id: VibeId;
  emoji: string;
  title: string;
  blurb: string;
  /** Quick mode has a single knob; this is where each vibe lands on it. */
  bufferLevel: BufferLevel;
  travelStyle: TravelStyle;
}

export const VIBES: Vibe[] = [
  {
    id: 'sprint',
    emoji: '🏃',
    title: 'Running for the gate',
    blurb: "Carry-on only, you know this airport, and you'd rather be last on than early.",
    bufferLevel: 1,
    travelStyle: 'adventurous',
  },
  {
    id: 'standard',
    emoji: '🎧',
    title: 'Just get me there on time',
    blurb: 'No drama, no dawdling. The sensible middle.',
    bufferLevel: 3,
    travelStyle: 'balanced',
  },
  {
    id: 'coffee',
    emoji: '☕',
    title: 'Coffee, then the gate',
    blurb: 'Through security with enough time to sit down and buy a flat white.',
    bufferLevel: 4,
    travelStyle: 'conservative',
  },
  {
    id: 'lounge',
    emoji: '🛋️',
    title: 'Lounge and unwind',
    blurb: 'Bags checked, shoes off, a proper hour on the other side.',
    bufferLevel: 6,
    travelStyle: 'ultra_conservative',
  },
  {
    id: 'kids',
    emoji: '🧸',
    title: 'Doing this with kids',
    blurb: 'Stroller, snacks, a bathroom stop you did not plan for.',
    bufferLevel: 5,
    travelStyle: 'conservative',
  },
  {
    id: 'slow',
    emoji: '🌿',
    title: 'Taking it slow',
    blurb: 'Assistance, a slower pace, or simply no interest in rushing.',
    bufferLevel: 5,
    travelStyle: 'conservative',
  },
];

export function getVibe(id: VibeId): Vibe {
  return VIBES.find((v) => v.id === id) ?? VIBES[1];
}

/**
 * Expand a vibe into the detailed knobs it stands for.
 *
 * Only the fields the vibe genuinely implies are touched — picking "Coffee,
 * then the gate" must not silently un-check the PreCheck someone already set.
 */
export function applyVibe(input: DetailedInput, id: VibeId): DetailedInput {
  const vibe = getVibe(id);
  const trip = input.tripDetails;

  const base: DetailedInput = {
    ...input,
    tripDetails: { ...trip, travelStyle: vibe.travelStyle },
  };

  switch (id) {
    case 'sprint':
      return {
        ...base,
        tripDetails: {
          ...base.tripDetails,
          bagType: trip.bagType === 'checked' ? 'carry_on_only' : trip.bagType,
          airportFamiliarity: 'frequent',
        },
      };
    case 'lounge':
      return {
        ...base,
        tripDetails: { ...base.tripDetails, airportFamiliarity: trip.airportFamiliarity },
      };
    case 'kids':
      return {
        ...base,
        tripDetails: {
          ...base.tripDetails,
          travelingWithKids: true,
          numberOfKids: Math.max(1, trip.numberOfKids),
          kidsAges: trip.travelingWithKids ? trip.kidsAges : 'mixed',
          hasStroller: trip.travelingWithKids ? trip.hasStroller : true,
        },
      };
    case 'slow':
      return {
        ...base,
        tripDetails: {
          ...base.tripDetails,
          accessibilityNeeds: {
            ...trip.accessibilityNeeds,
            enabled: true,
            mobilityPace:
              trip.accessibilityNeeds.mobilityPace === 'standard'
                ? 'slower'
                : trip.accessibilityNeeds.mobilityPace,
          },
        },
      };
    default:
      return base;
  }
}

/**
 * Best vibe for a stored buffer level.
 *
 * Only used to migrate travellers who saved a preference before vibes existed.
 * Deriving the vibe from their buffer preserves the plan they already had —
 * the alternative, defaulting everyone to "standard", would silently change
 * the leave-by time of anyone who had chosen a cautious setting.
 *
 * The mapping is lossy (kids and slow share a level), which is fine: it only
 * has to pick a card that produces the same number.
 */
export function vibeForBufferLevel(level: number): VibeId {
  return (VIBES.find((v) => v.bufferLevel === level) ?? VIBES[1]).id;
}

/**
 * Best vibe for a stored travel style.
 *
 * Detailed mode does not carry a buffer level, so a reopened trip has to be
 * matched on the style the vibe set. Lossy in the same harmless way as
 * vibeForBufferLevel — several vibes share "conservative" — because all this
 * has to do is highlight a card that agrees with the plan on screen.
 */
export function vibeForTravelStyle(style: TravelStyle): VibeId {
  return (VIBES.find((v) => v.travelStyle === style) ?? VIBES[1]).id;
}
