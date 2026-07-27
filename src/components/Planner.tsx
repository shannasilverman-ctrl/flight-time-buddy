import { ArrowRight } from 'lucide-react';
import { AirportPicker } from './AirportPicker';
import { FlightNumberInput } from './FlightNumberInput';
import { ItineraryPaste } from './ItineraryPaste';
import { Field, Section, Segmented, Toggle, NumberStepper } from './ui';
import {
  BUFFER_LEVELS,
  TRAVEL_STYLE_LABELS,
  type BufferLevel,
  type DetailedInput,
  type QuickInput,
  type TravelStyle,
  type BagType,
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
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date" htmlFor="ftb-date">
          <input
            id="ftb-date"
            type="date"
            className="field"
            value={date}
            onChange={(e) => onDate(e.target.value)}
          />
        </Field>
        <Field label="Departs" htmlFor="ftb-time">
          {/*
            iOS Safari renders an EMPTY <input type="time"> as a completely
            blank box — no "--:--" placeholder like desktop Chrome shows. On a
            phone it therefore looks like a dead, broken field, which is
            exactly what it was reported as. The overlay gives the empty state
            a visible affordance; it is pointer-events-none so the real input
            still receives every tap.
          */}
          <div className="relative">
            <input
              id="ftb-time"
              type="time"
              className="field tnum w-full"
              value={time}
              onChange={(e) => onTime(e.target.value)}
              aria-label="Scheduled departure time"
            />
            {!time ? (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-base text-muted-foreground"
              >
                Set time
              </span>
            ) : null}
          </div>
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
  onSubmit,
  canSubmit,
}: {
  value: QuickInput;
  onChange: (next: QuickInput) => void;
  onSubmit: () => void;
  canSubmit: boolean;
}) {
  const set = <K extends keyof QuickInput>(key: K, v: QuickInput[K]) =>
    onChange({ ...value, [key]: v });

  const buffer = BUFFER_LEVELS[value.bufferLevel];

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
        title="Getting there"
        description="Door to terminal, however you're travelling."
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
      </Section>

      <Section
        title="How much cushion?"
        description="Slide toward relaxed if you'd rather wait at the gate than run for it."
      >
        <div className="space-y-3">
          <input
            type="range"
            min={1}
            max={6}
            step={1}
            value={value.bufferLevel}
            onChange={(e) => set('bufferLevel', Number(e.target.value) as BufferLevel)}
            className="slider"
            aria-label="Buffer level"
            aria-valuetext={buffer.label}
          />
          <div className="flex justify-between text-xs font-medium text-muted-foreground">
            <span>Tight</span>
            <span>Relaxed</span>
          </div>
          <div className="rounded-xl bg-muted px-3.5 py-3">
            <p className="text-sm font-semibold text-foreground">{buffer.label}</p>
            <p className="text-xs text-muted-foreground">{buffer.description}</p>
          </div>
        </div>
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
          Add your departure date and time to continue.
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
  onSubmit,
  canSubmit,
}: {
  value: DetailedInput;
  onChange: (next: DetailedInput) => void;
  onSubmit: () => void;
  canSubmit: boolean;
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
      <WhenWhere
        date={flightInfo.departureDate}
        time={flightInfo.departureTime}
        iata={flightInfo.originAirportIata ?? ''}
        onDate={(v) => setFlight({ departureDate: v })}
        onTime={(v) => setFlight({ departureTime: v })}
        onIata={(v) => setFlight({ originAirportIata: v })}
      />

      <Section
        title="Flight number"
        description="Look it up and we'll fill in your airport — and use your airline's real deadlines."
      >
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
        <Toggle
          label="I need to park"
          description="Adds time to park and ride the shuttle."
          checked={transportInfo.needsParking}
          onChange={(v) => setTransport({ needsParking: v })}
        />
      </Section>

      <Section title="Bags">
        <Field label="What are you bringing?">
          <Segmented<BagType>
            label="Bag type"
            value={tripDetails.bagType}
            onChange={(v) => setTrip({ bagType: v })}
            options={[
              { value: 'personal_item_only', label: 'Personal' },
              { value: 'carry_on_only', label: 'Carry-on' },
              { value: 'checked', label: 'Checked' },
            ]}
          />
        </Field>
        {tripDetails.bagType === 'checked' ? (
          <>
            <Field label="How many checked bags?">
              <NumberStepper
                label="checked bags"
                value={tripDetails.numberOfBags}
                onChange={(v) => setTrip({ numberOfBags: v })}
                min={1}
                max={9}
                suffix={tripDetails.numberOfBags === 1 ? 'bag' : 'bags'}
              />
            </Field>
            <Toggle
              label="Oversized or special items"
              description="Skis, golf clubs, instruments, car seats."
              checked={tripDetails.hasOversizedBags}
              onChange={(v) => setTrip({ hasOversizedBags: v })}
            />
          </>
        ) : null}
      </Section>

      <Section title="Security">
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
      </Section>

      <Section title="This airport">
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
      </Section>

      <Section title="Travelling with kids">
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
              checked={tripDetails.hasStroller}
              onChange={(v) => setTrip({ hasStroller: v })}
            />
          </>
        ) : null}
      </Section>

      <Section
        title="Accessibility"
        description="We'll build in the time these actually take."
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
      </Section>

      <Section
        title="Your style"
        description="How much padding should we build into every step?"
      >
        <Segmented<TravelStyle>
          label="Travel style"
          value={tripDetails.travelStyle}
          onChange={(v) => setTrip({ travelStyle: v })}
          options={[
            { value: 'adventurous', label: TRAVEL_STYLE_LABELS.adventurous },
            { value: 'balanced', label: TRAVEL_STYLE_LABELS.balanced },
            { value: 'conservative', label: TRAVEL_STYLE_LABELS.conservative },
            { value: 'ultra_conservative', label: TRAVEL_STYLE_LABELS.ultra_conservative },
          ]}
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
          Add your departure date and time to continue.
        </p>
      ) : null}
    </div>
  );
}
