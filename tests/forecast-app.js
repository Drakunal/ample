const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { Script } = require('node:vm');

// Boot the same script the browser and Android use, with a fresh local backup for each case.
const app = new Script(readFileSync(join(__dirname, '../www/app.js'), 'utf8'), { filename: 'app.js' });
const noop = () => {};

function openApp(data, date = new Date(2026, 11, 15, 12)) {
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
  const element = () => ({
    addEventListener: noop, setAttribute: noop, style: { setProperty: noop },
    classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
    querySelector: () => null, querySelectorAll: () => []
  });
  const main = element(), chips = element();
  const elements = { '#main': main, '#side': null, '#projBody': projection, '#fItems': chips };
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
  app.runInNewContext({
    Date: Clock, document, window: { addEventListener: noop, scrollTo: noop }, history: { pushState: noop }, location: {},
    localStorage: {
      getItem: key => key === 'nest.v1' ? backup : null,
      setItem(key, value) { if (key === 'nest.v1') backup = value; }
    },
    matchMedia: () => ({ matches: true }), setInterval: noop, setTimeout: noop, clearTimeout: noop, console
  });
  function tap(dataset) {
    now += 1000; // Let the post-render tap guard expire.
    click({ target: { closest: () => ({ dataset }) }, preventDefault: noop });
  }
  function setReturn(rate) {
    input({ target: { id: 'projRate', value: String(rate), dataset: {}, closest: () => null } });
  }
  function amountField(dataset, value) {
    return { dataset, value: String(value), classList: { contains: c => c === 'iamt' }, closest: () => null };
  }
  function edit(dataset, value) { input({ target: amountField(dataset, value) }); }
  function blur(dataset, value) {
    const target = amountField(dataset, value);
    focusout({ target });
    return target.value;
  }
  function resume(date) { now = date.getTime(); visibilitychange(); }
  return { main, tap, projection, setReturn, edit, blur, resume, chips, saved: () => JSON.parse(backup) };
}

module.exports = { openApp };
