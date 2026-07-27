/**
 * Regression evidence for the terminal-state and announcement defects.
 *
 * There is no jsdom rig in this project, so these assertions run against a real
 * built artifact in WebKit. That is slower than a component test and better
 * evidence: it exercises the same engine iOS Safari uses, which is where every
 * defect this project has shipped was actually found.
 *
 *   node scripts/terminal-state-check.mjs [baseUrl]
 *
 * Exits non-zero if any criterion fails. Written BEFORE the fix and watched to
 * fail, so a later green run means something.
 */
import { webkit, devices } from 'playwright';

const BASE = process.argv[2] ?? 'http://localhost:5299';
const pad = (n) => String(n).padStart(2, '0');

const results = [];
const check = (id, name, ok, detail) => {
  results.push({ id, name, ok, detail });
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${id}. ${name}${detail ? ` — ${detail}` : ''}`);
};

/** Load the app and produce a plan for a departure `offsetMin` from now. */
async function planFor(ctx, offsetMin) {
  const p = await ctx.newPage();
  await p.goto(BASE, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#ftb-date', { timeout: 25000 });
  const d = new Date(Date.now() + offsetMin * 60000);
  await p.fill('#ftb-date', `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
  await p.fill('#ftb-time', `${pad(d.getHours())}:${pad(d.getMinutes())}`);
  await p.waitForTimeout(250);
  await p.getByRole('button', { name: /Show my timeline/ }).click();
  await p.waitForTimeout(900);
  return p;
}

/** Every clock time on the page, as minutes-from-now (negative = past). */
async function clockTimesRelativeToNow(p) {
  return p.evaluate(() => {
    const now = new Date();
    const out = [];
    for (const m of document.body.textContent.matchAll(/\b(\d{1,2}):(\d{2})\s?([AP]M)\b/g)) {
      let h = Number(m[1]) % 12;
      if (m[3] === 'PM') h += 12;
      const t = new Date(now);
      t.setHours(h, Number(m[2]), 0, 0);
      // A time far in the past is likelier tomorrow's; only flag the near past.
      out.push({ text: m[0], deltaMin: Math.round((t - now) / 60000) });
    }
    return out;
  });
}

const browser = await webkit.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'] });

// ---------------------------------------------------------------------------
// Piece A — a flight whose gate has already closed (departure 5 min out).
// ---------------------------------------------------------------------------
{
  const p = await planFor(ctx, 5);
  const text = await p.textContent('body');

  check(1, 'gate-closed hides the alternatives table',
    !/If you'd rather leave/i.test(text),
    /If you'd rather leave/i.test(text) ? 'alternatives still rendered' : '');

  const times = await clockTimesRelativeToNow(p);
  const past = times.filter((t) => t.deltaMin < -5 && t.deltaMin > -720);
  check(2, 'gate-closed shows no leave-time in the past',
    past.length === 0,
    past.length ? `${past.length} past times: ${past.slice(0, 4).map((t) => t.text).join(', ')}` : '');

  const saveIsAccent = await p.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => /save this trip/i.test(x.textContent));
    if (!b) return null;
    return getComputedStyle(b).backgroundColor;
  });
  const accent = await p.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
  check(3, 'gate-closed does not give "Save this trip" the urgency fill',
    saveIsAccent === null || !/255,\s*1[0-9]{2}/.test(saveIsAccent ?? ''),
    saveIsAccent ? `Save bg=${saveIsAccent} (--accent ${accent})` : 'button absent');

  check(4, 'gate-closed eyebrow does not say "Do not set off yet"',
    !/Do not set off yet/i.test(text),
    /Do not set off yet/i.test(text) ? 'eyebrow reads "Do not set off yet"' : '');

  await p.close();
}

// ---------------------------------------------------------------------------
// Piece A control — late but still reachable must be UNCHANGED.
// ---------------------------------------------------------------------------
{
  const p = await planFor(ctx, 90);
  const text = await p.textContent('body');
  check(5, 'late-but-reachable still says "Leave now" and keeps alternatives',
    /Leave now/.test(text) && /If you'd rather leave/i.test(text),
    `leaveNow=${/Leave now/.test(text)} alternatives=${/If you'd rather leave/i.test(text)}`);
  await p.close();
}

// ---------------------------------------------------------------------------
// Piece B — announcements in the final 15 minutes.
// ---------------------------------------------------------------------------
{
  // Departure ~2h10 out puts leave-by inside the imminent window.
  const p = await planFor(ctx, 132);
  const heroLive = await p.evaluate(() => {
    const el = [...document.querySelectorAll('[aria-live]')];
    return el.map((e) => ({
      live: e.getAttribute('aria-live'),
      atomic: e.getAttribute('aria-atomic'),
      srOnly: e.className.includes('sr-only'),
      sample: e.textContent.trim().slice(0, 60),
    }));
  });
  const noisyHero = heroLive.some((r) => !r.srOnly && /Leave in|Leave now|\d+m/.test(r.sample));
  check(6, 'the ticking hero is not inside a live region',
    !noisyHero,
    noisyHero ? `live regions: ${JSON.stringify(heroLive)}` : '');

  // Count how many times a live region's text changes in ~8s.
  const churn = await p.evaluate(async () => {
    const nodes = [...document.querySelectorAll('[aria-live]')];
    let changes = 0;
    const obs = nodes.map((n) => {
      const o = new MutationObserver(() => { changes++; });
      o.observe(n, { childList: true, characterData: true, subtree: true });
      return o;
    });
    await new Promise((r) => setTimeout(r, 8000));
    obs.forEach((o) => o.disconnect());
    return changes;
  });
  check(7, 'live regions do not churn every second (<=2 changes in 8s)',
    churn <= 2,
    `${churn} live-region mutations in 8s`);

  /*
   * Read the VISIBLE hero node, not document.body.
   *
   * The first cut of this check matched body text and found nothing, because
   * the hero reserves its widest reading in hidden ghost text — body.textContent
   * reads "Leave in99h 59m15m 00s11m 28s" with no word boundary before the real
   * value. That was a broken gate, not a broken app, and it was fixed here
   * rather than being allowed to indict working code.
   */
  const ticks = await p.evaluate(async () => {
    const visibleHero = () =>
      [...document.querySelectorAll('.text-hero')].find(
        (e) => e.offsetParent !== null && e.getAttribute('aria-hidden') !== 'true',
      );
    const seen = new Set();
    for (let i = 0; i < 6; i++) {
      const el = visibleHero();
      if (el) seen.add(el.textContent.trim());
      await new Promise((r) => setTimeout(r, 1000));
    }
    return seen.size;
  });
  check(8, 'the visible countdown still ticks every second',
    ticks >= 3,
    `${ticks} distinct readings in 6s`);

  await p.close();
}

await browser.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} criteria met`);
process.exit(failed.length ? 1 : 0);
