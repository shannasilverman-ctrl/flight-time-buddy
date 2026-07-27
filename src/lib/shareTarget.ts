import { parseItinerary, type ParsedItinerary } from './itinerary';

/**
 * Web Share Target — the confirmation email arrives by Share sheet.
 *
 * Registered in the manifest as a GET target at /share, so once the app is
 * installed it appears in the system share sheet. From the Gmail app (or Mail,
 * or Messages, or anywhere text can be shared) the traveller taps Share →
 * Flight Time Buddy and the email body lands straight in the parser.
 *
 * GET rather than POST deliberately. A POST share target must be intercepted
 * by the service worker, which means the whole path breaks whenever the worker
 * is updating, unregistered, or simply not yet in control on a first visit.
 * A GET target is a plain navigation with query parameters — the SPA fallback
 * already serves the shell for /share, so it works with no worker at all.
 *
 * This is the pragmatic answer to "why can't it just read my Gmail". Reading a
 * mailbox needs Google's RESTRICTED gmail.readonly scope: app verification, an
 * annual third-party CASA security assessment, and the traveller granting a
 * timing utility standing access to their email. A share sheet gets the same
 * one-tap result, sends exactly one message the user chose, and needs no
 * account, no token and no mailbox access at all.
 */
export interface SharedPayload {
  parsed: ParsedItinerary;
  /** Whether anything usable actually came out of the shared text. */
  usable: boolean;
}

/** Text shared to us, assembled from whichever fields the sender populated. */
export function readSharedText(search: string): string | null {
  const q = new URLSearchParams(search);
  // Senders are inconsistent: some put the body in `text`, some only send a
  // `url`, some put a subject in `title`. Concatenate whatever arrived.
  const parts = [q.get('title'), q.get('text'), q.get('url')].filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0,
  );
  if (parts.length === 0) return null;
  return parts.join('\n');
}

export function consumeShare(
  pathname: string,
  search: string,
): SharedPayload | null {
  if (!pathname.startsWith('/share')) return null;
  const text = readSharedText(search);
  if (!text) return null;

  const parsed = parseItinerary(text);
  const usable = Boolean(
    parsed.flightNumber ?? parsed.departureDate ?? parsed.departureTime ?? parsed.originAirportIata,
  );
  return { parsed, usable };
}

/**
 * Drop the shared payload out of the address bar.
 *
 * A confirmation email can contain a booking reference and a full name, and
 * leaving that sitting in the URL means it lands in history and in any later
 * share of the page. Replace rather than push, so Back does not restore it.
 */
export function clearShareUrl(): void {
  if (typeof history === 'undefined' || typeof location === 'undefined') return;
  history.replaceState(null, '', location.origin + '/');
}
