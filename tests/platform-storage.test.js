const assert = require('node:assert/strict');
const test = require('node:test');
const { openApp } = require('./forecast-app');

const settle = () => new Promise(resolve => setImmediate(resolve));
const plan = { act: 'nav', view: 'plan' };
const androidCopy = /Documents\/Ample|Documents, then|quick settings|twice a day|one last backup|backup-now/i;

function launch(platform, plugin, overrides = {}, windowOverrides = {}) {
  const events = {};
  const App = {
    async addListener(name, handler) { events[name] = handler; },
    async getLaunchUrl() { return {}; }
  };
  const Capacitor = {
    getPlatform: () => platform,
    isNativePlatform: () => platform !== 'web',
    Plugins: { App, NestBackup: plugin },
    isPluginAvailable: name => name === 'NestBackup' && !!plugin,
    ...overrides
  };
  return { app: openApp({}, undefined, undefined, { window: { Capacitor, ...windowOverrides } }), events, Capacitor };
}

function spend(app) {
  app.tap({ act: 'add' });
  for (const k of '480') app.tap({ act: 'key', k });
  app.get('#fNote').value = 'Dinner';
  app.submit();
}

function tourText(app) {
  app.tap({ act: 'tour-start' });
  const steps = [];
  for (let i = 0; i < 5; i++) {
    steps.push(app.get('#tour').querySelector('.tour-text').textContent);
    app.tap({ act: 'tour-next' });
  }
  return steps.join(' ');
}

for (const platform of ['web', 'ios']) {
  test(platform + ' with no backup plugin saves locally and offers only manual backup', async () => {
    let registrations = 0;
    const { app, events } = launch(platform, undefined, {
      registerPlugin() {
        registrations++;
        return { async loadState() { throw Error('Unimplemented'); } };
      }
    });
    await settle();
    assert.equal(registrations, 0);
    assert.equal(events.backButton, undefined);
    spend(app);
    assert.deepEqual(app.saved().entries.map(e => [e.amount, e.note]), [[480, 'Dinner']]);
    app.tap(plan);
    assert.match(app.main.innerHTML, /data-act="copy-backup"/);
    assert.match(app.main.innerHTML, /data-act="restore-file"/);
    assert.doesNotMatch(app.main.innerHTML, androidCopy);
    assert.doesNotMatch(tourText(app), androidCopy);
  });
}

test('iOS uses a private copy without Android exports, including pause, resume and Undo', async () => {
  const copies = [];
  const { app, events } = launch('ios', {
    async loadState() { return {}; },
    async saveState({ json }) { copies.push(JSON.parse(json)); return { written: true }; }
  });
  await settle();
  assert.equal(events.backButton, undefined);
  events.appUrlOpen({ url: 'nest://add' });
  assert.ok(app.get('#sheet').classList.contains('open'));
  app.tap({ act: 'key', k: '7' });
  app.submit();
  assert.deepEqual(copies.at(-1).entries.map(e => e.amount), [7]);
  const count = copies.length;
  events.pause();
  events.resume();
  assert.equal(copies.length, count + 1);
  assert.deepEqual(copies.at(-1), app.saved());
  app.tap({ act: 'undo' });
  assert.deepEqual(copies.at(-1).entries, []);
  app.tap(plan);
  assert.match(app.main.innerHTML, /mirrorStatus/);
  assert.doesNotMatch(app.main.innerHTML, androidCopy);
});

test('iOS retries a registered recovery plugin without replaying a committed expense', async () => {
  let reads = 0, writes = 0, exports = 0;
  const store = {
    async loadState() { if (!reads++) throw Error('Unavailable'); return {}; },
    async saveState() { return { written: ++writes !== 2 }; },
    async status() { exports++; return {}; },
    async backupNow() { exports++; }
  };
  const { app } = launch('ios', undefined, {
    isPluginAvailable: () => true, registerPlugin: () => store
  });
  await settle();
  spend(app);
  assert.equal(app.storage.writes, 0);
  assert.equal(app.get('#fNote').value, 'Dinner');
  await settle();
  app.submit();
  await settle();
  app.tap(plan);
  assert.match(app.get('#mirrorStatus').innerHTML, /retry-mirror/);
  app.tap({ act: 'retry-mirror' });
  await settle();
  assert.equal(writes, 3);
  assert.equal(exports, 0);
  assert.equal(app.storage.writes, 1);
  assert.deepEqual(app.saved().entries.map(e => e.amount), [480]);
});

for (const platform of ['android', 'ios']) {
  test(platform + ' must check its required plugin even if the first lookup fails', async () => {
    const target = platform === 'ios' ? { ampleRequiresPhoneCopy: true } : {};
    const { app, Capacitor } = launch(platform, undefined, {}, target);
    await settle();
    spend(app);
    assert.ok(app.get('#spendError').textContent);
    assert.equal(app.storage.writes, 0);
    assert.equal(app.get('#fNote').value, 'Dinner');
    const saved = [];
    Capacitor.Plugins.NestBackup = {
      async loadState() { return {}; },
      async saveState({ json }) { saved.push(JSON.parse(json)); return { written: true }; }
    };
    Capacitor.isPluginAvailable = () => true;
    app.tap({ act: 'retry-recovery' });
    await settle();
    app.submit();
    assert.equal(app.storage.writes, 1);
    assert.deepEqual(saved.at(-1).entries.map(e => e.amount), [480]);
  });
}

test('the iPhone recovery requirement cannot block a browser save', async () => {
  const { app } = launch('web', undefined, {}, { ampleRequiresPhoneCopy: true });
  await settle();
  spend(app);
  assert.equal(app.storage.writes, 1);
  assert.deepEqual(app.saved().entries.map(e => e.amount), [480]);
});

for (const damaged of [true, false]) {
  test('first iPhone launch ' + (damaged ? 'keeps Retry phone check visible' : 'offers the tour after an empty read'), async () => {
    const NestBackup = {
      async loadState() {
        if (damaged) throw Error('Damaged phone copy');
        return {};
      },
      async saveState() { return { written: true }; }
    };
    const Capacitor = {
      getPlatform: () => 'ios', isNativePlatform: () => true,
      Plugins: { NestBackup }, isPluginAvailable: name => name === 'NestBackup'
    };
    const app = openApp({}, undefined, undefined, {
      timers: true, raw: null, window: { Capacitor, ampleRequiresPhoneCopy: true }
    });
    await settle();
    app.advance(1000);
    assert.equal(!!app.get('#tour'), !damaged);
    assert.equal(app.get('#recoveryStatus').hidden, !damaged);
    if (damaged) assert.match(app.get('#recoveryStatus').innerHTML, /retry-recovery/);
    assert.equal(app.storage.writes, 0);
  });
}

test('Android retains dated backups, tour instructions and Back when available', async () => {
  const backups = [];
  const { app, events } = launch('android', {
    async loadState() { return {}; },
    async saveState() { return { written: true }; },
    async status() { return { last: Date.now() }; },
    async backupNow({ json }) { backups.push(JSON.parse(json)); }
  });
  await settle();
  app.tap({ act: 'add' });
  events.backButton();
  assert.ok(!app.get('#sheet').classList.contains('open'));
  app.tap(plan);
  assert.match(app.main.innerHTML, /Documents\/Ample/);
  assert.match(app.main.innerHTML, /data-act="backup-now"/);
  app.tap({ act: 'backup-now' });
  await settle();
  assert.deepEqual(backups, [app.saved()]);
  assert.match(tourText(app), /quick settings.*Documents\/Ample/i);
});

test('Plan updates in place if a late Android plugin also needs a second read', async () => {
  const { app, Capacitor } = launch('android');
  await settle();
  app.tap(plan);
  assert.doesNotMatch(app.main.innerHTML, /data-act="backup-now"/);
  let reads = 0;
  Capacitor.isPluginAvailable = () => true;
  Capacitor.Plugins.NestBackup = {
    async loadState() { if (!reads++) throw Error('Try again'); return {}; },
    async saveState() { return { written: true }; },
    async status() { return { last: Date.now() }; },
    async backupNow() {}
  };
  app.tap({ act: 'retry-recovery' });
  await settle();
  app.tap({ act: 'retry-recovery' });
  await settle();
  assert.equal(reads, 2);
  assert.match(app.main.innerHTML, /data-act="backup-now"/);
  assert.match(app.main.innerHTML, /mirrorStatus/);
});
