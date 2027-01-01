const test = require('node:test');
const assert = require('node:assert/strict');
const { openApp, openIPhone, phoneStore } = require('./forecast-app');
const { nest, ample, invalid } = require('./iphone-fixtures');

const date = new Date(2026, 0, 15, 12);
const settle = () => new Promise(resolve => setImmediate(resolve));
const contents = ({ savedAt, ...plan }) => plan;
const existing = JSON.stringify({
  version: 2, created: '2026-01', savedAt: 300, goals: [], items: [],
  entries: [{ id: 'original', itemId: 'other', date: '2026-01-02', amount: 50 }]
});

async function launch(platform, raw = existing) {
  const store = phoneStore(null, platform);
  const files = {
    async importFile() {
      if (Buffer.byteLength(this.input) > 8 * 1024 * 1024) throw { code: 'TOO_LARGE' };
      return { cancelled: false, json: this.input };
    },
    async exportFile({ json }) { this.output = json; return { cancelled: false }; }
  };
  let app;
  if (platform === 'ios') {
    app = openIPhone(store, { raw, date }, { AmpleFiles: files });
  } else if (platform === 'android') {
    store.status = async () => ({ last: date.getTime() });
    store.backupNow = async call => { store.dated = call; };
    const Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true, Plugins: { NestBackup: store } };
    app = openApp({}, date, undefined, { raw, window: { Capacitor } });
  } else {
    app = openApp({}, date, undefined, { raw });
    app.get('#backupText').closest = () => null; // Copy backup falls back to selected text without a clipboard.
  }
  await settle();
  app.tap({ act: 'nav', view: 'plan' });
  store.writes.length = 0;
  const act = async act => { app.tap({ act }); await settle(); };
  return { app, store, files, act };
}

// Check the app's own displayed balance on both sides of the year boundary.
function balances(app) {
  const left = () => Number(app.main.innerHTML.match(/data-count="([^"]+)" data-key="h-left"/)[1]);
  app.tap({ act: 'nav', view: 'home' });
  const january = left();
  app.tap({ act: 'prev' });
  return [left(), january];
}

async function throughFiles(input, totals) {
  const { app, store, files, act } = await launch('ios');
  const before = app.storage.raw();
  files.input = input;
  await act('restore-file');
  assert.match(app.main.innerHTML, /Review backup/);
  assert.equal(app.storage.raw(), before);
  assert.equal(store.writes.length, 0);
  await act('restore-confirm');
  assert.equal(app.storage.writes, 1);
  assert.equal(store.writes.length, 1);
  assert.equal(store.writes[0].expectedJSON, before);
  assert.equal(store.writes[0].force, true);
  assert.equal(store.json, app.storage.raw());
  assert.ok(app.saved().savedAt > JSON.parse(before).savedAt);
  await act('save-file');
  assert.equal(files.output, store.json);
  assert.deepEqual(balances(app), totals);
  return files.output;
}

async function restoreOn(platform, json, totals) {
  const { app, store, act } = await launch(platform);
  const before = app.storage.raw();
  app.get('#restoreFile').click = () => app.chooseFile(new Blob([json]));
  await act('restore-file');
  assert.match(app.main.innerHTML, /Replace everything with this backup/);
  assert.equal(app.storage.raw(), before);
  assert.equal(store.writes.length, 0);
  await act('restore-confirm');
  assert.equal(app.storage.writes, 1);
  assert.deepEqual(contents(app.saved()), contents(JSON.parse(json)));
  assert.deepEqual(balances(app), totals);
  if (platform === 'android') {
    assert.equal(store.dated.force, true);
    assert.equal(store.dated.json, before);
    assert.equal(store.json, app.storage.raw());
  }
}

for (const platform of ['android', 'web']) {
  test(platform + ' v2 backup survives iPhone Files and file restore with its IDs, schedules and totals', async () => {
    const { app, store, act } = await launch(platform, ample);
    // A round trip alone would miss fields already dropped at startup.
    assert.partialDeepStrictEqual(app.saved(), JSON.parse(ample));
    await act(platform === 'android' ? 'backup-now' : 'copy-backup');
    const input = platform === 'android' ? store.dated.json : app.get('#backupText').value;
    assert.equal(input, app.storage.raw());
    const totals = [8200, 8514]; // January income + repayment − paid bill − investment − loan.
    assert.deepEqual(balances(app), totals);
    const output = await throughFiles(input, totals);
    assert.deepEqual(contents(JSON.parse(output)), contents(app.saved()));
    await restoreOn(platform, output, totals);
  });
}

test('Nest v1 Files import becomes a portable v2 plan with stable migrated IDs', async () => {
  const totals = [8957.5, 9000];
  const output = await throughFiles(nest, totals);
  const plan = JSON.parse(output);
  assert.equal(plan.version, 2);
  assert.equal(plan.items[0].id, '7');
  assert.equal(plan.entries[0].itemId, '7');
  assert.equal(plan.goals[0].kind, 'house');
  assert.equal(plan.goals[0].start, 100);
  assert.equal(plan.goals[0].moves[0].date, '2026-01-01');
  assert.ok(plan.goals[0].id && plan.goals[0].moves[0].id && plan.sources[0].id);
  for (const platform of ['android', 'web']) await restoreOn(platform, output, totals);
});

test('an invalid Files selection clears a previous review without changing either copy', async () => {
  const { app, store, files, act } = await launch('ios');
  const before = app.storage.raw();
  const errors = { malformed: /Could not verify/, unsupported: /different version/, oversized: /8 MiB/, 'too-deep': /Could not verify/ };
  for (const [name, input] of Object.entries(invalid)) {
    files.input = ample;
    await act('restore-file');
    assert.match(app.main.innerHTML, /Review backup/);
    files.input = input;
    await act('restore-file');
    assert.match(app.get('#fileStatus').textContent, errors[name], name);
    assert.doesNotMatch(app.main.innerHTML, /Review backup/, name);
    await act('restore-confirm');
    assert.equal(app.storage.writes, 0, name);
    assert.equal(store.writes.length, 0, name);
    assert.equal(app.storage.raw(), before, name);
    assert.equal(store.json, before, name);
  }
});
