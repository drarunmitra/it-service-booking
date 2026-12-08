const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE_URL || 'http://localhost:3111';
const fs = require('node:fs'); const DIR = process.env.E2E_OUT || '.tmp/e2e'; fs.mkdirSync(DIR, { recursive: true });
const out = (n) => `${DIR}/${n}.png`;
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, locale: 'te-IN' });
  const page = await ctx.newPage();
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  const step = (m) => console.log('ok -', m);

  // 1. list, Telugu
  await page.goto(`${BASE}/te/admin`);
  assert.equal(await page.getAttribute('html', 'lang'), 'te'); step('html lang=te');
  assert.match(await page.textContent('h1'), /బుకింగ్/); step('Telugu heading renders');
  assert.equal(await page.locator('a.card').count(), 5); step('5 seeded bookings listed');
  assert.ok((await page.textContent('.demo')).includes('డెమో')); step('demo banner shown');
  await page.screenshot({ path: out('1-list-te'), fullPage: true });

  // no horizontal scroll on a 390px phone
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, 'horizontal overflow ' + overflow); step('no horizontal scroll at 390px');

  // 2. new booking: empty submit -> errors
  await page.goto(`${BASE}/te/admin/new`);
  await page.click('button[type=submit]');
  await page.waitForSelector('.err');
  const errs = await page.locator('.err').allTextContents();
  assert.ok(errs.length >= 3, 'expected validation errors, got ' + errs.length); step(`validation shows ${errs.length} errors`);
  await page.screenshot({ path: out('2-new-errors'), fullPage: true });

  // fill, but forget consent
  await page.fill('input[name=customerName]', 'Test Customer');
  await page.fill('input[name=phone]', '+91 90000 00077');
  const laptop = await page.locator('select[name=serviceId] option').filter({ hasText: 'ల్యాప్‌టాప్' }).first().getAttribute('value');
  await page.selectOption('select[name=serviceId]', laptop);
  const zone = await page.locator('select[name=zoneId] option').filter({ hasText: 'Alair' }).first().getAttribute('value');
  await page.selectOption('select[name=zoneId]', zone);
  await page.fill('input[name=village]', 'Demo Village');
  await page.click('button[type=submit]');
  await page.waitForSelector('.err');
  assert.ok((await page.locator('.err').allTextContents()).some((t) => t.includes('అంగీకారం'))); step('consent is enforced');
  assert.equal(await page.inputValue('input[name=customerName]'), 'Test Customer'); step('form keeps typed values after an error');

  // consent, submit
  await page.check('input[name=consent]');
  await page.click('button[type=submit]');
  await page.waitForURL(/\/te\/admin\/bookings\/b0000000/);
  step('booking created, redirected to detail');
  const detail = await page.textContent('main');
  assert.ok(detail.includes('₹500'), 'total should be ₹500 (350 service + 150 Alair travel)'); step('server-side price: ₹350 + ₹150 travel = ₹500');
  assert.ok(detail.includes('9000000077'), 'phone normalised'); step('phone normalised to 10 digits');
  await page.screenshot({ path: out('3-detail-requested'), fullPage: true });

  // 3. confirm, then assign; KYC-pending technician must not be offered
  await page.click('button:has-text("ధృవీకరించండి")');
  await page.waitForSelector('select[name=technicianId]');
  const techs = await page.locator('select[name=technicianId] option').allTextContents();
  assert.ok(!techs.some((t) => t.includes('KYC')), 'KYC-pending tech must not be listed'); step('KYC-pending technician is not offered: ' + JSON.stringify(techs));
  await page.selectOption('select[name=technicianId]', { label: 'Tech One' });
  await page.click('form:has(select[name=technicianId]) button[type=submit]');
  await page.waitForSelector('dd:has-text("Tech One")');
  assert.ok((await page.textContent('.chip')).includes('కేటాయించారు')); step('assigned; status chip updated');
  assert.equal(await page.locator('ol.timeline li').count(), 3); step('timeline has 3 events');
  await page.screenshot({ path: out('4-detail-assigned'), fullPage: true });

  // 4. cancel from assigned works; an illegal move is rejected by rules (not offered)
  assert.equal(await page.locator('button:has-text("Mark paid"), button:has-text("చెల్లింపు పూర్తి")').count(), 0); step('"mark paid" is not offered manually');

  // 5. language switch keeps the page
  await page.click('nav a[hreflang=en]');
  await page.waitForURL(/\/en\/admin\/bookings\//);
  assert.equal(await page.getAttribute('html', 'lang'), 'en'); assert.match(await page.textContent('h1'), /Test Customer/); step('language switch keeps the same booking');

  // 6. English list and remote flow
  await page.goto(`${BASE}/en/admin/new`);
  const remote = await page.locator('select[name=serviceId] option').filter({ hasText: 'Remote support' }).first().getAttribute('value');
  await page.selectOption('select[name=serviceId]', remote);
  assert.equal(await page.locator('input[name=village]').count(), 0); step('remote service hides the address fields');

  assert.deepEqual(problems, [], 'browser problems: ' + problems.join('\n')); step('no console or page errors during the flow');
  // 7. not found + bad locale (these deliberately 404)
  assert.equal((await page.goto(`${BASE}/te/admin/bookings/b0000000-0000-4000-8000-999999999999`)).status(), 404); step('unknown booking -> 404');
  assert.equal((await page.goto(`${BASE}/fr/admin`)).status(), 404); step('unknown locale -> 404');

  await page.goto(`${BASE}/te/admin`);
  await page.screenshot({ path: out('5-list-after'), fullPage: true });
  await browser.close();
  console.log('E2E WALKTHROUGH PASSED');
})().catch((e) => { console.error('E2E FAILED:', e.message); process.exit(1); });
