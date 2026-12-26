const assert = require('node:assert/strict');
const test = require('node:test');
const { openApp } = require('./forecast-app');

const dec = '2026-12', jan = '2027-01', feb = '2027-02';
const row = (from, amount) => ({ from, amount });
const trip = { id: 'trip', name: 'Trip', kind: 'trip', price: 7000, by: jan };
const salary = { id: 'salary', hist: [row(dec, 5000)] };
const fund = { id: 'fund', name: 'Fund', goalId: 'trip', rate: 0 };
const paid = { id: 'dec', invId: 'fund', date: dec + '-15', amount: 1000, via: 'pay', at: 1 };

function goal(app, gid = 'trip') {
  app.tap({ act: 'nav', view: 'goals' });
  app.tap({ act: 'open-goal', gid });
  return app.main.innerHTML.match(/id="goalMini">([^<]+)/)[1];
}

function wealth(app, years = '1') {
  app.tap({ act: 'nav', view: 'insights' });
  app.tap({ act: 'ins-tab', t: 'wealth' });
  app.tap({ act: 'proj-years', y: years });
  const label = app.projection.innerHTML.match(/aria-label="Projection: ([^"]+)"/)[1];
  const [total, putIn] = label.match(/₹[\d,]+/g).map(n => Number(n.replace(/[₹,]/g, '')));
  return { total, putIn };
}

function budget(goals, hist = [row(dec, 900), row(jan, 1200), row(feb, 1500)]) {
  return {
    goals, sources: [salary],
    items: [{ id: 'food', name: 'Food', planned: 900, hist }, { id: 'bus', planned: 600 }]
  };
}

test('saving January Food shifts the trip to February without moving its target, and Undo restores January', () => {
  const app = openApp(budget([trip], [row(dec, 900), row(feb, 1500)]));
  const original = app.saved();
  assert.match(goal(app), /^Reach Jan 2027/);
  app.tap({ act: 'nav', view: 'plan' });
  app.tap({ act: 'preview' });
  app.tap({ act: 'budget-edit', id: 'food' });
  app.draft(1200);
  app.tap({ act: 'budget-cancel' });
  assert.equal(app.storage.writes, 0);
  app.tap({ act: 'budget-edit', id: 'food' });
  app.draft(1200);
  app.tap({ act: 'budget-save' });
  const saved = app.saved();
  assert.deepEqual(saved.items[0].hist, [row(dec, 900), row(jan, 1200), row(feb, 1500)]);
  assert.deepEqual(saved.goals, original.goals);
  const reopened = openApp(saved);
  assert.match(reopened.main.innerHTML, /Left at month end: ₹3,500/);
  reopened.tap({ act: 'next' });
  assert.match(reopened.main.innerHTML, /Left at month end: ₹3,200/);
  assert.match(openApp(saved, new Date(2027, 1, 1, 12)).main.innerHTML, /Left at month end: ₹2,900/);
  assert.match(goal(reopened), /^Reach Feb 2027.*₹3,500.*Jan 2027/);
  assert.equal(reopened.storage.writes, 0);
  app.tap({ act: 'undo' });
  assert.deepEqual(app.saved().items, original.items);
  assert.match(goal(openApp(app.saved())), /^Reach Jan 2027/);
});

for (const [name, changes, price, reach, total] of [
  ['unchanged', [], 2500, 'Feb 2027', 13000],
  ['increase', [row(jan, 1500)], 2500, 'Jan 2027', 19000],
  ['decrease', [row(jan, 500)], 2000, 'Feb 2027', 7000],
  ['pause and restart', [row(jan, 0), row(feb, 1000)], 2000, 'Feb 2027', 12000],
  ['later reset', [row(jan, 1500), row(feb, 1000)], 3500, 'Feb 2027', 13500]
]) {
  test('linked goal and one-year Wealth follow the schedule (' + name + ')', () => {
    const app = openApp({
      goals: [{ ...trip, price }], invest: [{ ...fund, hist: [row(dec, 1000), ...changes] }], contribs: [paid]
    });
    const before = app.saved();
    const date = goal(app).split('.')[0];
    assert.deepEqual({ date, ...wealth(app) }, { date: 'Reach ' + reach, total, putIn: total });
    assert.equal(app.storage.writes, 0);
    assert.deepEqual(app.saved(), before);
  });
}

test('automatic goals share each month after commitments, without reallocating a projected finish', () => {
  const one = { ...trip, price: 3400 }, two = { ...one, id: 'bike' };
  const app = openApp(budget([one, two]));
  // Each gets ₹1,750 in December and ₹1,600 in January.
  assert.match(goal(app), /^Reach Feb 2027/);
  assert.match(goal(app, 'bike'), /^Reach Feb 2027/);
  const reserved = openApp(budget([{ ...one, price: 6000 }, { ...two, monthly: 500, price: 500 }]));
  assert.match(goal(reserved), /^Reach Feb 2027/); // ₹3,000 + ₹2,700
  assert.match(goal(openApp(budget([{ ...trip, monthly: 3500 }]))), /^Reach Jan 2027/);
});

test('a later raise funds a goal even when the plan leaves nothing today', () => {
  const plan = budget([{ ...trip, price: 3200 }]);
  plan.sources[0] = { ...salary, hist: [row(dec, 1500), row(jan, 5000)] };
  assert.match(goal(openApp(plan)), /^Reach Jan 2027/);
});

test('a backdated expense activates its recurring cost through the inclusive end month', () => {
  const data = {
    sources: [salary],
    items: [{ id: 'rent', from: jan, until: jan, fixed: true, hist: [row(jan, 1000)], once: { [jan]: 0 } }],
    entries: [{ id: 'early', itemId: 'rent', date: dec + '-08', amount: 300 }]
  };
  // The January skip applies to Home only. The recurring plan leaves ₹4k, ₹4k, then ₹5k.
  for (const price of [8000.01, 13000]) {
    const app = openApp({ ...data, goals: [{ ...trip, price }] });
    assert.match(goal(app), /^Reach Feb 2027/);
    app.tap({ act: 'nav', view: 'home' });
    app.tap({ act: 'next' });
    assert.match(app.main.innerHTML, /Left at month end: ₹5,000/);
  }
});

test('Wealth distinguishes the current plan from future deposits and keeps zero return selectable', () => {
  const app = openApp({ invest: [{ ...fund, hist: [row(dec, 1000), row(jan, 1500)] }], contribs: [paid] });
  wealth(app);
  assert.match(app.main.innerHTML, /Planned this month<\/span><span class="v">₹1,000/);
  assert.match(app.main.innerHTML, /id="projRate"[^>]+min="0"[^>]+value="0"/);
  assert.match(app.projection.innerHTML, /Uses your scheduled contributions at 0%/);
  assert.doesNotMatch(app.projection.innerHTML, /Adds ₹1,000 a month/);
});

test('the final month counts at the 30-year Wealth and 100-year Goals limits', () => {
  const single = from => openApp({
    invest: [{ ...fund, from, until: from, monthly: 1000 }], goals: [{ ...trip, price: 1000 }]
  });
  assert.deepEqual(wealth(single('2056-12'), '30'), { total: 1000, putIn: 1000 });
  assert.deepEqual(wealth(single('2057-01'), '30'), { total: 0, putIn: 0 });
  assert.match(goal(single('2126-11')), /^Reach Nov 2126/);
  assert.match(goal(single('2126-12')), /^No finish date/);
});

test('automatic savings reserve gross scheduled investments once, even if a payment was made early', () => {
  const app = openApp({
    sources: [salary], goals: [{ ...trip, price: 2500 }, { ...trip, id: 'bike', price: 7500.01 }],
    invest: [{ ...fund, hist: [row(dec, 1000), row(jan, 1500)] }],
    contribs: [paid, { ...paid, id: 'early', date: jan + '-01', amount: 400, at: 2 }]
  });
  // ₹1,400 held + ₹1,100 due. The other goal gets ₹4,000 + ₹3,500, a paisa short.
  assert.match(goal(app), /^Reach Jan 2027/);
  assert.match(goal(app, 'bike'), /^Reach Feb 2027/);
  assert.deepEqual(wealth(app), { total: 19000, putIn: 19000 });
});

test('future starts and zero-to-positive plans wait for the first active contribution', () => {
  for (const schedule of [{ from: jan, monthly: 1000 }, { hist: [row(dec, 0), row(jan, 1000)] }]) {
    const app = openApp({ goals: [{ ...trip, price: 1000 }], sources: [salary], invest: [{ ...fund, ...schedule }] });
    assert.match(goal(app), /^Reach Jan 2027/);
    assert.deepEqual(wealth(app), { total: 12000, putIn: 12000 });
  }
});

test('an expired or paused linked fund keeps its holding and does not start sharing spare cash at rollover', () => {
  for (const schedule of [{ monthly: 1000, until: dec }, { hist: [row(dec, 1000), row(jan, 0)] }]) {
    const app = openApp({
      goals: [{ ...trip, price: 2000 }, { ...trip, id: 'bike', price: 5000 }],
      sources: [salary], invest: [{ ...fund, ...schedule }], contribs: [paid]
    });
    assert.deepEqual(wealth(app), { total: 1000, putIn: 1000 });
    assert.match(goal(app), /^No finish date/);
    app.resume(new Date(2027, 0, 1, 12));
    assert.match(goal(app), /^No finish date/);
    assert.match(goal(app, 'bike'), /^Reach Jan 2027/);
    if (schedule.until) continue; // Only the paused fund is still editable in January.
    app.tap({ act: 'nav', view: 'plan' });
    app.select({ inv: 'fund', k: 'goalId' }, '');
    assert.equal(app.saved().invest[0].goalId, null);
    assert.match(goal(app), /^Reach Jan 2027/);
  }
});

test('a linked fund with no positive active month still allows automatic savings', () => {
  const app = openApp({
    goals: [trip], sources: [salary],
    invest: [{ ...fund, until: jan, hist: [row(dec, 0), row(jan, 1000), row(jan, 0), row(feb, 2000)] }]
  });
  assert.match(goal(app), /^Reach Jan 2027/);
  assert.deepEqual(wealth(app), { total: 0, putIn: 0 });
});

test('a February prepayment covers February only, even when already included in a valuation', () => {
  const app = openApp({
    goals: [{ ...trip, price: 3000.01 }],
    invest: [{ ...fund, base: 1400, baseAt: 3, monthly: 1000 }],
    contribs: [paid, { ...paid, id: 'early', date: feb + '-01', amount: 400, at: 2 }]
  });
  assert.match(goal(app), /^Reach Mar 2027/); // ₹1,400 held + ₹1,000 January + ₹600 February
  assert.deepEqual(wealth(app), { total: 13000, putIn: 13000 });
});

test('split overpayments, loans and repayments stay separate from another fund starting in January', () => {
  const app = openApp({
    goals: [{ ...trip, price: 3200 }],
    invest: [
      { ...fund, base: 3000, baseAt: 4, hist: [row(dec, 1000), row(jan, 1500)] },
      { ...fund, id: 'second', from: jan, monthly: 500, once: { [jan]: 0 } }
    ],
    contribs: [
      paid, { ...paid, id: 'early', date: jan + '-01', amount: 1200, at: 2 },
      { id: 'extra', date: jan + '-02', amount: 800, invId: 'fund', at: 3 }
    ],
    loans: [{ id: 'loan', from: 'fund', date: dec + '-12', amount: 500, at: 5,
      repays: [{ id: 'back', to: 'fund', date: dec + '-13', amount: 200, at: 6 }] }]
  });
  // ₹2,700 held + ₹500 for the second fund in January + 11 × ₹2,000.
  // The temporary skip affects Home only. The first fund's excess stays invested.
  assert.match(goal(app), /^Reach Jan 2027/);
  assert.deepEqual(wealth(app), { total: 25200, putIn: 25200 });
  assert.match(app.main.innerHTML, /across 1 investment</);
  assert.equal(app.storage.writes, 0);
});

test('a changed contribution earns returns only after its scheduled month', () => {
  const app = openApp({
    goals: [{ ...trip, price: 2520.10 }],
    invest: [{ ...fund, rate: 12, hist: [row(dec, 1000), row(jan, 1500)] }], contribs: [paid]
  });
  assert.match(goal(app), /^Reach Jan 2027/); // ₹1,000 × 1.01² + ₹1,500
  assert.deepEqual(wealth(app), { total: 20151, putIn: 19000 });
});

test('legacy House savings, income and scalar expenses retain their forecast after migration', () => {
  const app = openApp({
    version: 1, goal: { price: 37000, target: jan, downPct: 20, feesPct: 0 },
    fund: { start: 400, moves: [] }, incomes: [row(dec, 5000)], items: [{ id: 'food', planned: 1500 }]
  });
  const saved = app.saved();
  assert.match(goal(app, saved.goals[0].id), /^Reach Jan 2027.*₹3,500/);
  assert.match(goal(openApp(saved), saved.goals[0].id), /^Reach Jan 2027.*₹3,500/);
  assert.equal(app.storage.writes, 0);
});
