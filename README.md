# Flight Time Buddy

**Know exactly when to leave for the airport.**

Work backwards from a flight — through boarding, the walk to the gate, security,
bag drop, parking and traffic — to the minute you should walk out your door.

A standalone, self-hostable web app. No account, no backend, no third-party API
keys, no tracking. Every calculation runs in the browser.

---

## Why this exists

Flight Time Buddy began as a no-code prototype. This repository is the coded
rebuild: the same estimation model, extracted into a tested engine and wrapped in
a purpose-built consumer interface.

The timing model was ported **verbatim** — every constant, multiplier and
threshold. See [Porting notes](#porting-notes).

---

## Quick start

```bash
npm install
npm run dev
```

Then open <http://localhost:5173>.

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server with hot reload |
| `npm run build` | Type-check, then build to `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm test` | Run the test suite once |
| `npm run test:watch` | Run tests in watch mode |
| `npm run lint` | ESLint over `src/`, `scripts/`, `public/*.js` and the configs |
| `npx tsc --noEmit` | Type-check without emitting |

---

## Gates

Four gates guard this project. `.github/workflows/ci.yml` runs all of them on
every push and pull request, so the state below is checked rather than
remembered.

| Gate | Command | Notes |
| --- | --- | --- |
| Lint | `npm run lint` | `--max-warnings 0`; a warning fails the build |
| Types | `npx tsc --noEmit` | |
| Tests | `npm test` | 248 tests |
| Build | `npm run build` | Also exercises the 1,155-page prerender |

### Browser evidence

There is no jsdom rig here, on purpose. UI behaviour is asserted against a real
built artifact in WebKit, because that is the engine where every defect this app
has shipped was actually found. Build first, serve `dist/`, then point each
script at it:

```bash
npm run build
npx vite preview --port 5299 --strictPort &
node scripts/flow-check.mjs           http://localhost:5299
node scripts/terminal-state-check.mjs http://localhost:5299
node scripts/single-flow-check.mjs    http://localhost:5299
node scripts/audit-batch2-check.mjs   http://localhost:5299
```

All four suites pass, and CI runs them on every push. Two things in here rotted
once and were fixed by making them independent of the calendar rather than by
re-pinning them:

- `single-flow-check` seeded a legacy trip departing on a hard-coded date. Once
  that date passed, the app correctly showed the gate-closed terminal state,
  which deliberately suppresses the leave-by the check reads — so the gate
  reported the app broken for doing exactly what it was built to do. The date
  now rolls to the next Friday, keeping the weekday and hour `peak.ts` reads so
  the 12:00 PM parity pin still means what it was measured at.
- `zones.test.ts` compared Los Angeles with Vancouver using the current clock.
  tzdata 2026e puts British Columbia on permanent daylight time, so that pair
  agrees for roughly half the year. Both instants are pinned now.

The shape is the one the porting notes below already name: a date calculation
seeded with `new Date()` depends on when it ran. Tests are not exempt from it,
and neither are gates.

---

## Deploying

The build output is **plain static files**. There is no server component, no
database, and nothing to configure.

Two hosts are one-click, because both read `public/_headers` and
`public/_redirects` natively from the publish directory — the security headers,
the cache policy and the SPA fallback travel with the build:

| Host | Setup |
| --- | --- |
| **Cloudflare Pages** | Current production target. Connect the repo; build `npm run build`, output `dist`. `CF_PAGES_COMMIT_SHA` is picked up automatically for the build id. |
| **Netlify** | `netlify.toml` is committed. Connect the repo and deploy — no dashboard configuration. |

Those two files are deliberately the only copy of that configuration. Both were
written in response to a real outage (read the comments in
`public/_redirects` before changing either), and a second copy on a third host
would drift silently. Vercel does not read them, so deploying there means
translating the CSP and cache rules by hand and accepting that risk knowingly —
which is why no `vercel.json` ships here.

### Anywhere else

```bash
npm run build
npx serve dist
```

Or copy it to any static host — Netlify, Vercel, Cloudflare Pages, GitHub Pages,
S3 + CloudFront, or nginx:

```nginx
server {
  listen 80;
  root /var/www/flight-time-buddy/dist;
  index index.html;

  # Single-page app: unknown paths fall back to the shell.
  location / {
    try_files $uri $uri/ /index.html;
  }

  # Build assets are content-hashed and safe to cache hard.
  location /assets/ {
    expires 1y;
    add_header Cache-Control "public, immutable";
  }
}
```

**Serving from a subpath?** Set `base` in `vite.config.ts` (e.g.
`base: '/flight-buddy/'`) and update `start_url` and `scope` in
`public/manifest.webmanifest` to match.

The service worker requires HTTPS (or `localhost`). Without it the app still
works — it just won't cache for offline use.

---

## How the estimate works

Both modes walk **backwards** from the scheduled departure time. Each leg is
scaled by a padding multiplier, then subtracted in turn.

### Quick mode

Five steps, one dial:

```
departure
  − boarding (30 min)
  − walk to gate      (airport-specific)
  − security          (airport-specific)
  − arrive & orient   (10 min)
  − travel to airport (your input)
= leave by
```

Everything except travel time is scaled by the buffer dial (0.6× at "Cutting it
close" through 1.75× at "Maximum buffer").

### Detailed mode

The full model. On top of the above it accounts for checked bags and their
count, oversized items, international departures, PreCheck / Global Entry /
CLEAR, how well you know the airport, kids and their ages, strollers, wheelchair
assistance, service animals, parking, and transport method — all scaled by a
travel-style multiplier and a mobility-pace multiplier.

Security time has a hard floor of 10 minutes before multipliers, so stacking
every trusted-traveller perk can never produce an unrealistic number.

### Airport tuning

35 airports carry their own `securityBufferMin`, `walkToGateMin` and
`intlExtraMin`. With no airport selected the app falls back to conservative
defaults (30 / 15 / 25).

These numbers lean conservative on purpose. Being early is an inconvenience;
being late means missing the flight. The asymmetry is deliberate.

---

## Architecture

```
src/
  lib/
    engine/            Pure estimation core — no React, no DOM, no clock
      airports.ts      35 airport profiles + lookup and search
      types.ts         Domain types
      estimate.ts      estimateQuick() and estimateDetailed()
      defaults.ts      Sensible starting inputs
      estimate.test.ts Parity tests against the original model
    ics.ts             RFC 5545 calendar export
    share.ts           Web Share API with clipboard fallback
    storage.ts         localStorage trips and preferences
    export.test.ts     Tests for calendar, share text, trip partitioning
  components/          UI
  App.tsx              View state and wiring
```

The engine is deliberately isolated: it takes plain data and returns plain data.
That is what makes the timing model testable, and what let the port be verified
rather than merely asserted.

---

## Porting notes

The original model lived inside two React components and was duplicated between
them. In `SimpleMode`, the displayed "leave by" time and the persisted one were
computed by two separate expressions that had to be kept in sync by hand.

The port changes **structure, not numbers**:

- one engine serves both modes
- `leaveBy` falls out of the same backwards walk that builds the steps, so the
  displayed and stored values cannot diverge
- the engine returns `Date` objects; formatting is the UI's job
- date parsing is explicit and deterministic (the original seeded date-fns
  `parse` with `new Date()`, making the result depend on when it ran)

Quick mode's travel time is now an input instead of a hard-coded 30 minutes. The
default reproduces the original result exactly.

### The parity tests

`estimate.test.ts` contains a transcription of the *original* arithmetic and
asserts the ported engine matches it across a combinatorial sweep: every travel
style, every buffer level, every bag and kid and accessibility configuration,
all 35 airports on the international path, and a maximally-loaded worst case.

> If you intend to change the timing model, change the reference implementation
> too, deliberately. That friction is the point.

---

## Privacy

Saved trips and preferences live in `localStorage`; clearing site data removes
them. There are no analytics, no cookies, and no accounts.

**One exception, stated plainly:** the optional flight-number lookup calls
`api.adsbdb.com` directly from your browser, which means that third party sees
the flight number and your IP. It fires only when you press the lookup button —
never as you type — and everything else works without it. No server of ours is
involved, because there isn't one.

---

## Dependency advisories

`npm audit` currently reports five advisories: esbuild, vite, vite-node,
`@vitest/mocker` and vitest. **None of them reach production**, and the reason
is structural rather than lucky:

- Every one is a flaw in a *development server* — the esbuild dev server
  answering cross-origin requests, `server.fs.deny` bypasses on Windows, and
  arbitrary file read via the Vitest UI server (which this project does not
  enable).
- All five packages are `devDependencies`. What ships is the contents of
  `dist/`: HTML, CSS, JS and images. No part of Vite or Vitest is in it.

`npm audit fix --force` resolves them by installing Vite 8, a three-major-version
jump that would put the build, the 1,155-page prerender and the Vitest
configuration through a breaking change to fix nothing that is exposed. That
upgrade is worth doing on its own terms, with the gates watched — not as an
audit-driven reflex.

To check the advisories that would actually affect a user:

```bash
npm audit --omit=dev
```

---

## Accuracy

These are **estimates**. Real security waits, traffic and airline cutoffs vary.
Always check your airline's official bag-drop and boarding deadlines.

---

## Licence

Not yet specified — add one before distributing.
