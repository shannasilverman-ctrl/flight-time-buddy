import { describe, it, expect } from 'vitest';
import { countdownFor, formatCountdown, tickIntervalMs } from './countdown';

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

describe('tickIntervalMs', () => {
  it('ticks slowly when far out and every second when close', () => {
    const { leaveBy, now } = at(300);
    expect(tickIntervalMs(countdownFor(leaveBy, now))).toBe(30_000);

    const near = at(20);
    expect(tickIntervalMs(countdownFor(near.leaveBy, near.now))).toBe(1_000);
  });
});
