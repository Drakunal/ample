// Opt-in WebKit checks. See ios/README.md for setup. The native keyboard
// and the protected phone copy still need the Simulator or a device.
const assert = require('node:assert/strict');
const path = require('node:path');
const { webkit } = require(process.env.PW || 'playwright');

async function openPhone(browser, { width, height, colorScheme, populated, large, fixture }) {
  const page = await browser.newPage({
    viewport: { width, height }, colorScheme, isMobile: true, hasTouch: true,
    reducedMotion: 'reduce', timezoneId: 'Asia/Kolkata'
  });
  page.setDefaultTimeout(5000);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const name = url.pathname.slice(1) || 'index.html';
    if (url.origin !== 'https://ample.test' || !/^(index\.html|app\.js|styles\.css|fonts\/[\w.-]+\.woff2)$/.test(name)) {
      return route.abort();
    }
    return route.fulfill({ path: path.join(__dirname, '../www', name) });
  });
  // The extra 1st-of-next-month chip makes the date row wrap sooner.
  await page.clock.install({ time: new Date('2026-12-30T12:00:00+05:30') });
  await page.addInitScript(({ populated, fixture }) => {
    localStorage.setItem('nest.tourDone', '1');
    const items = populated ? Array.from({ length: 16 }, (_, i) => ({
      id: 'c' + i, name: ['Food', 'Taxi', 'Transport', 'Groceries'][i] || 'Very long category name ' + i, planned: 900
    })) : [];
    const plan = fixture ? JSON.parse(fixture) : { version: 2, created: '2026-12', entries: [], goals: [], items: [], savedAt: 42 };
    plan.items.push(...items);
    let json = JSON.stringify(plan);
    localStorage.setItem('nest.v1', json);
    window.ampleRequiresPhoneCopy = true;
    const NestBackup = {
      async loadState() { return { json }; },
      async saveState(state) { json = state.json; return { written: true }; }
    };
    window.Capacitor = {
      isNativePlatform: () => true, getPlatform: () => 'ios',
      isPluginAvailable: name => name === 'NestBackup', Plugins: { NestBackup }
    };
  }, { populated, fixture });
  await page.goto('https://ample.test/#add');
  await page.waitForSelector('#sheet.open #keypad button');
  await page.evaluate(({ width, large }) => {
    const root = document.documentElement.style;
    root.setProperty('--safe-area-inset-top', width >= 390 ? '59px' : '20px');
    root.setProperty('--safe-area-inset-bottom', width >= 390 ? '34px' : '0px');
    if (large) {
      for (const el of document.querySelectorAll('#sheetForm button, .date-chip, #fNote, #spendError, #sheetTitle')) {
        el.style.fontSize = parseFloat(getComputedStyle(el).fontSize) * 1.5 + 'px';
      }
    }
    return document.fonts.ready;
  }, { width, large });
  await page.waitForTimeout(500); // opening animation and the app's tap guard
  return page;
}

// A key can have a full bounding box and still dispatch its taps to Save.
async function checkLayout(page) {
  const result = await page.evaluate(() => {
    const form = document.querySelector('#sheetForm');
    const keys = Array.from(document.querySelectorAll('#keypad button'));
    const failures = [];
    for (const el of form.querySelectorAll('button, input, .date-chip')) {
      const rect = el.getBoundingClientRect();
      if (!rect.height || getComputedStyle(el).visibility === 'hidden') continue;
      if (rect.height < 44 || rect.width < 44) failures.push([el.id || el.textContent, rect.width, rect.height]);
    }
    for (const el of [...keys, document.querySelector('#fSave')]) {
      if (el.disabled) continue;
      const rect = el.getBoundingClientRect();
      for (const x of [.25, .5, .75]) {
        for (const y of [2, rect.height / 2, rect.height - 2]) {
          const target = document.elementFromPoint(rect.x + rect.width * x, rect.y + y);
          if (!el.contains(target)) failures.push([el.dataset.k || el.id, x, y, target?.id]);
        }
      }
    }
    return { keys: keys.length, overflow: form.scrollWidth - form.clientWidth, failures };
  });
  assert.deepEqual(result, { keys: 12, overflow: 0, failures: [] });
}

async function exercise(page, { populated, large }) {
  const field = selector => page.locator(selector);
  const entries = () => page.evaluate(() => JSON.parse(localStorage.getItem('nest.v1')).entries);
  const tap = async selector => field(selector).tap();
  const key = k => tap('#keypad [data-k="' + k + '"]');
  const active = () => page.evaluate(() => document.activeElement.id || document.activeElement.dataset.act);
  assert.equal(await active(), 'sheetForm');
  await page.keyboard.press('Tab');
  assert.equal(await active(), 'sheet-close');
  await checkLayout(page);
  if (!large && populated) {
    const note = await field('#fNote').boundingBox();
    const pad = await field('#keypad').boundingBox();
    assert.ok(note.y + note.height <= pad.y, 'collapsed categories leave room for the note');
  }
  assert.equal(await field('[data-k="."][data-act=key]').getAttribute('aria-label'), 'Decimal point');
  assert.equal(await field('#keypad .back').getAttribute('aria-label'), 'Delete digit');
  assert.ok(await field('#fNextChip').isVisible());
  await key('4');
  await key('8');
  await checkLayout(page);
  await key('0');
  await key('.');
  await key('back');
  assert.equal(await field('#fAmount').textContent(), '480');
  assert.deepEqual(await entries(), []);
  if (populated) {
    await tap('#fMore');
    assert.equal(await field('#fMore').getAttribute('aria-expanded'), 'true');
    await tap('#fItems [data-id=c15]');
    assert.equal(await field('#fItems [data-id=c15]').getAttribute('aria-checked'), 'true');
    await checkLayout(page);
  }
  await tap('[data-d="1"]');
  assert.equal(await field('[data-d="1"]').getAttribute('aria-checked'), 'true');
  await tap('#fNote');
  await field('#fNote').fill('Dinner');
  await page.keyboard.press('Enter');
  assert.equal(await active(), 'sheetForm');
  assert.deepEqual(await entries(), []);
  // A locator tap can scroll the field back into view, hiding a jump to
  // the top of an expanded category list. Inspect its position first.
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const note = await field('#fNote').boundingBox();
  const pad = await field('#keypad').boundingBox();
  assert.ok(note.y + note.height <= pad.y, 'Done keeps the note in view');
  await tap('#fNote');
  await page.keyboard.press('Escape');
  assert.ok(await field('#sheet.open').isVisible());
  assert.equal(await field('#fNote').inputValue(), 'Dinner');
  await checkLayout(page);

  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'nest.v1') {
        Storage.prototype.setItem = write;
        throw new DOMException('Synthetic failure', 'QuotaExceededError');
      }
      return write.call(this, key, value);
    };
  });
  await tap('#fSave');
  assert.deepEqual(await entries(), []);
  assert.ok(await field('#spendError[role=alert]').textContent());
  assert.equal(await field('#fSave').textContent(), 'Try again');
  await checkLayout(page);
  await tap('[data-act=sheet-close]');
  assert.equal(await active(), 'keep-spend');
  await tap('[data-act=keep-spend]');
  assert.equal(await active(), 'fSave');
  await tap('#fSave');
  assert.deepEqual((await entries()).map(e => [e.amount, e.note, e.itemId, e.date]),
    [[480, 'Dinner', populated ? 'c15' : 'other', '2026-12-29']]);
  assert.equal(await active(), 'add');
  await page.getByRole('button', { name: 'Undo', exact: true }).tap();
  assert.deepEqual(await entries(), []);
}

async function checkPrivacy(page, { large }) {
  await page.waitForTimeout(400);
  await page.locator('button[data-view=plan]:visible').first().tap();
  await page.waitForTimeout(400);
  const link = page.getByRole('link', { name: 'Privacy policy' });
  const policy = page.getByRole('article', { name: 'Privacy policy' });
  const active = () => page.evaluate(() => document.activeElement.id);
  const snapshot = () => page.evaluate(() => [location.href, history.length, { ...localStorage }]);
  const before = await snapshot();
  const requests = [];
  const record = request => requests.push(request.url());
  page.on('request', record);
  await page.context().setOffline(true);
  assert.equal(await link.getAttribute('aria-expanded'), 'false');
  assert.ok((await link.boundingBox()).height >= 44);
  await link.tap();
  assert.equal(await link.getAttribute('aria-expanded'), 'true');
  assert.equal(await active(), 'privacyTitle');
  assert.match(await policy.innerText(), /plain text/);
  if (large) await page.evaluate(() => { document.documentElement.style.fontSize = '150%'; });
  assert.ok(await policy.evaluate(el => el.scrollWidth <= el.clientWidth));
  const back = policy.getByRole('button', { name: 'Back to Plan' });
  await back.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await back.tap();
  assert.equal(await active(), 'privacyLink');
  assert.equal(await link.getAttribute('aria-expanded'), 'false');
  assert.equal(await policy.isVisible(), false);
  await page.keyboard.press('Enter');
  assert.equal(await active(), 'privacyTitle');
  await page.keyboard.press('Escape');
  assert.equal(await active(), 'privacyLink');
  assert.equal(await policy.isVisible(), false);
  assert.deepEqual(await snapshot(), before);
  assert.deepEqual(requests, []);
  page.off('request', record);
  await page.context().setOffline(false);
}

async function checkPickerCancel(page) {
  // The mock bridge has no AmpleFiles. Hold its fallback picker open.
  const file = page.locator('#restoreFile');
  await file.evaluate(el => el.addEventListener('click', event => event.preventDefault()));
  await page.locator('[data-act=restore-file]').tap();
  await page.evaluate(() => { location.hash = 'add'; });
  await page.waitForSelector('#toast.show');
  assert.match(await page.locator('#toast').textContent(), /backup/);
  assert.equal(await page.locator('#sheet.open').count(), 0);
  await file.dispatchEvent('cancel');
  await page.evaluate(() => { location.hash = 'add'; });
  await page.waitForSelector('#sheet.open');
  await page.waitForTimeout(500);
  await page.keyboard.type('12345678.99');
  assert.equal(await page.locator('#fAmount').textContent(), '1,23,45,678.99');
  await checkLayout(page);
}

// Drive the same size observer as WKWebView. The real system font and
// display transitions are checked separately on Simulator.
async function checkAccessibility(browser) {
  const plan = JSON.parse(require('./iphone-fixtures').ample);
  for (let i = 0; i < 6; i++) {
    plan.entries.push({ id: 'e' + i, itemId: 'c' + i, amount: 25, date: '2026-12-28' });
  }
  const page = await openPhone(browser, {
    width: 466, height: 678, colorScheme: 'dark', populated: true, fixture: JSON.stringify(plan)
  });
  const field = selector => page.locator(selector);
  const tap = selector => field(selector).tap();
  const snapshot = () => page.evaluate(() => localStorage.getItem('nest.v1'));
  const size = selector => field(selector).evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  const insets = async (left, right) => page.evaluate(({ left, right }) => {
    const root = document.documentElement.style;
    root.setProperty('--safe-area-inset-top', '0px');
    root.setProperty('--safe-area-inset-left', left + 'px');
    root.setProperty('--safe-area-inset-right', right + 'px');
  }, { left, right });
  async function textSize(points, expected) {
    await field('.system-body').evaluate((el, value) => { el.style.fontSize = value + 'px'; }, points);
    await page.waitForFunction(px => Math.abs(parseFloat(getComputedStyle(document.documentElement).fontSize) - px) < .01, expected);
  }
  async function within(selector, left, right) {
    const boxes = await field(selector).evaluateAll(els => els.map(el => {
      const { x, right, width, height } = el.getBoundingClientRect();
      return { x, right, width, height, id: el.id || el.className };
    }));
    assert.ok(boxes.length, selector);
    for (const b of boxes) {
      assert.ok(b.width > 0 && b.height > 0 && b.x >= left && b.right <= right, JSON.stringify(b));
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  }
  try {
    const before = await snapshot();
    await insets(0, 84);
    await textSize(17, 16);
    const base = await size('#fNote');
    await tap('[data-k="4"]');
    await textSize(23, 16 * 23 / 17);
    assert.ok(await size('#fNote') > base);
    await textSize(40, 32);
    assert.equal(await size('#fNote'), base * 2);
    await within('#sheetForm, #fMore, #fSave', 0, 382);
    await checkLayout(page);
    await page.setViewportSize({ width: 678, height: 466 });
    await insets(84, 0);
    await within('#sheetForm, #fMore, #fSave', 84, 678);
    const fields = await field('#spendFields').boundingBox();
    const pad = await field('#keypad').boundingBox();
    assert.ok(fields.height >= 180 && fields.x + fields.width <= pad.x, 'room for categories beside keypad');
    assert.equal(await field('#fAmount').textContent(), '4');
    await checkLayout(page);
    await page.setViewportSize({ width: 466, height: 678 });
    await insets(0, 84);
    await tap('[data-k=back]');
    await tap('[data-act=sheet-close]');
    await page.waitForTimeout(450);
    await within('.stepper button, .tabbar button, .fab', 0, 382);
    await textSize(17, 16);
    assert.ok(await field('.callout strong').first().evaluate(el => {
      const amount = document.createRange();
      amount.selectNodeContents(el.firstChild);
      return amount.getClientRects().length === 1;
    }), 'the daily allowance stays on one line');
    await textSize(53, 32);
    await tap('.tabbar [data-view=activity]');
    const search = await field('#actSearch').boundingBox();
    const scope = await field('.scope-chip').boundingBox();
    assert.ok(search.y + search.height <= scope.y);
    const filters = field('.filters .chip');
    assert.ok(await filters.count() > 4);
    assert.ok(await filters.evaluateAll(chips => chips.every(el => el.scrollWidth <= el.clientWidth + 1)));
    await page.clock.fastForward(400); // clear the post-navigation tap guard
    await filters.last().tap();
    assert.equal(await filters.last().getAttribute('aria-checked'), 'true');
    await page.setViewportSize({ width: 375, height: 667 });
    await insets(0, 0);
    await tap('.tabbar [data-view=goals]');
    await page.waitForSelector('#tourTitle:focus');
    assert.equal(await field('#tour').getAttribute('aria-describedby'), 'tourStep tourText');
    assert.equal(await field('.app').evaluate(el => el.inert), true);
    await page.keyboard.press('Tab');
    assert.ok(await field('.tour-skip:focus').count());
    await page.keyboard.press('Shift+Tab');
    assert.ok(await field('[data-act=tour-next]:focus').count());
    await page.keyboard.press('Enter');
    await page.waitForSelector('#tourTitle:focus');
    assert.equal(await field('#tourStep').textContent(), '2 of 3');
    await field('.tour-card').evaluate(el => { el.scrollTop = el.scrollHeight; });
    assert.ok(await field('#tourText').evaluate(el => el.getBoundingClientRect().bottom <= document.querySelector('.tour-actions').getBoundingClientRect().top + 1));
    await page.keyboard.press('Escape');
    assert.ok(await field('[data-act=tour-goals]:focus').count());
    const month = field('.mdetail').getByText('Take-home', { exact: false });
    assert.equal(await month.first().isVisible(), false);
    await field('.mrow').first().tap();
    assert.equal(await month.first().isVisible(), true);
    await field('.mrow').first().tap();
    assert.equal(await month.first().isVisible(), false);
    await tap('.tabbar [data-view=plan]');
    await within('.item .opts button, .inv-fields select', 0, 375);
    await page.clock.fastForward(400);
    await tap('#privacyLink');
    assert.equal(await size('#privacyPolicy p:first-of-type'), 32);
    await textSize(17, 16);
    assert.equal(await size('#privacyPolicy p:first-of-type'), 16);
    assert.equal(await snapshot(), before);
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await webkit.launch({ executablePath: process.env.WK });
  try {
    await checkAccessibility(browser);
    for (const [width, height, colorScheme, populated, large] of [
      [320, 568, 'light', false, false],
      [375, 667, 'dark', true, false],
      [390, 844, 'light', true, true],
      [402, 874, 'dark', true, false]
    ]) {
      const mode = { width, height, colorScheme, populated, large };
      console.log(mode);
      const page = await openPhone(browser, mode);
      try {
        await exercise(page, mode);
        await checkPrivacy(page, mode);
        if (width === 375) await checkPickerCancel(page);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
