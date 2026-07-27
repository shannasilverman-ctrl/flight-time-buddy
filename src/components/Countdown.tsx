import { useEffect, useRef, useState } from 'react';
import { countdownFor, tickIntervalMs, type CountdownState } from '@/lib/countdown';

/**
 * The live clock, as a hook.
 *
 * Extracted from the old card component so the countdown can BE the hero
 * rather than sit above it. The result screen previously rendered a static
 * clock time at 52px and this — the only thing on screen that moves, and the
 * only reason to keep the tab open — at 18px in a corner. The clock time is
 * what you write down; the countdown is what you watch.
 *
 * Two details decide whether this works on a phone:
 *
 *   - The tick rate follows the phase, so a per-second repaint only happens
 *     when seconds are actually on screen.
 *   - It recomputes on `visibilitychange`. Mobile throttles background timers
 *     hard, so a pocketed phone would otherwise surface a stale figure at
 *     exactly the wrong moment.
 *
 * The timer derives from an absolute target every tick and never decrements,
 * so it cannot accumulate drift, and it re-aligns to the second boundary so
 * the digit changes when the wall clock does.
 */
export function useCountdown(leaveBy: Date): CountdownState {
  const [state, setState] = useState<CountdownState>(() => countdownFor(leaveBy, new Date()));
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;

    const schedule = () => {
      if (cancelled) return;
      const next = countdownFor(leaveBy, new Date());
      setState(next);

      const interval = tickIntervalMs(next);
      // Land on the boundary rather than drifting a few ms later each time.
      const delay = interval - (Date.now() % interval);
      timer.current = window.setTimeout(schedule, delay);
    };

    schedule();

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        window.clearTimeout(timer.current);
        schedule();
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      window.clearTimeout(timer.current);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [leaveBy]);

  return state;
}

/**
 * Keep the screen awake once it is nearly time, so a phone propped on the
 * kitchen counter does not black out at the moment you are watching it.
 */
export function useWakeLock(active: boolean) {
  const sentinel = useRef<WakeLockSentinel | null>(null);

  useEffect(() => {
    let cancelled = false;

    const acquire = async () => {
      try {
        if (active && !sentinel.current && 'wakeLock' in navigator) {
          const lock = await navigator.wakeLock.request('screen');
          if (cancelled) {
            void lock.release().catch(() => {});
          } else {
            sentinel.current = lock;
          }
        }
      } catch {
        // Denied or unsupported — the countdown still works.
      }
    };
    void acquire();

    return () => {
      cancelled = true;
      if (!active && sentinel.current) {
        void sentinel.current.release().catch(() => {});
        sentinel.current = null;
      }
    };
  }, [active]);
}
