const test = require('node:test');
const assert = require('node:assert/strict');
const { openApp } = require('./forecast-app');

const settle = () => new Promise(resolve => setImmediate(resolve));
const plan = { act: 'nav', view: 'plan' };
const incoming = JSON.stringify({
  version: 2, created: '2026-11', goals: [], items: [], savedAt: 23,
  entries: [{ id: 'a', itemId: 'other', note: 'Lunch', amount: 175.50, date: '2026-11-12' }]
});
const empty = JSON.stringify({ version: 2, created: '2026-12', items: [], entries: [], goals: [], savedAt: 42 });

async function launch(raw = empty, options = {}) {
  const store = {
    json: raw, writes: [],
    async loadState() { return this.json == null ? {} : { json: this.json }; },
    async saveState(call) {
      this.writes.push(call);
      if (this.fail) throw Error('Disk full');
      if ('expectedJSON' in call && call.expectedJSON !== this.json) return { written: false };
      if (this.protect && !call.force) return { written: false };
      this.json = call.json;
      return { written: true };
    }
  };
  const files = {
    exports: [], imports: 0, raw: incoming,
    async exportFile({ json }) { this.exports.push(json); return { cancelled: false }; },
    async importFile() { this.imports++; return { cancelled: false, json: this.raw }; },
    ...options.files
  };
  const Capacitor = {
    isNativePlatform: () => true, getPlatform: () => options.platform || 'ios',
    isPluginAvailable: name => name === 'NestBackup' || name === 'AmpleFiles' && !options.unregistered,
    Plugins: { NestBackup: store, AmpleFiles: files }
  };
  const app = openApp({}, undefined, undefined, {
    raw, window: { Capacitor, ampleRequiresPhoneCopy: options.marker ?? true }
  });
  await settle();
  app.tap(plan);
  store.writes.length = 0;
  const act = async act => { app.tap({ act }); await settle(); };
  return { ...app, store, files, act, status: () => app.get('#fileStatus').textContent };
}

test('Files requires a marked iPhone and registered, callable methods independently', async () => {
  for (const options of [{ platform: 'android' }, { marker: false }, { unregistered: true }]) {
    const a = await launch(empty, options);
    assert.doesNotMatch(a.main.innerHTML, /Save to Files|Restore from Files/);
    assert.match(a.main.innerHTML, /Copy backup/);
    assert.match(a.main.innerHTML, /Restore from pasted text/);
  }
  const a = await launch(empty, { files: { exportFile: null } });
  assert.doesNotMatch(a.main.innerHTML, /Save to Files/);
  assert.match(a.main.innerHTML, /Restore from Files/);
});

test('Plan includes the bundled policy only on the marked iPhone, even without Files', async () => {
  for (const options of [{ platform: 'android' }, { marker: false }]) {
    const a = await launch(empty, options);
    assert.doesNotMatch(a.main.innerHTML, /privacyLink|privacyPolicy/);
  }
  const a = await launch(null, { unregistered: true });
  assert.match(a.main.innerHTML, /href="#privacyPolicy"/);
  assert.match(a.main.innerHTML, /<article [^>]*id="privacyPolicy"[^>]* hidden>/);
  await a.act('privacy');
  assert.equal(a.get('#privacyPolicy').hidden, false);
  assert.equal(a.storage.raw(), null);
  assert.deepEqual(a.store.writes, []);
});

test('reading the policy preserves a Files review without copying or committing the plan', async () => {
  const a = await launch();
  await a.act('restore-file');
  assert.match(a.main.innerHTML, /Review backup/);
  await a.act('privacy');
  assert.equal(a.get('#privacyPolicy').hidden, false);
  await a.act('privacy');
  assert.equal(a.get('#privacyPolicy').hidden, true);
  assert.equal(a.storage.writes, 0);
  assert.deepEqual(a.store.writes, []);
  assert.deepEqual(a.files.exports, []);
  assert.equal(a.files.imports, 1);
  await a.act('restore-confirm');
  assert.equal(a.saved().entries[0].amount, 175.5);
});

test('export captures committed bytes only, including during a pending private retry', async () => {
  const a = await launch();
  assert.match(a.main.innerHTML, /Save to Files/);
  a.store.fail = true;
  await a.act('add-item');
  await a.act('save-file');
  assert.deepEqual(a.files.exports, [a.storage.raw()]);
  assert.notEqual(a.files.exports[0], a.store.json);
  a.storage.replace({ ...a.saved(), items: [] });
  await a.act('save-file');
  assert.equal(a.files.exports.length, 1);
});

test('an unregistered Files plugin preserves manual file review with byte limits and strict UTF-8', async () => {
  const a = await launch(empty, { unregistered: true });
  assert.match(a.main.innerHTML, /Restore from a file/);
  await a.act('restore-file');
  a.chooseFile({ size: 8 * 1024 * 1024 + 1, arrayBuffer: assert.fail });
  await settle();
  assert.match(a.status(), /8 MiB/);
  await a.act('restore-file');
  a.chooseFile(new Blob([Uint8Array.of(0xff)]));
  await settle();
  assert.match(a.status(), /Could not read/);
  await a.act('restore-file');
  a.chooseFile(new Blob([incoming]));
  await settle();
  assert.match(a.main.innerHTML, /Review backup/);
  await a.act('restore-confirm');
  assert.equal(a.saved().entries[0].amount, 175.5);
  assert.equal(a.files.imports, 0);
});

test('a manual file that finishes reading after leaving Plan is ignored', async () => {
  const a = await launch(empty, { unregistered: true });
  let finish;
  await a.act('restore-file');
  a.chooseFile({ size: 1, arrayBuffer: () => new Promise(resolve => { finish = resolve; }) });
  a.tap({ act: 'nav', view: 'home' });
  a.tap(plan);
  finish(new TextEncoder().encode(incoming));
  await settle();
  assert.doesNotMatch(a.main.innerHTML, /Review backup/);
  assert.equal(a.storage.writes, 0);
});

test('empty install imports, cancellation and failed reads never create a local key', async () => {
  const a = await launch(null);
  await a.act('save-file');
  assert.deepEqual(a.files.exports, []);
  await a.act('restore-file');
  assert.match(a.main.innerHTML, /Review backup/);
  await a.act('restore-cancel');
  a.files.importFile = async () => ({ cancelled: true });
  await a.act('restore-file');
  a.files.importFile = async () => { throw Error('provider path'); };
  await a.act('restore-file');
  assert.doesNotMatch(a.status(), /provider path/);
  assert.doesNotMatch(a.main.innerHTML, /Review backup/);
  assert.equal(a.storage.raw(), null);
  assert.equal(a.store.writes.length, 0);
  a.files.importFile = async () => ({ cancelled: false, json: incoming });
  await a.act('restore-file');
  await a.act('restore-confirm');
  assert.equal(a.saved().entries[0].amount, 175.5);
  assert.equal(a.store.writes.at(-1).expectedJSON, null);
});

test('the review is detached, survives a local failure, commits once and supports retryable Undo', async () => {
  const a = await launch();
  const before = a.saved();
  await a.act('restore-file');
  assert.match(a.main.innerHTML, /Review backup/);
  assert.doesNotMatch(a.main.innerHTML, /Lunch/);
  assert.equal(a.storage.writes, 0);
  a.storage.blocked = true;
  await a.act('restore-confirm');
  assert.deepEqual(a.saved(), before);
  assert.equal(a.store.writes.length, 0);
  assert.match(a.main.innerHTML, /Review backup/);
  a.storage.blocked = false;
  a.tap({ act: 'restore-confirm' });
  await a.act('restore-confirm');
  assert.equal(a.storage.writes, 1);
  assert.equal(a.store.writes.length, 1);
  assert.equal(a.store.writes[0].expectedJSON, empty);
  assert.equal(a.saved().entries[0].amount, 175.5);
  const saved = a.storage.raw();
  assert.equal(a.store.json, saved);
  a.storage.blocked = true;
  await a.act('undo-restore');
  assert.equal(a.storage.raw(), saved);
  assert.equal(a.store.writes.length, 1);
  a.storage.blocked = false;
  await a.act('undo-restore');
  assert.deepEqual(a.saved().entries, []);
  assert.equal(a.store.json, a.storage.raw());
  assert.equal(a.store.writes.at(-1).expectedJSON, saved);
  assert.ok(a.saved().savedAt > JSON.parse(saved).savedAt);
});

test('a failed mirror preserves the restored plan and protected retry needs fresh consent', async () => {
  const a = await launch(incoming);
  a.files.raw = empty;
  await a.act('restore-file');
  assert.match(a.main.innerHTML, /empty/i);
  a.store.fail = true;
  await a.act('restore-confirm');
  const saved = a.storage.raw();
  assert.equal(a.saved().entries.length, 0);
  assert.equal(a.store.json, incoming);
  assert.equal(a.get('#mirrorStatus').hidden, false);
  a.store.fail = false;
  a.store.protect = true;
  await a.act('retry-mirror');
  assert.equal(a.store.json, incoming);
  assert.equal(a.store.writes.at(-1).force, false);
  assert.match(a.get('#mirrorStatus').innerHTML, /replace-phone-copy/);
  await a.act('replace-phone-copy');
  assert.equal(a.store.json, saved);
  assert.equal(a.storage.writes, 1);
  assert.equal(a.get('#mirrorStatus').hidden, true);
});

test('stale local or private bytes at the same timestamp block Replace and Undo', async () => {
  for (const undo of [false, true]) for (const phone of [false, true]) {
    const a = await launch();
    await a.act('restore-file');
    if (undo) await a.act('restore-confirm');
    const changed = { ...a.saved(), created: '2024-12' };
    if (phone) a.store.json = JSON.stringify(changed);
    else a.storage.replace(changed);
    const local = a.storage.raw(), privateCopy = a.store.json;
    await a.act(undo ? 'undo-restore' : 'restore-confirm');
    assert.equal(a.storage.raw(), local);
    assert.equal(a.store.json, privateCopy);
    assert.match(a.status(), /changed|check|conflict/i);
  }
});

test('late Files results and navigation during confirmation cannot replace the plan', async () => {
  for (const confirm of [false, true]) {
    const a = await launch();
    let finish;
    const wait = () => new Promise(resolve => { finish = resolve; });
    if (confirm) {
      await a.act('restore-file');
      a.store.loadState = wait;
      await a.act('restore-confirm');
    } else {
      a.files.importFile = wait;
      await a.act('restore-file');
    }
    a.tap({ act: 'nav', view: 'home' });
    a.tap(plan);
    finish(confirm ? { json: empty } : { json: incoming, cancelled: false });
    await settle();
    assert.doesNotMatch(a.main.innerHTML, /Review backup/);
    assert.equal(a.storage.writes, 0);
  }
});

test('pasted text and Files share the same validation and replacement path', async () => {
  const a = await launch();
  a.get('#backupText').value = incoming;
  await a.act('restore');
  assert.match(a.main.innerHTML, /Review backup/);
  await a.act('restore-cancel');
  a.get('#backupText').value = incoming.replace('2026-11-12', '2026-11-31');
  await a.act('restore');
  await a.act('restore-confirm');
  assert.doesNotMatch(a.main.innerHTML, /Review backup/);
  assert.equal(a.storage.writes, 0);
  a.get('#backupText').value = incoming;
  await a.act('restore');
  await a.act('restore-confirm');
  assert.equal(a.saved().entries[0].amount, 175.5);
});

test('fresh restore requires explicit absence and an affirmative private write result', async () => {
  const a = await launch(null);
  await a.act('restore-file');
  for (const response of [undefined, null, [], { json: null }, { json: 4 }, { failed: true }]) {
    a.store.loadState = async () => response;
    await a.act('restore-confirm');
    assert.equal(a.storage.writes, 0);
    assert.equal(a.store.writes.length, 0);
  }
  a.store.loadState = async () => ({});
  a.store.saveState = async () => ({});
  await a.act('restore-confirm');
  assert.equal(a.storage.writes, 1);
  assert.equal(a.get('#mirrorStatus').hidden, false);
});

test('an interrupted phone acknowledgment can be verified without replaying a restore', async () => {
  const a = await launch(null);
  await a.act('restore-file');
  a.store.saveState = async ({ json }) => {
    a.store.json = json;
    throw Error('Acknowledgment lost');
  };
  await a.act('restore-confirm');
  assert.equal(a.get('#mirrorStatus').hidden, false);
  a.store.saveState = async () => ({ written: false });
  await a.act('retry-mirror');
  assert.equal(a.get('#mirrorStatus').hidden, true);
  assert.equal(a.storage.writes, 1);
});

test('after relaunch a protected older copy still requires a checked explicit replacement', async () => {
  const a = await launch(incoming);
  a.files.raw = empty;
  a.store.fail = true;
  await a.act('restore-file');
  await a.act('restore-confirm');
  const b = await launch(a.storage.raw());
  b.store.json = incoming;
  b.store.protect = true;
  b.pause();
  await settle();
  await b.act('retry-mirror');
  assert.match(b.get('#mirrorStatus').innerHTML, /replace-phone-copy/);
  b.store.json = incoming.replace('Lunch', 'Dinner');
  await b.act('replace-phone-copy');
  assert.match(b.store.json, /Dinner/);
  b.store.json = incoming;
  await b.act('replace-phone-copy');
  assert.equal(b.store.json, b.storage.raw());
  assert.equal(b.storage.writes, 0);
});

test('recheck the review month before replacing, but allow Undo after month rollover', async () => {
  const a = await launch();
  await a.act('restore-file');
  a.resume(new Date(2027, 0, 1));
  await a.act('restore-confirm');
  assert.equal(a.storage.writes, 0);
  await a.act('restore-file');
  await a.act('restore-confirm');
  assert.equal(a.saved().entries.length, 1);
  a.resume(new Date(2027, 1, 1));
  await a.act('undo-restore');
  assert.equal(a.saved().entries.length, 0);
  assert.equal(a.store.json, a.storage.raw());
});

test('backgrounding and concurrent picker taps keep exactly one candidate', async () => {
  const a = await launch();
  let finish, calls = 0;
  a.files.importFile = () => { calls++; return new Promise(resolve => { finish = resolve; }); };
  await a.act('restore-file');
  await a.act('restore-file');
  await a.act('save-file');
  a.pause();
  assert.equal(calls, 1);
  assert.equal(a.files.exports.length, 0);
  a.storage.replace({ ...a.saved(), created: '2026-10' });
  finish({ json: incoming, cancelled: false });
  await settle();
  await a.act('restore-confirm');
  assert.equal(a.storage.writes, 0);
  assert.doesNotMatch(a.main.innerHTML, /Review backup/);
});

test('failed export never announces success or places financial text on the clipboard', async () => {
  for (const result of [{ cancelled: true }, {}, null, 'error']) {
    const a = await launch(incoming);
    a.files.exportFile = async () => {
      if (result === 'error') throw Error('Lunch');
      return result;
    };
    await a.act('save-file');
    assert.doesNotMatch(a.status(), /saved to Files|Lunch/);
    assert.equal(a.get('#backupText').value, undefined);
    assert.equal(a.storage.writes, 0);
  }
});
