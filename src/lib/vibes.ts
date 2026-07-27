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
 * the question: pick the sentence that sounds like your morning.
 *
 * ## The rule, learned the hard way
 *
 * A vibe expresses a PREFERENCE — how much cushion you want. It must never
 * assert a FACT that has its own field.
 *
 * The first cut broke this. "Running for the gate" set bagType to carry-on and
 * familiarity to "know it well", so choosing it silently downgraded a checked
 * bag the traveller had entered and overwrote "first time at this airport".
 * The card and the fields below it then disagreed, and the card won without
 * saying so. "Lounge and unwind" was worse in a quieter way: its copy claimed
 * "bags checked" while setting nothing, so it simply described a trip the
 * traveller was not taking.
 *
 * So: a vibe may OPEN a section — turning on "travelling with kids" reveals
 * questions rather than answering them — but it may never overwrite an answer.
 * Bags and familiarity are pure facts with no bearing on pace, so no vibe
 * touches them at all.
 */
export type VibeId = 'sprint' | 'standard' | 'coffee' | 'lounge' | 'kids' | 'slow';

export interface Vibe {
  id: VibeId;
  emoji: string;
  title: string;
  blurb: string;
  /**
   * Appended to the blurb in DETAILED mode only. "Opens the kids questions
   * below" was being shown in Quick mode, which contains no kids questions —
   * the card promised a reveal that never happened, verified by clicking it
   * (scrollHeight delta 0). A promise about the UI must only render where the
   * UI can keep it.
   */
  detailOnlyNote?: string;
  /** Quick mode has a single knob; this is where each vibe lands on it. */
  bufferLevel: BufferLevel;
  travelStyle: TravelStyle;
}

export const VIBES: Vibe[] = [
  {
    id: 'sprint',
    emoji: '🏃',
    title: 'Running for the gate',
    blurb: 'The least cushion we will recommend. You would rather be last on than sit at the gate.',
    bufferLevel: 1,
    travelStyle: 'adventurous',
  },
  {
    id: 'standard',
    emoji: '🎧',
    title: 'Just get me there on time',
    blurb: 'The sensible middle. Enough slack for an ordinary bad day.',
    bufferLevel: 3,
    travelStyle: 'balanced',
  },
  {
    id: 'coffee',
    emoji: '☕',
    title: 'Coffee, then the gate',
    blurb: 'Through security with time to sit down and buy a coffee.',
    bufferLevel: 4,
    travelStyle: 'conservative',
  },
  {
    id: 'lounge',
    emoji: '🛋️',
    title: 'Lounge and unwind',
    blurb: 'A proper hour on the far side. Shoes off, nothing to watch the clock for.',
    bufferLevel: 6,
    travelStyle: 'ultra_conservative',
  },
  {
    id: 'kids',
    emoji: '🧸',
    title: 'Doing this with kids',
    blurb: 'Extra cushion for the pace kids actually move at.',
    detailOnlyNote: 'Opens the kids questions below.',
    bufferLevel: 5,
    travelStyle: 'conservative',
  },
  {
    id: 'slow',
    emoji: '🌿',
    title: 'Taking it slow',
    blurb: 'Extra cushion and no rushing.',
    detailOnlyNote: 'Opens the accessibility questions below.',
    bufferLevel: 5,
    travelStyle: 'conservative',
  },
];

/**
 * Which optional section this vibe should REVEAL — never answer.
 *
 * The distinction the whole design rests on: choosing "Doing this with kids"
 * opens the kids questions; it does not decide that you have a stroller.
 */
export function opensSection(id: VibeId): 'kids' | 'accessibility' | null {
  if (id === 'kids') return 'kids';
  if (id === 'slow') return 'accessibility';
  return null;
}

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
    /*
     * sprint and lounge set PACE ONLY.
     *
     * sprint used to force bagType to carry-on and familiarity to "frequent",
     * which threw away a checked bag and a "first time here" the traveller had
     * explicitly entered. Wanting to move fast is not a claim about your
     * luggage.
     */
    case 'sprint':
    case 'lounge':
      return base;
    /*
     * kids and slow set PACE ONLY, like every other card.
     *
     * They used to write travelingWithKids, kidsAges, hasStroller,
     * accessibilityNeeds.enabled and mobilityPace — facts the traveller never
     * entered, sticky across a later card change, worth a measured 50 minutes.
     * Picking kids then coffee gave a different answer from picking coffee,
     * with the same card checked.
     *
     * The section description directly above these cards promises "Everything
     * else below stays exactly as you set it". That promise was written while
     * these two cases still broke it, which made the copy a lie rather than
     * merely an omission.
     *
     * Opening the relevant panel is now signalled to the UI separately (see
     * opensSection), so the card still reveals the questions without answering
     * any of them.
     */
    case 'kids':
    case 'slow':
      return base;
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
