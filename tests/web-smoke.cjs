// Run with Chromium and WebKit installed. Each engine gets a fresh browser profile.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium, webkit } = require(process.env.PW || 'playwright');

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
    assert.deepEqual(errors, []);
    console.log(engine.name(), browser.version(), 'passed save failure, retry and reload');
  } finally {
    await browser.close();
  }
}

(async () => {
  await exercise(chromium, { width: 1280, height: 844 });
  await exercise(webkit, { width: 390, height: 844 });
})().catch(error => { console.error(error); process.exitCode = 1; });
