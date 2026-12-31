import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, Sun, Moon, ArrowLeft, ArrowUp, RotateCcw } from 'lucide-react';
import {
  estimateQuick,
  estimateDetailed,
  makeDefaultQuickInput,
  makeDefaultDetailedInput,
  type QuickInput,
  type DetailedInput,
  type TimelineResult,
  type TravelStyle,
} from '@/lib/engine';
import {
  loadTrips,
  saveTrip,
  deleteTrip,
  loadPreferences,
  savePreferences,
  familiarityForKnownAirport,
  rememberKnownAirport,
  type SavedTrip,
} from '@/lib/storage';
import { getVibe, vibeForBufferLevel, vibeForTravelStyle, type VibeId } from '@/lib/vibes';
import { consumeShare, clearShareUrl, type SharedPayload } from '@/lib/shareTarget';
import { urgencyFor, urgencyCopy } from '@/lib/engine/urgency';
import { applyNudge, displayLeaveBy } from '@/lib/engine/risk';
import { formatClock } from '@/lib/ics';
import { AirportPicker } from '@/components/AirportPicker';
import { ItineraryPaste } from '@/components/ItineraryPaste';
import { GmailImport } from '@/components/GmailImport';
import { TimeField } from '@/components/TimeField';
import { PlanCard, PlanEmpty } from '@/components/PlanCard';
import { TripSettings } from '@/components/TripSettings';
import { SavedTrips } from '@/components/SavedTrips';
import { Field, Toggle } from '@/components/ui';
import type { ParsedItinerary } from '@/lib/itinerary';
import { cn } from '@/lib/cn';

type View = 'plan' | 'trips';
type Theme = 'light' | 'dark' | 'system';

function resolveTheme(theme: Theme): 'light' | 'dark' {
  if (theme !== 'system') return theme;
  return typeof window !== 'undefined' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

/**
 * A confirmation email shared in from another app, read exactly once.
 *
 * Cached at module level so React's development double-invocation cannot read
 * an address bar the first pass already cleared. The payload is stripped from
 * the URL straight away: it carries a booking reference and a passenger name.
 */
let sharedOnce: SharedPayload | null | undefined;
function takeShare(): SharedPayload | null {
  if (sharedOnce === undefined) {
    sharedOnce = consumeShare(window.location.pathname, window.location.search) ?? null;
    if (sharedOnce) clearShareUrl();
  }
  return sharedOnce;
}

/** `/?airport=SEA`, the link every prerendered airport page carries. */
function airportFromUrl(): string | null {
  const raw = new URLSearchParams(window.location.search).get('airport');
  return raw && /^[A-Za-z]{3}$/.test(raw) ? raw.toUpperCase() : null;
}

function mergeParsed(d: DetailedInput, p: ParsedItinerary): DetailedInput {
  return {
    ...d,
    flightInfo: {
      ...d.flightInfo,
      flightNumber: p.flightNumber ?? d.flightInfo.flightNumber,
      departureDate: p.departureDate ?? d.flightInfo.departureDate,
      departureTime: p.departureTime ?? d.flightInfo.departureTime,
      originAirportIata: p.originAirportIata ?? d.flightInfo.originAirportIata,
    },
  };
}

function initialInput(): DetailedInput {
  const prefs = loadPreferences();
  const base = makeDefaultDetailedInput();
  const vibeId = (prefs.vibe as VibeId | undefined) ?? vibeForBufferLevel(prefs.bufferLevel);
  const iata = airportFromUrl() ?? prefs.originAirportIata;

  const seeded: DetailedInput = {
    ...base,
    flightInfo: { ...base.flightInfo, originAirportIata: iata },
    travelPreferences: {
      hasPreCheck: prefs.hasPreCheck,
      hasGlobalEntry: prefs.hasGlobalEntry,
      hasClearPass: prefs.hasClearPass,
    },
    transportInfo: { ...base.transportInfo, estimatedTravelTime: prefs.travelMinutes },
    /*
     * Traits of the traveller are remembered. Facts of one trip (date, time,
     * bags, headcount) never are.
     */
    tripDetails: {
      ...base.tripDetails,
      travelStyle: getVibe(vibeId).travelStyle,
      accessibilityNeeds: prefs.accessibility ?? base.tripDetails.accessibilityNeeds,
      travelingWithKids: prefs.hasKids,
      numberOfKids: prefs.hasKids
        ? Math.max(1, base.tripDetails.numberOfKids)
        : base.tripDetails.numberOfKids,
      kidsAges: prefs.kidsAges ?? base.tripDetails.kidsAges,
      airportFamiliarity: familiarityForKnownAirport(
        base.tripDetails.airportFamiliarity,
        iata,
        prefs.knownAirports,
      ),
    },
  };

  const shared = takeShare();
  return shared?.usable ? mergeParsed(seeded, shared.parsed) : seeded;
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(() => loadPreferences().theme);
  const [view, setView] = useState<View>('plan');
  const [input, setInput] = useState<DetailedInput>(initialInput);
  /**
   * A legacy "quick" saved trip, kept on the engine that produced it.
   *
   * Its buffer levels do not all map onto today's cushion settings, and a
   * forced conversion could move the leave-by LATER, the direction that costs
   * a flight. So it is shown exactly as saved until the traveller edits
   * something, at which point the current model takes over with the new time
   * on screen.
   */
  const [legacyQuick, setLegacyQuick] = useState<QuickInput | null>(null);
  const [nudgeMinutes, setNudgeMinutes] = useState(0);
  const [trips, setTrips] = useState<SavedTrip[]>(() => loadTrips());
  const [savedThis, setSavedThis] = useState(false);
  const [notice, setNotice] = useState<string | null>(() => {
    const shared = takeShare();
    if (!shared) return null;
    return shared.usable
      ? 'We filled in your flight from the email you shared.'
      : 'We could not find a flight in what you shared. Fill in the fields below instead.';
  });

  const heroRef = useRef<HTMLDivElement>(null);
  const planRef = useRef<HTMLDivElement>(null);
  const [heroVisible, setHeroVisible] = useState(true);

  /** Every edit goes through here, so nothing can leave stale state behind. */
  const update = useCallback((next: DetailedInput) => {
    setInput(next);
    setLegacyQuick(null);
    setNudgeMinutes(0);
    setSavedThis(false);
    setNotice(null);
  }, []);

  const { flightInfo, tripDetails } = input;
  const hasFlight = Boolean(flightInfo.departureDate && flightInfo.departureTime);

  const result: TimelineResult | null = useMemo(() => {
    if (!hasFlight) return null;
    return legacyQuick ? estimateQuick(legacyQuick) : estimateDetailed(input);
  }, [hasFlight, legacyQuick, input]);

  // --- theme ----------------------------------------------------------------
  useEffect(() => {
    const applied = resolveTheme(theme);
    document.documentElement.classList.toggle('dark', applied === 'dark');
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', applied === 'dark' ? '#0F0E17' : '#FAF6EF');
  }, [theme]);

  useEffect(() => {
    if (theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => document.documentElement.classList.toggle('dark', mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [theme]);

  const isDark = resolveTheme(theme) === 'dark';
  const toggleTheme = () => {
    const next: Theme = isDark ? 'light' : 'dark';
    setTheme(next);
    savePreferences({ theme: next });
  };

  // --- remember the traveller, not the trip ----------------------------------
  useEffect(() => {
    if (!hasFlight || legacyQuick) return;
    const vibeId = vibeForTravelStyle(input.tripDetails.travelStyle);
    savePreferences({
      originAirportIata: input.flightInfo.originAirportIata ?? '',
      travelMinutes: input.transportInfo.estimatedTravelTime,
      hasPreCheck: input.travelPreferences.hasPreCheck,
      hasGlobalEntry: input.travelPreferences.hasGlobalEntry,
      hasClearPass: input.travelPreferences.hasClearPass,
      accessibility: input.tripDetails.accessibilityNeeds,
      hasKids: input.tripDetails.travelingWithKids,
      kidsAges: input.tripDetails.kidsAges,
      vibe: vibeId,
      bufferLevel: getVibe(vibeId).bufferLevel,
      knownAirports: rememberKnownAirport(
        loadPreferences().knownAirports,
        input.flightInfo.originAirportIata,
        input.tripDetails.airportFamiliarity,
      ),
    });
  }, [hasFlight, legacyQuick, input]);

  // --- keep the answer in sight while settings are edited (small screens) ----
  const showPlan = view === 'plan' && result !== null;
  useEffect(() => {
    const el = heroRef.current;
    if (!showPlan || !el || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(([entry]) => setHeroVisible(entry.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, [showPlan]);

  // --- what the plan says, in one line ---------------------------------------
  const headline = useMemo(() => {
    if (!result || !result.steps.length || Number.isNaN(result.leaveBy.getTime())) return null;
    const plan = applyNudge(result, nudgeMinutes);
    const closed = urgencyCopy(urgencyFor(plan, new Date()));
    if (closed) return { label: closed.eyebrow, value: closed.title, closed: true };
    return {
      label: 'Leave home by',
      value: formatClock(displayLeaveBy(plan).at, plan.timeZone),
      closed: false,
    };
  }, [result, nudgeMinutes]);

  // --- actions ---------------------------------------------------------------
  const handleSave = useCallback(() => {
    if (!result) return;
    const iata = result.airport?.iata ?? null;
    const flightNumber = legacyQuick ? '' : input.flightInfo.flightNumber;
    const dateLabel = result.departsAt.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });
    const record = saveTrip({
      title: flightNumber
        ? `${flightNumber} · ${dateLabel}`
        : iata
          ? `${iata} · ${dateLabel}`
          : `Trip on ${dateLabel}`,
      mode: legacyQuick ? 'quick' : 'detailed',
      departsAt: result.departsAt.toISOString(),
      leaveBy: result.leaveBy.toISOString(),
      flightNumber: flightNumber || null,
      originAirportIata: iata,
      input: legacyQuick ?? input,
      nudgeMinutes,
    });
    if (record) {
      setTrips(loadTrips());
      setSavedThis(true);
    }
  }, [result, legacyQuick, input, nudgeMinutes]);

  const openTrip = useCallback((trip: SavedTrip) => {
    if (trip.mode === 'quick') {
      const q = { ...makeDefaultQuickInput(), ...(trip.input as QuickInput) };
      setInput((d) => ({
        ...d,
        flightInfo: {
          ...d.flightInfo,
          flightNumber: '',
          departureDate: q.departureDate,
          departureTime: q.departureTime,
          originAirportIata: q.originAirportIata ?? d.flightInfo.originAirportIata,
        },
        transportInfo: {
          ...d.transportInfo,
          method: q.transportMethod ?? d.transportInfo.method,
          estimatedTravelTime: q.travelMinutes ?? d.transportInfo.estimatedTravelTime,
        },
        tripDetails: {
          ...d.tripDetails,
          bagType: q.hasCheckedBags ? 'checked' : 'carry_on_only',
          numberOfBags: q.hasCheckedBags ? Math.max(1, d.tripDetails.numberOfBags) : 0,
          isInternational: q.isInternational ?? false,
          travelStyle: getVibe(vibeForBufferLevel(q.bufferLevel)).travelStyle,
        },
      }));
      setLegacyQuick(q);
    } else {
      // Merged over current state field by field, so a trip saved before a
      // field existed still loads instead of crashing on a missing object.
      const saved = trip.input as DetailedInput;
      setInput((d) => ({
        ...d,
        ...saved,
        flightInfo: { ...d.flightInfo, ...saved.flightInfo },
        travelPreferences: { ...d.travelPreferences, ...saved.travelPreferences },
        transportInfo: { ...d.transportInfo, ...saved.transportInfo },
        tripDetails: {
          ...d.tripDetails,
          ...saved.tripDetails,
          accessibilityNeeds: {
            ...d.tripDetails.accessibilityNeeds,
            ...saved.tripDetails?.accessibilityNeeds,
          },
        },
      }));
      setLegacyQuick(null);
    }
    setNudgeMinutes(trip.nudgeMinutes ?? 0);
    setSavedThis(true);
    setNotice(null);
    setView('plan');
    window.scrollTo({ top: 0 });
  }, []);

  const handleDelete = useCallback((id: string) => {
    deleteTrip(id);
    setTrips(loadTrips());
  }, []);

  const startOver = () => {
    const fresh = makeDefaultDetailedInput();
    update({
      ...input,
      flightInfo: {
        ...fresh.flightInfo,
        originAirportIata: flightInfo.originAirportIata,
      },
      tripDetails: {
        ...tripDetails,
        numberOfBags: fresh.tripDetails.numberOfBags,
        bagType: fresh.tripDetails.bagType,
        hasOversizedBags: false,
        isInternational: false,
      },
    });
  };

  const setFlight = (patch: Partial<typeof flightInfo>) =>
    update({ ...input, flightInfo: { ...flightInfo, ...patch } });

  const onParsed = (p: ParsedItinerary) => update(mergeParsed(input, p));

  return (
    <div className="min-h-dvh bg-background">
      <a href="#main" className="sr-only-focusable btn-primary absolute left-4 top-4 z-50">
        Skip to content
      </a>

      <header className="sticky top-0 z-20 border-b border-border bg-background/85 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-2 px-4 py-2.5">
          {view === 'trips' ? (
            <button
              type="button"
              onClick={() => setView('plan')}
              className="btn-quiet h-11 w-11 !px-0"
              aria-label="Back to your plan"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          ) : (
            <img src="/logo.svg" alt="" width={40} height={40} className="h-10 w-10 shrink-0 rounded-xl" />
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-foreground">Flight Time Buddy</p>
            <p className="truncate text-xs text-muted-foreground">
              {view === 'trips' ? 'Saved on this device' : 'Know when to leave'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setView(view === 'trips' ? 'plan' : 'trips')}
            className={cn('btn-quiet h-11 gap-1.5', view === 'trips' && 'text-primary')}
            aria-label={view === 'trips' ? 'Back to your plan' : `Saved trips (${trips.length})`}
          >
            <Bookmark className="h-5 w-5" />
            <span className="hidden text-sm sm:inline">Saved</span>
            {trips.length > 0 ? (
              <span className="tnum flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[11px] font-bold text-accent-foreground">
                {trips.length}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            className="btn-quiet h-11 w-11 !px-0"
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {isDark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>
        </div>
      </header>

      {/* The answer changes live, so it is announced rather than left silent. */}
      <p className="sr-only" role="status" aria-live="polite">
        {view === 'plan' && headline ? `${headline.label}: ${headline.value}.` : ''}
      </p>

      <main
        id="main"
        tabIndex={-1}
        className="mx-auto max-w-5xl px-4 pt-5 focus:outline-none"
        style={{ paddingBottom: 'calc(6rem + env(safe-area-inset-bottom))' }}
      >
        {view === 'trips' ? (
          <div className="mx-auto max-w-app">
            <SavedTrips
              trips={trips}
              onOpen={openTrip}
              onDelete={handleDelete}
              onPlanNew={() => setView('plan')}
            />
          </div>
        ) : (
          <>
            <div className="mx-auto mb-4 max-w-app lg:mx-0 lg:max-w-none">
              <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                When should I leave?
              </h1>
              <p className="mt-1 hidden text-sm text-muted-foreground sm:block">
                Enter your flight. Your plan is worked back from departure to your front door.
              </p>
            </div>

            <div className="mx-auto grid max-w-app gap-5 lg:mx-0 lg:max-w-none lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:items-start">
              {/* ------------------------------------------------ flight */}
              <section className="card space-y-3.5 p-5 lg:col-start-1" aria-labelledby="ftb-flight-title">
                <div className="flex items-center justify-between gap-3">
                  <h2 id="ftb-flight-title" className="text-base font-semibold text-foreground">
                    Your flight
                  </h2>
                  {flightInfo.departureTime ? (
                    <button
                      type="button"
                      onClick={startOver}
                      className="btn-quiet -my-2 -mr-2 gap-1.5 text-xs"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Start over
                    </button>
                  ) : null}
                </div>

                {notice ? (
                  <p className="rounded-lg bg-primary-soft px-3 py-2 text-sm font-medium text-foreground">
                    {notice}
                  </p>
                ) : null}

                <Field label="Date" htmlFor="ftb-date">
                  {/* onInput and onBlur as well as onChange: some engines only
                      commit a typed date late, and a missed event here means
                      a plan for the wrong day. */}
                  <input
                    id="ftb-date"
                    type="date"
                    className="field w-full min-w-0"
                    value={flightInfo.departureDate}
                    onChange={(e) => setFlight({ departureDate: e.target.value })}
                    onInput={(e) => {
                      const v = e.currentTarget.value;
                      if (v && v !== flightInfo.departureDate) setFlight({ departureDate: v });
                    }}
                    onBlur={(e) => {
                      const v = e.currentTarget.value;
                      if (v && v !== flightInfo.departureDate) setFlight({ departureDate: v });
                    }}
                  />
                </Field>
                <Field
                  label="Departure time"
                  htmlFor="ftb-time"
                  hint={
                    flightInfo.departureTime
                      ? undefined
                      : 'Pick the hour and AM or PM from your ticket. Your plan appears right away.'
                  }
                >
                  <TimeField
                    id="ftb-time"
                    value={flightInfo.departureTime}
                    onChange={(v) => setFlight({ departureTime: v })}
                  />
                </Field>

                <Field label="Departure airport (optional)">
                  <AirportPicker
                    value={flightInfo.originAirportIata ?? ''}
                    onChange={(v) =>
                      update({
                        ...input,
                        flightInfo: { ...flightInfo, originAirportIata: v },
                        tripDetails: {
                          ...tripDetails,
                          airportFamiliarity: familiarityForKnownAirport(
                            tripDetails.airportFamiliarity,
                            v,
                            loadPreferences().knownAirports,
                          ),
                        },
                      })
                    }
                  />
                </Field>

                {/* The one trip setting common enough to sit beside the flight.
                    Same value as the Security line below: either place edits it. */}
                <Toggle
                  label="TSA PreCheck"
                  description="Shortens the security step in your plan."
                  checked={input.travelPreferences.hasPreCheck}
                  onChange={(v) =>
                    update({
                      ...input,
                      travelPreferences: { ...input.travelPreferences, hasPreCheck: v },
                    })
                  }
                />

                <GmailImport onParsed={onParsed} />
                <ItineraryPaste onParsed={onParsed} />
              </section>

              {/* -------------------------------------------------- plan */}
              <div
                ref={planRef}
                className="scroll-mt-20 lg:sticky lg:top-20 lg:col-start-2 lg:row-span-2 lg:row-start-1"
              >
                {result ? (
                  <PlanCard
                    result={result}
                    flightNumber={(legacyQuick ? '' : flightInfo.flightNumber) || undefined}
                    cushion={tripDetails.travelStyle}
                    onCushion={(style: TravelStyle) =>
                      update({ ...input, tripDetails: { ...tripDetails, travelStyle: style } })
                    }
                    cushionLocked={legacyQuick !== null}
                    nudgeMinutes={nudgeMinutes}
                    onNudgeChange={(m) => {
                      setNudgeMinutes(m);
                      setSavedThis(false);
                    }}
                    onSave={handleSave}
                    saved={savedThis}
                    heroRef={heroRef}
                  />
                ) : (
                  <PlanEmpty />
                )}
              </div>

              {/* ---------------------------------------------- settings */}
              <div className="lg:col-start-1">
                <TripSettings value={input} onChange={update} />
              </div>
            </div>
          </>
        )}
      </main>

      {/* Small screens: the answer follows you down the page while you edit. */}
      {showPlan && headline && !heroVisible ? (
        <div
          className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur lg:hidden"
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          <button
            type="button"
            onClick={() => planRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className="mx-auto flex w-full max-w-app items-center justify-between gap-3 px-4 py-3 text-left"
          >
            <span className="min-w-0">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {headline.label}
              </span>
              <span
                className={cn(
                  'tnum block truncate text-xl font-bold',
                  headline.closed ? 'text-danger' : 'text-primary',
                )}
              >
                {headline.value}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-foreground">
              View plan <ArrowUp className="h-4 w-4" />
            </span>
          </button>
        </div>
      ) : null}

      <footer
        className="mx-auto max-w-5xl px-4 text-center"
        style={{ paddingBottom: 'calc(6rem + env(safe-area-inset-bottom))' }}
      >
        <p className="mx-auto max-w-md text-xs text-muted-foreground">
          Runs in your browser. No account, no tracking, no analytics. Your trips stay on
          this device. The only network call is the optional flight lookup, and only when
          you press the button.
        </p>
      </footer>
    </div>
  );
}
