import type { TimelineResult } from './types';

/**
 * How much trouble the traveller is actually in.
 *
 * The screen previously had two states: a countdown, or "Leave now". So a
 * traveller five minutes past their leave-by and a traveller whose gate shut
 * twenty minutes ago were told exactly the same thing — go, immediately.
 *
 * Those need opposite actions. One should hurry. The other should stop, not
 * drive to the airport, and call the airline. Sending someone racing across
 * town for a flight that has already gone is a worse failure than saying
 * nothing, because we caused the wasted journey.
 *
 * Note that missing BAG DROP is not the same as missing the flight. The
 * counter shuts long before the gate, and a traveller who can abandon or
 * carry on their bag may still fly. Collapsing those two into "you missed it"
 * would talk someone out of a flight they could still make.
 */
export type Urgency =
  | { kind: 'ahead' }
  | { kind: 'leave-now' }
  | { kind: 'bag-drop-closed'; closedAt: Date; gateCloseAt: Date }
  | { kind: 'gate-closed'; closedAt: Date };

export function urgencyFor(result: TimelineResult, now: Date): Urgency {
  const t = now.getTime();

  // The gate is the only truly terminal deadline. Past it, the flight is gone.
  if (!Number.isNaN(result.gateCloseAt.getTime()) && t > result.gateCloseAt.getTime()) {
    return { kind: 'gate-closed', closedAt: result.gateCloseAt };
  }

  /*
   * Bag drop has closed but the gate has not. Deliberately NOT terminal: the
   * traveller may still make the flight without checking a bag, and that is
   * their call to make with the airline, not ours to foreclose.
   */
  if (
    result.bagDropDeadline &&
    !Number.isNaN(result.bagDropDeadline.getTime()) &&
    t > result.bagDropDeadline.getTime()
  ) {
    return {
      kind: 'bag-drop-closed',
      closedAt: result.bagDropDeadline,
      gateCloseAt: result.gateCloseAt,
    };
  }

  if (!Number.isNaN(result.leaveBy.getTime()) && t >= result.leaveBy.getTime()) {
    return { kind: 'leave-now' };
  }

  return { kind: 'ahead' };
}

/** Headline and guidance for the states where something has already closed. */
export function urgencyCopy(
  u: Urgency,
): { eyebrow: string; title: string; detail: string } | null {
  switch (u.kind) {
    case 'gate-closed':
      return {
        /*
         * Both terminal states shared one eyebrow: "Do not set off yet". For a
         * closed gate that understates it — there is no "yet", the flight has
         * gone. For a closed BAG DROP it was the opposite of the correct
         * instruction: the gate is still open, leave-by was ~2h20 before
         * departure and bag drop is ~45 min before it, so by the time bag drop
         * shuts the traveller should already be moving. Telling them to wait
         * could cost them a flight they could still catch.
         */
        eyebrow: "Stop — don't travel",
        title: 'This flight has gone',
        detail:
          'The gate closed already. Getting to the airport will not change that — contact your airline about the next flight before you travel.',
      };
    case 'bag-drop-closed':
      return {
        eyebrow: 'Go now, without the checked bag',
        title: 'Bag drop has closed',
        detail:
          'You may still make the flight with a carry-on only, but your checked bag will not travel. Call your airline before setting off.',
      };
    default:
      return null;
  }
}
