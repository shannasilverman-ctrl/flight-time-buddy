/**
 * Screenshot the app in REAL WebKit at iPhone dimensions.
 *
 * Chrome's device emulation renders native form controls (date, time, select)
 * with Blink's own metrics, which are materially narrower than WebKit's. Two
 * separate layout bugs shipped to a real iPhone because they were invisible in
 * emulated Chrome — an overlapping date/time row, and a hint overlay stacked on
 * a native placeholder.
 *
 * This is the same engine family iOS Safari runs, so those differences show up
 * here. It is NOT a substitute for the real device — iOS draws its own wheel
 * pickers and applies safe-area insets that desktop WebKit does not — but it
 * catches the engine-level CSS and intrinsic-sizing differences that Blink
 * hides completely.
 *
 *   node scripts/webkit-shot.mjs <url> [outfile]
 */
import { webkit, devices } from 'playwright';

const url = process.argv[2] ?? 'http://localhost:5199';
const out = process.argv[3] ?? 'webkit-shot.png';

const browser = await webkit.launch();
const context = await browser.newContext({
  ...devices['iPhone 13'],
  colorScheme: 'dark',
});
const page = await context.newPage();
await page.goto(url, { waitUntil: 'networkidle' });

// Fill enough to exercise the fields that broke.
const when = new Date();
when.setDate(when.getDate() + 14);
await page.fill('#ftb-date', when.toISOString().slice(0, 10)).catch(() => {});
await page.selectOption('#ftb-time', '2').catch(() => {});
await page.selectOption('#ftb-time-minute', '30').catch(() => {});
await page.getByRole('button', { name: 'PM', exact: true }).click().catch(() => {});
await page.waitForTimeout(400);

/*
 * Overlap detection: the reported iPhone bug was two controls sharing pixels.
 * A screenshot alone would not prove their absence, so assert on geometry.
 */
const overlaps = await page.evaluate(() => {
  const boxes = [...document.querySelectorAll('input, select, button, .seg-item')]
    .map((el) => ({ el: el.id || el.className || el.tagName, r: el.getBoundingClientRect() }))
    .filter((b) => b.r.width > 0 && b.r.height > 0);
  const hits = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i].r;
      const b = boxes[j].r;
      const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      // Ignore nesting (a control legitimately inside another element).
      if (ox > 2 && oy > 2 && !(a.left <= b.left && a.right >= b.right && a.top <= b.top && a.bottom >= b.bottom)
          && !(b.left <= a.left && b.right >= a.right && b.top <= a.top && b.bottom >= a.bottom)) {
        hits.push(`${boxes[i].el} ⇄ ${boxes[j].el} (${Math.round(ox)}x${Math.round(oy)}px)`);
      }
    }
  }
  return hits;
});

const overflowsX = await page.evaluate(
  () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
);

await page.screenshot({ path: out, fullPage: false });
await browser.close();

console.log(`webkit: wrote ${out}`);
console.log(`horizontal overflow: ${overflowsX ? 'YES — page scrolls sideways' : 'no'}`);
console.log(overlaps.length ? `OVERLAPS (${overlaps.length}):\n  ${overlaps.join('\n  ')}` : 'overlaps: none');
