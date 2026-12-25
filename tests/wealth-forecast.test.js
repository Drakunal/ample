const assert = require('node:assert/strict');
const test = require('node:test');
const { openApp } = require('./forecast-app');

const funds = ['a', 'b'].map(id => ({ id, name: id, monthly: 1000, rate: 0 }));
const december = funds.map(v => ({ id: 'dec-' + v.id, invId: v.id, date: '2026-12-15', amount: 1000, via: 'pay', at: 1 }));
const early = { id: 'jan-a', invId: 'a', date: '2027-01-01', amount: 1500, via: 'pay', at: 2 };

function wealth(january, invest = funds) {
  const app = openApp({ invest, contribs: [...december, ...january] });
  app.tap({ act: 'nav', view: 'insights' });
  app.tap({ act: 'ins-tab', t: 'wealth' });
  app.tap({ act: 'proj-years', y: '1' });
  return app;
}

test('an extra ₹500 in A leaves all of B due in January and the usual plan thereafter', () => {
  const { main, projection, tap } = wealth([early], [
    { ...funds[0], once: { '2027-01': 1500 } }, funds[1]
  ]);
  // ₹3,500 held + ₹1,000 for B + 11 × ₹2,000. The initial chart uses ten years.
  assert.match(main.innerHTML, /Projection: ₹2,42,500 in 10 years/);
  assert.match(projection.innerHTML, /class="proj-big">₹26,500</);
  assert.match(projection.innerHTML, /₹26,500 put in, <b>₹0<\/b> growth/);
  assert.match(projection.innerHTML, /Projection: ₹26,500 in 1 year at 0% a year, of which ₹26,500 put in/);
  tap({ act: 'proj-years', y: '3' });
  assert.match(projection.innerHTML, /Projection: ₹74,500 in 3 years/);
});

test('combine manual and tapped payments for one fund before subtracting them', () => {
  const split = [{ ...early, amount: 750 }, { id: 'extra', invId: 'a', date: '2027-01-02', amount: 750, at: 3 }];
  assert.match(wealth(split, [funds[1], funds[0]]).projection.innerHTML, /Projection: ₹26,500 in 1 year/);
});

test('paying nothing, part or exactly the planned amount early preserves the one-year total', () => {
  for (const amount of [0, 400, 1000]) {
    const { projection } = wealth(amount ? [{ ...early, amount }] : []);
    assert.match(projection.innerHTML, /Projection: ₹26,000 in 1 year/, 'Prepaid ₹' + amount);
  }
});

test('prepaying both funds does not deduct a surplus from February', () => {
  const paid = [early, { ...early, id: 'jan-b', invId: 'b', amount: 1000 }];
  assert.match(wealth(paid).projection.innerHTML, /Projection: ₹26,500 in 1 year/);
});

test('an extra 50 paise in A leaves the last paisa in B due', () => {
  const paid = [{ ...early, amount: 1000.50 }, { ...early, id: 'jan-b', invId: 'b', amount: 999.99 }];
  // Only the final paisa takes ₹26,000.49 to ₹26,000.50 before display rounding.
  assert.match(wealth(paid).projection.innerHTML, /Projection: ₹26,001 in 1 year/);
});

test('a valuation including the early payment still covers that installment', () => {
  const updated = [{ ...funds[0], base: 2500, baseAt: 3 }, funds[1]];
  assert.match(wealth([early], updated).projection.innerHTML, /Projection: ₹26,500 in 1 year/);
});

test('an investment outside the active plan adds to holdings without reducing planned deposits', () => {
  const ended = { id: 'old', from: '2026-01', until: '2026-11', monthly: 500, rate: 0 };
  const { projection } = wealth([{ ...early, invId: 'old' }], [...funds, ended]);
  assert.match(projection.innerHTML, /Projection: ₹27,500 in 1 year/);
});

test('an extra deposit in a fund with no monthly plan leaves both scheduled funds due', () => {
  const extra = { id: 'extra', monthly: 0, rate: 0 };
  const { projection } = wealth([{ ...early, invId: 'extra' }], [...funds, extra]);
  assert.match(projection.innerHTML, /Projection: ₹27,500 in 1 year/);
});

test('changing the return compounds the full balance and only the unpaid deposits', () => {
  const { projection, setReturn } = wealth([early]);
  setReturn(12);
  assert.match(projection.innerHTML, /Projection: ₹28,193 in 1 year at 12% a year, of which ₹26,500 put in/);
  assert.match(projection.innerHTML, /₹26,500 put in, <b>₹1,693<\/b> growth/);
});
