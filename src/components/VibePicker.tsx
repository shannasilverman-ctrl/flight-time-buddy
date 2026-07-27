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
}: {
  value: VibeId;
  onChange: (id: VibeId) => void;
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
