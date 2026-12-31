import { useMemo, useState, type Ref } from 'react';
import {
  Home, Car, ParkingCircle, Plane, PlaneTakeoff, ShieldCheck, Luggage, Coffee, Clock,
  Baby, Accessibility, Dog, Copy, Share2, CalendarPlus, Check, Bookmark,
  BookmarkCheck, AlertTriangle, ChevronDown, Minus, Plus, DoorOpen,
} from 'lucide-react';
import type { StepIcon, TimelineResult, TravelStyle } from '@/lib/engine';
import { buildReceipt } from '@/lib/engine/receipt';
import {
  applyNudge, clampNudgeMinutes, displayLeaveBy, maxLaterNudgeMinutes, nudgeRisk,
  quantileMakeCount, NUDGE_CAP_MIN, QUANTILE_DOT_COUNT,
} from '@/lib/engine/risk';
import { urgencyFor, urgencyCopy } from '@/lib/engine/urgency';
import { deviceZone, zonesAgree, zoneAbbreviation } from '@/lib/engine/zones';
import { formatCountdown } from '@/lib/countdown';
import { formatClock, downloadIcs } from '@/lib/ics';
import { shareTimeline, buildShareText, copyText } from '@/lib/share';
import { formatDay, formatDuration, dayKey } from '@/lib/format';
import { useCountdown, useWakeLock } from './Countdown';
import { Segmented } from './ui';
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

const CUSHION_OPTIONS: { value: TravelStyle; label: string }[] = [
  { value: 'adventurous', label: 'Tight' },
  { value: 'balanced', label: 'Standard' },
  { value: 'conservative', label: 'Comfortable' },
  { value: 'ultra_conservative', label: 'Extra safe' },
];

const CUSHION_NOTE: Record<TravelStyle, string> = {
  adventurous: 'The least cushion we recommend. You walk up as boarding starts.',
  balanced: 'Enough slack for an ordinary bad day.',
  conservative: 'Through security with time to sit down and get a coffee.',
  ultra_conservative: 'A proper wait on the far side. Nothing to watch the clock for.',
};

interface Row {
  id: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  at: Date;
  detail?: string;
  minutes?: number;
  deadline?: string;
  tone?: 'start' | 'end';
}

/** What to show before a departure time exists. */
export function PlanEmpty() {
  return (
    <section className="card border-dashed px-5 py-8 text-center">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft">
        <PlaneTakeoff className="h-6 w-6 text-primary" />
      </span>
      <h2 className="mt-3 text-base font-semibold text-foreground">
        Your workback plan appears here
      </h2>
      <p className="mx-auto mt-1 max-w-xs text-sm text-muted-foreground">
        Pick your departure hour and AM or PM. We work backwards through boarding,
        security, bags and the drive to the minute you leave home.
      </p>
    </section>
  );
}

export function PlanCard({
  result,
  flightNumber,
  cushion,
  onCushion,
  cushionLocked,
  nudgeMinutes,
  onNudgeChange,
  onSave,
  saved,
  heroRef,
}: {
  result: TimelineResult;
  flightNumber?: string;
  cushion: TravelStyle;
  onCushion: (style: TravelStyle) => void;
  /** True for a legacy saved trip whose cushion cannot be re-expressed. */
  cushionLocked?: boolean;
  nudgeMinutes: number;
  onNudgeChange: (minutes: number) => void;
  onSave: () => void;
  saved: boolean;
  heroRef?: Ref<HTMLDivElement>;
}) {
  const [copied, setCopied] = useState(false);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [mathOpen, setMathOpen] = useState(false);

  /*
   * The nudge translates the whole plan; it never re-estimates it. Everything
   * the traveller acts on reads from `plan` and `shown`, so the headline, the
   * rows, the calendar file and the share text cannot disagree.
   */
  const clampedNudge = useMemo(() => clampNudgeMinutes(result, nudgeMinutes), [result, nudgeMinutes]);
  const maxLaterNudge = useMemo(() => maxLaterNudgeMinutes(result), [result]);
  const riskValue = useMemo(() => nudgeRisk(result, nudgeMinutes), [result, nudgeMinutes]);
  const plan = useMemo(() => applyNudge(result, nudgeMinutes), [result, nudgeMinutes]);
  const shown = useMemo(() => displayLeaveBy(plan), [plan]);
  const receipt = useMemo(() => buildReceipt(result, shown.at), [result, shown.at]);
  const makeCount = quantileMakeCount(riskValue);

  const countdown = useCountdown(shown.at);
  const closed = useMemo(
    () => urgencyCopy(urgencyFor(plan, new Date())),
    // Re-evaluated on every tick so an open tab escalates when a deadline passes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plan, countdown.minutesUntil],
  );
  const leaveNow = !closed && (countdown.phase === 'now' || countdown.phase === 'late');
  useWakeLock(countdown.phase === 'imminent' || countdown.phase === 'now');

  if (!result.steps.length || Number.isNaN(result.departsAt.getTime())) {
    return (
      <section className="card space-y-2 p-6 text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft">
          <AlertTriangle className="h-6 w-6 text-accent-soft-foreground" />
        </span>
        <h2 className="font-semibold text-foreground">That date and time did not work</h2>
        <p className="text-sm text-muted-foreground">
          Check your departure date and time. On the morning clocks go forward, times
          between 2:00 and 3:00 AM do not exist.
        </p>
      </section>
    );
  }

  const tz = plan.timeZone;
  const fmt = (d: Date) => formatClock(d, tz);

  const zoneNote =
    tz && !zonesAgree(deviceZone(), tz)
      ? `Times are ${zoneAbbreviation(tz, plan.departsAt) || 'local'}, the clock at ${result.airport?.city ?? 'the airport'}.`
      : null;

  const leadMinutes = Math.round((result.departsAt.getTime() - shown.at.getTime()) / 60000);
  const leavesDayBefore = dayKey(shown.at, tz) !== dayKey(result.departsAt, tz);

  const mins = countdown.minutesUntil;
  const whenLabel =
    mins > 0 && mins < 24 * 60
      ? `In ${formatCountdown(countdown)}`
      : mins >= 24 * 60
        ? `In ${Math.floor(mins / 1440)} day${Math.floor(mins / 1440) === 1 ? '' : 's'}`
        : null;

  // --- the workback rows ---------------------------------------------------
  const lastStep = plan.steps[plan.steps.length - 1];
  const atGate = new Date(lastStep.at.getTime() + lastStep.duration * 60000);
  const gateWait = Math.max(0, Math.round((result.boardingAt.getTime() - atGate.getTime()) / 60000));
  const boarding = Math.max(
    0,
    Math.round((result.departsAt.getTime() - result.boardingAt.getTime()) / 60000),
  );

  const rows: Row[] = [
    ...plan.steps.map<Row>((s, i) => ({
      id: s.id,
      icon: i === 0 ? DoorOpen : (ICONS[s.icon] ?? Clock),
      label: i === 0 && s.id === 'travel' ? 'Leave home' : s.label,
      at: i === 0 ? shown.at : s.at,
      detail: s.description,
      minutes: s.duration,
      deadline:
        s.id === 'bags' && result.bagDropDeadline
          ? `Bag drop closes ${fmt(result.bagDropDeadline)}`
          : undefined,
      tone: i === 0 ? 'start' : undefined,
    })),
    ...(gateWait > 0
      ? [{
          id: 'gate_wait',
          icon: Coffee,
          label: 'At your gate',
          at: atGate,
          detail: 'Your cushion before boarding',
          minutes: gateWait,
        } satisfies Row]
      : []),
    {
      id: 'boarding',
      icon: Plane,
      label: 'Boarding begins',
      at: result.boardingAt,
      minutes: boarding,
      deadline: `Gate closes ${fmt(result.gateCloseAt)}`,
    },
    {
      id: 'departure',
      icon: PlaneTakeoff,
      label: flightNumber ? `Flight ${flightNumber} departs` : 'Flight departs',
      at: result.departsAt,
      tone: 'end',
    },
  ];
  // The first row can open with a ride wait, so "Leave home" is whichever is first.
  if (rows[0].label !== 'Leave home') rows[0] = { ...rows[0], tone: 'start' };

  const knownAirline = result.airline.code !== '';

  const handleCopy = async () => {
    const ok = await copyText(buildShareText(plan, flightNumber, riskValue));
    setCopied(ok);
    setShareMsg(ok ? 'Plan copied to your clipboard.' : 'Could not copy. Try sharing instead.');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleShare = async () => {
    const outcome = await shareTimeline(plan, flightNumber, riskValue);
    setShareMsg(
      outcome === 'copied' ? 'Plan copied to your clipboard.' : outcome === 'shared' ? 'Shared.' : null,
    );
  };

  return (
    <section className="card-lift overflow-hidden" aria-labelledby="ftb-plan-title">
      {/* ---------------------------------------------------------- answer */}
      <div
        ref={heroRef}
        className={cn('px-5 pb-5 pt-5', leaveNow ? 'bg-accent-soft' : 'bg-primary-soft/60')}
      >
        <h2
          id="ftb-plan-title"
          className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
        >
          {closed ? closed.eyebrow : leaveNow ? 'Time to go' : 'Leave home by'}
        </h2>

        {closed ? (
          <>
            <p className="mt-1 text-3xl font-bold leading-tight text-danger">{closed.title}</p>
            <p className="mt-2 text-sm text-foreground">{closed.detail}</p>
          </>
        ) : (
          <>
            <p className="tnum mt-1 font-bold text-primary text-hero" data-testid="leave-by">
              {fmt(shown.at)}
            </p>
            <p className="mt-2 text-sm font-medium text-foreground">
              {formatDay(shown.at, tz)}
              <span className="text-muted-foreground">
                {' · '}
                {formatDuration(leadMinutes)} before your {fmt(result.departsAt)} flight
              </span>
            </p>
            {leaveNow ? (
              <p className="mt-2 inline-flex rounded-full bg-accent px-3 py-1 text-sm font-bold text-accent-foreground">
                Leave now
              </p>
            ) : whenLabel ? (
              <p className="tnum mt-2 inline-flex rounded-full bg-surface px-3 py-1 text-sm font-semibold text-foreground">
                {whenLabel}
              </p>
            ) : null}
            {leavesDayBefore ? (
              <p className="mt-3 flex items-start gap-2 rounded-lg bg-accent-soft px-3 py-2 text-sm font-semibold text-accent-soft-foreground">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>That is the day before your flight.</span>
              </p>
            ) : null}
          </>
        )}
        {zoneNote ? <p className="mt-2 text-xs font-medium text-primary">{zoneNote}</p> : null}
      </div>

      {/* --------------------------------------------------------- cushion */}
      {closed ? null : (
        <div className="space-y-2 border-t border-border px-5 py-4">
          <p className="text-sm font-semibold text-foreground">How much cushion?</p>
          {cushionLocked ? (
            <p className="text-sm text-muted-foreground">
              This saved trip keeps its original cushion. Change anything below to
              recalculate it.
            </p>
          ) : (
            <>
              <Segmented<TravelStyle>
                label="Cushion"
                value={cushion}
                onChange={onCushion}
                options={CUSHION_OPTIONS}
              />
              <p className="text-xs text-muted-foreground">{CUSHION_NOTE[cushion]}</p>
            </>
          )}
        </div>
      )}

      {/* -------------------------------------------------------- workback */}
      <div className="border-t border-border px-5 py-5">
        <div className="mb-4 flex items-baseline justify-between gap-3">
          <h3 className="text-base font-semibold text-foreground">Your workback plan</h3>
          <span className="tnum text-xs text-muted-foreground">
            {formatDuration(leadMinutes)} door to departure
          </span>
        </div>

        <ol>
          {rows.map((row, i) => {
            const Icon = row.icon;
            const last = i === rows.length - 1;
            return (
              <li key={row.id} className="flex gap-3">
                <span
                  className={cn(
                    'tnum w-[4.6rem] shrink-0 whitespace-nowrap pt-2 text-right text-sm font-bold',
                    row.tone === 'start' ? 'text-primary' : 'text-foreground',
                  )}
                >
                  {fmt(row.at)}
                </span>
                <span className="relative flex w-9 shrink-0 justify-center">
                  {!last ? (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 top-9 w-0.5 rounded bg-border"
                    />
                  ) : null}
                  <span
                    className={cn(
                      'z-10 flex h-9 w-9 items-center justify-center rounded-xl',
                      row.tone === 'start'
                        ? 'bg-primary text-primary-foreground'
                        : row.tone === 'end'
                          ? 'bg-accent text-accent-foreground'
                          : 'bg-muted text-muted-foreground',
                    )}
                  >
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                </span>
                <div className={cn('min-w-0 flex-1 pt-1.5', last ? 'pb-0' : 'pb-5')}>
                  <div className="flex items-baseline justify-between gap-2">
                    <p
                      className={cn(
                        'text-sm font-semibold',
                        row.tone === 'start' ? 'text-primary' : 'text-foreground',
                      )}
                    >
                      {row.label}
                    </p>
                    {row.minutes ? (
                      <span className="tnum shrink-0 text-xs font-medium text-muted-foreground">
                        {formatDuration(row.minutes)}
                      </span>
                    ) : null}
                  </div>
                  {row.detail ? (
                    <p className="mt-0.5 text-xs text-muted-foreground">{row.detail}</p>
                  ) : null}
                  {row.deadline ? (
                    <p className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent-soft-foreground">
                      <AlertTriangle className="h-3 w-3" />
                      {row.deadline}
                    </p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>

        <p className="mt-4 text-xs text-muted-foreground">
          {result.binding === 'bag-drop'
            ? 'Your bag-drop cutoff sets this time. It closes before boarding does.'
            : 'Reaching the gate before boarding sets this time.'}{' '}
          {knownAirline
            ? `Deadlines are ${result.airline.name}'s published cutoffs.`
            : 'Deadlines are typical. Add your flight number under Flight details for your airline’s own.'}
        </p>
      </div>

      {/* --------------------------------------------------------- actions */}
      <div className="space-y-2 border-t border-border px-5 py-4">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            className="btn-primary"
            onClick={() => downloadIcs(plan, { flightNumber })}
          >
            <CalendarPlus className="h-4 w-4" />
            Calendar
          </button>
          <button
            type="button"
            className="btn-ghost"
            onClick={onSave}
            disabled={saved}
          >
            {saved ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
            {saved ? 'Saved' : 'Save trip'}
          </button>
          <button type="button" className="btn-ghost" onClick={handleShare}>
            <Share2 className="h-4 w-4" />
            Share
          </button>
          <button type="button" className="btn-ghost" onClick={handleCopy}>
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
        <p aria-live="polite" className="text-center text-xs text-muted-foreground empty:hidden">
          {shareMsg}
        </p>
      </div>

      {/* ------------------------------------------------------------ math */}
      <div className="border-t border-border">
        <button
          type="button"
          onClick={() => setMathOpen((o) => !o)}
          aria-expanded={mathOpen}
          className="flex min-h-12 w-full items-center justify-between gap-3 px-5 text-left text-sm font-semibold text-foreground hover:bg-muted/50"
        >
          The math, the odds and fine-tuning
          <ChevronDown
            aria-hidden="true"
            className={cn('h-5 w-5 text-muted-foreground transition-transform', mathOpen && 'rotate-180')}
          />
        </button>

        {mathOpen ? (
          <div className="space-y-5 px-5 pb-5">
            {closed ? null : (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1" aria-hidden="true">
                  {Array.from({ length: QUANTILE_DOT_COUNT }, (_, i) => (
                    <span
                      key={i}
                      className={cn(
                        'h-2.5 w-2.5 rounded-full',
                        i < makeCount ? 'bg-success' : 'bg-danger/50',
                      )}
                    />
                  ))}
                </div>
                <p className="text-sm text-muted-foreground">
                  Leave at <span className="tnum font-semibold text-foreground">{fmt(shown.at)}</span>{' '}
                  and you make it in about{' '}
                  <span className="font-semibold text-foreground">
                    {makeCount} of {QUANTILE_DOT_COUNT}
                  </span>{' '}
                  trips. An estimate of spread, not a measured miss rate.
                </p>
              </div>
            )}

            {closed || leaveNow ? null : (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-muted/60 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">Fine-tune</p>
                  <p className="text-xs text-muted-foreground" aria-live="polite">
                    {clampedNudge === 0
                      ? `Up to ${NUDGE_CAP_MIN} min either way.`
                      : `${Math.abs(clampedNudge)} min ${clampedNudge > 0 ? 'later' : 'earlier'} than our answer.`}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    className="btn-ghost h-11 w-11 !px-0"
                    onClick={() => onNudgeChange(clampedNudge - 1)}
                    disabled={clampedNudge <= -NUDGE_CAP_MIN}
                    aria-label="Leave one minute earlier"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="tnum w-9 text-center text-sm font-bold text-foreground">
                    {clampedNudge > 0 ? `+${clampedNudge}` : clampedNudge}
                  </span>
                  <button
                    type="button"
                    className="btn-ghost h-11 w-11 !px-0"
                    onClick={() => onNudgeChange(clampedNudge + 1)}
                    disabled={clampedNudge >= maxLaterNudge}
                    aria-label="Leave one minute later"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}

            {receipt.rows.length ? (
              <div className="space-y-2.5">
                <p className="text-sm font-semibold text-foreground">Where each number comes from</p>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium text-foreground">Departure</span>
                  <span className="tnum font-bold text-foreground">{fmt(receipt.departsAt)}</span>
                </div>
                {receipt.rows.map((row) => (
                  <div key={row.id} className="border-l-2 border-border pl-3">
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="text-muted-foreground">
                        minus {row.label} ({formatDuration(row.minutes)})
                      </span>
                      <span className="tnum font-semibold text-foreground">{fmt(row.at)}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">{row.source}</p>
                  </div>
                ))}
                {receipt.aside ? (
                  <p className="text-xs text-muted-foreground">{receipt.aside}</p>
                ) : null}
                <div className="flex items-baseline justify-between gap-3 border-t border-border pt-2 text-sm">
                  <span className="font-semibold text-primary">Leave by</span>
                  <span className="tnum font-bold text-primary">{fmt(receipt.leaveBy)}</span>
                </div>
                {clampedNudge !== 0 ? (
                  <p className="text-xs text-muted-foreground">
                    That is our answer before your {Math.abs(clampedNudge)} minute fine-tune.
                  </p>
                ) : null}
              </div>
            ) : null}

            <p className="text-xs text-muted-foreground">
              {result.airport
                ? `Tuned for ${result.airport.name}.`
                : 'No airport selected, so these are conservative defaults.'}{' '}
              Estimates only. Check your airline for the official cutoff.
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
