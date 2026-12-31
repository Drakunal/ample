const assert = require('node:assert/strict');
const test = require('node:test');
const { openApp } = require('./forecast-app');

const item = id => ({ id, name: id, planned: 500 });
const rent = { ...item('Rent'), fixed: true };
const costs = ['Food', 'Phone', 'Books', 'Groceries', 'Transit', 'Coffee'].map(item);
const plan = { items: [rent, ...costs] };
const compact = ['Food', 'Phone', 'other', 'Books', 'Groceries'];
const full = [...compact, 'Transit', 'Coffee', 'Rent'];
const add = { act: 'add' };
const toggle = { act: 'toggle-items' };
const pick = id => ({ act: 'pick-item', id });
const visible = app => app.chips.children.filter(b => !b.hidden);
const ids = buttons => buttons.map(b => b.dataset.id);

function open(data = plan, action = add) {
  const app = openApp(data, undefined, undefined, { wide: false });
  app.tap(action);
  return app;
}

function selected(app, id) {
  const buttons = visible(app);
  assert.deepEqual(ids(buttons.filter(b => b.getAttribute('aria-checked') === 'true')), [id]);
  assert.deepEqual(ids(buttons.filter(b => b.tabIndex === 0)), [id]);
  assert.ok(buttons.every(b => b.getAttribute('role') === 'radio' && b.type === 'button'));
}

test('an empty plan offers only Other, with no disclosure or writes', () => {
  const app = open({});
  assert.deepEqual(ids(visible(app)), ['other']);
  selected(app, 'other');
  assert.equal(app.get('#fMore').hidden, true);
  assert.equal(app.storage.writes, 0);
});

test('a fixed-only plan shows Other first but keeps its first bill selected', () => {
  const app = open({ items: [rent] });
  assert.deepEqual(ids(visible(app)), ['other', 'Rent']);
  selected(app, 'Rent');
  app.keydown('4');
  assert.equal(app.get('#fSave').textContent, 'Add ₹4 to Rent');
});

test('ranking counts the 90th day, breaks ties in plan order and keeps even popular bills last', () => {
  // The harness opens on 15 December. 16 September is exactly 90 days earlier.
  const log = ['Phone', 'Books', 'Books', 'Rent', 'Rent', 'Rent'].map((itemId, i) =>
    ({ id: String(i), itemId, amount: 12, date: '2026-12-13' }));
  log.push({ id: 'boundary', itemId: 'Phone', amount: 40, date: '2026-09-16' },
    { id: 'old', itemId: 'Groceries', amount: 40, date: '2026-09-15' });
  const app = open({ ...plan, entries: log });
  assert.deepEqual(ids(visible(app)), ['Phone', 'Books', 'other', 'Food', 'Groceries']);
  selected(app, 'Phone');
  app.tap(toggle);
  assert.deepEqual(ids(visible(app)), ['Phone', 'Books', 'other', 'Food', 'Groceries', 'Transit', 'Coffee', 'Rent']);
});

test('compact view keeps the chosen item in place until an explicit collapse', () => {
  const app = open();
  const more = app.get('#fMore');
  assert.equal(more.getAttribute('aria-expanded'), 'false');
  assert.deepEqual(ids(visible(app)), compact);
  app.tap(toggle);
  assert.equal(more.getAttribute('aria-expanded'), 'true');
  assert.deepEqual(ids(visible(app)), full);
  const buttons = visible(app);
  app.tap(pick('Rent'));
  selected(app, 'Rent');
  assert.ok(buttons.every((b, i) => b === visible(app)[i]));
  app.tap(toggle);
  const pinned = ['Food', 'Phone', 'other', 'Books', 'Rent'];
  assert.deepEqual(ids(visible(app)), pinned);
  selected(app, 'Rent');
  app.tap(pick('other'));
  assert.deepEqual(ids(visible(app)), pinned);
  selected(app, 'other');
  app.tap(toggle);
  app.tap({ act: 'sheet-close' });
  app.tap(add);
  assert.deepEqual(ids(visible(app)), compact);
  selected(app, 'Food');
  assert.equal(app.storage.writes, 0);
});

test('a wide dialog shows the same full order as expanded phone choices', () => {
  const app = openApp(plan);
  app.tap(add);
  assert.deepEqual(ids(visible(app)), full);
  selected(app, 'Food');
});

test('the last of 60 items is reachable once, stays selected on collapse and survives reload', () => {
  const items = Array.from({ length: 60 }, (_, index) => item('line-' + index));
  const app = open({ items });
  app.tap(toggle);
  const order = items.map(it => it.id);
  order.splice(2, 0, 'other');
  assert.deepEqual(ids(visible(app)), order);
  app.tap(pick('line-59'));
  app.tap(toggle);
  assert.deepEqual(ids(visible(app)), ['line-0', 'line-1', 'other', 'line-2', 'line-59']);
  selected(app, 'line-59');
  app.keydown('9');
  app.submit();
  const saved = app.saved();
  const edit = open(saved, { act: 'edit', id: saved.entries[0].id });
  selected(edit, 'line-59');
  assert.equal(edit.storage.writes, 0);
});

test('Home preselection survives changing the day, expanding and saving', () => {
  const app = open(plan, { act: 'add', item: 'Coffee', amt: '480' });
  selected(app, 'Coffee');
  app.tap({ act: 'pick-date', d: '1' });
  app.tap(toggle);
  app.tap(toggle);
  selected(app, 'Coffee');
  assert.equal(app.get('#fSave').textContent, 'Add ₹480 to Coffee');
  assert.equal(app.storage.writes, 0);
  app.submit();
  assert.deepEqual(app.saved().entries.map(e => [e.date, e.amount, e.itemId]), [['2026-12-14', 480, 'Coffee']]);
});

const taxi = { ...item('Taxi'), from: '2026-11', until: '2026-11' };
const trip = { id: 'trip', date: '2026-11-10', at: 123, note: 'Station', itemId: 'Taxi', amount: 480 };
const oldPlan = { created: '2026-11', items: [...plan.items, taxi], entries: [trip] };

test('an ended category is available for a historical edit and stays out of new spends', () => {
  const app = open(oldPlan, { act: 'edit', id: trip.id });
  assert.equal(app.get('#fSave').textContent, 'Save ₹480 to Taxi');
  selected(app, 'Taxi');
  assert.match(visible(app).find(b => b.dataset.id === 'Taxi').getAttribute('aria-label'), /previous/i);
  app.tap(toggle);
  assert.equal(ids(visible(app)).filter(id => id === 'Taxi').length, 1);
  app.tap(pick('Food'));
  app.tap(pick('Taxi'));
  app.tap(toggle);
  selected(app, 'Taxi');
  app.get('#fNote').value = 'Return trip';
  app.submit();
  assert.deepEqual(app.saved().entries, [{ ...trip, note: 'Return trip' }]);
  assert.equal(app.saved().items.find(i => i.id === 'Taxi').until, '2026-11');
  app.tap(add);
  app.tap(toggle);
  assert.deepEqual(ids(visible(app)), full);
});

test('a previous Home month can preselect a known line outside the current plan', () => {
  const app = openApp(oldPlan, undefined, undefined, { wide: false });
  app.tap({ act: 'prev' });
  app.tap({ act: 'add', item: 'Taxi' });
  selected(app, 'Taxi');
  assert.equal(app.get('#fDate').value, '2026-11-30');
  assert.equal(app.storage.writes, 0);
});

test('an ended bill matches the tapped payment by its original month and Undo restores it', () => {
  const bill = { ...taxi, fhist: [{ from: '2026-11', fixed: true }, { from: '2026-12', fixed: false }] };
  const paid = { ...trip, via: 'pay' };
  const app = openApp({ created: '2026-11', items: [costs[0], bill], entries: [paid] });
  app.tap({ act: 'prev' });
  app.tap({ act: 'add', item: 'Taxi', amt: '480' });
  selected(app, 'Taxi');
  assert.deepEqual(ids(visible(app)), ['Food', 'other', 'Taxi']);
  assert.match(visible(app).at(-1).getAttribute('aria-label'), /fixed/i);
  app.submit();
  assert.deepEqual(app.saved().entries, [{ ...paid, date: '2026-11-30' }]);
  app.tap({ act: 'undo' });
  assert.deepEqual(app.saved().entries, [paid]);
});

test('browsing a migrated v1 plan leaves its v2 backup and original copy alone', () => {
  const legacy = { ...plan, version: 1, created: '2026-11', entries: [],
    goal: { price: 1000000, target: '2030-01' }, fund: { start: 3000, moves: [] } };
  const raw = JSON.stringify(legacy);
  const app = openApp({}, undefined, undefined, { wide: false, raw });
  const snapshot = app.storage.raw();
  assert.equal(app.saved().version, 2);
  app.tap(add);
  app.tap(toggle);
  app.tap(pick('Rent'));
  app.tap(toggle);
  app.tap({ act: 'sheet-close' });
  assert.equal(app.storage.writes, 0);
  assert.equal(app.storage.raw(), snapshot);
  assert.equal(app.storage.copies.get('nest.v1.pre-goals'), raw);
});

test('an unknown saved category falls back to Other without rewriting the entry on open', () => {
  const app = open({ ...plan, entries: [trip] }, { act: 'edit', id: trip.id });
  selected(app, 'other');
  assert.equal(app.saved().entries[0].itemId, 'Taxi');
  assert.equal(app.storage.writes, 0);
  app.submit();
  assert.deepEqual(app.saved().entries, [{ ...trip, itemId: 'other' }]);
});

test('duplicate labels remain distinct by ID and special characters stay text', () => {
  const name = 'Tea & <coffee> "large"';
  const items = ['tea', 'coffee'].map(id => ({ ...item(id), name }));
  const app = open({ items });
  assert.deepEqual(ids(visible(app)), ['tea', 'coffee', 'other']);
  assert.doesNotMatch(app.chips.innerHTML, /<coffee>/);
  assert.match(app.chips.innerHTML, /Tea &amp; &lt;coffee&gt;/);
  app.tap(pick('coffee'));
  app.keydown('1');
  app.submit();
  assert.equal(app.saved().entries[0].itemId, 'coffee');
});

test('duplicate restored IDs render once and keep the first category label', () => {
  const app = open({ items: [{ ...item('Food'), fixed: true }, { ...item('Food'), name: 'Second food' }, rent] },
    { act: 'add', item: 'Food', amt: '480' });
  assert.deepEqual(ids(visible(app)), ['other', 'Food', 'Rent']);
  selected(app, 'Food');
  assert.equal(app.get('#fSave').textContent, 'Add ₹480 to Food');
  assert.doesNotMatch(app.chips.innerHTML, /Second food/);
  assert.deepEqual(app.plan().items.map(i => i.name), ['Food', 'Second food', 'Rent']);
  assert.equal(app.storage.writes, 0);
});

test('the reserved Other ID appears once without dropping an ordinary item named Other', () => {
  const items = [{ ...item('other'), name: 'Old label' }, { ...item('travel'), name: 'Other' }];
  const app = open({ items }, { act: 'add', item: 'other', amt: '480' });
  assert.deepEqual(ids(visible(app)), ['travel', 'other']);
  selected(app, 'other');
  assert.equal(app.get('#fSave').textContent, 'Add ₹480 to Other');
  assert.doesNotMatch(app.chips.innerHTML, /Old label/);
  app.tap(pick('travel'));
  selected(app, 'travel');
  app.submit();
  assert.equal(app.saved().entries[0].itemId, 'travel');
  assert.deepEqual(app.saved().items.map(i => i.name), ['Old label', 'Other']);
});

test('arrow keys skip hidden choices, wrap both ways and do not submit an amount', () => {
  const app = open();
  app.keydown('4');
  visible(app)[0].focus();
  for (const [key, id] of [['ArrowLeft', 'Groceries'], ['ArrowDown', 'Food'], ['ArrowRight', 'Phone'], ['ArrowUp', 'Food']]) {
    app.keydown(key);
    selected(app, id);
  }
  app.keydown('Enter');
  assert.equal(app.storage.writes, 0);
  assert.ok(app.get('#sheet').classList.contains('open'));
});

test('a failed save retains Other, the note and retry state through disclosure and Undo', () => {
  const app = open(plan, { act: 'add', amt: '480' });
  app.tap(pick('other'));
  app.get('#fNote').value = 'Dinner';
  app.storage.blocked = true;
  app.submit();
  app.storage.blocked = false;
  const error = app.get('#spendError').textContent;
  assert.ok(error);
  app.tap(toggle);
  app.tap(toggle);
  selected(app, 'other');
  assert.equal(app.get('#spendError').textContent, error);
  assert.equal(app.get('#fSave').textContent, 'Try again');
  assert.equal(app.storage.writes, 0);
  app.submit();
  app.submit();
  assert.equal(app.storage.writes, 1);
  const reopened = openApp(app.saved());
  assert.deepEqual(reopened.saved().entries.map(e => [e.itemId, e.amount, e.note]), [['other', 480, 'Dinner']]);
  app.tap({ act: 'undo' });
  assert.deepEqual(app.saved().entries, []);
});
