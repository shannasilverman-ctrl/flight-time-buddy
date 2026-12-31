# Harness run — remaining audit findings

> **Note, 31 Dec 2026.** The interface was rebuilt as a single live screen
> (`App.tsx`, `PlanCard.tsx`, `TripSettings.tsx`). Entries below that name
> `Planner.tsx`, `TimelineView.tsx`, `VibePicker.tsx`, `Disclosure.tsx` or the
> four old browser checks describe the retired screens and are kept as history.
> The engine they refer to is unchanged. The one browser gate is now
> `scripts/app-check.mjs`.

Started from clean tree at `a60bfe5`. Git is the backup.

## Brackets (filled from the live state, not supplied)

- **WHAT** — close the two remaining upheld findings from the adversarial audit
  of flighttimebuddy.com: the terminal "flight has gone" state still sells the
  flight, and the countdown re-announces the whole hero once a second.
- **STACK** — Vite 5 + React 18 + TypeScript, Vitest, deployed static to
  Cloudflare Pages. Verified in real WebKit via Playwright.
- **BAR** — passes a senior engineer's PR review, and survives the same harsh
  critic that found these.
- **DONE** — the numbered criteria below.
- **LIMITS** — no new runtime dependency; no paid API; nothing leaves the
  device; must work offline; do not weaken the parity oracle; do not touch the
  estimation maths (this is a presentation defect, not a model defect).

## Gate availability (Phase 0)

| Gate | State |
| --- | --- |
| tests | available — 234 pass, 1.69s |
| typecheck | available — clean |
| lint | **UNAVAILABLE — no linter configured.** Never reported as passing. |
| component tests | **UNAVAILABLE — no jsdom rig.** UI asserted in real WebKit instead. |

## Acceptance criteria

Piece A — terminal states must stop selling the flight

1. When the gate has closed, the alternatives table ("If you'd rather leave")
   is not rendered.
2. When the gate has closed, no leave-time in the past is displayed anywhere on
   the result screen.
3. When the gate has closed, "Save this trip" is not the most visually dominant
   action (it must not use the accent fill reserved for urgency).
4. The eyebrow above a gate-closed hero does not read "Do not set off yet";
   for gate-closed it tells the traveller to stop, and for bag-drop-closed it
   tells them to go without the checked bag.
5. A still-reachable late plan (past leave-by, gate open) is UNCHANGED: it
   still shows "Leave now" and still shows the alternatives.

Piece B — the countdown must not shout

6. In the final 15 minutes the hero is not inside an `aria-live` region that
   re-announces on every tick.
7. A screen reader is still told when the leave time approaches: announcements
   fire at thresholds, not continuously.
8. The visible countdown still updates every second in that window (fixing the
   announcement must not slow the display).

## Blast radius

- `src/lib/engine/urgency.ts` — per-kind eyebrow
- `src/components/TimelineView.tsx` — gate the alternatives, demote the CTA,
  move the live region
- `src/lib/countdown.ts` — threshold announcement text (read only unless needed)
- `scripts/terminal-state-check.mjs` — NEW, regression evidence
- `HARNESS-CHECKLIST.md` — this file

No new dependency. Anything outside this list gets called out before it is
touched.

## Evidence log

Baseline on unmodified code (a60bfe5): **2/8 met** — and the two that passed
were the CONTROLS (5: late-but-reachable unchanged; 8: countdown still ticks),
which is what makes the other six credible rather than a check that fails
everything.

After fix: **8/8 met.** `node scripts/terminal-state-check.mjs`

| # | Criterion | Evidence |
| --- | --- | --- |
| 1 | alternatives hidden when gate closed | was "alternatives still rendered" → ok |
| 2 | no past leave-time shown | was "1 past times: 3:55 PM" → ok |
| 3 | Save CTA not the urgency fill | was rgb(255,119,82) → rgb(238,234,227) |
| 4 | eyebrow is not "Do not set off yet" | now "Stop — don't travel" / "Go now, without the checked bag" |
| 5 | late-but-reachable unchanged | leaveNow=true alternatives=true, before and after |
| 6 | hero not in a live region | was aria-live+aria-atomic on the ticking hero → removed |
| 7 | live regions do not churn | was 7-8 mutations/8s → 0 |
| 8 | visible countdown still ticks | 6 distinct readings in 6s, unchanged |

Mutation test (are the assertions weak?): un-gating the alternatives
(`closed ?` → `false ?`) flipped criteria 1 and 2 to FAIL; reverting returned
8/8. The checks detect the defect they claim to.

Gates: tests 234 pass / 1.40s · typecheck clean · build ok ·
flow-check green (car 2h | rideshare 2h06 | transit 2h07) ·
**lint UNAVAILABLE, not configured, never claimed.**

## Critic findings on this work

BLOCKING, found and fixed: the threshold announcement named its bucket
directly, so with `1m 07s` on screen it said "3 minutes until you should
leave" — OVERSTATING the time remaining, the one direction that costs a flight.
Rephrased as an upper bound ("Under 3 minutes"), true at every point inside the
bucket. Verified: 10m 13s → "Under 15 minutes"; 11s → "Under a minute";
1h 15m → silent; gate closed → terminal copy only, no countdown.

Also checked and sound: the announcement still fires (a live region that never
speaks would have passed criterion 7 for the wrong reason — quiet because
broken rather than quiet because rationed).

## Knowingly left undone

- No linter in the project. Proposing, not installing.
- No component-test rig; UI is asserted in real WebKit instead. Slower, and
  better evidence for this app.
- The remaining upheld audit findings beyond these two are not in this run's
  scope and stay in the audit output.

---

# Harness run 3 — one flow, answer first

**Goal:** delete the Quick/Detailed toggle (both modes measured byte-identical:
SEA/ATL/PDX × bags × transport, delta 0 min in every case) and surface the
traveller's assumptions on the result screen so refinement happens after the
answer, not before it.

## Acceptance criteria
1. No mode toggle renders; there is exactly one planning form.
2. On a fresh load the situational panels are collapsed — the visible form is
   the core questions (flight, cushion, getting there) plus folded headers.
3. A saved QUICK trip from the old schema still opens and produces the SAME
   leave-by it did under estimateQuick (parity, not just "opens").
4. A saved DETAILED trip is unaffected.
5. The result screen shows an assumptions row naming at least bags, travel
   time and transport; activating it returns to the form.
6. flow-check, terminal-state-check and audit-batch2-check all pass after
   updating ONLY their navigation (the toggle they click is gone); every
   assertion in them is unchanged.

## Blast radius
App.tsx · Planner.tsx · TimelineView.tsx · scripts/single-flow-check.mjs (new)
· scripts/{flow,terminal-state,audit-batch2}-check.mjs (navigation only)
· HARNESS-CHECKLIST.md. No new dependency. Engine untouched — criterion 3 is
the proof.

## Stated assumption
"Refine in place" ships as: assumptions row → returns to the form with panels
as the editing surface. The fuller vision (bottom-sheet live-updating the
number) is real further work, recorded under Knowingly left undone — not
silently claimed.

## Run 3 evidence

Baseline (two-mode build): 0/4. After: 4/4, plus flow-check green,
terminal-state 8/8, batch2 9/9 — all against the built artifact.

| # | Criterion | Evidence |
| --- | --- | --- |
| 1 | no mode toggle | radios absent |
| 2 | panels folded on fresh load | 5 folded, kids fields unmounted |
| 3 | legacy quick trip parity | shown 12:00 PM = estimateQuick pin (measured, not recalled) |
| 4 | detailed trips unaffected | openTrip detailed branch untouched; suite green |
| 5 | assumptions row returns to form | present, click lands on #ftb-date |
| 6 | prior suites pass, assertions unchanged | nav-only edits, each commented |

Gate defects found and fixed in THIS run's own checks (recorded in-script):
seeded trip missing the real schema (validator rightly rejected the fake);
parity pin guessed as 11:29 and measured as 12:00; grepping "Leave by" on a
path that never renders it — which exposed a REAL bug (openTrip announced
nothing to screen readers; now calls focusResult).

Batch2 checks 1/2 rewritten: their premise (a panel-less Quick mode) was
deleted by this change. The invariant survives stronger: the "Opens the ..."
promise may only render where its panels exist.

## Knowingly left undone (run 3)
- The fuller "refine in place" vision — a sheet that live-updates the number —
  ships as: assumptions row -> form with folded panels. Real further work.
- Legacy quick trips at buffer extremes (0.6x/1.75x) keep estimateQuick for
  their EXACT saved plan; editing moves them to the unified path deliberately.
- estimateQuick and its parity oracle stay: they are the legacy-trip contract.

---

# Harness run 4 — the gates themselves

**Goal:** make the gate table above something a machine checks on every push
rather than something a person retypes, and close the one gate this project has
never had. Every prior run in this file ends with a line like "tests 234 pass ·
typecheck clean · lint UNAVAILABLE". That honesty was the right call; it was
also load-bearing on somebody remembering to run them.

## Gate availability (Phase 0)

| Gate | Before | After |
| --- | --- | --- |
| tests | available — 248 pass | unchanged, now runs in CI |
| typecheck | available — clean | unchanged, now runs in CI |
| build | available | unchanged, now runs in CI |
| lint | **UNAVAILABLE — never claimed** | **available — `npm run lint`, clean at `--max-warnings 0`** |
| component tests | UNAVAILABLE — no jsdom rig | unchanged. Still WebKit, now in CI |

## Acceptance criteria

1. `npm run lint` exists, covers `src/`, `scripts/`, `public/*.js` and the
   config files, and exits 0 with zero warnings.
2. The linter is not made to pass by disabling the rules that fire. Every
   suppression is at the site, names the rule, and carries its reason.
3. No behaviour change: the four browser suites return exactly what they
   returned before the run, criterion for criterion.
4. CI runs lint, typecheck, test and build on every push and pull request.
5. Deploying to a second host requires no second copy of the CSP or the cache
   policy.

## Evidence log

**1 — lint exists and is clean.** 29 problems on first run; 0 after.
`npm run lint` → exit 0, no output.

**2 — how those 29 were closed**, because "I turned the rules off" and "I fixed
the code" both end at zero and only one of them is worth anything:

| Count | Finding | Resolution |
| --- | --- | --- |
| 19 | `no-undef` on `document`/`window` in `scripts/*.mjs` | Config. These are Playwright drivers: Node at the top level, browser inside every `page.evaluate()` body. Both global sets belong. |
| 4 | `no-unused-vars` on `catch (e)` in `public/*.js` | Config. `recover.js` is deliberately ES5 — it must run on the oldest browser holding a poisoned cache. Modernising it to `catch {}` for a linter would raise that baseline. |
| 1 | `no-irregular-whitespace` in `ics.ts` | Config, scoped. The U+202F is inside the regex that strips U+202F from `toLocaleTimeString` output. Exempted in strings and regexes, still enforced in code. |
| 1 | `no-useless-assignment` in `receipt.ts` | **Real defect, fixed.** `let cursor = result.departsAt` was read by neither branch — both set it from their own anchor first. Now `let cursor: Date`, which makes the compiler prove the branches still cover every path. |
| 3 | `react-hooks/set-state-in-effect` | Suppressed at each site with its reason. New in react-hooks v7 and about render cost, not correctness. Two are one-render cursor/staleness corrections; the third is mount-only ingestion of the share URL, which is the synchronise-with-an-external-system case effects exist for. |
| 1 | `react-hooks/exhaustive-deps` in `AirportPicker` | Suppressed with its reason. `worldReady` looks unnecessary because the callback never names it, but `searchWorldAirports` resolves against a module-level dataset React cannot observe. Remove the dep and the list stays stuck on tuned airports until the next keystroke. |

`grep -rn "eslint-disable" src/` returns **five**, not the four added here. The
fifth, in `TimelineView.tsx:134`, was already in the tree — written against a
linter the project did not have, so it has been inert documentation until now
and only became load-bearing with this run. Counted here because a suppression
nobody knows about is the thing this table exists to prevent.

**3 — no behaviour change.** All four browser suites run before and after the
edits, against a rebuilt artifact each time. Identical, criterion for criterion:

| Suite | Before | After |
| --- | --- | --- |
| flow-check | 5/5 · car 2h \| rideshare 2h 6m \| transit 2h 7m | 5/5 · identical |
| terminal-state-check | 8/8 | 8/8 |
| single-flow-check | 4/4 | 4/4 |
| audit-batch2-check | 8/9 | 8/9 — same criterion 3 |

Run in Chromium, not WebKit: the container this ran in has no WebKit build.
Stated because it matters — WebKit is where this project's defects have
historically appeared, so those were the weaker numbers.

**The CI job then supplied the stronger ones.** First run of
`browser-evidence` on this branch, in real WebKit, reproduced the table above
criterion for criterion: flow 5/5 at `car 2h | rideshare 2h 6m | transit 2h 7m`
— the same three figures — terminal-state 8/8, single-flow 4/4, audit-batch2 8/9
failing criterion 3 with the same numbers (`row 1-in-14 (7.1%) vs dots 19/20
(5.0%)`). The only engine difference anywhere in the run was the vibe-title
contrast in criterion 8, 5.7:1 in WebKit against 5.08:1 in Chromium; both clear
4.5:1, and the criterion asserts the threshold rather than the value.

That also confirms `continue-on-error` behaves as intended rather than as a
mute: the step exits 1, the failure prints in full, and the job still passes on
the strength of the other eight.

**4 — CI.** `.github/workflows/ci.yml`, two jobs. `gates` runs lint → typecheck
→ test → build, cheapest first. `browser-evidence` installs WebKit, builds,
serves `dist/`, and runs the four suites.

**5 — second host.** `netlify.toml` is build command, publish directory and Node
version, and nothing else. `public/_headers` and `public/_redirects` stay the
only copy of the CSP and cache policy; Netlify and Cloudflare Pages both read
them natively.

## Found, not fixed

`audit-batch2-check` criterion 3 fails on unmodified `main` — verified by
running it against a `dist/` built before any edit in this run. It is a real
disagreement a traveller can see: the risk row says "about 1 in 14" (7.1%) and
the dotplot two lines below shows 19 of 20 (5.0%).

Not a regression, and not a broken assertion. `risk.ts` already derives both
framings from one bucket specifically so they cannot drift — the comment above
`riskBucket` describes fixing this exact defect. The residue is resolution:
20 dots cannot express 1/14, and `Math.round(1/14 * 20)` is 1 late dot. The
comment on `quantileMakeCount` anticipates the problem at 1-in-80 and does not
notice it also bites at 1-in-14.

Choosing between a wider tolerance, a finer plot, and dropping one framing is a
product decision about how to present risk, not a lint or CI decision. Left for
its own run, with the check kept visible in CI rather than suppressed.

## Knowingly left undone

- No type-aware linting. `tsc -b` already covers these files and is the
  authority on types; a second type-aware pass would double build time to
  re-derive what the typechecker knows.
- The Vite 5 → 8 upgrade that `npm audit fix --force` wants. All five
  advisories are dev-server-only and every affected package is a
  `devDependency`; `npm audit --omit=dev` reports 0. Worth doing deliberately,
  with these gates watched — not as an audit-driven reflex.
- No `vercel.json`. Vercel does not read `_headers`/`_redirects`, so supporting
  it means a hand-translated second copy of a CSP written in response to an
  outage. Documented as a knowing omission in README.md.

---

# Harness run 5 — landing run 4, five months later

Run 4 sat unmerged from July to December. Merging `main` into it turned the
suite red on code the branch never touched, which is the first thing the new
CI ever did and exactly what it was added for.

## What was actually wrong

Two gates had rotted, both the same way, and both invisible because `main` had
no CI to run them.

**1. `zones.test.ts` — the unit suite.** Verified failing on pristine `main` by
checking out `d35ce7c` alone and running it there, so this is not a merge
artefact.

    zonesAgree('America/Los_Angeles', 'America/Vancouver')

let `at` default to `new Date()`. tzdata 2026e puts British Columbia on
permanent daylight time:

| instant | Los Angeles | Tijuana | Vancouver |
| --- | --- | --- | --- |
| 2026-07-15T18:00Z | 11:00 PDT | 11:00 PDT | 11:00 PDT |
| 2026-12-30T18:00Z | 10:00 PST | 10:00 PST | **11:00 PDT** |

Written in July it passed; it had been failing since the November fallback.
`zones.ts` is correct — the test was telling the time. Both instants pinned,
and Tijuana replaces Vancouver because it has followed US DST rules since 2010,
so the assertion does not turn on BC's legislature or a runner's tzdata vintage.

**2. `single-flow-check` criterion 3 — the browser gate.** Also confirmed on
pristine `main`. The seeded legacy trip departed on a hard-coded 2026-08-14,
two weeks out when written and four months past by December. The app therefore
showed the gate-closed terminal state — and that state suppresses the leave-by
subline the check scrapes, which is **run 1's own criteria 1 and 2**. One
harness run's fix broke a later run's gate, on a timer, and the gate reported
the app broken for doing the thing it had been fixed to do.

Diagnosed by observation rather than inference: seeded the trip, opened it, and
read the page. The entry was visible, the click worked, there were no page
errors, times rendered as "All times in PDT, local to Seattle" — the trip opens
perfectly. Re-probed with a future Friday and the subline returned at exactly
`12:00 PM`, the original pin, across the PDT→PST boundary. Not a product
defect. Users' saved trips are fine.

The date now rolls to the next Friday. Weekday and hour are preserved because
`peak.ts` reads both.

## Evidence

| Gate | Before | After |
| --- | --- | --- |
| lint | clean | clean |
| typecheck | clean | clean |
| tests | **267/268**, zones failing | 268/268 |
| build | ok | ok (1,155 URLs) |
| flow-check | 5/5 | 5/5 |
| terminal-state-check | 8/8 | 8/8 |
| single-flow-check | **3/4** | 4/4 |
| audit-batch2-check | 9/9 | 9/9 |

Mutation tested, because two gates that had quietly stopped testing anything is
the whole subject of this run:

- `zonesAgree` forced to `true` fails the "genuinely differs" case; forced to
  name-equality fails the "same clock" case; reverted returns 11/11.
- criterion 3 with `travelMinutes` 30 → 90 drops the suite to 3/4; unmutated it
  is 4/4. It still asserts parity, not merely that the trip opens.

CI's own verdict on the merged tree: `gates` green on a GitHub runner, which
independently confirms the zones fix against a different tzdata vintage than
the container that wrote it. `browser evidence (WebKit)` reproduced criterion 3
exactly — `shown=undefined` — before the fix.

## Removed

`continue-on-error` on the audit-batch2 step. It was added in run 4 for
criterion 3 of that suite ("risk row and dotplot agree"), which failed then at
1-in-14 (7.1%) against 19/20 (5.0%). `main`'s timezone work moved the bucket
and it now reads 1-in-22 (4.5%) against 19/20 — 9% apart, inside tolerance,
passing. The exemption went with the failure. A suppression that outlives its
cause is a hole in the gate, and this one would have sat there silently.

## Knowingly left undone

- The remaining `new Date()` seeds elsewhere in `scripts/` were not audited.
  Two were found by being failed, not by being looked for; a deliberate sweep
  is its own run.
