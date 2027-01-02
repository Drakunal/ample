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
  window.inspectIPhoneBackup = (raw, info) => inspectIPhoneBackup(raw, info);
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
  const changes = [];
  const projection = {};
  const storage = {
    writes: 0, blocked: !!startup.blocked, readBlocked: !!startup.readBlocked,
    raw: () => backup, copies: new Map(startup.copies),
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
    removeAttribute(key) { this.attributes.delete(key); },
    getAttribute(key) { return this.attributes.get(key) ?? null; },
    addEventListener: noop, focus: noop, select: noop, remove: noop, scrollIntoView: noop, style: { setProperty: noop },
    classList: classList(),
    querySelector: () => null, querySelectorAll: () => [], contains: () => false
  });
  const main = element(), chips = element();
  // The picker updates existing buttons in place. Keep their identity, attributes
  // and focus between actions. Layout and hit testing still need a browser.
  let markup = '';
  Object.defineProperty(chips, 'innerHTML', {
    get: () => markup,
    set(html) {
      markup = html;
      chips.children = Array.from(html.matchAll(/<button\b[^>]*>/g), ([tag]) => {
        const button = element();
        for (const [, name, value] of tag.matchAll(/([\w-]+)="([^"]*)"/g)) button.setAttribute(name, value);
        button.dataset = { act: button.getAttribute('data-act'), id: button.getAttribute('data-id') };
        button.tagName = 'BUTTON';
        button.type = button.getAttribute('type');
        button.tabIndex = Number(button.getAttribute('tabindex'));
        button.hidden = /\shidden\b/.test(tag);
        button.focus = () => { document.activeElement = button; };
        button.blur = () => { document.activeElement = null; };
        return button;
      });
    }
  });
  chips.children = [];
  chips.contains = el => chips.children.includes(el);
  const elements = { '#main': main, '#side': null, '#projBody': projection, '#fItems': chips,
    '#tour': null, '.due-input:not([data-closed])': null };
  for (const id of ['budget', 'preview', 'budgetEditor', 'budgetAmount', 'budgetImpact', 'budgetError', 'budgetSave',
    'budgetGoals', 'budgetGoalStatus', 'budgetGoalDetails', 'budgetPrefix', 'recoveryStatus', 'ngName', 'ngPrice', 'ngBy',
    'sheet', 'sheetForm', 'sheetDiscard', 'fSave', 'fMore', 'fNote', 'fAmount', 'fDate', 'spendError', 'mirrorStatus',
    'restoreFile', 'backupText', 'fileStatus', 'privacyLink', 'privacyTitle', 'privacyPolicy', 'toast']) {
    elements['#' + id] = { ...element(), id };
  }
  const form = elements['#sheetForm'];
  elements['#restoreFile'].click = noop;
  elements['#privacyPolicy'].hidden = true;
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
  function schedule(fn, delay = 0) {
    if (!startup.timers && elements['#budgetEditor'].hidden && !elements['#sheet'].attributes.has('aria-hidden')) return;
    const timer = { fn, due: elapsed + delay };
    timers.add(timer);
    return timer;
  }
  function advance(ms) {
    // Run nested callbacks in order, even when advancing past multiple launch timers.
    const end = elapsed + ms;
    while (timers.size) {
      const timer = [...timers].sort((a, b) => a.due - b.due)[0];
      if (timer.due > end) break;
      now += timer.due - elapsed;
      elapsed = timer.due;
      timers.delete(timer);
      timer.fn();
    }
    now += end - elapsed;
    elapsed = end;
  }
  const document = {
    body: { dataset: {}, classList: classList(), appendChild(el) { elements['#' + el.id] = el; } },
    createElement() {
      const children = new Map();
      return {
        ...element(),
        querySelector(s) {
          if (!children.has(s)) children.set(s, element());
          return children.get(s);
        },
        remove() { elements['#' + this.id] = null; }
      };
    },
    querySelector: s => s in elements ? elements[s] : element(),
    querySelectorAll: s => s === '#fItems .chip' ? chips.children : [],
    addEventListener(type, handler) {
      if (type === 'click') click = handler;
      if (type === 'input') input = handler;
      if (type === 'focusout') focusout = handler;
      if (type === 'visibilitychange') visibilitychange = handler;
      if (type === 'keydown') keydowns.push(handler);
      if (type === 'change') changes.push(handler);
    }
  };
  const window = { addEventListener: noop, scrollTo: noop, history: { pushState: noop }, location: {}, ...startup.window };
  if (phoneBackup || startup.app) {
    window.Capacitor = { isNativePlatform: () => true, Plugins: { NestBackup: phoneBackup, App: startup.app } };
  }
  app.runInNewContext({
    Date: Clock, document, window, history: window.history, location: window.location, URL, TextEncoder, TextDecoder,
    FileReader: class {
      async readAsText(file) {
        try { this.result = await file.text(); }
        catch { this.onerror(); return; }
        this.onload();
      }
    },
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
      },
      removeItem(key) {
        if (storage.removalBlocked === key) throw new Error('Removal blocked');
        if (key !== 'nest.v1') { storage.copies.delete(key); return; }
        if (storage.blocked) throw new Error('Storage unavailable');
        if (backup !== null) storage.writes++;
        backup = null;
      }
    },
    matchMedia: s => ({ matches: s !== '(min-width: 960px)' || startup.wide !== false }),
    setInterval: noop, setTimeout: schedule, clearTimeout: t => timers.delete(t), console
  });
  storage.writes = 0; // Exclude startup normalization and migration.
  function tap(dataset) {
    now += 1000; // Let the post-render tap guard expire.
    const chip = dataset.act === 'pick-item' && chips.children.find(b => b.dataset.id === dataset.id);
    const target = chip || elements[`[data-act="${dataset.act}"]`] || element();
    target.dataset = dataset;
    click({ target: { closest: () => target }, preventDefault: noop });
  }
  function keydown(key, repeat = false) {
    for (const handler of keydowns) handler({ key, repeat, target: document.activeElement || form, preventDefault: noop });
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
    inspectIPhoneBackup: (raw, info) => structuredClone(window.inspectIPhoneBackup(raw, info)),
    chooseFile(file) {
      const target = { id: 'restoreFile', dataset: {}, files: [file] };
      for (const onChange of changes) onChange({ target });
    },
    main, tap, projection, setReturn, edit, select, blur, pause, resume, chips, saved: () => JSON.parse(backup),
    storage, draft, blurDraft: () => focusout({ target: budgetAmount }), get: document.querySelector
  };
}

// Keep the private copy independent of WebView storage across simulated launches.
function phoneStore(json = null, platform = 'ios') {
  return {
    json, writes: [], unavailable: false,
    async loadState() { return this.json === null ? {} : { json: this.json }; },
    async saveState(call) {
      this.writes.push({ ...call });
      if (this.unavailable) throw Error('Phone copy unavailable');
      // Model AmpleStore's replay, restore precondition and revision checks.
      if (platform === 'ios') {
        if (call.json === this.json) return { written: call.expectedJSON !== null };
        if ('expectedJSON' in call && call.expectedJSON !== this.json) return { written: false };
        if (this.json !== null) {
          const previous = JSON.parse(this.json), next = JSON.parse(call.json);
          const from = previous.savedAt ?? 0, to = next.savedAt ?? 0;
          if (next.version < previous.version || to < from ||
              (to === from && next.version === previous.version)) return { written: false };
        }
      }
      this.json = call.json;
      return { written: true };
    }
  };
}

function openIPhone(store, startup = {}, plugins = {}) {
  const Plugins = { NestBackup: store, ...plugins };
  const Capacitor = {
    isNativePlatform: () => true, getPlatform: () => 'ios',
    isPluginAvailable: name => !!Plugins[name], Plugins
  };
  return openApp({}, startup.date, undefined, {
    raw: null, ...startup, window: { Capacitor, ampleRequiresPhoneCopy: true, ...startup.window }
  });
}

module.exports = { openApp, openIPhone, phoneStore };
