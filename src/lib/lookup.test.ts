import { describe, it, expect } from 'vitest';
import { parseFlightNumber, isKnownAirline } from './lookup';

describe('parseFlightNumber', () => {
  it('parses the common shapes people actually type', () => {
    for (const [input, expected] of [
      ['AA100', 'AA100'],
      ['aa100', 'AA100'],
      ['AA 100', 'AA100'],
      ['  dl 2231  ', 'DL2231'],
      ['UA1', 'UA1'],
    ] as const) {
      expect(parseFlightNumber(input)?.normalized, input).toBe(expected);
    }
  });

  it('handles airline codes containing a digit', () => {
    // F9 Frontier, B6 JetBlue, G4 Allegiant, 6E IndiGo — a letters-only
    // pattern silently dropped these, which matters because Frontier has the
    // strictest cutoffs of any US carrier.
    expect(parseFlightNumber('F9123')?.iata).toBe('F9');
    expect(parseFlightNumber('B6555')?.iata).toBe('B6');
    expect(parseFlightNumber('G44')?.iata).toBe('G4');
    expect(parseFlightNumber('6E202')?.iata).toBe('6E');
  });

  it('rejects things that are not flight numbers', () => {
    for (const bad of ['', '   ', '12345', 'AAAA', 'A1', 'AA', '100', 'AA12345', 'hello']) {
      expect(parseFlightNumber(bad), bad).toBeNull();
    }
  });

  it('separates the airline code from the numeric part', () => {
    const p = parseFlightNumber('DL2231')!;
    expect(p.iata).toBe('DL');
    expect(p.digits).toBe('2231');
  });
});

describe('isKnownAirline', () => {
  it('recognises carriers we hold real cutoffs for', () => {
    for (const code of ['AA', 'DL', 'UA', 'WN', 'F9', 'B6', 'AS', 'NK', 'G4', 'HA']) {
      expect(isKnownAirline(code), code).toBe(true);
    }
  });

  it('does not claim to know carriers we have no data for', () => {
    for (const code of ['ZZ', 'XX', 'QQ']) {
      expect(isKnownAirline(code), code).toBe(false);
    }
  });
});
