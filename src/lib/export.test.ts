/**
 * Tests for the export surfaces: calendar files, share text, and the pure
 * parts of trip storage.
 */

import { describe, it, expect } from 'vitest';
import { buildIcs, formatClock } from './ics';
import { buildShareText } from './share';
import { partitionTrips, type SavedTrip } from './storage';
import { estimateQuick, estimateDetailed, makeDefaultDetailedInput } from './engine';
import { displayLeaveBy, quantileMakeCount, riskProfile, QUANTILE_DOT_COUNT } from './engine/risk';

const sample = () =>
  estimateQuick({
    departureDate: '2026-08-14',
    departureTime: '14:30',
    bufferLevel: 3,
    originAirportIata: 'SEA',
  });

describe('buildIcs', () => {
  const NOW = new Date(Date.UTC(2026, 6, 26, 12, 0, 0));

  it('emits a well-formed VCALENDAR with CRLF line endings', () => {
    const ics = buildIcs(sample(), { now: NOW });
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR')).toBe(true);
    expect(ics).toContain('VERSION:2.0');
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('END:VEVENT');
    // Every line break must be CRLF, never a bare LF.
    expect(/(?<!\r)\n/.test(ics)).toBe(false);
  });

  it('starts the event at leave-by and ends at departure', () => {
    const result = sample();
    const ics = buildIcs(result, { now: NOW });
    /*
     * ABSOLUTE instants now, not floating local time.
     *
     * Floating means "this wall clock, wherever the calendar is", which was
     * fine while every time in the app was device-local — the two always
     * agreed. Once departures became airport-local they stopped agreeing: a
     * JFK flight planned from Los Angeles produced a leave-by instant that a
     * floating stamp rendered as 3:50 AM Pacific, firing the reminder three
     * hours early. A UTC instant renders correctly in whatever zone the phone
     * is in when it fires.
     *
     * SEA, buffer 3, 2:30 PM departure at the airport's clock; leave-by 12:25
     * SEA-local. Asserted as the instant, derived rather than hardcoded so the
     * test states the RULE and not a timezone-dependent literal.
     */
    const stamp = (d: Date) =>
      d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    expect(ics).toContain(`DTSTART:${stamp(displayLeaveBy(result).at)}`);
    expect(ics).toContain(`DTEND:${stamp(result.departsAt)}`);
    expect(ics).toMatch(/DTSTART:\d{8}T\d{6}Z/);
  });

  it('includes a 15-minute heads-up alarm', () => {
    const ics = buildIcs(sample(), { now: NOW });
    expect(ics).toContain('BEGIN:VALARM');
    expect(ics).toContain('TRIGGER:-PT15M');
    expect(ics).toContain('END:VALARM');
  });

  it('carries the airport as the location', () => {
    const ics = buildIcs(sample(), { now: NOW });
    expect(ics).toContain('LOCATION:Seattle–Tacoma Intl');
  });

  it('omits LOCATION when no airport was chosen', () => {
    const noAirport = estimateQuick({
      departureDate: '2026-08-14',
      departureTime: '14:30',
      bufferLevel: 3,
    });
    expect(buildIcs(noAirport, { now: NOW })).not.toContain('LOCATION:');
  });

  it('escapes commas, semicolons, and newlines in text fields', () => {
    const ics = buildIcs(sample(), { now: NOW, flightNumber: 'AA100' });
    const desc = ics.split('\r\n').find((l) => l.startsWith('DESCRIPTION:'))!;
    // The agenda contains newlines; they must be escaped, not literal.
    expect(desc).toContain('\\n');
    // Unescaped separators would corrupt the property.
    expect(/(?<!\\),/.test(desc.slice('DESCRIPTION:'.length))).toBe(false);
  });

  it('folds long lines to 75 octets', () => {
    const ics = buildIcs(sample(), { now: NOW, flightNumber: 'AA100' });
    for (const line of ics.split('\r\n')) {
      expect(line.length).toBeLessThanOrEqual(75);
    }
  });

  it('produces a stable UID for the same departure', () => {
    const a = buildIcs(sample(), { now: NOW });
    const b = buildIcs(sample(), { now: NOW });
    const uid = (s: string) => s.split('\r\n').find((l) => l.startsWith('UID:'));
    expect(uid(a)).toBe(uid(b));
  });

  it('emits two events: leaving, and the flight itself', () => {
    const ics = buildIcs(sample(), { now: NOW, flightNumber: 'AS1' });
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics.match(/END:VEVENT/g)).toHaveLength(2);
    expect(ics).toContain('SUMMARY:AS1 departs');
    // Distinct UIDs, or clients treat the second as an update to the first.
    const uids = ics.split('\r\n').filter((l) => l.startsWith('UID:'));
    expect(new Set(uids).size).toBe(2);
  });

  it('attaches escalating alarms to the leave event', () => {
    const ics = buildIcs(sample(), { now: NOW });
    expect(ics).toContain('TRIGGER:-PT2H');
    expect(ics).toContain('TRIGGER:-PT15M');
    expect(ics).toContain('TRIGGER:PT0S');
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(3);
  });

  it('places VALARM blocks after the event properties', () => {
    // New Outlook enforces RFC 5545 ordering strictly and rejects the entire
    // file when an alarm precedes DTSTART/SUMMARY.
    const lines = buildIcs(sample(), { now: NOW }).split('\r\n');
    const firstAlarm = lines.findIndex((l) => l === 'BEGIN:VALARM');
    const summary = lines.findIndex((l) => l.startsWith('SUMMARY:'));
    const dtstart = lines.findIndex((l) => l.startsWith('DTSTART:'));
    expect(firstAlarm).toBeGreaterThan(summary);
    expect(firstAlarm).toBeGreaterThan(dtstart);
  });

  it('gives every alarm the fields clients require', () => {
    const lines = buildIcs(sample(), { now: NOW }).split('\r\n');
    for (let i = 0; i < lines.length; i++) {
      if (lines[i] !== 'BEGIN:VALARM') continue;
      const block = lines.slice(i, lines.indexOf('END:VALARM', i) + 1);
      expect(block.some((l) => l.startsWith('ACTION:'))).toBe(true);
      expect(block.some((l) => l.startsWith('TRIGGER:'))).toBe(true);
      expect(block.some((l) => l.startsWith('DESCRIPTION:'))).toBe(true);
    }
  });

  it('carries the hard deadlines into the flight event', () => {
    const ics = buildIcs(sample(), { now: NOW });
    expect(ics).toMatch(/Gate closes at/);
  });
});

describe('buildShareText', () => {
  it('leads with "Leaving ... at <time>", before the departure line', () => {
    const result = sample();
    const text = buildShareText(result);
    expect(text.startsWith(`Leaving for SEA at ${formatClock(displayLeaveBy(result).at)}`)).toBe(true);
    // The departure entry is the timestamped line, not a header.
    expect(text.indexOf('Leaving')).toBeLessThan(text.indexOf('2:30 PM  Departure'));
  });

  it('omits the airport clause when no airport was chosen', () => {
    const noAirport = estimateQuick({
      departureDate: '2026-08-14',
      departureTime: '14:30',
      bufferLevel: 3,
    });
    const text = buildShareText(noAirport);
    expect(text.startsWith(`Leaving at ${formatClock(displayLeaveBy(noAirport).at)}`)).toBe(true);
    expect(text).not.toContain(' for ');
  });

  it('leads with a dot row on the same 20-dot scale as the in-app quantile plot', () => {
    const result = sample();
    const text = buildShareText(result);
    const makeCount = quantileMakeCount(riskProfile(result).recommended.risk);
    const expectedRow = '●'.repeat(makeCount) + '○'.repeat(QUANTILE_DOT_COUNT - makeCount);
    expect(text).toContain(expectedRow);
    expect(text).toContain(`${makeCount}/${QUANTILE_DOT_COUNT} odds of making it`);
  });

  it('prices the odds for an overridden risk, not the un-nudged recommendation', () => {
    const result = sample();
    // A risk far worse than the plan's own — as if this is a plan nudged
    // much later than the recommendation — must change the dot count.
    const text = buildShareText(result, undefined, 0.45);
    expect(text).toContain(`${quantileMakeCount(0.45)}/${QUANTILE_DOT_COUNT} odds of making it`);
    expect(text).not.toContain(
      `${quantileMakeCount(riskProfile(result).recommended.risk)}/${QUANTILE_DOT_COUNT} odds of making it`,
    );
  });

  it('lists every step and the departure', () => {
    const result = sample();
    const text = buildShareText(result, 'AA100');
    for (const step of result.steps) {
      expect(text).toContain(step.label);
    }
    expect(text).toContain('Flight AA100');
    expect(text).toContain('Departure');
  });

  it('works for a detailed plan with optional steps present', () => {
    const base = makeDefaultDetailedInput();
    const result = estimateDetailed({
      ...base,
      flightInfo: {
        ...base.flightInfo,
        departureDate: '2026-08-14',
        departureTime: '14:30',
        originAirportIata: 'ORD',
      },
      transportInfo: { method: 'driving', estimatedTravelTime: 45, needsParking: true },
      tripDetails: {
        ...base.tripDetails,
        bagType: 'checked',
        travelingWithKids: true,
        numberOfKids: 2,
      },
    });
    const text = buildShareText(result, 'UA22');
    expect(text).toContain('Check bags');
    expect(text).toContain('Park & shuttle');
    expect(text).toContain('Kids prep time');
  });
});

describe('formatClock', () => {
  it('renders 12-hour times without a leading zero', () => {
    expect(formatClock(new Date(2026, 7, 14, 9, 5))).toBe('9:05 AM');
    expect(formatClock(new Date(2026, 7, 14, 14, 30))).toBe('2:30 PM');
    expect(formatClock(new Date(2026, 7, 14, 0, 0))).toBe('12:00 AM');
    expect(formatClock(new Date(2026, 7, 14, 12, 0))).toBe('12:00 PM');
  });
});

describe('partitionTrips', () => {
  const trip = (id: string, departsAt: string): SavedTrip => ({
    id,
    title: id,
    mode: 'quick',
    departsAt,
    leaveBy: departsAt,
    flightNumber: null,
    originAirportIata: null,
    createdAt: departsAt,
    input: { departureDate: '2026-08-14', departureTime: '14:30', bufferLevel: 3 },
    nudgeMinutes: 0,
  });

  it('splits on the reference time, not the wall clock', () => {
    const now = new Date('2026-08-14T12:00:00Z');
    const { upcoming, past } = partitionTrips(
      [
        trip('old', '2026-08-01T12:00:00Z'),
        trip('future', '2026-09-01T12:00:00Z'),
        trip('now', '2026-08-14T12:00:00Z'),
      ],
      now,
    );
    expect(upcoming.map((t) => t.id)).toEqual(['future', 'now']);
    expect(past.map((t) => t.id)).toEqual(['old']);
  });

  it('treats a departure exactly at now as upcoming', () => {
    const now = new Date('2026-08-14T12:00:00Z');
    const { upcoming } = partitionTrips([trip('edge', '2026-08-14T12:00:00Z')], now);
    expect(upcoming).toHaveLength(1);
  });

  it('returns empty lists for no trips', () => {
    const { upcoming, past } = partitionTrips([], new Date());
    expect(upcoming).toEqual([]);
    expect(past).toEqual([]);
  });
});
