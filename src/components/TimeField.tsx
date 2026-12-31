import { useState } from 'react';
import { cn } from '@/lib/cn';

type Meridiem = 'AM' | 'PM';
interface Parts {
  hour: string;
  minute: string;
  meridiem: Meridiem | '';
}

const HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));
const EMPTY: Parts = { hour: '', minute: '00', meridiem: '' };

function partsFrom(value: string): Parts | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const h = Number(m[1]);
  return {
    hour: String(h % 12 === 0 ? 12 : h % 12),
    minute: m[2],
    meridiem: h >= 12 ? 'PM' : 'AM',
  };
}

function toValue(p: Parts): string {
  if (!p.hour || !p.meridiem) return '';
  const h = (Number(p.hour) % 12) + (p.meridiem === 'PM' ? 12 : 0);
  return `${String(h).padStart(2, '0')}:${p.minute}`;
}

/**
 * Departure time as hour, minute and AM/PM.
 *
 * Not a native <input type="time">, on purpose. That control is drawn and
 * committed differently by every engine: in desktop Safari a traveller typed
 * a full time, saw it in the box, and the page never received a value, so no
 * plan appeared. Plain selects and two buttons report every change at once,
 * everywhere, and AM or PM is always an explicit choice rather than a guess.
 *
 * `value` is HH:mm (24-hour) or '' while incomplete.
 */
export function TimeField({
  value,
  onChange,
  id,
}: {
  value: string;
  onChange: (value: string) => void;
  /** Applied to the hour select, so a <label htmlFor> can point at it. */
  id: string;
}) {
  // Only holds a half-finished entry. A complete time always lives in `value`.
  const [partial, setPartial] = useState<Parts>(EMPTY);
  const parts = partsFrom(value) ?? partial;

  const set = (patch: Partial<Parts>) => {
    const next = { ...parts, ...patch };
    const nextValue = toValue(next);
    setPartial(nextValue ? EMPTY : next);
    if (nextValue !== value) onChange(nextValue);
  };

  return (
    <div className="flex items-stretch gap-2">
      <select
        id={id}
        aria-label="Departure hour"
        className="field tnum min-w-0 flex-1"
        value={parts.hour}
        onChange={(e) => set({ hour: e.target.value })}
      >
        <option value="">Hour</option>
        {HOURS.map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
      <span aria-hidden="true" className="self-center text-lg font-bold text-muted-foreground">
        :
      </span>
      <select
        id={`${id}-minute`}
        aria-label="Departure minute"
        className="field tnum min-w-0 flex-1"
        value={parts.minute}
        onChange={(e) => set({ minute: e.target.value })}
      >
        {MINUTES.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
      <div role="group" aria-label="AM or PM" className="flex shrink-0 gap-1">
        {(['AM', 'PM'] as const).map((ap) => (
          <button
            key={ap}
            type="button"
            aria-pressed={parts.meridiem === ap}
            onClick={() => set({ meridiem: ap })}
            className={cn(
              'min-h-12 w-12 rounded-xl border text-sm font-semibold transition-colors',
              parts.meridiem === ap
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-muted text-foreground hover:border-primary/40',
            )}
          >
            {ap}
          </button>
        ))}
      </div>
    </div>
  );
}
