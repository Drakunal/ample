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
  const KINDS = {
    house: { label: 'House', loan: true, downPct: 20, feesPct: 7, feesLabel: 'Stamp duty and registration', price: 7500000, rate: 8.5, years: 20, months: 36 },
    car: { label: 'Car', loan: true, downPct: 20, feesPct: 10, feesLabel: 'Registration and insurance', price: 1000000, rate: 9, years: 5, months: 18 },
    trip: { label: 'Trip', price: 150000, months: 8 },
    emergency: { label: 'Emergency fund', price: 500000, months: 12 },
    gadget: { label: 'Gadget', price: 100000, months: 6 },
    education: { label: 'Education', price: 1500000, months: 36 },
    wedding: { label: 'Wedding', price: 1500000, months: 24 },
    other: { label: 'Something else', price: 200000, months: 12 },
  };
  const kindLabel = k => (KINDS[k] || KINDS.other).label;
  const newGoal = (kind, name, price, by) => {
    const k = KINDS[kind] || KINDS.other;
    return {
      id: uid(), name: name || k.label, kind, price, by, start: 0, moves: [], monthly: 0,
      loan: !!k.loan, downPct: k.downPct ?? 20, feesPct: k.feesPct ?? 0,
      feesLabel: k.feesLabel || 'One-time extra costs', rate: k.rate ?? 9, years: k.years ?? 5,
    };
  };
  const defaults = () => {
    const it = (name, group, planned, fixed) => ({ id: uid(), name, group, planned, fixed });
    return {
      version: 2,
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
      goals: [],
    };
  };
  const base = s => s && Array.isArray(s.items) && Array.isArray(s.entries) && Array.isArray(s.incomes);
  const valid = s => base(s) && ((s.version === 1 && s.fund && Array.isArray(s.fund.moves) && s.goal) || (s.version === 2 && Array.isArray(s.goals)));
  // Version 1 had a single house fund. It becomes a House goal if it was ever used.
  function migrate(s) {
    if (s.version === 1) {
      const g = s.goal, f = s.fund;
      const used = s.goalSet === true || f.start > 0 || f.moves.length > 0 || g.price !== DEFAULT_PRICE;
      s.goals = [];
      if (used) s.goals.push(Object.assign(newGoal('house', 'House', g.price, g.target), {
        start: f.start || 0, moves: f.moves || [], downPct: g.downPct, feesPct: g.feesPct, rate: g.rate, years: g.years,
      }));
      delete s.goal; delete s.fund; delete s.goalSet;
      s.version = 2;
    }
    return s;
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const s = JSON.parse(raw);
        if (valid(s)) {
          if (s.version === 1) { try { localStorage.setItem(KEY + '.pre-goals', raw); } catch (e) { /* best effort */ } }
          return migrate(s);
        }
      }
    } catch (e) { /* fall back to defaults */ }
    return defaults();
  }

  // On the phone, every save is also mirrored to a file that the twice-daily backup copies.
  const native = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const NB = native ? (Cap.registerPlugin ? Cap.registerPlugin('NestBackup') : Cap.Plugins && Cap.Plugins.NestBackup) : null;
  let mirrorT;
  const mirror = () => {
    if (!NB) return;
    clearTimeout(mirrorT);
    mirrorT = setTimeout(() => { try { NB.saveState({ json: JSON.stringify(S) }).catch(() => {}); } catch (e) { /* ignore */ } }, 700);
  };
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Could not save on this device'); }
    mirror();
  }

  let S = load();
  save();
  let view = 'home';
  let viewMonth = thisMonth();
  let filter = 'all';
  const open = {};
  let goalId = null;      // null: all goals, 'new': create form, else a goal id
  let newKind = 'house';
  let moveGoal = null;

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

  const goalOf = id => S.goals.find(g => g.id === id);
  function goalMath(g) {
    const fees = g.price * g.feesPct / 100;
    const down = g.loan ? g.price * g.downPct / 100 : g.price;
    const need = down + fees;
    const movedTotal = sum(g.moves, m => m.amount);
    const fund = g.start + movedTotal;
    const remaining = Math.max(need - fund, 0);
    let rate, basis;
    if (g.monthly > 0) { rate = g.monthly; basis = `the ${inr(rate)} a month you set`; }
    else if (g.moves.length) {
      const ms = g.moves.map(m => m.month).sort();
      rate = movedTotal / (mIdx(ms[ms.length - 1]) - mIdx(ms[0]) + 1);
      basis = `your average of ${inr(rate)} a month`;
    } else {
      const n = Math.max(S.goals.length, 1);
      rate = (incomeFor(thisMonth()) - plannedTotal()) / n;
      basis = n > 1 ? `an equal share of your savings, ${inr(rate)} a month` : `your planned ${inr(rate)} a month`;
    }
    const monthsToGo = remaining === 0 ? 0 : rate > 0 ? Math.ceil(remaining / rate) : Infinity;
    const reach = Number.isFinite(monthsToGo) ? addMonths(thisMonth(), monthsToGo) : null;
    const monthsLeft = Math.max(mIdx(g.by) - mIdx(thisMonth()), 0);
    const needPerMonth = remaining / Math.max(monthsLeft, 1);
    const slack = Number.isFinite(monthsToGo) ? monthsLeft - monthsToGo : -Infinity;
    const P = g.loan ? Math.max(g.price - down, 0) : 0, r = g.rate / 1200, n = Math.round(g.years * 12);
    const emi = g.loan && n > 0 ? (r > 0 ? P * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1) : P / n) : 0;
    return { down, fees, need, fund, movedTotal, remaining, rate, basis, monthsToGo, reach, monthsLeft, needPerMonth, slack, loan: P, emi };
  }
  const allMoves = () => S.goals.flatMap(g => g.moves);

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
  const NAV = [['home', 'Home'], ['activity', 'Activity'], ['goals', 'Goals'], ['plan', 'Plan']];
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

    // Goal nudge: last week of the month, or any past month
    const moved = sum(allMoves().filter(m => m.month === viewMonth), m => m.amount);
    const suggest = Math.max(st.onTrack - moved, 0);
    let fundBit = '';
    if ((!isNow || dLeft <= 7) && suggest > 0) {
      if (!S.goals.length) {
        fundBit = `<section class="nudge rv" style="--i:${i++}">
          <h2>Put ${mName(viewMonth)}'s savings toward something</h2>
          <p>You saved about ${inr(suggest)}. Add a goal, like a house, a car or a trip, and track it here.</p>
          <button class="primary" data-act="new-goal">Add a goal</button>
        </section>`;
      } else {
        if (!goalOf(moveGoal)) moveGoal = S.goals[0].id;
        const pick = S.goals.length > 1 ? `<div class="chips" style="margin-bottom:12px" role="radiogroup" aria-label="Goal">${S.goals.map(g => `<button class="chip" role="radio" aria-checked="${g.id === moveGoal}" data-act="pick-goal" data-gid="${g.id}">${esc(g.name)}</button>`).join('')}</div>` : '';
        fundBit = `<section class="nudge rv" style="--i:${i++}">
          <h2>${moved ? 'Move the rest to a goal' : `Move ${mName(viewMonth)}'s savings to ${S.goals.length > 1 ? 'a goal' : esc(S.goals[0].name)}`}</h2>
          <p>${isNow ? 'The month is nearly done.' : 'This month is closed.'} On your numbers you saved about ${inr(suggest)}${moved ? ' more' : ''}.</p>
          ${pick}
          <div class="inline"><input id="moveAmt" type="number" inputmode="numeric" min="1" value="${Math.round(suggest)}" aria-label="Amount to move"><button class="primary" data-act="move">Move</button></div>
        </section>`;
      }
    } else if (moved > 0) {
      fundBit = `<p class="moved-line rv" style="--i:${i++}"><b>${inr(moved)}</b> moved to your goals from ${mName(viewMonth)}</p>`;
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

  /* ================= GOALS ================= */
  function goalStatus(g, m) {
    if (m.remaining === 0) return ['You have the full amount.', 'good-t'];
    if (!m.reach) return ['With nothing going in each month, this never gets reached.', 'over-t'];
    if (m.slack >= 0) return [m.slack === 0 ? `Right on time for ${monthShort(g.by)}.` : `${dur(m.slack)} ahead of ${monthShort(g.by)}.`, 'good-t'];
    return [`${dur(-m.slack)} behind ${monthShort(g.by)}. Save ${inr(m.needPerMonth)} a month to catch up.`, 'over-t'];
  }

  function goalTop(g) {
    const m = goalMath(g), [status, cls] = goalStatus(g, m);
    const emiShare = pct(m.emi, incomeFor(thisMonth()));
    const facts = [
      ['You get there', m.remaining === 0 ? 'Now' : m.reach ? monthShort(m.reach) : 'Never', m.reach && m.remaining ? `at ${m.basis}` : ''],
      [`To hit ${monthShort(g.by)}`, inr(m.needPerMonth), 'a month from now on'],
    ];
    if (g.loan) {
      facts.push(['Down payment', big(m.down), `${g.downPct}% of ${big(g.price)}`]);
      if (m.fees) facts.push([esc(g.feesLabel), big(m.fees), `${g.feesPct}%, not covered by the loan`]);
      facts.push(['Loan', big(m.loan), `${g.rate}% for ${plural(g.years, 'year')}`]);
      facts.push(['EMI', `<span class="${emiShare > 40 ? 'over-t' : ''}">${inr(m.emi)}</span>`, `${emiShare}% of take-home`]);
    } else {
      facts.push(['Target', big(g.price), m.fees ? `plus ${big(m.fees)} for ${esc(g.feesLabel.toLowerCase())}` : 'paid in full, no loan']);
      facts.push(['Saved so far', big(m.fund), `${pct(m.fund, m.need)}% of the way`]);
    }
    return `
      <section class="fund rv" style="--i:1">
        <span class="eyebrow">Saved for ${esc(g.name)}</span>
        <span class="big">${num(m.fund, 'g-' + g.id, 'big')}</span>
        <span class="sub">of ${big(m.need)}${g.loan ? ' cash needed' : ''}, ${pct(m.fund, m.need)}% there</span>
        <div class="meter"><i style="--w:${Math.min(pct(m.fund, m.need), 100)}%"></i></div>
        <p class="status ${cls}">${status}</p>
      </section>
      <div class="facts rv" style="--i:2">${facts.map(([k, v, d]) => `<div class="fact"><span class="k">${k}</span><span class="v">${v}</span><span class="d">${d}</span></div>`).join('')}</div>`;
  }

  function monthsHtml() {
    const firsts = [S.created, ...S.entries.map(e => e.date.slice(0, 7)), ...allMoves().map(m => m.month)].sort();
    const start = Math.max(mIdx(firsts[0]), mIdx(thisMonth()) - 11);
    const months = [];
    for (let k = mIdx(thisMonth()); k >= start; k--) months.push(mKey(k));
    const rows = months.map(m => {
      const st = stats(m), isNow = m === thisMonth();
      const saved = isNow ? st.onTrack : st.income - st.spent;
      return { m, st, isNow, saved, moved: sum(allMoves().filter(x => x.month === m), x => x.amount) };
    });
    const maxSaved = Math.max(1, ...rows.map(r => Math.abs(r.saved)));
    return `<div class="list months">${rows.map((r, i) => `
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
          <li>Moved to goals<b>${inr(r.moved)}</b></li>
        </ul></div></div>
      </div>`).join('')}</div>`;
  }

  function viewGoals() {
    if (goalId === 'new') return viewNewGoal();
    const g = goalOf(goalId);
    if (g) return viewGoal(g);
    goalId = null;
    const total = sum(S.goals, x => goalMath(x).fund);
    const cards = S.goals.map(x => {
      const m = goalMath(x);
      return `<button class="gcard" data-act="open-goal" data-gid="${x.id}">
        <span class="gname"><b>${esc(x.name)}</b><small>${esc(kindLabel(x.kind))}${m.remaining === 0 ? ', reached' : m.reach ? `, by ${monthShort(m.reach)}` : ''}</small></span>
        <span class="gamt">${big(m.fund)}<small>of ${big(m.need)}</small></span>
        <span class="meter"><i style="--w:${Math.min(pct(m.fund, m.need), 100)}%"></i></span>
      </button>`;
    }).join('');
    const body = S.goals.length
      ? `<div class="list rv" style="--i:1">${cards}<button class="add-line" data-act="new-goal">+ Add a goal</button></div>`
      : `<div class="list rv" style="--i:1"><div class="empty-state"><strong>What are you saving for?</strong>A house, a car, a trip, an emergency fund. Add a goal and Nest shows when you get there.<br><button class="primary" data-act="new-goal">Add a goal</button></div></div>`;
    return `
      <header class="top rv"><div><h1>Goals</h1><p>${S.goals.length ? `${big(total)} saved across ${plural(S.goals.length, 'goal')}` : 'Save toward the things you want'}</p></div></header>
      ${body}
      <section class="section rv" style="--i:2"><div class="sec-head"><h2>Savings by month</h2><span class="aside">tap a month</span></div>${monthsHtml()}</section>`;
  }

  function viewNewGoal() {
    const k = KINDS[newKind];
    return `
      <header class="top rv"><div><button class="link back-link" data-act="goals-home">‹ All goals</button><h1>New goal</h1><p>Pick a type. You can change everything later.</p></div></header>
      <div class="chips rv" style="--i:1" role="radiogroup" aria-label="Type">${Object.entries(KINDS).map(([key, v]) => `<button class="chip" role="radio" aria-checked="${key === newKind}" data-act="pick-kind" data-k="${key}">${v.label}</button>`).join('')}</div>
      <div class="form-grid rv" style="--i:2;margin-top:20px">
        <label class="field"><span>Name</span><input type="text" id="ngName" maxlength="40" value="${esc(k.label)}"></label>
        <label class="field"><span>${k.loan ? 'Total price (₹)' : 'Target amount (₹)'}</span><input type="number" id="ngPrice" inputmode="numeric" min="1" value="${k.price}"></label>
        <label class="field"><span>Reach it by</span><input type="month" id="ngBy" value="${addMonths(thisMonth(), k.months)}"></label>
      </div>
      <p class="muted rv" style="--i:3;font-size:13px;margin:12px 2px 0">${k.loan ? `Starts with a ${k.downPct}% down payment, a loan and ${k.feesPct}% for ${k.feesLabel.toLowerCase()}. All of it can be changed.` : 'Starts without a loan. You can add one, extra costs and a monthly amount later.'}</p>
      <button class="primary rv" style="--i:4;width:100%;margin-top:20px" data-act="create-goal">Create goal</button>`;
  }

  function viewGoal(g) {
    const f = (key, label, type, attrs = '', hint = '') => `<label class="field"><span>${label}</span><input type="${type}" data-g="${key}" data-gid="${g.id}" value="${esc(g[key])}" ${attrs}>${hint ? `<span class="hint">${hint}</span>` : ''}</label>`;
    const form = `<div class="form-grid">
        ${f('name', 'Name', 'text', 'maxlength="40"')}
        <label class="field"><span>Type</span><select data-g="kind" data-gid="${g.id}">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${g.kind === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
        ${f('price', g.loan ? 'Total price (₹)' : 'Target amount (₹)', 'number', 'inputmode="numeric" min="0" step="1000"')}
        ${f('by', 'Reach it by', 'month')}
        <div class="field"><span>Part of it on a loan?</span><span class="seg" role="group" aria-label="Loan"><button data-act="set-loan" data-gid="${g.id}" data-v="1" aria-pressed="${g.loan}">Yes</button><button data-act="set-loan" data-gid="${g.id}" data-v="0" aria-pressed="${!g.loan}">No</button></span></div>
        ${g.loan ? f('downPct', 'Down payment (%)', 'number', 'inputmode="decimal" min="0" max="100"')
          + f('rate', 'Loan rate (% a year)', 'number', 'inputmode="decimal" min="0" max="30" step="0.05"')
          + f('years', 'Loan tenure (years)', 'number', 'inputmode="numeric" min="1" max="30"') : ''}
        ${f('feesPct', 'Extra one-time costs (%)', 'number', 'inputmode="decimal" min="0" max="50" step="0.5"', '0 if there are none')}
        ${f('feesLabel', 'What those costs are', 'text', 'maxlength="40"')}
        ${f('start', 'Already saved for it (₹)', 'number', 'inputmode="numeric" min="0"')}
        ${f('monthly', 'Put in each month (₹)', 'number', 'inputmode="numeric" min="0"', '0 uses your savings automatically')}
      </div>`;
    const moves = [...g.moves].sort((a, b) => b.month.localeCompare(a.month) || b.date.localeCompare(a.date));
    const depHtml = `<div class="list">
        <div class="dep">
          <label class="field"><span>Saved in</span><input type="month" id="depMonth" value="${thisMonth()}"></label>
          <label class="field"><span>Amount (₹)</span><input type="number" inputmode="numeric" min="1" id="depAmt" placeholder="0"></label>
          <button class="primary" data-act="deposit" data-gid="${g.id}">Add</button>
        </div>
        ${moves.map(m => `<div class="dep">
          <label class="field"><span>Saved in</span><input type="month" value="${m.month}" data-move="${m.id}" data-gid="${g.id}" data-k="month"></label>
          <label class="field"><span>Amount (₹)</span><input type="number" inputmode="numeric" min="0" value="${m.amount}" data-move="${m.id}" data-gid="${g.id}" data-k="amount"></label>
          <button class="x" data-act="del-move" data-id="${m.id}" data-gid="${g.id}">Delete</button>
        </div>`).join('')}
      </div>`;
    return `
      <header class="top rv"><div><button class="link back-link" data-act="goals-home">‹ All goals</button><h1 id="goalName">${esc(g.name)}</h1><p>${esc(kindLabel(g.kind))}</p></div></header>
      <div id="goalTop">${goalTop(g)}</div>
      ${disclose('t-' + g.id, 'Customise this goal', form, 3)}
      ${disclose('d-' + g.id, `Deposits <span class="muted" id="depTotal" style="font-weight:500;font-size:14px">${inr(sum(g.moves, m => m.amount))}</span>`, depHtml, 4)}
      <div class="rv" style="--i:5;margin-top:32px"><button class="secondary danger" style="width:100%" data-act="del-goal" data-gid="${g.id}">Delete this goal</button></div>`;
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
          ${native
            ? `<p class="muted" style="font-size:14px;margin-bottom:6px">Nest backs up by itself twice a day, around 3 pm and 3 am, into <b>Documents/Nest</b> on this phone. The last 30 are kept, and they stay even if you uninstall the app.</p>
               <p class="muted" id="backupStatus" style="font-size:14px;margin-bottom:14px">Checking the last backup...</p>`
            : `<p class="muted" style="font-size:14px;margin-bottom:14px">In the phone app, backups happen by themselves twice a day. Here you can copy one or restore from a file.</p>`}
          <div class="backup-actions">
            ${native ? '<button class="primary" data-act="backup-now">Back up now</button>' : ''}
            <button class="secondary" data-act="restore-file">Restore from a file</button>
            <button class="secondary" data-act="copy-backup">Copy backup</button>
            <button class="secondary danger" data-act="reset">Start over</button>
          </div>
          <input type="file" id="restoreFile" accept=".json,application/json,text/plain" hidden>
          <details class="paste-restore"><summary class="muted" style="font-size:13px;margin-top:10px;cursor:pointer">Restore from pasted text</summary>
            <textarea id="backupText" placeholder="Paste a backup here, then tap Restore" aria-label="Backup text" style="margin-top:10px"></textarea>
            <button class="secondary" data-act="restore" style="margin-top:8px">Restore</button>
          </details>
        </div>
      </section>`;
  }

  /* ================= side (desktop) ================= */
  function renderSide() {
    const side = $('#side');
    if (!side || getComputedStyle(side).display === 'none') return;
    const st = stats(thisMonth());
    const recent = [...S.entries].sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0)).slice(0, 5);
    side.innerHTML = `
      <section><h2>This month</h2><span class="v ${st.onTrack < 0 ? 'over-t' : ''}">${num(st.onTrack, 's-save')}</span><p>on track to save</p>
        <dl><dt>Spent</dt><dd>${inr(st.spent)}</dd><dt>Still planned</dt><dd>${inr(st.left)}</dd>${st.overBy ? `<dt>Over budget</dt><dd class="over-t">${inr(st.overBy)}</dd>` : ''}</dl></section>
      ${S.goals.slice(0, 3).map(g => { const m = goalMath(g); return `<section><h2>${esc(g.name)}</h2><span class="v">${num(m.fund, 's-' + g.id, 'big')}</span><p>of ${big(m.need)} needed</p>
        <div class="meter"><i style="--w:${Math.min(pct(m.fund, m.need), 100)}%"></i></div>
        <dl><dt>You get there</dt><dd>${m.remaining === 0 ? 'Now' : m.reach ? monthShort(m.reach) : 'Never'}</dd><dt>Target</dt><dd>${monthShort(g.by)}</dd></dl></section>`; }).join('')}
      ${recent.length ? `<section><h2>Recent</h2><dl>${recent.map(e => `<dt>${esc(itemName(e.itemId))}</dt><dd>${inr(e.amount)}</dd>`).join('')}</dl></section>` : ''}`;
    runCounters(side);
  }

  /* ================= render ================= */
  const PAGES = { home: viewHome, activity: viewActivity, goals: viewGoals, plan: viewPlan };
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
    if (view === 'plan') loadBackupStatus();
  }
  function go(v) {
    if (v === view) {
      if (v === 'goals' && goalId) { goalId = null; window.scrollTo(0, 0); render(true, -1); return; }
      window.scrollTo({ top: 0, behavior: 'smooth' }); return;
    }
    if (v === 'goals') goalId = null;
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
  const refreshGoal = g => { const el = $('#goalTop'); if (el && g) { el.classList.add('static'); el.innerHTML = goalTop(g); runCounters(el); } renderSide(); };
  function loadBackupStatus() {
    const el = $('#backupStatus');
    if (!el || !NB) return;
    NB.status().then(r => {
      if (!el.isConnected) return;
      el.innerHTML = r && r.last ? `Last backup: <b>${esc(relDay(isoOf(new Date(r.last))))}, ${new Date(r.last).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</b>` : 'No backup yet. The first one runs at the next 3 pm or 3 am, or tap Back up now.';
    }).catch(() => { el.textContent = 'Could not read the backup status.'; });
  }
  function restoreFrom(raw) {
    let s; try { s = JSON.parse(raw); } catch (e) { toast('That is not a Nest backup'); return; }
    if (!valid(s)) { toast('That is not a Nest backup'); return; }
    withUndo('Backup restored', () => { S = migrate(s); goalId = null; });
  }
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
      const g = goalOf(moveGoal) || S.goals[0]; if (!g) return;
      haptic('MEDIUM');
      withUndo(`${inr(amount)} moved to ${g.name}`, () => g.moves.push({ id: uid(), amount, month: viewMonth, date: todayISO() }));
    },
    'pick-goal': t => { moveGoal = t.dataset.gid; haptic(); $$('[data-act="pick-goal"]').forEach(c => c.setAttribute('aria-checked', String(c.dataset.gid === moveGoal))); },
    deposit: t => {
      const g = goalOf(t.dataset.gid); if (!g) return;
      const amount = toNum($('#depAmt').value), month = $('#depMonth').value;
      if (amount <= 0) { $('#depAmt').focus(); return; }
      if (!/^\d{4}-\d{2}$/.test(month)) { $('#depMonth').focus(); return; }
      haptic('MEDIUM');
      withUndo(`${inr(amount)} added to ${g.name}`, () => g.moves.push({ id: uid(), amount, month, date: todayISO() }));
    },
    'del-move': t => { const g = goalOf(t.dataset.gid); if (g) withUndo('Deposit deleted', () => { g.moves = g.moves.filter(m => m.id !== t.dataset.id); }); },
    'open-goal': t => { goalId = t.dataset.gid; haptic(); window.scrollTo(0, 0); render(true, 1); },
    'goals-home': () => { goalId = null; window.scrollTo(0, 0); render(true, -1); },
    'new-goal': () => { newKind = S.goals.some(g => g.kind === 'house') ? 'car' : 'house'; goalId = 'new'; if (view !== 'goals') view = 'goals'; window.scrollTo(0, 0); render(true, 1); },
    'pick-kind': t => { newKind = t.dataset.k; haptic(); const keep = window.scrollY; render(); window.scrollTo(0, keep); },
    'create-goal': () => {
      const name = $('#ngName').value.trim() || kindLabel(newKind), price = toNum($('#ngPrice').value), by = $('#ngBy').value;
      if (price <= 0) { $('#ngPrice').focus(); return; }
      if (!/^\d{4}-\d{2}$/.test(by)) { $('#ngBy').focus(); return; }
      const g = newGoal(newKind, name, price, by);
      S.goals.push(g); save(); haptic('MEDIUM');
      goalId = g.id; window.scrollTo(0, 0); render(true, 1);
      toast(`${name} added`);
    },
    'set-loan': t => { const g = goalOf(t.dataset.gid); const v = t.dataset.v === '1'; if (!g || g.loan === v) return; g.loan = v; save(); haptic(); render(); },
    'del-goal': t => {
      const g = goalOf(t.dataset.gid); if (!g) return;
      if (t.dataset.armed !== '1') { t.dataset.armed = '1'; t.textContent = `Tap again to delete ${g.name}`; setTimeout(() => { if (t.isConnected) { t.dataset.armed = ''; t.textContent = 'Delete this goal'; } }, 4000); return; }
      goalId = null;
      withUndo(`${g.name} deleted`, () => { S.goals = S.goals.filter(x => x.id !== g.id); });
    },
    'backup-now': async t => {
      if (!NB) return;
      t.disabled = true; t.textContent = 'Backing up...';
      try { const r = await NB.backupNow({ json: JSON.stringify(S) }); haptic('MEDIUM'); toast(`Saved to Documents/Nest`); loadBackupStatus(); }
      catch (e) { toast('Backup failed. Try again.'); }
      t.disabled = false; t.textContent = 'Back up now';
    },
    'restore-file': () => { const i = $('#restoreFile'); if (i) { i.value = ''; i.click(); } },
    toggle: t => {
      const k = t.dataset.key; open[k] = !open[k];
      const sec = t.closest('.disclose'); sec.classList.toggle('open', open[k]); t.setAttribute('aria-expanded', open[k]);
    },
    'toggle-m': t => { const w = t.closest('.mwrap'); const o = w.classList.toggle('open'); t.setAttribute('aria-expanded', o); },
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
      restoreFrom(raw);
    },
    reset: t => {
      if (t.dataset.armed !== '1') { t.dataset.armed = '1'; t.textContent = 'Tap again to erase all'; setTimeout(() => { t.dataset.armed = ''; t.textContent = 'Start over'; }, 4000); return; }
      withUndo('Started over', () => { S = defaults(); goalId = null; });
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
    if (d.g && d.gid) {
      const g = goalOf(d.gid); if (!g) return;
      const k = d.g;
      if (k === 'name' || k === 'feesLabel') { g[k] = el.value.trim() || (k === 'name' ? kindLabel(g.kind) : 'One-time extra costs'); if (k === 'name') { const h = $('#goalName'); if (h) h.textContent = g.name; } }
      else if (k === 'kind') { if (KINDS[el.value]) g.kind = el.value; }
      else if (k === 'by') { if (!/^\d{4}-\d{2}$/.test(el.value)) return; g.by = el.value; }
      else g[k] = Math.max(toNum(el.value), 0);
      save(); refreshGoal(g);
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
      const g = goalOf(d.gid); const m = g && g.moves.find(x => x.id === d.move); if (!m) return;
      if (d.k === 'amount') m.amount = Math.max(toNum(el.value), 0);
      else if (/^\d{4}-\d{2}$/.test(el.value)) m.month = el.value; else return;
      save(); refreshGoal(g);
      const t = $('#depTotal'); if (t) t.textContent = inr(sum(g.moves, x => x.amount));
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
      else if (view === 'goals' && goalId) { goalId = null; render(true, -1); }
      else if (view !== 'home') go('home');
      else App.exitApp();
    });
    App.addListener('appUrlOpen', e => handleLink(e && e.url));
    App.getLaunchUrl().then(r => handleLink(r && r.url)).catch(() => {});
    App.addListener('resume', () => { if (!sheet.classList.contains('open')) render(); });
  }

  let wide = matchMedia('(min-width: 960px)').matches;
  window.addEventListener('resize', () => { const w = matchMedia('(min-width: 960px)').matches; if (w !== wide) { wide = w; renderSide(); } });

  document.addEventListener('change', e => {
    if (e.target.id !== 'restoreFile' || !e.target.files || !e.target.files[0]) return;
    const r = new FileReader();
    r.onload = () => restoreFrom(String(r.result || ''));
    r.onerror = () => toast('Could not read that file');
    r.readAsText(e.target.files[0]);
  });

  render(true);
  mirror();
})();
