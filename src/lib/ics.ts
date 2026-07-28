/**
 * Calendar export.
 *
 * The prototype's "Calendar" button only raised a toast telling the traveller
 * what to add by hand. This writes a real RFC 5545 file with an alarm, so the
 * leave-by time lands in whatever calendar they actually use.
 */

import type { TimelineResult } from './engine';
import { displayLeaveBy } from './engine/risk';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}


function utcStamp(d: Date): string {
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

/** Escape per RFC 5545 §3.3.11. */
function esc(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** Fold long lines to 75 octets per RFC 5545 §3.1. */
function fold(line: string): string {
  if (line.length <= 75) return line;
  const parts: string[] = [];
  let rest = line;
  parts.push(rest.slice(0, 75));
  rest = rest.slice(75);
  while (rest.length > 74) {
    parts.push(' ' + rest.slice(0, 74));
    rest = rest.slice(74);
  }
  if (rest.length) parts.push(' ' + rest);
  return parts.join('\r\n');
}

/**
 * One display alarm.
 *
 * Every VALARM needs ACTION, TRIGGER and DESCRIPTION — Outlook ignores alarms
 * missing a TRIGGER, and some clients ignore those missing a DESCRIPTION.
 * DURATION/REPEAT are deliberately omitted since Outlook ignores them anyway.
 */
function alarm(trigger: string, description: string): string[] {
  return [
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `TRIGGER:${trigger}`,
    `DESCRIPTION:${esc(description)}`,
    'END:VALARM',
  ];
}

export interface IcsOptions {
  flightNumber?: string;
  airportName?: string;
  /** Stable id so re-exporting updates rather than duplicates. */
  uid?: string;
  /** Injected for deterministic tests. */
  now?: Date;
}

export function buildIcs(result: TimelineResult, options: IcsOptions = {}): string {
  const { flightNumber, airportName, uid, now = new Date() } = options;

  const where = airportName ?? result.airport?.name ?? 'the airport';
  const title = flightNumber
    ? `Leave for ${result.airport?.iata ?? 'the airport'} — flight ${flightNumber}`
    : `Leave for ${result.airport?.iata ?? 'the airport'}`;

  const agenda = result.steps
    .map((s) => `${formatClock(s.at)} — ${s.label}`)
    .join('\n');

  const description =
    `Your departure plan for ${where}.\n\n${agenda}\n` +
    `${formatClock(result.departsAt)} — Departure\n\n` +
    `Planned with Flight Time Buddy.`;

  const baseUid = uid ?? `ftb-${result.departsAt.getTime()}`;

  /**
   * Two events, not one.
   *
   * Belt and braces: iOS sometimes layers its own default alert on top of an
   * imported VALARM, and Google Calendar silently drops alarms entirely when
   * the file is imported into a non-default calendar. If the alarms get
   * stripped, a visible event at the right moment still does the job.
   */
  const lines: (string | null)[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Flight Time Buddy//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',

    // --- Event 1: leave for the airport ---
    'BEGIN:VEVENT',
    `UID:${baseUid}-leave@flighttimebuddy`,
    'SEQUENCE:0',
    `DTSTAMP:${utcStamp(now)}`,
    `DTSTART:${utcStamp(displayLeaveBy(result).at)}`,
    `DTEND:${utcStamp(result.departsAt)}`,
    `SUMMARY:${esc(title)}`,
    `DESCRIPTION:${esc(description)}`,
    result.airport ? `LOCATION:${esc(result.airport.name)}` : null,
    // VALARMs must follow the event properties — new Outlook enforces RFC 5545
    // strictly and rejects the whole file if they come first.
    ...alarm('-PT2H', 'Start getting ready to leave for the airport'),
    ...alarm('-PT15M', 'Leave for the airport in 15 minutes'),
    ...alarm('PT0S', 'Leave for the airport now'),
    'END:VEVENT',

    // --- Event 2: the flight itself ---
    'BEGIN:VEVENT',
    `UID:${baseUid}-departure@flighttimebuddy`,
    'SEQUENCE:0',
    `DTSTAMP:${utcStamp(now)}`,
    `DTSTART:${utcStamp(result.departsAt)}`,
    `DTEND:${utcStamp(new Date(result.departsAt.getTime() + 60 * 60000))}`,
    `SUMMARY:${esc(flightNumber ? `${flightNumber} departs` : 'Flight departs')}`,
    `DESCRIPTION:${esc(
      `Gate closes at ${formatClock(result.gateCloseAt)}.` +
        (result.bagDropDeadline
          ? ` Checked bags must be accepted by ${formatClock(result.bagDropDeadline)}.`
          : ''),
    )}`,
    result.airport ? `LOCATION:${esc(result.airport.name)}` : null,
    'END:VEVENT',

    'END:VCALENDAR',
  ];

  return lines.filter((l): l is string => l !== null).map(fold).join('\r\n');
}

/**
 * A clock time, optionally read in a specific zone.
 *
 * Every displayed time in this app is a moment AT THE AIRPORT — when to leave,
 * when bags close, when the gate shuts. Rendering them on the device's clock
 * was correct only while the traveller was already in the airport's zone, and
 * silently wrong the moment they planned ahead from somewhere else.
 */
export function formatClock(d: Date, timeZone?: string): string {
  return d
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone })
    .replace(/\u202f/g, ' ');
}

export function downloadIcs(result: TimelineResult, options: IcsOptions = {}): void {
  const ics = buildIcs(result, options);
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `flight-time-buddy-${options.flightNumber || result.airport?.iata || 'trip'}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
