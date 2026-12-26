const assert = require('node:assert/strict');
const test = require('node:test');
const { openApp } = require('./forecast-app');

const dec = '2026-12', jan = '2027-01', feb = '2027-02';
const january = new Date(2027, 0, 15, 12), february = new Date(2027, 1, 15, 12);
const food = { id: 'food', name: 'Food', planned: 900 };
const budget = { item: 'food', k: 'planned' };
const salary = { src: 'salary', k: 'amount' };
const monthly = { inv: 'fund', k: 'monthly' };
const amount = (from, amount) => ({ from, amount });
const fixed = (from, fixed) => ({ from, fixed });

function plan(data, date = january) {
  const app = openApp(data, date);
  app.tap({ act: 'nav', view: 'plan' });
  return app;
}

test('editing January between two changes keeps the February budget after reload', () => {
  const later = plan({ items: [food] }, february);
  later.edit(budget, 1500);
  const app = plan(later.saved());
  for (const value of [1, 12, 120, 1200]) app.edit(budget, value);
  const saved = app.saved();
  assert.deepEqual(saved.items[0].hist, [amount(dec, 900), amount(jan, 1200), amount(feb, 1500)]);
  assert.match(plan(saved).main.innerHTML, /value="₹1,200" data-item="food"/);
  assert.match(plan(saved, february).main.innerHTML, /value="₹1,500" data-item="food"/);
});

test('income changes preserve the earlier salary and the next scheduled raise', () => {
  const app = plan({ sources: [{ id: 'salary', hist: [amount(dec, 10000), amount(feb, 12000)] }] });
  app.edit(salary, 11000);
  const next = plan(app.saved(), february);
  assert.deepEqual(next.saved().sources[0].hist, [amount(dec, 10000), amount(jan, 11000), amount(feb, 12000)]);
  assert.match(next.main.innerHTML, /value="₹12,000" data-src="salary"/);
});

test('browsing February does not move a Plan edit or change the active dates of other lines', () => {
  const app = openApp({ items: [
    { ...food, until: feb, hist: [amount(dec, 900), amount(feb, 1500)] },
    { id: 'old', name: 'Old', planned: 300, until: dec },
    { id: 'new', name: 'New', planned: 400, from: feb }
  ] }, january);
  const before = app.saved().items;
  app.tap({ act: 'next' });
  app.tap({ act: 'nav', view: 'plan' });
  assert.doesNotMatch(app.main.innerHTML, /data-item="(?:old|new)"/);
  app.edit(budget, 1200);
  const saved = app.saved();
  assert.deepEqual(saved.items.slice(1), before.slice(1));
  assert.equal(saved.items[0].until, feb);
  assert.match(plan(saved).main.innerHTML, /value="₹1,200" data-item="food"/);
  assert.match(plan(saved, february).main.innerHTML, /value="₹1,500" data-item="food"/);
  assert.doesNotMatch(plan(saved, new Date(2027, 2, 15, 12)).main.innerHTML, /data-item="food"/);
});

test('changing the recurring investment leaves its future amount, exception and early payment intact', () => {
  const app = plan({
    invest: [{ id: 'fund', name: 'Fund', hist: [amount(dec, 1000), amount(feb, 1500)], once: { [feb]: 700 } }],
    contribs: [{ id: 'early', invId: 'fund', date: feb + '-01', amount: 700, via: 'pay', at: 1 }]
  });
  const before = app.saved();
  app.edit(monthly, 1250);
  const next = plan(app.saved(), february), saved = next.saved();
  assert.deepEqual(saved.invest[0].hist, [amount(dec, 1000), amount(jan, 1250), amount(feb, 1500)]);
  assert.deepEqual(saved.invest[0].once, before.invest[0].once);
  assert.deepEqual(saved.contribs, before.contribs);
  assert.match(next.main.innerHTML, /value="₹1,500" data-inv="fund"/);
  next.tap({ act: 'nav', view: 'home' });
  assert.match(next.main.innerHTML, /₹700 invested/);
});

test('a scheduled return to variable stays explicit and Undo restores the original history', () => {
  const app = plan({ items: [{ ...food, fhist: [fixed(dec, false), fixed(feb, false)] }] });
  const before = app.saved().items;
  app.tap({ act: 'set-fixed', item: 'food', v: '1' });
  const next = plan(app.saved(), february);
  assert.deepEqual(next.saved().items[0].fhist, [fixed(dec, false), fixed(jan, true), fixed(feb, false)]);
  assert.match(next.main.innerHTML, /Move Food to fixed costs/);
  app.tap({ act: 'undo' });
  assert.deepEqual(app.saved().items, before);
});

test('only duplicates at the edited month are replaced, including a zero amount', () => {
  const past = [amount(dec, 700), amount(dec, 900)];
  const future = [amount(feb, 1200), amount(feb, 1500)];
  const app = plan({ items: [{ ...food, hist: [...past, amount(jan, 800), amount(jan, 950), ...future] }] });
  app.edit(budget, 0);
  app.edit(budget, ''); // A blank field is still being edited.
  assert.deepEqual(app.saved().items[0].hist, [...past, amount(jan, 0), ...future]);
  assert.match(plan(app.saved(), february).main.innerHTML, /value="₹1,500" data-item="food"/);
});

test('without a later change the new amount continues, leaving skips and partial payments alone', () => {
  const app = plan({
    items: [{ ...food, fixed: true, once: { [feb]: 0 } }],
    entries: [{ id: 'part', itemId: 'food', date: jan + '-04', amount: 300 }]
  });
  const before = app.saved();
  app.edit(budget, 1200);
  assert.deepEqual(app.saved().entries, before.entries);
  assert.deepEqual(app.saved().items[0].once, before.items[0].once);
  assert.match(openApp(app.saved(), january).main.innerHTML, /Pay Food, ₹900/);
  assert.match(openApp(app.saved(), february).main.innerHTML, /Skipped in February/);
  assert.match(plan(app.saved(), february).main.innerHTML, /value="₹1,200" data-item="food"/);
});

test('a backdated spend keeps the original amount and type before the first scheduled month', () => {
  const app = plan({
    items: [{ ...food, from: jan, hist: [amount(jan, 900), amount(jan, 950)] }],
    entries: [{ id: 'past', date: dec + '-28', itemId: 'food', amount: 100 }]
  });
  app.edit(budget, 1200);
  app.tap({ act: 'set-fixed', item: 'food', v: '1' });
  const saved = app.saved(), item = saved.items[0];
  assert.equal(item.from, jan);
  assert.deepEqual(item.hist, [amount(dec, 900), amount(jan, 1200)]);
  assert.deepEqual(item.fhist, [fixed(dec, false), fixed(jan, true)]);
  const home = openApp(saved, january);
  home.tap({ act: 'prev' });
  assert.match(home.main.innerHTML, /Food: ₹800 under of ₹900/);
});

test('an imported schedule starting after the edit keeps the previous fallback for active months', () => {
  const app = plan({ invest: [{ id: 'fund', from: dec, hist: [amount(feb, 500)] }] });
  app.edit(monthly, 700);
  assert.deepEqual(app.saved().invest[0].hist, [amount(dec, 500), amount(jan, 700), amount(feb, 500)]);
});

test('Plan and Add spend use the effective amount and type after December rolls into January', () => {
  const app = openApp({ items: [
    { ...food, hist: [amount(dec, 900), amount(jan, 1200)], fhist: [fixed(dec, false), fixed(jan, true)] },
    { id: 'bus', name: 'Bus', planned: 300 }
  ] });
  app.tap({ act: 'nav', view: 'plan' });
  app.resume(january);
  assert.match(app.main.innerHTML, /Move Food to variable costs/);
  assert.equal(app.blur(budget, '1200'), '₹1,200');
  app.tap({ act: 'set-fixed', item: 'food', v: '0' });
  assert.deepEqual(app.saved().items[0].fhist, [fixed(dec, false), fixed(jan, false)]);
  app.tap({ act: 'undo' });
  app.tap({ act: 'add' });
  assert.match(app.chips.innerHTML, /aria-checked="true" data-act="pick-item" data-id="bus"/);
});

test('legacy house savings, income history and missing amount histories survive edit and reload', () => {
  const app = plan({
    version: 1, goal: { price: 2000000, target: '2030-01' }, fund: { start: 300, moves: [] },
    items: [{ ...food, fixed: true }], incomes: [amount(dec, 5000), amount(feb, 6000)],
    invest: [{ id: 'fund', monthly: 100 }]
  });
  const before = app.saved();
  app.edit({ ...salary, src: before.sources[0].id }, 5500);
  app.edit(monthly, 200);
  app.edit(budget, 1000);
  const saved = plan(app.saved()).saved();
  assert.equal(saved.version, 2);
  assert.equal(saved.goals[0].start, 300);
  assert.deepEqual(saved.goals, before.goals);
  assert.deepEqual(saved.sources[0].hist, [amount(dec, 5000), amount(jan, 5500), amount(feb, 6000)]);
  assert.deepEqual(saved.items[0].hist, [amount(dec, 900), amount(jan, 1000)]);
  assert.deepEqual(saved.items[0].fhist, [fixed(dec, true)]);
  assert.deepEqual(saved.invest[0].hist, [amount(dec, 100), amount(jan, 200)]);
});
