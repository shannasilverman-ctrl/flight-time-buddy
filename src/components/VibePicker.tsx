import { Check } from 'lucide-react';
import { VIBES, type VibeId } from '@/lib/vibes';
import { cn } from '@/lib/cn';

/**
 * Full-row vibe cards.
 *
 * Deliberately NOT a segmented control: these need a sentence of explanation
 * each, and four-across chips cannot carry one. A row you can hit anywhere with
 * a thumb is also the easiest possible target — the whole card is the button,
 * not a radio dot beside it.
 */
export function VibePicker({
  value,
  onChange,
  preview,
}: {
  value: VibeId;
  onChange: (id: VibeId) => void;
  /**
   * Renders the real consequence of each vibe against the traveller's actual
   * flight — "Leave 9:40 AM · 1h 25m at the airport".
   *
   * The cards used to name a mood and nothing else, and the first question
   * anyone asked was "what does 'running for the gate' actually mean, ten
   * minutes?". It cannot be answered in the abstract: buffer is a multiplier
   * on the whole journey (0.6x to 1.75x), so the same vibe is worth a very
   * different number of minutes at a busy hub with checked bags than at a
   * quiet airport with a backpack. The only honest label is the computed one.
   */
  preview?: (id: VibeId) => string | null;
}) {
  return (
    <div className="grid gap-2" role="radiogroup" aria-label="What kind of trip is this?">
      {VIBES.map((vibe) => {
        const active = vibe.id === value;
        return (
          <button
            key={vibe.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(vibe.id)}
            className={cn(
              'flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors active:scale-[0.99]',
              active
                ? 'border-primary bg-primary-soft'
                : 'border-border bg-surface hover:border-primary/40',
            )}
          >
            <span aria-hidden="true" className="text-2xl leading-none">
              {vibe.emoji}
            </span>
            <span className="min-w-0 flex-1">
              <span
                className={cn(
                  'block text-[0.9375rem] font-semibold',
                  active ? 'text-primary' : 'text-foreground',
                )}
              >
                {vibe.title}
              </span>
              <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">
                {vibe.blurb}
              </span>
              {preview?.(vibe.id) ? (
                <span
                  className={cn(
                    'tnum mt-1.5 block text-[0.8125rem] font-semibold',
                    active ? 'text-primary' : 'text-foreground',
                  )}
                >
                  {preview(vibe.id)}
                </span>
              ) : null}
            </span>
            {active ? (
              <Check aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
