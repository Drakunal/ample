const assert = require('node:assert/strict');
const test = require('node:test');
const { openApp } = require('./forecast-app');

const months = ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06'];
const [dec, jan, feb, mar] = months;
const row = (from, amount) => ({ from, amount });
const trips = [
  { id: 'one', name: 'Trip', kind: 'trip', price: 5300, by: jan },
  { id: 'two', name: 'Trip', kind: 'trip', price: 6650.01, by: mar }
];

function checkPreview(app, before, draft) {
  const changed = draft.filter((g, i) => g.gapPaise !== before[i].gapPaise || g.reach !== before[i].reach);
  const panel = app.get('#budgetGoals');
  assert.equal(panel.hidden, !changed.length);
  if (!changed.length) return;
  // These goals have the same name but different targets. Match each row by
  // target so a priority change cannot silently swap their dates or amounts.
  const text = panel.innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const rows = text.split('Target ').slice(1);
  assert.equal(rows.length, changed.length, text);
  const date = month => new Date(month + '-01T12:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  for (const g of changed) {
    const row = rows.find(s => s.startsWith(date(g.target)));
    const saved = before.find(s => s.id === g.id);
    assert.ok(row?.includes('Saved estimate ' + date(saved.reach)), text);
    assert.ok(row.includes('Draft estimate ' + date(g.reach)), text);
    if (g.gapPaise) {
      const rupees = (g.gapPaise / 100).toLocaleString('en-IN', { minimumFractionDigits: g.gapPaise % 100 ? 2 : 0 });
      assert.ok(row.match(/₹[\d,]+(?:\.\d+)?/g)?.includes('₹' + rupees), text);
    }
  }
}

// A separate monthly ledger in paise. Salary less the fund and bus, before Food.
// Every fixture finishes by June. The split stays the same after the first finish.
function estimates(goals, { from, until, reset }, january) {
  const available = [5000, 1600, 4300, 4300, 5500, 5500, 5500];
  let total = 0;
  const balances = months.map((month, i) => {
    let food = month === dec ? 900 : january;
    if (reset && month >= reset) food = 1500;
    if (month < from || (until && month > until)) food = 0;
    total += Math.max(0, available[i] * 100 - Math.round(food * 100));
    return total / goals.length;
  });
  return goals.map(({ id, price, by }) => {
    const need = Math.round(price * 100);
    const reach = months[balances.findIndex(n => n >= need)];
    const gapPaise = Math.max(0, need - balances[months.indexOf(by)]);
    return { id, target: by, reachStatus: 'projected', reach, deadlineStatus: 'known', gapPaise };
  });
}

for (const [label, schedule] of [
  ['ends in January', { from: dec, until: jan }],
  ['starts in January and resets in February', { from: jan, reset: feb }],
  ['resets in March', { from: dec, reset: mar }],
  ['continues indefinitely', { from: dec }]
]) {
  const { from, until, reset } = schedule;
  test('draft matches the monthly ledger and reload when Food ' + label, () => {
    for (const count of [1, 2]) {
      const goals = trips.slice(0, count);
      const hist = [row(from, 900)];
      if (reset) hist.push(row(reset, 1500));
      const plan = {
        goals, sources: [{ id: 'salary', hist: [row(dec, 5000), row(jan, 2000), row(feb, 5500)] }],
        invest: [{ id: 'fund', from: jan, until: mar, monthly: 400 }],
        items: [{ id: 'food', from, until, hist }, { id: 'bus', from: feb, until: mar, planned: 800 }]
      };
      const before = estimates(goals, schedule, 900);
      for (const amount of [0, 1500.02, 2500]) {
        const app = openApp(plan);
        app.tap({ act: 'nav', view: 'plan' });
        app.tap({ act: 'preview' });
        app.tap({ act: 'budget-edit', id: 'food' });
        app.draft(amount);
        app.advance(200);
        const comparison = app.compareBudgetGoals();
        assert.equal(comparison.status, 'ready');
        const saved = comparison.goals.map(({ id, target, saved }) => ({ id, target, ...saved }));
        const draft = comparison.goals.map(({ id, target, draft }) => ({ id, target, ...draft }));
        assert.deepEqual(saved, before);
        assert.deepEqual(draft, estimates(goals, schedule, amount));
        checkPreview(app, before, draft);
        assert.equal(app.storage.writes, 0);
        app.tap({ act: 'budget-save' });
        assert.equal(app.storage.writes, 1);
        assert.deepEqual(openApp(app.saved()).goalEstimates(), draft);
      }
    }
  });
}
