import { describe, it, expect } from 'vitest';
import { consumeShare, readSharedText } from './shareTarget';

const email = `
Your trip confirmation
Confirmation: XJ4P2Q
Flight AS1080
SEA to LAX
Departs Friday, August 14, 2026 at 2:30 PM
`;

describe('readSharedText', () => {
  it('reads the body from text', () => {
    expect(readSharedText('?text=' + encodeURIComponent('hello'))).toBe('hello');
  });

  it('joins whatever fields the sender actually populated', () => {
    // Share sheets are inconsistent — some apps send only a url, some put the
    // subject in title and the body in text. Dropping any of them loses data.
    const s = readSharedText(
      '?title=' + encodeURIComponent('Flight AS1080') + '&text=' + encodeURIComponent('SEA to LAX'),
    );
    expect(s).toContain('AS1080');
    expect(s).toContain('SEA to LAX');
  });

  it('returns null when nothing usable arrived', () => {
    expect(readSharedText('')).toBeNull();
    expect(readSharedText('?text=&title=')).toBeNull();
  });
});

describe('consumeShare', () => {
  it('ignores paths that are not the share target', () => {
    expect(consumeShare('/', '?text=' + encodeURIComponent(email))).toBeNull();
  });

  it('parses a shared confirmation email', () => {
    const out = consumeShare('/share', '?text=' + encodeURIComponent(email));
    expect(out).not.toBeNull();
    expect(out!.usable).toBe(true);
    expect(out!.parsed.flightNumber).toBe('AS1080');
    expect(out!.parsed.originAirportIata).toBe('SEA');
    expect(out!.parsed.departureDate).toBe('2026-08-14');
    expect(out!.parsed.departureTime).toBe('14:30');
  });

  it('reports unusable rather than pretending it understood', () => {
    // Sharing a random web page must not silently produce a confident,
    // wrong plan — the traveller has to be told we got nothing.
    const out = consumeShare('/share', '?text=' + encodeURIComponent('look at this cat'));
    expect(out).not.toBeNull();
    expect(out!.usable).toBe(false);
  });

  it('returns null for an empty share', () => {
    expect(consumeShare('/share', '')).toBeNull();
  });
});
