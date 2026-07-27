/**
 * Acceptance checks for the second batch of upheld audit findings.
 *
 * Written BEFORE the fixes and watched to fail, so a green run means something.
 * Runs against a real built artifact in WebKit because this project has no
 * component-test rig, and because every defect it has actually shipped was
 * found in a real engine rather than in jsdom.
 *
 *   node scripts/audit-batch2-check.mjs [baseUrl]
 */
import { webkit, devices } from 'playwright';

const BASE = process.argv[2] ?? 'http://localhost:5299';
const pad = (n) => String(n).padStart(2, '0');
const results = [];
const check = (id, name, ok, detail) => {
  results.push({ id, ok });
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${id}. ${name}${detail ? ` — ${detail}` : ''}`);
};

/** WCAG relative-luminance contrast, computed in-page from rendered colours. */
const CONTRAST_FN = `(fg, bg) => {
  const lum = (c) => {
    const [r,g,b] = c.match(/\\d+(\\.\\d+)?/g).slice(0,3).map(Number).map(v => {
      v /= 255; return v <= 0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4);
    });
    return 0.2126*r + 0.7152*g + 0.0722*b;
  };
  const a = lum(fg), b2 = lum(bg);
  return +(((Math.max(a,b2)+0.05)/(Math.min(a,b2)+0.05)).toFixed(2));
}`;

const browser = await webkit.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'] });

async function open(mode) {
  const p = await ctx.newPage();
  await p.goto(BASE, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#ftb-date', { timeout: 25000 });
  /*
   * Navigation only: the Quick/Detailed toggle no longer exists — there is one
   * form, so "detailed" needs no click. Every assertion below is unchanged.
   */
  void mode;
  return p;
}

// ── Piece A: the app must not say untrue things ────────────────────────────
{
  /*
   * Checks 1/2 rewritten after the single-flow redesign: the panel-less Quick
   * mode these guarded against NO LONGER EXISTS. The invariant they protected
   * survives in a stronger form — the "Opens the ... questions below" promise
   * may only render on a page that actually contains those panels.
   */
  const d = await open('detailed');
  const dt = await d.textContent('body');
  const promises = /Opens the (kids|accessibility) questions below/.test(dt);
  const panels = (await d.$$('[aria-expanded]')).length >= 3;
  check(1, 'the "Opens the..." promise renders only where its panels exist',
    promises === panels, `promise=${promises}, panels=${panels}`);
  check(2, 'the single form carries the situational panels', panels, '');
  await d.close();

  // Odds shown for the recommended option must agree with the dotplot.
  const p = await open('quick');
  const dd = new Date(Date.now() + 200 * 60000);
  await p.fill('#ftb-date', `${dd.getFullYear()}-${pad(dd.getMonth() + 1)}-${pad(dd.getDate())}`);
  await p.fill('#ftb-time', `${pad(dd.getHours())}:${pad(dd.getMinutes())}`);
  await p.waitForTimeout(250);
  await p.getByRole('button', { name: /Show my timeline/ }).click();
  await p.waitForTimeout(900);
  /*
   * Read the RECOMMENDED row specifically.
   *
   * The first cut fell back to the first "about 1 in N" anywhere on the page,
   * which can be the Tight or Relaxed row — so it compared one option's odds
   * against the dotplot for another and reported agreement that was never
   * tested. A gate that passes for the wrong reason is worse than none.
   */
  const rowText = await p.evaluate(() => {
    const el = [...document.querySelectorAll('*')].find(
      (e) => e.children.length === 0 && /^Recommended$/.test(e.textContent.trim()));
    let n = el;
    for (let i = 0; i < 4 && n; i++, n = n.parentElement) {
      const m = n.textContent.match(/1 in (\d+)/);
      if (m) return n.textContent.replace(/\s+/g, ' ').trim();
    }
    return null;
  });
  const t = await p.textContent('body');
  const row = rowText ? rowText.match(/1 in (\d+)/) : null;
  const dot = t.match(/make it in (\d+) of these (\d+)/);
  let agree = null, detail = 'could not read both figures';
  if (row && dot) {
    const rowLate = 1 / Number(row[1]);                       // P(late) from the row
    const dotLate = 1 - Number(dot[1]) / Number(dot[2]);      // P(late) from the dots
    const gap = Math.abs(rowLate - dotLate) / Math.max(rowLate, dotLate);
    agree = gap <= 0.15;
    detail = `row 1-in-${row[1]} (${(rowLate * 100).toFixed(1)}%) vs dots ${dot[1]}/${dot[2]} (${(dotLate * 100).toFixed(1)}%) — ${(gap * 100).toFixed(0)}% apart`;
  }
  check(3, 'risk row and dotplot agree on the same option', agree === true, detail);
  await p.close();
}

// ── Piece B: hidden state must announce itself ─────────────────────────────
{
  const p = await open('detailed');
  await p.getByRole('radio', { name: /Doing this with kids/ }).click();
  await p.waitForTimeout(700);
  /*
   * ACTUALLY SET a value before collapsing.
   *
   * The first cut collapsed straight after picking the vibe — but vibes no
   * longer write facts (batch-1 fix #3), so the panel was EMPTY and an
   * empty-looking header was the correct rendering. The gate was demanding a
   * summary of values that did not exist. Toggle kids on first, so the panel
   * genuinely holds state worth minutes.
   */
  await p.getByRole('switch', { name: /I have kids with me/i }).click()
    .catch(() => p.getByText('I have kids with me').click());
  await p.waitForTimeout(500);
  // Collapse the panel that now holds values.
  const header = p.getByRole('button', { name: /Travelling with kids/ });
  await header.click();
  await p.waitForTimeout(500);
  const withValues = (await header.textContent() ?? '').replace(/\s+/g, ' ').trim();
  const fieldsGone = !(await p.textContent('body')).includes('I have kids with me');
  await p.close();

  /*
   * Compare against the SAME header with NO values set.
   *
   * The first cut looked for /car seat/ in the collapsed header and passed —
   * on the static hint text "Strollers, car seats and the pace kids actually
   * move at.", which is present whether or not the panel holds anything. It
   * reported the defect fixed while the header was still byte-identical to the
   * empty state. Differencing the two states cannot be fooled that way.
   */
  const q = await open('detailed');
  const emptyHeader = (await q.getByRole('button', { name: /Travelling with kids/ }).textContent() ?? '')
    .replace(/\s+/g, ' ').trim();
  await q.close();

  check(4, 'a collapsed panel holding values says so in its header',
    fieldsGone && withValues !== emptyHeader,
    withValues === emptyHeader
      ? `identical to the empty state: ${JSON.stringify(withValues.slice(0, 70))}`
      : `with values: ${JSON.stringify(withValues.slice(0, 70))}`);
}

// ── Piece C: accessibility ─────────────────────────────────────────────────
{
  const p = await open('quick');
  const group = await p.evaluate(() => {
    const g = [...document.querySelectorAll('[role=radiogroup]')].find((x) =>
      /Running for the gate/.test(x.textContent));
    if (!g) return null;
    const radios = [...g.querySelectorAll('[role=radio]')];
    return {
      label: g.getAttribute('aria-label'),
      tabindexes: radios.map((r) => r.getAttribute('tabindex')),
      heading: document.body.textContent.includes('How much breathing room'),
    };
  });
  const stops = group ? group.tabindexes.filter((t) => t !== '-1').length : -1;
  check(5, 'vibe group is ONE tab stop, not six',
    stops === 1, group ? `tabindexes: ${JSON.stringify(group.tabindexes)}` : 'group not found');

  check(6, 'vibe group accessible name matches its visible heading',
    !!group && /breathing room/i.test(group.label ?? ''),
    `aria-label = ${JSON.stringify(group?.label)}`);

  // Arrow keys must move the selection.
  const moved = await p.evaluate(async () => {
    const g = [...document.querySelectorAll('[role=radiogroup]')].find((x) =>
      /Running for the gate/.test(x.textContent));
    const radios = [...g.querySelectorAll('[role=radio]')];
    const before = radios.findIndex((r) => r.getAttribute('aria-checked') === 'true');
    radios[before].focus();
    radios[before].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await new Promise((r) => setTimeout(r, 300));
    const after = [...g.querySelectorAll('[role=radio]')].findIndex(
      (r) => r.getAttribute('aria-checked') === 'true');
    return { before, after };
  });
  check(7, 'arrow keys move selection in the vibe group',
    moved.after !== moved.before, `checked ${moved.before} -> ${moved.after}`);

  const ratio = await p.evaluate(`(async () => {
    const contrast = ${CONTRAST_FN};
    const g = [...document.querySelectorAll('[role=radiogroup]')].find(x => /Running for the gate/.test(x.textContent));
    const sel = [...g.querySelectorAll('[role=radio]')].find(r => r.getAttribute('aria-checked') === 'true');
    const title = sel.querySelector('span > span') ?? sel;
    return contrast(getComputedStyle(title).color, getComputedStyle(sel).backgroundColor);
  })()`);
  check(8, 'selected vibe title clears 4.5:1', ratio >= 4.5, `${ratio}:1`);

  const box = await p.$('input[placeholder*="SFO"]');
  await box.fill('SF');
  await p.waitForTimeout(1200);
  const nested = await p.evaluate(() =>
    [...document.querySelectorAll('[role=option]')]
      .filter((o) => o.querySelector('button, a[href], input, select, textarea')).length);
  check(9, 'listbox options contain no focusable descendants',
    nested === 0, `${nested} options wrap a focusable element`);
  await p.close();
}

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} criteria met`);
process.exit(failed.length ? 1 : 0);
