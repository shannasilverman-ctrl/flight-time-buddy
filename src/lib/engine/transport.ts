import type { TransportMethod } from './types';

/**
 * How you get to the airport — in minutes AND in uncertainty.
 *
 * Until now this control only changed a step's label. It contributed zero
 * minutes and zero variance, which made it decorative: choosing "rideshare"
 * and "my own car" produced byte-identical plans. That is wrong in a way that
 * matters, because the modes differ far more in their SPREAD than in their
 * average.
 *
 * The distinction the model needs:
 *
 *   waitMin  — time before you are actually moving. Your ride has to arrive;
 *              a train has to turn up. Own car is zero.
 *   sigmaMin — one standard deviation of extra uncertainty on that wait.
 *
 * sigma is the important half. A rideshare is not meaningfully slower than
 * driving on average, but its tail is much longer: Uber/Lyft pickup waits sit
 * around 4 minutes at a well-run airport and blow out to 24-28 during a
 * crunch. Transit is worse in a different way — its failure mode is discrete.
 * Miss the train and you do not lose two minutes, you lose a whole headway.
 *
 * A friend collecting you is the highest-variance option of all, and the one
 * travellers most consistently underestimate: there is no dispatch system and
 * no accountability, just someone who said they would be there at eight.
 *
 * These are calibrated judgements, not measurements from a dataset we own.
 * They are deliberately conservative on spread, because the cost asymmetry is
 * total: leaving early is an inconvenience, leaving late loses the flight.
 *
 * Sources informing the spread:
 *   https://www.uber.com/blog/uber-reveals-2024-airport-of-the-year-award-winners
 *   https://www.cbsnews.com/amp/sanfrancisco/news/pickup-problems-persist-for-sfo-passengers-using-uber-and-lyft
 */
export interface TransportProfile {
  /** Minutes before you are moving. */
  waitMin: number;
  /** Extra uncertainty on that wait, one standard deviation, in minutes. */
  sigmaMin: number;
  /** Verb for the first timeline step. */
  stepLabel: string;
  /** Shown to the traveller so the number is never unexplained. */
  note: string;
}

export const TRANSPORT_PROFILES: Record<TransportMethod, TransportProfile> = {
  driving: {
    waitMin: 0,
    /**
     * Zero, deliberately — driving is the REFERENCE case, not a mode with its
     * own penalty.
     *
     * This started at 2 minutes, for finding-your-keys jitter. That was wrong
     * twice over. The traffic uncertainty is already inside the travel-time
     * figure the traveller typed, so charging it again double-counts; and
     * because driving is the default, a non-zero value shifted EVERY estimate
     * up uniformly, which quietly re-tunes the global risk model instead of
     * expressing the difference between modes. The other profiles carry their
     * excess over driving, which is the thing we actually claim to know.
     */
    sigmaMin: 0,
    stepLabel: 'Leave home',
    note: 'Your own car — you leave when you leave.',
  },
  dropoff: {
    waitMin: 5,
    sigmaMin: 8,
    stepLabel: 'Get dropped off',
    note: 'Someone collecting you is the least predictable option — no dispatch, no ETA.',
  },
  uber: {
    waitMin: 6,
    sigmaMin: 5,
    stepLabel: 'Get picked up',
    note: 'Pickup waits run a few minutes on a good day and much longer at peak.',
  },
  lyft: {
    waitMin: 6,
    sigmaMin: 5,
    stepLabel: 'Get picked up',
    note: 'Pickup waits run a few minutes on a good day and much longer at peak.',
  },
  taxi: {
    waitMin: 5,
    sigmaMin: 4,
    stepLabel: 'Meet your taxi',
    note: 'A booked taxi is steadier than a hailed ride, but still not your own car.',
  },
  public: {
    waitMin: 7,
    sigmaMin: 10,
    stepLabel: 'Head for transit',
    note: 'Missing a service does not cost you minutes — it costs you the whole gap to the next one.',
  },
};

export function transportProfile(method: TransportMethod): TransportProfile {
  return TRANSPORT_PROFILES[method] ?? TRANSPORT_PROFILES.driving;
}
