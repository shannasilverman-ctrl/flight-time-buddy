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
function sigmaMinutes(result: TimelineResult): number {
  const security = result.steps.find((s) => s.id === 'security')?.duration ?? 0;
  const rest = Math.max(0, result.totalMinutes - security);

  // Security dominates; a busy hub widens its tail further.
  const securitySigma = security * (result.airport?.busy ? 0.4 : 0.32);
  const restSigma = rest * 0.1;

  // Independent-ish components add in quadrature, not linearly.
  return Math.sqrt(securitySigma ** 2 + restSigma ** 2);
}

/**
 * Slack the plan already contains beyond what it admits to.
 *
 * The airport security figures are documented as "conservative-leaning so we
 * never make travellers miss flights" — they sit above the typical wait, not
 * at it. Treating a deliberately padded estimate as the median double-counts
 * the caution and makes every option look riskier than it is.
 */
function conservatismCreditMinutes(result: TimelineResult): number {
  const security = result.steps.find((s) => s.id === 'security')?.duration ?? 0;
  return security * 0.1;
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
function riskForSlack(result: TimelineResult, slackMinutes: number): number {
  if (result.totalMinutes <= 0) return 0.001;

  const sigma = sigmaMinutes(result);
  if (sigma <= 0) return 0.001;

  // Headroom the plan already contains: boarding start → gate close.
  const builtIn = Math.max(
    0,
    (result.gateCloseAt.getTime() - result.boardingAt.getTime()) / 60000,
  );

  const z = (slackMinutes + builtIn + conservatismCreditMinutes(result)) / sigma;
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

/** "roughly 1 in 50" — deliberately coarse, never a decimal. */
export function describeRisk(p: number): string {
  if (p >= 0.3) return 'roughly 1 in 3';
  if (p >= 0.17) return 'roughly 1 in 5';
  if (p >= 0.11) return 'roughly 1 in 8';
  if (p >= 0.07) return 'roughly 1 in 14';
  if (p >= 0.045) return 'roughly 1 in 22';
  if (p >= 0.025) return 'roughly 1 in 40';
  // The floor in riskForSlack lands here: we never claim better than this,
  // because unmodelled tail events dominate below it.
  return 'about as safe as it gets';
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
  const later = Math.round(Math.max(12, result.totalMinutes * 0.14));
  const earlier = Math.round(Math.max(20, result.totalMinutes * 0.22));

  return {
    tighter: option(result, -later, 'Cutting it fine', 'Leave later and accept the risk.'),
    recommended: option(result, 0, 'Recommended', 'Our answer for a normal day.'),
    safer: option(result, earlier, 'Relaxed', 'Buy the risk down. Expect to wait at the gate.'),
  };
}
