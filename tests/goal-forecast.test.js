const assert = require('node:assert/strict');
const test = require('node:test');
const { openApp } = require('./forecast-app');

const fund = { id: 'a', name: 'Trip fund', goalId: 'trip', monthly: 1000, rate: 0 };
const december = { id: 'dec', invId: 'a', date: '2026-12-15', amount: 1000, via: 'pay', at: 1 };
const january = { id: 'jan', invId: 'a', date: '2027-01-01', amount: 1000, via: 'pay', at: 2 };

function goalPage(contribs, goal = {}, invest = [fund]) {
  const { main, tap } = openApp({
    invest, contribs, goals: [{ id: 'trip', name: 'Trip', kind: 'trip', price: 3000, by: '2027-01', ...goal }]
  });
  tap({ act: 'nav', view: 'goals' });
  tap({ act: 'open-goal', gid: 'trip' });
  return main.innerHTML;
}

function forecast(...args) {
  return goalPage(...args).match(/id="goalMini">([^<]+)/)[1];
}

test('paying January early leaves the February finish and January target unchanged', () => {
  const expected = 'Reach Feb 2027. ₹1,500 a month on average for Jan 2027.';
  assert.equal(forecast([december]), expected);
  assert.equal(forecast([december, january]), expected);
  assert.equal(forecast([december, january], { by: '2027-02' }),
    'Reach Feb 2027. ₹1,000 a month on average for Feb 2027.');
});

test('a partial early payment leaves only the unpaid part for January', () => {
  const paid = [december, { ...january, amount: 400 }];
  assert.match(forecast(paid, { price: 2000 }), /^Reach Jan 2027/);
  assert.match(forecast(paid, { price: 2001 }), /^Reach Feb 2027/);
});

test('an overpayment cannot cover another linked investment', () => {
  const funds = [fund, { ...fund, id: 'b' }];
  const paid = [december, { ...december, id: 'dec-b', invId: 'b' }, { ...january, amount: 1500 }];
  assert.match(forecast(paid, { price: 4500 }, funds), /^Reach Jan 2027/);
  assert.match(forecast(paid, { price: 4501 }, funds), /^Reach Feb 2027/);
  // The full deposit counts toward the average only when January is in the target window.
  assert.match(forecast(paid, { price: 6000 }, funds), /₹3,000 a month on average/);
  assert.match(forecast(paid, { price: 6000, by: '2026-12' }, funds), /₹4,500 a month on average/);
});

test('a January payment already in the balance leaves December due', () => {
  assert.equal(forecast([january], { price: 2000, by: '2026-12' }),
    'Reach Dec 2026. ₹1,000 a month on average for Dec 2026.');
});

test('a prepayment with paise does not round the monthly target up an extra rupee', () => {
  const goal = { start: 1000 };
  assert.equal(forecast([december, { ...january, amount: 500.03 }], goal), forecast([december], goal));
});

test('the January forecast distinguishes a paid balance from a one-paisa shortfall', () => {
  const paid = [{ ...december, amount: 100.10 }, { ...january, amount: 999.99 }];
  assert.match(forecast(paid, { price: 2000 }), /^Reach Jan 2027/);
  assert.match(forecast(paid, { price: 2000.01 }), /^Reach Feb 2027/);
});

test('the status distinguishes the outstanding balance from the monthly average', () => {
  const page = goalPage([december, january]);
  assert.match(page, /1 month behind Jan 2027\. ₹1,000 left to save\./);
  assert.match(page, /₹1,500 a month on average for Jan 2027/);
});

test('direct goal deposits and their monthly plan stay separate from investments', () => {
  const goal = { monthly: 500, moves: [{ id: 'move', month: '2026-12', amount: 500 }] };
  assert.match(forecast([december, january], goal), /^Reach Jan 2027/);
  assert.match(forecast([december, january], { ...goal, price: 3001 }), /^Reach Feb 2027/);
});

test('a fully funded goal needs no further savings, including on the detail page', () => {
  const page = goalPage([december, january], { price: 2000 }).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(page, /Fully saved/);
  assert.match(page, /You get there Now/);
  assert.match(page, /To hit Jan 2027 ₹0 /);
});

test('a goal funded to the last paisa stops reserving money from the plan', () => {
  const paid = [{ ...december, amount: 400.14 }, { ...january, amount: 1099.87 }];
  const page = goalPage(paid, { price: 1500.01, monthly: 500 });
  assert.match(page, /Fully saved/);
  assert.doesNotMatch(page, /Your goals allocate/);
});

test('prepaid contributions still earn the expected return', () => {
  assert.match(forecast([december, january], { price: 2030 }, [{ ...fund, rate: 12 }]), /^Reach Jan 2027/);
});

test('updating the current balance does not make January due again', () => {
  const updated = { ...fund, base: 2000, baseAt: 3 };
  assert.match(forecast([december, january], {}, [updated]), /^Reach Feb 2027/);
});
