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
| Tests | `npm test` | 268 tests |
| Build | `npm run build` | Also exercises the 1,155-page prerender |

### Browser evidence

There is no jsdom rig here, on purpose. UI behaviour is asserted against a real
built artifact in WebKit, because that is the engine where every defect this app
has shipped was actually found. Build first, serve `dist/`, then point each
script at it:

```bash
npm run build
npx vite preview --port 5299 --strictPort &
node scripts/app-check.mjs http://localhost:5299
```

`app-check` walks the whole single-screen app: the answer appearing with no
submit step, the cushion control, a setting changing the plan and its own
summary, the sticky answer bar on a phone, save and reopen, the gate-closed
state, a legacy saved trip, the desktop two-column layout and the airport deep
link. CI runs it on every push.

Every date in it is derived from the clock at run time. A check seeded with a
fixed date passes until that date goes by and then fails for the wrong reason,
which has happened here before.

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

## How the app works

One screen, no submit button. Enter the date and departure time and the
workback plan appears. Every change after that recalculates it immediately.

- **Your flight.** Date, departure time, and an optional airport. A pasted
  confirmation email fills all three.
- **The plan.** The leave-home time, a four-step cushion control, and the
  workback from your front door to departure, with the airline's bag-drop and
  gate deadlines flagged on the step they apply to.
- **Your trip.** Six lines (getting there, bags, security, kids, accessibility,
  flight details). Each line states the value the plan is using and opens to
  change it.

On a phone the answer follows you in a bar at the bottom while you edit
settings. On a desktop the flight and settings sit on the left and the plan
stays on the right.

## How the estimate works

The engine walks **backwards** from the scheduled departure time:

```
departure
  - boarding          (airline-specific)
  - walk to gate      (airport-specific)
  - security          (airport-specific, peak-hour aware)
  - bag drop          (only with checked bags)
  - arrive and orient
  - parking, ride wait (when they apply)
  - travel to airport (your input)
= leave by
```

It accounts for checked bags and their count, oversized items, international
departures, PreCheck / Global Entry / CLEAR, how well you know the airport, kids
and their ages, strollers, wheelchair assistance, service animals, parking, and
transport method, all scaled by the cushion setting and a mobility-pace
multiplier.

Security time has a hard floor of 10 minutes before multipliers, so stacking
every trusted-traveller perk can never produce an unrealistic number.

Trips saved by the retired Quick mode still open on the engine that produced
them (`estimateQuick`), unchanged to the minute, until the traveller edits one.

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
  components/
    PlanCard.tsx       The answer, the cushion control and the workback plan
    TripSettings.tsx   The six trip lines, each recalculating the plan live
    SettingRow.tsx     One collapsible settings line
    ...                Airport picker, email paste, flight lookup, saved trips
  App.tsx              The single screen: flight card, plan, settings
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
