import { parseItinerary, type ParsedItinerary } from './itinerary';

/**
 * Optional Gmail import.
 *
 * ## Why this is gated behind an env var
 *
 * Reading message bodies requires Google's `gmail.readonly` scope, which is
 * RESTRICTED. Shipping it to real users requires, from Google:
 *
 *   - a verified OAuth consent screen (brand verification, domain ownership,
 *     privacy policy, a demo video)
 *   - an annual CASA Tier 2 third-party security assessment, at real cost
 *
 * Until that is done, an unverified app is capped at 100 test users and shows
 * an "unverified app" interstitial. So the feature compiles, is tested, and
 * stays completely invisible unless VITE_GOOGLE_CLIENT_ID is set at build
 * time. No client ID, no button, no dead UI in production, and no CSP holes
 * opened for an endpoint we never call.
 *
 * ## Privacy shape
 *
 * There is no backend, and this does not add one. Google Identity Services
 * issues the token in the browser; the message is fetched from the browser and
 * parsed by the same local parser the paste box uses. The email body never
 * touches a server of ours, because we do not have one. The token is held in
 * memory only — never localStorage, so it cannot outlive the tab or be read by
 * anything that later gets injected into the page.
 *
 * We request readonly, and we never write, label, delete or send.
 */

const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

/** Set at build time. Absent in every build until the Google project exists. */
export const GOOGLE_CLIENT_ID: string | undefined = import.meta.env
  .VITE_GOOGLE_CLIENT_ID as string | undefined;

export function gmailAvailable(): boolean {
  return typeof GOOGLE_CLIENT_ID === 'string' && GOOGLE_CLIENT_ID.length > 0;
}

/**
 * Narrow the search hard.
 *
 * Asking for the whole mailbox and filtering client-side would mean pulling
 * far more of someone's email into the page than the task needs. This asks
 * Gmail for the smallest set that could plausibly contain an upcoming
 * itinerary, and we read only the top match.
 */
const QUERY = [
  'newer_than:60d',
  '{subject:(flight OR itinerary OR "booking confirmation" OR "trip confirmation" OR "e-ticket")}',
].join(' ');

interface GisTokenClient {
  requestAccessToken: (overrides?: { prompt?: string }) => void;
}
declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (cfg: {
            client_id: string;
            scope: string;
            callback: (r: { access_token?: string; error?: string }) => void;
          }) => GisTokenClient;
        };
      };
    };
  }
}

const GIS_SRC = 'https://accounts.google.com/gsi/client';

function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SRC}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('gis-load-failed')));
      return;
    }
    const el = document.createElement('script');
    el.src = GIS_SRC;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => reject(new Error('gis-load-failed'));
    document.head.appendChild(el);
  });
}

/** Token lives here and nowhere else — deliberately not persisted. */
let accessToken: string | null = null;

export function forgetGmailToken(): void {
  accessToken = null;
}

async function authorize(): Promise<string> {
  if (accessToken) return accessToken;
  if (!GOOGLE_CLIENT_ID) throw new Error('gmail-not-configured');

  await loadGis();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) throw new Error('gis-unavailable');

  return new Promise((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      callback: (r) => {
        if (r.error || !r.access_token) return reject(new Error(r.error ?? 'no-token'));
        accessToken = r.access_token;
        resolve(r.access_token);
      },
    });
    client.requestAccessToken();
  });
}

/** Gmail returns base64url, and its payloads are frequently multipart. */
function decodeB64Url(data: string): string {
  const b64 = data.replace(/-/g, '+').replace(/_/g, '/');
  try {
    return decodeURIComponent(
      atob(b64)
        .split('')
        .map((c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'))
        .join(''),
    );
  } catch {
    return '';
  }
}

interface GmailPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPart[];
}

/** Prefer text/plain; fall back to stripping tags off text/html. */
export function extractBody(payload: GmailPart | undefined): string {
  if (!payload) return '';
  const collect = (part: GmailPart, want: string): string => {
    if (part.mimeType === want && part.body?.data) return decodeB64Url(part.body.data);
    for (const child of part.parts ?? []) {
      const hit = collect(child, want);
      if (hit) return hit;
    }
    return '';
  };
  const plain = collect(payload, 'text/plain');
  if (plain) return plain;
  const html = collect(payload, 'text/html');
  return html ? html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') : '';
}

export type GmailOutcome =
  | { status: 'ok'; parsed: ParsedItinerary }
  | { status: 'none' }
  | { status: 'unconfigured' }
  | { status: 'denied' }
  | { status: 'failed' };

export async function importLatestItinerary(): Promise<GmailOutcome> {
  if (!gmailAvailable()) return { status: 'unconfigured' };

  let token: string;
  try {
    token = await authorize();
  } catch (err) {
    return { status: err instanceof Error && err.message === 'no-token' ? 'denied' : 'failed' };
  }

  const auth = { Authorization: `Bearer ${token}` };
  try {
    const listRes = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=1&q=${encodeURIComponent(QUERY)}`,
      { headers: auth },
    );
    if (listRes.status === 401 || listRes.status === 403) {
      forgetGmailToken();
      return { status: 'denied' };
    }
    if (!listRes.ok) return { status: 'failed' };

    const list = (await listRes.json()) as { messages?: { id: string }[] };
    const id = list.messages?.[0]?.id;
    if (!id) return { status: 'none' };

    const msgRes = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`,
      { headers: auth },
    );
    if (!msgRes.ok) return { status: 'failed' };

    const msg = (await msgRes.json()) as { payload?: GmailPart; snippet?: string };
    const body = extractBody(msg.payload) || msg.snippet || '';
    if (!body) return { status: 'none' };

    const parsed = parseItinerary(body);
    const usable = Boolean(
      parsed.flightNumber ?? parsed.departureDate ?? parsed.departureTime ?? parsed.originAirportIata,
    );
    return usable ? { status: 'ok', parsed } : { status: 'none' };
  } catch {
    return { status: 'failed' };
  }
}
