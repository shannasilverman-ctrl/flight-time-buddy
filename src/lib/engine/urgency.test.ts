import { describe, it, expect } from 'vitest';
import { urgencyFor, urgencyCopy } from './urgency';
import { estimateQuick } from './estimate';

const plan = (hasCheckedBags = false) =>
  estimateQuick({
    departureDate: '2026-08-14', departureTime: '14:30',
    bufferLevel: 3, originAirportIata: 'SEA', hasCheckedBags,
  });

const at = (h: number, m: number) => new Date(2026, 7, 14, h, m, 0, 0);

describe('urgencyFor', () => {
  it('is calm well before the leave-by', () => {
    expect(urgencyFor(plan(), at(6, 0)).kind).toBe('ahead');
  });

  it('says leave now once the leave-by has passed', () => {
    const r = plan();
    const justAfter = new Date(r.leaveBy.getTime() + 60000);
    expect(urgencyFor(r, justAfter).kind).toBe('leave-now');
  });

  it('does NOT say leave now once the gate has closed', () => {
    // The defect this exists to fix: a traveller whose gate shut 20 minutes
    // ago was told to leave immediately, sending them across town for a
    // flight that had already gone.
    const r = plan();
    const afterGate = new Date(r.gateCloseAt.getTime() + 20 * 60000);
    expect(urgencyFor(r, afterGate).kind).toBe('gate-closed');
  });

  it('treats a closed bag drop as recoverable, not terminal', () => {
    // The counter shuts long before the gate. Someone who can carry on or
    // abandon their bag may still fly, and that is their call with the
    // airline — not ours to foreclose.
    const r = plan(true);
    expect(r.bagDropDeadline).not.toBeNull();
    const afterBags = new Date(r.bagDropDeadline!.getTime() + 60000);
    const u = urgencyFor(r, afterBags);
    expect(u.kind).toBe('bag-drop-closed');
    expect(urgencyCopy(u)!.detail).toMatch(/carry-on/i);
  });

  it('escalates to gate-closed even when bags also closed', () => {
    const r = plan(true);
    expect(urgencyFor(r, new Date(r.gateCloseAt.getTime() + 1)).kind).toBe('gate-closed');
  });

  it('never tells someone to travel for a flight that has gone', () => {
    const r = plan();
    const copy = urgencyCopy(urgencyFor(r, new Date(r.gateCloseAt.getTime() + 6e5)))!;
    expect(copy.title).toMatch(/gone/i);
    expect(copy.detail).toMatch(/will not change|contact your airline/i);
  });

  it('survives an invalid plan without asserting an emergency', () => {
    const empty = estimateQuick({ departureDate: '', departureTime: '', bufferLevel: 3 });
    expect(['ahead', 'leave-now']).toContain(urgencyFor(empty, at(9, 0)).kind);
  });
});
