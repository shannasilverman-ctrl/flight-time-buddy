import { useState } from 'react';
import { ClipboardPaste, Check, X } from 'lucide-react';
import { parseItinerary, type ParsedItinerary } from '@/lib/itinerary';

/**
 * Paste a confirmation email, get a filled form.
 *
 * The free route lookup cannot supply the scheduled date and time — those need
 * a paid schedule API. A confirmation email already has them, and pasting
 * costs nothing and sends nothing anywhere.
 *
 * Collapsed by default: this is a shortcut for people who have the email to
 * hand, not a step in the main path.
 */
export function ItineraryPaste({ onParsed }: { onParsed: (p: ParsedItinerary) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [result, setResult] = useState<ParsedItinerary | null>(null);

  const run = (value: string) => {
    const parsed = parseItinerary(value);
    setResult(parsed);
    if (parsed.found.length) onParsed(parsed);
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn-ghost w-full"
      >
        <ClipboardPaste className="h-4 w-4" />
        Paste a confirmation email instead
      </button>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label htmlFor="ftb-paste" className="text-sm font-medium text-muted-foreground">
          Paste your confirmation
        </label>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setResult(null);
            setText('');
          }}
          className="btn-quiet h-8 w-8 !min-h-0 !px-0"
          aria-label="Close paste box"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <textarea
        id="ftb-paste"
        className="field min-h-24 resize-y py-2.5 text-sm"
        placeholder="Paste the whole email — we'll pull out the flight, date, time and airport."
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (e.target.value.trim().length > 12) run(e.target.value);
        }}
      />

      {result ? (
        result.found.length ? (
          <p className="flex items-start gap-2 rounded-xl bg-primary-soft px-3.5 py-2.5 text-xs">
            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            <span className="text-foreground">
              Filled in your {result.found.join(', ')}. Check it against your ticket —
              confirmation emails vary, and we would rather you caught a mistake here.
            </span>
          </p>
        ) : (
          <p className="rounded-xl bg-muted px-3.5 py-2.5 text-xs text-muted-foreground">
            Nothing recognisable yet. Paste more of the email, or just fill the fields
            in yourself.
          </p>
        )
      ) : null}

      <p className="text-[11px] text-muted-foreground">
        Parsed in your browser. Nothing is uploaded.
      </p>
    </div>
  );
}
