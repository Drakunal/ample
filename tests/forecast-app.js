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

function openApp(data, date = new Date(2026, 11, 15, 12), phoneBackup, startup = {}) {
  let backup = 'raw' in startup ? startup.raw : JSON.stringify({
    version: 2, created: '2026-12', items: [], entries: [], goals: [], ...data
  });
  let now = date.getTime();
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  let click, input, focusout, visibilitychange, submit;
  const keydowns = [];
  const projection = {};
  const storage = {
    writes: 0, blocked: !!startup.blocked, readBlocked: !!startup.readBlocked,
    raw: () => backup, copies: new Map(),
    // Simulate another tab replacing the saved data before its storage event arrives.
    replace(data) { backup = JSON.stringify(data); }
  };
  function classList() {
    const classes = new Set();
    return {
      add: key => classes.add(key), remove: key => classes.delete(key), contains: key => classes.has(key),
      toggle(key, on = !classes.has(key)) { if (on) classes.add(key); else classes.delete(key); }
    };
  }
  const element = () => ({
    attributes: new Map(), innerHTML: '', textContent: '',
    setAttribute(key, value) { this.attributes.set(key, String(value)); },
    getAttribute(key) { return this.attributes.get(key) ?? null; },
    addEventListener: noop, focus: noop, select: noop, scrollIntoView: noop, style: { setProperty: noop },
    classList: classList(),
    querySelector: () => null, querySelectorAll: () => [], contains: () => false
  });
  const main = element(), chips = element();
  const elements = { '#main': main, '#side': null, '#projBody': projection, '#fItems': chips };
  for (const id of ['budget', 'preview', 'budgetEditor', 'budgetAmount', 'budgetImpact', 'budgetError', 'budgetSave',
    'budgetGoals', 'budgetGoalStatus', 'budgetGoalDetails', 'budgetPrefix',
    'sheet', 'sheetForm', 'sheetDiscard', 'fSave', 'fNote', 'fAmount', 'fDate', 'spendError', 'mirrorStatus', 'toast']) {
    elements['#' + id] = { ...element(), id };
  }
  const form = elements['#sheetForm'];
  elements['#sheetDiscard'].hidden = true;
  form.addEventListener = (type, handler) => { if (type === 'submit') submit = handler; };
  form.requestSubmit = () => submit({ target: form, preventDefault: noop });
  elements['[data-act="budget-details"]'] = element();
  elements['#budgetGoalDetails'].hidden = true;
  elements['#budget'].hidden = elements['#budgetEditor'].hidden = true;
  const budgetAmount = Object.assign(elements['#budgetAmount'], { type: 'text', dataset: {}, closest: () => null });
  // Drive the budget editor and the spend sheet, including the Undo timeout.
  // A tap skips the tap guard without waiting out the preview delay.
  const timers = new Set();
  let elapsed = 0;
  function schedule(fn, delay) {
    if (elements['#budgetEditor'].hidden && !elements['#sheet'].attributes.has('aria-hidden')) return;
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
    body: { dataset: {}, classList: classList() },
    querySelector: s => s in elements ? elements[s] : element(),
    querySelectorAll: () => [],
    addEventListener(type, handler) {
      if (type === 'click') click = handler;
      if (type === 'input') input = handler;
      if (type === 'focusout') focusout = handler;
      if (type === 'visibilitychange') visibilitychange = handler;
      if (type === 'keydown') keydowns.push(handler);
    }
  };
  const window = { addEventListener: noop, scrollTo: noop };
  if (phoneBackup) window.Capacitor = { isNativePlatform: () => true, Plugins: { NestBackup: phoneBackup } };
  app.runInNewContext({
    Date: Clock, document, window, history: { pushState: noop }, location: {},
    JSON: {
      parse: JSON.parse,
      stringify(value) {
        if (storage.serializationBlocked) throw new TypeError('Serialization failed');
        return JSON.stringify(value);
      }
    },
    localStorage: {
      getItem(key) {
        if (key !== 'nest.v1') return storage.copies.get(key) ?? null;
        if (storage.readBlocked) throw new Error('Cannot read storage');
        return backup;
      },
      setItem(key, value) {
        if (key !== 'nest.v1') { storage.copies.set(key, value); return; }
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
    const target = elements[`[data-act="${dataset.act}"]`] || element();
    target.dataset = dataset;
    click({ target: { closest: () => target }, preventDefault: noop });
  }
  function keydown(key, repeat = false) {
    for (const handler of keydowns) handler({ key, repeat, target: form, preventDefault: noop });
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
  function pause() { document.hidden = true; visibilitychange(); }
  function resume(date) { now = date.getTime(); document.hidden = false; visibilitychange(); }
  function draft(value) {
    budgetAmount.value = String(value);
    input({ target: budgetAmount });
  }
  return {
    advance, pendingTimer: () => timers.values().next().value?.fn, submit: form.requestSubmit, keydown,
    compareBudgetGoals: () => structuredClone(window.compareBudgetGoals()),
    goalEstimates: () => structuredClone(window.goalEstimates()),
    plan: () => structuredClone(window.plan()),
    main, tap, projection, setReturn, edit, select, blur, pause, resume, chips, saved: () => JSON.parse(backup),
    storage, draft, blurDraft: () => focusout({ target: budgetAmount }), get: document.querySelector
  };
}

module.exports = { openApp };
