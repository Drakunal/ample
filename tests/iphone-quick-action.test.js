const test = require('node:test');
const assert = require('node:assert/strict');
const { openApp } = require('./forecast-app');

const settle = () => new Promise(resolve => setImmediate(resolve));
const add = { url: 'nest://add' };
const plan = JSON.stringify({
  version: 2, created: '2026-12', entries: [], goals: [], savedAt: 200,
  items: [{ id: 'food', name: 'Dining', planned: 300 }],
  loans: [{ id: 'loan', name: 'Sam', date: '2026-12-01', amount: 500, repays: [] }]
});

function launch({ raw = null, retained = false, read = async () => ({}), snapshot = {} } = {}) {
  const events = {}, writes = [];
  const store = {
    loadState: read,
    async saveState({ json }) { writes.push(JSON.parse(json)); return { written: true }; }
  };
  const App = {
    async addListener(name, handler) {
      events[name] = handler;
      // Capacitor can drain a retained action while the listener is being installed.
      if (retained && name === 'appUrlOpen') handler(add);
    },
    async getLaunchUrl() { return snapshot; }
  };
  const Plugins = { App, NestBackup: read && store };
  const Capacitor = {
    isNativePlatform: () => true, getPlatform: () => 'ios',
    isPluginAvailable: name => !!Plugins[name], Plugins
  };
  const a = openApp({}, undefined, undefined, {
    raw, timers: true, window: { Capacitor, ampleRequiresPhoneCopy: true }
  });
  const open = () => a.get('#sheet').classList.contains('open');
  return { ...a, open, events, writes, store, Plugins, shortcut: () => events.appUrlOpen(add) };
}

test('retained iPhone Add on first launch skips Welcome without marking it complete', async () => {
  const a = launch({ retained: true });
  await settle();
  a.advance(1000);
  assert.ok(a.open());
  assert.equal(a.get('#tour'), null);
  assert.equal(a.storage.copies.has('nest.tourDone'), false);
  a.tap({ act: 'sheet-close' });
  a.events.resume();
  a.advance(1000);
  assert.equal(a.open(), false);
  assert.equal(a.storage.raw(), null);
  assert.deepEqual(a.writes, []);
});

test('cold Add waits for the phone-only plan and saves once against the recovered category', async () => {
  const read = Promise.withResolvers();
  const a = launch({ retained: true, read: () => read.promise });
  a.shortcut();
  a.advance(1000);
  assert.equal(a.open(), false);
  assert.equal(a.storage.raw(), null);
  assert.deepEqual(a.writes, []);
  read.resolve({ json: plan });
  await settle();
  assert.ok(a.open());
  assert.deepEqual(a.saved().entries, []);
  a.tap({ act: 'key', k: '5' });
  a.submit();
  a.submit();
  assert.equal(a.open(), false);
  assert.deepEqual(a.saved().entries.map(e => [e.itemId, e.amount]), [['food', 5]]);
  assert.equal(a.writes.filter(copy => copy.entries.length).length, 1);
});

test('manual entry and Cancel consume a pending cold Add before the phone read returns', async () => {
  const read = Promise.withResolvers();
  const a = launch({ retained: true, read: () => read.promise });
  assert.equal(a.open(), false);
  a.tap({ act: 'add' });
  assert.ok(a.open());
  a.tap({ act: 'sheet-close' });
  read.resolve({});
  await settle();
  a.advance(1000);
  assert.equal(a.open(), false);
  assert.equal(a.storage.writes, 0);
});

for (const [reason, read, retry] of [
  ['unavailable', async () => { throw Error('Locked'); }, 'resume'],
  ['corrupt', async () => ({ json: '{' }), 'retry'],
  ['missing plugin', null, 'retry']
]) {
  test('iPhone consumes Add on failed recovery without replay on ' + retry + ' (' + reason + ')', async () => {
    const a = launch({ retained: true, read });
    await settle();
    a.advance(1000);
    assert.equal(a.open(), false);
    assert.equal(a.get('#tour'), null);
    assert.equal(a.get('#recoveryStatus').hidden, false);
    assert.match(a.get('#recoveryStatus').innerHTML, /retry-recovery/);
    a.shortcut();
    assert.equal(a.open(), false);
    assert.equal(a.storage.raw(), null);
    assert.deepEqual(a.writes, []);
    a.store.loadState = async () => ({});
    a.Plugins.NestBackup = a.store;
    if (retry === 'resume') a.events.resume();
    else a.tap({ act: 'retry-recovery' });
    await settle();
    assert.equal(a.get('#recoveryStatus').hidden, true);
    assert.equal(a.open(), false);
    a.shortcut();
    assert.ok(a.open());
  });
}

test('warm Add preserves the discard decision and a late launch snapshot cannot reopen it', async () => {
  const snapshot = Promise.withResolvers();
  const a = launch({ snapshot: snapshot.promise });
  await settle();
  a.events.pause();
  a.events.resume();
  a.shortcut();
  a.tap({ act: 'key', k: '7' });
  a.get('#fNote').value = 'Coffee';
  a.storage.blocked = true;
  a.submit();
  a.tap({ act: 'sheet-close' });
  a.shortcut();
  assert.equal(a.get('#sheetDiscard').hidden, false);
  assert.equal(a.get('#fNote').value, 'Coffee');
  a.tap({ act: 'discard-spend' });
  snapshot.resolve(add);
  await settle();
  a.advance(1000);
  assert.equal(a.open(), false);
  assert.equal(a.storage.writes, 0);
  a.shortcut();
  assert.ok(a.open());
  assert.equal(a.get('#fAmount').textContent, '0');
});

test('unrelated iPhone actions leave ordinary first launch alone', async () => {
  const a = launch();
  for (const url of ['nest://address', 'nest://add/other', 'https://example.test/#add']) a.events.appUrlOpen({ url });
  await settle();
  a.advance(1000);
  assert.ok(a.get('#tour'));
  assert.equal(a.open(), false);
});

test('the iPhone tour explains the shortcut, and Add dismisses it without completing the tour', async () => {
  const a = launch();
  await settle();
  a.advance(1000);
  a.tap({ act: 'tour-next' });
  a.tap({ act: 'tour-next' });
  const text = a.get('#tour').querySelector('.tour-text').textContent;
  assert.match(text, /Home Screen.*hold Ample.*Add spend/);
  assert.doesNotMatch(text, /quick settings/i);
  a.shortcut();
  a.advance(1000);
  assert.ok(a.open());
  assert.equal(a.get('#tour'), null);
  assert.equal(a.storage.copies.has('nest.tourDone'), false);
});

test('an iPhone Add blocked by New goal stays consumed if the editor closes before recovery', async () => {
  const read = Promise.withResolvers();
  const a = launch({ raw: plan, read: () => read.promise });
  a.tap({ act: 'new-goal' });
  a.shortcut();
  assert.equal(a.open(), false);
  a.tap({ act: 'goals-home' });
  read.resolve({});
  await settle();
  assert.equal(a.open(), false);
  a.shortcut();
  assert.ok(a.open());
});

for (const [action, field, cancel] of [
  ['new-goal', 'ngName', 'goals-home'],
  ['lend-new', 'lnName', 'lend-cancel'],
  ['lend-edit', 'lnName', 'lend-cancel'],
  ['recv-open', 'rcAmt', 'recv-cancel']
]) {
  test('warm iPhone Add leaves the ' + action + ' editor in place', async () => {
    const a = launch({ raw: plan });
    await settle();
    if (action !== 'new-goal') a.tap({ act: 'open-lent' });
    a.tap({ act: action, id: 'loan' });
    assert.ok(a.main.innerHTML.includes('id="' + field + '"'));
    // The values live in the DOM. Replacing the markup would lose typed input.
    const form = a.main.innerHTML;
    a.shortcut();
    assert.equal(a.open(), false);
    assert.equal(a.main.innerHTML, form);
    a.tap({ act: cancel });
    assert.equal(a.open(), false);
    assert.equal(a.storage.writes, 0);
    a.shortcut();
    assert.ok(a.open());
  });
}

test('warm iPhone Add is consumed in backup review and deferred only for an ordinary budget preview', async () => {
  const a = launch({ raw: plan });
  await settle();
  a.tap({ act: 'nav', view: 'plan' });
  a.get('#backupText').value = plan;
  a.tap({ act: 'restore' });
  assert.match(a.main.innerHTML, /Review backup/);
  a.get('#backupText').value = '';
  a.shortcut();
  assert.equal(a.open(), false);
  assert.match(a.main.innerHTML, /Review backup/);
  a.tap({ act: 'restore-cancel' });
  assert.equal(a.open(), false);
  a.tap({ act: 'preview' });
  a.shortcut();
  a.shortcut();
  assert.equal(a.open(), false);
  a.tap({ act: 'preview-close' });
  assert.ok(a.open());
  a.tap({ act: 'sheet-close' });
  assert.equal(a.open(), false);
  assert.equal(a.storage.writes, 0);
});
