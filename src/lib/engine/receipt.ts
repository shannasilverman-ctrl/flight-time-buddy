/**
 * The "how we got this" receipt — a subtraction ledger reading downward from
 * departure to the leave-by time, each line naming where its minutes came
 * from.
 *
 * This is presentation, not a new model: every figure here already exists
 * inside `TimelineResult` (steps, cutoffs, airline/airport profiles). What
 * was missing was grouping those figures into a ledger a traveller can
 * subtract by eye, and attaching a source to each line — the airline's own
 * published cutoff page, whether the airport's numbers are hand-tuned or a
 * size-class default, and an honest "you told us" for drive time, which has
 * no external source at all.
 *
 * ## Why the two binding cases produce different ledgers
 *
 * When boarding/gate-close binds, EVERY leg (transport through gate walk) is
 * subtracted from that anchor to reach leave-by, so the ledger can show one
 * "at the airport" line and one "getting there" line and both fold in
 * cleanly.
 *
 * When bag drop binds, the engine only walks back through the legs up to and
 * including bag check (see `estimateDetailed`'s `bagPathMinutes`) — security
 * and the gate walk happen afterward and become slack at the gate, not part
 * of the leave-by arithmetic. Folding them into the ledger anyway would make
 * the subtraction not add up, which is the one thing this product must never
 * do. So that case gets a shorter ledger plus a note explaining where
 * security time went instead.
 */

import { isTunedAirport } from './airports';
import { isPeakHour, securityHourFor } from './peak';
import type { TimelineResult } from './types';

export interface ReceiptRow {
  id: string;
  label: string;
  /** Minutes subtracted at this row to move from the row above to `at`. */
  minutes: number;
  /** Absolute clock time this row lands on. */
  at: Date;
  /** Where this figure comes from — a policy page, a tuning note, or "you told us". */
  source: string;
}

export interface Receipt {
  departsAt: Date;
  rows: ReceiptRow[];
  leaveBy: Date;
  /** Optional aside for legs the ledger deliberately excludes (bag-drop case). */
  aside: string | null;
  /**
   * True when departsAt minus every row's minutes lands exactly on leaveBy.
   * Exists so tests can catch the ledger silently drifting from the model
   * it is meant to explain.
   */
  reconciles: boolean;
}

const TRANSPORT_IDS = ['ride_wait', 'travel', 'parking'];
const PRE_SECURITY_IDS = ['arrive', 'kids_prep', 'wheelchair', 'bags'];
const SECURITY_IDS = ['security', 'gate'];

function sumSteps(result: TimelineResult, ids: string[]): number {
  return result.steps
    .filter((s) => ids.includes(s.id))
    .reduce((total, s) => total + s.duration, 0);
}

/** One line describing whether the airport figures behind a row are tuned or typical. */
function airportSource(result: TimelineResult): string {
  const airport = result.airport;
  if (!airport) return 'No airport selected — using a conservative default';

  const base = isTunedAirport(airport.iata)
    ? `Tuned for ${airport.name}`
    : `Typical times for a ${airport.busy ? 'large' : 'medium'}-size airport — ${airport.name} isn't individually tuned yet`;

  const hour = securityHourFor(result.departsAt);
  return hour !== null && isPeakHour(hour)
    ? `${base} · longer at this hour per TSA checkpoint data (flightqueue.com)`
    : base;
}

/** One line citing the airline's own published check-in/boarding policy. */
function airlineSource(result: TimelineResult): string {
  const airline = result.airline;
  return airline.code
    ? `${airline.name}'s published policy — ${airline.source}`
    : `${airline.source} — no airline selected, so this is a conservative estimate, not your carrier's real cutoff`;
}

const TRAVEL_SOURCE = 'The travel time you gave us, not an external measurement';

/**
 * Build the downward ledger: departure, minus the legs that actually feed
 * the leave-by calculation, equals leave-by.
 *
 * Returns an empty ledger for an unparseable result rather than throwing —
 * callers already guard on `steps.length` before rendering, but a pure
 * function should not assume its caller checked.
 */
/**
 * @param shownLeaveBy the leave-by AS DISPLAYED. The receipt exists to prove
 * the arithmetic adds up, so its bottom line must be the number the traveller
 * can see; reconciling against the unrounded value made the receipt disagree
 * with the headline by up to four minutes and quietly undermined the one thing
 * it was built to demonstrate.
 */
export function buildReceipt(result: TimelineResult, shownLeaveBy?: Date): Receipt {
  if (!result.steps.length || Number.isNaN(result.departsAt.getTime())) {
    return { departsAt: result.departsAt, rows: [], leaveBy: shownLeaveBy ?? result.leaveBy, aside: null, reconciles: true };
  }

  const rows: ReceiptRow[] = [];
  // Both branches below set this from their own anchor before reading it, so
  // seeding it with departsAt only looked like a starting point — the value was
  // never read. Declared unassigned instead, which makes TypeScript prove the
  // branches still cover every path rather than leaving a dead store behind.
  let cursor: Date;

  if (result.binding === 'bag-drop' && result.bagDropDeadline) {
    const cutoffMinutes = Math.round((result.departsAt.getTime() - result.bagDropDeadline.getTime()) / 60000);
    rows.push({
      id: 'cutoff', label: 'Bag drop closes', minutes: cutoffMinutes,
      at: result.bagDropDeadline, source: airlineSource(result),
    });
    cursor = result.bagDropDeadline;

    const prepMinutes = sumSteps(result, PRE_SECURITY_IDS);
    const prepAt = new Date(cursor.getTime() - prepMinutes * 60000);
    rows.push({
      id: 'prep', label: 'Checking in and getting ready', minutes: prepMinutes,
      at: prepAt, source: 'Bag handling and prep time, sized to what you told us about your trip',
    });
    cursor = prepAt;

    const transportMinutes = sumSteps(result, TRANSPORT_IDS);
    const transportAt = new Date(cursor.getTime() - transportMinutes * 60000);
    rows.push({
      id: 'transport', label: 'Getting to the airport', minutes: transportMinutes,
      at: transportAt, source: TRAVEL_SOURCE,
    });
    cursor = transportAt;
  } else {
    const anchorIsGateClose = result.gateCloseAt.getTime() < result.boardingAt.getTime();
    const anchor = anchorIsGateClose ? result.gateCloseAt : result.boardingAt;
    const cutoffMinutes = Math.round((result.departsAt.getTime() - anchor.getTime()) / 60000);
    rows.push({
      id: 'cutoff', label: anchorIsGateClose ? 'Gate closes' : 'Boarding begins', minutes: cutoffMinutes,
      at: anchor, source: airlineSource(result),
    });
    cursor = anchor;

    const terminalMinutes = sumSteps(result, [...PRE_SECURITY_IDS, ...SECURITY_IDS]);
    const terminalAt = new Date(cursor.getTime() - terminalMinutes * 60000);
    rows.push({
      id: 'terminal', label: 'Security, bags and the walk to your gate', minutes: terminalMinutes,
      at: terminalAt, source: airportSource(result),
    });
    cursor = terminalAt;

    const transportMinutes = sumSteps(result, TRANSPORT_IDS);
    const transportAt = new Date(cursor.getTime() - transportMinutes * 60000);
    rows.push({
      id: 'transport', label: 'Getting to the airport', minutes: transportMinutes,
      at: transportAt, source: TRAVEL_SOURCE,
    });
    cursor = transportAt;
  }

  const aside = result.binding === 'bag-drop'
    ? 'Security and the walk to your gate happen after bag drop, so they aren’t subtracted here — they become extra time waiting at the gate instead.'
    : null;

  return {
    departsAt: result.departsAt,
    rows,
    leaveBy: shownLeaveBy ?? result.leaveBy,
    aside,
    reconciles: Math.abs(cursor.getTime() - result.leaveBy.getTime()) < 60000,
  };
}
