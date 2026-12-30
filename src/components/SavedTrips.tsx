import { Plane, Trash2, Clock, Inbox } from 'lucide-react';
import { formatClock } from '@/lib/ics';
import { getAirportProfile } from '@/lib/engine';
import { partitionTrips, type SavedTrip } from '@/lib/storage';

function TripCard({
  trip,
  onOpen,
  onDelete,
  dimmed,
}: {
  trip: SavedTrip;
  onOpen: () => void;
  onDelete: () => void;
  dimmed?: boolean;
}) {
  const departs = new Date(trip.departsAt);
  // Saved times are airport-local, like every other time in the app.
  const tz = getAirportProfile(trip.originAirportIata)?.timeZone;
  const leaveBy = new Date(trip.leaveBy);

  return (
    <li className={dimmed ? 'opacity-60' : undefined}>
      <div className="card flex items-stretch gap-0 overflow-hidden">
        <button
          type="button"
          onClick={onOpen}
          className="flex min-w-0 flex-1 items-center gap-3.5 p-4 text-left transition-colors hover:bg-muted"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft">
            <Plane className="h-5 w-5 text-primary" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-foreground">
              {trip.title}
            </span>
            <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Clock className="h-3 w-3" />
              Leave by{' '}
              <span className="tnum font-medium text-foreground">
                {formatClock(leaveBy, tz)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tnum">{formatClock(departs, tz)} departure</span>
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Delete ${trip.title}`}
          className="border-l border-border px-3.5 text-muted-foreground transition-colors hover:bg-muted hover:text-danger"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </li>
  );
}

export function SavedTrips({
  trips,
  onOpen,
  onDelete,
  onPlanNew,
}: {
  trips: SavedTrip[];
  onOpen: (trip: SavedTrip) => void;
  onDelete: (id: string) => void;
  onPlanNew: () => void;
}) {
  const { upcoming, past } = partitionTrips(trips);

  if (trips.length === 0) {
    return (
      <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted">
          <Inbox className="h-6 w-6 text-muted-foreground" />
        </span>
        <div>
          <p className="font-semibold text-foreground">No saved trips yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Plan a departure and save it — it stays on this device.
          </p>
        </div>
        <button type="button" className="btn-primary mt-1" onClick={onPlanNew}>
          Plan a trip
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {upcoming.length > 0 ? (
        <section className="space-y-2.5">
          <h2 className="px-1 text-sm font-semibold text-foreground">Upcoming</h2>
          <ul className="space-y-2.5">
            {upcoming.map((t) => (
              <TripCard
                key={t.id}
                trip={t}
                onOpen={() => onOpen(t)}
                onDelete={() => onDelete(t.id)}
              />
            ))}
          </ul>
        </section>
      ) : null}

      {past.length > 0 ? (
        <section className="space-y-2.5">
          <h2 className="px-1 text-sm font-semibold text-muted-foreground">Past</h2>
          <ul className="space-y-2.5">
            {past.map((t) => (
              <TripCard
                key={t.id}
                trip={t}
                onOpen={() => onOpen(t)}
                onDelete={() => onDelete(t.id)}
                dimmed
              />
            ))}
          </ul>
        </section>
      ) : null}

      <p className="px-2 text-center text-xs text-muted-foreground">
        Saved trips live in this browser only. Clearing site data removes them.
      </p>
    </div>
  );
}
