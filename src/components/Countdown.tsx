import { useEffect, useRef, useState } from 'react';
import { Clock, DoorOpen, AlertTriangle, Hourglass } from 'lucide-react';
import { countdownFor, formatCountdown, tickIntervalMs, type CountdownState } from '@/lib/countdown';
import { cn } from '@/lib/cn';

const ICONS = {
  far: Hourglass,
  soon: Clock,
  imminent: Clock,
  now: DoorOpen,
  late: AlertTriangle,
} as const;

/**
 * The live clock.
 *
 * Re-ticks on an interval scaled to urgency, and holds a screen wake lock once
 * we are inside the final stretch so a phone propped on the counter does not
 * black out at the moment it matters.
 */
export function Countdown({ leaveBy }: { leaveBy: Date }) {
  const [state, setState] = useState<CountdownState>(() => countdownFor(leaveBy, new Date()));
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;

    const schedule = () => {
      if (cancelled) return;
      const next = countdownFor(leaveBy, new Date());
      setState(next);
      timer.current = window.setTimeout(schedule, tickIntervalMs(next));
    };

    schedule();

    /**
     * Recompute immediately on return to the tab.
     *
     * Background timers are throttled hard on mobile, so a phone that has been
     * in a pocket for an hour would otherwise show a stale figure at exactly
     * the wrong moment.
     */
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

  // Keep the screen awake once it is nearly time.
  const wakeLock = useRef<WakeLockSentinel | null>(null);
  useEffect(() => {
    const wants = state.phase === 'imminent' || state.phase === 'now';
    let released = false;

    const acquire = async () => {
      try {
        if (wants && !wakeLock.current && 'wakeLock' in navigator) {
          wakeLock.current = await navigator.wakeLock.request('screen');
        }
      } catch {
        // Denied or unsupported — the countdown still works.
      }
    };
    void acquire();

    return () => {
      if (released) return;
      released = true;
      if (!wants && wakeLock.current) {
        void wakeLock.current.release().catch(() => {});
        wakeLock.current = null;
      }
    };
  }, [state.phase]);

  const Icon = ICONS[state.phase];
  const urgent = state.phase === 'now' || state.phase === 'late';

  return (
    <section
      className={cn(
        'flex items-center gap-3.5 rounded-[var(--radius)] border px-4 py-3.5',
        urgent
          ? 'border-transparent bg-accent text-accent-foreground'
          : state.phase === 'imminent'
            ? 'border-transparent bg-primary-soft'
            : 'border-border bg-surface',
      )}
      aria-live="polite"
      aria-atomic="true"
    >
      <span
        className={cn(
          'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
          urgent ? 'bg-accent-foreground/15' : 'bg-muted',
        )}
      >
        <Icon
          className={cn(
            'h-5 w-5',
            urgent ? 'text-accent-foreground' : 'text-muted-foreground',
          )}
        />
      </span>

      <div className="min-w-0 flex-1">
        <p
          className={cn(
            'text-sm font-semibold',
            urgent ? 'text-accent-foreground' : 'text-foreground',
          )}
        >
          {state.headline}
        </p>
        <p
          className={cn(
            'text-xs',
            urgent ? 'text-accent-foreground/80' : 'text-muted-foreground',
          )}
        >
          {state.detail}
        </p>
      </div>

      {state.phase !== 'now' && state.phase !== 'late' ? (
        <p
          className={cn(
            'tnum shrink-0 text-lg font-bold',
            state.phase === 'imminent' ? 'text-primary' : 'text-foreground',
          )}
        >
          {formatCountdown(state)}
        </p>
      ) : null}
    </section>
  );
}
