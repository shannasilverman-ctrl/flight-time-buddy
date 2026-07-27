/**
 * Countdown state.
 *
 * The product's whole failing was that it answered once and went inert. A
 * traveller does not need "what time should I leave" — they need "tell me when
 * it's time to leave". Without a running clock the app is a lookup table you
 * have to remember to consult.
 *
 * Pure functions here so the phases are testable without fake timers.
 */

export type CountdownPhase =
  | 'far'      // more than 2 hours out — nothing to do yet
  | 'soon'     // inside 2 hours — start getting ready
  | 'imminent' // inside 15 minutes — put your shoes on
  | 'now'      // it is time, within the grace window
  | 'late';    // past leave-by

export interface CountdownState {
  phase: CountdownPhase;
  /** Signed minutes until leave-by. Negative once past. */
  minutesUntil: number;
  /** Whole units for display. */
  hours: number;
  minutes: number;
  seconds: number;
  /** Human sentence for the phase. */
  headline: string;
  detail: string;
}

/** Minutes past leave-by during which we still say "go now" rather than "late". */
const GRACE_MINUTES = 10;

export function countdownFor(leaveBy: Date, now: Date): CountdownState {
  const ms = leaveBy.getTime() - now.getTime();
  const totalSeconds = Math.floor(Math.abs(ms) / 1000);
  const minutesUntil = ms / 60000;

  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  let phase: CountdownPhase;
  let headline: string;
  let detail: string;

  if (minutesUntil <= -GRACE_MINUTES) {
    phase = 'late';
    headline = 'You should have left';
    detail = 'Go now, and check your flight status on the way.';
  } else if (minutesUntil <= 0) {
    phase = 'now';
    headline = 'Leave now';
    detail = 'This is your moment. Head out.';
  } else if (minutesUntil <= 15) {
    phase = 'imminent';
    headline = 'Almost time';
    detail = 'Shoes on, bags by the door.';
  } else if (minutesUntil <= 120) {
    phase = 'soon';
    headline = 'Start getting ready';
    detail = 'Nothing urgent yet, but begin wrapping up.';
  } else {
    phase = 'far';
    headline = 'Plenty of time';
    detail = 'We will keep counting.';
  }

  return { phase, minutesUntil, hours, minutes, seconds, headline, detail };
}

/**
 * "2h 14m" / "47m" / "7m 41s"
 *
 * Seconds appear only inside the final stretch. Flighty shows minutes rather
 * than seconds on purpose: a number twitching 3,600 times an hour is an
 * attention weapon, and the extra digit tells a traveller nothing they can act
 * on until the last few minutes.
 */
export function formatCountdown(c: CountdownState): string {
  if (c.hours > 0) return `${c.hours}h ${String(c.minutes).padStart(2, '0')}m`;
  if (c.phase === 'imminent' || c.minutes === 0) {
    return c.minutes > 0
      ? `${c.minutes}m ${String(c.seconds).padStart(2, '0')}s`
      : `${c.seconds}s`;
  }
  return `${c.minutes}m`;
}

/**
 * How often to tick.
 *
 * A per-second repaint an hour out is wasted battery on a phone in someone's
 * pocket. Inside the last hour the seconds are the point.
 */
export function tickIntervalMs(c: CountdownState): number {
  // Only the final stretch shows seconds, so only it needs a per-second tick.
  return c.phase === 'imminent' || c.phase === 'now' ? 1_000 : 20_000;
}

/**
 * Widest strings `formatCountdown` can produce. `tabular-nums` keeps a single
 * digit from jittering as it changes, but it does nothing about the STRUCTURE
 * changing — "16m" losing its hour prefix, or "1m 05s" losing its minute
 * prefix down to "59s" — and those are full-width reflows of the hero, live,
 * while the traveller is watching. Render both of these stacked with the real
 * text in a 1x1 CSS grid (`invisible`, not `hidden`, so they still occupy
 * layout) and the container sizes to the widest one, so the swap never moves
 * anything else on screen.
 *
 * Bounded at 99 hours (~4 days) rather than truly unbounded: nobody opens this
 * screen four days ahead of a flight and leaves it running, so a jump past
 * that width is an acceptable, once-ever gap. What these two strings actually
 * cover are the transitions that DO happen mid-session: hours-shown to
 * hours-dropped, and minutes-shown to seconds-only in the final stretch —
 * the second one ticking every second, exactly when attention is highest.
 */
export const HERO_WIDTH_GHOSTS = ['99h 59m', '15m 00s'] as const;
