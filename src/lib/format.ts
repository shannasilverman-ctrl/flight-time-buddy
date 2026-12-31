/** "1h 5m", "2h", "45m". */
export function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

/** "Friday, January 15", on the airport's clock when its zone is known. */
export function formatDay(d: Date, timeZone?: string): string {
  return d.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    ...(timeZone ? { timeZone } : {}),
  });
}

/** YYYY-MM-DD in a zone, for comparing calendar days without the clock. */
export function dayKey(d: Date, timeZone?: string): string {
  return d.toLocaleDateString('en-CA', timeZone ? { timeZone } : {});
}
