import { useEffect, useMemo, useRef, useState } from 'react';
import { MapPin, X } from 'lucide-react';
import {
  searchAirports, getAirportProfile, isTunedAirport,
  loadWorldAirports, searchWorldAirports, getWorldAirport,
  type AirportProfile,
} from '@/lib/engine';
import { worldAirportsUnavailable } from '@/lib/engine';
import { cn } from '@/lib/cn';

export function AirportPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (iata: string) => void;
}) {
  const selected = getAirportProfile(value) ?? getWorldAirport(value);
  const tuned = isTunedAirport(value);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);

  const [worldReady, setWorldReady] = useState(false);

  // Pull the long tail in the background the moment someone starts typing.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    void loadWorldAirports().then(() => alive && setWorldReady(true));
    return () => { alive = false; };
  }, [open]);

  /**
   * Tuned airports always rank first — we have measured data for those. The
   * remaining slots come from the 3,271-airport world set.
   */
  const results = useMemo(() => {
    const tunedHits = searchAirports(query, 6);
    if (!query.trim() || tunedHits.length >= 6) return tunedHits;
    const seen = new Set(tunedHits.map((a) => a.iata));
    const rest = searchWorldAirports(query, 12).filter((a) => !seen.has(a.iata));
    return [...tunedHits, ...rest].slice(0, 6);
    // worldReady reads as an unnecessary dependency because the callback never
    // mentions it, but searchWorldAirports resolves against a module-level
    // dataset that loadWorldAirports() fills in asynchronously — state React
    // cannot see. This flag is what tells the memo that dataset arrived. Drop
    // it and the list stays stuck on tuned airports until the next keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, worldReady]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  // Retyping rebuilds the result list, so the old highlighted index would point
  // at a different airport than the one under the cursor. Resetting it is a
  // one-render cursor correction, not the cascading-render case the rule warns
  // about — and with no component-test rig in this project (see
  // HARNESS-CHECKLIST.md) a rewrite to derived state would ship unverified.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setHighlight(0), [query]);

  const choose = (p: AirportProfile) => {
    onChange(p.iata);
    setQuery('');
    setOpen(false);
  };

  if (selected) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-border bg-input px-3.5 py-3">
        <MapPin className="h-4 w-4 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">
            {selected.iata} · {selected.city}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {selected.name}
            {selected.busy ? ' · busy hub' : ''}
            {tuned ? '' : ' · typical times'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChange('')}
          className="btn-quiet h-11 w-11 shrink-0 !px-0"
          aria-label="Clear airport"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <div ref={wrapRef} className="relative">
      <input
        type="text"
        className="field"
        placeholder="Search by code or city — e.g. SFO"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setHighlight((h) => Math.min(results.length - 1, h + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlight((h) => Math.max(0, h - 1));
          } else if (e.key === 'Home' && open) {
            e.preventDefault();
            setHighlight(0);
          } else if (e.key === 'End' && open) {
            e.preventDefault();
            setHighlight(results.length - 1);
          } else if (e.key === 'Enter' && open && results[highlight]) {
            e.preventDefault();
            choose(results[highlight]);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
        role="combobox"
        aria-expanded={open}
        aria-controls="airport-listbox"
        aria-autocomplete="list"
        // Without this a screen reader announces nothing as you arrow
        // through — the highlight was purely visual.
        aria-activedescendant={open && results[highlight] ? `airport-opt-${results[highlight].iata}` : undefined}
        aria-label="Departure airport"
      />

      {open && results.length > 0 ? (
        <ul
          id="airport-listbox"
          role="listbox"
          className="card-lift absolute z-30 mt-2 max-h-72 w-full overflow-auto p-1.5"
        >
          {/*
            Each option IS the interactive element — no nested button.

            role="option" forbids interactive descendants: the combobox drives
            selection via aria-activedescendant, and a focusable child inside an
            option gives assistive tech two contradictory answers about where
            interaction lives. onMouseDown (not click) so the choice lands
            before the input's blur closes the list.
          */}
          {results.map((p, i) => (
            <li
              key={p.iata}
              id={`airport-opt-${p.iata}`}
              role="option"
              aria-selected={i === highlight}
              onMouseEnter={() => setHighlight(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(p);
              }}
              className={cn(
                'flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors',
                i === highlight ? 'bg-muted' : 'hover:bg-muted',
              )}
            >
                <span className="tnum w-10 shrink-0 text-sm font-bold text-primary">
                  {p.iata}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">
                    {p.city}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {p.name}
                  </span>
                </span>
                {p.busy ? (
                  <span className="shrink-0 rounded-md bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent-soft-foreground">
                    busy
                  </span>
                ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {/* Announce how many matches there are; the list alone is silent. */}
      <p className="sr-only" role="status" aria-live="polite">
        {open && query
          ? results.length === 0
            ? 'No matching airports'
            : `${results.length} airport${results.length === 1 ? '' : 's'} available`
          : ''}
      </p>

      {open && query && results.length === 0 ? (
        <div className="card-lift absolute z-30 mt-2 w-full p-4">
          {/*
            Two different truths, and they must not be conflated. If the full
            list never downloaded we are searching 35 airports, not 3,271 —
            saying "no airport matches BOI" would be denying that Boise exists
            rather than admitting what we could not fetch.
          */}
          {worldAirportsUnavailable() ? (
            <p className="text-sm text-muted-foreground">
              We couldn't load the full airport list, so search is limited to major
              hubs right now. Reconnect to find “{query}” — or plan without an airport
              and we'll use conservative default timings.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              No airport matches “{query}”. You can still plan without one — we'll use
              conservative default timings.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
