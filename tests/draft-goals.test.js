const assert = require('node:assert/strict');
const test = require('node:test');
const { openApp } = require('./forecast-app');

const dec = '2026-12', jan = '2027-01', feb = '2027-02';
const row = (from, amount) => ({ from, amount });
const trip = { id: 'trip', kind: 'trip', price: 7000, by: jan };
const food = { id: 'food', hist: [row(dec, 900), row(feb, 1500)] };
const salary = { id: 'salary', hist: [row(dec, 5000)] };
const plan = { sources: [salary], items: [food, { id: 'bus', planned: 600 }], goals: [trip] };
const edit = { act: 'budget-edit', id: 'food' }, save = { act: 'budget-save' };
const projected = (reach, gapPaise = 0) => ({ reachStatus: 'projected', reach, deadlineStatus: 'known', gapPaise });

function editor(changes = {}, amount = 1200) {
  const app = openApp({ ...plan, ...changes });
  app.tap({ act: 'nav', view: 'plan' });
  app.tap({ act: 'preview' });
  app.tap(edit);
  app.draft(amount);
  return app;
}

for (const [spent, cash] of [[0, '₹300 less'], [1050, '₹150 less'], [1300, 'No change']]) {
  test('January Food moves Trip even with ₹' + spent + ' spent, without touching the plan', () => {
    const entries = spent ? [{ itemId: 'food', date: jan + '-01', amount: spent }] : [];
    const app = editor({ entries }), original = app.saved();
    assert.ok(app.get('#budgetImpact').innerHTML.includes(cash));
    assert.deepEqual(app.compareBudgetGoals(), {
      status: 'ready', referenceMonth: dec, editMonth: jan, firstCommitmentChange: null,
      goals: [{ id: 'trip', target: jan, saved: projected(jan), draft: projected(feb, 30000) }]
    });
    assert.deepEqual(app.plan(), original);
    assert.equal(app.storage.writes, 0);
    app.tap(save);
    assert.equal(app.storage.writes, 1);
    assert.deepEqual(app.saved().items[0].hist, [row(dec, 900), row(jan, 1200), row(feb, 1500)]);
    assert.deepEqual(openApp(app.saved()).goalEstimates(), [{ id: 'trip', target: jan, ...projected(feb, 30000) }]);
    app.tap({ act: 'undo' });
    assert.deepEqual(app.saved(), { ...original, savedAt: app.saved().savedAt });
    app.tap(edit);
    app.draft(1200);
    assert.deepEqual(app.compareBudgetGoals().goals[0].saved, projected(jan));
  });
}

test('a later reset still matters, and the gap can change without moving the date', () => {
  const app = editor({ goals: [{ ...trip, price: 9700, by: feb }] });
  const [goal] = app.compareBudgetGoals().goals;
  assert.deepEqual(goal.saved, projected(feb));
  assert.deepEqual(goal.draft, projected('2027-03', 10000));
  const [late] = editor({ goals: [{ ...trip, price: 7100 }] }).compareBudgetGoals().goals;
  assert.deepEqual(late.saved, projected(feb, 10000));
  assert.deepEqual(late.draft, projected(feb, 40000));
});

test('reducing an existing January row restores the deadline and preserves a backdated start', () => {
  const app = editor({
    items: [{ ...food, from: jan, hist: [row(jan, 900), row(jan, 1200), row(feb, 800)] }, plan.items[1]],
    entries: [{ itemId: 'food', date: dec + '-01', amount: 80 }]
  }, 800);
  const [goal] = app.compareBudgetGoals().goals;
  assert.deepEqual(goal.saved, projected(feb, 30000));
  assert.deepEqual(goal.draft, projected(jan));
  app.tap(save);
  assert.deepEqual(app.saved().items[0].hist, [row(dec, 900), row(jan, 800), row(feb, 800)]);
});

test('split the surplus equally, excluding a funded goal and its old commitment', () => {
  const one = { ...trip, price: 3400 };
  const goals = [one, { ...trip, id: 'done', start: 7000, monthly: 500 }, { ...one, id: 'bike' }];
  const result = editor({ goals }).compareBudgetGoals();
  assert.deepEqual(result.goals.map(g => g.draft), [
    projected(feb, 5000), { ...projected(dec), reachStatus: 'funded' }, projected(feb, 5000)
  ]);
  assert.equal(result.firstCommitmentChange, null);
});

test('report uncovered commitments once, even with no automatic goals or negative savings', () => {
  const app = editor({ goals: [{ ...trip, monthly: 3500 }] });
  const result = app.compareBudgetGoals();
  assert.deepEqual(result.goals[0].saved, projected(jan));
  assert.deepEqual(result.goals[0].draft, projected(jan));
  assert.deepEqual(result.firstCommitmentChange, { month: jan, savedPaise: 0, draftPaise: 30000 });
  app.draft(6000);
  assert.deepEqual(app.compareBudgetGoals().firstCommitmentChange, { month: jan, savedPaise: 0, draftPaise: 350000 });
});

test('coverage may improve later, only while the edited amount is in effect', () => {
  const fixed = { goals: [{ ...trip, monthly: 3000 }], sources: [{ hist: [row(dec, 5000), row(feb, 4100)] }] };
  const compare = item => editor({ ...fixed, items: [item, plan.items[1]] }, 500).compareBudgetGoals().firstCommitmentChange;
  assert.deepEqual(compare({ id: 'food', planned: 900, until: feb }), { month: feb, savedPaise: 40000, draftPaise: 0 });
  assert.equal(compare({ id: 'food', planned: 900, until: jan }), null);
  assert.equal(compare(food), null);
});

test('repeated edits keep the original baseline and the same allocation after invalid input', () => {
  const app = editor({ goals: [{ ...trip, monthly: 500, price: 500 }, { ...trip, id: 'train', price: 6000 }] });
  // The first goal finishes in December. Its fixed ₹500 stays reserved in January.
  for (const [amount, expected] of [
    [1200, projected(feb, 30000)], ['', 'invalid'], [900, 'unchanged'], [0, projected(jan)],
    [6000, projected('2027-03', 300000)], [1200, projected(feb, 30000)]
  ]) {
    app.draft(amount);
    const result = app.compareBudgetGoals();
    if (typeof expected === 'string') {
      assert.deepEqual(result, { status: expected });
      continue;
    }
    assert.deepEqual(result.goals[0].draft, projected(dec));
    assert.deepEqual(result.goals[1].saved, projected(jan));
    assert.deepEqual(result.goals[1].draft, expected);
  }
  assert.equal(app.storage.writes, 0);
});

test('no savings can leave a known deadline gap even without any projected finish', () => {
  const app = editor({ sources: [] });
  const [goal] = app.compareBudgetGoals().goals;
  assert.deepEqual(goal.draft, { ...projected(null, 700000), reachStatus: 'beyondHorizon' });
  assert.deepEqual(goal.saved, goal.draft);
});

test('a current deadline includes growth before deposits, even if the edit starts later', () => {
  const app = editor({
    goals: [{ ...trip, price: 1211.01, by: dec }],
    invest: [{ id: 'sip', goalId: 'trip', base: 1000, monthly: 200, rate: 12 }]
  });
  // ₹1,000 at 1% monthly plus ₹200 due in December leaves ₹1.01 to save.
  const [goal] = app.compareBudgetGoals().goals;
  assert.deepEqual(goal.saved, projected(jan, 101));
  assert.deepEqual(goal.draft, goal.saved);
});

test('prepayments stay with their fund, while automatic goals reserve both gross amounts', () => {
  const fund = { id: 'fund', base: 3000, baseAt: 4, rate: 0, goalId: 'linked', hist: [row(dec, 1000), row(jan, 1500)] };
  const app = editor({
    goals: [{ ...trip, id: 'linked', price: 3200 }, { ...trip, price: 4000 }],
    invest: [fund, { id: 'extra', from: jan, monthly: 500, rate: 0, goalId: 'linked', once: { [jan]: 0 } }],
    contribs: [1000, 1200, 800].map((amount, i) => ({ invId: 'fund', date: (i ? jan : dec) + '-01', amount, at: i + 1 })),
    loans: [{ from: 'fund', amount: 500, date: dec + '-12', at: 5,
      repays: [{ to: 'fund', amount: 200, date: dec + '-13', at: 6 }] }]
  });
  // ₹2,700 held + ₹500 due in the second fund. Trip gets ₹2,500 then ₹1,500 or ₹1,200.
  const [linked, automatic] = app.compareBudgetGoals().goals;
  assert.deepEqual(linked.saved, projected(jan));
  assert.deepEqual(linked.draft, linked.saved);
  assert.deepEqual(automatic.saved, projected(jan));
  assert.deepEqual(automatic.draft, projected(feb, 30000));
});

test('use cash needed including fees, count a December deposit once and keep the last paisa', () => {
  const app = editor({ goals: [{ ...trip, loan: true, price: 28000, downPct: 20, feesPct: 5,
    moves: [{ month: dec, amount: 500 }] }] }, '₹900.01');
  const [goal] = app.compareBudgetGoals().goals;
  assert.deepEqual(goal.saved, projected(jan));
  assert.deepEqual(goal.draft, projected(feb, 1));
});

test('distinguish a passed deadline, a known gap and a deadline beyond the 1,200-month limit', () => {
  const compare = by => editor({
    goals: [{ ...trip, by, price: 1200 }], sources: [{ hist: [row(dec, 1)] }],
    items: [{ id: 'food', planned: 0, until: jan }]
  }, 0.01).compareBudgetGoals().goals[0];
  const last = compare('2126-11');
  assert.deepEqual(last.saved, projected('2126-11'));
  assert.deepEqual(last.draft, { ...projected(null, 1), reachStatus: 'beyondHorizon' });
  const beyond = compare('2126-12');
  assert.deepEqual(beyond.saved, last.saved);
  assert.deepEqual(beyond.draft, { ...last.draft, deadlineStatus: 'unknown', gapPaise: null });
  assert.deepEqual(compare('2026-11').saved, { ...last.saved, deadlineStatus: 'past', gapPaise: null });
});

test('only a valid change has a comparison, even with no goals', () => {
  const app = editor({ goals: [] });
  for (const value of ['', '1.', '-1', '2.009', '1,20', '10000000001']) {
    app.draft(value);
    assert.deepEqual(app.compareBudgetGoals(), { status: 'invalid' });
  }
  app.draft('900.00');
  assert.deepEqual(app.compareBudgetGoals(), { status: 'unchanged' });
  app.draft(0);
  assert.deepEqual(app.compareBudgetGoals(), {
    status: 'ready', referenceMonth: dec, editMonth: jan, goals: [], firstCommitmentChange: null
  });
  app.tap({ act: 'budget-cancel' });
  assert.deepEqual(app.compareBudgetGoals(), { status: 'invalid' });
  assert.equal(app.storage.writes, 0);
});

test('an ambiguous, fixed or expired cost cannot produce a candidate or save', () => {
  for (const items of [[food, food], [{ ...food, fixed: true }], [{ ...food, until: dec }]]) {
    const app = editor({ items });
    assert.deepEqual(app.compareBudgetGoals(), { status: 'invalid' });
    app.tap(save);
    assert.equal(app.storage.writes, 0);
  }
});

test('reject stale storage before an event arrives and reject rollover while editing', () => {
  for (const change of [app => app.storage.replace({ ...app.saved(), goals: [] }),
    app => app.resume(new Date(2027, 0, 1, 12))]) {
    const app = editor();
    assert.equal(app.compareBudgetGoals().status, 'ready');
    change(app);
    assert.deepEqual(app.compareBudgetGoals(), { status: 'stale' });
    app.tap(save);
    assert.equal(app.storage.writes, 0);
  }
});

test('legacy v1 and sparse v2 keep the original plan through a failed write and retry', () => {
  for (const legacy of [{ version: 1, goal: { price: 35000, target: jan, downPct: 20, feesPct: 0 },
    fund: { start: 0, moves: [] } }, { version: 2 }]) {
    const app = editor({ ...legacy, items: [{ id: 'food', planned: 900 }], sources: undefined, incomes: [row(dec, 4400)] });
    const before = app.saved(), result = app.compareBudgetGoals();
    assert.deepEqual(result.goals[0].draft, projected(feb, 30000));
    app.storage.blocked = true;
    app.tap(save);
    assert.deepEqual(app.plan(), before);
    assert.deepEqual(app.compareBudgetGoals(), result);
    app.storage.blocked = false;
    app.tap(save);
    assert.equal(app.storage.writes, 1);
    assert.deepEqual(openApp(app.saved()).goalEstimates()[0], { id: before.goals[0].id, target: jan, ...result.goals[0].draft });
  }
});
