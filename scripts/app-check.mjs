/**
 * End-to-end check of the single-screen workback app against a served build.
 *
 *   npm run build && npx vite preview --port 5299 --strictPort &
 *   node scripts/app-check.mjs http://localhost:5299
 *
 * Runs in WebKit by default, the engine where this app's real defects have
 * been found. Set FTB_BROWSER=chromium (and optionally FTB_EXECUTABLE) to run
 * it elsewhere. Every date is derived from the clock at run time, so the
 * check does not rot when the calendar moves.
 */
import * as pw from 'playwright';

const URL = process.argv[2] ?? 'http://localhost:5199';
const engine = pw[process.env.FTB_BROWSER ?? 'webkit'];
const browser = await engine.launch(
  process.env.FTB_EXECUTABLE ? { executablePath: process.env.FTB_EXECUTABLE } : {},
);

let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed += 1;
};

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** A Friday at least a week out: a stable weekday for the peak-hour model. */
function nextFriday() {
  const d = new Date();
  d.setDate(d.getDate() + 7 + ((5 - d.getDay() + 7) % 7));
  return d;
}
const toMinutes = (clock) => {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(clock.trim());
  if (!m) return NaN;
  return ((Number(m[1]) % 12) + (m[3].toUpperCase() === 'PM' ? 12 : 0)) * 60 + Number(m[2]);
};

/** Enter a time the way a traveller does: hour, minute, then AM or PM. */
async function setTime(page, hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  await page.selectOption('#ftb-time', String(h % 12 === 0 ? 12 : h % 12));
  await page.selectOption('#ftb-time-minute', pad(m));
  await page.getByRole('button', { name: h >= 12 ? 'PM' : 'AM', exact: true }).click();
}

const errors = [];
async function open(viewport, path = '/') {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(URL + path);
  await page.waitForSelector('#ftb-time');
  return { context, page };
}
const leaveBy = (page) => page.locator('[data-testid="leave-by"]').first();
const planRows = (page) => page.locator('#ftb-plan-title').locator('xpath=ancestor::section').locator('ol > li');

// --- 1. phone: empty state, live answer, arithmetic ---------------------------
{
  const { context, page } = await open({ width: 390, height: 844 });

  check('empty state shows before a time is entered',
    (await page.getByText('Your workback plan appears here').count()) === 1 &&
    (await leaveBy(page).count()) === 0);

  await page.fill('#ftb-date', iso(nextFriday()));
  await page.selectOption('#ftb-time', '2');
  check('an hour alone is not enough: AM or PM is never guessed', (await leaveBy(page).count()) === 0);
  await page.selectOption('#ftb-time-minute', '30');
  await page.getByRole('button', { name: 'PM', exact: true }).click();
  await leaveBy(page).waitFor();
  const standard = (await leaveBy(page).innerText()).trim();
  check('the answer appears with no submit button', /^\d{1,2}:\d{2}\s(AM|PM)$/.test(standard), standard);

  const rows = planRows(page);
  const first = (await rows.first().innerText()).trim();
  const last = (await rows.last().innerText()).trim();
  check('first row of the plan is the headline time', first.startsWith(standard), first.split('\n')[0]);
  check('last row of the plan is the departure', last.startsWith('2:30 PM') && /departs/.test(last));

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check('no horizontal overflow at 390px', overflow <= 0, `${overflow}px`);

  // --- 2. cushion moves the answer the right way ------------------------------
  await page.getByRole('radio', { name: 'Extra safe' }).click();
  const safe = (await leaveBy(page).innerText()).trim();
  await page.getByRole('radio', { name: 'Tight' }).click();
  const tight = (await leaveBy(page).innerText()).trim();
  check('more cushion leaves earlier, less cushion leaves later',
    toMinutes(safe) < toMinutes(standard) && toMinutes(standard) < toMinutes(tight),
    `${safe} < ${standard} < ${tight}`);
  await page.getByRole('radio', { name: 'Standard' }).click();

  // --- 2b. the PreCheck shortcut beside the flight ---------------------------
  const securityRow = page.getByRole('button', { name: /^Security/ });
  await page.getByRole('switch', { name: 'TSA PreCheck' }).first().click();
  const pre = (await leaveBy(page).innerText()).trim();
  check('PreCheck shortcut never makes the leave time earlier', toMinutes(pre) >= toMinutes(standard),
    `${pre} vs ${standard}`);
  check('PreCheck shortcut and the Security line stay in step',
    /PreCheck/.test(await securityRow.innerText()));
  await page.getByRole('switch', { name: 'TSA PreCheck' }).first().click();
  check('turning PreCheck off restores the plan',
    (await leaveBy(page).innerText()).trim() === standard && /Standard line/.test(await securityRow.innerText()));

  // --- 3. a setting changes the plan and its own summary ----------------------
  const bagsRow = page.getByRole('button', { name: /^Bags/ });
  check('bags row states what the plan assumes', /No checked bags/.test(await bagsRow.innerText()));
  check('no bag-drop step without a checked bag', (await page.getByText('Check bags').count()) === 0);
  await bagsRow.click();
  await page.getByRole('button', { name: 'Increase checked bags' }).click();
  check('adding a checked bag adds the bag-drop step and its deadline',
    (await page.getByText('Check bags').count()) === 1 &&
    (await page.getByText(/Bag drop closes/).count()) === 1);
  check('bags row summary follows the change', /1 checked bag/.test(await bagsRow.innerText()));
  const withBag = (await leaveBy(page).innerText()).trim();
  check('a checked bag never makes the leave time later', toMinutes(withBag) <= toMinutes(standard),
    `${withBag} vs ${standard}`);

  // --- 4. the answer follows you down the page --------------------------------
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const bar = page.getByRole('button', { name: /View plan/ });
  await bar.waitFor({ timeout: 3000 }).catch(() => {});
  check('sticky bar repeats the headline while editing settings',
    (await bar.count()) === 1 && (await bar.innerText()).includes(withBag));

  // --- 5. save, reload, reopen ------------------------------------------------
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole('button', { name: 'Save trip' }).click();
  await page.getByRole('button', { name: 'Saved', exact: true }).waitFor();
  await page.reload();
  await page.waitForSelector('#ftb-time');
  await page.getByRole('button', { name: /Saved trips \(1\)/ }).click();
  await page.getByText(withBag).first().click();
  await leaveBy(page).waitFor();
  check('a saved trip reopens to the same leave time',
    (await leaveBy(page).innerText()).trim() === withBag);

  await context.close();
}

// --- 6. a flight whose gate has closed stops selling the trip -----------------
{
  const { context, page } = await open({ width: 390, height: 844 });
  const soon = new Date(Date.now() + 5 * 60000);
  if (soon.getDate() === new Date().getDate()) {
    await page.fill('#ftb-date', iso(soon));
    await setTime(page, `${pad(soon.getHours())}:${pad(soon.getMinutes())}`);
    await page.getByText('Your workback plan').waitFor();
    check('gate-closed state replaces the leave time',
      (await leaveBy(page).count()) === 0 && (await page.getByText('This flight has gone').count()) >= 1);
    check('gate-closed state hides the cushion control',
      (await page.getByText('How much cushion?').count()) === 0);
  } else {
    console.log('SKIP  gate-closed checks (run within five minutes of midnight)');
  }
  await context.close();
}

// --- 7. a legacy quick trip still opens, exactly as saved --------------------
{
  const { context, page } = await open({ width: 390, height: 844 });
  const day = nextFriday();
  await page.evaluate((date) => {
    localStorage.setItem('ftb.trips.v1', JSON.stringify([{
      id: 'legacy', title: 'Legacy trip', mode: 'quick',
      departsAt: new Date(`${date}T12:00:00`).toISOString(),
      leaveBy: new Date(`${date}T10:00:00`).toISOString(),
      flightNumber: null, originAirportIata: null,
      createdAt: new Date().toISOString(), nudgeMinutes: 0,
      input: { departureDate: date, departureTime: '12:00', bufferLevel: 6 },
    }]));
  }, iso(day));
  await page.reload();
  await page.waitForSelector('#ftb-time');
  await page.getByRole('button', { name: /Saved trips \(1\)/ }).click();
  await page.getByText('Legacy trip').click();
  await leaveBy(page).waitFor();
  const legacy = (await leaveBy(page).innerText()).trim();
  check('legacy quick trip opens without a crash', /^\d{1,2}:\d{2}\s(AM|PM)$/.test(legacy), legacy);
  check('legacy trip keeps its original cushion until edited',
    (await page.getByText(/keeps its original cushion/).count()) === 1);
  await context.close();
}

// --- 8. desktop layout and the airport deep link ------------------------------
{
  const { context, page } = await open({ width: 1280, height: 900 }, '/?airport=SEA');
  check('airport page links preselect the airport', (await page.getByText(/Seattle/).count()) >= 1);
  await page.fill('#ftb-date', iso(nextFriday()));
  await setTime(page, '14:30');
  await leaveBy(page).waitFor();
  const flight = await page.locator('#ftb-flight-title').boundingBox();
  const plan = await page.locator('#ftb-plan-title').boundingBox();
  const settings = await page.locator('#ftb-settings-title').boundingBox();
  check('desktop shows the flight and the plan side by side', plan.x > flight.x + 300 && plan.y < 400);
  check('desktop keeps settings directly under the flight card',
    Math.abs(settings.x - flight.x) < 40 && settings.y < 700, `settings at y=${Math.round(settings.y)}`);
  await context.close();
}

check('no uncaught page errors', errors.length === 0, errors.join(' | '));

await browser.close();
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
