# Production-readiness prompt — portable version

A prompt to paste into any code chat to get this repo's treatment applied to
that project. Lives here because it needs to live somewhere durable; it is not
about Flight Time Buddy specifically.

---

## Why not the usual template

The widely-circulated version of this prompt opens by naming a stack:

> Use Next.js (App Router), TypeScript, and Tailwind CSS. Use a lightweight,
> autoprovisioned SQL/PostgreSQL database.

That works for a greenfield project and is actively harmful on an existing one.
Pointed at this repo it would have prescribed a Postgres database for an app
whose entire premise is that no server sees your itinerary, and a Next.js
rewrite of a tested Vite build that is already live. The stack line is the first
thing to delete.

The rule underneath: **the project tells you the stack, not the prompt.** A
production-readiness pass finds the gap between what a project claims and what
it can prove, and closes it. It does not relitigate architecture.

---

## The prompt

Copy from here. Fill the three bracketed fields; delete any section that does
not apply.

> Act as a senior engineer doing a production-readiness pass on this repository.
>
> **Project:** [ONE LINE — what it does and who for]
> **Deployment target:** [WHERE IT RUNS, or "not deployed yet"]
> **Out of bounds:** [WHAT NOT TO TOUCH — the parts you'd revert on sight]
>
> ### Phase 1 — read before writing
>
> Before changing anything, establish what is actually here: the real stack and
> versions, what the README claims, what tests exist and whether they pass, how
> it builds, how it deploys. Then run every gate you can find — install, lint,
> typecheck, test, build — and report what each one really did. If a gate does
> not exist, say it does not exist. Do not describe a missing gate as passing,
> and do not describe a gate you did not run as green.
>
> Tell me what you found before you start fixing. If the request conflicts with
> the project's design, say so and stop rather than resolving it silently.
>
> ### Phase 2 — close the gaps
>
> Work on the real gaps you found, in this order. Skip any that are already
> covered — an unnecessary change is a cost, not a deliverable.
>
> 1. **Gates that do not exist.** Add the missing one — usually a linter or CI.
>    Configure it to genuinely pass. If a rule fires on existing code, either
>    fix the code or suppress it *at the site* with a comment naming the rule
>    and the reason. Never make a gate pass by switching off the rules that
>    caught something; that converts a real signal into a green checkmark and is
>    worse than having no gate.
> 2. **Continuous integration.** Every gate that passes locally runs on every
>    push and pull request, cheapest first.
> 3. **Deployment.** One-click for at least one host. Do not duplicate
>    configuration that already exists in a form the host reads natively —
>    two copies of a security header policy will drift, and silently.
> 4. **Dependency advisories.** Separate what reaches production from what does
>    not. A dev-server CVE in a static-site build is not a production
>    vulnerability; report it as what it is, and do not take a breaking major
>    upgrade to clear an advisory that nothing is exposed to.
> 5. **Dead weight.** Scratch files, unreferenced scripts, stale docs.
>
> ### Phase 3 — prove it
>
> For every change, show the before and after. Re-run the full gate set at the
> end and paste the real output.
>
> If the project has its own verification scripts, run them before *and* after
> your changes and show that the results are identical — that is what makes
> "no behaviour change" a measurement instead of a hope. If you cannot run
> something (missing browser, no credentials, no network), say so explicitly
> and say what weaker evidence you substituted.
>
> If you find a pre-existing bug, do not fix it silently and do not fold it into
> unrelated work. Report it with the evidence: what fails, the exact numbers,
> where it lives, whether it predates your changes, and what fixing it would
> require. Then leave it for its own change unless I say otherwise.
>
> ### Rules
>
> - Complete code only. No placeholders, no TODOs, no elided snippets.
> - Do not change behaviour while hardening. If a fix requires a behaviour
>   change, stop and tell me.
> - Report honestly. A failing gate reported accurately is worth more to me than
>   a green one I cannot trust. End with what you did **not** do and why.

---

## Filled in for this repo

The three fields, as they were answered here:

- **Project** — Flight Time Buddy. Works backwards from a flight to the minute
  you should leave home. Static, no account, no backend, everything in the
  browser.
- **Deployment target** — Cloudflare Pages, live at flighttimebuddy.com.
- **Out of bounds** — the estimation model in `src/lib/engine/` and its parity
  oracle in `estimate.test.ts`. Structure may change; numbers may not.

What that produced is recorded in `HARNESS-CHECKLIST.md` under "Harness run 4 —
the gates themselves": four gate findings fixed in config, one real dead store
fixed in code, four suppressions each carrying its reason, CI added, a second
host made one-click, and one pre-existing defect reported rather than absorbed.

---

## Adapting it

**A project with no tests at all.** Add "Phase 1.5 — write a characterisation
test for the behaviour you are about to protect, and watch it fail before you
make it pass." Without that, Phase 3 has nothing to compare against.

**A project mid-migration.** Add the migration's current state to *Out of
bounds*, explicitly. Half-migrated code looks like a bug to anyone who does not
know a migration is running, and a hardening pass will helpfully "fix" it back.

**A greenfield project.** Then the original stack-first template is fine — that
is the case it was written for. Keep Phase 3 regardless: the habit of proving a
claim rather than asserting it is the part that transfers.
