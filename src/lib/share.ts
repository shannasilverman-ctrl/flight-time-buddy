import type { TimelineResult } from './engine';
import { displayLeaveBy } from './engine/risk';
import { formatClock } from './ics';

export function buildShareText(result: TimelineResult, flightNumber?: string): string {
  const date = result.departsAt.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  const header = flightNumber
    ? `Flight ${flightNumber} — ${date}`
    : `Departure plan — ${date}`;

  const body = result.steps.map((s) => `${formatClock(s.at)}  ${s.label}`).join('\n');

  return (
    `${header}\n\n` +
    `Leave by ${formatClock(displayLeaveBy(result).at)}\n\n` +
    `${body}\n` +
    `${formatClock(result.departsAt)}  Departure\n\n` +
    `via Flight Time Buddy`
  );
}

export type ShareOutcome = 'shared' | 'copied' | 'failed';

export async function shareTimeline(
  result: TimelineResult,
  flightNumber?: string,
): Promise<ShareOutcome> {
  const text = buildShareText(result, flightNumber);

  if (typeof navigator !== 'undefined' && navigator.share) {
    try {
      await navigator.share({ title: 'My departure plan', text });
      return 'shared';
    } catch (err) {
      // A deliberate cancel is not a failure worth falling back on.
      if (err instanceof DOMException && err.name === 'AbortError') return 'failed';
    }
  }

  return (await copyText(text)) ? 'copied' : 'failed';
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
