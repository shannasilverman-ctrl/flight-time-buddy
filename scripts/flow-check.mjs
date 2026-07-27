/**
 * End-to-end flow assertions in real WebKit.
 *
 * The unit tests cover the engine, and scripts/webkit-shot.mjs covers layout.
 * Neither covers the path a traveller actually walks: fill the form, press the
 * button, read the answer. Two defects this session lived exactly there — a
 * feature wired into estimateDetailed but not estimateQuick (the default mode),
 * and a control that rendered but was invisible. Both passed every unit test.
 *
 *   node scripts/flow-check.mjs [url]
 *
 * Exits non-zero if an expected relationship does not hold.
 */
import { webkit, devices } from 'playwright';
const URL = process.argv[2] ?? 'http://localhost:5199';
const b = await webkit.launch();
const ctx = await b.newContext({ ...devices['iPhone 13'] });
const p = await ctx.newPage();
const read = async (mode) => {
  await p.goto(URL, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Quick', exact: true }).click().catch(()=>{});
  await p.fill('#ftb-date', '2026-08-14');
  await p.fill('#ftb-time', '12:30');
  await p.getByRole('radio', { name: mode, exact: true }).click();
  await p.waitForTimeout(250);
  await p.getByRole('button', { name: /Show my timeline/ }).click();
  await p.waitForTimeout(700);
  const t = await p.textContent('body');
  return {
    lead: (t.match(/Door to departure\s*([0-9hm\s]+)/) || [])[1]?.trim(),
    waitStep: t.includes('Wait for your ride'),
  };
};
const car = await read('My car');
const ride = await read('Rideshare');
const transit = await read('Transit');
await b.close();

const mins = (s) => {
  const h = /(\d+)h/.exec(s ?? '');
  const m = /(\d+)m/.exec(s ?? '');
  return (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0);
};

const checks = [
  ['car shows no ride wait', car.waitStep === false],
  ['rideshare shows a ride wait', ride.waitStep === true],
  ['transit shows a ride wait', transit.waitStep === true],
  ['rideshare leaves earlier than driving', mins(ride.lead) > mins(car.lead)],
  ['transit leaves earliest of the three', mins(transit.lead) >= mins(ride.lead)],
];

let failed = 0;
for (const [name, ok] of checks) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) failed++;
}
console.log(`\ncar ${car.lead} | rideshare ${ride.lead} | transit ${transit.lead}`);
process.exit(failed ? 1 : 0);
