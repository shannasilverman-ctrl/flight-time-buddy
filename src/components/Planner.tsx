import { ArrowRight } from 'lucide-react';
import { AirportPicker } from './AirportPicker';
import { FlightNumberInput } from './FlightNumberInput';
import { ItineraryPaste } from './ItineraryPaste';
import { GmailImport } from './GmailImport';
import { Field, Section, Segmented, Toggle, NumberStepper } from './ui';
import { VibePicker } from './VibePicker';
import { Disclosure } from './Disclosure';
import { TravelTimeEstimate } from './TravelTimeEstimate';
import { getVibe, opensSection, type VibeId } from '@/lib/vibes';
import { displayLeaveBy } from '@/lib/engine/risk';
import { formatClock } from '@/lib/ics';
import { familiarityForKnownAirport } from '@/lib/storage';
import {
  type DetailedInput,
  type QuickInput,
  estimateQuick,
  type AirportFamiliarity,
  type KidsAges,
  type TransportMethod,
  type WheelchairAssistance,
  type MobilityPace,
} from '@/lib/engine';

export type Mode = 'quick' | 'detailed';

// ---------------------------------------------------------------------------
// Shared: when + where
// ---------------------------------------------------------------------------

function WhenWhere({
  date,
  time,
  iata,
  onDate,
  onTime,
  onIata,
}: {
  date: string;
  time: string;
  iata: string;
  onDate: (v: string) => void;
  onTime: (v: string) => void;
  onIata: (v: string) => void;
}) {
  return (
    <Section title="Your flight" description="The scheduled departure time on your ticket.">
      {/*
        These were side by side in a 2-column grid. On iOS they OVERLAPPED.

        Native date/time inputs get an intrinsic min-content width from their
        rendered text ("Jul 26, 2026" plus the calendar glyph), and iOS draws
        them considerably wider than Chrome does. Grid children default to
        min-width:auto, which means they refuse to shrink below that intrinsic
        width — so both controls overflowed their 50% tracks and collided.
        Chrome's device emulation renders a narrower control, the columns fit,
        and the bug was invisible in every test I ran.

        Stacked full-width, there is no adjacent element to collide with, on any
        engine. min-w-0 stays as belt-and-braces. Full-width pickers are also a
        larger touch target, which is the right call on a phone regardless.
      */}
      <div className="grid gap-3">
        <Field label="Date" htmlFor="ftb-date">
          <input
            id="ftb-date"
            type="date"
            className="field w-full min-w-0"
            value={date}
            onChange={(e) => onDate(e.target.value)}
          />
        </Field>
        {/*
          No overlay here any more.

          iOS renders an empty <input type="time"> as a blank box with no
          "--:--", so the field looked dead and got reported as a broken
          button. Two attempts to patch that with an absolutely-positioned hint
          both went wrong: the transparent one stacked on Chrome's native
          placeholder and rendered struck-through, and the opaque one is one
          more overlapping layer on a control whose size I cannot predict
          across engines.

          The hint is now an ordinary block element below the field. It cannot
          overlap anything, because nothing is positioned.
        */}
        <Field
          label="Departs"
          htmlFor="ftb-time"
          hint={time ? undefined : 'Tap to set the time on your ticket.'}
        >
          <input
            id="ftb-time"
            type="time"
            className="field tnum w-full min-w-0"
            value={time}
            onChange={(e) => onTime(e.target.value)}
            aria-label="Scheduled departure time"
          />
        </Field>
      </div>
      <Field label="Departure airport" hint="Times are tuned per airport.">
        <AirportPicker value={iata} onChange={onIata} />
      </Field>
    </Section>
  );
}

// ---------------------------------------------------------------------------
// Quick mode
// ---------------------------------------------------------------------------

export function QuickPlanner({
  value,
  onChange,
  vibe,
  onVibe,
  onSubmit,
  canSubmit,
}: {
  value: QuickInput;
  onChange: (next: QuickInput) => void;
  vibe: VibeId;
  onVibe: (id: VibeId) => void;
  onSubmit: () => void;
  canSubmit: boolean;
}) {
  const set = <K extends keyof QuickInput>(key: K, v: QuickInput[K]) =>
    onChange({ ...value, [key]: v });

  /**
   * The real cost of each vibe, against this traveller's actual flight.
   * Returns null until there is enough input to compute anything honest.
   */
  const vibePreview = (id: VibeId): string | null => {
    if (!value.departureDate || !value.departureTime) return null;
    const r = estimateQuick({ ...value, bufferLevel: getVibe(id).bufferLevel });
    const leave = displayLeaveBy(r).at;
    if (Number.isNaN(leave.getTime()) || Number.isNaN(r.departsAt.getTime())) return null;
    const lead = Math.round((r.departsAt.getTime() - leave.getTime()) / 60000);
    if (!Number.isFinite(lead) || lead <= 0) return null;
    const h = Math.floor(lead / 60);
    const m = lead % 60;
    const span = h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
    return `Leave ${formatClock(leave)} · ${span} before departure`;
  };

  return (
    <div className="space-y-4">
      <WhenWhere
        date={value.departureDate}
        time={value.departureTime}
        iata={value.originAirportIata ?? ''}
        onDate={(v) => set('departureDate', v)}
        onTime={(v) => set('departureTime', v)}
        onIata={(v) => set('originAirportIata', v)}
      />

      <Section
        /*
          The heading now names the question the cards actually answer. "What
          kind of trip is this?" invited the traveller to read them as a
          description of their trip — bags, kids, familiarity — when all they
          set is cushion. The old detailed-mode line went further and promised
          "we'll set the details to match", which is the exact false promise
          that made the cards overwrite fields below.
        */
        title="How much breathing room?"
        description="Sets your cushion only. Everything else below stays exactly as you set it."
      >
        <VibePicker value={vibe} onChange={onVibe} preview={vibePreview} />
      </Section>

      <Section
        title="Getting there"
        description="Your front door to the terminal kerb."
      >
        {/*
          Quick mode did not ask this while the answer changed nothing. Now
          that each mode carries its own wait and its own spread, not asking
          silently assumes the most predictable option — your own car — for
          everyone, including someone standing on a kerb waiting on a rideshare.
        */}
        <Field label="How are you getting there?">
          <Segmented<TransportMethod>
            label="Transport method"
            value={value.transportMethod ?? 'driving'}
            onChange={(v) => set('transportMethod', v)}
            options={[
              { value: 'driving', label: 'My car' },
              { value: 'uber', label: 'Rideshare' },
              { value: 'dropoff', label: 'A lift' },
              { value: 'public', label: 'Transit' },
            ]}
          />
        </Field>
        <Field
          label="Travel time"
          hint="Just the journey itself — we add the wait for your ride, and 10 minutes to get inside, separately."
        >
          <NumberStepper
            label="travel time"
            value={value.travelMinutes ?? 30}
            onChange={(v) => set('travelMinutes', v)}
            min={5}
            max={240}
            step={5}
            suffix="min to the airport"
          />
        </Field>
        <TravelTimeEstimate
          iata={value.originAirportIata}
          departureDate={value.departureDate}
          departureTime={value.departureTime}
          onEstimate={(m) => set('travelMinutes', m)}
        />
      </Section>

      <button
        type="button"
        className="btn-primary w-full"
        onClick={onSubmit}
        disabled={!canSubmit}
      >
        Show my timeline
        <ArrowRight className="h-4 w-4" />
      </button>
      {!canSubmit ? (
        <p className="text-center text-xs text-muted-foreground">
          {!value.departureTime && !value.departureDate
            ? 'Add your departure date and time to continue.'
            : !value.departureTime
              ? 'Add your departure time to continue.'
              : 'Add your departure date to continue.'}
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Detailed mode
// ---------------------------------------------------------------------------

export function DetailedPlanner({
  value,
  onChange,
  vibe,
  onVibe,
  onSubmit,
  canSubmit,
  knownAirports = [],
}: {
  value: DetailedInput;
  onChange: (next: DetailedInput) => void;
  vibe: VibeId;
  onVibe: (id: VibeId) => void;
  onSubmit: () => void;
  canSubmit: boolean;
  /** Airports this traveller has previously marked "frequent" — see storage.ts. */
  knownAirports?: string[];
}) {
  const { flightInfo, travelPreferences, transportInfo, tripDetails } = value;

  const setFlight = (patch: Partial<typeof flightInfo>) =>
    onChange({ ...value, flightInfo: { ...flightInfo, ...patch } });
  const setPrefs = (patch: Partial<typeof travelPreferences>) =>
    onChange({ ...value, travelPreferences: { ...travelPreferences, ...patch } });
  const setTransport = (patch: Partial<typeof transportInfo>) =>
    onChange({ ...value, transportInfo: { ...transportInfo, ...patch } });
  const setTrip = (patch: Partial<typeof tripDetails>) =>
    onChange({ ...value, tripDetails: { ...tripDetails, ...patch } });
  const setAccess = (patch: Partial<typeof tripDetails.accessibilityNeeds>) =>
    setTrip({
      accessibilityNeeds: { ...tripDetails.accessibilityNeeds, ...patch },
    });

  return (
    <div className="space-y-4">
      <Section
        title="Start here"
        description="Paste your confirmation email and we'll fill in everything below."
      >
        <GmailImport
          onParsed={(p) =>
            onChange({
              ...value,
              flightInfo: {
                ...flightInfo,
                flightNumber: p.flightNumber ?? flightInfo.flightNumber,
                departureDate: p.departureDate ?? flightInfo.departureDate,
                departureTime: p.departureTime ?? flightInfo.departureTime,
                originAirportIata: p.originAirportIata ?? flightInfo.originAirportIata,
              },
            })
          }
        />
        <ItineraryPaste
          onParsed={(p) =>
            onChange({
              ...value,
              flightInfo: {
                ...flightInfo,
                flightNumber: p.flightNumber ?? flightInfo.flightNumber,
                departureDate: p.departureDate ?? flightInfo.departureDate,
                departureTime: p.departureTime ?? flightInfo.departureTime,
                originAirportIata: p.originAirportIata ?? flightInfo.originAirportIata,
              },
            })
          }
        />
      </Section>

      <WhenWhere
        date={flightInfo.departureDate}
        time={flightInfo.departureTime}
        iata={flightInfo.originAirportIata ?? ''}
        onDate={(v) => setFlight({ departureDate: v })}
        onTime={(v) => setFlight({ departureTime: v })}
        onIata={(v) => {
          // Switching to an airport we've been told is "frequent" pre-fills
          // that familiarity; switching away, or to one we don't know,
          // leaves whatever the traveller already chose alone.
          const familiarity = familiarityForKnownAirport(
            tripDetails.airportFamiliarity,
            v,
            knownAirports,
          );
          onChange({
            ...value,
            flightInfo: { ...flightInfo, originAirportIata: v },
            tripDetails: { ...tripDetails, airportFamiliarity: familiarity },
          });
        }}
      />

      <Section
        title="How much breathing room?"
        description="Sets your cushion only. Everything else below stays exactly as you set it."
      >
        <VibePicker value={vibe} onChange={onVibe} showsPanelNotes />
      </Section>

      <Section
        title="Flight number"
        description="Look it up and we'll fill in your airport — and use your airline's real deadlines."
      >
        <FlightNumberInput
          value={flightInfo.flightNumber}
          onChange={(v) => setFlight({ flightNumber: v })}
          onResolved={(r) => {
            onChange({
              ...value,
              flightInfo: {
                ...flightInfo,
                flightNumber: r.flightNumber,
                originAirportIata: r.originAirportIata,
                destination: r.destinationIata ?? undefined,
                airline: r.airlineName ?? undefined,
              },
              tripDetails: {
                ...tripDetails,
                isInternational: r.likelyInternational || tripDetails.isInternational,
              },
            });
          }}
        />
        <Toggle
          label="International departure"
          description="Adds customs and longer screening time, and stricter airline cutoffs."
          checked={tripDetails.isInternational}
          onChange={(v) => setTrip({ isInternational: v })}
        />
      </Section>

      <Section title="Getting there">
        <Field label="How are you travelling?">
          <Segmented<TransportMethod>
            label="Transport method"
            value={transportInfo.method}
            onChange={(v) => setTransport({ method: v })}
            options={[
              { value: 'driving', label: 'Drive' },
              { value: 'uber', label: 'Rideshare' },
              { value: 'dropoff', label: 'Drop-off' },
              { value: 'public', label: 'Transit' },
            ]}
          />
        </Field>
        <Field label="Travel time">
          <NumberStepper
            label="travel time"
            value={transportInfo.estimatedTravelTime}
            onChange={(v) => setTransport({ estimatedTravelTime: v })}
            min={5}
            max={240}
            step={5}
            suffix="min to the airport"
          />
        </Field>
        <TravelTimeEstimate
          iata={flightInfo.originAirportIata}
          departureDate={flightInfo.departureDate}
          departureTime={flightInfo.departureTime}
          onEstimate={(m) => setTransport({ estimatedTravelTime: m })}
        />
        <Toggle
          label="I need to park"
          description="Adds time to park and ride the shuttle."
          checked={transportInfo.needsParking}
          onChange={(v) => setTransport({ needsParking: v })}
        />
      </Section>

      <Section
        title="Bags"
        description="Count what you're actually carrying — a carry-on and a checked bag is the normal case, not a choice between them."
      >
        <Field label="Personal items" hint="Under the seat — handbag, laptop bag.">
          <NumberStepper
            label="personal items"
            value={tripDetails.personalItemCount ?? 0}
            onChange={(v) => setTrip({ personalItemCount: v })}
            min={0}
            max={6}
            suffix={(tripDetails.personalItemCount ?? 0) === 1 ? 'item' : 'items'}
          />
        </Field>
        <Field label="Carry-on bags" hint="Overhead bin — each one is another tray at the X-ray.">
          <NumberStepper
            label="carry-on bags"
            value={tripDetails.carryOnCount ?? 1}
            onChange={(v) => setTrip({ carryOnCount: v })}
            min={0}
            max={6}
            suffix={(tripDetails.carryOnCount ?? 1) === 1 ? 'bag' : 'bags'}
          />
        </Field>
        <Field label="Checked bags" hint="These set the airline's bag-drop deadline.">
          <NumberStepper
            label="checked bags"
            value={tripDetails.numberOfBags}
            onChange={(v) =>
              setTrip({
                numberOfBags: v,
                // bagType is derived now, never asked. Checked bags dominate
                // because they bring a hard counter cutoff with them.
                bagType: v > 0 ? 'checked'
                  : (tripDetails.carryOnCount ?? 1) > 0 ? 'carry_on_only'
                  : 'personal_item_only',
              })
            }
            min={0}
            max={9}
            suffix={tripDetails.numberOfBags === 1 ? 'bag' : 'bags'}
          />
        </Field>
        {tripDetails.numberOfBags > 0 ? (
          <Toggle
            label="Oversized or special items"
            description="Skis, golf clubs, instruments, sports gear."
            checked={tripDetails.hasOversizedBags}
            onChange={(v) => setTrip({ hasOversizedBags: v })}
          />
        ) : null}
      </Section>

      {/*
        Everything below is situational.
        Nine sections were shown to everyone, so a traveller with a backpack and
        no children scrolled past strollers and wheelchairs to reach the button.
        Each panel opens by itself when it applies — because the vibe implies
        it, or because it already holds a non-default value, including one
        remembered from a previous trip. A field that is quietly changing
        someone's leave-by time must never be hidden from them.
      */}
      <p className="px-1 pt-2 text-sm font-medium text-muted-foreground">
        Anything else we should know?
      </p>

      <Disclosure
        title="Security"
        hint="PreCheck, Global Entry or CLEAR — worth 15 minutes."
        summary={[
          travelPreferences.hasPreCheck && 'PreCheck',
          travelPreferences.hasGlobalEntry && 'Global Entry',
          travelPreferences.hasClearPass && 'CLEAR',
        ].filter(Boolean).join(' · ') || null}
        defaultOpen={
          travelPreferences.hasPreCheck ||
          travelPreferences.hasGlobalEntry ||
          travelPreferences.hasClearPass
        }
      >
        <Toggle
          label="TSA PreCheck"
          checked={travelPreferences.hasPreCheck}
          onChange={(v) => setPrefs({ hasPreCheck: v })}
        />
        <Toggle
          label="Global Entry"
          checked={travelPreferences.hasGlobalEntry}
          onChange={(v) => setPrefs({ hasGlobalEntry: v })}
        />
        <Toggle
          label="CLEAR"
          checked={travelPreferences.hasClearPass}
          onChange={(v) => setPrefs({ hasClearPass: v })}
        />
      </Disclosure>

      <Disclosure
        title="This airport"
        hint="How well you know it changes the walk to the gate."
        summary={
          tripDetails.airportFamiliarity === 'first_time' ? 'First time here'
          : tripDetails.airportFamiliarity === 'frequent' ? 'Know it well'
          : null
        }
        defaultOpen={tripDetails.airportFamiliarity !== 'occasional'}
      >
        <Field label="How well do you know it?">
          <Segmented<AirportFamiliarity>
            label="Airport familiarity"
            value={tripDetails.airportFamiliarity}
            onChange={(v) => setTrip({ airportFamiliarity: v })}
            options={[
              { value: 'first_time', label: 'First time' },
              { value: 'occasional', label: 'Sometimes' },
              { value: 'frequent', label: 'Know it well' },
            ]}
          />
        </Field>
      </Disclosure>

      <Disclosure
        title="Travelling with kids"
        hint="Strollers, car seats and the pace kids actually move at."
        summary={
          tripDetails.travelingWithKids
            ? [
                `${tripDetails.numberOfKids} ${tripDetails.numberOfKids === 1 ? 'child' : 'children'}`,
                tripDetails.hasStroller && 'stroller',
                (tripDetails.carSeatCount ?? 0) > 0 &&
                  `${tripDetails.carSeatCount} car seat${(tripDetails.carSeatCount ?? 0) > 1 ? 's' : ''}`,
              ].filter(Boolean).join(' · ')
            : null
        }
        /* The vibe reveals these questions; it does not answer them. */
        defaultOpen={tripDetails.travelingWithKids || opensSection(vibe) === 'kids'}
      >
        <Toggle
          label="I have kids with me"
          checked={tripDetails.travelingWithKids}
          onChange={(v) =>
            setTrip({
              travelingWithKids: v,
              numberOfKids: v ? Math.max(1, tripDetails.numberOfKids) : 0,
            })
          }
        />
        {tripDetails.travelingWithKids ? (
          <>
            <Field label="How many?">
              <NumberStepper
                label="kids"
                value={tripDetails.numberOfKids}
                onChange={(v) => setTrip({ numberOfKids: v })}
                min={1}
                max={9}
                suffix={tripDetails.numberOfKids === 1 ? 'child' : 'children'}
              />
            </Field>
            <Field label="Ages">
              <Segmented<KidsAges>
                label="Kids ages"
                value={tripDetails.kidsAges}
                onChange={(v) => setTrip({ kidsAges: v })}
                options={[
                  { value: 'infant', label: 'Infant' },
                  { value: 'toddler', label: 'Toddler' },
                  { value: 'child', label: 'Child' },
                  { value: 'mixed', label: 'Mixed' },
                ]}
              />
            </Field>
            <Toggle
              label="Bringing a stroller"
              description="Wheeled to the jet bridge, then collapsed, tagged and handed over."
              checked={tripDetails.hasStroller}
              onChange={(v) => setTrip({ hasStroller: v })}
            />
            <Field label="Car seats" hint="Checked at the counter or tagged at the gate.">
              <NumberStepper
                label="car seats"
                value={tripDetails.carSeatCount ?? 0}
                onChange={(v) => setTrip({ carSeatCount: v })}
                min={0}
                max={4}
                suffix={(tripDetails.carSeatCount ?? 0) === 1 ? 'seat' : 'seats'}
              />
            </Field>
            {tripDetails.kidsAges === 'infant' || tripDetails.kidsAges === 'mixed' ? (
              <Toggle
                label="Infant flies on a lap, not their own seat"
                checked={tripDetails.lapInfant ?? false}
                onChange={(v) => setTrip({ lapInfant: v })}
              />
            ) : null}
          </>
        ) : null}
      </Disclosure>

      <Disclosure
        title="Accessibility"
        hint="We'll build in the time these actually take."
        summary={
          tripDetails.accessibilityNeeds.enabled
            ? [
                tripDetails.accessibilityNeeds.wheelchairAssistance !== 'none' && 'wheelchair',
                tripDetails.accessibilityNeeds.mobilityPace !== 'standard' && 'extra time',
                tripDetails.accessibilityNeeds.serviceAnimal && 'service animal',
              ].filter(Boolean).join(' · ') || 'Needs noted'
            : null
        }
        defaultOpen={
          tripDetails.accessibilityNeeds.enabled || opensSection(vibe) === 'accessibility'
        }
      >
        <Toggle
          label="I have accessibility needs"
          checked={tripDetails.accessibilityNeeds.enabled}
          onChange={(v) => setAccess({ enabled: v })}
        />
        {tripDetails.accessibilityNeeds.enabled ? (
          <>
            <Field label="Wheelchair">
              <Segmented<WheelchairAssistance>
                label="Wheelchair assistance"
                value={tripDetails.accessibilityNeeds.wheelchairAssistance}
                onChange={(v) => setAccess({ wheelchairAssistance: v })}
                options={[
                  { value: 'none', label: 'None' },
                  { value: 'own_wheelchair', label: 'My own' },
                  { value: 'airport_wheelchair', label: 'Airport' },
                ]}
              />
            </Field>
            <Field label="Pace">
              <Segmented<MobilityPace>
                label="Mobility pace"
                value={tripDetails.accessibilityNeeds.mobilityPace}
                onChange={(v) => setAccess({ mobilityPace: v })}
                options={[
                  { value: 'standard', label: 'Standard' },
                  { value: 'slower', label: 'Slower' },
                  { value: 'requires_extra_time', label: 'Extra time' },
                ]}
              />
            </Field>
            <Toggle
              label="Service animal"
              checked={tripDetails.accessibilityNeeds.serviceAnimal}
              onChange={(v) => setAccess({ serviceAnimal: v })}
            />
            <Toggle
              label="Priority boarding"
              checked={tripDetails.accessibilityNeeds.priorityBoarding}
              onChange={(v) => setAccess({ priorityBoarding: v })}
            />
          </>
        ) : null}
      </Disclosure>

      <button
        type="button"
        className="btn-primary w-full"
        onClick={onSubmit}
        disabled={!canSubmit}
      >
        Show my timeline
        <ArrowRight className="h-4 w-4" />
      </button>
      {!canSubmit ? (
        <p className="text-center text-xs text-muted-foreground">
          {!flightInfo.departureTime && !flightInfo.departureDate
            ? 'Add your departure date and time to continue.'
            : !flightInfo.departureTime
              ? 'Add your departure time to continue.'
              : 'Add your departure date to continue.'}
        </p>
      ) : null}
    </div>
  );
}
