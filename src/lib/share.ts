import type { TimelineResult } from './engine';
import { displayLeaveBy, quantileMakeCount, riskProfile, QUANTILE_DOT_COUNT } from './engine/risk';
import { formatClock } from './ics';

/**
 * ●/○ dot row, same 20-dot scale as the in-app quantile dotplot
 * (`QUANTILE_DOT_COUNT` in risk.ts) — a screenshot of the app and a shared
 * text message must never disagree about the odds.
 */
function dotRow(makeCount: number): string {
  return '●'.repeat(makeCount) + '○'.repeat(QUANTILE_DOT_COUNT - makeCount);
}

/**
 * Share text as a coordination artefact, not a copy of the traveller's own
 * itinerary.
 *
 * "Meet me, I'm leaving at 8:15" is what makes someone forward this message —
 * they're not the traveller, they're whoever the traveller is telling. That
 * person needs the leave time, which airport, and how solid that time is;
 * they do not need the bag-drop/security/drive breakdown the traveller
 * already has on their own screen. So the leave time + airport + odds lead
 * the message, and the full step list moves to an optional tail instead of
 * being the whole thing.
 *
 * `risk` lets the caller pass the odds for the EXACT time being shared —
 * TimelineView shares a nudged, rounded leave-by, and its risk differs from
 * `riskProfile(result).recommended`, which prices the un-nudged answer.
 * Omitting it (as the .ics/no-nudge callers do) falls back to that
 * recommended risk, which is correct exactly when there is no nudge.
 */
export function buildShareText(
  result: TimelineResult,
  flightNumber?: string,
  risk?: number,
): string {
  const leaveAt = displayLeaveBy(result).at;
  const makeCount = quantileMakeCount(risk ?? riskProfile(result).recommended.risk);

  const dest = result.airport ? ` for ${result.airport.iata}` : '';
  const flight = flightNumber ? ` — Flight ${flightNumber}` : '';
  const headline = `Leaving${dest} at ${formatClock(leaveAt)}${flight}`;

  const date = result.departsAt.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  const body = result.steps.map((s) => `${formatClock(s.at, result.timeZone)}  ${s.label}`).join('\n');

  return (
    `${headline}\n` +
    `${dotRow(makeCount)}  ${makeCount}/${QUANTILE_DOT_COUNT} odds of making it\n\n` +
    `${date} · Departs ${formatClock(result.departsAt, result.timeZone)}\n\n` +
    `${body}\n` +
    `${formatClock(result.departsAt, result.timeZone)}  Departure\n\n` +
    `via Flight Time Buddy`
  );
}

export type ShareOutcome = 'shared' | 'copied' | 'failed';

export async function shareTimeline(
  result: TimelineResult,
  flightNumber?: string,
  risk?: number,
): Promise<ShareOutcome> {
  const text = buildShareText(result, flightNumber, risk);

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
