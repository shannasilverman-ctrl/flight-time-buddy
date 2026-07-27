import { describe, it, expect } from 'vitest';
import {
  riskProfile, describeRisk, displayLeaveBy, spreadMinutes, quantileMakeCount,
  QUANTILE_DOT_COUNT, applyNudge, clampNudgeMinutes, maxLaterNudgeMinutes, nudgeRisk,
  NUDGE_CAP_MIN,
} from './risk';
import { estimateQuick, estimateDetailed } from './estimate';
import { makeDefaultDetailedInput } from './defaults';

const sample = (iata = 'SEA') =>
  estimateQuick({
    departureDate: '2026-08-14',
    departureTime: '14:30',
    bufferLevel: 3,
    originAirportIata: iata,
  });

describe('riskProfile', () => {
  it('orders the options from tight to relaxed', () => {
    const r = riskProfile(sample());
    expect(r.tighter.leaveBy.getTime()).toBeGreaterThan(r.recommended.leaveBy.getTime());
    expect(r.recommended.leaveBy.getTime()).toBeGreaterThan(r.safer.leaveBy.getTime());
  });

  it('lowers risk monotonically as you leave earlier', () => {
    const r = riskProfile(sample());
    expect(r.tighter.risk).toBeGreaterThan(r.recommended.risk);
    expect(r.recommended.risk).toBeGreaterThan(r.safer.risk);
  });

  it('keeps every probability inside a sane band', () => {
    for (const iata of ['SEA', 'ATL', 'PDX', 'LAX', '']) {
      const r = riskProfile(sample(iata));
      for (const o of [r.tighter, r.recommended, r.safer]) {
        expect(o.risk, `${iata}/${o.label}`).toBeGreaterThan(0);
        expect(o.risk, `${iata}/${o.label}`).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it('treats busy hubs as less predictable than quiet ones', () => {
    // Same slack, more variance at a busy hub → higher residual risk.
    const busy = riskProfile(sample('ATL'));
    const quiet = riskProfile(sample('SLC'));
    expect(busy.recommended.risk).toBeGreaterThan(quiet.recommended.risk);
  });

  it('distinguishes leaving later from the recommendation', () => {
    // A model whose options all read identically tells the traveller nothing.
    // That was the defect in the first cut of this feature.
    for (const iata of ['SEA', 'ATL', 'SFO', 'PDX', 'SLC']) {
      const r = riskProfile(sample(iata));
      expect(
        describeRisk(r.tighter.risk),
        `${iata} tighter vs recommended`,
      ).not.toBe(describeRisk(r.recommended.risk));
    }
  });

  it('lets the safer option converge with the recommendation at calm airports', () => {
    // At a quiet airport the recommended plan may already sit at the floor,
    // and leaving even earlier buys nothing real. Converging there is correct
    // — inventing a difference would not be.
    const calm = riskProfile(sample('PDX'));
    expect(calm.safer.risk).toBeLessThanOrEqual(calm.recommended.risk);

    // A busy hub should still show a real gap.
    const busy = riskProfile(sample('SEA'));
    expect(busy.safer.risk).toBeLessThan(busy.recommended.risk);
  });

  it('keeps the recommended option genuinely low risk', () => {
    // If our own recommendation reads as dangerous, the framing is broken.
    for (const iata of ['SEA', 'ATL', 'SFO', 'PDX', 'SLC']) {
      const r = riskProfile(sample(iata));
      expect(r.recommended.risk, iata).toBeLessThan(0.12);
      expect(r.safer.risk, iata).toBeLessThan(0.05);
    }
  });

  it('credits the headroom between boarding and gate close', () => {
    // Southwest closes its gate 10 min out, Frontier 20 — more headroom for
    // the same plan means lower risk.
    const base = makeDefaultDetailedInput();
    const mk = (flightNumber: string) =>
      riskProfile(estimateDetailed({
        ...base,
        flightInfo: {
          ...base.flightInfo, flightNumber,
          departureDate: '2026-08-14', departureTime: '14:30', originAirportIata: 'SFO',
        },
      })).recommended.risk;
    expect(mk('F9100')).toBeLessThan(mk('WN100'));
  });

  it('makes the computed plan itself the recommendation', () => {
    const plan = sample();
    const r = riskProfile(plan);
    expect(r.recommended.leaveBy.getTime()).toBe(plan.leaveBy.getTime());
    // The alternatives sit either side of it, not on top of it.
    expect(r.tighter.leaveBy.getTime()).toBeGreaterThan(plan.leaveBy.getTime());
    expect(r.safer.leaveBy.getTime()).toBeLessThan(plan.leaveBy.getTime());
  });

  it('makes how you travel change the answer', () => {
    // This control used to be decorative: it changed a step's label and
    // nothing else, so "rideshare" and "my own car" produced byte-identical
    // plans. The difference between modes is mostly SPREAD, not average — a
    // rideshare is not slower, it is less predictable — so assert on risk,
    // which is where spread shows up.
    const base = makeDefaultDetailedInput();
    const mk = (method: 'driving' | 'uber' | 'public' | 'dropoff') =>
      riskProfile(estimateDetailed({
        ...base,
        flightInfo: {
          ...base.flightInfo,
          departureDate: '2026-08-14', departureTime: '14:30', originAirportIata: 'SEA',
        },
        transportInfo: { ...base.transportInfo, method },
      })).recommended.risk;

    // Your own car is the most predictable way to reach an airport.
    expect(mk('driving')).toBeLessThan(mk('uber'));
    // A friend collecting you has no dispatch and no ETA.
    expect(mk('uber')).toBeLessThan(mk('dropoff'));
    // Transit fails discretely — miss it and you lose a whole headway.
    expect(mk('dropoff')).toBeLessThan(mk('public'));
  });

  it('charges for extra cabin bags at the X-ray', () => {
    // The old single enum described a family of four with eight bins exactly
    // as it described one person with a backpack. Counts fix that, and the
    // cost has to actually show up in the leave-by time.
    const base = makeDefaultDetailedInput();
    const leaveBy = (carryOnCount: number) =>
      estimateDetailed({
        ...base,
        flightInfo: {
          ...base.flightInfo,
          departureDate: '2026-08-14', departureTime: '14:30', originAirportIata: 'SEA',
        },
        tripDetails: { ...base.tripDetails, carryOnCount },
      }).leaveBy.getTime();

    // More bins means leaving earlier.
    expect(leaveBy(3)).toBeLessThan(leaveBy(1));
    // And the first cabin bag is already in the airport's baseline figure.
    expect(leaveBy(1)).toBe(leaveBy(0));
  });

  it('handles a zero-length plan without dividing by zero', () => {
    const empty = estimateQuick({ departureDate: '', departureTime: '', bufferLevel: 3 });
    const r = riskProfile(empty);
    expect(Number.isFinite(r.recommended.risk)).toBe(true);
  });

  it('works on detailed plans too', () => {
    const base = makeDefaultDetailedInput();
    const result = estimateDetailed({
      ...base,
      flightInfo: {
        ...base.flightInfo,
        flightNumber: 'AA100',
        departureDate: '2026-08-14',
        departureTime: '14:30',
        originAirportIata: 'ORD',
      },
      tripDetails: { ...base.tripDetails, bagType: 'checked' },
    });
    const r = riskProfile(result);
    expect(r.recommended.risk).toBeGreaterThan(0);
    expect(r.safer.risk).toBeLessThan(r.tighter.risk);
  });
});

describe('displayLeaveBy', () => {
  const mk = (mins: number) =>
    estimateQuick({
      departureDate: '2026-08-14',
      // Pick a departure that lands leave-by on an awkward minute.
      departureTime: `14:${String(mins).padStart(2, '0')}`,
      bufferLevel: 3,
      originAirportIata: 'ATL',
    });

  it('NEVER rounds later than the model said', () => {
    // This is the safety-critical property. Rounding to nearest would
    // sometimes push the shown time past the computed one; being early costs
    // inconvenience, being late costs the flight.
    for (let m = 0; m < 60; m++) {
      const r = mk(m);
      const { at } = displayLeaveBy(r);
      expect(at.getTime(), `departure :${m}`).toBeLessThanOrEqual(r.leaveBy.getTime());
    }
  });

  it('never drops more than four minutes', () => {
    for (let m = 0; m < 60; m++) {
      const r = mk(m);
      const { at } = displayLeaveBy(r);
      const dropped = (r.leaveBy.getTime() - at.getTime()) / 60000;
      expect(dropped, `departure :${m}`).toBeLessThan(5);
    }
  });

  it('lands on a five-minute boundary when it rounds at all', () => {
    for (let m = 0; m < 60; m++) {
      const { at, rounded } = displayLeaveBy(mk(m));
      if (rounded) expect(at.getMinutes() % 5, `departure :${m}`).toBe(0);
    }
  });

  it('reports honestly whether it rounded', () => {
    for (let m = 0; m < 60; m++) {
      const r = mk(m);
      const { at, rounded } = displayLeaveBy(r);
      expect(rounded, `departure :${m}`).toBe(at.getTime() !== r.leaveBy.getTime());
    }
  });

  it('keeps the exact minute when the estimate is genuinely tight', () => {
    // A short hop from a quiet airport really does resolve finely; flattening
    // it would throw away information we actually have.
    const tight = estimateQuick({
      departureDate: '2026-08-14',
      departureTime: '14:37',
      bufferLevel: 1,
      originAirportIata: 'PDX',
      travelMinutes: 5,
    });
    expect(spreadMinutes(tight)).toBeLessThan(8);
    expect(displayLeaveBy(tight).rounded).toBe(false);
  });

  it('survives an invalid plan without inventing a time', () => {
    const empty = estimateQuick({ departureDate: '', departureTime: '', bufferLevel: 3 });
    const { at, rounded } = displayLeaveBy(empty);
    expect(rounded).toBe(false);
    expect(Number.isNaN(at.getTime())).toBe(true);
  });
});

describe('describeRisk', () => {
  it('never claims false precision', () => {
    for (const p of [0.001, 0.01, 0.02, 0.05, 0.1, 0.25, 0.45]) {
      const s = describeRisk(p);
      expect(s).not.toMatch(/\d+\.\d/); // no decimals
      expect(s).not.toMatch(/%/);       // no percentages
    }
  });

  it('describes lower probabilities as rarer', () => {
    const rank = (s: string) => Number(s.match(/1 in (\d+)/)?.[1] ?? Infinity);
    expect(rank(describeRisk(0.005))).toBeGreaterThan(rank(describeRisk(0.05)));
    expect(rank(describeRisk(0.05))).toBeGreaterThan(rank(describeRisk(0.2)));
  });

  it('never claims a safety it cannot support', () => {
    // Unmodelled tail events — freeway closure, checkpoint shutdown, a
    // document problem at the counter — dominate below the floor, so the
    // copy tops out rather than extrapolating a thin Gaussian tail.
    expect(describeRisk(0)).toBe('under 1 in 80');
    expect(describeRisk(0)).not.toMatch(/1 in [1-9]\d{2,}/);
  });

  it('labels each band by its pessimistic bound, not its optimistic one', () => {
    // Labelling by the lower bound understated every bucket by 25-50%, which
    // is the wrong direction for a tool whose whole asymmetry is that being
    // late costs the flight.
    expect(describeRisk(0.3)).toBe('worse than 1 in 3');
    expect(describeRisk(0.2)).toBe('about 1 in 3');   // true 1-in-5, labelled worse
    expect(describeRisk(0.12)).toBe('about 1 in 6');  // true 1-in-8, labelled worse
  });
});

describe('quantileMakeCount', () => {
  it('never exceeds the dot count or goes negative', () => {
    for (const p of [0, 0.012, 0.05, 0.2, 0.45, 0.5, 1]) {
      const count = quantileMakeCount(p);
      expect(count).toBeGreaterThanOrEqual(0);
      expect(count).toBeLessThanOrEqual(QUANTILE_DOT_COUNT);
    }
  });

  it('floors rather than rounds, so it never overstates certainty', () => {
    // The risk floor of 0.012 -> 19.76 dots. Rounding would claim 20/20,
    // i.e. zero chance of missing the flight, which the model cannot support.
    expect(quantileMakeCount(0.012)).toBe(19);
    expect(quantileMakeCount(0.012)).not.toBe(QUANTILE_DOT_COUNT);
  });

  it('falls monotonically as risk rises', () => {
    // Values spread far enough apart that flooring to whole dots can't tie
    // them — quantizing 20 dots means adjacent risks legitimately can.
    expect(quantileMakeCount(0.012)).toBeGreaterThan(quantileMakeCount(0.1));
    expect(quantileMakeCount(0.1)).toBeGreaterThan(quantileMakeCount(0.2));
    expect(quantileMakeCount(0.2)).toBeGreaterThan(quantileMakeCount(0.45));
  });

  it('never claims a perfect score even at the risk ceiling', () => {
    expect(quantileMakeCount(0.5)).toBe(10);
  });
});

describe('nudge', () => {
  it('caps a raw request at ±10 minutes', () => {
    const r = sample();
    expect(clampNudgeMinutes(r, 1000)).toBeLessThanOrEqual(NUDGE_CAP_MIN);
    expect(clampNudgeMinutes(r, -1000)).toBe(-NUDGE_CAP_MIN);
  });

  it('rejects non-finite input rather than propagating NaN', () => {
    const r = sample();
    expect(clampNudgeMinutes(r, NaN)).toBe(0);
    expect(clampNudgeMinutes(r, Infinity)).toBeLessThanOrEqual(NUDGE_CAP_MIN);
  });

  it('allows no later nudge at all when bag drop is the binding constraint', () => {
    // A bag counter simply closes — there is no grace period to nudge into,
    // same as the existing "no room to leave later" framing for `tighter`.
    const r = estimateDetailed({
      ...makeDefaultDetailedInput(),
      flightInfo: {
        flightNumber: 'AA100', departureDate: '2026-08-14', departureTime: '14:30',
        originAirportIata: 'SFO',
      },
      tripDetails: {
        ...makeDefaultDetailedInput().tripDetails,
        bagType: 'checked', numberOfBags: 1, isInternational: true,
      },
    });
    expect(r.binding).toBe('bag-drop');
    expect(maxLaterNudgeMinutes(r)).toBe(0);
    expect(clampNudgeMinutes(r, 10)).toBe(0);
    // Leaving earlier is still fine — it only tightens a hard deadline.
    expect(clampNudgeMinutes(r, -10)).toBe(-10);
  });

  it('shifts the whole timeline by the same amount, so it still reconciles', () => {
    const r = sample();
    for (const minutes of [-10, -3, 0, 3, 10]) {
      const nudged = applyNudge(r, minutes);
      const clamped = clampNudgeMinutes(r, minutes);
      expect(nudged.leaveBy.getTime() - r.leaveBy.getTime()).toBe(clamped * 60000);
      expect(nudged.steps.length).toBe(r.steps.length);
      for (let i = 0; i < r.steps.length; i++) {
        expect(nudged.steps[i].at.getTime() - r.steps[i].at.getTime()).toBe(clamped * 60000);
        expect(nudged.steps[i].duration).toBe(r.steps[i].duration);
      }
      // Door-to-departure minutes must still equal departsAt − leaveBy.
      expect(nudged.totalMinutes).toBe(
        Math.round((nudged.departsAt.getTime() - nudged.leaveBy.getTime()) / 60000),
      );
    }
  });

  it('leaves the plan untouched at zero nudge', () => {
    const r = sample();
    const nudged = applyNudge(r, 0);
    expect(nudged.leaveBy.getTime()).toBe(r.leaveBy.getTime());
    expect(nudged.totalMinutes).toBe(r.totalMinutes);
  });

  it('never moves the fixed schedule facts — only the personal plan', () => {
    const r = sample();
    const nudged = applyNudge(r, 5);
    expect(nudged.departsAt.getTime()).toBe(r.departsAt.getTime());
    expect(nudged.gateCloseAt.getTime()).toBe(r.gateCloseAt.getTime());
    expect(nudged.boardingAt.getTime()).toBe(r.boardingAt.getTime());
  });

  it('prices a later nudge as riskier and an earlier one as safer', () => {
    // Same mechanism as tighter/safer: spending slack raises risk one-for-one.
    const r = sample();
    const base = nudgeRisk(r, 0);
    expect(nudgeRisk(r, 5)).toBeGreaterThan(base);
    expect(nudgeRisk(r, -5)).toBeLessThan(base);
  });

  it('agrees with riskProfile at zero nudge', () => {
    const r = sample();
    expect(nudgeRisk(r, 0)).toBe(riskProfile(r).recommended.risk);
  });

  it('keeps every nudge risk inside the same sane band as the other options', () => {
    const r = sample();
    for (const minutes of [-10, -5, 0, 5, 10]) {
      const p = nudgeRisk(r, minutes);
      expect(p).toBeGreaterThan(0);
      expect(p).toBeLessThanOrEqual(0.5);
    }
  });
});
