import { describe, it, expect } from 'vitest';
import {
  countdownFor, formatCountdown, formatCountdownParts, tickIntervalMs, HERO_WIDTH_GHOSTS,
} from './countdown';

const at = (minutesFromNow: number, now = new Date(2026, 7, 14, 12, 0, 0)) => ({
  leaveBy: new Date(now.getTime() + minutesFromNow * 60000),
  now,
});

describe('countdownFor', () => {
  it('names each phase at the right distance', () => {
    const cases: [number, string][] = [
      [300, 'far'],
      [121, 'far'],
      [120, 'soon'],
      [45, 'soon'],
      [16, 'soon'],
      [15, 'imminent'],
      [1, 'imminent'],
      [0, 'now'],
      [-5, 'now'],
      [-10, 'late'],
      [-60, 'late'],
    ];
    for (const [mins, phase] of cases) {
      const { leaveBy, now } = at(mins);
      expect(countdownFor(leaveBy, now).phase, `${mins} min`).toBe(phase);
    }
  });

  it('keeps saying "leave now" through a short grace window', () => {
    // Snapping straight to "you should have left" the second the clock ticks
    // over is unkind and unhelpful — you can still make it.
    const { leaveBy, now } = at(-3);
    const c = countdownFor(leaveBy, now);
    expect(c.phase).toBe('now');
    expect(c.headline).toBe('Leave now');
  });

  it('reports signed minutes so callers can tell past from future', () => {
    expect(countdownFor(...Object.values(at(30)) as [Date, Date]).minutesUntil).toBeCloseTo(30);
    expect(countdownFor(...Object.values(at(-30)) as [Date, Date]).minutesUntil).toBeCloseTo(-30);
  });

  it('breaks the remaining time into whole units', () => {
    const { leaveBy, now } = at(0);
    const later = new Date(leaveBy.getTime() + (2 * 3600 + 14 * 60 + 6) * 1000);
    const c = countdownFor(later, now);
    expect([c.hours, c.minutes, c.seconds]).toEqual([2, 14, 6]);
  });
});

describe('formatCountdown', () => {
  it('shows seconds only once they matter', () => {
    const now = new Date(2026, 7, 14, 12, 0, 0);
    const fmt = (secs: number) =>
      formatCountdown(countdownFor(new Date(now.getTime() + secs * 1000), now));

    expect(fmt(2 * 3600 + 14 * 60)).toBe('2h 14m'); // hours: no seconds
    expect(fmt(14 * 60 + 6)).toBe('14m 06s');       // minutes: seconds appear
    expect(fmt(42)).toBe('42s');                    // final minute
  });

  it('zero-pads so the digits do not jump around', () => {
    const now = new Date(2026, 7, 14, 12, 0, 0);
    const c = countdownFor(new Date(now.getTime() + (5 * 60 + 3) * 1000), now);
    expect(formatCountdown(c)).toBe('5m 03s');
  });
});

describe('formatCountdownParts', () => {
  // The parts exist so TimelineView can animate only the minute digit
  // (.animate-digit-in) and never the seconds. That split must never change
  // what's actually on screen — concatenating the parts back together has
  // to reproduce formatCountdown's own string exactly, for every shape it
  // can produce.
  it('concatenates back to exactly what formatCountdown produces', () => {
    const now = new Date(2026, 7, 14, 12, 0, 0);
    for (let secs = 0; secs <= 99 * 3600 + 59 * 60 + 59; secs += 37) {
      const c = countdownFor(new Date(now.getTime() + secs * 1000), now);
      const p = formatCountdownParts(c);
      const joined = `${p.hoursPrefix}${p.minutesText}${p.minutesSuffix}${p.secondsText}`;
      expect(joined, `${secs}s remaining`).toBe(formatCountdown(c));
    }
  });

  it('never puts seconds in the part that animates', () => {
    const now = new Date(2026, 7, 14, 12, 0, 0);
    for (let secs = 0; secs <= 3600; secs += 5) {
      const p = formatCountdownParts(countdownFor(new Date(now.getTime() + secs * 1000), now));
      expect(p.minutesText).not.toMatch(/s/);
    }
  });

  it('isolates the minute number on its own with no unit attached', () => {
    const now = new Date(2026, 7, 14, 12, 0, 0);
    expect(formatCountdownParts(countdownFor(new Date(now.getTime() + 47 * 60000), now)))
      .toEqual({ hoursPrefix: '', minutesText: '47', minutesSuffix: 'm', secondsText: '' });
    expect(formatCountdownParts(
      countdownFor(new Date(now.getTime() + (2 * 3600 + 14 * 60) * 1000), now),
    )).toEqual({ hoursPrefix: '2h ', minutesText: '14', minutesSuffix: 'm', secondsText: '' });
    expect(formatCountdownParts(
      countdownFor(new Date(now.getTime() + (5 * 60 + 3) * 1000), now),
    )).toEqual({ hoursPrefix: '', minutesText: '5', minutesSuffix: 'm', secondsText: ' 03s' });
    expect(formatCountdownParts(countdownFor(new Date(now.getTime() + 42 * 1000), now)))
      .toEqual({ hoursPrefix: '', minutesText: '', minutesSuffix: '', secondsText: '42s' });
  });
});

describe('HERO_WIDTH_GHOSTS', () => {
  it('is never shorter than what formatCountdown actually produces inside the documented 99h bound', () => {
    // A width-reservation guard, not a phase test: this is what would silently
    // break if formatCountdown's shape ever changed (padding removed, a unit
    // added) without updating the ghost strings the hero reserves space for.
    const now = new Date(2026, 7, 14, 12, 0, 0);
    const maxGhostLen = Math.max(...HERO_WIDTH_GHOSTS.map((g) => g.length));
    const boundSeconds = 99 * 3600 + 59 * 60 + 59;
    for (let secs = 0; secs <= boundSeconds; secs += 37) {
      const c = countdownFor(new Date(now.getTime() + secs * 1000), now);
      expect(formatCountdown(c).length, `${secs}s remaining`).toBeLessThanOrEqual(maxGhostLen);
    }
  });
});

describe('tickIntervalMs', () => {
  it('only ticks per-second when seconds are actually on screen', () => {
    // A number twitching 3,600 times an hour is an attention weapon, and it
    // burns battery in a pocket. Per-second repaints are reserved for the
    // final stretch, which is the only phase that renders seconds.
    for (const mins of [300, 120, 45, 20]) {
      const { leaveBy, now } = at(mins);
      expect(tickIntervalMs(countdownFor(leaveBy, now)), `${mins} min`).toBe(20_000);
    }
    for (const mins of [15, 5, 0, -3]) {
      const { leaveBy, now } = at(mins);
      expect(tickIntervalMs(countdownFor(leaveBy, now)), `${mins} min`).toBe(1_000);
    }
  });
});

describe('display cadence', () => {
  it('shows seconds only once they can be acted on', () => {
    const fmt = (m: number) => {
      const { leaveBy, now } = at(m);
      return formatCountdown(countdownFor(leaveBy, now));
    };
    expect(fmt(300)).toBe('5h 00m');   // hours: no seconds
    expect(fmt(47)).toBe('47m');       // soon: no seconds, no twitching
    expect(fmt(12)).toMatch(/^12m \d{2}s$/); // imminent: seconds matter now
  });
});
