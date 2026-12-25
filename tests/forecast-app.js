const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { Script } = require('node:vm');

// Boot the same script the browser and Android use, with a fresh local backup for each case.
const app = new Script(readFileSync(join(__dirname, '../www/app.js'), 'utf8'), { filename: 'app.js' });
const noop = () => {};

function openApp({ invest, contribs, goals = [] }) {
  const backup = JSON.stringify({
    version: 2, created: '2026-12', items: [], entries: [], invest, contribs, goals
  });
  let now = new Date(2026, 11, 15, 12).getTime();
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  let click, input;
  const projection = {};
  const main = { style: { setProperty: noop }, classList: { add: noop, remove: noop }, querySelectorAll: () => [] };
  const elements = { '#main': main, '#side': null, '#projBody': projection };
  const document = {
    body: { dataset: {} },
    querySelector: s => s in elements ? elements[s] : { addEventListener: noop },
    querySelectorAll: () => [],
    addEventListener(type, handler) {
      if (type === 'click') click = handler;
      if (type === 'input') input = handler;
    }
  };
  app.runInNewContext({
    Date: Clock, document, window: { addEventListener: noop, scrollTo: noop }, history: {}, location: {},
    localStorage: { getItem: key => key === 'nest.v1' ? backup : null, setItem: noop },
    matchMedia: () => ({ matches: true }), setInterval: noop, setTimeout: noop, console
  });
  function tap(dataset) {
    now += 1000; // Let the post-render tap guard expire.
    click({ target: { closest: () => ({ dataset }) }, preventDefault: noop });
  }
  function setReturn(rate) {
    input({ target: { id: 'projRate', value: String(rate), dataset: {}, closest: () => null } });
  }
  return { main, tap, projection, setReturn };
}

module.exports = { openApp };
