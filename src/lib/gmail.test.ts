import { describe, it, expect } from 'vitest';
import { extractBody, gmailAvailable } from './gmail';

const b64url = (s: string) =>
  btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_');

describe('gmailAvailable', () => {
  it('is off unless a client ID was baked in at build time', () => {
    // The whole feature must stay invisible until the Google project exists
    // and is verified. A half-wired OAuth button in production is worse than
    // no button: it fails in front of the user and asks for mailbox access it
    // cannot actually be granted.
    expect(gmailAvailable()).toBe(false);
  });
});

describe('extractBody', () => {
  it('prefers text/plain', () => {
    const out = extractBody({
      mimeType: 'multipart/alternative',
      parts: [
        { mimeType: 'text/plain', body: { data: b64url('Flight AS1080') } },
        { mimeType: 'text/html', body: { data: b64url('<p>ignore me</p>') } },
      ],
    });
    expect(out).toBe('Flight AS1080');
  });

  it('digs through nested multipart payloads', () => {
    // Airline mail is routinely multipart/mixed wrapping multipart/alternative
    // wrapping the actual text. A shallow lookup finds nothing.
    const out = extractBody({
      mimeType: 'multipart/mixed',
      parts: [
        { mimeType: 'application/pdf', body: {} },
        {
          mimeType: 'multipart/alternative',
          parts: [{ mimeType: 'text/plain', body: { data: b64url('SEA to LAX') } }],
        },
      ],
    });
    expect(out).toBe('SEA to LAX');
  });

  it('falls back to stripping HTML when there is no plain part', () => {
    const out = extractBody({
      mimeType: 'text/html',
      body: { data: b64url('<div><b>Flight</b> AS1080</div>') },
    });
    expect(out).toContain('Flight');
    expect(out).toContain('AS1080');
    expect(out).not.toContain('<');
  });

  it('survives undefined and malformed payloads without throwing', () => {
    expect(extractBody(undefined)).toBe('');
    expect(extractBody({ mimeType: 'text/plain', body: { data: '!!!not base64!!!' } })).toBe('');
  });

  it('handles non-ASCII bodies', () => {
    const out = extractBody({
      mimeType: 'text/plain',
      body: { data: b64url('Vuelo AS1080 — París') },
    });
    expect(out).toContain('París');
  });
});
