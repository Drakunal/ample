const assert = require('node:assert/strict');
const test = require('node:test');
const { openApp } = require('./forecast-app');

const dec = '2026-12', jan = '2027-01';
const date = dec + '-12';
const amount = (from, amount) => ({ from, amount });
const empty = { version: 2, items: [], entries: [], goals: [] };
const house = { version: 1, goal: { price: 7500000, target: '2029-01' }, items: [], entries: [], fund: { moves: [] } };

test('inspecting an Android ledger preserves every record without replacing the current plan', () => {
  const android = openApp({
    savedAt: 1234,
    items: [
      { id: 'a', name: 'Rent', planned: 480, hist: [amount(dec, 480), amount(jan, 500)],
        fhist: [{ from: dec, fixed: true }, { from: jan, fixed: false }], once: { [jan]: 0 } },
      { id: 'b', name: 'Rent', from: jan }
    ],
    entries: [
      { id: 'e', itemId: 'a', amount: 480, date, via: 'pay', note: 'Dinner & <friends>', at: 100 },
      { id: 'old', itemId: 'former', amount: 75.25, date }
    ],
    sources: [{ id: 'salary', hist: [amount(dec, 12000)] }],
    goals: [{ id: 'trip', kind: 'trip', price: 45000, by: '2027-05', moves: [{ id: 'm', month: dec, date, amount: 52 }] }],
    invest: [{ id: 'v', kind: 'mf', goalId: 'trip', once: { [jan]: 410 }, hist: [amount(dec, 400)] }],
    contribs: [{ id: 'c', invId: 'v', date: jan + '-01', amount: 410, at: 120, via: 'pay' }],
    loans: [{ id: 'l', amount: 600, date, from: 'v', repays: [{ id: 'r', amount: 89, date, to: 'cash' }] }]
  }).saved();
  const app = openApp({ items: [{ id: 'current' }] }), before = app.saved(), info = {};
  const plan = app.inspectIPhoneBackup(JSON.stringify(android, null, 2), info);
  assert.equal(info.version, 2);
  assert.deepEqual(plan, android);
  assert.deepEqual(openApp(plan).saved(), android);
  assert.deepEqual(app.plan(), before);
  assert.equal(app.storage.writes, 0);
});

test('older plans retain numeric IDs, zero overrides, unsorted histories and pre-source salary', () => {
  const app = openApp({});
  const plan = app.inspectIPhoneBackup(JSON.stringify({
    ...empty, incomes: [amount(dec, 42000)],
    items: [{ id: 7, planned: 75, once: { [jan]: 0 } }],
    entries: [{ itemId: 7, date, amount: 42 }],
    invest: [{ monthly: 300 }, { hist: [amount(jan, 500), amount(dec, 250)] }]
  }));
  assert.equal(plan.items[0].id, '7');
  assert.equal(plan.entries[0].itemId, '7');
  assert.deepEqual(plan.items[0].hist, [amount(dec, 75)]);
  assert.equal(plan.items[0].once[jan], 0);
  assert.deepEqual(plan.sources[0].hist, [amount(dec, 42000)]);
  assert.deepEqual(plan.invest[0].hist, [amount(dec, 300)]);
  assert.deepEqual(plan.invest[1].hist, [amount(dec, 250), amount(jan, 500)]);
});

test('only a used v1 fund becomes a house goal and its migrated IDs survive reopening', () => {
  const app = openApp({}), info = {};
  assert.deepEqual(app.inspectIPhoneBackup(JSON.stringify(house)).goals, []);
  const fund = { start: 35, moves: [{ amount: 25, month: dec }] };
  const plan = app.inspectIPhoneBackup(JSON.stringify({ ...house, fund }), info);
  assert.equal(info.version, 1);
  assert.equal(plan.version, 2);
  const goal = plan.goals[0];
  assert.ok(goal.id && goal.moves[0].id);
  assert.equal(goal.kind, 'house');
  assert.equal(goal.start, 35);
  assert.equal(goal.moves[0].date, dec + '-01');
  assert.deepEqual(openApp(plan).saved().goals, plan.goals);
});

test('a deposit saved just after midnight across a month boundary must never shift to the previous month', () => {
  // 2026-12-31 10:01 UTC, expressed in each device’s local calendar.
  const east = openApp({}, new Date(2027, 0, 1, 0, 1));
  const west = openApp({}, new Date(2026, 11, 31, 2, 1));
  const raw = JSON.stringify({ ...empty, goals: [{ moves: [{ month: jan, amount: 100 }] }] });
  assert.equal(east.inspectIPhoneBackup(raw).goals[0].moves[0].month, jan);
  assert.throws(() => west.inspectIPhoneBackup(raw), { message: 'month' });
  assert.equal(west.storage.writes, 0);
});

test('reject damaged records before a lossy normalization can reach review', () => {
  const app = openApp({}), before = app.saved();
  const bad = [
    { created: 'not a month' }, { savedAt: -1 }, { savedAt: Number.MAX_SAFE_INTEGER + 1 },
    { items: [null] }, { sources: {} }, { invest: [false] }, { goals: [[]] }, { contribs: null },
    { entries: [{ amount: 2, date: '2026-02-29' }] }, { entries: [{ date, amount: 1e11 }] },
    { entries: [{ date, amount: 5, at: 1.1 }] }, { contribs: [{ date, amount: -1 }] },
    { loans: [{ amount: 75, date, repays: [{ amount: 0, date }] }] },
    { goals: [{ kind: 'constructor', price: 42 }] }, { goals: [{ moves: [{ month: dec, amount: 1, date: 'bad' }] }] },
    { items: [{ id: 'food', planned: 1 }, { id: 'food', planned: 2 }] },
    { items: [{ id: 5, planned: 1 }, { id: '5', planned: 2 }] },
    { items: [{ id: 'a', planned: 0 }, { id: 'a!', planned: 1 }] }, { entries: [{ date, amount: 1, itemId: 'bad id' }] },
    { items: [{ hist: [{ from: dec, amount: -1 }] }] }, { items: [{ planned: 1, fhist: [{ from: dec, fixed: 'false' }] }] },
    { items: [{ planned: 1, once: { [jan]: -1 } }] }, { invest: [{ monthly: 1, hist: {} }] }, { sources: [{ hist: [null] }] },
    { incomes: [{ from: dec }] }, { incomes: [{ from: 'bad', amount: 300 }] },
    { ...house, fund: { moves: 'broken' } }, { ...house, goal: {} }, { ...house, goals: [{ price: 50 }] }
  ];
  for (const fields of bad) {
    assert.throws(() => app.inspectIPhoneBackup(JSON.stringify({ ...empty, ...fields })),
      { message: 'invalid' }, JSON.stringify(fields));
  }
  assert.deepEqual(app.plan(), before);
  assert.equal(app.storage.writes, 0);
});

test('inspection never invents a blank financial record or silently drops a damaged v1 fund', () => {
  const app = openApp({});
  for (const fields of [
    { ...house, goalSet: 'true' }, { ...house, goal: { ...house.goal, target: 'invalid' } },
    { ...house, fund: { moves: [], start: -1 } },
    { items: [{}] }, { goals: [{}] }, { invest: [{}] }, { sources: [{}] },
    { entries: [{ date }] }, { entries: [{ amount: 40 }] }, { entries: [{ date, amount: null }] },
    { entries: [{ id: '', date, amount: 40 }] }, { contribs: [{ date, amount: 40 }] },
    { loans: [{ date, amount: 100, repays: [{ date }] }] }, { goals: [{ moves: [{ month: dec }] }] }
  ]) {
    assert.throws(() => app.inspectIPhoneBackup(JSON.stringify({ ...empty, ...fields })),
      { message: 'invalid' }, JSON.stringify(fields));
  }
  assert.equal(app.storage.writes, 0);
});

test('reject future schemas, broken JSON, nonfinite amounts and excessive nesting', () => {
  const app = openApp({});
  assert.throws(() => app.inspectIPhoneBackup(JSON.stringify({ ...empty, version: 3 })), { message: 'version' });
  for (const raw of ['{', 'null', '{}', '{"version":2}', '{"version":2,"items":[{"planned":1e999}],"entries":[],"goals":[]}',
    JSON.stringify({ ...empty, extra: null }).replace('null', '['.repeat(64) + ']'.repeat(64))]) {
    assert.throws(() => app.inspectIPhoneBackup(raw), { message: 'invalid' });
  }
  const note = '[{"\\'.repeat(80);
  const raw = JSON.stringify({ ...empty, entries: [{ date, amount: 1, note }] });
  assert.equal(app.inspectIPhoneBackup(raw).entries[0].note, note);
});

test('the 8 MiB bound counts UTF-8 bytes, including pasted non-ASCII text', () => {
  const app = openApp({});
  const body = JSON.stringify({ ...empty, entries: [{ date, amount: 1, note: '₹' }] });
  const raw = body + ' '.repeat(8 * 1024 * 1024 - Buffer.byteLength(body));
  assert.equal(app.inspectIPhoneBackup(raw).entries[0].note, '₹');
  assert.throws(() => app.inspectIPhoneBackup(raw + ' '), { message: 'size' });
});
