const assert = require('node:assert/strict');
const test = require('node:test');
const { openApp } = require('./forecast-app');

const dec = '2026-12', jan = '2027-01', feb = '2027-02';
const row = (from, amount) => ({ from, amount });
const save = { act: 'budget-save' };
const editFood = { act: 'budget-edit', id: 'food' };
const plan = { act: 'nav', view: 'plan' };

function household({ january, later = 1500, spent = 0, early, loan, skipped, income = 10000 } = {}) {
  const hist = [row(dec, 900)];
  if (january !== undefined) hist.push(row(jan, january));
  if (later !== null) hist.push(row(feb, later));
  return {
    items: [
      { id: 'food', name: 'Food', planned: 900, hist },
      { id: 'rent', name: 'Rent', fixed: true, planned: 4000, once: skipped ? { [jan]: 0 } : {} },
      { id: 'bus', name: 'Transport', planned: 600 }
    ],
    sources: [{ id: 'salary', hist: [row(dec, income)] }],
    entries: spent ? [{ id: 'meal', itemId: 'food', date: jan + '-01', amount: spent }] : [],
    invest: [{ id: 'fund', monthly: 1000, once: early ? { [jan]: 700 } : {} }],
    contribs: early ? [{ id: 'paid', invId: 'fund', date: jan + '-01', amount: 700, via: 'pay' }] : [],
    loans: loan ? [{ id: 'loan', from: 'cash', date: jan + '-02', amount: 500,
      repays: [{ id: 'part', to: 'cash', date: jan + '-03', amount: 200 }] }] : []
  };
}

function preview(data = household(), date) {
  const app = openApp(data, date);
  app.tap(plan);
  assert.match(app.main.innerHTML, /data-act="preview"/);
  app.tap({ act: 'preview' });
  return app;
}

function draftFood(data) {
  const app = preview(data);
  app.tap(editFood);
  app.draft(1200);
  return app;
}

function januaryHome(data) {
  const app = openApp(data);
  app.tap({ act: 'next' });
  const label = app.main.innerHTML.match(/aria-label="Left at month end: (-?)₹([\d,]+)\./);
  assert.ok(label, 'January Home shows its cash estimate');
  return Number(label[1] + label[2].replaceAll(',', ''));
}

const text = el => el.innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const rupees = n => '₹' + Math.abs(n).toLocaleString('en-IN');
const balance = n => rupees(n) + (n < 0 ? ' short' : '');

for (const [name, options, amount, before, after] of [
  ['February schedule', {}, 1200, 3500, 3200],
  ['no later changes', { later: null }, 1200, 3500, 3200],
  ['existing January change', { january: 1100 }, 1200, 3300, 3200],
  ['explicit return to the December amount', { january: 1100 }, 900, 3300, 3500],
  ['spending above the original amount', { spent: 1050 }, 1200, 3350, 3200],
  ['spending above both amounts', { spent: 1300 }, 1200, 3100, 3100],
  ['adjusted investment paid early', { early: true }, 1200, 3800, 3500],
  ['cash lent and partly repaid', { loan: true }, 1200, 3200, 2900],
  ['zero budget', {}, 0, 3500, 4400],
  ['shortfall', {}, 4600, 3500, -200],
  ['skipped fixed cost', { skipped: true }, 1200, 7500, 7200],
  ['no income', { income: 0 }, 1200, -6500, -6800]
]) {
  test('January preview matches Home before and after saving with ' + name, () => {
    const app = preview(household(options)), original = app.saved();
    assert.equal(januaryHome(original), before);
    const summary = text(app.get('#preview'));
    assert.match(summary, /January 2027/);
    assert.ok(summary.includes('Left at month end ' + balance(before)), summary);
    app.tap(editFood);
    assert.equal(app.get('#budgetAmount').value, String(options.january ?? 900));
    const editor = text(app.get('#budgetEditor'));
    assert.match(editor, /December stays at ₹900/);
    assert.match(editor, options.later === null ? /Continues until you change it/ : /February stays at ₹1,500/);
    app.draft(amount);
    const impact = text(app.get('#budgetImpact'));
    assert.ok(impact.includes(balance(before) + ' → ' + balance(after)), impact);
    if (options.spent) assert.ok(impact.includes(rupees(options.spent) + ' already spent'), impact);
    if (after === before) assert.match(impact, /no change/i);
    else assert.ok(impact.includes(rupees(after - before) + (after < before ? ' less' : ' more')), impact);
    assert.equal(app.storage.writes, 0);
    app.tap(save);
    assert.equal(app.storage.writes, 1);
    assert.equal(app.get('#budgetEditor').hidden, true);
    const saved = app.saved();
    assert.equal(januaryHome(saved), after);
    const hist = [row(dec, 900), row(jan, amount)];
    if (options.later !== null) hist.push(row(feb, 1500));
    original.items[0].hist = hist;
    assert.deepEqual(saved, { ...original, savedAt: saved.savedAt });
  });
}

test('typing, blur, Cancel and closing the preview leave the plan untouched', () => {
  const app = openApp(household());
  const original = app.saved();
  app.tap({ act: 'next' });
  assert.match(app.main.innerHTML, /data-act="preview"/);
  app.tap({ act: 'preview' });
  app.tap(editFood);
  for (const value of ['1', '12', '120', '1200']) app.draft(value);
  app.blurDraft();
  app.tap({ act: 'budget-cancel' });
  app.tap(editFood);
  assert.equal(app.get('#budgetAmount').value, '900');
  app.tap({ act: 'budget-cancel' });
  app.tap({ act: 'preview-close' });
  assert.equal(app.get('#budget').hidden, true);
  assert.match(app.main.innerHTML, /January 2027/);
  assert.equal(app.storage.writes, 0);
  assert.deepEqual(app.saved(), original);
});

test('the last day of January targets February and does not skip to March', () => {
  const app = preview(household(), new Date(2027, 0, 31, 23, 30));
  assert.match(text(app.get('#preview')), /February 2027/);
  app.tap(editFood);
  assert.equal(app.get('#budgetAmount').value, '1500');
  app.draft(1300);
  app.tap(save);
  assert.deepEqual(app.saved().items[0].hist, [row(dec, 900), row(feb, 1300)]);
});

test('invalid or unchanged amounts cannot save, and grouped rupees preserve the last paisa', () => {
  const app = preview();
  app.tap(editFood);
  for (const value of ['', '-1', '1,20', '1e3', '12abc', '1.234', '10000000000.01', '900.00']) {
    app.draft(value);
    assert.equal(app.get('#budgetSave').disabled, true, value);
    app.tap(save);
    assert.equal(app.storage.writes, 0, value);
  }
  app.draft('₹1,200.01');
  assert.match(text(app.get('#budgetImpact')), /₹300\.01/);
  app.tap(save);
  app.tap(save);
  assert.equal(app.storage.writes, 1);
  assert.equal(app.saved().items[0].hist[1].amount, 1200.01);
});

test('replacing duplicate first rows preserves backdated spending and equal future resets until Undo', () => {
  const data = household();
  data.items[0].from = jan;
  data.items[0].hist = [row(jan, 900), row(jan, 1100), row(feb, 1500), row(feb, 1200)];
  data.items[2].name = 'Food';
  data.entries = [{ id: 'past', itemId: 'food', date: dec + '-01', amount: 75 }];
  const app = preview(data), prior = app.saved();
  app.tap(editFood);
  assert.equal(app.get('#budgetAmount').value, '1100');
  assert.match(text(app.get('#budgetEditor')), /December stays at ₹900 February stays at ₹1,200/);
  app.draft(1200);
  app.tap(save);
  const changed = app.saved();
  assert.deepEqual(changed.items[0].hist, [row(dec, 900), row(jan, 1200), row(feb, 1500), row(feb, 1200)]);
  assert.deepEqual(changed.items[2], prior.items[2]);
  app.tap({ act: 'undo' });
  assert.equal(app.storage.writes, 2);
  assert.deepEqual(app.saved(), { ...prior, savedAt: app.saved().savedAt });
});

test('Undo from a previous save cannot change the baseline under a new draft', () => {
  const app = draftFood();
  app.tap(save);
  app.tap(editFood);
  app.tap({ act: 'undo' });
  app.draft(1400);
  assert.equal(app.storage.writes, 1);
  assert.match(text(app.get('#budgetImpact')), /₹3,200 → ₹3,000/);
});

test('a migrated line keeps its December scalar and rolls forward into February', () => {
  const app = draftFood({
    version: 1, goal: { price: 2000000, target: '2030-01' }, fund: { start: 300, moves: [] },
    items: [{ id: 'food', name: 'Food', planned: 900 }], incomes: [row(dec, 10000)]
  });
  app.tap(save);
  const state = app.saved();
  assert.equal(state.version, 2);
  assert.equal(state.goals[0].start, 300);
  assert.equal(state.items[0].planned, 900);
  const next = openApp(state, new Date(2027, 1, 15, 12));
  next.tap(plan);
  assert.match(next.main.innerHTML, /value="₹1,200" data-item="food"/);
});

test('a line ending in December or becoming fixed in January cannot be edited', () => {
  const data = household();
  data.items[0].until = dec;
  data.items[2].fhist = [{ from: dec, fixed: false }, { from: jan, fixed: true }];
  const app = preview(data);
  assert.doesNotMatch(app.get('#preview').innerHTML, /data-act="budget-edit"/);
  for (const id of ['food', 'bus', 'rent']) {
    app.tap({ act: 'budget-edit', id });
    app.draft(100);
    app.tap(save);
  }
  assert.equal(app.storage.writes, 0);
});

test('a failed save leaves the draft available to retry and a failed Undo keeps that save', () => {
  const app = draftFood(), original = app.saved();
  app.storage.blocked = true;
  app.tap(save);
  assert.deepEqual(app.saved(), original);
  assert.equal(app.get('#budgetAmount').value, '1200');
  assert.ok(app.get('#budgetError').textContent);
  app.storage.blocked = false;
  app.tap(save);
  assert.equal(app.storage.writes, 1);
  app.storage.blocked = true;
  app.tap({ act: 'undo' });
  app.tap(editFood);
  assert.equal(app.get('#budgetAmount').value, '1200');
  assert.equal(app.saved().items[0].hist[1].amount, 1200);
});

test('a rollover during editing cannot retarget the draft to February', () => {
  const app = draftFood(), original = app.saved();
  app.resume(new Date(2027, 0, 1, 0, 1));
  assert.equal(app.get('#budgetSave').disabled, true);
  app.tap(save);
  assert.equal(app.storage.writes, 0);
  assert.deepEqual(app.saved(), original);
});

test('a stale draft cannot overwrite another tab, and review can edit a newly added line', () => {
  const app = draftFood(), other = openApp(app.saved());
  other.tap(plan);
  other.tap({ act: 'add-item', fixed: '0' }); // A new line gets its empty once map on reload.
  const latest = other.saved();
  app.storage.replace(latest);
  app.tap(save);
  assert.deepEqual(app.saved(), latest);
  assert.equal(app.storage.writes, 0);
  app.tap({ act: 'budget-cancel' });
  app.tap({ act: 'budget-review' });
  app.tap({ act: 'budget-edit', id: latest.items.at(-1).id });
  assert.equal(app.get('#budgetEditor').hidden, false);
  assert.equal(app.get('#budgetAmount').value, '0');
  app.draft(500);
  app.tap(save);
  assert.equal(app.storage.writes, 1);
  assert.deepEqual(app.saved().items.at(-1).hist, [row(dec, 0), row(jan, 500)]);
  assert.deepEqual(app.saved().items[0], latest.items[0]);
});

test('Undo checks the stored data even if another edit has the same timestamp', () => {
  const app = draftFood();
  app.tap(save);
  const latest = app.saved();
  latest.items[0].hist = [row(dec, 900), row(jan, 1400)];
  app.storage.replace(latest);
  app.tap({ act: 'undo' });
  assert.deepEqual(app.saved(), latest);
  assert.equal(app.storage.writes, 1);
});

test('a late Android copy must be reviewed before scheduling against it', async () => {
  let loadPhone;
  const mirrors = [];
  const app = openApp(household(), undefined, {
    loadState: () => new Promise(resolve => { loadPhone = resolve; }),
    saveState: async ({ json }) => mirrors.push(JSON.parse(json)),
    status: async () => ({ last: new Date(2026, 11, 15, 12).getTime() })
  });
  app.tap(plan);
  app.tap({ act: 'preview' });
  app.tap(editFood);
  assert.equal(app.get('#budgetEditor').hidden, true);
  assert.equal(app.storage.writes, 0);
  assert.equal(mirrors.length, 0);

  const phone = { ...app.saved(), savedAt: 1 };
  phone.items[0].hist.splice(1, 0, row(jan, 1100));
  loadPhone({ json: JSON.stringify(phone) });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(app.saved(), phone);
  app.tap(editFood);
  assert.equal(app.get('#budgetEditor').hidden, true);
  app.tap({ act: 'budget-review' });
  app.tap(editFood);
  assert.equal(app.get('#budgetAmount').value, '1100');
  app.draft(1200);
  assert.equal(app.compareBudgetGoals().status, 'ready');
  assert.deepEqual(mirrors, [phone]);
  app.tap(save);
  assert.deepEqual(mirrors[1], app.saved());
  assert.deepEqual(app.saved().items[0].hist, [row(dec, 900), row(jan, 1200), row(feb, 1500)]);
});

for (const [label, local] of [['no usable local copy', { version: 0 }], ['an existing local plan', household()]]) {
  test('Android review retries a failed read without overlapping loads with ' + label, async () => {
    const loads = [], mirrors = [];
    const app = openApp(local, undefined, {
      loadState: () => new Promise((resolve, reject) => loads.push({ resolve, reject })),
      saveState: async ({ json }) => mirrors.push(JSON.parse(json)),
      status: async () => ({ last: new Date(2026, 11, 15, 12).getTime() })
    });
    const review = { act: 'budget-review' };
    app.tap(plan);
    app.tap({ act: 'preview' });
    loads[0].reject(new Error('Phone copy unavailable'));
    await new Promise(resolve => setImmediate(resolve));
    app.tap(editFood);
    assert.equal(app.get('#budgetEditor').hidden, true);
    assert.equal(app.storage.writes, 0);
    assert.deepEqual(mirrors, []);

    app.tap(review);
    app.tap(review); // A second pending load could later replace the scheduled change.
    assert.equal(loads.length, 2);
    const phone = { ...openApp(household({ january: 1100 })).saved(), savedAt: 1 };
    loads[1].resolve({ json: JSON.stringify(phone) });
    await new Promise(resolve => setImmediate(resolve));
    app.tap(review);
    app.tap(editFood);
    assert.equal(app.get('#budgetAmount').value, '1100');
    app.draft(1200);
    app.tap(save);
    assert.deepEqual(mirrors, [phone, app.saved()]);
    assert.equal(app.saved().items[0].hist[1].amount, 1200);
  });
}
