import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, Sun, Moon, ArrowLeft } from 'lucide-react';
import {
  estimateQuick,
  estimateDetailed,
  makeDefaultQuickInput,
  makeDefaultDetailedInput,
  getAirportProfile,
  type QuickInput,
  type DetailedInput,
  type TimelineResult,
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
import { DetailedPlanner } from '@/components/Planner';
import {
  applyVibe,
  getVibe,
  vibeForBufferLevel,
  vibeForTravelStyle,
  type VibeId,
} from '@/lib/vibes';
import { consumeShare, clearShareUrl } from '@/lib/shareTarget';
import { urgencyFor, urgencyCopy } from '@/lib/engine/urgency';
import { displayLeaveBy } from '@/lib/engine/risk';
import { TimelineView } from '@/components/TimelineView';
import { SavedTrips } from '@/components/SavedTrips';
import { cn } from '@/lib/cn';

type View = 'plan' | 'result' | 'trips';
type Theme = 'light' | 'dark' | 'system';

function resolveTheme(theme: Theme): 'light' | 'dark' {
  if (theme !== 'system') return theme;
  return typeof window !== 'undefined' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export default function App() {
  const prefs = useMemo(() => loadPreferences(), []);

  const [theme, setTheme] = useState<Theme>(prefs.theme);
  const [view, setView] = useState<View>('plan');
  /**
   * Seeded from storage, not hardcoded.
   *
   * bufferLevel was persisted while the vibe was not, so a traveller who chose
   * "Lounge and unwind" came back to a plan still computed at that buffer
   * while the card highlighted read "Just get me there on time". The UI was
   * describing a choice the engine was not using.
   *
   * For prefs saved before vibes existed there is no stored vibe, so it is
   * derived from the buffer — which preserves their existing leave-by time
   * rather than silently resetting cautious travellers to standard.
   */
  const [vibe, setVibe] = useState<VibeId>(
    () => (prefs.vibe as VibeId | undefined) ?? vibeForBufferLevel(prefs.bufferLevel),
  );

  const [detailed, setDetailed] = useState<DetailedInput>(() => {
    const base = makeDefaultDetailedInput();
    return {
      ...base,
      flightInfo: { ...base.flightInfo, originAirportIata: prefs.originAirportIata },
      travelPreferences: {
        hasPreCheck: prefs.hasPreCheck,
        hasGlobalEntry: prefs.hasGlobalEntry,
        hasClearPass: prefs.hasClearPass,
      },
      transportInfo: { ...base.transportInfo, estimatedTravelTime: prefs.travelMinutes },
      /**
       * Accessibility needs and "usually flies with kids" are traits of the
       * traveller, not this trip — seeded once here so they aren't re-typed
       * on every visit. Headcount, ages of the specific kids on THIS trip, and
       * airport familiarity for an airport we haven't seen before all stay at
       * their ordinary defaults; only a previously-declared "frequent" airport
       * gets pre-filled, and only until the traveller says otherwise.
       */
      tripDetails: {
        ...base.tripDetails,
        accessibilityNeeds: prefs.accessibility ?? base.tripDetails.accessibilityNeeds,
        travelingWithKids: prefs.hasKids,
        numberOfKids: prefs.hasKids
          ? Math.max(1, base.tripDetails.numberOfKids)
          : base.tripDetails.numberOfKids,
        kidsAges: prefs.kidsAges ?? base.tripDetails.kidsAges,
        airportFamiliarity: familiarityForKnownAirport(
          base.tripDetails.airportFamiliarity,
          prefs.originAirportIata,
          prefs.knownAirports,
        ),
      },
    };
  });

  const mainRef = useRef<HTMLElement>(null);
  const [announcement, setAnnouncement] = useState('');
  const [result, setResult] = useState<TimelineResult | null>(null);
  const [resultFlightNumber, setResultFlightNumber] = useState<string>('');
  const [trips, setTrips] = useState<SavedTrip[]>(() => loadTrips());
  const [savedThis, setSavedThis] = useState(false);

  /**
   * A confirmation email shared in from Gmail (or anywhere else).
   *
   * Runs once on mount. The payload is stripped from the address bar
   * immediately afterwards — a confirmation email carries a booking reference
   * and a passenger name, and leaving that in the URL puts it in history.
   */
  useEffect(() => {
    const shared = consumeShare(window.location.pathname, window.location.search);
    if (!shared) return;
    clearShareUrl();

    if (!shared.usable) {
      // Reading the address bar and draining it into component state is the
      // "synchronise with an external system" case effects exist for — the URL
      // is the external system, and it is consumed exactly once on mount. There
      // is no render loop to cascade: clearShareUrl() above has already removed
      // the payload, so a re-run would find nothing and return at the guard.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAnnouncement(
        "We couldn't find a flight in what you shared. Fill in the fields below instead.",
      );
      return;
    }

    const p = shared.parsed;
    setDetailed((d) => ({
      ...d,
      flightInfo: {
        ...d.flightInfo,
        flightNumber: p.flightNumber ?? d.flightInfo.flightNumber,
        departureDate: p.departureDate ?? d.flightInfo.departureDate,
        departureTime: p.departureTime ?? d.flightInfo.departureTime,
        originAirportIata: p.originAirportIata ?? d.flightInfo.originAirportIata,
      },
    }));
    setAnnouncement('We filled in your flight from the email you shared.');
  }, []);
  // ±10 min manual adjustment on top of the computed plan. Reset on every
  // fresh estimate; restored per trip when reopening a saved one.
  const [nudgeMinutes, setNudgeMinutes] = useState(0);

  // --- theme --------------------------------------------------------------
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
    const onChange = () =>
      document.documentElement.classList.toggle('dark', mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [theme]);

  const cycleTheme = () => {
    const next: Theme = resolveTheme(theme) === 'dark' ? 'light' : 'dark';
    setTheme(next);
    savePreferences({ theme: next });
  };

  // --- validity -----------------------------------------------------------
  const detailedValid = Boolean(
    detailed.flightInfo.departureDate && detailed.flightInfo.departureTime,
  );

  // --- actions ------------------------------------------------------------

  /**
   * Move focus to the result and say what happened.
   *
   * Submitting previously swapped the whole view and scrolled, leaving
   * document.activeElement on <body> — keyboard users lost their place and
   * screen-reader users were told nothing at all.
   */
  const focusResult = useCallback((r: TimelineResult) => {
    /*
     * The announcement has to agree with the screen.
     *
     * "Your plan is ready. Leave by 12:17." was announced even when the gate
     * had already closed, directly above a heading reading "This flight has
     * gone". A sighted user sees the contradiction and trusts the heading; a
     * screen-reader user hears only this line and is told to leave for a
     * flight that no longer exists.
     */
    const closed = urgencyCopy(urgencyFor(r, new Date()));
    setAnnouncement(
      Number.isNaN(r.leaveBy.getTime())
        ? 'That date and time could not be read. Check your entry.'
        : closed
          ? `${closed.title}. ${closed.detail}`
          : /* The announced time must be the DISPLAYED one. Announcing the
               unrounded value told screen-reader users a leave-by up to four
               minutes later than the screen showed — the group least able to
               cross-check it against the visible number. */
            `Your plan is ready. Leave by ${displayLeaveBy(r).at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.`,
    );
    window.scrollTo({ top: 0 });
    requestAnimationFrame(() => mainRef.current?.focus());
  }, []);



  const runDetailed = useCallback(() => {
    const r = estimateDetailed(detailed);
    setResult(r);
    setResultFlightNumber(detailed.flightInfo.flightNumber);
    setSavedThis(false);
    setNudgeMinutes(0);
    setView('result');
    focusResult(r);
    savePreferences({
      originAirportIata: detailed.flightInfo.originAirportIata ?? '',
      travelMinutes: detailed.transportInfo.estimatedTravelTime,
      hasPreCheck: detailed.travelPreferences.hasPreCheck,
      hasGlobalEntry: detailed.travelPreferences.hasGlobalEntry,
      hasClearPass: detailed.travelPreferences.hasClearPass,
      accessibility: detailed.tripDetails.accessibilityNeeds,
      hasKids: detailed.tripDetails.travelingWithKids,
      kidsAges: detailed.tripDetails.kidsAges,
      knownAirports: rememberKnownAirport(
        loadPreferences().knownAirports,
        detailed.flightInfo.originAirportIata,
        detailed.tripDetails.airportFamiliarity,
      ),
    });
  }, [detailed, focusResult]);

  const handleSave = useCallback(() => {
    if (!result) return;
    const iata = result.airport?.iata ?? null;
    const dateLabel = result.departsAt.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });
    const title = resultFlightNumber
      ? `${resultFlightNumber} · ${dateLabel}`
      : iata
        ? `${iata} · ${dateLabel}`
        : `Trip on ${dateLabel}`;

    const record = saveTrip({
      title,
      mode: 'detailed',
      departsAt: result.departsAt.toISOString(),
      leaveBy: result.leaveBy.toISOString(),
      flightNumber: resultFlightNumber || null,
      originAirportIata: iata,
      input: detailed,
      nudgeMinutes,
    });

    if (record) {
      setTrips(loadTrips());
      setSavedThis(true);
    }
  }, [result, resultFlightNumber, detailed, nudgeMinutes]);

  const openTrip = useCallback((trip: SavedTrip) => {
    let opened: TimelineResult;
    if (trip.mode === 'quick') {
      /*
       * Legacy quick trips keep their EXACT saved plan.
       *
       * The buffer levels (0.6x-1.75x) do not all map onto travel styles
       * (0.75x-1.5x): converting a buffer-6 trip to ultra_conservative would
       * move its leave-by LATER — the direction that costs a flight. So the
       * result is still computed with estimateQuick, unchanged to the minute,
       * while the single form is seeded with the nearest mapping for any
       * future edit. Editing and resubmitting moves the trip onto the unified
       * path deliberately, with the new number on screen.
       */
      const q = { ...makeDefaultQuickInput(), ...(trip.input as QuickInput) };
      const vibeId = vibeForBufferLevel(q.bufferLevel);
      setDetailed((d) => ({
        ...d,
        flightInfo: {
          ...d.flightInfo,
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
          /*
           * Explicit both ways. Setting bagType only when bags were checked
           * left the form's current value in place otherwise — so a bagless
           * legacy trip opened while the form held "2 checked bags" showed an
           * assumptions row claiming bags the estimateQuick plan never priced.
           */
          bagType: q.hasCheckedBags ? 'checked' : 'carry_on_only',
          numberOfBags: q.hasCheckedBags ? Math.max(1, d.tripDetails.numberOfBags) : 0,
          travelStyle: getVibe(vibeId).travelStyle,
        },
      }));
      setVibe(vibeId);
      opened = estimateQuick(q);
      setResult(opened);
      setResultFlightNumber('');
    } else {
      const saved = trip.input as DetailedInput;
      const input: DetailedInput = {
        ...detailed,
        ...saved,
        flightInfo: { ...detailed.flightInfo, ...saved.flightInfo },
        travelPreferences: { ...detailed.travelPreferences, ...saved.travelPreferences },
        transportInfo: { ...detailed.transportInfo, ...saved.transportInfo },
        tripDetails: {
          ...detailed.tripDetails,
          ...saved.tripDetails,
          accessibilityNeeds: {
            ...detailed.tripDetails.accessibilityNeeds,
            ...saved.tripDetails?.accessibilityNeeds,
          },
        },
      };
      setDetailed(input);
      setVibe(vibeForTravelStyle(input.tripDetails.travelStyle));
      opened = estimateDetailed(input);
      setResult(opened);
      setResultFlightNumber(input.flightInfo.flightNumber);
    }
    setNudgeMinutes(trip.nudgeMinutes ?? 0);
    setSavedThis(true);
    setView('result');
    /*
     * Announce, like submit does — from the result each branch ALREADY
     * computed. The first cut recomputed from trip.input RAW, bypassing the
     * defensive merge above, so an old-schema detailed trip (saved before
     * accessibilityNeeds existed) threw "Cannot read properties of undefined
     * (reading 'mobilityPace')" — the precise crash the merge exists to
     * prevent, reintroduced by the fix for a different bug. Reproduced in a
     * seam test before this change.
     */
    focusResult(opened);
  }, [detailed, focusResult]);

  const handleDelete = useCallback((id: string) => {
    deleteTrip(id);
    setTrips(loadTrips());
  }, []);

  const airportName = getAirportProfile(detailed.flightInfo.originAirportIata)?.city;

  const isDark = resolveTheme(theme) === 'dark';

  return (
    <div className="min-h-dvh bg-background">
      <a href="#main" className="sr-only-focusable btn-primary absolute left-4 top-4 z-50">
        Skip to content
      </a>

      <header className="sticky top-0 z-20 border-b border-border bg-background/85 backdrop-blur">
        <div className="mx-auto flex max-w-app items-center gap-2 px-4 py-3">
          {view === 'result' ? (
            <button
              type="button"
              onClick={() => setView('plan')}
              className="btn-quiet h-11 w-11 !px-0"
              aria-label="Back to planner"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          ) : (
            // The real mark, not a stock plane glyph. The app previously
            // shipped a clock favicon AND a lucide Plane in the header —
            // two different clichés for one product.
            <img
              src="/logo.svg"
              alt=""
              width={44}
              height={44}
              className="h-11 w-11 shrink-0 rounded-xl"
            />
          )}

          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-bold text-foreground">
              Flight Time Buddy
            </h1>
            <p className="truncate text-xs text-muted-foreground">
              {view === 'trips'
                ? 'Saved on this device'
                : airportName
                  ? `Planning from ${airportName}`
                  : 'Know when to leave'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setView(view === 'trips' ? 'plan' : 'trips')}
            className={cn('btn-quiet h-11 w-11 !px-0', view === 'trips' && 'text-primary')}
            aria-label={view === 'trips' ? 'Back to planner' : 'Saved trips'}
          >
            <Bookmark className="h-5 w-5" />
            {trips.length > 0 && view !== 'trips' ? (
              <span className="absolute ml-5 mt-[-1rem] flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-accent-foreground">
                {trips.length}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={cycleTheme}
            className="btn-quiet h-11 w-11 !px-0"
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {isDark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>
        </div>
      </header>

      {/* Announce the view change; a silent swap leaves screen-reader users
          with no idea the answer arrived. */}
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>

      <main
        id="main"
        ref={mainRef}
        tabIndex={-1}
        className="mx-auto max-w-app px-4 pt-4 focus:outline-none"
        style={{ paddingBottom: 'calc(6rem + env(safe-area-inset-bottom))' }}
      >
        {view === 'plan' ? (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <h2 className="text-2xl font-bold tracking-tight text-foreground">
                When should I leave?
              </h2>
              <p className="text-sm text-muted-foreground">
                Tell us your flight. We'll work backwards through security, bags, and
                traffic to the minute you walk out the door.
              </p>
            </div>

            {/*
              One form. The Quick/Detailed toggle asked the traveller to
              predict how much precision they needed before seeing anything —
              and the two modes returned byte-identical answers for the same
              facts (measured: SEA/ATL/PDX x bags x transport, delta 0 min in
              every case). The situational depth now lives in the folded
              panels, which open only when they apply.
            */}
            {(
              <DetailedPlanner
                vibe={vibe}
                onVibe={(id) => {
                  setVibe(id);
                  setDetailed((d) => applyVibe(d, id));
                  savePreferences({ vibe: id, bufferLevel: getVibe(id).bufferLevel });
                }}
                value={detailed}
                onChange={setDetailed}
                onSubmit={runDetailed}
                canSubmit={detailedValid}
                knownAirports={prefs.knownAirports}
              />
            )}
          </div>
        ) : null}

        {view === 'result' && result ? (
          <TimelineView
            result={result}
            flightNumber={resultFlightNumber || undefined}
            onEdit={() => setView('plan')}
            onSave={handleSave}
            saved={savedThis}
            nudgeMinutes={nudgeMinutes}
            onNudgeChange={setNudgeMinutes}
            assumptions={[
              detailed.tripDetails.bagType === 'checked'
                ? `${detailed.tripDetails.numberOfBags} checked bag${detailed.tripDetails.numberOfBags === 1 ? '' : 's'}`
                : detailed.tripDetails.bagType === 'personal_item_only'
                  ? 'personal item only'
                  : 'carry-on only',
              `${detailed.transportInfo.estimatedTravelTime} min drive`,
              detailed.transportInfo.method === 'driving'
                ? 'your own car'
                : detailed.transportInfo.method === 'public'
                  ? 'transit'
                  : detailed.transportInfo.method === 'dropoff'
                    ? 'getting a lift'
                    : 'rideshare',
              !detailed.travelPreferences.hasPreCheck && !detailed.travelPreferences.hasGlobalEntry
                ? 'standard security'
                : 'PreCheck',
            ]}
          />
        ) : null}

        {view === 'trips' ? (
          <SavedTrips
            trips={trips}
            onOpen={openTrip}
            onDelete={handleDelete}
            onPlanNew={() => setView('plan')}
          />
        ) : null}
      </main>

      <footer
        className="mx-auto max-w-app px-4 text-center"
        style={{ paddingBottom: 'calc(2rem + env(safe-area-inset-bottom))' }}
      >
        {/* Precise, because the flight lookup does make one outbound call.
            "No data leaves this device" was simply false once that shipped. */}
        <p className="text-xs text-muted-foreground">
          Runs in your browser. No account, no tracking, no analytics. Your trips stay
          on this device — the only network call is the optional flight lookup, and
          only when you press the button.
        </p>
      </footer>
    </div>
  );
}
