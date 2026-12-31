import { useId, type ComponentType, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * One line of the trip settings list.
 *
 * Collapsed, it states the value the plan is currently using, so nothing that
 * moves the leave-by time is ever hidden. Open, it shows the controls. The
 * body is unmounted while closed so hidden inputs stay out of the tab order.
 */
export function SettingRow({
  icon: Icon,
  title,
  summary,
  open,
  onToggle,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  summary: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="border-b border-border last:border-b-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className="flex min-h-[3.75rem] w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/50"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted">
          <Icon className="h-[18px] w-[18px] text-muted-foreground" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-foreground">{title}</span>
          <span className="block truncate text-sm text-muted-foreground">{summary}</span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            'h-5 w-5 shrink-0 text-muted-foreground transition-transform',
            open && 'rotate-180',
          )}
        />
      </button>
      {open ? (
        <div id={id} className="space-y-4 bg-muted/30 px-4 pb-5 pt-3">
          {children}
        </div>
      ) : null}
    </div>
  );
}
