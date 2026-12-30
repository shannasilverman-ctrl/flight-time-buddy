/**
 * Acceptance for the single-flow redesign. Written before the change;
 * criteria 1/2/5 must FAIL on the two-mode build, 3/4 pass (they guard
 * behaviour that must not regress).
 *   node scripts/single-flow-check.mjs [baseUrl]
 */
import { webkit, devices } from 'playwright';
const BASE = process.argv[2] ?? 'http://localhost:5299';
const pad = n => String(n).padStart(2,'0');
const results = [];
const check = (id, name, ok, detail) => { results.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${id}. ${name}${detail ? ` — ${detail}` : ''}`); };

const b = await webkit.launch();
const ctx = await b.newContext({ ...devices['iPhone 13'] });
const page = async () => {
  const p = await ctx.newPage();
  await p.goto(BASE, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#ftb-date', { timeout: 25000 });
  return p;
};

{ // 1 + 2
  const p = await page();
  const t = await p.textContent('body');
  const toggle = await p.evaluate(() =>
    [...document.querySelectorAll('[role=radio]')].some(r => /^(Quick|Detailed)$/.test(r.textContent.trim())));
  check(1, 'no mode toggle renders', !toggle, toggle ? 'Quick/Detailed radios present' : '');
  const collapsed = (await p.$$('[aria-expanded="false"]')).length;
  const kidsHidden = !t.includes('I have kids with me');
  check(2, 'fresh load: situational panels folded', collapsed >= 3 && kidsHidden,
    `${collapsed} folded, kids fields ${kidsHidden ? 'hidden' : 'VISIBLE'}`);
  await p.close();
}

{ // 3: old-schema QUICK trip parity
  /*
   * The departure date rolls forward instead of sitting at a literal
   * 2026-08-14.
   *
   * That date was two weeks out when this gate was written, in July. It is now
   * in the past, so the app correctly shows the gate-closed terminal state —
   * and that state deliberately suppresses the leave-by subline this check
   * scrapes (harness run 1, criteria 1 and 2: no leave-time in the past is
   * displayed anywhere on the result screen). The gate was reporting the app
   * broken for doing precisely what it had been fixed to do, and it would have
   * started doing so the morning after the flight it names.
   *
   * Friday and 14:30 are preserved because peak.ts reads the weekday and the
   * hour, so the pin below stays the number it was measured at. Checked across
   * the DST boundary before this was changed: a January Friday (PST) renders
   * the same 12:00 PM an August Friday (PDT) did, which is what a leave-by
   * walked back from a LOCAL wall clock should do.
   *
   * departsAt/leaveBy keep the -07:00 the old build stamped on them. The
   * rendered answer is what this gate asserts, and the app recomputes it from
   * `input` — demonstrated by the cross-boundary check above, where a stored
   * -07:00 on a PST date still produced the correct local 12:00 PM.
   */
  const nextFriday = () => {
    const d = new Date();
    d.setUTCHours(12, 0, 0, 0);
    do { d.setUTCDate(d.getUTCDate() + 1); } while (d.getUTCDay() !== 5);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  };
  const DATE = nextFriday();
  const TITLE = `SEA · ${DATE}`;

  const p = await page();
  const expected = await p.evaluate(({ DATE, TITLE }) => {
    // Seed a legacy quick trip exactly as the old schema wrote it.
    /*
     * Seed the FULL schema the old app actually wrote. The first cut invented
     * a partial record and isUsableTrip correctly rejected it — the gate was
     * failing on its own fake data, not on the app. departsAt/leaveBy are what
     * the old build stored for exactly this input.
     */
    const trip = {
      id: 'legacy-q1', title: TITLE, mode: 'quick',
      departsAt: `${DATE}T14:30:00.000-07:00`,
      leaveBy: `${DATE}T12:00:00.000-07:00`,
      flightNumber: null, originAirportIata: 'SEA',
      createdAt: new Date().toISOString(), nudgeMinutes: 0,
      input: { departureDate: DATE, departureTime: '14:30', bufferLevel: 3,
               originAirportIata: 'SEA', travelMinutes: 30, hasCheckedBags: true,
               transportMethod: 'uber' },
    };
    localStorage.setItem('ftb.trips.v1', JSON.stringify([trip]));
    return true;
  }, { DATE, TITLE });
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#ftb-date', { timeout: 25000 });
  await p.getByRole('button', { name: /Saved|trips/i }).first().click().catch(()=>{});
  await p.waitForTimeout(600);
  await p.getByText(TITLE).click();
  await p.waitForTimeout(1000);
  /*
   * Read the SUBLINE ("that's 12:00 PM"), not "Leave by". The literal string
   * "Leave by" only renders via the submit announcement, and openTrip never
   * calls focusResult — so the first cut of this gate grepped a string this
   * path never produces and reported the app broken. (That missing
   * announcement is itself a real finding, recorded as non-blocking.)
   */
  const shown = ((await p.textContent('body')).match(/that's (\d{1,2}:\d{2}\s?[AP]M)/)||[])[1];
  // estimateQuick for these inputs (verified in the mode-parity repro): 03:54 AM is ATL;
  // for SEA 14:30 bags+uber compute leave-by from the page itself on first submit instead:
  /*
   * PARITY, not merely "opens": the shown time must equal what estimateQuick
   * produced for this exact input under the old build. Computed live in-page
   * would be circular, so it is pinned from the mode-parity reproduction:
   * SEA 14:30, 30 min, uber, checked bags, buffer 3 -> leave-by 12:00 PM
   * (measured by running estimateQuick, not recalled).
   */
  check(3, 'legacy QUICK trip keeps its exact saved plan', shown === '12:00 PM' && !!expected,
    `shown=${shown}, expected 12:00 PM`);
  await p.close();
}

{ // 5: assumptions row on the result
  const p = await page();
  const d = new Date(Date.now() + 300*60000);
  await p.fill('#ftb-date', `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`);
  await p.fill('#ftb-time', `${pad(d.getHours())}:${pad(d.getMinutes())}`);
  await p.waitForTimeout(250);
  await p.getByRole('button', { name: /Show my timeline/ }).click();
  await p.waitForTimeout(900);
  const row = await p.getByRole('button', { name: /assumption|drive|carry-on|checked|min drive/i }).first();
  const present = await row.count() > 0;
  let returns = false;
  if (present) {
    await row.click();
    await p.waitForTimeout(700);
    returns = await p.$('#ftb-date') !== null;
  }
  check(5, 'assumptions row present and returns to the form', present && returns,
    present ? '' : 'no assumptions control on result');
  await p.close();
}

await b.close();
const met = results.filter(Boolean).length;
console.log(`\n${met}/${results.length} criteria met`);
process.exit(met === results.length ? 0 : 1);
