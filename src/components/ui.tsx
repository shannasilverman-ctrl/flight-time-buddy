import { useId, useRef, useState, type ReactNode } from 'react';
import { Minus, Plus } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * A caption above a control.
 *
 * Deliberately NOT a <label>. A <label> forwards clicks to its first labelable
 * descendant, and <button> is labelable — so wrapping these groups in one made
 * tapping the caption silently activate the first button inside it. Tapping
 * "Departure airport" cleared the airport; "Travel time" decremented it;
 * "What are you bringing?" reset the bag type. On mobile the caption is
 * exactly where thumbs land, and every one of those feeds a safety-critical
 * calculation.
 *
 * Controls inside carry their own accessible names via aria-label or
 * aria-labelledby.
 */
export function Field({
  label,
  hint,
  children,
  className,
  htmlFor,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
  /** Set only when the field wraps exactly one native form control. */
  htmlFor?: string;
}) {
  const caption = <span className="text-sm font-medium text-muted-foreground">{label}</span>;
  return (
    <div className={cn('block space-y-1.5', className)}>
      {htmlFor ? (
        <label htmlFor={htmlFor} className="block">
          {caption}
        </label>
      ) : (
        caption
      )}
      {children}
      {hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
    </div>
  );
}

export function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="card space-y-4 p-5">
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        {description ? (
          <p className="text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {children}
    </section>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

/**
 * Segmented control with proper radiogroup semantics.
 *
 * Previously every option was its own tab stop — 32 of them on the detailed
 * planner — and arrow keys did nothing, which is the first thing a screen
 * reader user presses on a radiogroup. A roving tabindex makes the whole group
 * one stop and arrows move between options, per the WAI-ARIA radio pattern.
 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: SegmentedOption<T>[];
  label: string;
  className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = Math.max(0, options.findIndex((o) => o.value === value));

  const move = (delta: number) => {
    const next = (selected + delta + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        e.preventDefault();
        move(1);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        e.preventDefault();
        move(-1);
        break;
      case 'Home':
        e.preventDefault();
        onChange(options[0].value);
        refs.current[0]?.focus();
        break;
      case 'End':
        e.preventDefault();
        onChange(options[options.length - 1].value);
        refs.current[options.length - 1]?.focus();
        break;
    }
  };

  return (
    <div
      className={cn(
        /*
          Four options in a flex-wrap row of min-width chips broke 3+1 at phone
          widths, and flex-1 let the orphan absorb the entire second row —
          measured 100/100/100/316px. An even-count group is a 2-column grid
          instead (2x2, every chip equal); odd counts keep the flex row, which
          fits three across at every width the app supports.
        */
        options.length > 3 && options.length % 2 === 0
          ? 'grid w-full grid-cols-2 gap-2'
          : 'seg',
        className,
      )}
      role="radiogroup"
      aria-label={label}
    >
      {options.map((opt, i) => (
        <button
          key={opt.value}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={value === opt.value}
          data-active={value === opt.value}
          // Roving tabindex: the group is a single tab stop.
          tabIndex={i === selected ? 0 : -1}
          className="seg-item"
          onClick={() => onChange(opt.value)}
          onKeyDown={onKeyDown}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

/**
 * A switch whose whole row is the target.
 *
 * The visible text was bound to the button with htmlFor, which does not
 * reliably activate a <button> across engines — so the large obvious tap area
 * was dead and the only working target was a 24px-tall switch. The entire row
 * is now the control, which also gives it a comfortable touch height.
 */
export function Toggle({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  description?: string;
}) {
  const id = useId();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={`${id}-label`}
      aria-describedby={description ? `${id}-desc` : undefined}
      onClick={() => onChange(!checked)}
      className="-mx-2 flex w-full items-start justify-between gap-4 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-muted/60"
    >
      <span className="min-w-0">
        <span id={`${id}-label`} className="block text-sm font-medium text-foreground">
          {label}
        </span>
        {description ? (
          <span id={`${id}-desc`} className="mt-0.5 block text-xs text-muted-foreground">
            {description}
          </span>
        ) : null}
      </span>
      <span
        aria-hidden="true"
        className={cn(
          'relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors',
          checked ? 'bg-primary' : 'bg-border',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 h-5 w-5 rounded-full bg-surface transition-transform',
            checked ? 'translate-x-[1.375rem]' : 'translate-x-0.5',
          )}
          style={{ boxShadow: '0 1px 3px hsl(0 0% 0% / 0.3)' }}
        />
      </span>
    </button>
  );
}

/**
 * Stepper with direct entry.
 *
 * Buttons alone meant 18 taps to go from a 30-minute drive to 120, and the
 * value was inert text a screen reader never announced. The number is now a
 * real spinbutton you can type into, and the buttons remain for quick nudges.
 */
export function NumberStepper({
  value,
  onChange,
  min = 0,
  max = 99,
  label,
  suffix,
  step = 1,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  label: string;
  suffix?: string;
  step?: number;
}) {
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const [draft, setDraft] = useState<string | null>(null);

  const commit = (raw: string) => {
    const n = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(n)) onChange(clamp(Math.round(n)));
    setDraft(null);
  };

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        className="btn-ghost h-12 w-12 shrink-0 !px-0"
        onClick={() => onChange(clamp(value - step))}
        disabled={value <= min}
        aria-label={`Decrease ${label}`}
      >
        <Minus className="h-4 w-4" />
      </button>

      <div className="flex flex-1 items-baseline justify-center gap-1">
        <input
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          role="spinbutton"
          aria-label={label}
          aria-valuenow={value}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuetext={suffix ? `${value} ${suffix}` : String(value)}
          value={draft ?? String(value)}
          onChange={(e) => setDraft(e.target.value.replace(/[^\d]/g, ''))}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit((e.target as HTMLInputElement).value);
              (e.target as HTMLInputElement).blur();
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              onChange(clamp(value + step));
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              onChange(clamp(value - step));
            }
          }}
          className="tnum h-11 w-16 rounded-lg border border-transparent bg-transparent px-1 text-center text-lg font-semibold text-foreground hover:border-border focus:border-primary focus:bg-input focus:outline-none focus:ring-2 focus:ring-ring/30"
        />
        {suffix ? <span className="text-sm text-muted-foreground">{suffix}</span> : null}
      </div>

      <button
        type="button"
        className="btn-ghost h-12 w-12 shrink-0 !px-0"
        onClick={() => onChange(clamp(value + step))}
        disabled={value >= max}
        aria-label={`Increase ${label}`}
      >
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}

export function Callout({
  tone = 'info',
  children,
}: {
  tone?: 'info' | 'warning';
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'rounded-xl px-3.5 py-3 text-sm',
        tone === 'warning'
          ? 'bg-accent-soft text-accent-soft-foreground'
          : 'bg-primary-soft text-foreground',
      )}
    >
      {children}
    </div>
  );
}
