const assert = require('node:assert/strict');
const test = require('node:test');
const { openApp } = require('./forecast-app');

const settle = () => new Promise(resolve => setImmediate(resolve));
const plan = { act: 'nav', view: 'plan' };
const retry = { act: 'retry-mirror' };

// Match AmpleStore's v2 ordering rule. Even force cannot replace different
// bytes at the same timestamp, or a newer private copy.
function phone(json = null) {
  return {
    json, writes: [], unavailable: false,
    async loadState() { return this.json === null ? {} : { json: this.json }; },
    async saveState({ json, force }) {
      this.writes.push({ json, force });
      if (this.unavailable) throw Error('Phone copy unavailable');
      if (this.json !== null && json !== this.json &&
          JSON.parse(json).savedAt <= JSON.parse(this.json).savedAt) return { written: false };
      this.json = json;
      return { written: true };
    }
  };
}

async function launch(store, raw = null, minute = 0) {
  const Capacitor = {
    isNativePlatform: () => true, getPlatform: () => 'ios',
    isPluginAvailable: name => name === 'NestBackup', Plugins: { NestBackup: store }
  };
  const app = openApp({}, new Date(2026, 11, 15, 12, minute), undefined, {
    raw, window: { Capacitor, ampleRequiresPhoneCopy: true }
  });
  await settle();
  return app;
}

function spend(app, k) {
  app.tap({ act: 'add' });
  app.tap({ act: 'key', k });
  app.submit();
}

function createGoal(app) {
  app.tap({ act: 'new-goal' });
  app.get('#ngName').value = 'House';
  app.get('#ngPrice').value = '2000000';
  app.get('#ngBy').value = '2030-01';
  app.tap({ act: 'create-goal' });
}

for (const [name, collection, add] of [
  ['a budget line', 'items', app => app.tap({ act: 'add-item' })],
  ['an investment', 'invest', app => app.tap({ act: 'add-inv' })],
  ['a goal', 'goals', createGoal]
]) {
  test('adding ' + name + ' on iPhone causes no false copy warning on cold launch or pause', async () => {
    const store = phone();
    const first = await launch(store);
    first.tap(plan);
    add(first);
    await settle();
    assert.equal(first.saved()[collection].length, 1);
    const original = store.json;
    assert.equal(original, first.storage.raw());
    const reopened = await launch(store, original);
    reopened.tap(plan);
    assert.equal(reopened.get('#mirrorStatus').hidden, true);
    reopened.pause();
    await settle();
    assert.equal(reopened.get('#mirrorStatus').hidden, true);
    assert.equal(reopened.saved().savedAt, first.saved().savedAt);
    assert.equal(store.json, original);
  });
}

test('a normalized WebView and the original Plan line stay in sync on a second cold launch', async () => {
  const original = JSON.stringify({
    version: 2, created: '2026-12', savedAt: 123, entries: [], goals: [],
    items: [{ id: 'food', name: 'Food', planned: 100, from: '2026-12' }]
  });
  const store = phone(original);
  const first = await launch(store, original);
  const normalized = first.storage.raw();
  assert.notEqual(normalized, original);
  assert.deepEqual(first.saved().items[0].once, {});
  const second = await launch(store, normalized);
  second.tap(plan);
  second.pause();
  await settle();
  assert.equal(second.get('#mirrorStatus').hidden, true);
  assert.equal(second.storage.raw(), normalized);
  assert.equal(store.json, original);
});

test('iPhone manual retry copies a newer local edit once after a transient failure', async () => {
  const store = phone();
  const app = await launch(store);
  app.tap(plan);
  store.unavailable = true;
  app.tap({ act: 'add-item' });
  await settle();
  assert.match(app.get('#mirrorStatus').innerHTML, /retry-mirror/);
  const count = store.writes.length;
  store.unavailable = false;
  app.tap(retry);
  await settle();
  assert.equal(store.writes.length, count + 1);
  assert.deepEqual(store.writes.at(-1), { json: app.storage.raw(), force: false });
  assert.equal(store.json, app.storage.raw());
  assert.equal(app.get('#mirrorStatus').hidden, true);
  assert.equal(app.storage.writes, 1);
});

for (const newer of [false, true]) {
  test('iPhone pause and retry protect a ' + (newer ? 'newer' : 'conflicting same-time') + ' phone copy', async () => {
    const store = phone();
    const first = await launch(store);
    spend(first, '7');
    await settle();
    const original = first.storage.raw();
    const changed = first.saved();
    changed.entries[0].amount = 9;
    // A newer file can arrive after the initial read. An equal-time edit
    // must be recognized as a real conflict during startup itself.
    if (!newer) store.json = JSON.stringify(changed);
    const app = await launch(store, original);
    app.tap(plan);
    assert.equal(app.storage.raw(), original);
    if (newer) {
      store.unavailable = true;
      app.tap({ act: 'add-src' });
      await settle();
      store.unavailable = false;
      changed.savedAt = app.saved().savedAt + 1;
      store.json = JSON.stringify(changed);
    } else assert.match(app.get('#mirrorStatus').innerHTML, /retry-mirror/);
    const local = app.storage.raw(), remote = store.json;
    app.pause();
    await settle();
    assert.match(app.get('#mirrorStatus').innerHTML, /retry-mirror/);
    app.tap(retry);
    await settle();
    assert.equal(store.json, remote);
    assert.equal(app.storage.raw(), local);
    assert.match(app.get('#mirrorStatus').innerHTML, /retry-mirror/);
  });
}

test('an iPhone expense saved after a clock correction survives the next launch', async () => {
  const store = phone();
  const first = await launch(store, null, 15);
  spend(first, '7');
  await settle();
  const earlier = await launch(store, first.storage.raw(), 0);
  spend(earlier, '4');
  await settle();
  assert.deepEqual(earlier.saved().entries.map(e => e.amount), [7, 4]);
  const reopened = await launch(store, earlier.storage.raw(), 1);
  assert.deepEqual(reopened.saved().entries.map(e => e.amount), [7, 4]);
  assert.ok(reopened.saved().savedAt > first.saved().savedAt);
  assert.equal(store.json, reopened.storage.raw());
});

test('iPhone Start over and Undo remain ordered after a clock correction', async () => {
  const store = phone();
  const first = await launch(store, null, 15);
  spend(first, '7');
  await settle();
  const app = await launch(store, first.storage.raw(), 0);
  app.tap(plan);
  app.tap({ act: 'reset', armed: '1' });
  await settle();
  const reset = app.saved();
  assert.deepEqual(reset.entries, []);
  assert.ok(reset.savedAt > first.saved().savedAt);
  assert.equal(store.json, app.storage.raw());
  app.tap({ act: 'undo' });
  await settle();
  assert.deepEqual(app.saved().entries, first.saved().entries);
  assert.ok(app.saved().savedAt > reset.savedAt);
  assert.equal(store.json, app.storage.raw());
});

test('a next-month iPhone budget edit stays newer than the recovered phone copy after a clock correction', async () => {
  const store = phone();
  const first = await launch(store, null, 15);
  first.tap(plan);
  first.tap({ act: 'add-item' });
  await settle();
  const app = await launch(store, null, 0);
  app.tap(plan);
  app.tap({ act: 'preview' });
  app.tap({ act: 'budget-edit', id: first.saved().items[0].id });
  app.draft(1200);
  app.tap({ act: 'budget-save' });
  await settle();
  assert.deepEqual(app.saved().items[0].hist.at(-1), { from: '2027-01', amount: 1200 });
  assert.ok(app.saved().savedAt > first.saved().savedAt);
  assert.equal(store.json, app.storage.raw());
});
