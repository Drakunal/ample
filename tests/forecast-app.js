const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { Script } = require('node:vm');

// Boot the same script the browser and Android use, with a fresh local backup for each case.
// Inspect the internal comparison in the test VM only. The shipped app has no
// global access to the plan and no need to run a forecast on every keypress.
const source = readFileSync(join(__dirname, '../www/app.js'), 'utf8');
const app = new Script(source.replace(/\}\)\(\);\s*$/, `
  window.compareBudgetGoals = () => compareBudgetGoals();
  window.goalEstimates = () => {
    const forecast = goalForecasts();
    return S.goals.map(g => ({ id: g.id, target: g.by, ...goalEstimate(forecast.forGoal(g)) }));
  };
  window.plan = () => S;
})();`), { filename: 'app.js' });
const noop = () => {};

function openApp(data, date = new Date(2026, 11, 15, 12), phoneBackup) {
  let backup = JSON.stringify({
    version: 2, created: '2026-12', items: [], entries: [], goals: [], ...data
  });
  let now = date.getTime();
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  let click, input, focusout, visibilitychange;
  const projection = {};
  const storage = {
    writes: 0, blocked: false,
    // Simulate another tab replacing the saved data before its storage event arrives.
    replace(data) { backup = JSON.stringify(data); }
  };
  const element = () => ({
    attributes: new Map(),
    setAttribute(key, value) { this.attributes.set(key, String(value)); },
    getAttribute(key) { return this.attributes.get(key) ?? null; },
    addEventListener: noop, focus: noop, select: noop, scrollIntoView: noop, style: { setProperty: noop },
    classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
    querySelector: () => null, querySelectorAll: () => [], contains: () => false
  });
  const main = element(), chips = element();
  const elements = { '#main': main, '#side': null, '#projBody': projection, '#fItems': chips };
  for (const id of ['budget', 'preview', 'budgetEditor', 'budgetAmount', 'budgetImpact', 'budgetError', 'budgetSave',
    'budgetGoals', 'budgetGoalStatus', 'budgetGoalDetails', 'budgetPrefix']) {
    elements['#' + id] = { ...element(), id };
  }
  elements['[data-act="budget-details"]'] = element();
  elements['#budgetGoalDetails'].hidden = true;
  elements['#budget'].hidden = elements['#budgetEditor'].hidden = true;
  const budgetAmount = Object.assign(elements['#budgetAmount'], { type: 'text', dataset: {}, closest: () => null });
  // Only drive timers in the open editor. A tap skips the tap guard without
  // waiting out the preview delay, so tests can save or cancel mid-edit.
  const timers = new Set();
  let elapsed = 0;
  function schedule(fn, delay) {
    if (elements['#budgetEditor'].hidden) return;
    const timer = { fn, due: elapsed + delay };
    timers.add(timer);
    return timer;
  }
  function advance(ms) {
    elapsed += ms;
    now += ms;
    for (const timer of timers) {
      if (timer.due <= elapsed) {
        timers.delete(timer);
        timer.fn();
      }
    }
  }
  const document = {
    body: { dataset: {} },
    querySelector: s => s in elements ? elements[s] : element(),
    querySelectorAll: () => [],
    addEventListener(type, handler) {
      if (type === 'click') click = handler;
      if (type === 'input') input = handler;
      if (type === 'focusout') focusout = handler;
      if (type === 'visibilitychange') visibilitychange = handler;
    }
  };
  const window = { addEventListener: noop, scrollTo: noop };
  if (phoneBackup) window.Capacitor = { isNativePlatform: () => true, Plugins: { NestBackup: phoneBackup } };
  app.runInNewContext({
    Date: Clock, document, window, history: { pushState: noop }, location: {},
    localStorage: {
      getItem: key => key === 'nest.v1' ? backup : null,
      setItem(key, value) {
        if (key !== 'nest.v1') return;
        if (storage.blocked) throw new Error('Storage unavailable');
        storage.writes++;
        backup = value;
      }
    },
    matchMedia: () => ({ matches: true }), setInterval: noop, setTimeout: schedule, clearTimeout: t => timers.delete(t), console
  });
  storage.writes = 0; // Exclude startup normalization and migration.
  function tap(dataset) {
    now += 1000; // Let the post-render tap guard expire.
    const target = elements[`[data-act="${dataset.act}"]`] || {};
    target.dataset = dataset;
    click({ target: { closest: () => target }, preventDefault: noop });
  }
  function setReturn(rate) {
    input({ target: { id: 'projRate', value: String(rate), dataset: {}, closest: () => null } });
  }
  function amountField(dataset, value) {
    return { dataset, value: String(value), classList: { contains: c => c === 'iamt' }, closest: () => null };
  }
  function edit(dataset, value) { input({ target: amountField(dataset, value) }); }
  function select(dataset, value) {
    input({ target: { ...element(), dataset, value, closest: () => null } });
  }
  function blur(dataset, value) {
    const target = amountField(dataset, value);
    focusout({ target });
    return target.value;
  }
  function resume(date) { now = date.getTime(); visibilitychange(); }
  function draft(value) {
    budgetAmount.value = String(value);
    input({ target: budgetAmount });
  }
  return {
    advance, pendingTimer: () => timers.values().next().value?.fn,
    compareBudgetGoals: () => structuredClone(window.compareBudgetGoals()),
    goalEstimates: () => structuredClone(window.goalEstimates()),
    plan: () => structuredClone(window.plan()),
    main, tap, projection, setReturn, edit, select, blur, resume, chips, saved: () => JSON.parse(backup),
    storage, draft, blurDraft: () => focusout({ target: budgetAmount }), get: document.querySelector
  };
}

module.exports = { openApp };
