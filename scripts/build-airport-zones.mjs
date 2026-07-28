/**
 * Add IANA timezones to public/airports-world.json.
 *
 * The engine had NO timezone handling at all: a departure time was interpreted
 * in the DEVICE's zone, so planning a 9:00 AM JFK flight from Seattle produced
 * a countdown three hours wrong and a calendar reminder at the wrong moment.
 * Verified before this ran — LAX, JFK, LHR and NRT all resolved to the
 * identical instant.
 *
 * Source: github.com/mwgg/Airports (MIT), which carries IATA -> IANA tz.
 * Joined on IATA against the existing OurAirports-derived list.
 *
 * This file also exists because that list had no generator at all — it was
 * built ad hoc and could not be reproduced or re-checked.
 *
 *   node scripts/build-airport-zones.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = join(ROOT, 'public/airports-world.json');
const SOURCE = 'https://raw.githubusercontent.com/mwgg/Airports/master/airports.json';

const res = await fetch(SOURCE);
if (!res.ok) {
  console.error(`build-airport-zones: source unavailable (${res.status}). Data left unchanged.`);
  process.exit(1);
}
const src = await res.json();

/** IATA -> IANA zone, from the source's own records. */
const zones = new Map();
for (const rec of Object.values(src)) {
  if (rec.iata && rec.tz) zones.set(rec.iata, rec.tz);
}

const airports = JSON.parse(readFileSync(TARGET, 'utf8'));
let matched = 0;
for (const a of airports) {
  const z = zones.get(a.i);
  if (z) {
    a.z = z;
    matched++;
  } else {
    /*
     * Left WITHOUT a zone deliberately. The engine treats a missing zone as
     * "unknown" and says so, rather than silently falling back to the device's
     * zone — which is the exact bug this file exists to fix, and a silent
     * fallback would reintroduce it for 3% of airports while looking correct.
     */
    delete a.z;
  }
}

writeFileSync(TARGET, JSON.stringify(airports));
const pct = ((matched / airports.length) * 100).toFixed(1);
console.log(`airport zones: ${matched}/${airports.length} (${pct}%) — the rest are marked unknown, not guessed`);
