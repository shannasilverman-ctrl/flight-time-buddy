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
 * The hero string split at the one seam that animates.
 *
 * The minute number is the thing a traveller re-reads on every glance, so
 * it is the only part the UI slides in when it changes (`.animate-digit-in`
 * in TimelineView, keyed on `minutesText` so React only replays the
 * animation when the value itself changes, not on every tick). Everything
 * else — the hour prefix, the "m"/"s" units, and critically the seconds —
 * stays plain interpolated text with no animation class attached. Seconds in
 * particular must never animate: WCAG 2.2 SC 2.2.2 flags repeating motion
 * like that, and animating a number that ticks once a second would also
 * paper over the exact timer drift a static swap makes visible.
 */
export interface CountdownParts {
  /** "2h " when hours are shown, else "". Never animated. */
  hoursPrefix: string;
  /** The minute number as shown — "14", "47", "7", or "" when only seconds
   * are on screen. The one thing that animates. */
  minutesText: string;
  /** "m" when `minutesText` is non-empty, else "". Never animated. */
  minutesSuffix: string;
  /** " 41s", "41s", or "" when hours are shown. Never animated. */
  secondsText: string;
}

export function formatCountdownParts(c: CountdownState): CountdownParts {
  if (c.hours > 0) {
    return {
      hoursPrefix: `${c.hours}h `,
      minutesText: String(c.minutes).padStart(2, '0'),
      minutesSuffix: 'm',
      secondsText: '',
    };
  }
  if (c.phase === 'imminent' || c.minutes === 0) {
    if (c.minutes > 0) {
      return {
        hoursPrefix: '',
        minutesText: String(c.minutes),
        minutesSuffix: 'm',
        secondsText: ` ${String(c.seconds).padStart(2, '0')}s`,
      };
    }
    return { hoursPrefix: '', minutesText: '', minutesSuffix: '', secondsText: `${c.seconds}s` };
  }
  return { hoursPrefix: '', minutesText: String(c.minutes), minutesSuffix: 'm', secondsText: '' };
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
  const p = formatCountdownParts(c);
  return `${p.hoursPrefix}${p.minutesText}${p.minutesSuffix}${p.secondsText}`;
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
