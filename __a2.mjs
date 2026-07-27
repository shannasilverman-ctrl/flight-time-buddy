import { webkit, devices } from 'playwright';
const b = await webkit.launch();
const p = await (await b.newContext({ ...devices['iPhone 13'] })).newPage();
await p.goto('https://flighttimebuddy.com', { waitUntil: 'domcontentloaded' });
await p.waitForSelector('#ftb-date', { timeout: 25000 });
const off = Number(process.argv[2] || 133);
const d = new Date(Date.now() + off*60000);
const pad = n => String(n).padStart(2,'0');
await p.fill('#ftb-date', `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`);
await p.fill('#ftb-time', `${pad(d.getHours())}:${pad(d.getMinutes())}`);
await p.getByRole('button', { name: /Show my timeline/i }).click();
await p.waitForTimeout(1500);
const info = await p.evaluate(() => {
  const el = document.querySelector('div[aria-live="polite"][aria-atomic="true"]');
  if (!el) return {found:false};
  return {found:true, html: el.outerHTML.slice(0,600), text: el.innerText};
});
console.log(off, JSON.stringify(info,null,1));
await b.close();
