const assert = require('node:assert/strict');
const test = require('node:test');
const { openApp } = require('./forecast-app');

const dec = '2026-12', jan = '2027-01', feb = '2027-02';
const row = (from, amount) => ({ from, amount });
const trip = { id: 'trip', kind: 'trip', name: 'Trip', price: 7000, by: jan };
const edit = { act: 'budget-edit', id: 'food' }, save = { act: 'budget-save' };
const text = el => el.innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

function editor(changes = {}) {
  const app = openApp({
    sources: [{ id: 'salary', hist: [row(dec, 5000)] }],
    items: [{ id: 'food', name: 'Food', hist: [row(dec, 900), row(feb, 1500)] }, { id: 'bus', planned: 600 }],
    goals: [trip], ...changes
  });
  app.tap({ act: 'nav', view: 'plan' });
  app.tap({ act: 'preview' });
  app.tap(edit);
  return app;
}

function preview(app, amount = 1200) {
  app.draft(amount);
  app.advance(200);
  assert.equal(app.get('#budgetGoals').hidden, false);
  return text(app.get('#budgetGoals'));
}

function goalList(plan) {
  const app = openApp(plan);
  app.tap({ act: 'nav', view: 'goals' });
  return text(app.main);
}

test('unchanged cash still shows Trip moving later and the saved list tracks Save and Undo', () => {
  const app = editor({ entries: [{ itemId: 'food', date: jan + '-01', amount: 1300 }] });
  const result = preview(app);
  assert.match(text(app.get('#budgetImpact')), /No change to money left/);
  assert.match(result, /Trip.*Target Jan 2027.*Draft estimate Feb 2027/);
  assert.match(result, /₹300 short by the end of January/);
  assert.match(app.get('#budgetEditor').innerHTML, /id="budgetGoalStatus"[^>]*aria-live="polite"/);
  assert.match(app.get('#budgetGoalStatus').textContent, /Trip.*Feb.*₹300/);
  assert.equal(app.get('#budgetSave').disabled, false);
  assert.equal(app.storage.writes, 0);
  assert.match(goalList(app.saved()), /Target Jan 2027.*Expected Jan 2027/);
  app.tap(save);
  assert.match(goalList(app.saved()), /Target Jan 2027.*Expected Feb 2027/);
  assert.match(preview(editor(app.saved()), 900), /Back on track.*₹300/);
  app.tap({ act: 'undo' });
  assert.match(goalList(app.saved()), /Target Jan 2027.*Expected Jan 2027/);
});

test('pasting an amount with a rupee sign keeps one currency prefix and the same forecast', () => {
  const app = editor();
  const pasted = preview(app, '₹1,200.00');
  assert.equal(app.get('#budgetPrefix').hidden, true);
  assert.equal(app.get('#budgetAmount').value, '₹1,200.00');
  assert.equal(preview(app, '1200'), pasted);
  assert.equal(app.get('#budgetPrefix').hidden, false);
});

test('cash updates immediately, only the last valid draft announces, and clearing input removes stale results', () => {
  const app = editor();
  app.draft(1200);
  assert.match(text(app.get('#budgetImpact')), /₹300 less/);
  const superseded = app.pendingTimer();
  app.advance(150);
  app.draft('900.01');
  superseded(); // A callback already queued when the user changed the amount.
  app.advance(199);
  assert.equal(app.get('#budgetGoals').hidden, true);
  assert.equal(app.get('#budgetGoalStatus').textContent, '');
  app.advance(1);
  assert.match(text(app.get('#budgetGoals')), /₹0\.01 short/);
  assert.match(app.get('#budgetGoalStatus').textContent, /₹0\.01/);
  for (const value of ['', '1.', '900.00']) {
    app.draft(value);
    assert.equal(app.get('#budgetGoals').hidden, true);
    assert.equal(app.get('#budgetGoalStatus').textContent, '');
    assert.equal(app.pendingTimer(), undefined);
  }
  assert.equal(app.storage.writes, 0);
});

test('Cancel and reopening the same item invalidate a pending comparison even at the same amount', () => {
  const app = editor();
  app.draft(1200);
  const cancelled = app.pendingTimer();
  app.tap({ act: 'budget-cancel' });
  app.tap(edit);
  app.draft(1200);
  cancelled();
  assert.equal(app.get('#budgetGoals').hidden, true);
  app.advance(200);
  assert.match(text(app.get('#budgetGoals')), /₹300 short/);
  assert.equal(app.storage.writes, 0);
});

test('a stale plan or rollover while waiting cannot show results or authorize a save', () => {
  for (const replace of [
    app => app.storage.replace({ ...app.saved(), goals: [] }),
    app => app.resume(new Date(2027, 0, 1, 12))
  ]) {
    const app = editor();
    app.draft(1200);
    replace(app);
    app.advance(200);
    assert.equal(app.get('#budgetGoals').hidden, true);
    assert.equal(app.get('#budgetSave').disabled, true);
    assert.match(app.get('#budgetError').textContent, /changed/);
    app.tap(save);
    assert.equal(app.storage.writes, 0);
  }
});

test('Save before the timer fires preserves a failed-write error and permits one successful retry', () => {
  const app = editor();
  app.draft(1200);
  const pending = app.pendingTimer();
  app.storage.blocked = true;
  app.tap(save);
  pending();
  app.advance(200);
  assert.match(app.get('#budgetError').textContent, /Could not save/);
  assert.equal(app.get('#budgetAmount').value, '1200');
  assert.equal(app.storage.writes, 0);
  app.storage.blocked = false;
  app.tap(save);
  assert.equal(app.storage.writes, 1);
  assert.match(goalList(app.saved()), /Expected Feb 2027/);
});

test('migrated v1 and sparse v2 plans can preview and discard an edit without a write', () => {
  for (const legacy of [
    { version: 1, goal: { price: 35000, target: jan, downPct: 20, feesPct: 0 }, fund: { start: 0, moves: [] } },
    { version: 2, goals: [trip] }
  ]) {
    const app = editor({ sources: undefined, goals: [], ...legacy, incomes: [row(dec, 4400)], items: [{ id: 'food', planned: 900 }] });
    const original = app.saved();
    assert.match(preview(app), /Draft estimate Feb 2027.*₹300 short/);
    app.tap({ act: 'budget-cancel' });
    assert.deepEqual(app.saved(), original);
    assert.equal(app.storage.writes, 0);
  }
});

test('a larger January gap is visible even with an unchanged February finish', () => {
  const app = editor({ goals: [{ ...trip, price: 7100 }] });
  const result = preview(app);
  assert.match(result, /Draft estimate Feb 2027/);
  assert.match(result, /₹100.*₹400/);
  assert.doesNotMatch(result, /months? later/);
});

test('a later finish can still meet the target', () => {
  const app = editor({ goals: [{ ...trip, by: feb }] });
  const result = preview(app);
  assert.match(result, /Target Feb 2027.*Draft estimate Feb 2027/);
  assert.doesNotMatch(result, /short|behind|missed/i);
});

test('a fixed contribution can change coverage without changing any goal dates', () => {
  const app = editor({ goals: [{ ...trip, monthly: 3500 }] });
  const result = preview(app);
  assert.match(result, /Jan.*₹300.*fixed/i);
  assert.doesNotMatch(result, /Trip|Draft estimate/);
  assert.match(app.get('#budgetGoalStatus').textContent, /₹300/);
  const later = editor({
    goals: [{ ...trip, monthly: 3000 }],
    sources: [{ hist: [row(dec, 5000), row(feb, 4100)] }],
    items: [{ id: 'food', planned: 900, until: feb }, { id: 'bus', planned: 600 }]
  });
  assert.match(preview(later, 500), /Feb.*₹400/);
});

test('two automatic goals each have a ₹50 gap, and changing disclosure state never edits the plan', () => {
  const goal = { ...trip, price: 3400 };
  const app = editor({ goals: [goal, { ...goal, id: 'bike', name: 'Bike' }] });
  const result = preview(app);
  assert.match(result, /Trip.*₹50.*Bike.*₹50/);
  assert.match(app.get('#budgetGoals').innerHTML, /aria-controls="budgetGoalDetails"/);
  assert.match(app.get('#budgetGoals').innerHTML, /aria-expanded="false"/);
  for (const expanded of [true, false]) {
    app.tap({ act: 'budget-details' });
    assert.equal(app.get('#budgetGoalDetails').hidden, !expanded);
    assert.equal(app.get('[data-act="budget-details"]').getAttribute('aria-expanded'), String(expanded));
    assert.equal(app.pendingTimer(), undefined);
  }
  assert.equal(app.storage.writes, 0);
});

test('a newly missed target ranks before an existing shortfall and preserves escaped goal names', () => {
  const app = editor({ goals: [
    { ...trip, price: 3600, name: 'Already late' },
    { ...trip, price: 3400, name: '<Trip> & bike' }
  ] });
  const result = preview(app);
  assert.match(result, /&lt;Trip&gt; &amp; bike.*Already late/);
  assert.doesNotMatch(app.get('#budgetGoals').innerHTML, /<Trip>/);
});

test('no changed goal or commitment leaves the preview quiet', () => {
  for (const goals of [[], [{ ...trip, start: 7000 }], [{ ...trip, price: 0 }], [trip]]) {
    const app = editor({ goals, invest: [{ id: 'fund', goalId: 'trip', monthly: 100, rate: 0 }] });
    app.draft(1200);
    if (!goals.length) assert.equal(app.pendingTimer(), undefined);
    app.advance(200);
    assert.equal(app.get('#budgetGoals').hidden, true);
    assert.equal(app.get('#budgetGoalStatus').textContent, '');
  }
  assert.match(goalList({ goals: [{ ...trip, price: 0 }] }), /Set a target amount/);
  assert.match(goalList({ goals: [{ ...trip, start: 7000 }] }), /Fully saved/);
});

test('a lost finish date preserves a known gap and never invents one for a past or distant target', () => {
  // Inspect only the forecast. The explanation includes the ₹0.01 edit itself.
  const compare = by => preview(editor({
    goals: [{ ...trip, by, price: 1200 }], sources: [{ hist: [row(dec, 1)] }],
    items: [{ id: 'food', planned: 0, until: jan }]
  }), '0.01').split('Why did this change?')[0];
  assert.match(compare('2126-11'), /₹0\.01/);
  const beyond = compare('2126-12'), past = compare('2026-11');
  assert.match(beyond, /unavailable|unknown|beyond/i);
  assert.match(past, /passed/i);
  assert.doesNotMatch(beyond + past, /₹0\b/);
});
