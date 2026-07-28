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

/**
 * Carrier names to IATA codes.
 *
 * JetBlue writes "JetBlue Flight 0858" — the number with no code at all. Every
 * coded pattern misses it, so a genuine JetBlue email produced no flight
 * number even after the tracking-URL noise was removed. The code is knowable:
 * the carrier's name is sitting next to the number.
 */
const CARRIER_CODES: Record<string, string> = {
  JETBLUE: 'B6', AMERICAN: 'AA', DELTA: 'DL', UNITED: 'UA', SOUTHWEST: 'WN',
  ALASKA: 'AS', SPIRIT: 'NK', FRONTIER: 'F9', ALLEGIANT: 'G4', HAWAIIAN: 'HA',
};

function findFlightNumber(text: string): string | undefined {
  /*
   * Strong signal first: a code sitting next to the word "flight". This is how
   * every real confirmation writes it, and it is what "departs at 9:15" and
   * "on 2026-08-14" lack — those produced "AT9" and "ON2026", shown to the
   * traveller as though read off the ticket.
   */
  const ctx = text.match(new RegExp(String.raw`\b(?:FLIGHT|FLT)\s*(?:NO\.?|#|:)?\s*` + CODE));
  if (ctx && /[A-Z]/.test(ctx[1])) return `${ctx[1]}${ctx[2]}`;

  /*
   * A named carrier beside a bare number: "JetBlue Flight 0858". Still a
   * strong signal — the word "Flight" and a real carrier name are both
   * present, only the two-letter code is missing.
   */
  const named = text.match(
    new RegExp(String.raw`\b(` + Object.keys(CARRIER_CODES).join('|') + String.raw`)\b[^\n]{0,20}?\bFLIGHT\s*#?\s*(\d{2,4})\b`),
  );
  if (named) return `${CARRIER_CODES[named[1]]}${String(Number(named[2]))}`;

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
/**
 * Three-letter English words that are not airport codes.
 *
 * A real confirmation's fine print says "arrive 2 hours before your scheduled
 * DEPARTURE FOR U.S. flights" — and the weak branch read FOR as the origin,
 * because it sits right after a departure keyword. Same failure as reading
 * "at 9:15" as flight AT9.
 */
const NOT_AIRPORT_WORDS = new Set([
  'FOR', 'THE', 'AND', 'YOU', 'ARE', 'NOT', 'ALL', 'CAN', 'HAS', 'WAS', 'OUR',
  'YOUR', 'ANY', 'NEW', 'ONE', 'TWO', 'PER', 'USE', 'GET', 'SEE', 'MAY', 'NOW',
  'DAY', 'ETA', 'ETD', 'PDF', 'FAQ', 'USA', 'HRS', 'MIN', 'AIR',
]);

function findOrigin(text: string, original?: string): string | undefined {
  const arrow = text.match(/\b([A-Z]{3})\b\s*(?:→|->|—|–|-|TO)\s*\b([A-Z]{3})\b/);
  if (arrow) return arrow[1];

  const paren = text.match(/\(([A-Z]{3})\)/);
  if (paren) return paren[1];

  /*
   * "PHX FLL" — two codes side by side, origin first. Same rule as the arrow
   * pair, which this email format writes without an arrow. It must be tried
   * BEFORE the city-name branch, because that branch happily matches
   * "FLL JetBlue" and would hand back the DESTINATION as the origin.
   */
  const pair = text.match(/\b([A-Z]{3})\s+([A-Z]{3})\b/);
  if (pair && !NOT_AIRPORT_WORDS.has(pair[1]) && !NOT_AIRPORT_WORDS.has(pair[2])) {
    return pair[1];
  }

  /*
   * "FLL Fort Lauderdale" — a code followed by a Capitalised city name. This is
   * how every real airline email writes it, and the CASE is the signal, so it
   * runs against the original text rather than the upper-cased copy. An
   * upper-cased search cannot tell "FLL Fort" from "FOR U.S.".
   */
  if (original) {
    /*
     * Carrier names are Capitalised words too. "FLL JetBlue" must not read as
     * "airport FLL, city JetBlue" — that is how the destination got returned
     * as the origin.
     */
    const CARRIERS = /^(JetBlue|American|Delta|United|Southwest|Alaska|Spirit|Frontier|Allegiant|Hawaiian|Air|British|Virgin|Lufthansa|Emirates|Qatar)$/;
    for (const m of original.matchAll(/\b([A-Z]{3})\s+([A-Z][a-z]{2,})/g)) {
      if (NOT_AIRPORT_WORDS.has(m[1])) continue;
      if (CARRIERS.test(m[2])) continue;
      return m[1];
    }
  }

  const dep = text.match(
    /\b(?:DEPARTS?|DEPARTING|DEPARTURE|FROM|ORIGIN)\b[^A-Z]{0,20}\b([A-Z]{3})\b/,
  );
  return dep && !NOT_AIRPORT_WORDS.has(dep[1]) ? dep[1] : undefined;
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

/**
 * Words that mark a date as the BOOKING date, not the flight date.
 *
 * Matched in a small window before a candidate — never used to delete text.
 * The first cut stripped whole LINES containing these, which was catastrophic
 * on a real email: HTML-stripped confirmations arrive as a SINGLE line, and
 * every footer says "All Rights Reserved", so one match deleted the entire
 * document (measured: 2358 chars -> 1). Found by running a genuine American
 * Airlines check-in email through the parser; no invented fixture had a
 * footer.
 */
const BOOKING_CUE = /\b(?:booked|purchased|issued|confirmed)\b/i;

/** How far back to look for a booking cue. Wide enough to span "Booked on
 *  January 12, 2026 at " before a time; narrow enough that a departure line
 *  further down the email is unaffected. */
const BOOKING_WINDOW = 45;

function findDate(text: string): string | undefined {
  const cue = text.search(DEPARTURE_CUE);
  if (cue >= 0) {
    const after = findDateIn(text.slice(cue));
    if (after) return after;
  }
  /*
   * Fallback scans the WHOLE document and rejects candidates individually by
   * what precedes them, rather than deleting text wholesale.
   */
  return findDateIn(text, true);
}

function findDateIn(text: string, skipBooking = false): string | undefined {
  /** True when the chars just before a match name it as a booking date. */
  const isBooking = (index: number) =>
    skipBooking && BOOKING_CUE.test(text.slice(Math.max(0, index - BOOKING_WINDOW), index));

  /**
   * Scan EVERY match of a pattern, not just the first.
   *
   * The first cut tested only `text.match(...)` — the first hit — so on a real
   * AA booking receipt beginning "Issued: May 27, 2026" it correctly rejected
   * that date as a booking date and then never looked for the flight date
   * further down. The email parsed with a flight number, an airport and a time
   * but NO date. Rejecting a candidate has to mean "try the next one", not
   * "give up on this format".
   */
  const firstUsable = (re: RegExp): RegExpMatchArray | undefined => {
    for (const m of text.matchAll(re)) {
      if (!isBooking(m.index ?? 0)) return m;
    }
    return undefined;
  };

  const iso = firstUsable(/\b(20\d{2})-(\d{2})-(\d{2})\b/g);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  const dMonY = firstUsable(/\b(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(20\d{2})\b/g);
  if (dMonY) {
    const mo = MONTHS[dMonY[2].toLowerCase()];
    if (mo) return `${dMonY[3]}-${pad(mo)}-${pad(Number(dMonY[1]))}`;
  }

  const monDY = firstUsable(/\b([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(20\d{2})\b/g);
  if (monDY) {
    const mo = MONTHS[monDY[1].toLowerCase()];
    if (mo) return `${monDY[3]}-${pad(mo)}-${pad(Number(monDY[2]))}`;
  }

  // US-style numeric. Ambiguous with D/M/Y, so it is the last resort.
  const slash = firstUsable(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/g);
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
/** First "H:MM am/pm" whose preceding 30 chars do not name it a booking. */
function firstTimeNotAfterBooking(text: string): RegExpMatchArray | null {
  for (const m of text.matchAll(/\b(\d{1,2})[:.](\d{2})\s*([ap]\.?m\.?)\b/gi)) {
    const before = text.slice(Math.max(0, (m.index ?? 0) - BOOKING_WINDOW), m.index ?? 0);
    if (!BOOKING_CUE.test(before)) return m;
  }
  return null;
}

function findTime(text: string): string | undefined {
  const near =
    text.match(/(?:depart(?:s|ing|ure)?|takeoff|leaves)\b[^\d]{0,30}(\d{1,2})[:.](\d{2})\s*([ap]\.?m\.?)?/i) ??
    /*
     * Booking lines carry times too ("Booked ... at 9:15 AM"). Rejected by
     * what PRECEDES the match, never by deleting text — the line-based strip
     * this replaces wiped whole single-line emails.
     */
    firstTimeNotAfterBooking(text) ??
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

/**
 * Tracking links are noise that matches everything.
 *
 * A real marketing email is mostly click-tracking URLs — dense random
 * alphanumerics that satisfy almost any pattern. A genuine JetBlue email
 * yielded flight "BV40", scraped out of one, and presented it as though read
 * off the ticket. Nothing inside a URL is ever itinerary data here, so it is
 * removed before anything is looked for.
 */
function stripUrls(text: string): string {
  return text
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\bwww\.\S+/gi, ' ')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, ' ');
}

export function parseItinerary(raw: string): ParsedItinerary {
  const text = stripUrls(raw.replace(/\u00a0/g, ' ')).slice(0, 20_000);
  const upper = text.toUpperCase();

  const out: ParsedItinerary = { found: [] };

  const flightNumber = findFlightNumber(upper);
  if (flightNumber) {
    out.flightNumber = flightNumber;
    out.found.push('flight number');
  }

  const originAirportIata = findOrigin(upper, text);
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
