import { useCallback, useEffect, useRef, useState } from 'react';
import { Search, Check, Loader2, AlertCircle, X } from 'lucide-react';
import { lookupFlight, parseFlightNumber, type FlightLookupResult } from '@/lib/lookup';
import { cn } from '@/lib/cn';

type State =
  | { kind: 'idle' }
  | { kind: 'searching' }
  | { kind: 'found'; result: FlightLookupResult }
  | { kind: 'message'; tone: 'warn' | 'info'; text: string };

/**
 * Flight number entry with optional route lookup.
 *
 * The lookup is explicitly user-triggered rather than fire-on-type: a network
 * call should happen because someone asked for it, not because they were
 * typing. That keeps the privacy story honest and avoids hammering a free API.
 */
export function FlightNumberInput({
  value,
  onChange,
  onResolved,
}: {
  value: string;
  onChange: (v: string) => void;
  onResolved: (r: FlightLookupResult) => void;
}) {
  const [state, setState] = useState<State>({ kind: 'idle' });
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  // A changed flight number invalidates whatever we found for the old one.
  // Showing a stale route under a number the traveller has since edited is the
  // failure this prevents, so the write is the point. It is also self-limiting:
  // the updater returns the same object unless the number actually moved on, so
  // React bails out and no second render happens in the common case.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState((s) => (s.kind === 'found' && s.result.flightNumber !== value ? { kind: 'idle' } : s));
  }, [value]);

  const canSearch = parseFlightNumber(value) !== null;

  const search = useCallback(async () => {
    if (!canSearch) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setState({ kind: 'searching' });
    const outcome = await lookupFlight(value, ctrl.signal);

    if (ctrl.signal.aborted) return;

    switch (outcome.status) {
      case 'ok':
        setState({ kind: 'found', result: outcome.result });
        onResolved(outcome.result);
        break;
      case 'not-found':
        setState({
          kind: 'message',
          tone: 'info',
          text: "We don't have a route for that flight number. Pick your airport below instead.",
        });
        break;
      case 'invalid':
        setState({ kind: 'message', tone: 'warn', text: 'That doesn\'t look like a flight number. Try AA100.' });
        break;
      case 'offline':
        setState({
          kind: 'message',
          tone: 'info',
          text: 'No connection — enter your airport below and everything else still works.',
        });
        break;
      default:
        setState({ kind: 'message', tone: 'info', text: 'Lookup unavailable right now. Enter your airport below.' });
    }
  }, [value, canSearch, onResolved]);

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input
          type="text"
          className="field flex-1 uppercase"
          placeholder="AA100"
          value={value}
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void search();
            }
          }}
          aria-label="Flight number"
        />
        <button
          type="button"
          className="btn-ghost shrink-0"
          onClick={() => void search()}
          disabled={!canSearch || state.kind === 'searching'}
          aria-label="Look up this flight"
        >
          {state.kind === 'searching' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Search className="h-4 w-4" />
          )}
          <span className="hidden sm:inline">Look up</span>
        </button>
      </div>

      {state.kind === 'found' ? (
        <div className="flex items-start gap-2.5 rounded-xl bg-primary-soft px-3.5 py-3 text-sm">
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <p className="font-medium text-foreground">
              {state.result.originAirportIata}
              {state.result.destinationIata ? ` → ${state.result.destinationIata}` : ''}
              {state.result.airlineName ? ` · ${state.result.airlineName}` : ''}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Filled in your departure airport
              {state.result.likelyInternational ? ' and marked this as international' : ''}. You
              still need to enter the date and time from your ticket.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setState({ kind: 'idle' })}
            className="btn-quiet h-7 w-7 shrink-0 !min-h-0 !px-0"
            aria-label="Dismiss"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {state.kind === 'message' ? (
        <p
          className={cn(
            'flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-xs',
            state.tone === 'warn'
              ? 'bg-accent-soft text-accent-soft-foreground'
              : 'bg-muted text-muted-foreground',
          )}
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {state.text}
        </p>
      ) : null}
    </div>
  );
}
