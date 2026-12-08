// Slice 3 walkthrough: alerts, dispatch batching, payments, reconcile, cash handover.
// Expects a fresh DEMO_MODE server (see npm run e2e). Safe to run after walkthrough.cjs.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const BASE = process.env.BASE_URL || 'http://localhost:3111';
const DIR = process.env.E2E_OUT || '.tmp/e2e'; fs.mkdirSync(DIR, { recursive: true });
(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  const step = (m) => console.log('ok -', m);
  const bannerText = async () => (await page.locator('.banner').allTextContents()).join(' | ');

  // 1. the three money alerts show on the list
  await page.goto(`${BASE}/en/admin`);
  const alerts = await page.locator('section[aria-label=alerts]').textContent();
  assert.match(alerts, /1 UPI payments waiting/); assert.match(alerts, /1 technicians hold more cash/); assert.match(alerts, /1 finished jobs unpaid/);
  step('alerts: old unreconciled UPI, cash over limit, unpaid > 48h');

  // 2. dispatch: schedule two Alair jobs on one day -> batch hint
  await page.goto(`${BASE}/en/admin/dispatch`);
  assert.ok((await page.textContent('main')).includes('Not scheduled yet')); step('dispatch lists unscheduled jobs');
  const alairJobs = page.locator('a:has-text("Sample Customer B"), a:has-text("Test Customer")');
  assert.ok((await alairJobs.count()) >= 1);
  await page.goto(`${BASE}/en/admin/new`);
  await page.fill('input[name=customerName]', 'Batch Customer'); await page.fill('input[name=phone]', '9000000088');
  await page.selectOption('select[name=serviceId]', { label: /Printer/.test('Printer') ? await page.locator('select[name=serviceId] option').filter({ hasText: 'Printer' }).first().textContent() : '' });
  await page.selectOption('select[name=zoneId]', await page.locator('select[name=zoneId] option').filter({ hasText: 'Alair' }).first().getAttribute('value'));
  await page.fill('input[name=village]', 'Batch Village'); await page.fill('input[name=when]', '2026-12-21T10:00'); await page.check('input[name=consent]');
  await page.click('button[type=submit]'); await page.waitForURL(/bookings\/b0000000/);
  step('created a scheduled Alair job');
  await page.goto(`${BASE}/en/admin`); await page.click('a.card:has-text("Sample Customer B")'); await page.waitForURL(/bookings\//);
  await page.fill('input[name=when]', '2026-12-21T15:00'); await page.click('button:has-text("Save time")');
  await page.waitForSelector('ol.timeline li:has-text("rescheduled")'); step('rescheduled seeded job; change appears in the timeline');
  await page.goto(`${BASE}/en/admin/dispatch`);
  const day = page.locator('section[aria-label="2026-12-21"]');
  assert.ok((await day.textContent()).includes('2 jobs in Alair: do them on one trip')); step('two Alair jobs on one day -> "do them on one trip"');
  await page.screenshot({ path: `${DIR}/s3-dispatch.png`, fullPage: true });

  // 3. pay off the completed job: overpay rejected, then UPI + cash
  await page.goto(`${BASE}/en/admin`); await page.click('a.card:has-text("Sample Customer D")'); await page.waitForURL(/bookings\//);
  assert.ok((await page.textContent('main')).includes('Balance due')); 
  await page.fill('input[name=amount]', '99999'); await page.fill('input[name=utr]', 'UTRE2E000001');
  await page.click('button:has-text("Save payment")'); await page.waitForSelector('.banner');
  assert.match(await bannerText(), /exceeds balance due/); step('overpayment rejected with a clear message');
  await page.fill('input[name=amount]', '200'); await page.fill('input[name=utr]', '');
  await page.click('button:has-text("Save payment")');
  await page.waitForFunction(() => /UPI reference/.test(document.querySelector('.banner')?.textContent ?? ''));
  assert.match(await bannerText(), /UPI reference/); step('UPI payment without a reference is refused');
  await page.fill('input[name=amount]', '200'); await page.fill('input[name=utr]', 'UTRE2E000001');
  await page.click('button:has-text("Save payment")'); await page.waitForSelector('dd:has-text("₹200")');
  step('UPI part payment recorded (₹200)');
  await page.selectOption('select[name=method]', 'cash'); await page.fill('input[name=amount]', '300');
  await page.click('button:has-text("Save payment")'); await page.waitForSelector('.chip.paid');
  assert.ok((await page.textContent('main')).includes('Fully paid')); step('cash for the rest -> booking auto-moves to Paid');

  // 4. reconcile: two pending (old demo payment + new one); the old one is flagged
  await page.goto(`${BASE}/en/admin/reconcile`);
  assert.match(await page.textContent('h1'), /\(2\)/); assert.ok((await page.textContent('main')).includes('Waiting over 24 hours')); step('reconcile lists 2 pending; the 80h-old one is flagged');
  await page.locator('.card', { hasText: 'UTRDEMO000001' }).locator('button:has-text("Matched")').click();
  await page.waitForFunction(() => /\(1\)/.test(document.querySelector('h1').textContent)); step('marking one as matched leaves 1 pending');
  await page.locator('.card', { hasText: 'UTRE2E000001' }).locator('button:has-text("Matched")').click();
  await page.waitForFunction(() => /\(0\)/.test(document.querySelector('h1').textContent));
  assert.ok((await page.textContent('main')).includes('Nothing waiting')); step('reconcile queue empties');

  // 5. cash: Tech One over the limit; excessive handover rejected; full handover clears it
  await page.goto(`${BASE}/en/admin/cash`);
  const t1 = page.locator('.card', { hasText: 'Tech One' });
  assert.ok((await t1.textContent()).includes('Over the limit')); assert.ok((await t1.textContent()).includes('Holding: ₹5,200')); step('Tech One flagged: holding ₹5,200 vs ₹5,000 limit');
  await t1.locator('input[name=amount]').fill('9999'); await t1.locator('button').click(); await page.waitForSelector('.banner');
  assert.match(await bannerText(), /exceeds cash held/); step('handover above cash held is rejected');
  await page.locator('.card', { hasText: 'Tech One' }).locator('button').click(); // default amount = full holding
  await page.waitForFunction(() => [...document.querySelectorAll('.card')].some((c) => c.textContent.includes('Tech One') && c.textContent.includes('Holding: ₹0')));
  assert.ok(!(await page.textContent('main')).includes('Over the limit')); step('full handover clears the warning');
  await page.screenshot({ path: `${DIR}/s3-cash.png`, fullPage: true });

  // 6. all three alerts are gone
  await page.goto(`${BASE}/en/admin`);
  assert.equal(await page.locator('section[aria-label=alerts]').count(), 0); step('alerts strip disappears when everything is settled');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, 'overflow ' + overflow); step('no horizontal scroll');
  assert.deepEqual(problems, [], problems.join('\n')); step('no console or page errors');
  await browser.close();
  console.log('SLICE 3 WALKTHROUGH PASSED');
})().catch((e) => { console.error('SLICE 3 FAILED:', e.message); process.exit(1); });
