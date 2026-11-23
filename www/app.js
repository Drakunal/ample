(() => {
  'use strict';

  /* ================= helpers ================= */
  const KEY = 'nest.v1';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const uid = () => Math.random().toString(36).slice(2, 10);
  const pad = n => String(n).padStart(2, '0');
  const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayISO = () => isoOf(new Date());
  const daysAgoISO = n => { const d = new Date(); d.setDate(d.getDate() - n); return isoOf(d); };
  const thisMonth = () => todayISO().slice(0, 7);
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const mIdx = k => { const [y, m] = k.split('-').map(Number); return y * 12 + m - 1; };
  const mKey = i => `${Math.floor(i / 12)}-${pad(i % 12 + 1)}`;
  const addMonths = (k, n) => mKey(mIdx(k) + n);
  const mName = k => MONTHS[+k.slice(5) - 1];
  const monthLabel = k => `${mName(k)} ${k.slice(0, 4)}`;
  const monthShort = k => `${mName(k).slice(0, 3)} ${k.slice(0, 4)}`;
  const daysInMonth = k => new Date(+k.slice(0, 4), +k.slice(5), 0).getDate();
  const shortDate = iso => new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  const relDay = iso => iso === todayISO() ? 'Today' : iso === daysAgoISO(1) ? 'Yesterday'
    : new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  const inr = n => (n < 0 ? '-' : '') + '₹' + Math.round(Math.abs(n)).toLocaleString('en-IN');
  const big = n => Math.abs(n) >= 1e7 ? `₹${+(n / 1e7).toFixed(2)} Cr` : Math.abs(n) >= 1e5 ? `₹${+(n / 1e5).toFixed(2)}L` : inr(n);
  const pct = (a, b) => b > 0 ? Math.round(a / b * 100) : 0;
  const sum = (arr, f = x => x) => arr.reduce((a, x) => a + f(x), 0);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toNum = v => { const n = parseFloat(String(v).replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
  const plural = (n, w, p = w + 's') => `${n} ${n === 1 ? w : p}`;
  const dur = m => {
    if (m <= 0) return 'no time';
    const y = Math.floor(m / 12), r = m % 12;
    return [y ? plural(y, 'year') : '', r ? plural(r, 'month') : ''].filter(Boolean).join(' ');
  };

  const Cap = window.Capacitor;
  const haptic = (style = 'LIGHT') => { try { Cap && Cap.Plugins && Cap.Plugins.Haptics && Cap.Plugins.Haptics.impact({ style }); } catch (e) { /* no haptics */ } };

  /* ================= state ================= */
  const DEFAULT_PRICE = 7500000;
  const defaults = () => {
    const it = (name, group, planned, fixed) => ({ id: uid(), name, group, planned, fixed });
    return {
      version: 1,
      created: thisMonth(),
      incomes: [{ from: thisMonth(), amount: 140000 }],
      items: [
        it('Home', 'needs', 20000, true),
        it('Rent share', 'needs', 15750, true),
        it('Groceries (your share)', 'needs', 7000, false),
        it('Office commute and food', 'needs', 6750, false),
        it('Recharge and wifi', 'needs', 3000, true),
        it('Medical', 'needs', 3000, false),
        it('Water and electricity', 'needs', 2000, true),
        it('Putku', 'needs', 2000, true),
        it('Term insurance', 'needs', 1183, true),
        it('Clothes and shopping', 'wants', 5000, false),
        it('Eating out', 'wants', 3500, false),
        it('Toys and Xbox', 'wants', 2000, false),
        it('Gifts', 'wants', 1000, false),
      ],
      entries: [],
      fund: { start: 0, moves: [] },
      goal: { price: DEFAULT_PRICE, downPct: 20, feesPct: 7, target: addMonths(thisMonth(), 36), rate: 8.5, years: 20 },
      goalSet: false,
    };
  };
  const valid = s => s && s.version === 1 && Array.isArray(s.items) && Array.isArray(s.entries) && s.fund && Array.isArray(s.fund.moves) && s.goal && Array.isArray(s.incomes);

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const s = JSON.parse(raw);
        if (valid(s)) {
          if (typeof s.goalSet !== 'boolean') s.goalSet = s.goal.price !== DEFAULT_PRICE;
          return s;
        }
      }
    } catch (e) { /* fall back to defaults */ }
    return defaults();
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Could not save on this device'); }
  }

  let S = load();
  save();
  let view = 'home';
  let viewMonth = thisMonth();
  let filter = 'all';
  const open = { target: !S.goalSet, deposits: false };

  /* ================= maths ================= */
  const incomeFor = k => {
    const sorted = [...S.incomes].sort((a, b) => a.from.localeCompare(b.from));
    let amt = sorted[0] ? sorted[0].amount : 0;
    for (const r of sorted) if (r.from <= k) amt = r.amount;
    return amt;
  };
  const plannedTotal = () => sum(S.items, i => i.planned);
  const itemOf = id => S.items.find(i => i.id === id);
  const itemName = id => (itemOf(id) || {}).name || 'Other';

  function stats(month) {
    const es = S.entries.filter(e => e.date.slice(0, 7) === month);
    const by = {};
    let other = 0;
    for (const e of es) { if (itemOf(e.itemId)) by[e.itemId] = (by[e.itemId] || 0) + e.amount; else other += e.amount; }
    const spent = sum(es, e => e.amount);
    let planned = 0, committed = other, left = 0, varLeft = 0, overBy = 0;
    const groups = { needs: 0, wants: 0 };
    for (const it of S.items) {
      const s = by[it.id] || 0;
      planned += it.planned;
      committed += Math.max(s, it.planned);
      left += Math.max(it.planned - s, 0);
      if (!it.fixed) varLeft += Math.max(it.planned - s, 0);
      overBy += Math.max(s - it.planned, 0);
      groups[it.group] += s;
    }
    const income = incomeFor(month);
    return { es, by, other, spent, planned, committed, left, varLeft, overBy, groups, income, onTrack: income - committed };
  }

  function house() {
    const g = S.goal;
    const down = g.price * g.downPct / 100;
    const fees = g.price * g.feesPct / 100;
    const need = down + fees;
    const movedTotal = sum(S.fund.moves, m => m.amount);
    const fund = S.fund.start + movedTotal;
    const remaining = Math.max(need - fund, 0);
    let rate, basis;
    if (S.fund.moves.length) {
      const ms = S.fund.moves.map(m => m.month).sort();
      rate = movedTotal / (mIdx(ms[ms.length - 1]) - mIdx(ms[0]) + 1);
      basis = `your average of ${inr(rate)} a month`;
    } else {
      rate = incomeFor(thisMonth()) - plannedTotal();
      basis = `your planned ${inr(rate)} a month`;
    }
    const monthsToGo = remaining === 0 ? 0 : rate > 0 ? Math.ceil(remaining / rate) : Infinity;
    const reach = Number.isFinite(monthsToGo) ? addMonths(thisMonth(), monthsToGo) : null;
    const monthsLeft = Math.max(mIdx(g.target) - mIdx(thisMonth()), 0);
    const needPerMonth = remaining / Math.max(monthsLeft, 1);
    const slack = Number.isFinite(monthsToGo) ? monthsLeft - monthsToGo : -Infinity;
    const P = Math.max(g.price - down, 0), r = g.rate / 1200, n = Math.round(g.years * 12);
    const emi = n > 0 ? (r > 0 ? P * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1) : P / n) : 0;
    return { down, fees, need, fund, movedTotal, remaining, rate, basis, monthsToGo, reach, monthsLeft, needPerMonth, slack, loan: P, emi, interest: Math.max(emi * n - P, 0) };
  }

  /* ================= counters ================= */
  const shown = {};
  const reduce = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Money is split into a lighter currency mark and the figure, so big numbers read cleanly.
  const parts = s => { const k = s.indexOf('₹'); return [s.slice(0, k + 1), s.slice(k + 1)]; };
  const money = s => { const [c, v] = parts(s); return `<span class="cur">${c}</span><span class="fig">${v}</span>`; };
  const num = (n, key, fmt = 'inr') => `<span class="num money" data-count="${n}" data-key="${key}" data-fmt="${fmt}">${money(fmt === 'big' ? big(n) : inr(n))}</span>`;
  const paint = (el, s) => { const [c, v] = parts(s); const a = el.firstChild, b = el.lastChild; if (a.textContent !== c) a.textContent = c; b.textContent = v; };
  function runCounters(root) {
    $$('[data-count]', root).forEach(el => {
      const key = el.dataset.key, to = +el.dataset.count, f = el.dataset.fmt === 'big' ? big : inr;
      const from = key in shown ? shown[key] : 0;
      shown[key] = to;
      if (from === to || reduce()) { paint(el, f(to)); return; }
      const t0 = performance.now(), d = 900;
      const step = now => {
        if (!el.isConnected) return;
        const p = Math.min((now - t0) / d, 1);
        paint(el, f(from + (to - from) * (1 - Math.pow(1 - p, 4))));
        if (p < 1) requestAnimationFrame(step);
      };
      paint(el, f(from));
      requestAnimationFrame(step);
    });
  }

  /* ================= shared bits ================= */
  const NAV = [['home', 'Home'], ['activity', 'Activity'], ['house', 'House'], ['plan', 'Plan']];
  function renderNav() {
    const idx = NAV.findIndex(([v]) => v === view);
    $$('[data-nav]').forEach(n => {
      n.innerHTML = NAV.map(([v, l]) => `<button data-act="nav" data-view="${v}" ${v === view ? 'aria-current="page"' : ''}>${l}</button>`).join('');
    });
    $$('.tabbar, .rail-links').forEach(n => n.style.setProperty('--idx', idx));
  }
  const chev = d => `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="${d}" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const tick = '<svg viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M2.5 7.4l2.9 2.9 6.1-6.6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const stepper = () => `<div class="stepper">
      <button data-act="prev" aria-label="Previous month">${chev('M10 3.5L5.5 8l4.5 4.5')}</button>
      <button data-act="next" aria-label="Next month" ${viewMonth >= thisMonth() ? 'disabled' : ''}>${chev('M6 3.5L10.5 8 6 12.5')}</button>
    </div>`;
  let justPaid = null;
  const disclose = (key, title, body, i) => `
    <section class="disclose rv ${open[key] ? 'open' : ''}" style="--i:${i}" data-key="${key}">
      <button data-act="toggle" data-key="${key}" aria-expanded="${!!open[key]}"><h2>${title}</h2><span class="chev" aria-hidden="true"></span></button>
      <div class="body"><div>${body}</div></div>
    </section>`;

  /* ================= HOME ================= */
  function viewHome() {
    const st = stats(viewMonth);
    const isNow = viewMonth === thisMonth();
    const dLeft = isNow ? daysInMonth(viewMonth) - new Date().getDate() + 1 : 0;
    let i = 0;

    // Where the month's money goes
    const inc = Math.max(st.income, 1);
    const saveAmt = Math.max(st.onTrack, 0);
    const shortfall = Math.max(-st.onTrack, 0);
    const scale = Math.max(inc, st.spent + st.left);
    const seg = (cls, v) => v > 0 ? `<i class="${cls}" style="width:${v / scale * 100}%"></i>` : '';
    const flow = `<div class="flow" role="img" aria-label="Spent ${inr(st.spent)}, still planned ${inr(st.left)}, saving ${inr(saveAmt)}">
      ${seg('spent', Math.min(st.spent, scale))}${seg('planned', st.left)}${seg('save', saveAmt)}${shortfall ? seg('over', 0) : ''}</div>`;

    const hero = `
      <section class="hero rv" style="--i:${i++}">
        <span class="eyebrow">${isNow ? 'On track to save' : 'Saved this month'}</span>
        <span class="big ${st.onTrack < 0 ? 'neg' : ''}">${num(st.onTrack, 'h-save')}</span>
        <span class="sub">${st.onTrack < 0 ? `Spending is ${inr(-st.onTrack)} more than your take-home` : `${pct(st.onTrack, st.income)}% of your ${inr(st.income)} take-home`}</span>
        ${flow}
        <div class="stats">
          <div><span class="k"><i class="sw-spent"></i>Spent</span><span class="v">${inr(st.spent)}</span></div>
          <div><span class="k"><i class="sw-plan"></i>Still planned</span><span class="v">${inr(st.left)}</span></div>
          <div><span class="k"><i class="sw-save"></i>Saving</span><span class="v">${inr(saveAmt)}</span></div>
        </div>
      </section>`;

    let callout = '';
    if (isNow) {
      callout = st.overBy > 0
        ? `<div class="callout warn rv" style="--i:${i++}"><span class="k">Over budget</span><strong>${inr(st.overBy)}</strong><p>That comes out of what you save this month.</p></div>`
        : `<div class="callout rv" style="--i:${i++}"><span class="k">You can spend about</span><strong>${inr(st.varLeft / Math.max(dLeft, 1))}<small>/day</small></strong><p><b>${inr(st.varLeft)}</b>everyday left, ${plural(dLeft, 'day')} to go</p></div>`;
    }

    // Bills
    const bills = S.items.filter(x => x.fixed);
    const paidCount = bills.filter(b => (st.by[b.id] || 0) >= b.planned && b.planned > 0).length;
    const due = sum(bills, b => Math.max(b.planned - (st.by[b.id] || 0), 0));
    const billRows = bills.map(b => {
      const s = st.by[b.id] || 0, paid = s >= b.planned && b.planned > 0, part = s > 0 && !paid;
      return `<div class="bill ${paid ? 'paid' : ''}">
        <div class="name"><b>${esc(b.name)}</b><small>${part ? `${inr(s)} paid, ${inr(b.planned - s)} due` : inr(b.planned)}</small></div>
        <button class="pay ${paid ? 'done' : ''} ${justPaid === b.id ? 'just' : ''}" data-act="${paid ? 'unpay' : 'pay'}" data-item="${b.id}" aria-pressed="${paid}">${paid ? `${tick}Paid` : 'Pay'}</button>
      </div>`;
    }).join('');
    justPaid = null;
    const pips = bills.length > 1 && bills.length <= 16 ? `<div class="pips" aria-hidden="true">${bills.map((_, k) => `<i class="${k < paidCount ? 'on' : ''}"></i>`).join('')}</div>` : '';

    const catRows = list => list.map(c => {
      const s = st.by[c.id] || 0, rem = c.planned - s;
      const w = c.planned > 0 ? Math.min(s / c.planned * 100, 100) : (s > 0 ? 100 : 0);
      const cls = rem < 0 ? 'is-over' : (s > 0 && rem === 0 ? 'is-done' : '');
      return `<button class="cat" data-act="add" data-item="${c.id}" aria-label="Add spend to ${esc(c.name)}">
        <span class="name">${esc(c.name)}</span>
        <span class="left ${rem < 0 ? 'over-t' : ''}">${rem < 0 ? `${inr(-rem)} over` : `${inr(rem)} <small>left</small>`}</span>
        <span class="bar ${cls}"><i style="--w:${w}%"></i></span>
        <span class="meta">${inr(s)} of ${inr(c.planned)}</span>
      </button>`;
    }).join('');
    const everyday = S.items.filter(x => !x.fixed && x.group === 'needs');
    const wants = S.items.filter(x => !x.fixed && x.group === 'wants');
    const leftOf = list => sum(list, c => Math.max(c.planned - (st.by[c.id] || 0), 0));

    const sec = (title, aside, body, extra = '') => body ? `<section class="section rv" style="--i:${i++}">
        <div class="sec-head"><h2>${title}</h2><span class="aside">${aside}</span></div>
        ${extra}<div class="list">${body}</div></section>` : '';

    const other = st.other > 0 ? sec('Unplanned', inr(st.other), `<button class="cat" data-act="nav" data-view="activity"><span class="name">Spends not in your plan</span><span class="left">${inr(st.other)}</span></button>`) : '';

    // House fund nudge: last week of the month, or any past month
    const moved = sum(S.fund.moves.filter(m => m.month === viewMonth), m => m.amount);
    const suggest = Math.max(st.onTrack - moved, 0);
    let fundBit = '';
    if ((!isNow || dLeft <= 7) && suggest > 0) {
      fundBit = `<section class="nudge rv" style="--i:${i++}">
        <h2>${moved ? 'Move the rest to the house fund' : `Move ${mName(viewMonth)}'s savings to the house fund`}</h2>
        <p>${isNow ? 'The month is nearly done.' : 'This month is closed.'} On your numbers you saved about ${inr(suggest)}${moved ? ' more' : ''}.</p>
        <div class="inline"><input id="moveAmt" type="number" inputmode="numeric" min="1" value="${Math.round(suggest)}" aria-label="Amount to move"><button class="primary" data-act="move">Move</button></div>
      </section>`;
    } else if (moved > 0) {
      fundBit = `<p class="moved-line rv" style="--i:${i++}"><b>${inr(moved)}</b> moved to the house fund from ${mName(viewMonth)}</p>`;
    }

    return `
      <header class="top rv"><div><h1>${isNow ? mName(viewMonth) : monthLabel(viewMonth)}</h1><p>${isNow ? `${viewMonth.slice(0, 4)}, ${plural(dLeft, 'day')} left` : 'Past month, still editable'}</p></div>${stepper()}</header>
      ${hero}${callout}
      ${sec('Bills', bills.length ? `${paidCount} of ${bills.length} paid${due ? `, ${inr(due)} due` : ''}` : '', billRows, pips)}
      ${sec('Everyday', `${inr(leftOf(everyday))} left`, catRows(everyday))}
      ${sec('Wants', `${inr(leftOf(wants))} left`, catRows(wants))}
      ${other}${fundBit}`;
  }

  /* ================= ACTIVITY ================= */
  function viewActivity() {
    const st = stats(viewMonth);
    const used = [...new Set(st.es.map(e => itemOf(e.itemId) ? e.itemId : 'other'))];
    if (filter !== 'all' && !used.includes(filter)) filter = 'all';
    const es = st.es.filter(e => filter === 'all' || (itemOf(e.itemId) ? e.itemId : 'other') === filter)
      .sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0));
    const days = {};
    es.forEach(e => (days[e.date] = days[e.date] || []).push(e));
    const shownTotal = sum(es, e => e.amount);
    let i = 1;

    const chips = used.length > 1 ? `<div class="filters rv" role="radiogroup" aria-label="Filter">
        <button class="chip" role="radio" aria-checked="${filter === 'all'}" data-act="filter" data-f="all">All</button>
        ${used.map(id => `<button class="chip" role="radio" aria-checked="${filter === id}" data-act="filter" data-f="${id}">${esc(id === 'other' ? 'Other' : itemName(id))}</button>`).join('')}
      </div>` : '';

    const body = es.length ? Object.keys(days).map(d => `
      <section class="day rv" style="--i:${i++}">
        <div class="day-head"><span>${relDay(d)}</span><span class="num">${inr(sum(days[d], e => e.amount))}</span></div>
        <div class="list">${days[d].map(e => `<button class="entry" data-act="edit" data-id="${e.id}">
          <span class="txt"><b>${esc(itemName(e.itemId))}</b>${e.note ? `<small>${esc(e.note)}</small>` : ''}</span>
          <span class="amt">${inr(e.amount)}</span></button>`).join('')}</div>
      </section>`).join('')
      : `<div class="list rv"><div class="empty-state"><strong>Nothing logged yet</strong>Spends you add in ${mName(viewMonth)} show up here. Tap one to edit it.<br><button class="primary" data-act="add">Add a spend</button></div></div>`;

    return `
      <header class="top rv"><div><h1>Activity</h1><p>${monthLabel(viewMonth)}</p></div>${stepper()}</header>
      ${es.length ? `<p class="summary-line rv"><b>${inr(shownTotal)}</b> across ${plural(es.length, 'spend')}${filter !== 'all' ? ` on ${esc(filter === 'other' ? 'Other' : itemName(filter))}` : ''}. Tap one to edit.</p>` : ''}
      ${chips}${body}`;
  }

  /* ================= HOUSE ================= */
  function houseTop() {
    const h = house(), g = S.goal;
    let status, cls;
    if (h.remaining === 0) { status = 'You have the full amount. Time to look at houses.'; cls = 'good-t'; }
    else if (!h.reach) { status = 'With no savings each month, this never gets reached.'; cls = 'over-t'; }
    else if (h.slack >= 0) { status = h.slack === 0 ? `Right on time for ${monthShort(g.target)}.` : `${dur(h.slack)} ahead of ${monthShort(g.target)}.`; cls = 'good-t'; }
    else { status = `${dur(-h.slack)} behind ${monthShort(g.target)}. Save ${inr(h.needPerMonth)} a month to catch up.`; cls = 'over-t'; }
    const emiShare = pct(h.emi, incomeFor(thisMonth()));
    return `
      <section class="fund rv" style="--i:1">
        <span class="eyebrow">House fund</span>
        <span class="big">${num(h.fund, 'f-fund', 'big')}</span>
        <span class="sub">of ${big(h.need)} cash needed, ${pct(h.fund, h.need)}% there</span>
        <div class="meter"><i style="--w:${Math.min(pct(h.fund, h.need), 100)}%"></i></div>
        <p class="status ${cls}">${status}</p>
      </section>
      <div class="facts rv" style="--i:2">
        <div class="fact"><span class="k">You get there</span><span class="v">${h.remaining === 0 ? 'Now' : h.reach ? monthShort(h.reach) : 'Never'}</span><span class="d">${h.reach && h.remaining ? `at ${h.basis}` : ''}</span></div>
        <div class="fact"><span class="k">To hit ${monthShort(g.target)}</span><span class="v">${inr(h.needPerMonth)}</span><span class="d">a month from now on</span></div>
        <div class="fact"><span class="k">Down payment</span><span class="v">${big(h.down)}</span><span class="d">${g.downPct}% of ${big(g.price)}</span></div>
        <div class="fact"><span class="k">Stamp duty, registration</span><span class="v">${big(h.fees)}</span><span class="d">${g.feesPct}%, not covered by the loan</span></div>
        <div class="fact"><span class="k">Home loan</span><span class="v">${big(h.loan)}</span><span class="d">${g.rate}% for ${plural(g.years, 'year')}</span></div>
        <div class="fact"><span class="k">EMI</span><span class="v ${emiShare > 40 ? 'over-t' : ''}">${inr(h.emi)}</span><span class="d">${emiShare}% of take-home</span></div>
      </div>`;
  }

  function viewHouse() {
    const g = S.goal;
    const f = (key, label, type, attrs = '', hint = '') => `<label class="field"><span>${label}</span><input type="${type}" data-goal="${key}" value="${esc(g[key])}" ${attrs}>${hint ? `<span class="hint">${hint}</span>` : ''}</label>`;
    const targetForm = `<div class="form-grid">
        ${f('price', 'House price (₹)', 'number', 'inputmode="numeric" min="0" step="100000" id="gPrice"', 'All-in, as quoted')}
        ${f('target', 'Buy by', 'month')}
        ${f('downPct', 'Down payment (%)', 'number', 'inputmode="decimal" min="0" max="100"', 'Banks need at least 10 to 25')}
        ${f('feesPct', 'Stamp duty and registration (%)', 'number', 'inputmode="decimal" min="0" max="20" step="0.5"', 'About 6 to 7 in Karnataka')}
        ${f('rate', 'Loan rate (% a year)', 'number', 'inputmode="decimal" min="0" max="20" step="0.05"')}
        ${f('years', 'Loan tenure (years)', 'number', 'inputmode="numeric" min="1" max="30"')}
        <label class="field"><span>Already saved for it (₹)</span><input type="number" inputmode="numeric" min="0" data-fundstart value="${S.fund.start}"></label>
      </div>`;

    // Savings by month
    const firsts = [S.created, ...S.entries.map(e => e.date.slice(0, 7)), ...S.fund.moves.map(m => m.month)].sort();
    const start = Math.max(mIdx(firsts[0]), mIdx(thisMonth()) - 11);
    const months = [];
    for (let k = mIdx(thisMonth()); k >= start; k--) months.push(mKey(k));
    const rows = months.map(m => {
      const st = stats(m), isNow = m === thisMonth();
      const saved = isNow ? st.onTrack : st.income - st.spent;
      return { m, st, isNow, saved, moved: sum(S.fund.moves.filter(x => x.month === m), x => x.amount) };
    });
    const maxSaved = Math.max(1, ...rows.map(r => Math.abs(r.saved)));
    const monthsHtml = `<div class="list months">${rows.map((r, i) => `
      <div class="mwrap">
        <button class="mrow" data-act="toggle-m" aria-expanded="false">
          <span>${mName(r.m).slice(0, 3)}${r.m.slice(0, 4) !== thisMonth().slice(0, 4) ? ` ${r.m.slice(2, 4)}` : ''}</span>
          <span class="bar ${r.saved < 0 ? 'is-over' : ''}" style="--i:${i}"><i style="--w:${Math.abs(r.saved) / maxSaved * 100}%"></i></span>
          <span class="num ${r.saved < 0 ? 'over-t' : ''}">${inr(r.saved)}<small>${r.isNow ? 'on track' : `${pct(r.saved, r.st.income)}% saved`}</small></span>
        </button>
        <div class="mdetail"><div><ul>
          <li>Take-home<b>${inr(r.st.income)}</b></li>
          <li>Needs spent<b>${inr(r.st.groups.needs)}</b></li>
          <li>Wants spent<b>${inr(r.st.groups.wants)}</b></li>
          ${r.st.other ? `<li>Unplanned<b>${inr(r.st.other)}</b></li>` : ''}
          <li>Moved to the fund<b>${inr(r.moved)}</b></li>
        </ul></div></div>
      </div>`).join('')}</div>`;

    const moves = [...S.fund.moves].sort((a, b) => b.month.localeCompare(a.month) || b.date.localeCompare(a.date));
    const depHtml = `<div class="list">
        <div class="dep">
          <label class="field"><span>Saved in</span><input type="month" id="depMonth" value="${thisMonth()}"></label>
          <label class="field"><span>Amount (₹)</span><input type="number" inputmode="numeric" min="1" id="depAmt" placeholder="0"></label>
          <button class="primary" data-act="deposit">Add</button>
        </div>
        ${moves.map(m => `<div class="dep">
          <label class="field"><span>Saved in</span><input type="month" value="${m.month}" data-move="${m.id}" data-k="month"></label>
          <label class="field"><span>Amount (₹)</span><input type="number" inputmode="numeric" min="0" value="${m.amount}" data-move="${m.id}" data-k="amount"></label>
          <button class="x" data-act="del-move" data-id="${m.id}">Delete</button>
        </div>`).join('')}
      </div>`;

    return `
      <header class="top rv"><div><h1>House</h1><p>Your plan for the down payment</p></div></header>
      ${S.goalSet ? '' : `<div class="banner rv"><strong>These are example numbers</strong><p>Put in a rough price and when you want to buy, and the plan below becomes yours.</p><button class="primary" data-act="set-goal">Set my numbers</button></div>`}
      <div id="houseTop">${houseTop()}</div>
      ${disclose('target', 'Your target', targetForm, 3)}
      <section class="section rv" style="--i:4"><div class="sec-head"><h2>Savings by month</h2><span class="aside">tap a month</span></div>${monthsHtml}</section>
      ${disclose('deposits', `Deposits <span class="muted" id="depTotal" style="font-weight:500;font-size:14px">${inr(sum(S.fund.moves, m => m.amount))}</span>`, depHtml, 5)}`;
  }

  /* ================= PLAN ================= */
  function planTotals() {
    const inc = incomeFor(thisMonth());
    const n = sum(S.items.filter(i => i.group === 'needs'), i => i.planned);
    const w = sum(S.items.filter(i => i.group === 'wants'), i => i.planned);
    const s = inc - n - w, tot = Math.max(inc, n + w, 1);
    return `<div class="split"><i class="n" style="width:${n / tot * 100}%"></i><i class="w" style="width:${w / tot * 100}%"></i>${s > 0 ? `<i class="s" style="width:${s / tot * 100}%"></i>` : ''}</div>
      <div class="stats">
        <div><span class="k"><i class="sw-spent"></i>Needs ${pct(n, inc)}%</span><span class="v">${inr(n)}</span></div>
        <div><span class="k"><i class="sw-plan"></i>Wants ${pct(w, inc)}%</span><span class="v">${inr(w)}</span></div>
        <div><span class="k"><i class="sw-save"></i>Save ${pct(s, inc)}%</span><span class="v ${s < 0 ? 'over-t' : ''}">${inr(s)}</span></div>
      </div>`;
  }

  function viewPlan() {
    const incomes = [...S.incomes].sort((a, b) => a.from.localeCompare(b.from));
    const group = (g, title, i) => {
      const items = S.items.filter(x => x.group === g);
      return `<section class="section rv" style="--i:${i}">
        <div class="sec-head"><h2>${title}</h2><span class="num" data-gtotal="${g}">${inr(sum(items, x => x.planned))}</span></div>
        <div class="list">
          ${items.map(it => `<div class="item">
            <input class="iname" type="text" value="${esc(it.name)}" data-item="${it.id}" data-k="name" aria-label="Name">
            <input class="iamt num" type="number" inputmode="numeric" min="0" value="${it.planned}" data-item="${it.id}" data-k="planned" aria-label="Monthly amount for ${esc(it.name)}">
            <div class="opts">
              <span class="seg" role="group" aria-label="Group">
                <button data-act="set-group" data-item="${it.id}" data-g="needs" aria-pressed="${it.group === 'needs'}">Need</button>
                <button data-act="set-group" data-item="${it.id}" data-g="wants" aria-pressed="${it.group === 'wants'}">Want</button>
              </span>
              <span class="seg" role="group" aria-label="Type">
                <button data-act="set-fixed" data-item="${it.id}" data-v="1" aria-pressed="${it.fixed}">Bill</button>
                <button data-act="set-fixed" data-item="${it.id}" data-v="0" aria-pressed="${!it.fixed}">Spending</button>
              </span>
              <button class="x" data-act="del-item" data-id="${it.id}" aria-label="Remove ${esc(it.name)}">Remove</button>
            </div>
          </div>`).join('')}
          <button class="add-line" data-act="add-item" data-group="${g}">+ Add to ${title.toLowerCase()}</button>
        </div>
      </section>`;
    };
    return `
      <header class="top rv"><div><h1>Plan</h1><p>Your monthly budget. Everything here is editable.</p></div></header>
      <section class="pane rv" style="--i:1">
        <h2>Take-home</h2>
        <p>Add a line when your salary changes. Each amount applies from its month on.</p>
        ${incomes.map(r => `<div class="inc">
          <label class="field"><span>From</span><input type="month" value="${r.from}" data-income data-k="from" data-from="${r.from}"></label>
          <label class="field"><span>Monthly (₹)</span><input type="number" inputmode="numeric" min="0" value="${r.amount}" data-income data-k="amount" data-from="${r.from}"></label>
          ${S.incomes.length > 1 ? `<button class="x" data-act="del-income" data-from="${r.from}">Remove</button>` : '<span></span>'}
        </div>`).join('')}
        <button class="link" data-act="add-income">+ Add a salary change</button>
        <div id="planTotals">${planTotals()}</div>
      </section>
      ${group('needs', 'Needs', 2)}
      ${group('wants', 'Wants', 3)}
      <section class="section rv" style="--i:4">
        <div class="sec-head"><h2>Backup</h2></div>
        <div class="pane">
          <p class="muted" style="font-size:14px;margin-bottom:12px">Your data lives only on this phone. Copy a backup now and then and keep it somewhere safe. Paste one below to restore it.</p>
          <div class="backup-actions">
            <button class="secondary" data-act="copy-backup">Copy backup</button>
            <button class="secondary" data-act="restore">Restore</button>
            <button class="secondary danger" data-act="reset">Start over</button>
          </div>
          <textarea id="backupText" placeholder="Paste a backup here, then tap Restore" aria-label="Backup text"></textarea>
        </div>
      </section>`;
  }

  /* ================= side (desktop) ================= */
  function renderSide() {
    const side = $('#side');
    if (!side || getComputedStyle(side).display === 'none') return;
    const h = house(), st = stats(thisMonth());
    const recent = [...S.entries].sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0)).slice(0, 5);
    side.innerHTML = `
      <section><h2>This month</h2><span class="v ${st.onTrack < 0 ? 'over-t' : ''}">${num(st.onTrack, 's-save')}</span><p>on track to save</p>
        <dl><dt>Spent</dt><dd>${inr(st.spent)}</dd><dt>Still planned</dt><dd>${inr(st.left)}</dd>${st.overBy ? `<dt>Over budget</dt><dd class="over-t">${inr(st.overBy)}</dd>` : ''}</dl></section>
      <section><h2>House</h2><span class="v">${num(h.fund, 's-fund', 'big')}</span><p>of ${big(h.need)} needed</p>
        <div class="meter"><i style="--w:${Math.min(pct(h.fund, h.need), 100)}%"></i></div>
        <dl><dt>You get there</dt><dd>${h.remaining === 0 ? 'Now' : h.reach ? monthShort(h.reach) : 'Never'}</dd><dt>Target</dt><dd>${monthShort(S.goal.target)}</dd></dl></section>
      ${recent.length ? `<section><h2>Recent</h2><dl>${recent.map(e => `<dt>${esc(itemName(e.itemId))}</dt><dd>${inr(e.amount)}</dd>`).join('')}</dl></section>` : ''}`;
    runCounters(side);
  }

  /* ================= render ================= */
  const PAGES = { home: viewHome, activity: viewActivity, house: viewHouse, plan: viewPlan };
  function render(enter = false, dir = 0) {
    renderNav();
    document.body.dataset.view = view;
    const main = $('#main');
    main.style.setProperty('--dx', `${dir * 18}px`);
    main.classList.remove('enter');
    main.innerHTML = PAGES[view]();
    if (enter) { void main.offsetWidth; main.classList.add('enter'); }
    runCounters(main);
    renderSide();
  }
  function go(v) {
    if (v === view) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const order = NAV.map(([k]) => k), dir = Math.sign(order.indexOf(v) - order.indexOf(view));
    view = v; window.scrollTo(0, 0); render(true, dir);
  }

  /* ================= sheet ================= */
  const sheet = $('#sheet');
  const sh = { editing: null, item: null, date: todayISO(), amt: '', all: false };

  $('#keypad').innerHTML = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back']
    .map(k => `<button type="button" data-act="key" data-k="${k}" ${k === 'back' ? 'class="back" aria-label="Delete digit"' : ''}>${k === 'back' ? '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6-7 6-7z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12.5 9.5l5 5m0-5l-5 5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' : k}</button>`).join('');

  function chipOrder() {
    const since = daysAgoISO(90), uses = {};
    S.entries.forEach(e => { if (e.date >= since) uses[e.itemId] = (uses[e.itemId] || 0) + 1; });
    return [...S.items].map((it, idx) => ({ it, idx })).sort((a, b) =>
      (a.it.fixed - b.it.fixed) || ((uses[b.it.id] || 0) - (uses[a.it.id] || 0)) || (a.idx - b.idx)).map(x => x.it);
  }
  function renderChips() {
    const chip = (id, name) => `<button type="button" class="chip" role="radio" aria-checked="${sh.item === id}" data-act="pick-item" data-id="${id}">${esc(name)}</button>`;
    const box = $('#fItems');
    const all = [...chipOrder().map(x => chip(x.id, x.name)), chip('other', 'Other')];
    box.innerHTML = `<div class="crow">${all.filter((_, i) => i % 2 === 0).join('')}</div><div class="crow">${all.filter((_, i) => i % 2 === 1).join('')}</div>`;
    const on = box.querySelector('[aria-checked="true"]');
    if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function renderDate() {
    const t = todayISO(), y = daysAgoISO(1);
    $$('[data-act="pick-date"]').forEach(b => b.setAttribute('aria-checked', String((b.dataset.d === '0' ? t : y) === sh.date)));
    const other = sh.date !== t && sh.date !== y;
    const dc = $('.date-chip');
    dc.classList.toggle('on', other);
    $('#fDateLabel').textContent = other ? shortDate(sh.date) : 'Other day';
    $('#fDate').value = sh.date;
    $('#fDate').max = t;
  }
  function fmtAmt(s) {
    if (!s) return '0';
    const [a, d] = s.split('.');
    return (a ? Number(a).toLocaleString('en-IN') : '0') + (d !== undefined ? '.' + d : '');
  }
  function renderAmt(bump) {
    const el = $('#fAmount');
    el.textContent = fmtAmt(sh.amt);
    el.classList.toggle('empty', !sh.amt);
    if (bump) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
    const n = toNum(sh.amt);
    const ok = n > 0 && !!sh.item;
    $('#fSave').disabled = !ok;
    $('#fSave').textContent = n > 0 ? `${sh.editing ? 'Save' : 'Add'} ${inr(n)}${sh.item ? ` to ${itemName(sh.item === 'other' ? '' : sh.item)}` : ''}` : (sh.editing ? 'Save' : 'Enter an amount');
  }
  function pressKey(k) {
    let a = sh.amt;
    if (k === 'back') a = a.slice(0, -1);
    else if (k === '.') { if (!a.includes('.')) a = (a || '0') + '.'; }
    else if (/^\d$/.test(k)) {
      if (a.includes('.')) { if (a.split('.')[1].length < 2) a += k; }
      else if (a === '0') a = k;
      else if (a.length < 8) a += k;
    }
    if (a !== sh.amt) { sh.amt = a; haptic(); renderAmt(true); }
  }

  function openSheet(itemId, entry) {
    sh.editing = entry ? entry.id : null;
    sh.all = false;
    sh.item = entry ? (itemOf(entry.itemId) ? entry.itemId : 'other') : (itemId || chipOrder()[0]?.id || 'other');
    sh.date = entry ? entry.date : (viewMonth === thisMonth() ? todayISO() : `${viewMonth}-01`);
    sh.amt = entry ? String(+entry.amount.toFixed(2)) : '';
    $('#fNote').value = entry ? entry.note || '' : '';
    $('#sheetTitle').textContent = entry ? 'Edit spend' : 'Add spend';
    $('#fDelete').hidden = !entry;
    renderChips(); renderDate(); renderAmt(false);
    sheet.style.setProperty('--drag', '0px');
    sheet.classList.add('open');
    $('#fItems').scrollLeft = 0;
    clearTimeout(toastTimer); $('#toast').classList.remove('show'); undoFn = null;
    sheet.setAttribute('aria-hidden', 'false');
    history.pushState({ sheet: 1 }, '');
  }
  function closeSheet(fromPop) {
    if (!sheet.classList.contains('open')) return;
    sheet.classList.remove('open');
    sheet.setAttribute('aria-hidden', 'true');
    if (document.activeElement) document.activeElement.blur();
    if (!fromPop && history.state && history.state.sheet) history.back();
  }
  window.addEventListener('popstate', () => closeSheet(true));

  $('#sheetForm').addEventListener('submit', e => {
    e.preventDefault();
    const amount = toNum(sh.amt);
    if (amount <= 0 || !sh.item) return;
    const itemId = sh.item, note = $('#fNote').value.trim(), date = sh.date;
    const existing = sh.editing && S.entries.find(x => x.id === sh.editing);
    const before = JSON.stringify(S);
    if (existing) Object.assign(existing, { itemId, amount, note, date });
    else S.entries.push({ id: uid(), itemId, amount, note, date, at: Date.now() });
    save();
    haptic('MEDIUM');
    closeSheet();
    viewMonth = date.slice(0, 7);
    render();
    toast(existing ? 'Spend updated' : `${inr(amount)} added to ${itemName(itemId)}`, () => { S = JSON.parse(before); save(); render(); });
  });

  // Swipe the sheet down to close it
  (() => {
    const grab = $('#sheetGrab');
    let y0 = null, dy = 0;
    grab.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      y0 = e.clientY; dy = 0; sheet.classList.add('dragging'); grab.setPointerCapture(e.pointerId);
    });
    grab.addEventListener('pointermove', e => {
      if (y0 === null) return;
      dy = Math.max(0, e.clientY - y0);
      sheet.style.setProperty('--drag', dy + 'px');
    });
    const end = () => {
      if (y0 === null) return;
      y0 = null; sheet.classList.remove('dragging');
      if (dy > 90) closeSheet(); else sheet.style.setProperty('--drag', '0px');
    };
    grab.addEventListener('pointerup', end);
    grab.addEventListener('pointercancel', end);
  })();

  $('#fDate').addEventListener('change', e => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) { sh.date = e.target.value; renderDate(); } });

  /* ================= toast ================= */
  let toastTimer, undoFn = null;
  function toast(msg, undo) {
    const t = $('#toast');
    undoFn = undo || null;
    t.innerHTML = `<span>${esc(msg)}</span>` + (undo ? '<button data-act="undo">Undo</button>' : '');
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.classList.remove('show'); undoFn = null; }, undo ? 5000 : 2400);
  }
  function withUndo(msg, change) {
    const before = JSON.stringify(S);
    change(); save(); render();
    toast(msg, () => { S = JSON.parse(before); save(); render(); });
  }

  /* ================= actions ================= */
  const refreshHouse = () => { const el = $('#houseTop'); if (el) { el.classList.add('static'); el.innerHTML = houseTop(); runCounters(el); } renderSide(); };
  const refreshPlan = () => {
    const el = $('#planTotals'); if (el) { el.classList.add('static'); el.innerHTML = planTotals(); }
    ['needs', 'wants'].forEach(g => { const t = document.querySelector(`[data-gtotal="${g}"]`); if (t) t.textContent = inr(sum(S.items.filter(i => i.group === g), i => i.planned)); });
    renderSide();
  };

  const actions = {
    nav: t => go(t.dataset.view),
    prev: () => { viewMonth = addMonths(viewMonth, -1); haptic(); render(true, -1); },
    next: () => { if (viewMonth < thisMonth()) { viewMonth = addMonths(viewMonth, 1); haptic(); render(true, 1); } },
    add: t => openSheet(t.dataset.item),
    edit: t => { const e = S.entries.find(x => x.id === t.dataset.id); if (e) openSheet(null, e); },
    'sheet-close': () => closeSheet(),
    'sheet-delete': () => {
      const id = sh.editing; closeSheet();
      if (id) { haptic('MEDIUM'); withUndo('Spend deleted', () => { S.entries = S.entries.filter(e => e.id !== id); }); }
    },
    key: t => pressKey(t.dataset.k),
    'pick-item': t => { sh.item = t.dataset.id; haptic(); $$('#fItems .chip').forEach(c => c.setAttribute('aria-checked', String(c.dataset.id === sh.item))); renderAmt(false); },
    'pick-date': t => { sh.date = t.dataset.d === '0' ? todayISO() : daysAgoISO(1); haptic(); renderDate(); },
    pay: t => {
      const it = itemOf(t.dataset.item); if (!it) return;
      const amount = Math.max(it.planned - (stats(viewMonth).by[it.id] || 0), 0); if (!amount) return;
      const date = viewMonth === thisMonth() ? todayISO() : `${viewMonth}-01`;
      haptic('MEDIUM'); justPaid = it.id;
      withUndo(`${it.name} paid, ${inr(amount)}`, () => S.entries.push({ id: uid(), itemId: it.id, amount, note: '', date, at: Date.now() }));
    },
    unpay: t => {
      const it = itemOf(t.dataset.item); if (!it) return;
      haptic();
      withUndo(`${it.name} marked unpaid`, () => { S.entries = S.entries.filter(e => !(e.itemId === it.id && e.date.slice(0, 7) === viewMonth)); });
    },
    filter: t => { filter = t.dataset.f; render(); },
    move: () => {
      const amount = toNum($('#moveAmt').value); if (amount <= 0) { $('#moveAmt').focus(); return; }
      haptic('MEDIUM');
      withUndo(`${inr(amount)} moved to the house fund`, () => S.fund.moves.push({ id: uid(), amount, month: viewMonth, date: todayISO() }));
    },
    deposit: () => {
      const amount = toNum($('#depAmt').value), month = $('#depMonth').value;
      if (amount <= 0) { $('#depAmt').focus(); return; }
      if (!/^\d{4}-\d{2}$/.test(month)) { $('#depMonth').focus(); return; }
      haptic('MEDIUM');
      withUndo(`${inr(amount)} added to the house fund`, () => S.fund.moves.push({ id: uid(), amount, month, date: todayISO() }));
    },
    'del-move': t => withUndo('Deposit deleted', () => { S.fund.moves = S.fund.moves.filter(m => m.id !== t.dataset.id); }),
    toggle: t => {
      const k = t.dataset.key; open[k] = !open[k];
      const sec = t.closest('.disclose'); sec.classList.toggle('open', open[k]); t.setAttribute('aria-expanded', open[k]);
    },
    'toggle-m': t => { const w = t.closest('.mwrap'); const o = w.classList.toggle('open'); t.setAttribute('aria-expanded', o); },
    'set-goal': () => {
      open.target = true;
      const sec = $('.disclose[data-key="target"]'); if (sec) sec.classList.add('open');
      const p = $('#gPrice'); if (p) { p.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => p.focus(), 350); }
    },
    'set-group': t => { const it = itemOf(t.dataset.item); if (!it || it.group === t.dataset.g) return; it.group = t.dataset.g; save(); haptic(); render(); },
    'set-fixed': t => { const it = itemOf(t.dataset.item); const v = t.dataset.v === '1'; if (!it || it.fixed === v) return; it.fixed = v; save(); haptic(); render(); },
    'add-item': t => {
      const it = { id: uid(), name: 'New line', group: t.dataset.group, planned: 0, fixed: false };
      S.items.push(it); save(); render();
      const el = $(`[data-item="${it.id}"][data-k="name"]`); if (el) { el.focus(); el.select(); }
    },
    'del-item': t => {
      const it = itemOf(t.dataset.id); if (!it) return;
      withUndo(`${it.name} removed`, () => { S.items = S.items.filter(i => i.id !== it.id); });
    },
    'add-income': () => {
      let from = addMonths(thisMonth(), 1);
      while (S.incomes.some(r => r.from === from)) from = addMonths(from, 1);
      S.incomes.push({ from, amount: incomeFor(from) }); save(); render();
      const el = $(`[data-income][data-k="amount"][data-from="${from}"]`); if (el) { el.focus(); el.select(); }
    },
    'del-income': t => withUndo('Salary line removed', () => { S.incomes = S.incomes.filter(r => r.from !== t.dataset.from); }),
    'copy-backup': async () => {
      const text = JSON.stringify(S);
      try { await navigator.clipboard.writeText(text); toast('Backup copied. Paste it somewhere safe.'); }
      catch (e) { const ta = $('#backupText'); ta.value = text; ta.select(); try { document.execCommand('copy'); toast('Backup copied'); } catch (_) { toast('Select the text and copy it'); } }
    },
    restore: () => {
      const raw = $('#backupText').value.trim();
      if (!raw) { toast('Paste a backup into the box first'); $('#backupText').focus(); return; }
      let s; try { s = JSON.parse(raw); } catch (e) { toast('That is not a Nest backup'); return; }
      if (!valid(s)) { toast('That is not a Nest backup'); return; }
      if (typeof s.goalSet !== 'boolean') s.goalSet = s.goal.price !== DEFAULT_PRICE;
      withUndo('Backup restored', () => { S = s; });
    },
    reset: t => {
      if (t.dataset.armed !== '1') { t.dataset.armed = '1'; t.textContent = 'Tap again to erase all'; setTimeout(() => { t.dataset.armed = ''; t.textContent = 'Start over'; }, 4000); return; }
      withUndo('Started over', () => { S = defaults(); });
    },
    undo: () => { if (undoFn) { const f = undoFn; undoFn = null; f(); $('#toast').classList.remove('show'); haptic(); } },
  };

  document.addEventListener('click', e => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    if (t.tagName !== 'LABEL') e.preventDefault();
    const fn = actions[t.dataset.act];
    if (fn) fn(t, e);
  });

  // Editable fields save as you type and refresh only the numbers, so focus is never lost.
  document.addEventListener('input', e => {
    const el = e.target, d = el.dataset;
    if (d.goal) {
      if (d.goal === 'target') { if (!/^\d{4}-\d{2}$/.test(el.value)) return; S.goal.target = el.value; }
      else S.goal[d.goal] = Math.max(toNum(el.value), 0);
      S.goalSet = true; save(); refreshHouse();
      const b = $('.banner'); if (b) b.remove();
    } else if ('fundstart' in d) {
      S.fund.start = Math.max(toNum(el.value), 0); save(); refreshHouse();
    } else if ('income' in d) {
      const row = S.incomes.find(r => r.from === d.from); if (!row) return;
      if (d.k === 'amount') row.amount = Math.max(toNum(el.value), 0);
      else {
        if (!/^\d{4}-\d{2}$/.test(el.value) || S.incomes.some(r => r !== row && r.from === el.value)) return;
        row.from = el.value;
        $$('[data-from]', el.closest('.inc')).forEach(x => { x.dataset.from = el.value; });
      }
      save(); refreshPlan();
    } else if (d.move) {
      const m = S.fund.moves.find(x => x.id === d.move); if (!m) return;
      if (d.k === 'amount') m.amount = Math.max(toNum(el.value), 0);
      else if (/^\d{4}-\d{2}$/.test(el.value)) m.month = el.value; else return;
      save(); refreshHouse();
      const t = $('#depTotal'); if (t) t.textContent = inr(sum(S.fund.moves, x => x.amount));
    } else if (d.item && d.k) {
      const it = itemOf(d.item); if (!it) return;
      if (d.k === 'name') it.name = el.value.trim() || 'Untitled';
      else if (d.k === 'planned') it.planned = Math.max(toNum(el.value), 0);
      save(); refreshPlan();
    }
  });

  // Physical keyboard for the amount pad (desktop and tablets)
  document.addEventListener('keydown', e => {
    if (!sheet.classList.contains('open')) return;
    if (e.key === 'Escape') { closeSheet(); return; }
    if (document.activeElement && document.activeElement.id === 'fNote') return;
    if (/^[0-9.]$/.test(e.key)) { e.preventDefault(); pressKey(e.key); }
    else if (e.key === 'Backspace') { e.preventDefault(); pressKey('back'); }
    else if (e.key === 'Enter') { e.preventDefault(); $('#sheetForm').requestSubmit(); }
  });

  /* ================= Android integration ================= */
  function handleLink(url) {
    if (!url || !/add/.test(url)) return;
    view = 'home'; viewMonth = thisMonth(); render(true);
    setTimeout(() => openSheet(), 150);
  }
  if (location.hash === '#add') setTimeout(() => handleLink('add'), 300);

  if (Cap && Cap.Plugins && Cap.Plugins.App) {
    const App = Cap.Plugins.App;
    App.addListener('backButton', () => {
      if (sheet.classList.contains('open')) closeSheet();
      else if (view !== 'home') go('home');
      else App.exitApp();
    });
    App.addListener('appUrlOpen', e => handleLink(e && e.url));
    App.getLaunchUrl().then(r => handleLink(r && r.url)).catch(() => {});
    App.addListener('resume', () => { if (!sheet.classList.contains('open')) render(); });
  }

  let wide = matchMedia('(min-width: 960px)').matches;
  window.addEventListener('resize', () => { const w = matchMedia('(min-width: 960px)').matches; if (w !== wide) { wide = w; renderSide(); } });

  render(true);
})();
