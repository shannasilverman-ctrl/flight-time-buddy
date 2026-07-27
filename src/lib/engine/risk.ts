/**
 * Risk framing.
 *
 * Every competitor emits a single time and lets the traveller guess how much
 * slack it contains. That is the wrong shape for the actual problem: research
 * shows travellers are badly miscalibrated (they estimate a ~40% delay rate
 * when the real figure is ~22%), and they respond by over-arriving — which is
 * itself a documented cause of congestion that makes OTHER people late.
 *
 * The honest fix is not a bigger buffer or an "anxiety level" slider. It is to
 * price the risk: show what leaving at a given time actually costs you in
 * probability of rushing, so the choice is informed rather than fearful.
 *
 * ## What these numbers are, and are not
 *
 * The variance here is derived from published airport security wait data,
 * where the same checkpoint routinely swings 3 → 45 minutes across a week.
 * The model treats total door-to-gate time as roughly log-normal: mostly
 * predictable, with a long tail on the bad side (traffic incident, checkpoint
 * surge, a queue that spills past its stanchions).
 *
 * These are HONEST ESTIMATES OF SPREAD, not measured miss rates. Nobody
 * publishes real miss-rate data — I looked. So the copy that surfaces these
 * says "roughly", never a decimal place, and the app never claims precision it
 * does not have. Overclaiming here would destroy the exact credibility this
 * feature exists to build.
 */

import type { TimelineResult } from './types';

export interface RiskOption {
  /** Minutes of slack relative to the computed plan. */
  slackMinutes: number;
  leaveBy: Date;
  /** Rough probability of feeling rushed, 0–1. */
  risk: number;
  label: string;
  description: string;
}

export interface RiskProfile {
  /** The recommended plan — the app's actual answer. */
  recommended: RiskOption;
  /** A tighter option, for travellers who would rather not wait. */
  tighter: RiskOption;
  /** A safer option. */
  safer: RiskOption;
}

/**
 * Standard deviation of the journey, in minutes.
 *
 * Not a flat fraction of the total: the parts of a journey differ enormously
 * in how predictable they are. A traveller supplying "35 minutes to drive"
 * usually knows that number well. Security is the wild card — the same
 * checkpoint swings 3 to 45 minutes across a week — so it carries most of the
 * variance. Everything else contributes mildly.
 *
 * Scaling variance off the whole journey (including the known drive) inflates
 * risk to the point where the app's own recommendation looks reckless, which
 * is both wrong and self-defeating.
 */
/**
 * Sum of the legs the traveller actually traverses, at TYPICAL pace.
 *
 * Two corrections matter here, and getting either wrong inverts the answer:
 *
 *  1. `totalMinutes` is door-to-DEPARTURE — it includes the airline's fixed
 *     boarding offset, which is schedule, not journey. You do not "traverse"
 *     the 35 minutes between boarding and wheels-up, so it carries no
 *     variance and must not inflate sigma.
 *  2. Every leg has been multiplied by the traveller's padding factor. The
 *     underlying distribution is centred on the UNPADDED durations; the
 *     padding is slack, not journey.
 */
function typicalLegs(result: TimelineResult): { security: number; rest: number } {
  const f = result.paddingFactor > 0 ? result.paddingFactor : 1;
  const security = (result.steps.find((s) => s.id === 'security')?.duration ?? 0) / f;
  const travelled = result.steps.reduce((a, s) => a + s.duration, 0) / f;
  return { security, rest: Math.max(0, travelled - security) };
}

function sigmaMinutes(result: TimelineResult): number {
  const { security, rest } = typicalLegs(result);

  // Security dominates; a busy hub widens its tail further.
  const securitySigma = security * (result.airport?.busy ? 0.4 : 0.32);
  const restSigma = rest * 0.1;

  /**
   * Combined with a correlation term, not naive quadrature.
   *
   * Security queues and road traffic peak at the same hours, so treating them
   * as independent understates the spread — the one place a safety-critical
   * model must not be optimistic. rho = 0.3 is a judgement, not a measurement,
   * and is flagged as such below.
   */
  const rho = 0.3;
  const correlated = Math.sqrt(
    securitySigma ** 2 + restSigma ** 2 + 2 * rho * securitySigma * restSigma,
  );

  /**
   * How you reach the airport adds its own spread.
   *
   * Added in quadrature rather than correlated: whether your rideshare turns
   * up promptly is genuinely independent of how long the security queue is,
   * unlike traffic and screening, which share their peak hours. Independence
   * is the honest assumption here, not a convenient one.
   *
   * This is why the transport control now changes the answer. It barely moves
   * the expected journey — a rideshare is not slower than your own car on
   * average — but it widens the tail, and the tail is what a leave-by time is
   * actually protecting you against.
   */
  const transportSigma = result.transportSigmaMin ?? 0;
  return Math.sqrt(correlated ** 2 + transportSigma ** 2);
}

/**
 * Minutes of genuine headroom the plan holds before the binding deadline.
 *
 * This is the quantity risk actually depends on, and computing it correctly is
 * what fixes the model's worst defect: previously a more cautious travel style
 * lengthened the journey, which inflated sigma while the measured slack stayed
 * fixed — so the app reported HIGHER risk for a plan that left 74 minutes
 * earlier. Padding must show up as slack, never as variance.
 */
function slackMinutes(result: TimelineResult): number {
  const { security, rest } = typicalLegs(result);
  const typicalJourney = security + rest;
  const plannedJourney = result.steps.reduce((a, s) => a + s.duration, 0);

  // 1. Padding the traveller bought by choosing a cautious style.
  const padding = Math.max(0, plannedJourney - typicalJourney);

  // 2. The airport security figures are documented as conservative-leaning —
  //    they sit above the typical wait, so treating them as medians
  //    double-counts the caution.
  const conservatism = security * 0.1;

  /**
   * 3. Headroom between arriving at the gate and the door actually shutting.
   *    Only applies when boarding is the binding constraint: there is no
   *    grace period at a bag counter, it simply closes.
   */
  const builtIn =
    result.binding === 'boarding'
      ? Math.max(0, (result.gateCloseAt.getTime() - result.boardingAt.getTime()) / 60000)
      : 0;

  return padding + conservatism + builtIn;
}

/**
 * Approximate P(you arrive too late to board).
 *
 * Measured against GATE CLOSE, not boarding start. The plan already targets
 * being seated before boarding begins, which on most carriers leaves ~20
 * minutes of genuine headroom before the door actually shuts. Ignoring that
 * headroom overstates the risk of every option and flattens the differences
 * between them.
 */
function riskForSlack(result: TimelineResult, extraMinutes: number): number {
  if (result.totalMinutes <= 0) return 0.012;

  const sigma = sigmaMinutes(result);
  if (sigma <= 0) return 0.012;

  const slack = slackMinutes(result) + extraMinutes;

  // Negative slack means the plan is already past a hard deadline. No tail
  // approximation applies; it simply does not work.
  if (slack <= 0) return 0.5;

  const z = slack / sigma;
  const p = 0.5 * erfc(z / Math.SQRT2);

  /**
   * Floor the optimism.
   *
   * A normal tail decays fast enough to claim "under 1 in 300" for a couple of
   * extra minutes of buffer, and that is simply not true of air travel. Real
   * distributions are fat-tailed on the bad side, and the events that actually
   * strand people — a freeway closure, a checkpoint shutting, being turned
   * away at the counter over a document — are not in this model at all. No
   * amount of buffer drives them to zero, so we refuse to imply it does.
   */
  return Math.min(0.5, Math.max(0.012, p));
}

/** Complementary error function (Abramowitz & Stegun 7.1.26). */
function erfc(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + z / 2);
  const r =
    t *
    Math.exp(
      -z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 +
        t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 +
          t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? r : 2 - r;
}

/**
 * Coarse odds — never a decimal, never a percentage.
 *
 * Each bucket is labelled with its PESSIMISTIC (upper) bound. Labelling by the
 * lower bound understated every bucket by 25–50%, which is the wrong direction
 * for a tool whose entire stated asymmetry is that being early costs
 * inconvenience while being late costs the flight.
 *
 * Always a noun phrase, so callers can append context ("… of rushing") without
 * producing broken English.
 */
/**
 * The single bucket both framings must read from.
 *
 * The odds phrase and the quantile dotplot used to be computed independently
 * from the raw probability, with different rounding philosophies — the phrase
 * bucketed to a pessimistic bound, the dotplot floored (1-p)*20. So the same
 * option was described two ways on the same screen: "about 1 in 14" sitting two
 * lines above "you make it in 19 of these 20", odds 30% apart. At p=0.005 the
 * gap reached 75%. Neither was wrong on its own; together they told a traveller
 * the app cannot count.
 *
 * `p` here is the bucket's OWN stated odds, not the input, so anything derived
 * from it agrees with the words by construction.
 */
export function riskBucket(p: number): { phrase: string; p: number } {
  if (p >= 0.3) return { phrase: 'worse than 1 in 3', p: 1 / 3 };
  if (p >= 0.17) return { phrase: 'about 1 in 3', p: 1 / 3 };
  if (p >= 0.11) return { phrase: 'about 1 in 6', p: 1 / 6 };
  if (p >= 0.07) return { phrase: 'about 1 in 9', p: 1 / 9 };
  if (p >= 0.045) return { phrase: 'about 1 in 14', p: 1 / 14 };
  if (p >= 0.025) return { phrase: 'about 1 in 22', p: 1 / 22 };
  if (p >= 0.012) return { phrase: 'about 1 in 40', p: 1 / 40 };
  // The floor in riskForSlack lands here. We claim no better, because the
  // events that actually strand people are not in this model at all.
  return { phrase: 'under 1 in 80', p: 1 / 80 };
}

export function describeRisk(p: number): string {
  return riskBucket(p).phrase;
}

export const QUANTILE_DOT_COUNT = 20;

/**
 * How many of 20 dots represent "you make it", for a quantile dotplot.
 *
 * Kay et al. (CHI 2016) found quantile dotplots communicate a spread better
 * than a single number or a percentage — each dot is one equally-likely
 * outcome, so a reader counts rather than has to interpret a decimal. The
 * 2018 follow-up (n=408) found them the best format specifically for acting
 * on the estimate, which is exactly this app's situation.
 *
 * Floored, not rounded, for the same reason `describeRisk` labels by the
 * pessimistic bound: rounding 19.76 up to "20 of 20" would claim certainty
 * the model does not have. The risk floor of 0.012 floors to 19/20, never 20/20.
 */
export function quantileMakeCount(risk: number): number {
  /*
   * Rounded from the BUCKET, not the raw probability, so the dots and the words
   * cannot disagree. Twenty dots still cannot express 1-in-80 — at that end the
   * plot correctly shows all twenty, and the caption carries the precise phrase
   * so the reader is never left inferring odds by counting.
   */
  const bucket = riskBucket(risk);

  /*
   * The top bucket is OPEN-ENDED, so it uses the real probability.
   *
   * "worse than 1 in 3" covers everything from 0.30 to 0.50. Reading it as
   * exactly 1/3 turned a coin-flip into 13 of 20 — a materially optimistic
   * picture of the worst case this app can produce. The existing test
   * "never claims a perfect score even at the risk ceiling" caught it.
   */
  const p = bucket.phrase.startsWith('worse') ? Math.max(risk, bucket.p) : bucket.p;
  const lateDots = Math.round(p * QUANTILE_DOT_COUNT);

  /*
   * Never all twenty. The lowest bucket rounds to zero late dots, which would
   * draw a guarantee — and the events that actually strand travellers are not
   * in this model at all, so a perfect score is the one reading the data can
   * never support.
   */
  const count = QUANTILE_DOT_COUNT - lateDots;
  return Math.max(0, Math.min(QUANTILE_DOT_COUNT - 1, count));
}

function option(
  result: TimelineResult,
  slackMinutes: number,
  label: string,
  description: string,
): RiskOption {
  return {
    slackMinutes,
    leaveBy: new Date(result.leaveBy.getTime() - slackMinutes * 60000),
    risk: riskForSlack(result, slackMinutes),
    label,
    description,
  };
}

/**
 * Three framings of the same plan.
 *
 * The computed plan IS the recommendation — offering it as one of three
 * equal-looking choices, or showing "tight" at the identical time, tells the
 * traveller nothing. So the recommendation sits at zero slack, and the other
 * two are real alternatives either side of it: leave later and accept more
 * risk, or leave earlier and buy it down.
 */
export function riskProfile(result: TimelineResult): RiskProfile {
  /**
   * The "leave later" option must stay inside the feasible set.
   *
   * Previously it subtracted a flat fraction of the journey with no reference
   * to any deadline, so on longer trips it routinely proposed leaving well
   * after the gate had closed — and still described it as "roughly 1 in 3".
   * It can never eat more than the real headroom, and we keep a couple of
   * minutes back so the tightest option is tight, not impossible.
   */
  const headroom = schedulableHeadroomMinutes(result);
  const later = Math.round(
    Math.max(0, Math.min(Math.max(12, result.totalMinutes * 0.14), headroom - 2)),
  );
  const earlier = Math.round(Math.max(20, result.totalMinutes * 0.22));

  return {
    // Short labels on purpose: these sit in a narrow row beside a time and a
    // risk phrase, and anything longer either wraps or truncates on a 375px
    // screen. The description carries the nuance.
    tighter: option(result, -later, 'Tight', 'Leave later and accept the risk.'),
    recommended: option(result, 0, 'Recommended', 'Our answer for a normal day.'),
    safer: option(result, earlier, 'Relaxed', 'Buy the risk down — expect to wait at the gate.'),
  };
}

/**
 * Minutes you could actually leave later and still make the gate.
 *
 * Distinct from `slackMinutes`, and conflating the two is what kept the
 * "leave later" option landing past the gate. Padding makes a plan
 * STATISTICALLY safer — the journey will probably beat its estimate — but it
 * is not time you can spend, because the timeline's own step times already
 * include it. Leaving later shifts arrival one-for-one.
 *
 * The only genuinely schedulable room is the gap between reaching the gate and
 * the door shutting. At a bag counter there is none: it simply closes.
 */
function schedulableHeadroomMinutes(result: TimelineResult): number {
  if (result.binding === 'bag-drop') return 0;
  return Math.max(0, (result.gateCloseAt.getTime() - result.boardingAt.getTime()) / 60000);
}

/** True when leaving later is a real option rather than a fantasy. */
export function hasTighterOption(result: TimelineResult): boolean {
  return schedulableHeadroomMinutes(result) > 5;
}

/** How wide the estimate actually is, in minutes. Exposed for display logic. */
export function spreadMinutes(result: TimelineResult): number {
  return sigmaMinutes(result);
}

/**
 * The leave-by time as it should be SHOWN.
 *
 * Precision is a claim. People infer an advisor's confidence from how many
 * significant digits they use, and they do it reliably enough that spurious
 * precision reads as a sincere signal rather than a rounding artefact
 * (Jerez-Fernandez, Angulo & Oppenheimer, *Psychological Science*, 2014).
 *
 * So "8:47" tells a traveller we resolve this to the minute. When the spread
 * is ±18 minutes, that is not true, and the credibility it buys is borrowed
 * against a promise the model cannot keep.
 *
 * Two rules:
 *
 *   1. Round only when the spread is wide enough that the extra digit is
 *      noise. A short, well-known journey genuinely does resolve finely, and
 *      flattening it would throw away real information.
 *   2. **Always round DOWN, never to nearest.** Rounding to nearest would
 *      sometimes push the displayed time later than the model's own answer.
 *      Being early costs inconvenience; being late costs the flight. The
 *      asymmetry decides the direction.
 */
export function displayLeaveBy(result: TimelineResult): {
  at: Date;
  rounded: boolean;
} {
  const exact = result.leaveBy;
  if (Number.isNaN(exact.getTime())) return { at: exact, rounded: false };
  if (!shouldRound(result)) return { at: exact, rounded: false };

  const at = floorToFive(exact);
  return { at, rounded: at.getTime() !== exact.getTime() };
}

/** Whether this estimate is loose enough that the minute digit is noise. */
export function shouldRound(result: TimelineResult): boolean {
  // Under this, a short well-known journey genuinely does resolve finely.
  const TIGHT_ENOUGH_MIN = 8;
  return spreadMinutes(result) >= TIGHT_ENOUGH_MIN;
}

/** Down to the previous five-minute mark. Never up — see displayLeaveBy. */
export function floorToFive(d: Date): Date {
  if (Number.isNaN(d.getTime())) return d;
  const dropped = d.getMinutes() % 5;
  if (dropped === 0 && d.getSeconds() === 0) return d;
  const out = new Date(d.getTime() - dropped * 60000);
  out.setSeconds(0, 0);
  return out;
}

/**
 * Manual nudge on the leave-by time.
 *
 * Dietvorst, Simmons & Massey (*Management Science*, 2018) found willingness
 * to follow an algorithm's forecast rose from 32% to 76% once people could
 * adjust it by hand — and that capping the adjustment at ±2 min performed
 * almost as well as ±10 (68% vs 71%). People want SOME say over the answer,
 * not to override it. ±10 here is the generous end of what that study found
 * necessary, not an arbitrary round number.
 *
 * This is a display-layer translation, not a re-estimate, and it must never
 * touch estimate.ts: the model's own answer is unchanged, the traveller is
 * just sliding their personal plan a few minutes off of it. Gate close, bag
 * drop and departure are the airline's facts and do not move.
 */
export const NUDGE_CAP_MIN = 10;

/**
 * Maximum minutes the leave-by can be nudged LATER and still reach the gate.
 *
 * A nudge is not exempt from the deadline it is adjusting against — it shares
 * the same headroom `hasTighterOption` already checks. At a bag-drop-bound
 * plan that headroom is zero: there is no grace period at the counter.
 */
export function maxLaterNudgeMinutes(result: TimelineResult): number {
  return Math.min(NUDGE_CAP_MIN, schedulableHeadroomMinutes(result));
}

/** Clamp a raw nudge request to the cap and to what the schedule can absorb. */
export function clampNudgeMinutes(result: TimelineResult, minutes: number): number {
  if (!Number.isFinite(minutes)) return 0;
  const maxLater = maxLaterNudgeMinutes(result);
  return Math.round(Math.max(-NUDGE_CAP_MIN, Math.min(maxLater, minutes)));
}

/**
 * Odds of a plan nudged by this many minutes.
 *
 * Reuses `riskForSlack` exactly as the tighter/safer rows do: leaving later
 * spends slack one-for-one, leaving earlier buys more of it. A nudge is
 * priced the same way any other departure from the recommendation is.
 */
export function nudgeRisk(result: TimelineResult, minutes: number): number {
  return riskForSlack(result, -clampNudgeMinutes(result, minutes));
}

/**
 * Apply the nudge to the whole plan.
 *
 * Every step's absolute time shifts along with the leave-by, by the same
 * amount, so the walked timeline still reconciles with the headline figure —
 * the one arithmetic a traveller must be able to check by eye.
 */
export function applyNudge(result: TimelineResult, minutes: number): TimelineResult {
  const clamped = clampNudgeMinutes(result, minutes);
  if (!clamped) return result;
  const shiftMs = clamped * 60000;
  return {
    ...result,
    leaveBy: new Date(result.leaveBy.getTime() + shiftMs),
    totalMinutes: result.totalMinutes - clamped,
    steps: result.steps.map((s) => ({ ...s, at: new Date(s.at.getTime() + shiftMs) })),
  };
}
