// Fictional inputs for the same restore cases in the VM and on a test phone.
const dec = '2025-12', jan = '2026-01';
const lastDay = dec + '-31', firstDay = jan + '-01';
const history = (before, after) => [{ from: dec, amount: before }, { from: jan, amount: after }];

const nest = JSON.stringify({
  version: 1, created: dec, savedAt: 100,
  incomes: history(9000, 10000),
  items: [{ id: 7, name: 'Groceries', planned: 1000 }],
  entries: [{ id: 1, itemId: 7, date: lastDay, amount: 42.5 }],
  goal: { price: 1000000, target: '2031-01' },
  fund: { start: 100, moves: [{ month: jan, amount: 25 }] }
});

const ample = JSON.stringify({
  version: 2, created: dec, savedAt: 200,
  sources: [{ id: 'salary', kind: 'salary', hist: history(9000, 10000) }],
  items: [{ id: 'rent', name: 'Rent', fixed: true, planned: 1000, hist: history(800, 1000),
    fhist: [{ from: dec, fixed: false }, { from: jan, fixed: true }], once: { '2026-02': 0 } }],
  entries: [
    { id: 'old', itemId: 'rent', amount: 800, date: lastDay },
    { id: 'bill', itemId: 'rent', amount: 850, date: firstDay, via: 'pay', note: '₹ test' }
  ],
  goals: [{ id: 'trip', kind: 'trip', price: 5000, by: '2028-04',
    moves: [{ id: 'deposit', amount: 75, month: jan, date: firstDay }] }],
  invest: [{ id: 'fund', kind: 'mf', goalId: 'trip', hist: history(100, 150), once: { [jan]: 125 } }],
  contribs: [{ id: 'payment', invId: 'fund', date: firstDay, amount: 125, at: 101, via: 'pay' }],
  loans: [{ id: 'loan', amount: 600, date: firstDay, from: 'cash',
    repays: [{ id: 'refund', amount: 89, date: firstDay, to: 'cash' }] }]
});

// The oversized file is otherwise valid JSON. The root counts as level one.
const invalid = {
  malformed: ample.slice(0, -1),
  unsupported: JSON.stringify({ ...JSON.parse(ample), version: 3 }),
  oversized: ample + ' '.repeat(8 * 1024 * 1024 + 1 - Buffer.byteLength(ample)),
  'too-deep': ample.slice(0, -1) + ',"extra":' + '['.repeat(64) + ']'.repeat(64) + '}'
};

module.exports = { nest, ample, invalid };

if (require.main === module) {
  const { mkdirSync, writeFileSync } = require('node:fs');
  const { join } = require('node:path');
  const dir = process.argv[2];
  if (!dir) throw Error('Usage: node tests/iphone-fixtures.js <new-directory>');
  mkdirSync(dir, { mode: 0o700 });
  for (const [name, json] of Object.entries({ 'nest-v1': nest, 'ample-v2': ample, ...invalid })) {
    writeFileSync(join(dir, name + '.json'), json, { flag: 'wx', mode: 0o600 });
  }
}
