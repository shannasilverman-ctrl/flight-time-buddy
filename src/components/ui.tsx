import { useId, type ReactNode } from 'react';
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
  return (
    <div className={cn('seg', className)} role="radiogroup" aria-label={label}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={value === opt.value}
          data-active={value === opt.value}
          className="seg-item"
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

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
    <div className="flex items-start justify-between gap-4 py-1.5">
      <div className="min-w-0">
        <label htmlFor={id} className="block text-sm font-medium text-foreground">
          {label}
        </label>
        {description ? (
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
        ) : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors',
          checked ? 'bg-primary' : 'bg-muted',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 h-5 w-5 rounded-full bg-surface transition-transform',
            checked ? 'translate-x-[1.375rem]' : 'translate-x-0.5',
          )}
          style={{ boxShadow: '0 1px 3px hsl(0 0% 0% / 0.3)' }}
        />
      </button>
    </div>
  );
}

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
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        className="btn-ghost h-11 w-11 shrink-0 !px-0"
        onClick={() => onChange(clamp(value - step))}
        disabled={value <= min}
        aria-label={`Decrease ${label}`}
      >
        <Minus className="h-4 w-4" />
      </button>
      <div className="flex-1 text-center">
        <span className="tnum text-lg font-semibold text-foreground">{value}</span>
        {suffix ? (
          <span className="ml-1 text-sm text-muted-foreground">{suffix}</span>
        ) : null}
      </div>
      <button
        type="button"
        className="btn-ghost h-11 w-11 shrink-0 !px-0"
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
          ? 'bg-accent-soft text-accent-foreground'
          : 'bg-primary-soft text-foreground',
      )}
    >
      {children}
    </div>
  );
}
