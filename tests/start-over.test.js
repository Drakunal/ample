const assert = require('node:assert/strict');
const test = require('node:test');
const { openApp, openIPhone, phoneStore } = require('./forecast-app');
const { nest, ample } = require('./iphone-fixtures');

const migration = 'nest.v1.pre-goals', unreadable = 'nest.v1.unreadable';
const copies = [[unreadable, '{'], [migration, nest], ['nest.insTab', 'wealth'], ['other.app', 'keep']];
const settle = () => new Promise(resolve => setImmediate(resolve));
const plan = { act: 'nav', view: 'plan' };
function confirm(app) {
  const button = { act: 'reset' };
  app.tap(button);
  app.tap(button);
}

for (const platform of ['Web', 'Android', 'iPhone']) {
  test(platform + ' keeps all recovery data when a confirmed reset cannot save', async () => {
    const phone = phoneStore(null, platform === 'Android' ? 'android' : 'ios');
    const start = { raw: nest, copies };
    const app = platform === 'iPhone' ? openIPhone(phone, start)
      : openApp({}, undefined, platform === 'Android' ? phone : undefined, start);
    await settle();
    app.tap(plan);
    const before = app.saved(), mirror = phone.json, writes = phone.writes.length;
    app.storage.blocked = true;
    confirm(app);
    await settle();
    assert.deepEqual(app.plan(), before);
    assert.deepEqual(app.saved(), before);
    assert.deepEqual(app.storage.copies, new Map(copies));
    assert.equal(phone.writes.length, writes);
    assert.equal(phone.json, mirror);
    assert.match(app.get('#toast').innerHTML, /could not start over/i);
    assert.doesNotMatch(app.get('#toast').innerHTML, /data-act="undo"/);
    app.storage.blocked = false;
    confirm(app);
    await settle();
    assert.equal(app.saved().entries.length, 0);
    assert.deepEqual(app.storage.copies, new Map(copies.slice(2)));
    if (platform !== 'Web') assert.equal(phone.json, app.storage.raw());
  });
}

test('Web clears a stale migration copy even after v2 startup, preserving unrelated keys', async () => {
  const app = openApp({}, undefined, undefined, { raw: ample, copies, timers: true });
  app.tap(plan);
  const button = { act: 'reset' };
  app.tap(button);
  app.advance(6001);
  app.tap(button);
  await settle();
  assert.equal(app.saved().entries.length, 2);
  assert.deepEqual(app.storage.copies, new Map(copies));
  app.tap(button);
  await settle();
  assert.deepEqual(app.storage.copies, new Map(copies.slice(2)));
  const reopened = openApp({}, undefined, undefined, { raw: app.storage.raw(), copies: app.storage.copies });
  assert.deepEqual(reopened.plan(), app.saved());
  assert.equal(reopened.plan().entries.length, 0);
});

test('a changed Web ledger blocks reset and preserves both fallback copies', async () => {
  const app = openApp({}, undefined, undefined, { raw: nest, copies });
  app.tap(plan);
  app.storage.replace(JSON.parse(ample));
  confirm(app);
  await settle();
  assert.equal(app.storage.raw(), ample);
  assert.deepEqual(app.storage.copies, new Map(copies));
  assert.match(app.get('#toast').innerHTML, /changed/i);
});

test('a confirmed reset of an unreadable startup can still start a fresh plan', async () => {
  const app = openApp({}, undefined, undefined, { raw: '{', copies });
  app.tap(plan);
  confirm(app);
  await settle();
  assert.equal(app.saved().version, 2);
  assert.deepEqual(app.saved().entries, []);
  assert.deepEqual(app.storage.copies, new Map(copies.slice(2)));
});

for (const key of [migration, unreadable]) {
  test('blocked removal of ' + key + ' warns and still attempts the other key', async () => {
    const app = openApp({}, undefined, undefined, { raw: nest, copies });
    const before = app.saved();
    app.tap(plan);
    app.storage.removalBlocked = key;
    confirm(app);
    await settle();
    assert.equal(app.saved().entries.length, 0);
    assert.equal(app.storage.copies.has(key), true);
    assert.equal(app.storage.copies.has(key === migration ? unreadable : migration), false);
    assert.match(app.get('#toast').innerHTML, /could not remove/i);
    app.tap({ act: 'undo' });
    assert.deepEqual(app.saved(), { ...before, savedAt: app.saved().savedAt });
  });
}

test('an expired reset is not offered again after undoing a later spend', async () => {
  const app = openApp({}, undefined, undefined, { raw: nest, timers: true });
  app.tap(plan);
  confirm(app);
  await settle();
  app.advance(6001);
  app.tap({ act: 'add' });
  app.tap({ act: 'key', k: '8' });
  app.submit();
  assert.equal(app.saved().entries.length, 1);
  app.tap({ act: 'undo' });
  app.advance(100);
  app.tap({ act: 'undo' });
  assert.deepEqual(app.saved().entries, []);
});

test('Android takes one dated snapshot before committing reset and preserves it through Undo', async () => {
  const pending = Promise.withResolvers(), backups = [];
  const phone = phoneStore(null, 'android');
  phone.status = async () => ({ last: Date.now() });
  phone.backupNow = request => { backups.push(request); return pending.promise; };
  const app = openApp({}, undefined, phone, { raw: nest, copies });
  await settle();
  app.tap(plan);
  const before = app.storage.raw();
  confirm(app);
  app.tap({ act: 'reset', armed: '1' });
  assert.equal(app.storage.raw(), before);
  assert.equal(app.storage.copies.get(migration), nest);
  pending.resolve();
  await settle();
  assert.equal(app.saved().entries.length, 0);
  assert.equal(phone.json, app.storage.raw());
  assert.deepEqual(app.storage.copies, new Map(copies.slice(2)));
  app.tap({ act: 'undo' });
  await settle();
  assert.deepEqual(app.saved().entries, JSON.parse(before).entries);
  assert.equal(phone.json, app.storage.raw());
  assert.deepEqual(backups.map(({ json, force }) => [json, force]), [[before, true]]);
});

test('a plan changed while Android saves its snapshot is never reset', async () => {
  const pending = Promise.withResolvers();
  const phone = phoneStore(null, 'android');
  phone.status = async () => ({ last: Date.now() });
  phone.backupNow = () => pending.promise;
  const app = openApp({}, undefined, phone, { raw: nest, copies });
  await settle();
  app.tap(plan);
  const writes = phone.writes.length;
  confirm(app);
  app.storage.replace(JSON.parse(ample));
  pending.resolve();
  await settle();
  assert.equal(app.storage.raw(), ample);
  assert.equal(phone.writes.length, writes);
  assert.deepEqual(app.storage.copies, new Map(copies));
  assert.match(app.get('#toast').innerHTML, /changed/i);
});

test('a failed Undo keeps the reset plan and retries without restoring legacy keys', async () => {
  const phone = phoneStore();
  const app = openIPhone(phone, { raw: nest, copies });
  await settle();
  const before = app.saved();
  app.tap(plan);
  confirm(app);
  await settle();
  const reset = app.saved(), writes = phone.writes.length;
  app.storage.blocked = true;
  app.tap({ act: 'undo' });
  assert.match(app.get('#toast').innerHTML, /Try Undo again/);
  assert.deepEqual(app.plan(), reset);
  assert.equal(phone.writes.length, writes);
  app.storage.blocked = false;
  app.tap({ act: 'undo' });
  await settle();
  assert.deepEqual(app.saved(), { ...before, savedAt: app.saved().savedAt });
  assert.ok(app.saved().savedAt > reset.savedAt);
  assert.equal(phone.json, app.storage.raw());
  assert.deepEqual(app.storage.copies, new Map(copies.slice(2)));
});

test('a failed iPhone mirror leaves the local reset committed and the phone copy retryable', async () => {
  const phone = phoneStore();
  const app = openIPhone(phone, { raw: nest, copies });
  await settle();
  const before = phone.json;
  app.tap(plan);
  phone.unavailable = true;
  confirm(app);
  await settle();
  const reset = app.storage.raw();
  assert.deepEqual(app.saved().entries, []);
  assert.equal(phone.json, before);
  assert.deepEqual(app.storage.copies, new Map(copies.slice(2)));
  assert.match(app.get('#mirrorStatus').innerHTML, /Retry phone copy/);
  phone.unavailable = false;
  app.tap({ act: 'retry-mirror' });
  await settle();
  assert.equal(phone.json, reset);
  assert.equal(app.storage.raw(), reset);
});

test('Web reset drops a pending restore preview without changing a separate export', async () => {
  const app = openApp({}, undefined, undefined, { raw: ample, copies });
  app.tap(plan);
  app.get('#backupText').value = nest;
  app.tap({ act: 'restore' });
  assert.match(app.main.innerHTML, /data-act="restore-confirm"/);
  confirm(app);
  await settle();
  assert.doesNotMatch(app.main.innerHTML, /data-act="restore-confirm"/);
  app.tap({ act: 'restore-confirm' });
  await settle();
  assert.equal(app.saved().entries.length, 0);
  app.get('#backupText').value = nest;
  app.tap({ act: 'restore' });
  app.tap({ act: 'restore-confirm' });
  await settle();
  assert.equal(app.saved().entries.length, 1);
  assert.equal(app.saved().version, 2);
  assert.equal(app.storage.copies.has(migration), false);
});

// Android's private file can reach disk before its WebView storage batch.
// Capture the real bridge requests and reopen with independently chosen bytes.
async function launchAndroid(native, startup) {
  const { webcrypto } = require('node:crypto');
  const window = { crypto: webcrypto };
  const phone = {
    async loadState() { return native; },
    async status() { return { last: Date.now() }; },
    async backupNow() {}
  };
  function nextWrite() {
    const mirror = Promise.withResolvers();
    phone.saveState = async request => { mirror.resolve(request); return { written: true }; };
    return mirror.promise;
  }
  const first = nextWrite();
  const app = openApp({}, undefined, phone, { ...startup, window });
  return { app, nextWrite, request: await first };
}

test('Android retries only the confirmed cleanup after interrupted WebView persistence', async () => {
  const initial = await launchAndroid({}, { raw: nest, copies });
  assert.equal(initial.request.resetCleanup, undefined);
  const stale = initial.app.storage.raw();
  const pending = initial.nextWrite();
  initial.app.tap(plan);
  confirm(initial.app);
  const { json, resetCleanup } = await pending;
  assert.match(resetCleanup, /^[a-f0-9]{64}$/);
  assert.equal(json, initial.app.storage.raw());
  assert.equal(JSON.parse(json).resetCleanup, undefined);
  assert.deepEqual(initial.app.storage.copies, new Map(copies.slice(2)));

  // Both the prior v1 bytes and the migrated v2 bytes can be on disk.
  for (const raw of [nest, stale, json]) {
    const recovered = await launchAndroid({ json, resetCleanup }, { raw, copies });
    assert.equal(recovered.app.storage.raw(), json);
    assert.deepEqual(recovered.app.storage.copies, new Map(copies.slice(2)));
    assert.equal(recovered.request.ackCleanup, undefined);
  }
  const clean = await launchAndroid({ json, resetCleanup }, { raw: json, copies: copies.slice(2) });
  assert.equal(clean.request.ackCleanup, resetCleanup);

  // Empty state alone, an older bridge, a different reset or changed bytes
  // must never authorize deletion of a newly created recovery copy.
  const other = JSON.stringify({ ...JSON.parse(json), savedAt: JSON.parse(json).savedAt + 1 });
  const changed = [[unreadable, 'different'], [migration, nest]];
  for (const [native, retained] of [
    [{ json }, copies],
    [{ json: other, resetCleanup }, copies],
    [{ json, resetCleanup }, changed],
    [{ json, resetCleanup }, copies.slice(1)]
  ]) {
    const reopened = await launchAndroid(native, { raw: stale, copies: retained });
    assert.deepEqual(reopened.app.storage.copies, new Map(retained));
  }
  const blocked = await launchAndroid({ json, resetCleanup }, { raw: stale, copies, blocked: true });
  assert.equal(blocked.app.storage.raw(), stale);
  assert.deepEqual(blocked.app.storage.copies, new Map(copies));
  assert.equal(blocked.request.ackCleanup, undefined);
});

test('Android can recover both a reset and immediate Undo after clock rollback and a hard stop', async () => {
  const future = new Date(2028, 0, 1).getTime();
  const raw = JSON.stringify({ ...JSON.parse(ample), savedAt: future });
  const { app, nextWrite } = await launchAndroid({}, { raw, copies });
  const before = app.saved();
  const stale = app.storage.raw();
  app.tap(plan);
  const resetRequest = nextWrite();
  confirm(app);
  const reset = await resetRequest;
  const resetPlan = JSON.parse(reset.json);
  assert.ok(resetPlan.savedAt > future);
  assert.deepEqual(resetPlan.entries, []);

  const undoRequest = nextWrite();
  app.tap({ act: 'undo' });
  const undo = await undoRequest;
  assert.ok(app.saved().savedAt > resetPlan.savedAt);
  assert.deepEqual(app.saved(), { ...before, savedAt: app.saved().savedAt });
  assert.notEqual(undo.resetCleanup, reset.resetCleanup);
  for (const { json, resetCleanup } of [reset, undo]) {
    assert.match(resetCleanup, /^[a-f0-9]{64}$/);
    const recovered = await launchAndroid({ json, resetCleanup }, { raw: stale, copies });
    assert.equal(recovered.app.storage.raw(), json);
    assert.deepEqual(recovered.app.storage.copies, new Map(copies.slice(2)));
    const next = await launchAndroid({ json, resetCleanup }, { raw: json, copies: copies.slice(2) });
    assert.equal(next.request.ackCleanup, resetCleanup);
  }
  const mismatched = await launchAndroid({ json: undo.json, resetCleanup: reset.resetCleanup }, { raw: stale, copies });
  assert.deepEqual(mismatched.app.storage.copies, new Map(copies));
});
