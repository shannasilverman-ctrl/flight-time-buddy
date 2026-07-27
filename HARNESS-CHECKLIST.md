# Harness run — remaining audit findings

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
