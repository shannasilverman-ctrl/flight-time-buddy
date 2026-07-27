/**
 * Static content generation.
 *
 * The app is a client-rendered SPA, which means a crawler fetching the site
 * sees an empty <div id="root"> and a noscript line — 72 characters of text.
 * Meanwhile the queries this product exists to answer ("what time should I
 * leave for the airport", "how early should I arrive at SEA") are owned by
 * competitors shipping server-rendered pages.
 *
 * This script runs after `vite build` and emits:
 *
 *   dist/index.html            — landing content injected into the root div
 *   dist/airport/<iata>/       — a real content page per airport
 *   dist/sitemap.xml           — every URL above
 *
 * The airport pages are NOT doorway pages. Each one answers the question for
 * that specific airport using that airport's own tuned numbers, shows a worked
 * example, and lists the airline cutoffs that actually bind. They stand on
 * their own whether or not the reader ever opens the app.
 *
 * Run with: node --experimental-strip-types scripts/prerender.mjs
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { AIRPORT_PROFILES } from '../src/lib/engine/airports.ts';
import { AIRLINES } from '../src/lib/engine/airlines.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const ORIGIN = 'https://flighttimebuddy.com';

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
const countryName = (code) => {
  try {
    return code ? regionNames.of(code) : null;
  } catch {
    return null;
  }
};

/**
 * The long tail: every "large" airport (worldAirports.ts's own tier, not a
 * new one invented here) that isn't among the 35 hand-tuned profiles.
 *
 * `t: 'L'` is the same field the live app reads in
 * src/lib/engine/worldAirports.ts to decide which airports get "typical
 * times" instead of tuned ones — reusing it here means a page's honesty
 * label can never drift from what the app itself would tell the same
 * traveller.
 */
const worldRows = JSON.parse(readFileSync(join(ROOT, 'public/airports-world.json'), 'utf8'));
const worldByIata = new Map(worldRows.map((r) => [r.i, r]));
const TUNED_IATAS = new Set(AIRPORT_PROFILES.map((p) => p.iata));

/**
 * Kept identical to worldAirports.ts's `CLASS_DEFAULTS.L` on purpose: this
 * script and the running app must never quote different "typical" numbers
 * for the same untuned airport.
 */
const LONG_TAIL_DEFAULTS = { securityBufferMin: 30, walkToGateMin: 18, intlExtraMin: 25 };

const tunedEntries = AIRPORT_PROFILES.map((p) => ({
  ...p,
  tuned: true,
  country: worldByIata.get(p.iata)?.y,
}));

const longTailEntries = worldRows
  .filter((r) => r.t === 'L' && !TUNED_IATAS.has(r.i))
  .map((r) => ({
    iata: r.i,
    name: r.n,
    city: r.c || r.n,
    ...LONG_TAIL_DEFAULTS,
    busy: true,
    notes: undefined,
    tuned: false,
    country: r.y,
  }));

// Every airport that gets its own page: 35 tuned + ~1,119 large-but-untuned.
const ALL_PAGES = [...tunedEntries, ...longTailEntries];

/**
 * Cross-links for the "Other airports" footer, same-country first.
 *
 * A page linked only from the sitemap is weaker than one with real inbound
 * links from pages a crawler already found — and same-country neighbours are
 * more useful to a reader than a fixed list of US hubs on, say, an Egyptian
 * airport's page.
 */
function relatedPages(entry, limit = 12) {
  const others = ALL_PAGES.filter((o) => o.iata !== entry.iata);
  const sameCountry = others.filter((o) => o.country === entry.country);
  const rest = others.filter((o) => o.country !== entry.country);
  return [...sameCountry, ...rest].slice(0, limit);
}

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Minutes → "1h 55m". */
function dur(m) {
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h && r ? `${h}h ${r}m` : h ? `${h}h` : `${r}m`;
}

/** Worked example: a 2:30 PM flight, carry-on, balanced, 30 min drive. */
function workedExample(p) {
  const travel = 30;
  const arrive = 10;
  const security = p.securityBufferMin;
  const walk = p.walkToGateMin;
  const boarding = 35; // conservative default cutoff
  const total = travel + arrive + security + walk + boarding;
  const depart = 14 * 60 + 30;
  const leave = depart - total;
  const hh = Math.floor(leave / 60);
  const mm = leave % 60;
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  const ampm = hh < 12 ? 'AM' : 'PM';
  return {
    leaveBy: `${h12}:${String(mm).padStart(2, '0')} ${ampm}`,
    total,
    rows: [
      ['Drive to the airport', travel],
      ['Park, walk in, get oriented', arrive],
      [`Security at ${p.iata}`, security],
      ['Walk to the gate', walk],
      ['Be seated before boarding', boarding],
    ],
  };
}

const CSS = `
:root{--bg:#f7f8fc;--fg:#111a2e;--muted:#5b6478;--line:#dfe3ec;--card:#fff;--pri:#3d4fd4;--acc:#f9a825}
@media(prefers-color-scheme:dark){:root{--bg:#0b0f1c;--fg:#f0f3fa;--muted:#98a2b8;--line:#232a3d;--card:#131a2b;--pri:#8f9dfb;--acc:#fab04a}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.wrap{max-width:44rem;margin:0 auto;padding:1.5rem 1.25rem 4rem}
a{color:var(--pri)}
header{display:flex;align-items:center;gap:.75rem;margin-bottom:2rem}
.mark{width:2.5rem;height:2.5rem;border-radius:.75rem;background:var(--pri);display:grid;place-items:center;color:#fff;font-weight:700}
h1{font-size:clamp(1.6rem,5vw,2.3rem);line-height:1.2;letter-spacing:-.02em;margin:0 0 .5rem}
h2{font-size:1.15rem;margin:2.25rem 0 .75rem}
.lede{color:var(--muted);font-size:1.05rem;margin:0 0 1.5rem}
.card{background:var(--card);border:1px solid var(--line);border-radius:1rem;padding:1.25rem;margin:1rem 0}
.big{font-size:2.6rem;font-weight:800;color:var(--pri);letter-spacing:-.02em;font-variant-numeric:tabular-nums}
table{width:100%;border-collapse:collapse;font-size:.95rem}
th,td{text-align:left;padding:.55rem 0;border-bottom:1px solid var(--line)}
td:last-child,th:last-child{text-align:right;font-variant-numeric:tabular-nums}
tr:last-child td{border-bottom:0}
.cta{display:inline-block;background:var(--pri);color:#fff;text-decoration:none;font-weight:600;padding:.85rem 1.4rem;border-radius:.75rem;margin:.5rem 0}
.muted{color:var(--muted);font-size:.9rem}
ul{padding-left:1.15rem}
li{margin:.35rem 0}
footer{margin-top:3rem;padding-top:1.5rem;border-top:1px solid var(--line);color:var(--muted);font-size:.85rem}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(9rem,1fr));gap:.5rem;list-style:none;padding:0}
.grid a{display:block;padding:.6rem .75rem;background:var(--card);border:1px solid var(--line);border-radius:.6rem;text-decoration:none}
`;


/**
 * Confine the SEO stylesheet to the SEO snapshot.
 *
 * This CSS is written for the standalone airport pages, where it is the whole
 * stylesheet and global rules are correct. Injecting it verbatim into the SPA
 * shell was not: it is appended AFTER the app's stylesheet, so for equal
 * specificity it WINS, and it redefines names the app relies on.
 *
 * The damage was real and invisible in the source. `.grid` is a Tailwind
 * utility; this file redefined it as
 * `grid-template-columns:repeat(auto-fill,minmax(9rem,1fr))`, which at phone
 * width resolves to two ~154px columns. So the date and time fields — moved to
 * a single stacked column precisely because they OVERLAPPED on a real iPhone —
 * were silently forced back side by side in production. The component said one
 * column, the browser did two, and every local check passed because the dev
 * server never runs the prerender.
 *
 * `.card`, `:root` (including --muted, which the Tailwind tokens read), `body`,
 * and the bare `table`/`ul`/`li`/`footer` selectors leaked the same way.
 *
 * Scoping is done here rather than by hand-editing CSS so the standalone pages
 * keep the unscoped version they need.
 */
function scopeCss(css, scope) {
  return css.replace(/(^|\})([^{}@]+)\{/g, (match, close, selectors) => {
    const scoped = selectors
      .split(',')
      .map((sel) => {
        const s = sel.trim();
        if (!s) return s;
        // :root and body describe the page in the standalone case; inside the
        // shell they describe the snapshot container itself.
        if (s === ':root' || s === 'body' || s === 'html') return scope;
        if (s === '*') return `${scope} *`;
        return `${scope} ${s}`;
      })
      .filter(Boolean)
      .join(',');
    return `${close}${scoped}{`;
  });
}

function page({ title, description, canonical, body, jsonLd }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${canonical}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${ORIGIN}/og-image.png">
<meta name="twitter:card" content="summary_large_image">
<style>${CSS}</style>
${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>` : ''}
</head>
<body>
<div class="wrap">
<header>
  <span class="mark" aria-hidden="true">✈</span>
  <div>
    <a href="/" style="text-decoration:none;color:inherit;font-weight:700">Flight Time Buddy</a>
    <div class="muted" style="font-size:.8rem">Know when to leave</div>
  </div>
</header>
${body}
<footer>
  <p>Estimates only. Security waits and traffic vary — always check your airline's official bag drop and boarding deadlines.</p>
  <p><a href="/">Plan your departure →</a></p>
</footer>
</div>
</body>
</html>`;
}

function airportPage(entry) {
  const ex = workedExample(entry);
  const canonical = `${ORIGIN}/airport/${entry.iata.toLowerCase()}/`;
  const title = `How early should you arrive at ${entry.name} (${entry.iata})?`;
  const country = countryName(entry.country);

  const description = entry.tuned
    ? `Typical security wait at ${entry.iata} is about ${entry.securityBufferMin} minutes, plus roughly ` +
      `${entry.walkToGateMin} minutes to reach the gate. Work out exactly when to leave home.`
    : `${esc(entry.name)} isn't individually tuned yet, so these are typical times for a large ` +
      `airport its size: about ${entry.securityBufferMin} minutes through security and ` +
      `${entry.walkToGateMin} minutes to the gate. Work out exactly when to leave home.`;

  // Two honestly different framings of the same arithmetic: a tuned page
  // says these numbers ARE this airport's, an untuned one says they are a
  // stand-in until this airport gets tuned. Never let the second read as
  // the first — that is precisely the false-precision failure the risk
  // model exists to avoid.
  const body = `
<h1>How early should you arrive at ${esc(entry.name)}?</h1>
<p class="lede">${esc(entry.city)}${country ? `, ${esc(country)}` : ''} · ${entry.iata}${entry.busy ? ' · one of the busier hubs' : ''}${entry.tuned ? '' : ' · typical times'}</p>

<div class="card">
  <div class="muted">For a 2:30 PM flight with carry-on only and a 30-minute drive</div>
  <div class="big">Leave by ${ex.leaveBy}</div>
  <div class="muted">${dur(ex.total)} door to gate</div>
</div>

${entry.tuned
    ? `<p>That is not a rule of thumb — it is the sum of the things that actually take
time at ${esc(entry.iata)}, worked backwards from the moment boarding starts.</p>`
    : `<p>${esc(entry.name)} is not one of the airports we have individually tuned yet, so
the numbers below are typical times for a large airport its size, not a measurement
of ${esc(entry.iata)} itself. It is still the sum of the things that actually take
time, worked backwards from the moment boarding starts — just with size-class
defaults standing in for airport-specific data.</p>`}

<table>
<thead><tr><th>Step</th><th>Minutes</th></tr></thead>
<tbody>
${ex.rows.map(([l, m]) => `<tr><td>${esc(l)}</td><td>${m}</td></tr>`).join('\n')}
</tbody>
</table>

<h2>${entry.tuned ? `What makes ${esc(entry.iata)} different` : `Typical times at ${esc(entry.iata)}`}</h2>
<ul>
  <li><strong>Security:</strong> ${entry.tuned ? 'around' : 'typically'} ${entry.securityBufferMin} minutes at a standard lane during average travel times.</li>
  <li><strong>Getting to your gate:</strong> about ${entry.walkToGateMin} minutes from the checkpoint.</li>
  <li><strong>International departures:</strong> budget roughly ${entry.intlExtraMin} extra minutes for customs and longer screening.</li>
  ${entry.notes ? `<li><strong>Worth knowing:</strong> ${esc(entry.notes)}.</li>` : ''}
  ${entry.busy ? `<li><strong>${esc(entry.iata)} is a busy hub</strong> — queues swing hard by time of day, so lean early on peak mornings and Friday afternoons.</li>` : ''}
  ${entry.tuned ? '' : `<li><strong>Not yet individually tuned</strong> — these are size-class defaults for a large airport, the same numbers the app itself shows until ${esc(entry.iata)} is hand-tuned. Real waits can run shorter or longer.</li>`}
</ul>

<h2>The deadline that catches people out</h2>
<p>Most travellers plan around boarding. The one that actually strands people is
the <strong>bag drop cutoff</strong>, which closes well before the gate does and
varies a lot by airline:</p>

<table>
<thead><tr><th>Airline</th><th>Bags close</th><th>Gate closes</th></tr></thead>
<tbody>
${AIRLINES.slice(0, 8).map((a) =>
  `<tr><td>${esc(a.name)}</td><td>${a.bagDropCutoffMin} min before</td><td>${a.gateCloseMin} min before</td></tr>`,
).join('\n')}
</tbody>
</table>
<p class="muted">Domestic departures. International cutoffs are stricter — American closes checked bags 90 minutes out.</p>

<h2>Work out your own time</h2>
<p>Enter your flight and we will work backwards through security, bags, parking and
traffic to the minute you should walk out of your door.</p>
<p><a class="cta" href="/?airport=${entry.iata}">Plan my departure from ${esc(entry.iata)} →</a></p>

<h2>Other airports</h2>
<ul class="grid">
${relatedPages(entry).map((o) =>
  `<li><a href="/airport/${o.iata.toLowerCase()}/">${o.iata} · ${esc(o.city)}</a></li>`,
).join('\n')}
</ul>
`;

  return page({
    title,
    description,
    canonical,
    body,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: `How early should you arrive at ${entry.name} (${entry.iata})?`,
          acceptedAnswer: {
            '@type': 'Answer',
            text:
              `For a domestic flight from ${entry.iata} with carry-on only, allow about ` +
              `${dur(ex.total)} from your door to the gate: roughly ${entry.securityBufferMin} minutes ` +
              `for security, ${entry.walkToGateMin} minutes to reach the gate, and be seated before ` +
              `boarding starts 35 minutes before departure. With checked bags, the bag drop cutoff ` +
              `(40–60 minutes before departure for most airlines) usually becomes the binding deadline.` +
              (entry.tuned
                ? ''
                : ` These are typical times for a large airport — ${entry.name} does not have its own tuned figures yet.`),
          },
        },
        {
          '@type': 'Question',
          name: `How long is security at ${entry.iata}?`,
          acceptedAnswer: {
            '@type': 'Answer',
            text: entry.tuned
              ? `A standard lane at ${entry.name} typically runs about ${entry.securityBufferMin} minutes ` +
                `during average travel times. PreCheck and CLEAR each cut roughly 15 minutes.` +
                (entry.busy ? ` ${entry.iata} is a busy hub, so peak periods run considerably longer.` : '')
              : `${entry.name} is not individually tuned yet. For a large airport its size, a standard ` +
                `lane typically runs about ${entry.securityBufferMin} minutes during average travel ` +
                `times, and PreCheck-equivalent fast lanes (where offered) cut roughly 15 minutes.`,
          },
        },
      ],
    },
  });
}

function landingContent() {
  return `
<h1>Know exactly when to leave for the airport</h1>
<p class="lede">Tell us your flight. We work backwards through boarding, the walk to
your gate, security, bag drop, parking and traffic — to the minute you should walk
out of your door.</p>

<p><a class="cta" href="/">Plan my departure →</a></p>

<h2>Why "arrive two hours early" is the wrong answer</h2>
<p>Two hours is a number someone picked because it is safely large. It ignores which
airport you are flying from, which airline you are on, whether you are checking a
bag, and how long the drive actually takes. Sometimes it is far too much. Sometimes —
with checked bags on a strict carrier — it is not enough.</p>

<h2>The deadline most people miss</h2>
<p>Travellers plan around boarding. The deadline that actually strands people is the
<strong>bag drop cutoff</strong>. Delta and United stop accepting checked bags 45
minutes before departure. Frontier and Allegiant stop at 60. American closes
international bags 90 minutes out. Miss that and it does not matter that boarding
had not started.</p>
<p>This tool models both deadlines and tells you which one is governing your day.</p>

<h2>What it accounts for</h2>
<ul>
  <li>Per-airport security waits and walk-to-gate times across 35 airports</li>
  <li>Airline-specific bag drop, boarding and gate close deadlines</li>
  <li>PreCheck, Global Entry and CLEAR</li>
  <li>Checked bags, oversized items and international departures</li>
  <li>Travelling with kids, strollers, wheelchair assistance and service animals</li>
  <li>Parking and shuttle time, or being dropped off</li>
</ul>

<h2>Free, private, no account</h2>
<p>Everything runs in your browser. No sign-up, no tracking, no analytics, and it
works offline once loaded. Your trips are stored on your own device.</p>
<p class="muted">The one exception, stated plainly: if you use the optional flight-number
lookup, your browser asks a public flight-route database directly. That is the only
outbound request the app ever makes, and only when you press the button.</p>

<h2>Airport guides</h2>
<ul class="grid">
${AIRPORT_PROFILES.map((p) =>
  `<li><a href="/airport/${p.iata.toLowerCase()}/">${p.iata} · ${esc(p.city)}</a></li>`,
).join('\n')}
</ul>
`;
}

// ---------------------------------------------------------------------------

function run() {
  if (!existsSync(DIST)) {
    console.error('dist/ not found — run `vite build` first.');
    process.exit(1);
  }

  // 1. Inject real content into the SPA shell. React replaces #root on mount,
  //    so this is what crawlers and no-JS visitors get, and it paints instantly.
  const indexPath = join(DIST, 'index.html');
  let html = readFileSync(indexPath, 'utf8');
  const content = `<div class="wrap" id="seo-content">${landingContent()}</div>`;
  html = html.replace(
    '<div id="root"></div>',
    `<div id="root">${content}</div>\n<style>${scopeCss(CSS, '#seo-content')}\n#root:has(#seo-content){display:block}</style>`,
  );
  /*
   * Guard: nothing in the injected sheet may match outside the snapshot.
   *
   * This leak was invisible for weeks — the dev server never runs prerender, so
   * every local check passed while production quietly overrode .grid, .card and
   * the :root tokens. A build that reintroduces a global rule should fail here
   * rather than ship.
   */
  const injected = html.slice(html.indexOf('<style>'), html.lastIndexOf('</style>'));
  const leaked = [...injected.matchAll(/(^|\}|>)\s*([^{}@>]+)\{/g)]
    .map((m) => m[2].trim())
    .filter((sel) => sel && !sel.startsWith('#') && !sel.startsWith('@'));
  if (leaked.length) {
    console.error('prerender: SEO CSS would leak into the app:', leaked.slice(0, 8));
    process.exit(1);
  }

  writeFileSync(indexPath, html);

  // 2. One content page per airport: the 35 tuned profiles, plus every other
  //    large airport in the long tail (honestly labelled "typical times" —
  //    see LONG_TAIL_DEFAULTS above).
  const urls = [`${ORIGIN}/`];
  for (const entry of ALL_PAGES) {
    const dir = join(DIST, 'airport', entry.iata.toLowerCase());
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.html'), airportPage(entry));
    urls.push(`${ORIGIN}/airport/${entry.iata.toLowerCase()}/`);
  }

  // 3. Sitemap.
  const sitemap =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls
      .map(
        (u) =>
          `  <url><loc>${u}</loc><changefreq>monthly</changefreq>` +
          `<priority>${u === `${ORIGIN}/` ? '1.0' : '0.8'}</priority></url>`,
      )
      .join('\n') +
    `\n</urlset>\n`;
  writeFileSync(join(DIST, 'sitemap.xml'), sitemap);

  patchCspForGmail();
  console.log(
    `prerender: landing + ${ALL_PAGES.length} airport pages ` +
      `(${tunedEntries.length} tuned, ${longTailEntries.length} typical-times), ${urls.length} URLs in sitemap`,
  );
}

/**
 * Widen the CSP only when Gmail import is actually enabled.
 *
 * Google Identity Services loads a script from accounts.google.com and the
 * import calls gmail.googleapis.com. Both are blocked by the default policy,
 * which is correct: while the feature is dormant those origins have no
 * business being allowed. Baking them in permanently would weaken the policy
 * for a capability the build does not ship.
 *
 * Patching here, keyed off the same env var that enables the UI, means the two
 * can never drift apart — you cannot end up with a working button and a
 * blocking CSP, which is exactly the kind of trap that only shows up in
 * production.
 */
function patchCspForGmail() {
  if (!process.env.VITE_GOOGLE_CLIENT_ID) return;
  const file = join(DIST, '_headers');
  if (!existsSync(file)) return;
  const patched = readFileSync(file, 'utf8')
    .replace("connect-src 'self' https://api.adsbdb.com", "connect-src 'self' https://api.adsbdb.com https://gmail.googleapis.com https://oauth2.googleapis.com")
    .replace("script-src 'self'", "script-src 'self' https://accounts.google.com");
  writeFileSync(file, patched);
  console.log('prerender: CSP widened for Gmail import (client ID present)');
}


run();
