const assert = require('node:assert/strict');
const test = require('node:test');
const { openIPhone, phoneStore } = require('./forecast-app');
const { nest: raw } = require('./iphone-fixtures');

const settle = () => new Promise(resolve => setImmediate(resolve));
const legacy = JSON.parse(raw);
const migrationKey = 'nest.v1.pre-goals', unreadableKey = 'nest.v1.unreadable';

for (const undo of [true, false]) {
  const path = undo ? 'Start over and immediate Undo' : 'completed Start over';
  test('iPhone v1 startup followed by ' + path + ' survives cold launch', async () => {
    // Boot with v1 WebView bytes to exercise startup migration. A separate
    // unreadable key from an earlier failure controls for removeItem.
    const store = phoneStore();
    const app = openIPhone(store, { raw, copies: [[unreadableKey, '{']] });
    await settle();
    const before = app.saved();
    assert.equal(before.version, 2);
    assert.equal(before.savedAt, legacy.savedAt);
    assert.deepEqual(before.entries.map(e => [e.id, e.itemId, e.date, e.amount]), [['1', '7', '2025-12-31', 42.5]]);
    assert.equal(before.items[0].id, '7');
    assert.deepEqual(before.sources[0].hist, legacy.incomes);
    assert.deepEqual(before.goals.map(g => [g.kind, g.by, g.start]), [['house', legacy.goal.target, legacy.fund.start]]);
    assert.deepEqual(before.goals[0].moves.map(m => [m.month, m.amount]), [['2026-01', 25]]);
    assert.equal(store.json, app.storage.raw());
    assert.equal(app.storage.copies.get(migrationKey), raw);

    app.tap({ act: 'nav', view: 'plan' });
    const button = { act: 'reset' };
    app.tap(button);
    await settle();
    assert.deepEqual(app.saved(), before);
    assert.equal(store.json, app.storage.raw());
    assert.equal(app.storage.copies.get(unreadableKey), '{');
    assert.equal(app.storage.copies.get(migrationKey), raw);
    app.tap(button);
    await settle();
    const reset = app.saved();
    assert.ok(reset.savedAt > before.savedAt);
    assert.deepEqual(reset.entries, []);
    assert.deepEqual(reset.items, []);
    assert.deepEqual(reset.incomes, [{ from: reset.created, amount: 0 }]);
    assert.deepEqual(reset.sources, []);
    assert.deepEqual(reset.goals, []);
    assert.equal(store.writes.at(-1).force, true);
    assert.equal(store.json, app.storage.raw());
    assert.equal(app.storage.copies.has(unreadableKey), false);
    assert.equal(app.storage.copies.has(migrationKey), false);
    assert.match(app.get('#toast').innerHTML, /data-act="undo"/);

    if (undo) {
      app.tap({ act: 'undo' });
      await settle();
      assert.ok(app.saved().savedAt > reset.savedAt);
      assert.deepEqual(app.saved(), { ...before, savedAt: app.saved().savedAt });
      assert.equal(store.json, app.storage.raw());
    }
    const reopened = openIPhone(store, { raw: app.storage.raw(), copies: app.storage.copies });
    await settle();
    assert.deepEqual(reopened.saved(), app.saved());
    assert.deepEqual(reopened.plan(), app.saved());
    assert.equal(store.json, reopened.storage.raw());
    assert.equal(reopened.storage.copies.has(unreadableKey), false);
    assert.equal(reopened.storage.copies.has(migrationKey), false);
  });
}
