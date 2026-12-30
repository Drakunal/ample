const assert = require('node:assert/strict');
const test = require('node:test');
const { openApp } = require('./forecast-app');

const food = { id: 'food', name: 'Dining', planned: 300 };
const gym = { id: 'gym', name: 'Gym', fixed: true, planned: 500 };
const paid = { id: 'bill', itemId: 'gym', amount: 500, date: '2026-12-12', at: 123, via: 'pay', note: 'Class' };
const undo = { act: 'undo' };
const isOpen = app => app.get('#sheet').classList.contains('open');
const amounts = app => app.saved().entries.map(e => e.amount);
const settle = () => new Promise(resolve => setImmediate(resolve));

function add(app, amount, item = 'other') {
  app.tap({ act: 'add' });
  app.tap({ act: 'pick-item', id: item });
  for (const k of String(amount)) app.tap({ act: 'key', k });
}

function reject(app, fault = 'blocked') {
  const before = app.plan(), raw = app.storage.raw(), writes = app.storage.writes;
  app.storage[fault] = true;
  app.submit();
  app.storage[fault] = false;
  assert.equal(app.storage.raw(), raw);
  assert.equal(app.storage.writes, writes);
  assert.deepEqual(app.plan(), before);
  assert.ok(isOpen(app));
  assert.ok(app.get('#spendError').textContent);
  assert.ok(!app.get('#toast').classList.contains('show'));
}

for (const [fault, reason] of [
  ['blocked', 'a failed write'], ['readBlocked', 'a failed read'], ['serializationBlocked', 'a serialization error']
]) {
  test('the spend draft survives ' + reason + ' and retry saves the latest details once', () => {
    const app = openApp({ items: [food] });
    add(app, '10.01', 'food');
    app.tap({ act: 'pick-date', d: '1' });
    app.get('#fNote').value = 'Coffee';
    reject(app, fault);
    assert.equal(app.get('#fAmount').textContent, '10.01');
    assert.equal(app.get('#fNote').value, 'Coffee');
    assert.equal(app.get('#fDate').value, '2026-12-14');
    reject(app, fault);
    app.tap({ act: 'key', k: 'back' });
    app.tap({ act: 'key', k: '5' });
    app.get('#fNote').value = 'Tea';
    app.submit();
    app.submit(); // A duplicate submit after closing must be harmless.
    assert.equal(app.storage.writes, 1);
    assert.ok(!isOpen(app));
    assert.match(app.get('#toast').innerHTML, /₹10\.05 added to Dining.*Undo/);
    const saved = app.saved();
    assert.deepEqual(amounts(app), [10.05]);
    const [entry] = saved.entries;
    assert.ok(entry.id && entry.at);
    assert.deepEqual(entry, { id: entry.id, at: entry.at, itemId: 'food', amount: 10.05, note: 'Tea', date: '2026-12-14' });
    assert.deepEqual(openApp(saved).saved(), saved);
  });
}

test('cancel does not leak a rejected entry into a later save or its Undo', () => {
  const app = openApp({});
  add(app, 10);
  reject(app);
  assert.match(app.get('#fSave').textContent, /try again/i);
  app.tap({ act: 'sheet-close' });
  assert.ok(!isOpen(app));
  assert.equal(app.storage.writes, 0);
  add(app, 20);
  assert.ok(!app.get('#spendError').textContent);
  assert.equal(app.get('#fNote').value, '');
  app.submit();
  assert.deepEqual(amounts(app), [20]);
  app.tap(undo);
  assert.deepEqual(amounts(app), []);
  app.advance(100);
  app.tap(undo);
  assert.equal(app.storage.writes, 2);
});

test('held Enter cannot retry a failed save, but a deliberate second identical spend works', () => {
  const app = openApp({});
  add(app, 10);
  reject(app);
  app.keydown('Enter', true);
  assert.equal(app.storage.writes, 0);
  app.keydown('Enter');
  add(app, 10);
  app.submit();
  assert.deepEqual(amounts(app), [10, 10]);
  const [a, b] = app.saved().entries;
  assert.notEqual(a.id, b.id);
});

test('editing a note or day keeps the paid marker while changing category removes it', () => {
  const app = openApp({ items: [gym, food], entries: [paid] });
  app.tap({ act: 'edit', id: paid.id });
  app.tap({ act: 'pick-date', d: '0' });
  app.get('#fNote').value = 'Updated';
  reject(app);
  app.submit();
  const updated = { ...paid, note: 'Updated', date: '2026-12-15' };
  assert.deepEqual(app.saved().entries, [updated]);
  app.tap({ act: 'edit', id: paid.id });
  app.tap({ act: 'pick-item', id: food.id });
  reject(app);
  app.submit();
  delete updated.via;
  assert.deepEqual(app.saved().entries, [{ ...updated, itemId: food.id }]);
});

test('a failed matching payment does not move the old bill until retry, and Undo restores it', () => {
  const app = openApp({ items: [gym], entries: [paid] });
  add(app, 500, gym.id);
  reject(app);
  app.submit();
  assert.deepEqual(app.saved().entries, [{ ...paid, date: '2026-12-15' }]);
  app.tap(undo);
  assert.deepEqual(app.saved().entries, [paid]);
});

test('matching a payment on its original day preserves the existing note and never duplicates it', () => {
  const app = openApp({ items: [gym], entries: [paid] }, new Date(2026, 11, 12, 12));
  add(app, 500, gym.id);
  app.submit();
  assert.deepEqual(app.saved().entries, [paid]);
  assert.match(app.get('#toast').innerHTML, /already paid/);
});

for (const [amount, day, date] of [[450, '0', '2026-12-15'], [500, 'next', '2027-01-01']]) {
  test('the same paid category with a different amount or month is a new spend on ' + date, () => {
    const app = openApp({ items: [gym], entries: [paid] });
    add(app, amount, gym.id);
    app.tap({ act: 'pick-date', d: day });
    reject(app);
    app.submit();
    const entries = app.saved().entries;
    assert.deepEqual(amounts(app), [500, amount]);
    assert.deepEqual(entries[0], paid);
    assert.equal(entries[1].date, date);
    assert.equal(entries[1].via, undefined);
  });
}

test('retrying a December purchase in January preserves the chosen day', () => {
  const app = openApp({}, new Date(2026, 11, 31, 23, 30));
  add(app, 25);
  reject(app);
  app.resume(new Date(2027, 0, 1, 0, 1));
  app.submit();
  assert.equal(app.saved().entries[0].date, '2026-12-31');
});

test('opening a second tab after a spend does not invalidate the next save', () => {
  const app = openApp({});
  add(app, 10);
  app.submit();
  add(app, 20);
  const second = openApp(app.saved());
  app.storage.replace(second.saved()); // A second tab normalizes the plan on startup.
  app.submit();
  assert.deepEqual(amounts(app), [10, 20]);
  assert.equal(openApp(app.saved()).storage.raw(), app.storage.raw());
});

test('retry cannot recreate an edited entry removed by another tab with the same save time', () => {
  const app = openApp({ items: [gym], entries: [paid] });
  app.tap({ act: 'edit', id: paid.id });
  app.get('#fNote').value = 'Change';
  reject(app);
  const latest = { ...app.saved(), entries: [] };
  app.storage.replace(latest);
  app.submit();
  assert.deepEqual(app.saved(), latest);
  assert.ok(isOpen(app));
  assert.equal(app.get('#fNote').value, 'Change');
  assert.ok(app.get('#fSave').disabled);
  assert.match(app.get('#spendError').textContent, /changed/);
  assert.equal(app.storage.writes, 0);
});

test('rejected Undo leaves the saved entry visible and both Undo steps recoverable', () => {
  const app = openApp({});
  add(app, 10);
  app.submit();
  add(app, 20);
  app.submit();
  const original = app.saved();
  app.storage.blocked = true;
  app.tap(undo);
  assert.deepEqual(app.saved(), original);
  assert.deepEqual(app.plan(), original);
  app.advance(6000);
  assert.ok(app.get('#toast').classList.contains('show'));
  assert.match(app.get('#toast').innerHTML, /data-act="undo"/);
  app.storage.blocked = false;
  app.tap(undo);
  assert.deepEqual(amounts(app), [10]);
  app.advance(100);
  app.tap(undo);
  assert.deepEqual(amounts(app), []);
  assert.equal(app.storage.writes, 4);
});

test('Undo still follows the original order across spends and a one-tap payment', () => {
  const app = openApp({ items: [gym] });
  add(app, 25);
  app.submit();
  app.tap({ act: 'pay', item: gym.id });
  add(app, 12);
  app.submit();
  assert.deepEqual(amounts(app), [25, 500, 12]);
  for (const remaining of [[25, 500], [25], []]) {
    app.tap(undo);
    assert.deepEqual(amounts(app), remaining);
    app.advance(100);
  }
});

test('Undo cannot overwrite a different plan saved between confirmation and Undo', () => {
  const app = openApp({});
  add(app, 10);
  app.submit();
  const latest = app.saved();
  latest.entries[0].amount = 22;
  app.storage.replace(latest);
  app.tap(undo);
  assert.deepEqual(app.saved(), latest);
  assert.equal(app.storage.writes, 1);
  assert.doesNotMatch(app.get('#toast').innerHTML, /data-act="undo"/);
});

test('a fresh install can retry its first spend', () => {
  const app = openApp({}, undefined, undefined, { raw: null });
  add(app, 10);
  reject(app);
  app.submit();
  assert.deepEqual(amounts(app), [10]);
});

test('a failed startup normalization leaves a valid v1 plan eligible to save after recovery', () => {
  const raw = JSON.stringify({ version: 1, created: '2026-12', items: [gym], entries: [paid],
    goal: { price: 2000000, target: '2030-01' }, fund: { start: 300, moves: [] } });
  const app = openApp({}, undefined, undefined, { raw, blocked: true });
  assert.equal(app.storage.raw(), raw);
  app.storage.blocked = false;
  add(app, 10);
  app.submit();
  assert.deepEqual(amounts(app), [500, 10]);
  assert.equal(app.saved().version, 2);
  assert.equal(app.saved().goals[0].start, 300);
  assert.equal(app.storage.copies.get('nest.v1.pre-goals'), raw);
});

test('an unreadable plan is never replaced by a first spend', () => {
  const raw = '{"broken":';
  const app = openApp({}, undefined, undefined, { raw });
  add(app, 10);
  app.submit();
  assert.equal(app.storage.writes, 0);
  assert.equal(app.storage.raw(), raw);
  assert.equal(app.storage.copies.get('nest.v1.unreadable'), raw);
  assert.ok(isOpen(app));
});

test('a failed startup read cannot turn an existing plan into a blank first spend', () => {
  const app = openApp({ items: [gym], entries: [paid] }, undefined, undefined, { readBlocked: true });
  app.storage.readBlocked = false;
  add(app, 10);
  app.submit();
  assert.equal(app.storage.writes, 0);
  assert.deepEqual(app.saved().entries, [paid]);
  assert.ok(isOpen(app));
});

test('Escape asks before discarding a failed draft and Keep editing allows another attempt', () => {
  const app = openApp({});
  add(app, 8);
  reject(app);
  app.keydown('Escape');
  assert.equal(app.get('#sheetDiscard').hidden, false);
  assert.ok(isOpen(app));
  app.tap({ act: 'keep-spend' });
  assert.equal(app.get('#sheetDiscard').hidden, true);
  app.submit();
  assert.deepEqual(amounts(app), [8]);
});

test('a rejected draft cannot submit through the discard prompt or after it closes', () => {
  const app = openApp({});
  add(app, 8);
  reject(app);
  app.tap({ act: 'dismiss-spend' });
  app.submit();
  assert.ok(isOpen(app));
  app.tap({ act: 'discard-spend' });
  app.submit();
  assert.equal(app.storage.writes, 0);
  assert.ok(!isOpen(app));
});

function phoneBackup() {
  const writes = [];
  return {
    writes,
    loadState: async () => ({}),
    status: async () => ({ last: new Date(2026, 11, 15, 12).getTime() }),
    saveState({ json, force }) {
      writes.push({ plan: JSON.parse(json), force });
      return this.result ? this.result() : Promise.resolve({ written: true });
    }
  };
}

test('a failed spend never reaches Android even on pause, then retry and Undo mirror committed rows', async () => {
  const phone = phoneBackup();
  const app = openApp({}, undefined, phone);
  await settle();
  phone.writes.length = 0; // Ignore startup reconciliation.
  add(app, 10);
  reject(app);
  assert.equal(phone.writes.length, 0);
  app.pause();
  assert.ok(phone.writes.every(w => w.plan.entries.length === 0));
  app.resume(new Date(2026, 11, 15, 13));
  app.submit();
  assert.deepEqual(phone.writes.at(-1).plan, app.saved());
  assert.deepEqual(amounts(app), [10]);
  app.tap(undo);
  assert.deepEqual(amounts(app), []);
  assert.deepEqual(phone.writes.at(-1), { plan: app.saved(), force: true });
});

test('a pending Android read blocks submit and a newer phone plan cannot be overwritten by retry', async () => {
  const phone = phoneBackup();
  let finish;
  phone.loadState = () => new Promise(resolve => { finish = resolve; });
  const app = openApp({}, undefined, phone);
  add(app, 10);
  app.submit();
  assert.equal(app.storage.writes, 0);
  assert.equal(phone.writes.length, 0);
  assert.ok(isOpen(app));
  const latest = { ...app.saved(), entries: [paid], savedAt: 1 };
  finish({ json: JSON.stringify(latest) });
  await settle();
  assert.deepEqual(app.saved(), latest);
  app.submit();
  assert.ok(isOpen(app));
  assert.deepEqual(app.saved(), latest);
  assert.equal(app.storage.writes, 1);
});

for (const [outcome, fail] of [
  ['rejection', async () => { throw new Error('Cannot write phone copy'); }],
  ['skipped write', async () => ({ written: false })],
  ['synchronous failure', () => { throw new Error('Bridge unavailable'); }]
]) {
  test('Android mirror ' + outcome + ' leaves the spend saved and retries only the copy', async () => {
    const phone = phoneBackup();
    const app = openApp({}, undefined, phone);
    await settle();
    phone.result = fail;
    add(app, 10);
    app.submit();
    await settle();
    assert.ok(!isOpen(app));
    assert.deepEqual(amounts(app), [10]);
    assert.match(app.get('#toast').innerHTML, /₹10 added.*Undo/);
    app.tap({ act: 'nav', view: 'plan' });
    assert.match(app.get('#mirrorStatus').innerHTML, /data-act="retry-mirror"/);
    const count = phone.writes.length;
    phone.result = null;
    app.tap({ act: 'retry-mirror' });
    await settle();
    assert.equal(phone.writes.length, count + 1);
    assert.deepEqual(phone.writes.at(-1), { plan: app.saved(), force: false });
    assert.equal(app.get('#mirrorStatus').hidden, true);
    assert.equal(app.storage.writes, 1);
    app.tap(undo);
    assert.deepEqual(amounts(app), []);
  });
}

test('a late mirror failure cannot offer to replay a superseded copy', async () => {
  const phone = phoneBackup();
  const app = openApp({}, undefined, phone);
  await settle();
  let finish;
  phone.result = () => new Promise(resolve => { finish = resolve; });
  add(app, 10);
  app.submit();
  phone.result = null;
  add(app, 20);
  app.submit();
  await settle();
  finish({ written: false });
  await settle();
  app.tap({ act: 'nav', view: 'plan' });
  const count = phone.writes.length;
  app.tap({ act: 'retry-mirror' });
  assert.equal(phone.writes.length, count);
  assert.deepEqual(phone.writes.at(-1).plan, app.saved());
  assert.deepEqual(amounts(app), [10, 20]);
});

test('copy retry cannot replace a recovered phone plan with an older local record', async () => {
  const phone = phoneBackup();
  const local = { items: [gym], entries: [paid], savedAt: 100 };
  const newer = { version: 2, items: [gym], goals: [], savedAt: 200,
    entries: [paid, { id: 'coffee', itemId: 'other', amount: 20, date: '2026-12-13' }] };
  phone.loadState = async () => ({ json: JSON.stringify(newer) });
  phone.result = async () => { throw new Error('Storage full'); };
  const app = openApp(local, undefined, phone, { blocked: true });
  await settle();
  assert.deepEqual(amounts(app), [500]);
  assert.deepEqual(app.plan().entries.map(e => e.amount), [500, 20]);
  app.storage.blocked = false;
  phone.result = null;
  const count = phone.writes.length;
  app.tap({ act: 'nav', view: 'plan' });
  app.tap({ act: 'retry-mirror' });
  await settle();
  assert.equal(phone.writes.length, count);
});

test('the mirror retry never sends a snapshot that another writer already replaced', async () => {
  const phone = phoneBackup();
  const app = openApp({}, undefined, phone);
  await settle();
  phone.result = async () => ({ written: false });
  add(app, 10);
  app.submit();
  await settle();
  app.tap({ act: 'nav', view: 'plan' });
  const latest = app.saved(), count = phone.writes.length;
  latest.entries[0].amount = 40;
  app.storage.replace(latest);
  app.tap({ act: 'retry-mirror' });
  await settle();
  assert.equal(phone.writes.length, count);
  assert.deepEqual(amounts(app), [40]);
});
