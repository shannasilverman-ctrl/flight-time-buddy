import { useState } from 'react';
import {
  Home, Car, ParkingCircle, Plane, ShieldCheck, Luggage, Coffee, Clock,
  Baby, Accessibility, Dog, Copy, Share2, CalendarPlus, Check, MapPin,
  Bookmark, BookmarkCheck, Pencil, AlertTriangle,
} from 'lucide-react';
import { useMemo } from 'react';
import type { StepIcon, TimelineResult } from '@/lib/engine';
import { riskProfile, describeRisk } from '@/lib/engine/risk';
import { formatClock, downloadIcs } from '@/lib/ics';
import { shareTimeline, buildShareText, copyText } from '@/lib/share';
import { cn } from '@/lib/cn';

const ICONS: Record<StepIcon, React.ComponentType<{ className?: string }>> = {
  home: Home,
  car: Car,
  parking: ParkingCircle,
  plane: Plane,
  security: ShieldCheck,
  luggage: Luggage,
  coffee: Coffee,
  clock: Clock,
  baby: Baby,
  accessibility: Accessibility,
  dog: Dog,
};

function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

export function TimelineView({
  result,
  flightNumber,
  onEdit,
  onSave,
  saved,
  note,
}: {
  result: TimelineResult;
  flightNumber?: string;
  onEdit: () => void;
  onSave?: () => void;
  saved?: boolean;
  note?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const risk = useMemo(() => riskProfile(result), [result]);

  const dateLabel = result.departsAt.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const leavesOnEarlierDay =
    result.leaveBy.toDateString() !== result.departsAt.toDateString();

  const isPast = result.leaveBy.getTime() < Date.now();

  const handleCopy = async () => {
    const ok = await copyText(buildShareText(result, flightNumber));
    setCopied(ok);
    setShareMsg(ok ? 'Timeline copied to your clipboard.' : 'Could not copy — try sharing instead.');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleShare = async () => {
    const outcome = await shareTimeline(result, flightNumber);
    if (outcome === 'copied') setShareMsg('Timeline copied to your clipboard.');
    else if (outcome === 'shared') setShareMsg('Shared.');
    else setShareMsg(null);
  };

  return (
    <div className="space-y-5">
      {/* The answer */}
      <section className="card-lift animate-rise overflow-hidden">
        <div className="space-y-1 border-b border-border bg-primary-soft/60 px-5 py-4">
          <p className="text-sm font-medium text-muted-foreground">{dateLabel}</p>
          {flightNumber ? (
            <p className="text-sm font-semibold text-foreground">Flight {flightNumber}</p>
          ) : null}
        </div>

        <div className="space-y-4 px-5 py-6">
          <div>
            <p className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
              Leave by
            </p>
            <p className="tnum mt-1 font-bold text-primary text-hero">
              {formatClock(result.leaveBy)}
            </p>
            {leavesOnEarlierDay ? (
              <p className="mt-1 text-sm font-medium text-accent-foreground">
                the day before —{' '}
                {result.leaveBy.toLocaleDateString('en-US', {
                  weekday: 'long',
                  month: 'short',
                  day: 'numeric',
                })}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-4 text-sm">
            <span className="text-muted-foreground">
              Departure{' '}
              <span className="tnum font-semibold text-foreground">
                {formatClock(result.departsAt)}
              </span>
            </span>
            <span className="text-muted-foreground">
              Door to gate{' '}
              <span className="tnum font-semibold text-foreground">
                {formatDuration(result.totalMinutes)}
              </span>
            </span>
          </div>

          {/* Price the risk instead of just asserting a time. Travellers
              over-arrive because nobody tells them what the slack is worth. */}
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              If you'd rather leave
            </p>
            <div className="grid grid-cols-3 gap-2">
              {[risk.tighter, risk.recommended, risk.safer].map((o, i) => (
                <div
                  key={o.label}
                  className={cn(
                    'rounded-xl px-2.5 py-2 text-center',
                    i === 1 ? 'bg-primary-soft' : 'bg-muted',
                  )}
                >
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {o.label}
                  </p>
                  <p
                    className={cn(
                      'tnum text-sm font-bold',
                      i === 1 ? 'text-primary' : 'text-foreground',
                    )}
                  >
                    {formatClock(o.leaveBy)}
                  </p>
                  <p className="mt-0.5 text-[10px] leading-tight text-muted-foreground">
                    {describeRisk(o.risk)} rushed
                  </p>
                </div>
              ))}
            </div>
            <p className="text-[11px] leading-snug text-muted-foreground">
              Rough odds of feeling rushed, based on how much security waits and
              traffic actually swing. Estimates, not measured miss rates — nobody
              publishes those.
            </p>
          </div>

          {/* The hard deadlines. These are the numbers that actually make
              people miss flights, so they get their own block rather than
              being buried in the step list. */}
          <div className="space-y-2 rounded-xl bg-muted/60 px-3.5 py-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {result.airline.name} deadlines
            </p>
            {result.bagDropDeadline ? (
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span
                  className={cn(
                    'flex items-center gap-1.5',
                    result.binding === 'bag-drop'
                      ? 'font-semibold text-foreground'
                      : 'text-muted-foreground',
                  )}
                >
                  <Luggage className="h-3.5 w-3.5" /> Bags accepted until
                </span>
                <span className="tnum font-semibold text-foreground">
                  {formatClock(result.bagDropDeadline)}
                </span>
              </div>
            ) : null}
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span
                className={cn(
                  'flex items-center gap-1.5',
                  result.binding === 'boarding'
                    ? 'font-semibold text-foreground'
                    : 'text-muted-foreground',
                )}
              >
                <Plane className="h-3.5 w-3.5" /> Boarding begins
              </span>
              <span className="tnum font-semibold text-foreground">
                {formatClock(result.boardingAt)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <AlertTriangle className="h-3.5 w-3.5" /> Gate closes
              </span>
              <span className="tnum font-semibold text-danger">
                {formatClock(result.gateCloseAt)}
              </span>
            </div>
            <p className="border-t border-border pt-2 text-xs text-muted-foreground">
              {result.binding === 'bag-drop'
                ? 'Your bag drop cutoff is what sets this time — it closes before boarding does.'
                : 'Getting to the gate is what sets this time.'}
            </p>
          </div>

          {result.airport ? (
            <p className="flex items-start gap-2 text-xs text-muted-foreground">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <span>
                Tuned for{' '}
                <span className="font-medium text-foreground">{result.airport.name}</span>
                {result.airport.busy ? ' · busy hub' : ''}
                {result.airport.notes ? ` · ${result.airport.notes}` : ''}
              </span>
            </p>
          ) : (
            <p className="flex items-start gap-2 text-xs text-muted-foreground">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                No airport selected — using conservative defaults. Pick your airport for
                times tuned to it.
              </span>
            </p>
          )}

          {note ? (
            <p className="text-xs text-muted-foreground">{note}</p>
          ) : null}
        </div>
      </section>

      {isPast ? (
        <div className="flex items-start gap-2.5 rounded-xl bg-accent-soft px-3.5 py-3 text-sm text-accent-foreground">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>This leave-by time has already passed. Check the date and time.</span>
        </div>
      ) : null}

      {/* Actions */}
      <div className="grid grid-cols-3 gap-2">
        <button type="button" className="btn-ghost" onClick={handleCopy}>
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          <span className="hidden xs:inline">{copied ? 'Copied' : 'Copy'}</span>
          <span className="xs:hidden">{copied ? 'Copied' : 'Copy'}</span>
        </button>
        <button type="button" className="btn-ghost" onClick={handleShare}>
          <Share2 className="h-4 w-4" />
          Share
        </button>
        <button
          type="button"
          className="btn-ghost"
          onClick={() => downloadIcs(result, { flightNumber })}
        >
          <CalendarPlus className="h-4 w-4" />
          Calendar
        </button>
      </div>

      <div aria-live="polite" className="sr-only">
        {shareMsg}
      </div>
      {shareMsg ? (
        <p className="text-center text-xs text-muted-foreground">{shareMsg}</p>
      ) : null}

      {onSave ? (
        <button
          type="button"
          className={cn('w-full', saved ? 'btn-ghost' : 'btn-accent')}
          onClick={onSave}
          disabled={saved}
        >
          {saved ? (
            <>
              <BookmarkCheck className="h-4 w-4" /> Saved to this device
            </>
          ) : (
            <>
              <Bookmark className="h-4 w-4" /> Save this trip
            </>
          )}
        </button>
      ) : null}

      {/* The plan */}
      <section className="card p-5">
        <h2 className="mb-4 text-base font-semibold text-foreground">Your plan</h2>
        <ol className="relative">
          {result.steps.map((step, i) => {
            const Icon = ICONS[step.icon] ?? Clock;
            const isFirst = i === 0;
            return (
              <li key={step.id} className="relative flex gap-4 pb-5 last:pb-0">
                <div className="relative flex flex-col items-center">
                  <span
                    className={cn(
                      'z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                      isFirst ? 'bg-primary' : 'bg-muted',
                    )}
                  >
                    <Icon
                      className={cn(
                        'h-5 w-5',
                        isFirst ? 'text-primary-foreground' : 'text-muted-foreground',
                      )}
                    />
                  </span>
                  <span
                    className="absolute top-10 h-full w-0.5 bg-border"
                    aria-hidden="true"
                  />
                </div>

                <div className="min-w-0 flex-1 pt-0.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3
                      className={cn(
                        'text-sm font-semibold',
                        isFirst ? 'text-primary' : 'text-foreground',
                      )}
                    >
                      {step.label}
                    </h3>
                    <span
                      className={cn(
                        'tnum shrink-0 text-base font-bold',
                        isFirst ? 'text-primary' : 'text-foreground',
                      )}
                    >
                      {formatClock(step.at)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">{step.description}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground/70">
                    allow {formatDuration(step.duration)}
                  </p>
                </div>
              </li>
            );
          })}

          {/* Departure */}
          <li className="relative flex gap-4">
            <span className="z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent">
              <Plane className="h-5 w-5 text-accent-foreground" />
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-sm font-semibold text-foreground">Departure</h3>
                <span className="tnum shrink-0 text-base font-bold text-foreground">
                  {formatClock(result.departsAt)}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {flightNumber ? `Flight ${flightNumber} pushes back` : 'Wheels up'}
              </p>
            </div>
          </li>
        </ol>
      </section>

      <button type="button" className="btn-ghost w-full" onClick={onEdit}>
        <Pencil className="h-4 w-4" />
        Adjust this plan
      </button>

      <p className="px-2 text-center text-xs text-muted-foreground">
        Estimates only. Security waits and traffic vary — check your airline for the
        official cutoff.
      </p>
    </div>
  );
}
