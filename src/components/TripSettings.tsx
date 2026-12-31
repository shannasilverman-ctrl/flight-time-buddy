import { useState } from 'react';
import { Car, Luggage, ShieldCheck, Baby, Accessibility, Plane } from 'lucide-react';
import { SettingRow } from './SettingRow';
import { FlightNumberInput } from './FlightNumberInput';
import { TravelTimeEstimate } from './TravelTimeEstimate';
import { Field, Segmented, Toggle, NumberStepper } from './ui';
import type {
  AirportFamiliarity,
  BagType,
  DetailedInput,
  KidsAges,
  MobilityPace,
  TransportMethod,
  WheelchairAssistance,
} from '@/lib/engine';

type RowId = 'getting' | 'bags' | 'security' | 'kids' | 'access' | 'flight';

const METHOD_LABEL: Record<TransportMethod, string> = {
  driving: 'Driving',
  uber: 'Rideshare',
  lyft: 'Rideshare',
  taxi: 'Taxi',
  dropoff: 'Getting dropped off',
  public: 'Transit',
};

const FAMILIARITY_LABEL: Record<AirportFamiliarity, string> = {
  first_time: 'First time at this airport',
  occasional: 'Been here before',
  frequent: 'Know this airport well',
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** bagType is derived from the counts, never asked for. Checked bags dominate. */
function bagTypeFor(checked: number, carryOn: number): BagType {
  if (checked > 0) return 'checked';
  return carryOn > 0 ? 'carry_on_only' : 'personal_item_only';
}

/**
 * Everything about the trip that is not the flight itself.
 *
 * One list, one row open at a time. Every row shows the value in force while
 * collapsed, and every change recalculates the plan immediately.
 */
export function TripSettings({
  value,
  onChange,
}: {
  value: DetailedInput;
  onChange: (next: DetailedInput) => void;
}) {
  const [openRow, setOpenRow] = useState<RowId | null>(null);
  const toggle = (id: RowId) => setOpenRow((cur) => (cur === id ? null : id));

  const { flightInfo, travelPreferences, transportInfo, tripDetails } = value;
  const access = tripDetails.accessibilityNeeds;

  const setFlight = (patch: Partial<typeof flightInfo>) =>
    onChange({ ...value, flightInfo: { ...flightInfo, ...patch } });
  const setPrefs = (patch: Partial<typeof travelPreferences>) =>
    onChange({ ...value, travelPreferences: { ...travelPreferences, ...patch } });
  const setTransport = (patch: Partial<typeof transportInfo>) =>
    onChange({ ...value, transportInfo: { ...transportInfo, ...patch } });
  const setTrip = (patch: Partial<typeof tripDetails>) =>
    onChange({ ...value, tripDetails: { ...tripDetails, ...patch } });
  const setAccess = (patch: Partial<typeof access>) =>
    setTrip({ accessibilityNeeds: { ...access, ...patch } });

  const carryOn = tripDetails.carryOnCount ?? 1;
  const personal = tripDetails.personalItemCount ?? 0;
  // The engine only prices checked bags when bagType says so, and the stored
  // count defaults to 1 either way. Read the pair, or the row would claim a
  // checked bag the plan is not accounting for.
  const checked = tripDetails.bagType === 'checked' ? tripDetails.numberOfBags : 0;

  const securitySummary =
    [
      travelPreferences.hasPreCheck && 'PreCheck',
      travelPreferences.hasGlobalEntry && 'Global Entry',
      travelPreferences.hasClearPass && 'CLEAR',
    ]
      .filter(Boolean)
      .join(' · ') || 'Standard line';

  const kidsSummary = tripDetails.travelingWithKids
    ? [
        plural(tripDetails.numberOfKids, 'child', 'children'),
        tripDetails.hasStroller && 'stroller',
        (tripDetails.carSeatCount ?? 0) > 0 && plural(tripDetails.carSeatCount ?? 0, 'car seat'),
      ]
        .filter(Boolean)
        .join(' · ')
    : 'No kids on this trip';

  const accessSummary = access.enabled
    ? [
        access.wheelchairAssistance !== 'none' && 'wheelchair',
        access.mobilityPace !== 'standard' && 'extra time',
        access.serviceAnimal && 'service animal',
        access.priorityBoarding && 'priority boarding',
      ]
        .filter(Boolean)
        .join(' · ') || 'Needs noted'
    : 'None';

  const flightSummary = [
    flightInfo.flightNumber || null,
    tripDetails.isInternational ? 'International' : 'Domestic',
    FAMILIARITY_LABEL[tripDetails.airportFamiliarity],
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <section className="card overflow-hidden" aria-labelledby="ftb-settings-title">
      <div className="border-b border-border px-4 py-3">
        <h2 id="ftb-settings-title" className="text-base font-semibold text-foreground">
          Your trip
        </h2>
        <p className="text-sm text-muted-foreground">
          Tap any line to change it. Your plan updates right away.
        </p>
      </div>

      <SettingRow
        icon={Car}
        title="Getting there"
        summary={[
          METHOD_LABEL[transportInfo.method],
          `${transportInfo.estimatedTravelTime} min`,
          transportInfo.needsParking && 'parking',
        ]
          .filter(Boolean)
          .join(' · ')}
        open={openRow === 'getting'}
        onToggle={() => toggle('getting')}
      >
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
        <Field label="Door to terminal" hint="Your usual travel time, traffic included.">
          <NumberStepper
            label="travel time"
            value={transportInfo.estimatedTravelTime}
            onChange={(v) => setTransport({ estimatedTravelTime: v })}
            min={5}
            max={240}
            step={5}
            suffix="min"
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
      </SettingRow>

      <SettingRow
        icon={Luggage}
        title="Bags"
        summary={[
          checked > 0 ? plural(checked, 'checked bag') : 'No checked bags',
          carryOn > 0 && plural(carryOn, 'carry-on'),
          tripDetails.hasOversizedBags && checked > 0 && 'oversized',
        ]
          .filter(Boolean)
          .join(' · ')}
        open={openRow === 'bags'}
        onToggle={() => toggle('bags')}
      >
        <Field label="Checked bags" hint="These bring the airline's bag-drop deadline into play.">
          <NumberStepper
            label="checked bags"
            value={checked}
            onChange={(v) => setTrip({ numberOfBags: v, bagType: bagTypeFor(v, carryOn) })}
            min={0}
            max={9}
            suffix={checked === 1 ? 'bag' : 'bags'}
          />
        </Field>
        <Field label="Carry-on bags" hint="Each one is another tray at the X-ray.">
          <NumberStepper
            label="carry-on bags"
            value={carryOn}
            onChange={(v) => setTrip({ carryOnCount: v, bagType: bagTypeFor(checked, v) })}
            min={0}
            max={6}
            suffix={carryOn === 1 ? 'bag' : 'bags'}
          />
        </Field>
        <Field label="Personal items" hint="Under the seat: handbag, laptop bag.">
          <NumberStepper
            label="personal items"
            value={personal}
            onChange={(v) => setTrip({ personalItemCount: v })}
            min={0}
            max={6}
            suffix={personal === 1 ? 'item' : 'items'}
          />
        </Field>
        {checked > 0 ? (
          <Toggle
            label="Oversized or special items"
            description="Skis, golf clubs, instruments, sports gear."
            checked={tripDetails.hasOversizedBags}
            onChange={(v) => setTrip({ hasOversizedBags: v })}
          />
        ) : null}
      </SettingRow>

      <SettingRow
        icon={ShieldCheck}
        title="Security"
        summary={securitySummary}
        open={openRow === 'security'}
        onToggle={() => toggle('security')}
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
      </SettingRow>

      <SettingRow
        icon={Baby}
        title="Kids"
        summary={kidsSummary}
        open={openRow === 'kids'}
        onToggle={() => toggle('kids')}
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
              description="Collapsed, tagged and handed over at the jet bridge."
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
                label="Infant flies on a lap"
                description="The gate agent checks age and issues a lap-child slip."
                checked={tripDetails.lapInfant ?? false}
                onChange={(v) => setTrip({ lapInfant: v })}
              />
            ) : null}
          </>
        ) : null}
      </SettingRow>

      <SettingRow
        icon={Accessibility}
        title="Accessibility"
        summary={accessSummary}
        open={openRow === 'access'}
        onToggle={() => toggle('access')}
      >
        <Toggle
          label="I have accessibility needs"
          description="We build in the time these actually take."
          checked={access.enabled}
          onChange={(v) => setAccess({ enabled: v })}
        />
        {access.enabled ? (
          <>
            <Field label="Wheelchair">
              <Segmented<WheelchairAssistance>
                label="Wheelchair assistance"
                value={access.wheelchairAssistance}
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
                value={access.mobilityPace}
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
              checked={access.serviceAnimal}
              onChange={(v) => setAccess({ serviceAnimal: v })}
            />
            <Toggle
              label="Priority boarding"
              checked={access.priorityBoarding}
              onChange={(v) => setAccess({ priorityBoarding: v })}
            />
          </>
        ) : null}
      </SettingRow>

      <SettingRow
        icon={Plane}
        title="Flight details"
        summary={flightSummary}
        open={openRow === 'flight'}
        onToggle={() => toggle('flight')}
      >
        <Field
          label="Flight number (optional)"
          hint="Look it up to use your airline's real bag-drop and gate deadlines."
        >
          <FlightNumberInput
            value={flightInfo.flightNumber}
            onChange={(v) => setFlight({ flightNumber: v })}
            onResolved={(r) =>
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
              })
            }
          />
        </Field>
        <Toggle
          label="International departure"
          description="Longer screening and stricter airline cutoffs."
          checked={tripDetails.isInternational}
          onChange={(v) => setTrip({ isInternational: v })}
        />
        <Field label="How well do you know this airport?">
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
      </SettingRow>
    </section>
  );
}
