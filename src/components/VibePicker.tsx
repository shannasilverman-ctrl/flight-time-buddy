import { useRef } from 'react';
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
  showsPanelNotes,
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
  /** True where the panels the cards refer to actually exist (detailed mode). */
  showsPanelNotes?: boolean;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = Math.max(0, VIBES.findIndex((v) => v.id === value));

  /*
   * Roving tabindex — the house pattern Segmented already implements.
   *
   * Without it these six radios were six separate tab stops (6 of ~17 on the
   * page) and every arrow key was dead, while the sibling groups on the same
   * screen did it correctly. One group, one stop, arrows move selection.
   */
  const onKeyDown = (e: React.KeyboardEvent) => {
    const move = (i: number) => {
      const n = (i + VIBES.length) % VIBES.length;
      onChange(VIBES[n].id);
      refs.current[n]?.focus();
    };
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowRight': e.preventDefault(); move(selected + 1); break;
      case 'ArrowUp':
      case 'ArrowLeft': e.preventDefault(); move(selected - 1); break;
      case 'Home': e.preventDefault(); move(0); break;
      case 'End': e.preventDefault(); move(VIBES.length - 1); break;
    }
  };

  return (
    /*
      The accessible name matches the visible heading. It read "What kind of
      trip is this?" — the exact wording removed from the heading as misleading,
      surviving here where only screen-reader users would ever hear it.
    */
    <div className="grid gap-2" role="radiogroup" aria-label="How much breathing room?">
      {VIBES.map((vibe, i) => {
        const active = vibe.id === value;
        return (
          <button
            key={vibe.id}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={i === selected ? 0 : -1}
            onKeyDown={onKeyDown}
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
                {showsPanelNotes && vibe.detailOnlyNote ? ` ${vibe.detailOnlyNote}` : ''}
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
