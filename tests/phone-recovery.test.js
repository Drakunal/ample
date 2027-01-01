const assert = require('node:assert/strict');
const test = require('node:test');
const { openApp, openIPhone, phoneStore } = require('./forecast-app');

const food = { id: 'food', name: 'Food', planned: 200 };
const rent = { id: 'rent', name: 'Rent', planned: 900, fixed: true };
const local = { version: 2, items: [food, rent], goals: [], entries: [], savedAt: 100 };
const purchase = { id: 'coffee', itemId: 'food', amount: 99, date: '2026-12-05', note: 'Coffee', at: 150 };
const newer = { ...local, entries: [purchase], savedAt: 200 };
const settle = () => new Promise(resolve => setImmediate(resolve));
const copy = data => ({ json: JSON.stringify(data) });

function phoneBackup(loadState) {
  const writes = [], backups = [];
  return {
    writes, backups, loadState,
    async saveState({ json }) { writes.push(JSON.parse(json)); return { written: true }; },
    async backupNow({ json }) { backups.push(JSON.parse(json)); },
    async status() { return { last: 0 }; } // An automatic backup would be due.
  };
}

function dinner(app) {
  app.tap({ act: 'add' });
  app.tap({ act: 'pick-item', id: 'other' });
  for (const k of '480') app.tap({ act: 'key', k });
  app.get('#fNote').value = 'Dinner';
}

function unchanged(app, phone, before) {
  assert.deepEqual(app.plan(), before);
  assert.deepEqual(app.saved(), before);
  assert.equal(app.storage.writes, 0);
  assert.deepEqual(phone.writes, []);
  assert.deepEqual(phone.backups, []);
}

for (const [action, change, planned, amounts] of [
  ['editing a Plan amount', app => app.edit({ item: 'food', k: 'planned' }, 300), 300, [99]],
  ['marking a bill paid', app => app.tap({ act: 'pay', item: 'rent' }), 200, [99, 900]]
]) {
  test(action + ' cannot make a stale plan outrank a pending phone copy', async () => {
    const read = Promise.withResolvers();
    const phone = phoneBackup(() => read.promise);
    const app = openApp(local, undefined, phone);
    const before = app.saved();
    change(app);
    app.pause();
    unchanged(app, phone, before);
    read.resolve(copy(newer));
    await settle();
    assert.deepEqual(app.saved().entries, [purchase]);
    assert.equal(app.saved().savedAt, newer.savedAt);
    assert.equal(app.saved().items[0].planned, food.planned);
    for (const plan of [...phone.writes, ...phone.backups]) assert.deepEqual(plan, app.saved());
    // The same action must work once recovery has finished.
    change(app);
    assert.deepEqual(app.saved().entries[0], purchase);
    assert.equal(app.saved().items[0].planned, planned);
    assert.deepEqual(app.saved().entries.map(e => e.amount), amounts);
  });
}

test('a stale Edit sheet cannot delete a purchase updated by phone recovery', async () => {
  const read = Promise.withResolvers();
  const phone = phoneBackup(() => read.promise);
  const old = { ...purchase, amount: 50, note: 'Old amount' };
  const app = openApp({ ...local, entries: [old] }, undefined, phone);
  app.tap({ act: 'edit', id: old.id });
  read.resolve(copy(newer));
  await settle();
  assert.equal(app.get('#fAmount').textContent, '50');
  assert.deepEqual(app.saved().entries, [purchase]);
  const writes = app.storage.writes, mirrors = phone.writes.length;
  app.tap({ act: 'sheet-delete' });
  assert.deepEqual(app.saved().entries, [purchase]);
  assert.deepEqual(app.plan().entries, [purchase]);
  assert.equal(app.storage.writes, writes);
  assert.equal(phone.writes.length, mirrors);
  assert.ok(app.get('#sheet').classList.contains('open'));
  assert.ok(app.get('#spendError').textContent);
});

test('opening the recovered purchase permits Delete and Undo', async () => {
  const phone = phoneBackup(async () => copy(newer));
  const app = openApp(local, undefined, phone);
  await settle();
  app.tap({ act: 'edit', id: purchase.id });
  assert.equal(app.get('#fAmount').textContent, '99');
  app.tap({ act: 'sheet-delete' });
  assert.deepEqual(app.saved().entries, []);
  assert.deepEqual(phone.writes.at(-1), app.saved());
  app.tap({ act: 'undo' });
  assert.deepEqual(app.saved().entries, [purchase]);
  assert.deepEqual(phone.writes.at(-1), app.saved());
});

for (const action of ['restore-confirm', 'reset']) {
  test(action + ' cannot take a forced snapshot or replace a plan before recovery', async () => {
    const read = Promise.withResolvers();
    const phone = phoneBackup(() => read.promise);
    const copies = [['nest.v1.unreadable', JSON.stringify(newer)]];
    const app = openApp(local, undefined, phone, { copies });
    const before = app.saved();
    app.tap({ act: 'nav', view: 'plan' });
    async function attempt() {
      if (action === 'restore-confirm') app.tap({ act: 'restore-unreadable' });
      app.tap({ act: action, armed: '1' });
      await settle();
      unchanged(app, phone, before);
    }
    await attempt();
    read.reject(new Error('Cannot read phone copy'));
    await settle();
    await attempt();
  });
}

for (const [reason, response] of [
  ['missing result', undefined], ['null result', null], ['array result', []],
  ['an unexpected field', { error: 'Read failed' }],
  ['null JSON', { json: null }], ['empty JSON', { json: '' }], ['broken JSON', { json: '{' }],
  ['non-string JSON', { json: newer }], ['incomplete plan', copy({ version: 2 })],
  ['unsupported version', copy({ ...newer, version: 3 })]
]) {
  test('a phone read with ' + reason + ' cannot be mistaken for an empty store', async () => {
    const phone = phoneBackup(async () => response);
    const app = openApp(local, undefined, phone);
    const before = app.saved();
    await settle();
    dinner(app);
    app.submit();
    await settle();
    unchanged(app, phone, before);
    assert.ok(app.get('#spendError').textContent);
    assert.equal(app.get('#fNote').value, 'Dinner');
  });
}

test('repeated Retry phone check taps share one read and recover the newer copy', async () => {
  const read = Promise.withResolvers();
  let reads = 0;
  const phone = phoneBackup(async () => {
    if (++reads === 1) throw new Error('Cannot read phone copy');
    return read.promise;
  });
  const app = openApp(local, undefined, phone);
  const before = app.saved();
  await settle();
  app.tap({ act: 'retry-recovery' });
  app.tap({ act: 'retry-recovery' });
  assert.equal(reads, 2);
  unchanged(app, phone, before);
  read.resolve(copy(newer));
  await settle();
  assert.deepEqual(app.saved().entries, [purchase]);
  assert.deepEqual(phone.writes, [app.saved()]);
  assert.deepEqual(phone.backups, [app.saved()]);
});

test('a rejected phone read preserves the draft until a successful retry', async () => {
  const phone = phoneBackup(async () => { throw new Error('Cannot read phone copy'); });
  const app = openApp(local, undefined, phone);
  const before = app.saved();
  await settle();
  dinner(app);
  app.submit();
  await settle();
  unchanged(app, phone, before);
  phone.loadState = async () => ({});
  app.submit();
  await settle();
  assert.equal(app.storage.writes, 0);
  assert.equal(app.get('#fNote').value, 'Dinner');
  app.submit();
  await settle();
  assert.deepEqual(app.saved().entries.map(e => [e.itemId, e.amount, e.note]), [['other', 480, 'Dinner']]);
  assert.deepEqual(phone.writes.at(-1), app.saved());
});

test('an empty phone store permits the first save without an initial local plan', async () => {
  const phone = phoneBackup(async () => ({}));
  const app = openApp({}, undefined, phone, { raw: null });
  await settle();
  assert.deepEqual(phone.writes, []);
  assert.deepEqual(phone.backups, []);
  dinner(app);
  app.submit();
  await settle();
  assert.deepEqual(app.saved().entries.map(e => e.amount), [480]);
  assert.deepEqual(phone.writes, [app.saved()]);
});

test('recovery from a v1 phone copy preserves spends and the house fund', async () => {
  const legacy = { version: 1, items: [food], entries: [purchase], fund: { start: 300, moves: [] },
    goal: { price: 2000000, target: '2030-01' } };
  const phone = phoneBackup(async () => copy(legacy));
  const app = openApp({}, undefined, phone, { raw: null });
  await settle();
  const plan = app.saved();
  assert.equal(plan.version, 2);
  assert.deepEqual(plan.entries, [purchase]);
  assert.deepEqual(plan.goals.map(g => [g.kind, g.start, g.by]), [['house', 300, '2030-01']]);
  assert.deepEqual(phone.writes.at(-1), plan);
});

test('an older phone copy cannot replace newer local purchases', async () => {
  const phone = phoneBackup(async () => copy(local));
  const app = openApp(newer, undefined, phone);
  await settle();
  assert.deepEqual(app.saved().entries, [purchase]);
  assert.equal(app.saved().savedAt, newer.savedAt);
  assert.deepEqual(phone.writes.at(-1), app.saved());
});

async function reopenIPhone(app, store) {
  const raw = app.storage.raw();
  const reopened = openIPhone(store, { raw });
  await settle();
  assert.equal(reopened.storage.raw(), raw);
  assert.equal(store.json, raw);
  return reopened;
}

test('iPhone first spend survives a rejected local write, retry, relaunch, edit and Undo', async () => {
  const store = phoneStore();
  const app = openIPhone(store);
  await settle();
  dinner(app);
  app.storage.blocked = true;
  app.submit();
  app.pause();
  await settle();
  assert.equal(app.storage.raw(), null);
  assert.equal(store.writes.length, 0);
  assert.equal(app.get('#fSave').textContent, 'Try again');
  assert.equal(app.get('#fNote').value, 'Dinner');

  app.storage.blocked = false;
  app.resume(new Date(2026, 11, 15, 13));
  app.submit();
  app.submit();
  await settle();
  assert.equal(app.storage.writes, 1);
  assert.equal(store.json, app.storage.raw());
  const saved = app.saved();
  assert.deepEqual(saved.entries.map(e => [e.itemId, e.amount, e.note, e.date]),
    [['other', 480, 'Dinner', '2026-12-15']]);
  const next = await reopenIPhone(app, store);
  assert.match(next.main.innerHTML, /Spent ₹480,.*short by ₹480/);
  next.tap({ act: 'edit', id: saved.entries[0].id });
  next.get('#fNote').value = 'Edited';
  next.submit();
  const edited = next.saved();
  assert.equal(edited.entries[0].note, 'Edited');
  assert.ok(edited.savedAt > saved.savedAt);
  next.tap({ act: 'undo' });
  await settle();
  assert.ok(next.saved().savedAt > edited.savedAt);
  assert.equal(store.json, next.storage.raw());
  const final = await reopenIPhone(next, store);
  assert.deepEqual(final.saved().entries, saved.entries);
});

// Inject a pending bridge failure across a visibility change. A real lock and
// protected-data transition still need separate observation on hardware.
for (const retry of ['Retry phone copy', 'cold launch']) {
  test('iPhone interrupted mirror repairs only the committed spend via ' + retry, async () => {
    const store = phoneStore(JSON.stringify(local));
    const app = openIPhone(store, { raw: store.json });
    await settle();
    const before = store.json;
    const pending = Promise.withResolvers();
    const save = store.saveState;
    const attempts = [];
    store.saveState = ({ json }) => { attempts.push(json); return pending.promise; };
    dinner(app);
    app.submit();
    const committed = app.storage.raw();
    assert.deepEqual(attempts, [committed]);
    app.pause();
    pending.reject(new Error('Copy unavailable'));
    await settle();
    assert.equal(store.json, before);
    assert.ok(attempts.every(json => json === committed));
    assert.deepEqual(app.saved().entries.map(e => e.amount), [480]);
    assert.ok(app.saved().savedAt > local.savedAt);

    store.saveState = save;
    if (retry === 'Retry phone copy') {
      app.resume(new Date(2026, 11, 15, 13));
      app.tap({ act: 'nav', view: 'plan' });
      assert.match(app.get('#mirrorStatus').innerHTML, /Retry phone copy/);
      app.tap({ act: 'retry-mirror' });
      await settle();
      assert.equal(app.get('#mirrorStatus').hidden, true);
      assert.equal(store.writes.at(-1).force, false);
      assert.equal(store.json, committed);
    }
    assert.equal(app.storage.writes, 1);
    assert.equal(app.storage.raw(), committed);
    await reopenIPhone(app, store);
  });
}

test('Retry phone check recovers a newer iPhone plan without replaying a stale draft', async () => {
  const original = JSON.stringify(newer);
  const store = phoneStore(original);
  const read = Promise.withResolvers();
  store.loadState = async () => { throw new Error('Cannot read phone copy'); };
  const app = openIPhone(store, { raw: JSON.stringify(local) });
  await settle();
  assert.match(app.get('#recoveryStatus').innerHTML, /Retry phone check/);
  store.loadState = () => read.promise;
  app.tap({ act: 'retry-recovery' });
  dinner(app);
  app.submit();
  app.pause();
  assert.equal(app.storage.writes, 0);
  assert.equal(store.writes.length, 0);
  read.resolve(copy(newer));
  await settle();
  app.resume(new Date(2026, 11, 15, 13));
  assert.equal(app.get('#recoveryStatus').hidden, true);
  assert.deepEqual(app.saved().entries, [purchase]);
  assert.equal(app.saved().savedAt, newer.savedAt);
  assert.equal(app.get('#fNote').value, 'Dinner');
  app.submit();
  await settle();
  assert.equal(app.get('#fSave').disabled, true);
  assert.equal(app.storage.writes, 1);
  assert.ok(store.writes.every(w => w.json === original));
  assert.equal(store.json, original);
});
