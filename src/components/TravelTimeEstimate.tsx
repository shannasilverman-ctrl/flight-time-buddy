import { useState } from 'react';
import { MapPin, Loader2 } from 'lucide-react';
import { airportCoords, loadWorldAirports } from '@/lib/engine';
import { estimateTravelMinutes } from '@/lib/engine/journey';

type State =
  | { kind: 'idle' }
  | { kind: 'locating' }
  | { kind: 'done'; km: number; peak: boolean }
  | { kind: 'error'; message: string };

/**
 * Estimate the drive from where the traveller actually is.
 *
 * "How many minutes to the airport?" is the largest term in the calculation and
 * the only one handed back as a guess — and people answer it with the time it
 * took once, on a good day, which is the optimistic anchor the rest of this
 * engine exists to correct.
 *
 * Strictly opt-in and strictly local. The browser asks permission; the
 * coordinates are used to compute a distance in this function and are never
 * stored, logged or sent anywhere, because there is nowhere to send them. The
 * result is written into the field the traveller can still edit — it is a
 * better starting number, not an answer they are stuck with.
 */
export function TravelTimeEstimate({
  iata,
  departureDate,
  departureTime,
  onEstimate,
}: {
  iata?: string | null;
  departureDate?: string;
  departureTime?: string;
  onEstimate: (minutes: number) => void;
}) {
  const [state, setState] = useState<State>({ kind: 'idle' });

  if (!iata) return null;

  const run = () => {
    if (!('geolocation' in navigator)) {
      setState({ kind: 'error', message: 'This browser cannot share a location.' });
      return;
    }
    setState({ kind: 'locating' });

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        // The coordinate table may not be in memory yet on a fast first visit.
        await loadWorldAirports();
        const dest = airportCoords(iata);
        if (!dest) {
          setState({
            kind: 'error',
            message: "We don't have coordinates for that airport, so enter the drive yourself.",
          });
          return;
        }

        const departsAt =
          departureDate && departureTime
            ? new Date(`${departureDate}T${departureTime}`)
            : undefined;

        const est = estimateTravelMinutes(
          { lat: pos.coords.latitude, lon: pos.coords.longitude },
          dest,
          departsAt && !Number.isNaN(departsAt.getTime()) ? departsAt : undefined,
        );
        if (!est) {
          setState({ kind: 'error', message: 'That location did not make sense. Enter the drive yourself.' });
          return;
        }

        onEstimate(est.minutes);
        setState({ kind: 'done', km: est.km, peak: est.peak });
      },
      (err) => {
        setState({
          kind: 'error',
          message:
            err.code === err.PERMISSION_DENIED
              ? 'No problem — enter the drive yourself.'
              : 'Could not get a location. Enter the drive yourself.',
        });
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 },
    );
  };

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        className="btn-ghost w-full"
        onClick={run}
        disabled={state.kind === 'locating'}
      >
        {state.kind === 'locating' ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <MapPin className="h-4 w-4" />
        )}
        {state.kind === 'locating' ? 'Finding you…' : 'Estimate from my location'}
      </button>

      {state.kind === 'done' ? (
        <p className="text-xs text-muted-foreground">
          Estimated from {state.km} km by road
          {state.peak ? ', with rush-hour traffic' : ''}. It cannot see roadworks or a
          bridge — adjust it if you know better.
        </p>
      ) : state.kind === 'error' ? (
        <p className="text-xs text-muted-foreground">{state.message}</p>
      ) : (
        <p className="text-xs text-muted-foreground">
          Worked out on your device from the distance. Your location is never sent
          anywhere.
        </p>
      )}
    </div>
  );
}
