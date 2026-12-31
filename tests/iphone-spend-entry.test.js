const test = require('node:test');
const assert = require('node:assert/strict');
const { openApp } = require('./forecast-app');

const settle = () => new Promise(resolve => setImmediate(resolve));
const plan = { act: 'nav', view: 'plan' };
const raw = JSON.stringify({
  version: 2, created: '2026-12', entries: [], goals: [], savedAt: 42,
  items: [{ id: 'food', name: 'Dining', planned: 300 }]
});
const incoming = JSON.stringify({
  version: 2, created: '2026-11', items: [], goals: [], savedAt: 23,
  entries: [{ id: 'a', itemId: 'other', note: 'Lunch', amount: 175, date: '2026-11-12' }]
});

async function iphone(files = { importFile: async () => ({ cancelled: false, json: incoming }) }) {
  const store = {
    json: raw,
    async loadState() { return { json: this.json }; },
    async saveState({ json }) { this.json = json; return { written: true }; }
  };
  const Plugins = { NestBackup: store, AmpleFiles: files };
  const Capacitor = {
    isNativePlatform: () => true, getPlatform: () => 'ios',
    isPluginAvailable: name => !!Plugins[name], Plugins
  };
  const events = new EventTarget();
  const location = new URL('https://ample.test/app/?plan=1');
  const history = {
    length: 1, state: null,
    replaceState(state, title, url) { this.state = state; location.href = new URL(url, location).href; }
  };
  const app = openApp({}, undefined, undefined, {
    raw, window: { Capacitor, ampleRequiresPhoneCopy: true, location, history, addEventListener: events.addEventListener.bind(events) }
  });
  await settle();
  function link(hashFirst = false) {
    const oldURL = location.href;
    location.hash = 'add';
    history.length++;
    const pop = new Event('popstate');
    const hash = Object.assign(new Event('hashchange'), { oldURL, newURL: location.href });
    for (const event of hashFirst ? [hash, pop] : [pop, hash]) events.dispatchEvent(event);
    assert.equal(location.href, oldURL, 'consume #add and retain the path and query');
  }
  const open = () => app.get('#sheet').classList.contains('open');
  const act = async act => { app.tap({ act }); await settle(); };
  return { ...app, link, open, act, store };
}

for (const hashFirst of [false, true]) {
  const order = hashFirst ? 'hashchange first' : 'popstate first';

  test('iPhone preserves a rejected spend and its discard decision with ' + order, async () => {
    const a = await iphone();
    a.tap({ act: 'add' });
    a.tap({ act: 'pick-item', id: 'other' });
    a.tap({ act: 'pick-date', d: '1' });
    for (const k of '480') a.tap({ act: 'key', k });
    a.get('#fNote').value = 'Dinner';
    a.storage.blocked = true;
    a.submit();
    const error = a.get('#spendError').textContent;
    assert.ok(error);
    a.link(hashFirst);
    assert.ok(a.open());
    assert.equal(a.get('#spendError').textContent, error);
    assert.equal(a.get('#sheetDiscard').hidden, true);
    a.keydown('Escape');
    assert.equal(a.get('#sheetDiscard').hidden, false);
    a.link(hashFirst);
    assert.equal(a.get('#sheetDiscard').hidden, false);
    a.tap({ act: 'keep-spend' });
    a.storage.blocked = false;
    a.submit();
    a.submit();
    assert.equal(a.storage.writes, 1);
    assert.deepEqual(a.saved().entries.map(e => [e.amount, e.note, e.itemId, e.date]),
      [[480, 'Dinner', 'other', '2026-12-14']]);
    assert.equal(a.open(), false);
  });

  test('iPhone defers one Add through budget editing with ' + order, async () => {
    const a = await iphone();
    a.tap({ act: 'preview' });
    a.tap({ act: 'budget-edit', id: 'food' });
    a.draft(750);
    a.link(hashFirst);
    a.link(hashFirst);
    assert.equal(a.get('#budgetEditor').hidden, false);
    assert.equal(a.get('#budgetAmount').value, '750');
    assert.equal(a.open(), false);
    a.tap({ act: 'budget-cancel' });
    assert.equal(a.get('#budgetEditor').hidden, true);
    assert.equal(a.get('#budget').hidden, false);
    assert.equal(a.open(), false);
    a.tap({ act: 'preview-close' });
    assert.ok(a.open());
    await a.act('sheet-close');
    assert.equal(a.open(), false);
    assert.equal(a.storage.writes, 0);
  });
}

test('iPhone Cancel requires an explicit discard after a rejected save', async () => {
  const a = await iphone();
  a.tap({ act: 'add' });
  a.tap({ act: 'key', k: '4' });
  a.storage.blocked = true;
  a.submit();
  a.tap({ act: 'sheet-close' });
  assert.ok(a.open());
  assert.equal(a.get('#sheetDiscard').hidden, false);
  a.link(true);
  assert.equal(a.get('#sheetDiscard').hidden, false);
  a.storage.blocked = false;
  a.tap({ act: 'discard-spend' });
  assert.equal(a.open(), false);
  assert.equal(a.storage.writes, 0);
  a.link();
  assert.ok(a.open());
  assert.equal(a.get('#fAmount').textContent, '0');
  assert.equal(a.get('#spendError').textContent, '');
});

test('an Add during review stays consumed even if a budget edit invalidates the review', async () => {
  const a = await iphone();
  a.tap(plan);
  await a.act('restore-file');
  a.tap({ act: 'preview' });
  a.tap({ act: 'budget-edit', id: 'food' });
  a.draft(750);
  a.link();
  a.tap({ act: 'budget-save' });
  a.tap({ act: 'preview-close' });
  assert.equal(a.storage.writes, 1);
  assert.equal(a.open(), false);
  a.link();
  assert.ok(a.open());
});

for (const source of ['#add', 'Add button']) {
  test('iPhone consumes ' + source + ' during review without replay after Cancel', async () => {
    const a = await iphone();
    a.tap(plan);
    await a.act('restore-file');
    assert.match(a.main.innerHTML, /Review backup/);
    if (source === '#add') { a.link(); a.link(true); }
    else a.tap({ act: 'add' });
    assert.equal(a.open(), false);
    assert.match(a.get('#toast').innerHTML, /backup/);
    assert.match(a.main.innerHTML, /Review backup/);
    await a.act('restore-cancel');
    assert.doesNotMatch(a.main.innerHTML, /Review backup/);
    assert.equal(a.open(), false);
    assert.equal(a.storage.writes, 0);
    a.link();
    assert.ok(a.open());
  });
}

test('iPhone consumes #add during Replace and finishes the confirmed restore once', async () => {
  const a = await iphone();
  a.tap(plan);
  await a.act('restore-file');
  const read = Promise.withResolvers();
  a.store.loadState = () => read.promise;
  await a.act('restore-confirm');
  a.link();
  assert.equal(a.open(), false);
  read.resolve({ json: a.store.json });
  await settle();
  assert.equal(a.saved().entries[0].note, 'Lunch');
  assert.equal(a.storage.writes, 1);
  assert.equal(a.open(), false);
  a.link();
  assert.ok(a.open());
});

for (const method of ['importFile', 'exportFile']) {
  test('iPhone consumes #add while awaiting ' + method + ' and releases it on cancel', async () => {
    const picker = Promise.withResolvers();
    const a = await iphone({ [method]: () => picker.promise });
    a.tap(plan);
    await a.act(method === 'importFile' ? 'restore-file' : 'save-file');
    a.link();
    assert.equal(a.open(), false);
    picker.resolve({ cancelled: true });
    await settle();
    assert.match(a.get('#fileStatus').textContent, /Cancelled/);
    assert.equal(a.open(), false);
    a.link();
    assert.ok(a.open());
  });
}

test('iPhone preserves a manual file read through review and cancel', async () => {
  const a = await iphone(null);
  a.tap(plan);
  await a.act('restore-file');
  const read = Promise.withResolvers();
  a.chooseFile({ size: incoming.length, arrayBuffer: () => read.promise });
  a.link(true);
  assert.equal(a.open(), false);
  read.resolve(new TextEncoder().encode(incoming).buffer);
  await settle();
  assert.match(a.main.innerHTML, /Review backup/);
  await a.act('restore-cancel');
  assert.equal(a.open(), false);
  a.link();
  assert.ok(a.open());
});

test('iPhone consumes #add while reading a manual file and allows a fresh request on failure', async () => {
  const a = await iphone(null);
  a.tap(plan);
  await a.act('restore-file');
  const read = Promise.withResolvers();
  a.chooseFile({ size: 1, arrayBuffer: () => read.promise });
  a.link();
  assert.equal(a.open(), false);
  read.reject(Error('Read failed'));
  await settle();
  assert.match(a.get('#fileStatus').textContent, /Could not read/);
  assert.equal(a.open(), false);
  a.link();
  assert.ok(a.open());
});

test('a rejected oversized manual file does not block a fresh Add on iPhone', async () => {
  const a = await iphone(null);
  a.tap(plan);
  await a.act('restore-file');
  a.chooseFile({ size: 8 * 1024 * 1024 + 1, arrayBuffer: assert.fail });
  await settle();
  assert.match(a.get('#fileStatus').textContent, /8 MiB/);
  a.link();
  assert.ok(a.open());
});

test('iPhone consumes external Add until a pasted backup draft is cleared', async () => {
  const a = await iphone();
  a.tap(plan);
  a.get('#backupText').value = 'unfinished';
  a.link();
  assert.equal(a.open(), false);
  assert.match(a.main.innerHTML, /Restore from pasted text/);
  assert.equal(a.get('#backupText').value, 'unfinished');
  a.get('#backupText').value = '';
  a.link();
  assert.ok(a.open());
});
