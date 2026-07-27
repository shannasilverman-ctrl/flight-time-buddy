import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * Optional detail, folded away until it applies.
 *
 * Detailed mode showed nine sections to everyone, so a traveller with a
 * backpack and no children still scrolled past questions about strollers,
 * wheelchairs and car seats to reach the button. The vibe card was introduced
 * to make most of that unnecessary and did not, because everything stayed on
 * screen regardless.
 *
 * The important behaviour is `defaultOpen`, not the folding itself. A section
 * must be open whenever it has something to say:
 *
 *   - the traveller's vibe implies it (choosing "Doing this with kids" opens
 *     the kids questions — the vibe OPENS a section, it never answers one)
 *   - it already holds a non-default value, whether typed this session or
 *     remembered from a previous trip
 *
 * Hiding a field that is silently altering someone's leave-by time would be a
 * worse failure than the clutter it replaces: they would have no way to see
 * why the answer moved.
 */
export function Disclosure({
  title,
  hint,
  summary,
  defaultOpen = false,
  children,
}: {
  title: string;
  hint?: string;
  /**
   * What the panel currently HOLDS, shown when collapsed.
   *
   * A collapsed "Travelling with kids" holding two children and a stroller —
   * values worth a measured 32 minutes of leave-by — rendered byte-identically
   * to the empty state. The comment above already forbids hiding a field that
   * is silently altering the answer; this is how a folded panel keeps that
   * promise: the values stay visible even when the questions do not.
   */
  summary?: string | null;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();

  /*
   * Re-open when the panel BECOMES relevant, not only on mount.
   *
   * useState reads its initial value once, so picking "Doing this with kids"
   * after the form had already rendered would have left the kids questions
   * folded away — the exact promise the vibe makes, broken. This watches for
   * the false → true edge.
   *
   * Deliberately one-way: it opens, it never force-closes. A traveller who
   * opened a panel to look at it keeps it open even if they then clear the
   * value, because collapsing a section under someone mid-edit is its own
   * small betrayal.
   */
  const [wasRelevant, setWasRelevant] = useState(defaultOpen);
  if (defaultOpen && !wasRelevant) {
    setWasRelevant(true);
    setOpen(true);
  } else if (!defaultOpen && wasRelevant) {
    setWasRelevant(false);
  }

  return (
    <div className="card overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left active:scale-[0.995]"
      >
        <span className="min-w-0">
          <span className="block text-base font-semibold text-foreground">{title}</span>
          {!open && summary ? (
            <span className="mt-0.5 block text-sm font-medium text-primary">{summary}</span>
          ) : hint ? (
            <span className="mt-0.5 block text-sm text-muted-foreground">{hint}</span>
          ) : null}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            'h-5 w-5 shrink-0 text-muted-foreground transition-transform',
            open && 'rotate-180',
          )}
        />
      </button>
      {/*
        Unmounted rather than hidden with CSS. A collapsed panel that still
        exists keeps its inputs in the tab order and in the accessibility tree,
        so a keyboard or screen-reader user would tab into fields they cannot
        see — which is the same "invisible control" failure that started all of
        this, just harder to notice.
      */}
      {open ? (
        <div id={id} className="space-y-3 border-t border-border px-5 py-4">
          {children}
        </div>
      ) : null}
    </div>
  );
}
