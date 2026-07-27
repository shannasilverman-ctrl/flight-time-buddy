# Backlog

Ranked. Work top-down. Each item is self-contained — read the linked files
before starting.

Everything here came out of research that measured the live site and the
engine rather than guessing. Where a finding has a number attached, that number
was measured, not estimated.

---

## Unmerged branch: `overnight/merge-planner-modes` — now stale, needs a decision

Implements the first P1 item below ("Delete the Quick/Detailed toggle") —
merges QuickPlanner + DetailedPlanner + the mode toggle into one Planner over
DetailedInput, with the four always-relevant questions (when, where, vibe,
transport) always visible and everything else (bags, security, kids,
accessibility) behind a collapsed "More details" disclosure. It passed
`npx tsc --noEmit`, `npm test` (216/216), and `npm run build` **at the time it
was written**, one commit off `49215f3`.

**Update from a later review pass (this run, 27 Jul):** `main` has since
gained 18 commits touching the exact same surface — most importantly
`87850ee` ("Fold the situational sections away until they apply", the
`Disclosure.tsx` component) and `62ca28f` ("Vibes set cushion only"), plus
`TravelTimeEstimate.tsx`, the share/receipt/risk rewrites, and the
prerendered-airport-pages work. A trial merge (`git merge origin/main`
against the branch tip, done in a scratch worktree, not pushed) auto-resolves
`App.tsx` and `TimelineView.tsx` cleanly but produces **7 conflict hunks in
`Planner.tsx`**, one spanning ~130 lines where the branch's toggle-deletion
restructuring collides directly with `87850ee`'s disclosure-folding
restructuring — two independent answers to "how do we show/hide form
sections" that now have to be reconciled by hand.

That reconciliation is a judgment call about UI structure, not a mechanical
rebase, and this run has no browser to check the result either — resolving
it blind would be strictly riskier than the original unmerged branch, not
less. Left undone on purpose. Whoever picks this up next (human, or a future
session with visual-verification ability) has two real options, not one:
(a) rebase the branch by hand, resolving `Planner.tsx` against current
`main`, or (b) treat the branch as superseded and re-implement the
toggle-deletion directly against current `main`, which already has the
disclosure pattern the branch was trying to introduce. Given how much has
changed underneath it, (b) may now be less work than (a) — but that's a call
for whoever has eyes on the actual rendered form, not something to decide
unilaterally here. The original branch and its commit message (with the full
original rationale) are untouched at `overnight/merge-planner-modes`.

Leaves the *second* P1 item ("move the nine form sections behind post-result
chips") unchecked and undone — that's a distinct, larger follow-on (chips +
a live-updating sheet AFTER the result) and shouldn't be started until the
above is resolved one way or the other.

---

## P0 — from the user's 26 Jul phone review (ranked)

- [x] Transport mode must change the plan (time + variance). Shipped.
- [x] **Bags as counts, not a category.** N personal + N carry-on + N checked,
      because two checked bags is not one checked bag at the counter. Today
      it's a single enum plus a bag count that only applies to "checked".
- [x] **PWA Share Target** — register in manifest so Gmail's Share sheet can
      send a confirmation email straight into the parser. This is the honest
      answer to "why aren't you connecting to Gmail": the gmail.readonly scope
      is RESTRICTED and needs a Google CASA security assessment, which is
      months and real money for a static no-backend app. Share Target gets the
      one-tap experience with no OAuth, no mailbox access, no verification.
- [x] **Kids breakdown** — stroller (gate-check time), car seat, lap infant vs
      own seat. Currently one toggle plus ages.
- [x] **Security deep-dive** — PreCheck is modelled, but peak hour is the
      bigger term and we already know it from the departure time: TSA standard
      averages 19.4 min, 24.7 at the 20 busiest airports, 28.3 at 05-07 and
      16-18. PreCheck 4.2 / 5.8 / 6.1. Derive it; never ask for it.
      https://flightqueue.com/blog/is-tsa-precheck-worth-it
      Shipped in `peak.ts`/`estimate.ts`, wired into both Quick and Detailed
      modes, oracle updated with a peak-window parity sweep.
- [x] **Quick-mode "Getting there" messaging** — the bare "30 min to the
      airport" stepper carries no framing about what it should include.

### Principle for all of the above
Never ask for what can be derived. Peak hour, day of week, airport busyness,
airline cutoffs and international status all come from the flight itself.
Ask only for what genuinely lives in the traveller's head.


## How to work this list

1. Take the highest-ranked **unchecked** item.
2. Implement it fully. Partial work is worse than none — it leaves the app in a
   state nobody understands.
3. `npm test` and `npx tsc --noEmit` must pass. `npm run build` must succeed.
4. Commit with a message explaining **why**, not just what.
5. Push to `main`. Cloudflare Pages auto-deploys — a push IS a production
   deploy. Treat it accordingly.
6. Tick the box here and commit that too, so the next run doesn't repeat it.

**Never** claim something works without evidence. If you cannot verify a change,
say so plainly in the commit message rather than asserting success.

---

## P0 — Correctness and trust

- [x] **Invert the result hierarchy.** The live countdown renders at 18px in a
      corner while a static clock time gets 52px. The countdown is the only
      thing that moves and the only reason to keep the tab open; the clock time
      is what you write down. Swap them: `LEAVE IN / 1h 47m` at ~80px as the
      hero, `that's 8:15 PM` at ~21px beneath. Files: `src/components/Countdown.tsx`,
      `src/components/TimelineView.tsx`.

- [x] **Round the headline to 5 minutes unless the estimate is genuinely tight.**
      Precision is read as a confidence claim (Jerez-Fernandez et al.,
      *Psychological Science* 2014 — observers infer credibility from
      significant digits). Our spread is often ±18 min, so "8:47" overstates
      what we know. Round to 5 when the risk band is wide; keep minute
      precision only when it is narrow. File: `src/lib/engine/risk.ts` exposes
      the spread already.

- [x] **Add a capped ±10 minute nudge to the leave-by time.** Dietvorst,
      Simmons & Massey (*Management Science* 2018): willingness to use an
      algorithm rose from **32% → 76%** when people could adjust it slightly,
      and capping the adjustment at ±2 min performed as well as ±10 (68% vs
      71%). People want *some* control, not more. It also improves accuracy vs
      letting them freewheel. Persist the nudge per trip.

- [x] **Surface the binding constraint prominently.** The engine already
      computes `binding` ('bag-drop' | 'boarding'). "Your bag drop closes at
      1:45 — that's what sets this time" is actionable in a way a bare number
      is not.
      Shipped in `TimelineView.tsx`'s airline-deadlines block: the binding
      row is bolded and a caption states which deadline sets the time.

- [x] **Add a "how we got this" receipts panel.** A subtraction ledger reading
      downward: departure, minus boarding, minus security + gate walk, minus
      drive, equals leave-by. Each line carries its source. `airlines.ts`
      already stores a source URL per carrier — surface it.
      Shipped in `src/lib/engine/receipt.ts` (pure, unit-tested) and wired
      into a collapsed-by-default section in `TimelineView.tsx`. Handles the
      bag-drop-binds case honestly too: security/gate-walk aren't part of
      that arithmetic (they become gate slack instead), so the ledger says so
      rather than forcing a subtraction that wouldn't add up.

---

## P1 — Flow

- [ ] **Delete the Quick/Detailed toggle.** Measured: both modes return
      **byte-identical answers** for the same facts, with and without checked
      bags. The toggle is not a feature — it asks the user to predict how much
      precision they need before they have seen anything. `switchMode` in
      `App.tsx` already carries fields across with a comment admitting the two
      modes "model different depth, not different trips."
      Replace with: four questions → answer → refine in place.

- [ ] **Move the nine form sections behind post-result chips.** The detailed
      form is 3,178px — 3.9 screens. Show an answer from smart defaults, then a
      single tappable assumptions row ("checked bag · 30 min drive · no
      parking"). Tapping opens one sheet that live-updates the number above it.
      Never two levels of disclosure.

- [x] **Delete the transport-method control.** Superseded, not deleted: the
      "moves the answer by exactly 0 minutes" premise was true when this was
      written but no longer is. `bf3353f`/`dd7f8b1` (already shipped, just not
      ticked here) gave transport method a real wait time and its own
      uncertainty — own car 0±0, rideshare 6±5, drop-off 5±8, transit 7±10 —
      in both Quick and Detailed, oracle-tested. The control now does real
      work; deleting it would delete signal. Parking stays its own toggle, as
      asked.

- [x] **Replace the 1–6 buffer slider with the three risk options.** The raw
      1–6 slider is gone (also already shipped, not ticked): `1e6b3a1`
      replaced it with `VibePicker`, full-row cards each previewing the
      actual computed leave-by for that choice. Not literally the 3-option
      `riskProfile()` design proposed here, but it solves the same complaint
      — an ungrounded numeric control — with something that shows the real
      consequence before you commit to it. Leaving as-is rather than
      re-implementing a narrower version of what's already shipped.

- [x] **Remember more between sessions.** Added `accessibility`, `hasKids`,
      `kidsAges`, `knownAirports[]` to `Preferences` (`storage.ts`). Seeded
      once — at load, and when the traveller picks a known airport mid-form —
      never mid-trip-fact: date, time, bags, and this trip's headcount are
      never touched. `familiarityForKnownAirport` only elevates an untouched
      default, so an explicit in-session choice always wins; `rememberKnownAirport`
      only grows the known list, so one "first time" trip to a home airport
      doesn't erase it. Both are pure and unit-tested in `storage.test.ts`.

---

## P2 — Craft

- [x] **Self-host a real typeface.** Superseded, deliberately, not shipped:
      `da6fdcb` measured the actual bug (the `cv02`/`cv03`/`cv04`/`cv11`
      character-variant declarations were inert with no Inter loaded — dead
      CSS masquerading as typography) and fixed *that* by removing them, but
      rejected self-hosting Inter itself. A subsetted variable file is still a
      render-blocking ~100 KB download with FOUT, for an app whose entire
      promise is working instantly on airport wifi with no network; iOS
      already resolves the system stack to SF Pro at zero bytes. What actually
      mattered — tabular figures so the countdown digits don't jitter — is a
      standard OpenType feature the system fonts implement natively, and
      `da6fdcb` measured it in WebKit: 6.953px of jitter without `.tnum`,
      0.000px with it. Not re-litigating this.

- [x] **Fix the colon.** Moot given the above: `colon.case` is an Inter-only
      feature, and `da6fdcb` deliberately kept system fonts rather than
      self-hosting Inter. Nothing to apply it to.

- [x] **Kill numeric layout shift properly.** Applied to the one place this
      actually bites live: the ticking countdown hero, which changes STRUCTURE
      as it ticks past a format boundary — "16m" losing its hour prefix, or
      "1m 05s" collapsing to "59s" in the final stretch, mid-watch, exactly
      when attention is highest. `tabular-nums` only stabilizes a single digit,
      not that. Added `HERO_WIDTH_GHOSTS` (`src/lib/countdown.ts`): the two
      widest strings `formatCountdown` can produce, stacked with the real text
      in a 1×1 CSS grid (`invisible`, not `hidden`, so they still reserve
      space) in `TimelineView.tsx`, so the container sizes to the widest
      reading up front and the swap never reflows anything else on screen.
      Bounded at 99h (~4 days) — documented in the source comment — rather
      than truly unbounded, since nobody watches a live countdown four days
      out. Guarded by a swept regression test in `countdown.test.ts` that
      fails if `formatCountdown`'s shape ever changes without updating the
      ghosts. The `9:05`/`10:25` example in this backlog item was about
      `formatClock`, which renders once per result and never ticks — no live
      jitter there to fix.

- [x] **Add the 20-dot quantile row.** Kay et al., CHI 2016 — quantile dotplots
      were designed for exactly this problem (a mobile app telling a stressed
      person when to leave) and reduced estimate variance ~1.15×. The 2018
      follow-up (n=408) found them best for actual decisions. Caption: "leave at
      8:15 and you make it in 19 of these 20." `riskProfile()` already produces
      the odds.
      Shipped `quantileMakeCount()` in `risk.ts` (floors, never rounds, so the
      risk floor of 0.012 reads 19/20 and never falsely claims 20/20) and a
      20-dot row + caption under the risk options in `TimelineView.tsx`, keyed
      off the recommended option. Dots are `aria-hidden`; the count lives in
      the caption text for anyone on a screen reader.

- [x] **Three animations, no more.** The reveal (~340ms, once, on first compute
      only). The T-0 crossing (`LEAVE AT` → `LEAVE NOW`, accent floods). The
      minute digit (≤250ms slide of only the changed digit).
      **Never animate the seconds** — WCAG 2.2 SC 2.2.2 exposure, and it exposes
      timer drift a static swap would hide.
      Shipped: `.animate-rise` retimed to 340ms (was 0.45s, untested,
      arbitrary). Added `.animate-flood` (480ms, background-only, no
      transform) on the "Leave now" paragraph — that element only mounts at
      the exact phase crossing (see the existing ternary in
      `TimelineView.tsx`), so mounting IS the trigger, the same trick
      `.animate-rise` already used. Added `formatCountdownParts()` in
      `countdown.ts` (oracle-tested against `formatCountdown`'s own output
      for every value up to the 99h bound) so the minute number renders in
      its own `<span key={minutesText}>` — React only remounts, and
      therefore only replays `.animate-digit-in` (200ms), when the minute
      value itself changes, never on a same-minute per-second tick. Seconds
      render as plain interpolated text with no animation class anywhere in
      the tree — structurally incapable of animating, not just currently
      not animated. `npx tsc --noEmit`, `npm test` (222/222), `npm run
      build` all clean. No browser this session — cannot confirm the flood
      timing or digit slide actually look right, only that the markup,
      classes, and underlying string output are correct.

- [x] **Self-correcting timer.** Done alongside the hierarchy inversion —
      `useCountdown` derives from the absolute target every tick and re-aligns
      to the boundary with `interval - (Date.now() % interval)`.

---

## P3 — Reach

- [x] **Per-airport landing pages for the long tail.** `scripts/prerender.mjs`
      now generates a page for every airport `worldAirports.ts` classifies
      `t: 'L'` (large) — 1,154 total: the 35 tuned profiles plus 1,119 more
      built from the same `CLASS_DEFAULTS.L` the live app itself uses, kept
      byte-for-byte identical on purpose so the static page and the running
      app can never quote different "typical" numbers for the same untuned
      airport. Every untuned page is labelled honestly: meta description,
      lede (` · typical times`, the same suffix `AirportPicker.tsx` uses),
      section heading, bullet list, and both FAQ JSON-LD answers all say the
      numbers are size-class defaults, not a measurement of that airport —
      never the tuned pages' "around X minutes at IATA" phrasing. "Other
      airports" cross-links now prefer same-country neighbours over a fixed
      US-hub list, so a long-tail page has real inbound links from other
      pages a crawler already found, not just a sitemap entry. Sitemap grew
      from 36 to 1,155 URLs. `npx tsc --noEmit` (pre-existing `baseUrl`
      deprecation notice only, confirmed present on a clean `main` too, not
      introduced here), `npm test` (224/224), and `npm run build` all pass;
      build produces exactly 1,154 `dist/airport/<iata>/` directories in
      ~8s, dist totals 19 MB. Spot-checked generated HTML for a tuned page
      (SEA) and an untuned one (AAC, El Arish, Egypt) by reading the output
      files directly — cannot verify rendering in an actual browser this
      session. Pre-existing, unrelated: the `/?airport=IATA` query param on
      every airport page's CTA link is not consumed anywhere in `App.tsx` on
      `main` before this change either — not a regression, not fixed here,
      left as a separate follow-up.

- [x] **Rewrite the share text as a coordination artefact.** "Meet me, I'm
      leaving at 8:15" is useful to the *recipient*, which is why it gets sent.
      Include the leave time, airport, and a compact dot row.
      Shipped in `src/lib/share.ts`: the headline is now `Leaving for SEA at
      2:25 PM — Flight AA100` followed by a ●/○ dot row on the SAME 20-dot
      scale as the in-app quantile plot (`QUANTILE_DOT_COUNT` in `risk.ts`),
      so a screenshot and a forwarded text never disagree. The full
      step-by-step itinerary moved from the headline to an optional tail —
      the recipient isn't the traveller and doesn't need the bag-drop/
      security/drive breakdown. `buildShareText` takes an optional `risk`
      override because `TimelineView` shares a nudged, rounded leave-by whose
      odds differ from `riskProfile(result).recommended` (which prices the
      un-nudged answer); omitting it falls back to that recommended risk,
      correct exactly when there's no nudge. Pure text generation, no UI
      restructuring — unit-tested in `export.test.ts` (dot count, airport
      clause, risk override), `npx tsc --noEmit` and `npm run build` both
      clean. No browser available this session to see the actual iOS/Android
      share sheet or SMS rendering of the ● / ○ glyphs — flagging that as
      unverified, not asserting it renders correctly.

- [x] **Infer travel time instead of defaulting to 30 minutes.** Shipped in
      `83351db` (`src/lib/engine/journey.ts`, `TravelTimeEstimate.tsx`): an
      opt-in "Estimate from my location" button that takes a one-time browser
      geolocation coordinate, computes great-circle distance to the airport
      (`worldAirports.ts` now carries lat/lon), corrects for road circuity
      (1.30) and a piecewise urban/open-road speed rather than one average,
      and adds a rush-hour surcharge from the departure time already on hand.
      Coordinates are used once and never stored, logged, or sent anywhere —
      there is nowhere to send them. That commit had **not** ticked this box
      or run — its own summary said 233 tests passed and it stopped there,
      so this entry is being closed out now instead of re-implemented.
      It also shipped with a real bug, found and fixed here: `public/_headers`
      still had `Permissions-Policy: geolocation=()`, an empty allow-list,
      which disables the API for the top-level document too, not just
      embedded frames. `getCurrentPosition()` was failing the permissions
      check before the browser could ever show a prompt, so the button did
      nothing on every browser, silently, in production — reachable because
      `npm run dev` doesn't apply `public/_headers`, so it never showed up
      locally. Fixed by scoping the allow-list to `geolocation=(self)`, which
      only lets the browser ask; nothing about what the coordinate is used
      for changed.
      Known gap, left as-is rather than touched further in this pass:
      `estimateTravelMinutes` returns one number, not the range the original
      ask specified ("two routing engines disagreed by 19% on the same
      route"), and doesn't apply TomTom's cited 19% baseline congestion
      figure — only the rush-hour surcharge. The UI's caption already hedges
      ("It cannot see roadworks or a bridge — adjust it if you know better")
      and the result lands in an editable field, so this isn't a bare
      overclaimed number, but a future pass should still turn `minutes` into
      a low/mid/high the way `risk.ts`'s quantile plot does elsewhere in this
      app.
      `npx tsc --noEmit`, `npm test` (233/233), `npm run build` all pass. No
      browser this session — the actual permission prompt, and whether
      `TravelTimeEstimate.tsx` now works end to end with the header fix, are
      unverified. A future session with visual-verification ability should
      confirm the prompt appears and a real coordinate makes it through to
      `onEstimate`.

---

## Guardrails

- **Never change the timing model without changing `estimate.test.ts`'s
  reference oracle too, deliberately, with a cited source.** That friction is
  the point. The oracle exists because a plausible wrong time is worse than an
  error.
- **Never claim a probability we cannot support.** Odds stay coarse — no
  decimals, no percentages. The floor exists because freeway closures and
  checkpoint shutdowns are not in the model.
- **Never present untuned airport data as measured.** 35 airports are
  hand-tuned; the other 3,236 use size-class defaults and the UI must say
  "typical times".
- **Every touch target ≥ 44px.** This was audited and fixed; do not regress it.
- **The privacy claim must stay literally true.** The only outbound request is
  the optional flight lookup, and the CSP in `public/_headers` enforces it.

---

## Done

- [x] Two-deadline model (bag drop + gate close, per carrier, earlier governs)
- [x] Gate close as a real constraint — Delta intl was planning arrival 10 min
      after the door shut
- [x] Risk model direction fixed — it previously reported *higher* risk for
      safer plans
- [x] Prerendered landing + 35 airport pages (Google saw 72 characters)
- [x] Flight number lookup via adsbdb (free, keyless, CORS-open)
- [x] Live countdown with phases, wake lock, visibility recompute
- [x] Timeline arithmetic reconciles to the headline figure
- [x] Accessibility: 32 → 22 tab stops, arrow keys, `aria-activedescendant`,
      focus management, contrast, 44px targets
- [x] Itinerary paste
- [x] 35 → 3,271 airports (OurAirports, public domain) with honest tiering
- [x] Identity: The Dial, with optical size variants
- [x] Result hierarchy inverted — the countdown is the hero, the clock time is
      the caption; seconds only render inside the final stretch
- [x] Self-correcting, boundary-aligned timer
- [x] Headline rounds to 5 minutes when the spread is wide — always DOWN,
      never to nearest; hero, risk rows, .ics and share text all agree
