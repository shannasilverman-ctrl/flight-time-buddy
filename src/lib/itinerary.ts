/**
 * Itinerary paste.
 *
 * The free route API gives us origin, destination and airline from a flight
 * number, but not the scheduled date and time — those need a paid schedule
 * API. A confirmation email already contains all of it, and pasting is free.
 *
 * This is deliberately forgiving rather than clever: airlines format
 * confirmations wildly differently, so we look for the handful of shapes that
 * appear almost everywhere and let the traveller correct anything we get
 * wrong. Every extracted field lands in a normal editable form.
 *
 * Nothing is uploaded. Parsing happens entirely in the page.
 */

export interface ParsedItinerary {
  flightNumber?: string;
  /** YYYY-MM-DD */
  departureDate?: string;
  /** HH:mm, 24-hour */
  departureTime?: string;
  originAirportIata?: string;
  /** Which fields we actually found, for honest UI. */
  found: string[];
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function pad(n: number) {
  return String(n).padStart(2, '0');
}

/** Flight numbers: "AA 100", "DL2231", "UA·1", "Flight BA 178". */
/**
 * Ambiguous two-letter tokens — used ONLY on the weak fallback path.
 *
 * A word list alone is the wrong tool: AT is Royal Air Maroc, AS is Alaska, AM
 * is Aeromexico, TO is Transavia, BY, WE and NO are all real carriers. Blanket-
 * excluding them would have broken genuine confirmations — the first cut of
 * this fix did exactly that and the round-trip test caught it.
 *
 * So context decides first (a code next to the word "flight"), and this list
 * only guards the last-resort scan, where an English word is far likelier to
 * be prose than a carrier.
 */
const AMBIGUOUS_CODES = new Set([
  'AT', 'ON', 'IN', 'TO', 'BY', 'OF', 'IS', 'IT', 'AS', 'AM', 'PM', 'OR',
  'NO', 'SO', 'UP', 'WE', 'BE', 'DO', 'GO', 'IF', 'ME', 'MY', 'AN',
]);

const CODE = String.raw`([A-Z]{2}|[A-Z]\d|\d[A-Z])\s?(\d{1,4})`;

function findFlightNumber(text: string): string | undefined {
  /*
   * Strong signal first: a code sitting next to the word "flight". This is how
   * every real confirmation writes it, and it is what "departs at 9:15" and
   * "on 2026-08-14" lack — those produced "AT9" and "ON2026", shown to the
   * traveller as though read off the ticket.
   */
  const ctx = text.match(new RegExp(String.raw`\b(?:FLIGHT|FLT)\s*(?:NO\.?|#|:)?\s*` + CODE));
  if (ctx && /[A-Z]/.test(ctx[1])) return `${ctx[1]}${ctx[2]}`;

  // Weak fallback: scan all candidates, skipping tokens that are ordinary
  // English when nothing marks them as a flight.
  for (const m of text.matchAll(new RegExp(String.raw`\b` + CODE + String.raw`\b`, 'g'))) {
    if (!/[A-Z]/.test(m[1])) continue;
    if (AMBIGUOUS_CODES.has(m[1])) continue;
    return `${m[1]}${m[2]}`;
  }
  return undefined;
}


/**
 * A three-letter code in an airport-ish context.
 *
 * Order matters. An arrow pair is the most reliable signal and names the
 * origin unambiguously; a parenthesised code is next; a bare code after
 * "from"/"departs" is the weakest and needs a word boundary, or "FROM" itself
 * gets read as the code "FRO".
 *
 * The caller upper-cases the text, so patterns here must be upper-case too.
 */
function findOrigin(text: string): string | undefined {
  const arrow = text.match(/\b([A-Z]{3})\b\s*(?:→|->|—|–|-|TO)\s*\b([A-Z]{3})\b/);
  if (arrow) return arrow[1];

  const paren = text.match(/\(([A-Z]{3})\)/);
  if (paren) return paren[1];

  const dep = text.match(
    /\b(?:DEPARTS?|DEPARTING|DEPARTURE|FROM|ORIGIN)\b[^A-Z]{0,20}\b([A-Z]{3})\b/,
  );
  return dep ? dep[1] : undefined;
}

/** Dates: "14 Aug 2026", "Aug 14, 2026", "2026-08-14", "08/14/2026". */
/**
 * Prefer the DEPARTURE date over any other date in the document.
 *
 * findDate used to take the first match anywhere, and real confirmations lead
 * with "Booked on 12 January 2026" — so a traveller pasting a genuine email got
 * a confident plan for the booking date, months before the flight, with no
 * error shown. Same failure shape as the flight number reading "at 9:15": the
 * first thing that matches is often prose, not the ticket.
 *
 * So the text after a departure cue is searched first, and the whole document
 * is only the fallback. "Booked/purchased/issued" lines are cut from that
 * fallback for the same reason.
 */
const DEPARTURE_CUE = /\b(?:depart(?:s|ing|ure)?|outbound|takeoff|leaves|flight\s+\w*\d)/i;
const BOOKING_LINE = /^.*\b(?:booked|purchased|issued|reserved|confirmed on)\b.*$/gim;

function findDate(text: string): string | undefined {
  const cue = text.search(DEPARTURE_CUE);
  if (cue >= 0) {
    const after = findDateIn(text.slice(cue));
    if (after) return after;
  }
  return findDateIn(text.replace(BOOKING_LINE, ''));
}

function findDateIn(text: string): string | undefined {
  const iso = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  const dMonY = text.match(/\b(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(20\d{2})\b/);
  if (dMonY) {
    const mo = MONTHS[dMonY[2].toLowerCase()];
    if (mo) return `${dMonY[3]}-${pad(mo)}-${pad(Number(dMonY[1]))}`;
  }

  const monDY = text.match(/\b([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(20\d{2})\b/);
  if (monDY) {
    const mo = MONTHS[monDY[1].toLowerCase()];
    if (mo) return `${monDY[3]}-${pad(mo)}-${pad(Number(monDY[2]))}`;
  }

  // US-style numeric. Ambiguous with D/M/Y, so it is the last resort.
  const slash = text.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/);
  if (slash) {
    const a = Number(slash[1]);
    const b = Number(slash[2]);
    // If the first number can't be a month, assume D/M/Y.
    const [mo, day] = a > 12 ? [b, a] : [a, b];
    if (mo >= 1 && mo <= 12) return `${slash[3]}-${pad(mo)}-${pad(day)}`;
  }
  return undefined;
}

/** Times: "2:30 PM", "14:30", "2.30pm". Prefers one labelled as departure. */
function findTime(text: string): string | undefined {
  const near =
    text.match(/(?:depart(?:s|ing|ure)?|takeoff|leaves)\b[^\d]{0,30}(\d{1,2})[:.](\d{2})\s*([ap]\.?m\.?)?/i) ??
    // Booking lines carry times too ("Booked ... at 9:15 AM"), and this
    // fallback used to take them.
    text.replace(BOOKING_LINE, '').match(/\b(\d{1,2})[:.](\d{2})\s*([ap]\.?m\.?)\b/i) ??
    text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (!near) return undefined;

  let h = Number(near[1]);
  const min = Number(near[2]);
  const mer = near[3]?.toLowerCase().replace(/\./g, '');

  if (mer === 'pm' && h < 12) h += 12;
  if (mer === 'am' && h === 12) h = 0;

  if (h > 23 || min > 59) return undefined;
  return `${pad(h)}:${pad(min)}`;
}

export function parseItinerary(raw: string): ParsedItinerary {
  const text = raw.replace(/ /g, ' ').slice(0, 20_000);
  const upper = text.toUpperCase();

  const out: ParsedItinerary = { found: [] };

  const flightNumber = findFlightNumber(upper);
  if (flightNumber) {
    out.flightNumber = flightNumber;
    out.found.push('flight number');
  }

  const originAirportIata = findOrigin(upper);
  if (originAirportIata) {
    out.originAirportIata = originAirportIata;
    out.found.push('airport');
  }

  const departureDate = findDate(text);
  if (departureDate) {
    out.departureDate = departureDate;
    out.found.push('date');
  }

  const departureTime = findTime(text);
  if (departureTime) {
    out.departureTime = departureTime;
    out.found.push('time');
  }

  return out;
}
