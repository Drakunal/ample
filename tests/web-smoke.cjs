// Run with Chromium and WebKit installed. Each engine gets a fresh browser profile.
const assert = require('node:assert/strict');
const path = require('node:path');
const { nest } = require('./iphone-fixtures');
const { chromium, webkit } = require(process.env.PW || 'playwright');

// Seed a v1 startup, not a file import. Read real browser storage across reloads.
async function exerciseReset(page, undo) {
  const state = () => page.evaluate(() => ({
    plan: JSON.parse(localStorage.getItem('nest.v1')),
    original: localStorage.getItem('nest.v1.pre-goals'),
    unreadable: localStorage.getItem('nest.v1.unreadable'),
    tour: localStorage.getItem('nest.tourDone')
  }));
  await page.evaluate(raw => {
    localStorage.setItem('nest.v1', raw);
    localStorage.setItem('nest.v1.unreadable', '{');
  }, nest);
  await page.reload();
  const before = await state();
  assert.equal(before.plan.version, 2);
  assert.equal(before.plan.entries.length, 1);
  assert.equal(before.original, nest);
  assert.equal(before.unreadable, '{');
  assert.equal(before.tour, '1');
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  assert.equal(await page.locator('#privacyLink, #privacyPolicy').count(), 0);
  // Respect the post-render tap guard before starting the two-step confirmation.
  await page.clock.fastForward(400);
  const reset = page.locator('[data-act=reset]');
  await reset.click();
  assert.equal(await reset.getAttribute('data-armed'), '1');
  assert.deepEqual(await state(), before);
  await reset.click();
  const after = await state();
  assert.deepEqual(after.plan.entries, []);
  assert.deepEqual(after.plan.goals, []);
  assert.equal(after.original, null);
  assert.equal(after.unreadable, null);
  if (undo) {
    await page.clock.fastForward(100);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
  }
  await page.reload();
  const reopened = await state();
  const expected = undo ? before.plan : after.plan;
  if (undo) assert.ok(reopened.plan.savedAt > after.plan.savedAt);
  else assert.equal(reopened.plan.savedAt, after.plan.savedAt);
  assert.deepEqual(reopened, { ...after, plan: { ...expected, savedAt: reopened.plan.savedAt } });
}

async function exercise(engine, viewport) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport, timezoneId: 'Asia/Kolkata', reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(10000);
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      const file = url.pathname.slice(1) || 'index.html';
      if (url.origin !== 'https://ample.test' || !/^(index\.html|app\.js|styles\.css|fonts\/[\w.-]+\.woff2)$/.test(file)) {
        return route.abort();
      }
      return route.fulfill({ path: path.join(__dirname, '../www', file) });
    });
    await page.clock.install({ time: new Date('2026-12-15T12:00:00+05:30') });
    const button = name => page.getByRole('button', { name, exact: true });
    const entries = () => page.evaluate(() => JSON.parse(localStorage.getItem('nest.v1'))?.entries ?? []);

    await page.goto('https://ample.test/');
    await button('Skip').click();
    assert.equal(await page.locator('body.ios, .system-body, #sheet.iphone').count(), 0);
    await button('Add spend').click();
    for (const digit of '480') await button(digit).click();
    const note = page.getByLabel('Note', { exact: true });
    await note.fill('Dinner');

    // Reject only the next ledger write. Retry must reach real browser storage.
    await page.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key !== 'nest.v1') return write.call(this, key, value);
        Storage.prototype.setItem = write;
        throw new DOMException('Synthetic failure', 'QuotaExceededError');
      };
    });
    await page.locator('#fSave').click();
    await page.locator('#spendError[role=alert]').waitFor();
    assert.deepEqual(await entries(), []);
    assert.equal(await note.inputValue(), 'Dinner');
    assert.equal(await page.locator('#fAmount').textContent(), '480');

    await button('Try again').click();
    await button('Undo').waitFor();
    const saved = await entries();
    assert.deepEqual(saved.map(e => [e.amount, e.note, e.itemId, e.date]), [[480, 'Dinner', 'other', '2026-12-15']]);
    await page.reload();
    await button('Activity').click();
    const row = page.locator('[data-act=edit]');
    await row.waitFor();
    assert.equal(await row.locator('small').textContent(), 'Dinner');
    assert.equal(await row.locator('.amt').textContent(), '₹480');
    assert.deepEqual(await entries(), saved);
    await exerciseReset(page, true);
    await exerciseReset(page, false);
    assert.deepEqual(errors, []);
    console.log(engine.name(), browser.version(), 'passed save failure, retry, legacy reset, Undo and reload');
  } finally {
    await browser.close();
  }
}

(async () => {
  await exercise(chromium, { width: 1280, height: 844 });
  await exercise(webkit, { width: 390, height: 844 });
})().catch(error => { console.error(error); process.exitCode = 1; });
