const assert = require('node:assert/strict');
const test = require('node:test');
const { openApp } = require('./forecast-app');

const food = { id: 'food', name: 'Dining', planned: 300 };
const add = { url: 'nest://add' };
const tour = 'nest.tourDone';
const settle = () => new Promise(resolve => setImmediate(resolve));
const isOpen = app => app.get('#sheet').classList.contains('open');
function onlySpend(app) {
  assert.ok(isOpen(app), 'spend form is open');
  assert.ok(!app.get('#tour'), 'no tour covering the form');
}
function dinner(app) {
  app.tap({ act: 'pick-item', id: 'other' });
  for (const k of '480') app.tap({ act: 'key', k });
  app.get('#fNote').value = 'Dinner';
}

// A fragment navigation delivers popstate before hashchange in Chromium and
// WebKit. Back and Forward dispatch later, after the current handler returns.
async function web({ hash = '', data = {}, copies, state = null, navigation, hashFirst = false } = {}) {
  const location = new URL('https://ample.test/app/?plan=1' + hash);
  const events = new EventTarget();
  const stack = [{ href: location.href, state }];
  let index = 0;
  function navigate() {
    const oldURL = location.href;
    const newURL = stack[index].href;
    location.href = newURL;
    const pop = Object.assign(new Event('popstate'), { state: stack[index].state });
    const change = Object.assign(new Event('hashchange'), { oldURL, newURL });
    const changed = new URL(oldURL).hash !== new URL(newURL).hash;
    if (hashFirst && changed) events.dispatchEvent(change);
    events.dispatchEvent(pop);
    if (!hashFirst && changed) events.dispatchEvent(change);
  }
  const history = {
    get state() { return stack[index].state; },
    get length() { return stack.length; },
    replaceState(state, title, url = location.href) {
      location.href = new URL(url, location).href;
      stack[index] = { href: location.href, state };
    },
    pushState(...args) { stack.length = ++index; this.replaceState(...args); },
    go(delta) {
      queueMicrotask(() => {
        if (!stack[index + delta]) return;
        index += delta;
        navigate();
      });
    },
    back() { this.go(-1); },
    forward() { this.go(1); }
  };
  const window = { location, history, navigation, addEventListener: events.addEventListener.bind(events) };
  const app = openApp(data, undefined, undefined, { timers: true, window, copies });
  async function link(hash = '#add', replace = false) {
    const entry = { href: new URL(hash, location).href, state: null };
    if (replace) stack[index] = entry;
    else stack.splice(++index, Infinity, entry);
    navigate();
    await settle();
    app.advance(1000);
  }
  await settle();
  return { ...app, link, location, history };
}

test('ordinary first launch still offers Welcome, Skip persists and manual replay can finish', async () => {
  const app = await web();
  app.advance(1000);
  assert.match(app.get('#tour').querySelector('#tourTitle').textContent, /Welcome/);
  app.tap({ act: 'tour-skip' });
  assert.equal(app.storage.copies.get(tour), '1');
  const next = await web({ copies: app.storage.copies });
  next.advance(1000);
  assert.equal(next.get('#tour'), null);
  next.tap({ act: 'nav', view: 'plan' });
  next.tap({ act: 'tour-start' });
  assert.ok(next.get('#tour'));
  for (let i = 0; i < 5; i++) next.tap({ act: 'tour-next' });
  assert.equal(next.get('#tour'), null);
  assert.match(next.main.innerHTML, /Take the tour/);
});

test('a fresh #add keeps its path, query and history state and defers Welcome until a later launch', async () => {
  const app = await web({ hash: '#add', state: { from: 'start' } });
  app.advance(1000);
  onlySpend(app);
  assert.equal(app.location.href, 'https://ample.test/app/?plan=1');
  app.history.back();
  await settle();
  app.advance(1000);
  assert.ok(!isOpen(app));
  assert.equal(app.history.state.from, 'start');
  assert.equal(app.get('#tour'), null);
  assert.equal(app.storage.writes, 0);
  const next = await web({ copies: app.storage.copies });
  next.advance(1000);
  assert.ok(next.get('#tour'));
});

for (const goals of [false, true]) {
  test('a link interrupts ' + (goals ? 'Goals' : 'Welcome') + ' without recording completion', async () => {
    const app = await web({ data: goals ? { items: [food] } : {} });
    if (goals) app.tap({ act: 'nav', view: 'goals' });
    app.advance(500);
    const next = app.get('#tour').querySelector('[data-act="tour-next"]');
    next.focus = () => assert.fail('interrupted tour tried to reclaim focus');
    await app.link();
    onlySpend(app);
    assert.equal(app.storage.copies.has(tour), false);
    assert.equal(app.storage.copies.has('nest.tourGoalsDone'), false);
    app.keydown('Escape');
    await settle();
    app.advance(1000);
    assert.ok(!isOpen(app));
    assert.equal(app.get('#tour'), null);
    if (goals) {
      app.tap({ act: 'nav', view: 'goals' });
      app.tap({ act: 'tour-goals' });
      assert.match(app.get('#tour').querySelector('#tourTitle').textContent, /Your goals/);
      app.tap({ act: 'tour-skip' });
      assert.equal(app.storage.copies.get('nest.tourGoalsDone'), '1');
    }
  });
}

test('automatic tours cannot take over an in-app draft opened before their timer fires', async () => {
  for (const view of ['home', 'goals']) {
    const app = await web();
    if (view === 'goals') app.tap({ act: 'nav', view });
    app.tap({ act: 'add' });
    dinner(app);
    app.advance(1000);
    onlySpend(app);
    assert.equal(app.get('#fNote').value, 'Dinner');
  }
});

test('cancelable fragment requests leave the history of the active form alone', async () => {
  const navigation = new EventTarget();
  const app = await web({ navigation });
  function navigate(hash) {
    const e = Object.assign(new Event('navigate', { cancelable: true }), {
      hashChange: true, navigationType: 'push', destination: { url: new URL(hash, app.location).href }
    });
    navigation.dispatchEvent(e);
    return e.defaultPrevented;
  }
  assert.equal(navigate('#address'), false);
  assert.equal(navigate('#add'), true);
  onlySpend(app);
  dinner(app);
  assert.equal(navigate('#add'), true);
  assert.equal(app.history.length, 2);
  assert.equal(app.get('#fNote').value, 'Dinner');
  app.history.back();
  await settle();
  assert.ok(!isOpen(app));
});

test('hashchange before popstate still consumes a link only once', async () => {
  const app = await web({ hashFirst: true });
  await app.link();
  onlySpend(app);
  dinner(app);
  await app.link();
  onlySpend(app);
  assert.equal(app.get('#fNote').value, 'Dinner');
  app.history.back();
  await settle();
  assert.ok(!isOpen(app));
});

test('a repeated #add keeps the draft, one Back closes it and Forward never replays it', async () => {
  const app = await web({ data: { items: [food] } });
  await app.link();
  onlySpend(app);
  dinner(app);
  app.tap({ act: 'pick-date', d: '1' });
  await app.link();
  onlySpend(app);
  assert.equal(app.get('#fAmount').textContent, '480');
  assert.equal(app.get('#fNote').value, 'Dinner');
  assert.equal(app.get('#fDate').value, '2026-12-14');
  assert.match(app.get('#fSave').textContent, /Other/);
  assert.equal(app.storage.writes, 0);
  app.history.back();
  await settle();
  assert.ok(!isOpen(app));
  app.history.forward();
  await settle();
  app.advance(1000);
  assert.ok(!isOpen(app));
  await app.link();
  onlySpend(app);
  assert.equal(app.get('#fNote').value, '');
});

for (const action of ['Cancel', 'Save']) {
  test('after two repeat links and ' + action + ', a new #add can still close in one Back', async () => {
    const app = await web({ data: { items: [food] }, state: { from: 'home' } });
    await app.link();
    dinner(app);
    await app.link();
    await app.link();
    assert.equal(app.get('#fNote').value, 'Dinner');
    if (action === 'Cancel') app.tap({ act: 'sheet-close' });
    else app.submit();
    await settle();
    assert.ok(!isOpen(app));
    assert.equal(app.history.state?.from, 'home');
    await app.link();
    onlySpend(app);
    assert.equal(app.get('#fNote').value, '');
    app.history.back();
    await settle();
    assert.ok(!isOpen(app));
    assert.equal(app.history.state?.from, 'home');
    assert.equal(app.storage.writes, action === 'Cancel' ? 0 : 1);
  });
}

test('a new request during Cancel waits for the previous Back to finish', async () => {
  const app = await web({ hash: '#add', state: { from: 'home' } });
  dinner(app);
  app.tap({ act: 'sheet-close' });
  await app.link();
  onlySpend(app);
  assert.equal(app.get('#fNote').value, '');
  app.history.back();
  await settle();
  assert.ok(!isOpen(app));
  assert.equal(app.history.state?.from, 'home');
  assert.equal(app.storage.writes, 0);
});

test('Forward after a repeat cannot dismiss the draft or replay a closed form', async () => {
  const app = await web({ hash: '#add' });
  dinner(app);
  await app.link();
  app.history.forward();
  await settle();
  onlySpend(app);
  assert.equal(app.get('#fNote').value, 'Dinner');
  app.history.back();
  await settle();
  assert.ok(!isOpen(app));
  app.history.forward();
  await settle();
  app.history.forward();
  await settle();
  assert.ok(!isOpen(app));
  assert.equal(app.storage.writes, 0);
});

test('a replacement fragment preserves a draft without consuming the previous history entry', async () => {
  const app = await web({ hash: '#add-more', data: { items: [food] } });
  app.advance(1000);
  assert.ok(!isOpen(app));
  app.tap({ act: 'add' });
  dinner(app);
  await app.link('#add', true);
  onlySpend(app);
  assert.equal(app.get('#fNote').value, 'Dinner');
  app.history.back();
  await settle();
  assert.ok(!isOpen(app));
  assert.equal(app.location.hash, '#add-more');
});

test('repeating #add during Edit keeps the original entry identity', async () => {
  const entry = { id: 'dinner', itemId: 'food', date: '2026-12-14', at: 123, amount: 480, note: 'Dinner' };
  const app = await web({ data: { items: [food], entries: [entry] } });
  app.tap({ act: 'edit', id: entry.id });
  app.get('#fNote').value = 'Updated';
  await app.link();
  onlySpend(app);
  assert.equal(app.get('#fNote').value, 'Updated');
  app.submit();
  assert.deepEqual(app.saved().entries, [{ ...entry, note: 'Updated' }]);
});

test('repeat requests neither trigger nor dismiss the failed-save guard and retry writes once', async () => {
  const app = await web({ copies: [[tour, '1']] });
  app.tap({ act: 'add' });
  dinner(app);
  app.storage.blocked = true;
  app.submit();
  app.storage.blocked = false;
  const error = app.get('#spendError').textContent;
  assert.ok(error);
  await app.link();
  onlySpend(app);
  assert.equal(app.get('#spendError').textContent, error);
  assert.equal(app.get('#sheetDiscard').hidden, true);
  app.history.back();
  await settle();
  assert.equal(app.get('#sheetDiscard').hidden, false);
  await app.link();
  assert.equal(app.get('#sheetDiscard').hidden, false);
  assert.equal(app.storage.writes, 0);
  app.tap({ act: 'keep-spend' });
  app.submit();
  app.submit();
  assert.equal(app.storage.writes, 1);
  assert.deepEqual(app.saved().entries.map(e => [e.amount, e.note]), [[480, 'Dinner']]);
  app.tap({ act: 'undo' });
  assert.deepEqual(app.saved().entries, []);
});

test('repeated links wait for both budget layers to close and open one form', async () => {
  const app = await web({ data: { items: [food] } });
  app.tap({ act: 'preview' });
  app.tap({ act: 'budget-edit', id: 'food' });
  app.draft(750);
  await app.link();
  await app.link();
  assert.equal(app.get('#budgetEditor').hidden, false);
  assert.equal(app.get('#budgetAmount').value, '750');
  assert.ok(!isOpen(app));
  app.history.back();
  await settle();
  assert.equal(app.get('#budgetEditor').hidden, true);
  assert.equal(app.get('#budget').hidden, false);
  assert.ok(!isOpen(app));
  app.tap({ act: 'preview-close' });
  await settle();
  app.advance(1000);
  onlySpend(app);
  assert.equal(app.storage.writes, 0);
  app.history.back();
  await settle();
  app.advance(1000);
  assert.ok(!isOpen(app));
  assert.equal(app.get('#budget').hidden, true);
});

function android(getLaunchUrl, phone, register) {
  const events = {};
  const plugin = {
    getLaunchUrl,
    async addListener(name, fn) {
      if (name === 'appUrlOpen' && register) register();
      events[name] = fn;
    }
  };
  const app = openApp({}, undefined, phone, { timers: true, app: plugin });
  return { ...app, events };
}

for (const action of ['Back', 'Save']) {
  test('Android handles a live event during lookup and ignores a late startup URL after ' + action, async () => {
    let lookups = 0;
    const launch = Promise.withResolvers();
    const app = android(() => { lookups++; return launch.promise; });
    await settle();
    app.events.appUrlOpen(add);
    app.advance(200);
    onlySpend(app);
    dinner(app);
    if (action === 'Back') app.events.backButton();
    else app.submit();
    app.events.pause();
    app.events.resume();
    launch.resolve(add);
    await settle();
    app.advance(1000);
    assert.equal(lookups, 1);
    assert.ok(!isOpen(app));
    assert.equal(app.get('#tour'), null);
    app.events.appUrlOpen(add);
    app.advance(1000);
    onlySpend(app);
    assert.equal(app.storage.writes, action === 'Back' ? 0 : 1);
  });
}

test('Android startup URL before the retained event suppresses Welcome and repeated taps preserve typing', async () => {
  const app = android(async () => add);
  await settle();
  app.advance(1000);
  assert.equal(app.get('#tour'), null);
  app.events.appUrlOpen(add);
  app.advance(1000);
  onlySpend(app);
  dinner(app);
  app.events.appUrlOpen(add);
  app.advance(1000);
  onlySpend(app);
  assert.equal(app.get('#fNote').value, 'Dinner');
  app.submit();
  app.advance(1000);
  assert.ok(!isOpen(app));
  assert.deepEqual(app.saved().entries.map(e => e.amount), [480]);
});

test('Android falls back to the startup URL if the live listener is missing or rejects registration', async () => {
  const getLaunchUrl = async () => add;
  const missing = openApp({}, undefined, undefined, { timers: true, app: { getLaunchUrl } });
  const rejected = android(getLaunchUrl, undefined, () => { throw Error('unavailable'); });
  await settle();
  for (const app of [missing, rejected]) {
    app.advance(1000);
    onlySpend(app);
  }
});

test('unrelated URLs and a rejected Android lookup leave the ordinary launch intact', async () => {
  const app = android(async () => { throw Error('unavailable'); });
  await settle();
  app.advance(1000);
  assert.ok(app.get('#tour'));
  for (const url of ['nest://address', 'nest://add/unknown', 'https://example.com/#add']) {
    app.events.appUrlOpen({ url });
  }
  app.advance(1000);
  assert.ok(app.get('#tour'));
  assert.ok(!isOpen(app));
  app.events.appUrlOpen({ url: 'nest://add/?source=tile' });
  app.advance(1000);
  onlySpend(app);
  assert.equal(app.storage.copies.has(tour), false);
});

test('a late phone plan cannot replace a linked draft or be overwritten by it', async () => {
  const read = Promise.withResolvers();
  const copies = [];
  const phone = {
    loadState: () => read.promise,
    async saveState({ json }) { copies.push(JSON.parse(json)); },
    async status() { return { last: new Date(2026, 11, 15, 12).getTime() }; }
  };
  const app = android(async () => add, phone);
  app.events.appUrlOpen(add);
  app.advance(200);
  onlySpend(app);
  dinner(app);
  app.submit();
  assert.equal(app.storage.writes, 0);
  assert.equal(copies.length, 0);
  const newer = { ...app.saved(), savedAt: 500 };
  read.resolve({ json: JSON.stringify(newer) });
  await settle();
  app.advance(1000);
  app.events.appUrlOpen(add);
  app.submit();
  onlySpend(app);
  assert.equal(app.get('#fNote').value, 'Dinner');
  assert.equal(app.get('#fSave').disabled, true);
  assert.deepEqual(app.saved(), newer);
  assert.ok(copies.every(copy => copy.entries.length === 0));
});

test('a failed phone read keeps a linked spend editable and retry mirrors only the saved row', async () => {
  const copies = [];
  const phone = {
    async loadState() { throw Error('offline'); },
    async saveState({ json }) { copies.push(JSON.parse(json)); },
    async status() { return { last: new Date(2026, 11, 15, 12).getTime() }; }
  };
  const app = android(async () => ({}), phone);
  await settle();
  app.events.appUrlOpen(add);
  app.advance(1000);
  onlySpend(app);
  dinner(app);
  phone.loadState = async () => ({});
  app.submit();
  await settle();
  app.events.appUrlOpen(add);
  app.advance(1000);
  assert.ok(app.get('#spendError').textContent);
  assert.equal(app.storage.writes, 0);
  assert.ok(copies.every(copy => copy.entries.length === 0));
  app.submit();
  assert.deepEqual(app.saved().entries.map(e => [e.amount, e.note]), [[480, 'Dinner']]);
  assert.deepEqual(copies.at(-1), app.saved());
});
