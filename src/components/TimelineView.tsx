import { useState } from 'react';
import {
  Home, Car, ParkingCircle, Plane, ShieldCheck, Luggage, Coffee, Clock,
  Baby, Accessibility, Dog, Copy, Share2, CalendarPlus, Check, MapPin,
  Bookmark, BookmarkCheck, Pencil, AlertTriangle, Minus, Plus, ChevronDown,
  Receipt as ReceiptIcon,
} from 'lucide-react';
import { useMemo } from 'react';
import type { StepIcon, TimelineResult } from '@/lib/engine';
import { buildReceipt } from '@/lib/engine/receipt';
import {
  riskProfile, describeRisk, hasTighterOption, displayLeaveBy, shouldRound, floorToFive,
  applyNudge, clampNudgeMinutes, maxLaterNudgeMinutes, nudgeRisk, NUDGE_CAP_MIN,
  quantileMakeCount, QUANTILE_DOT_COUNT,
} from '@/lib/engine/risk';
import { useCountdown, useWakeLock } from './Countdown';
import { formatCountdownParts, HERO_WIDTH_GHOSTS } from '@/lib/countdown';
import { formatClock, downloadIcs } from '@/lib/ics';
import { deviceZone, zonesAgree, zoneAbbreviation } from '@/lib/engine/zones';
import { shareTimeline, buildShareText, copyText } from '@/lib/share';
import { urgencyFor, urgencyCopy } from '@/lib/engine/urgency';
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
  nudgeMinutes = 0,
  onNudgeChange,
  assumptions,
}: {
  result: TimelineResult;
  flightNumber?: string;
  onEdit: () => void;
  onSave?: () => void;
  saved?: boolean;
  note?: string;
  /**
   * The facts the plan currently assumes, shown as a tappable row under the
   * answer. The old flow asked every question BEFORE showing anything; the
   * single flow shows the answer from what it has and names its assumptions so
   * the traveller can see at a glance whether any are wrong — and one tap goes
   * back to fix exactly that.
   */
  assumptions?: string[];
  /** Manual ±10 min adjustment on top of the computed plan. */
  nudgeMinutes?: number;
  onNudgeChange?: (minutes: number) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  /**
   * The nudge is a display-layer translation of the whole plan (see
   * `applyNudge`), never a re-estimate. Everything the traveller actually
   * acts on — the hero, the walked timeline, the calendar file, the share
   * text — reads from `plan`. The risk framing below stays anchored to the
   * model's own, un-nudged recommendation, since that is a different
   * question ("what does OUR answer look like relative to safer/riskier
   * alternatives") from "where did the traveller personally move it".
   */
  const clampedNudge = useMemo(() => clampNudgeMinutes(result, nudgeMinutes), [result, nudgeMinutes]);
  const maxLaterNudge = useMemo(() => maxLaterNudgeMinutes(result), [result]);
  const nudgeRiskValue = useMemo(() => nudgeRisk(result, nudgeMinutes), [result, nudgeMinutes]);
  const plan = useMemo(() => applyNudge(result, nudgeMinutes), [result, nudgeMinutes]);
  const risk = useMemo(() => riskProfile(result), [result]);
  const showTighter = useMemo(() => hasTighterOption(result), [result]);
  /**
   * Kay et al. (CHI 2016): a quantile dotplot — "you make it in 19 of these
   * 20" — communicates the same spread as `describeRisk`'s odds phrase but as
   * a frequency a reader counts rather than a probability they interpret.
   * Reads off the RECOMMENDED option specifically, since that is the plan
   * being shown, not the tighter/safer alternatives beside it.
   */
  const recommendedMakeCount = useMemo(
    () => quantileMakeCount(risk.recommended.risk),
    [risk],
  );
  /**
   * Every time on this screen is a moment AT THE AIRPORT.
   *
   * Bound once here rather than passed to each of the call sites below, so a
   * future addition cannot quietly render one time on the device's clock and
   * the rest on the airport's — which is exactly the kind of drift that made
   * this whole class of bug invisible.
   */
  const fmtClock = (d: Date) => formatClock(d, plan.timeZone);

  /**
   * Say which clock these times are on, but only when it differs from theirs.
   *
   * "Leave by 6:00 AM" is useless-to-dangerous if the reader assumes their own
   * clock and the flight is three zones away. Compared by rendered OFFSET
   * rather than zone name, so a Los Angeles traveller planning a Vancouver
   * flight is not nagged about a difference that does not exist on the clock.
   */
  const zoneNote = useMemo(() => {
    if (!plan.timeZone) return null;
    const here = deviceZone();
    if (zonesAgree(here, plan.timeZone)) return null;
    const abbr = zoneAbbreviation(plan.timeZone, plan.departsAt);
    return `All times ${abbr ? `in ${abbr}, ` : ''}local to ${result.airport?.city ?? plan.timeZone}.`;
  }, [plan.timeZone, plan.departsAt, result.airport]);

  const shown = useMemo(() => displayLeaveBy(plan), [plan]);
  /**
   * The alternatives must be rounded on the same rule as the hero, or the
   * screen contradicts itself — the headline said 10:00 while the row beneath
   * it said 10:02 for the very same option.
   */
  const roundOption = useMemo(() => {
    const on = shouldRound(result);
    return (d: Date) => (on ? floorToFive(d) : d);
  }, [result]);
  /*
   * The countdown must count to the time on screen.
   *
   * It counted to plan.leaveBy while the headline showed displayLeaveBy(plan) —
   * so with clientNow 08:49:25 and a 11:48 departure the h1 read "Leave by
   * 9:48 AM" while the countdown read "58m", which lands at 9:47. The one
   * number this product exists to produce disagreed with itself by up to four
   * minutes, in the direction that makes a traveller later.
   */
  const countdown = useCountdown(shown.at);
  const heroParts = useMemo(() => formatCountdownParts(countdown), [countdown]);

  /**
   * Whether a hard deadline has already passed.
   *
   * Keyed off the countdown's own minute value so it re-evaluates on every
   * tick — a traveller who leaves this screen open while the gate closes must
   * see it escalate, not sit on a stale "Leave now" from when the page loaded.
   */
  const closed = useMemo(
    () => urgencyCopy(urgencyFor(plan, new Date())),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plan, countdown.minutesUntil],
  );

  /**
   * What a screen reader should hear, and when.
   *
   * Only at thresholds a traveller would act on — never on every tick. The
   * string is stable between thresholds, so the live region does not fire.
   */
  const countdownAnnouncement = useMemo(() => {
    if (closed) return '';
    const m = countdown.minutesUntil;
    if (!Number.isFinite(m)) return '';
    if (m <= 0) return 'Time to leave now.';
    if (m <= 1) return 'Under a minute until you should leave.';
    /*
     * "UNDER n minutes", never "n minutes".
     *
     * The first cut named the threshold bucket directly, so with 1m 07s left on
     * screen it announced "3 minutes until you should leave" — overstating the
     * time remaining, which is the one direction that costs a flight. Phrasing
     * the bucket as an upper bound is true at every point inside it and still
     * changes only when a threshold is crossed, so the live region stays quiet.
     */
    for (const t of [3, 5, 10, 15, 30, 60]) {
      if (m <= t) return `Under ${t} minutes until you should leave.`;
    }
    return '';
  }, [countdown.minutesUntil, closed]);

  const urgent = countdown.phase === 'now' || countdown.phase === 'late';
  useWakeLock(countdown.phase === 'imminent' || countdown.phase === 'now');
  /** False when we fell back to the conservative default carrier. */
  const knownAirline = result.airline.code !== '';
  /**
   * Built from `result`, not `plan` — same choice the airline-deadlines block
   * above already makes. The nudge is the traveller's own adjustment, not
   * part of the model's reasoning, so it has no place in a ledger whose whole
   * point is to cite where every figure came from.
   */
  const receipt = useMemo(() => buildReceipt(result, shown.at), [result, shown.at]);

  /**
   * Guard the degenerate result.
   *
   * An unparseable date returns an empty timeline with an invalid Date, and
   * without this the hero rendered the literal string "Invalid Date" as the
   * answer — complete with a risk figure beside it.
   */
  if (!result.steps.length || Number.isNaN(result.departsAt.getTime())) {
    return (
      <div className="card space-y-3 p-6 text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft">
          <AlertTriangle className="h-6 w-6 text-accent-soft-foreground" />
        </span>
        <div>
          <p className="font-semibold text-foreground">That date and time didn&apos;t work</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Check your departure date and time and try again. On the morning clocks
            go forward, times between 2:00 and 3:00 AM don&apos;t exist.
          </p>
        </div>
        <button type="button" className="btn-primary mt-1" onClick={onEdit}>
          Back to the form
        </button>
      </div>
    );
  }

  const dateLabel = result.departsAt.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const leavesOnEarlierDay =
    plan.leaveBy.toDateString() !== result.departsAt.toDateString();

  /**
   * The two legs between reaching the gate and wheels-up.
   *
   * `atGate` is where the walked steps end; boarding starts later, and the
   * flight leaves later still. Rendering these explicitly is what makes the
   * column add up to the headline figure.
   */
  const lastStep = plan.steps[plan.steps.length - 1];
  const atGate = new Date(lastStep.at.getTime() + lastStep.duration * 60000);
  const gateWaitMinutes = Math.max(
    0,
    Math.round((result.boardingAt.getTime() - atGate.getTime()) / 60000),
  );
  const boardingMinutes = Math.max(
    0,
    Math.round((result.departsAt.getTime() - result.boardingAt.getTime()) / 60000),
  );

  const handleCopy = async () => {
    // Shares the odds for the leave time actually being sent (nudged,
    // rounded) — riskProfile's default would price the un-nudged answer,
    // which can be a different time than the one in the headline above it.
    const ok = await copyText(buildShareText(plan, flightNumber, nudgeRiskValue));
    setCopied(ok);
    setShareMsg(ok ? 'Timeline copied to your clipboard.' : 'Could not copy — try sharing instead.');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleShare = async () => {
    const outcome = await shareTimeline(plan, flightNumber, nudgeRiskValue);
    if (outcome === 'copied') setShareMsg('Timeline copied to your clipboard.');
    else if (outcome === 'shared') setShareMsg('Shared.');
    else setShareMsg(null);
  };

  return (
    <div className="space-y-5">
      {/* The answer */}
      <section
        className={cn(
          'card-lift animate-rise overflow-hidden',
          urgent && 'ring-2 ring-accent',
        )}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border bg-primary-soft/60 px-5 py-4">
          <p className="text-sm font-medium text-muted-foreground">{dateLabel}</p>
          {flightNumber ? (
            <p className="text-sm font-semibold text-foreground">Flight {flightNumber}</p>
          ) : null}
        </div>

        <div className="space-y-4 px-5 py-6">
          {/*
            NOT a live region.

            With aria-atomic="true" this re-announced the ENTIRE hero on every
            tick — "Leave in 12m 23s that's 9:05 AM", then "12m 11s", measured
            at 7-8 full re-reads in 11 seconds, for the whole final 15 minutes.
            The tick rate is deliberate (1s inside the imminent window) so the
            visible clock is right; it is the ANNOUNCEMENT that has to be
            rationed. Thresholds are announced separately below.
          */}
          <div>
            {/* THE COUNTDOWN IS THE HERO.
                This screen used to lead with a static clock time at 52px and
                bury the live countdown at 18px in a corner above it — the
                hierarchy exactly inverted. The clock time is what you write
                down; the countdown is what you actually watch. */}
            <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
              {closed
                ? closed.eyebrow
                : countdown.phase === 'late'
                ? 'You should have left'
                : countdown.phase === 'now'
                  ? 'Time to go'
                  : 'Leave in'}
            </h2>

            {closed ? (
              /*
                A closed gate is not a reason to hurry — it is a reason to
                stop. Telling this traveller to "Leave now", as every late
                state used to, sends them across town for a flight that has
                already gone, and we caused that wasted journey.

                No .animate-flood here: that animation is specifically the
                accent flooding in for the LEAVE NOW crossing below. A closed
                deadline is a different, terminal state with its own colour
                (danger, not accent) — reusing the accent flood behind
                danger text would just look like a colour clash.
              */
              <p className="mt-1 font-bold text-danger text-hero">{closed.title}</p>
            ) : countdown.phase === 'now' || countdown.phase === 'late' ? (
              // This <p> only exists once the phase reaches now/late —
              // mounting it IS the T-0 crossing, so the accent flooding in
              // behind the text plays exactly once, right when it matters.
              <p className="animate-flood -mx-1 mt-1 inline-block rounded-lg px-1 font-bold text-accent text-hero">
                Leave now
              </p>
            ) : (
              // Stacked 1x1 grid so the widest possible reading reserves the
              // width up front — see HERO_WIDTH_GHOSTS. Without this, ticking
              // past a format boundary (e.g. "16m" -> "15m 00s") reflows the
              // hero live, mid-watch.
              <p className="tnum relative mt-1 grid font-bold text-primary text-hero">
                {HERO_WIDTH_GHOSTS.map((ghost) => (
                  <span key={ghost} aria-hidden="true" className="invisible [grid-area:1/1]">
                    {ghost}
                  </span>
                ))}
                <span className="[grid-area:1/1]">
                  {heroParts.hoursPrefix}
                  {heroParts.minutesText ? (
                    // Keyed on the value itself: React only remounts (and
                    // therefore only replays .animate-digit-in) when the
                    // minute actually changes, never on a same-minute
                    // per-second tick.
                    <span key={heroParts.minutesText} className="animate-digit-in inline-block">
                      {heroParts.minutesText}
                    </span>
                  ) : null}
                  {heroParts.minutesSuffix}
                  {heroParts.secondsText}
                </span>
              </p>
            )}

            {zoneNote ? (
              <p className="mt-1 text-sm font-medium text-primary">{zoneNote}</p>
            ) : null}
            <p className="mt-1 text-lg font-medium text-muted-foreground">
              {closed
                ? closed.detail
                : countdown.phase === 'now' || countdown.phase === 'late'
                  ? `You planned to leave at ${fmtClock(shown.at)}`
                  : `that's ${fmtClock(shown.at)}`}
            </p>
            {/* A 12:30 AM flight means leaving the previous evening. Burying
                that under a header showing the FLIGHT's date is a 24-hour
                miss, so it gets full weight here. */}
            {leavesOnEarlierDay ? (
              <p className="mt-2 flex items-start gap-2 rounded-lg bg-accent-soft px-3 py-2 text-sm font-semibold text-accent-soft-foreground">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  That&apos;s{' '}
                  {shown.at.toLocaleDateString('en-US', {
                    weekday: 'long',
                    month: 'short',
                    day: 'numeric',
                  })}{' '}
                  — the day <em>before</em> your flight.
                </span>
              </p>
            ) : null}
          </div>

          {/* A small, capped nudge — not a free-running control.
              Dietvorst, Simmons & Massey (Management Science, 2018):
              willingness to follow an algorithm rose 32% → 76% once people
              could adjust it slightly, and ±2 min performed almost as well
              as ±10. People want some say, not to override the answer. */}
          {onNudgeChange && !urgent ? (
            <div className="flex items-center justify-between gap-3 rounded-lg bg-muted/60 px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground">Feels early or late?</p>
                <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground" aria-live="polite">
                  {clampedNudge === 0
                    ? `Nudge it up to ${NUDGE_CAP_MIN} min either way.`
                    : `${Math.abs(clampedNudge)} min ${clampedNudge > 0 ? 'later' : 'earlier'} than our answer · ${describeRisk(nudgeRiskValue)} of rushing`}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  className="btn-quiet h-11 w-11 !px-0"
                  onClick={() => onNudgeChange(clampedNudge - 1)}
                  disabled={clampedNudge <= -NUDGE_CAP_MIN}
                  aria-label="Leave one minute earlier"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="tnum w-9 shrink-0 text-center text-sm font-bold text-foreground">
                  {clampedNudge > 0 ? `+${clampedNudge}` : clampedNudge}
                </span>
                <button
                  type="button"
                  className="btn-quiet h-11 w-11 !px-0"
                  onClick={() => onNudgeChange(clampedNudge + 1)}
                  disabled={clampedNudge >= maxLaterNudge}
                  aria-label="Leave one minute later"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-4 text-sm">
            <span className="text-muted-foreground">
              Departure{' '}
              <span className="tnum font-semibold text-foreground">
                {fmtClock(result.departsAt)}
              </span>
            </span>
            <span className="text-muted-foreground">
              {/* This is departsAt − leaveBy, which includes the airline's
                  boarding offset. Calling it "door to gate" made the figure
                  disagree with the steps below it by up to 72 minutes. */}
              Door to departure{' '}
              <span className="tnum font-semibold text-foreground">
                {formatDuration(plan.totalMinutes)}
              </span>
            </span>
          </div>

          {/* Price the risk instead of just asserting a time. Travellers
              over-arrive because nobody tells them what the slack is worth.

              Hidden entirely once a hard deadline has passed. Beneath a heading
              reading "This flight has gone", this table was still offering
              "If you'd rather leave — 7:10 / 6:50 / 6:25 AM", every one of them
              in the past, alongside "leave at 6:50 and you make it in 19 of
              these 20". The hero told the truth and everything under it kept
              selling the flight. */}
          {closed ? null : (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              If you'd rather leave
            </p>
            {/* Rows, not columns.
                Three cards across 375px gave each label ~105px, so
                "Cutting it fine" broke over two lines and "worse than 1 in 3"
                snapped mid-phrase. A row gives every option the full width,
                puts the times in a scannable column, and never wraps. */}
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
              {(showTighter
                ? [risk.tighter, risk.recommended, risk.safer]
                : [risk.recommended, risk.safer]
              ).map((o) => {
                const isRec = o.label === 'Recommended';
                return (
                  <li
                    key={o.label}
                    className={cn(
                      'flex items-center gap-3 px-3.5 py-2.5',
                      isRec ? 'bg-primary-soft' : 'bg-surface',
                    )}
                  >
                    <span
                      className={cn(
                        // whitespace-nowrap because "11:37 PM" sat exactly on
                        // the wrap boundary and broke across two lines.
                        'tnum w-[5.25rem] shrink-0 whitespace-nowrap text-base font-bold',
                        isRec ? 'text-primary' : 'text-foreground',
                      )}
                    >
                      {fmtClock(roundOption(o.leaveBy))}
                    </span>
                    {/* Label above, odds beneath — a single row could not hold
                        both without truncating one of them. */}
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          'block text-sm leading-tight',
                          isRec ? 'font-semibold text-foreground' : 'text-foreground',
                        )}
                      >
                        {o.label}
                      </span>
                      <span className="mt-0.5 block text-xs leading-tight text-muted-foreground">
                        {describeRisk(o.risk)}
                      </span>
                    </span>
                    {isRec ? (
                      <span className="shrink-0 rounded-md bg-primary px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary-foreground">
                        Ours
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            <p className="text-[11px] leading-snug text-muted-foreground">
              Rough odds of arriving too late to board.{' '}
              {showTighter
                ? ''
                : 'There is no room to leave later on this one — the plan is already tight. '}
              Estimates of spread, not measured miss rates; nobody publishes those.
            </p>
            {/* The dotplot restates the same recommended-option odds as a
                frequency instead of a phrase — decorative, so the count lives
                in the caption text below it, not in the dots themselves. */}
            <div className="space-y-1.5 rounded-xl bg-muted/60 px-3.5 py-3">
              <div className="flex flex-wrap gap-1" aria-hidden="true">
                {Array.from({ length: QUANTILE_DOT_COUNT }, (_, i) => (
                  <span
                    key={i}
                    className={cn(
                      'h-2 w-2 rounded-full',
                      i < recommendedMakeCount ? 'bg-success' : 'bg-danger/50',
                    )}
                  />
                ))}
              </div>
              <p className="text-xs leading-snug text-muted-foreground">
                Leave at{' '}
                <span className="tnum font-semibold text-foreground">
                  {fmtClock(roundOption(risk.recommended.leaveBy))}
                </span>{' '}
                and you make it in{' '}
                <span className="font-semibold text-foreground">
                  {recommendedMakeCount} of these {QUANTILE_DOT_COUNT}
                </span>
                .
              </p>
            </div>
          </div>
          )}

          {/* The hard deadlines. These are the numbers that actually make
              people miss flights, so they get their own block rather than
              being buried in the step list. */}
          <div className="space-y-2 rounded-xl bg-muted/60 px-3.5 py-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {knownAirline ? `${result.airline.name} deadlines` : 'Typical airline deadlines'}
            </p>
            {/* Quick mode never asks which airline you're on, so these are
                conservative defaults. Presenting a guess as your carrier's
                published policy — in alarm red — is not honest. */}
            {!knownAirline ? (
              <p className="text-xs text-muted-foreground">
                Estimates for a typical carrier. Cutoffs vary a lot — Southwest closes
                the gate 10 minutes out, Frontier 20.{' '}
                <button
                  type="button"
                  onClick={onEdit}
                  // Inline links inside body copy are still tap targets. This
                  // was 133x16px; padding + inline-block gives it real height
                  // without breaking the sentence it sits in.
                  className="-my-2 inline-block py-2.5 font-medium text-primary underline underline-offset-2"
                >
                  Add your flight number
                </button>{' '}
                for your airline&apos;s real deadlines.
              </p>
            ) : null}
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
                  {fmtClock(result.bagDropDeadline)}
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
                {fmtClock(result.boardingAt)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <AlertTriangle className="h-3.5 w-3.5" /> Gate closes
              </span>
              <span
                className={cn(
                  'tnum font-semibold',
                  knownAirline ? 'text-danger' : 'text-foreground',
                )}
              >
                {fmtClock(result.gateCloseAt)}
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
          onClick={() => downloadIcs(plan, { flightNumber })}
        >
          <CalendarPlus className="h-4 w-4" />
          Calendar
        </button>
      </div>

      {/* One quiet channel for everything a screen reader should hear:
          share results, and the countdown at thresholds only. */}
      <div aria-live="polite" className="sr-only">
        {shareMsg}
      </div>
      <div aria-live="polite" className="sr-only">
        {countdownAnnouncement}
      </div>
      {shareMsg ? (
        <p className="text-center text-xs text-muted-foreground">{shareMsg}</p>
      ) : null}

      {onSave ? (
        <button
          type="button"
          /* btn-accent is the urgency fill. Under "This flight has gone" it
             made "Save this trip" the most saturated thing on the page —
             rgb(255,119,82) — which is the app cheerfully selling a departed
             flight. Demoted to a quiet control in the terminal states. */
          className={cn('w-full', saved || closed ? 'btn-ghost' : 'btn-accent')}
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
          {plan.steps.map((step, i) => {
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
                      {/* The first step IS the leave-by, so it must read the
                          displayed time, not the unrounded one. */}
                      {fmtClock(isFirst ? shown.at : step.at)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">{step.description}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    allow {formatDuration(step.duration)}
                  </p>
                </div>
              </li>
            );
          })}

          {/* Waiting at the gate, then boarding.
              Without these two rows the visible steps fell short of the
              stated total by up to 72 minutes, and the list jumped straight
              from "reach your gate" to "departure" with an unexplained hole.
              The one thing this product must nail is arithmetic a traveller
              can check by eye. */}
          {gateWaitMinutes > 0 ? (
            <li className="relative flex gap-4 pb-5">
              <div className="relative flex flex-col items-center">
                <span className="z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted">
                  <Coffee className="h-5 w-5 text-muted-foreground" />
                </span>
                <span className="absolute top-10 h-full w-0.5 bg-border" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1 pt-0.5">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-sm font-semibold text-foreground">Wait at the gate</h3>
                  <span className="tnum shrink-0 text-base font-bold text-foreground">
                    {fmtClock(atGate)}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Buffer before boarding — this is your slack
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  allow {formatDuration(gateWaitMinutes)}
                </p>
              </div>
            </li>
          ) : null}

          <li className="relative flex gap-4 pb-5">
            <div className="relative flex flex-col items-center">
              <span className="z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted">
                <Plane className="h-5 w-5 text-muted-foreground" />
              </span>
              <span className="absolute top-10 h-full w-0.5 bg-border" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-sm font-semibold text-foreground">Boarding begins</h3>
                <span className="tnum shrink-0 text-base font-bold text-foreground">
                  {fmtClock(result.boardingAt)}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Gate closes {fmtClock(result.gateCloseAt)}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                allow {formatDuration(boardingMinutes)}
              </p>
            </div>
          </li>

          {/* Departure */}
          <li className="relative flex gap-4">
            <span className="z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent">
              <Plane className="h-5 w-5 text-accent-foreground" />
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-sm font-semibold text-foreground">Departure</h3>
                <span className="tnum shrink-0 text-base font-bold text-foreground">
                  {fmtClock(result.departsAt)}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {flightNumber ? `Flight ${flightNumber} pushes back` : 'Wheels up'}
              </p>
            </div>
          </li>
        </ol>
      </section>

      {/* How we got this — a receipt, not just another step list.
          The plan above shows WHAT happens and WHEN; this shows WHERE each
          number came from, because "trust me" is not good enough for a time
          that decides whether someone makes their flight. A subtraction
          ledger reading downward from departure to leave-by, each line
          citing its source: the airline's own published cutoff page, whether
          the airport figures are tuned or a size-class typical, and an
          honest "you told us" for drive time, which nothing external
          measures for us. Collapsed by default — this is provenance for
          whoever wants it, not something everyone needs to see every time. */}
      {receipt.rows.length ? (
        <section className="card p-5">
          <button
            type="button"
            onClick={() => setReceiptOpen((o) => !o)}
            className="flex min-h-11 w-full items-center justify-between gap-3 text-left"
            aria-expanded={receiptOpen}
          >
            <span className="flex items-center gap-2 text-base font-semibold text-foreground">
              <ReceiptIcon className="h-4 w-4 text-muted-foreground" />
              How we got this
            </span>
            <ChevronDown
              className={cn(
                'h-5 w-5 shrink-0 text-muted-foreground transition-transform',
                receiptOpen && 'rotate-180',
              )}
            />
          </button>

          {receiptOpen ? (
            <div className="mt-4 space-y-3">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="font-semibold text-foreground">Departure</span>
                <span className="tnum font-bold text-foreground">
                  {fmtClock(receipt.departsAt)}
                </span>
              </div>

              {receipt.rows.map((row) => (
                <div key={row.id} className="border-l-2 border-border pl-3">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-muted-foreground">
                      − {row.label} ({formatDuration(row.minutes)})
                    </span>
                    <span className="tnum font-semibold text-foreground">
                      {fmtClock(row.at)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                    {row.source}
                  </p>
                </div>
              ))}

              {receipt.aside ? (
                <p className="text-[11px] leading-snug text-muted-foreground">{receipt.aside}</p>
              ) : null}

              <div className="flex items-baseline justify-between gap-3 border-t border-border pt-2 text-sm">
                <span className="font-semibold text-primary">Leave by</span>
                <span className="tnum font-bold text-primary">
                  {fmtClock(receipt.leaveBy)}
                </span>
              </div>

              {clampedNudge !== 0 ? (
                <p className="text-[11px] leading-snug text-muted-foreground">
                  That&apos;s our recommendation before your {Math.abs(clampedNudge)}-minute nudge.
                </p>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {assumptions?.length ? (
        <button
          type="button"
          onClick={onEdit}
          className="flex w-full flex-wrap items-center justify-center gap-1.5 rounded-xl border border-border bg-muted/60 px-4 py-3 text-left active:scale-[0.99]"
        >
          <span className="w-full text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            This plan assumes
          </span>
          {assumptions.map((a) => (
            <span
              key={a}
              className="rounded-lg bg-surface px-2 py-1 text-xs font-medium text-foreground"
            >
              {a}
            </span>
          ))}
          <span className="w-full text-center text-xs text-primary">
            Wrong about any of these? Tap to fix it.
          </span>
        </button>
      ) : null}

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
