import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  loadWorldAirports,
  worldAirportsUnavailable,
  worldAirportsReady,
  __resetWorldAirports,
} from './worldAirports';

afterEach(() => {
  __resetWorldAirports();
  vi.unstubAllGlobals();
});

describe('world airport list when the network is gone', () => {
  it('reports unavailable rather than empty when the fetch fails', () => {
    // The distinction the UI depends on. An empty cache used to be
    // indistinguishable from a successful load with no rows, so the picker
    // said "no airport matches BOI" when the truth was that we never got the
    // list. That denies the airport exists instead of admitting a limitation.
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
    return loadWorldAirports().then((rows) => {
      expect(rows).toEqual([]);
      expect(worldAirportsUnavailable()).toBe(true);
      expect(worldAirportsReady()).toBe(true);
    });
  });

  it('does not report unavailable on a successful but empty response', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve([]) })));
    return loadWorldAirports().then(() => {
      expect(worldAirportsUnavailable()).toBe(false);
    });
  });

  it('treats a non-ok response as a failure to load, not as zero airports', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: false, json: () => Promise.resolve([]) })));
    return loadWorldAirports().then(() => {
      expect(worldAirportsUnavailable()).toBe(true);
    });
  });

  it('never throws — a failed list must not break planning', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
    return expect(loadWorldAirports()).resolves.toEqual([]);
  });
});
