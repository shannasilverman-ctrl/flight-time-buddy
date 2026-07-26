/**
 * Calendar export.
 *
 * The prototype's "Calendar" button only raised a toast telling the traveller
 * what to add by hand. This writes a real RFC 5545 file with an alarm, so the
 * leave-by time lands in whatever calendar they actually use.
 */

import type { TimelineResult } from './engine';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Local-time stamp (no Z suffix) paired with a floating-time VEVENT. */
function localStamp(d: Date): string {
  return (
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}` +
    `T${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  );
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

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Flight Time Buddy//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid ?? `ftb-${result.departsAt.getTime()}@flighttimebuddy`}`,
    `DTSTAMP:${utcStamp(now)}`,
    `DTSTART:${localStamp(result.leaveBy)}`,
    `DTEND:${localStamp(result.departsAt)}`,
    `SUMMARY:${esc(title)}`,
    `DESCRIPTION:${esc(description)}`,
    result.airport ? `LOCATION:${esc(result.airport.name)}` : null,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'TRIGGER:-PT15M',
    `DESCRIPTION:${esc('Time to head out')}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter((l): l is string => l !== null);

  return lines.map(fold).join('\r\n');
}

export function formatClock(d: Date): string {
  return d
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    .replace(/ /g, ' ');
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
