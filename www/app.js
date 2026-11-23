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
  const isMonth = v => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
  const isDay = v => {
    if (typeof v !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v)) return false;
    const [y, m, d] = v.split('-').map(Number);
    return d <= new Date(y, m, 0).getDate();
  };
  const monthShort = k => isMonth(k) ? `${mName(k).slice(0, 3)} ${k.slice(0, 4)}` : 'far off';
  const daysInMonth = k => new Date(+k.slice(0, 4), +k.slice(5), 0).getDate();
  const shortDate = iso => new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  const relDay = iso => iso === todayISO() ? 'Today' : iso === daysAgoISO(1) ? 'Yesterday'
    : new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  const inr = n => { const a = Math.round(Math.abs(n)); return (n < 0 && a > 0 ? '-' : '') + '₹' + a.toLocaleString('en-IN'); };
  // Exact amounts keep paise when there are any, for spends the user typed.
  const inrX = n => { const a = Math.round(Math.abs(n) * 100) / 100; return (n < 0 && a > 0 ? '-' : '') + '₹' + a.toLocaleString('en-IN', { minimumFractionDigits: a % 1 ? 2 : 0, maximumFractionDigits: 2 }); };
  const lakhWords = n => n >= 1e7 ? `${+(n / 1e7).toFixed(2)} crore` : n >= 1e5 ? `${+(n / 1e5).toFixed(2)} lakh` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)} thousand` : '';
  const big = n => { const a = Math.abs(n), sg = n < 0 ? '-' : ''; if (a >= 99995 * 100) return `${sg}₹${+(a / 1e7).toFixed(2)} Cr`; if (a >= 99999.5) return `${sg}₹${+(a / 1e5).toFixed(2)}L`; return inr(n); };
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
  let toastTimer, undoFn = null;   // declared early: save() may toast before the rest of the app is set up
  let lockUntil = 0;               // blocks a second tap from landing on a row that just re-rendered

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

  const numOr = (v, d) => (typeof v === 'number' && Number.isFinite(v)) ? v : d;
  const clampN = (v, lo, hi, d) => Math.min(Math.max(numOr(v, d), lo), hi);
  // Repairs anything missing or out of range so a bad file can never break a screen.
  function normalize(s) {
    s.created = isMonth(s.created) ? s.created : thisMonth();
    s.incomes = s.incomes.filter(r => r && isMonth(r.from)).map(r => ({ from: r.from, amount: clampN(r.amount, 0, 1e10, 0) }));
    if (!s.incomes.length) s.incomes = [{ from: s.created, amount: 0 }];
    s.items = s.items.filter(i => i && typeof i === 'object').map(i => ({
      id: String(i.id || uid()), name: String(i.name || 'Untitled'), group: i.group === 'wants' ? 'wants' : 'needs',
      planned: clampN(i.planned, 0, 1e10, 0), fixed: !!i.fixed }));
    s.entries = s.entries.filter(e => e && isDay(e.date) && numOr(e.amount, 0) > 0).map(e => {
      const o = { id: String(e.id || uid()), itemId: String(e.itemId || 'other'), amount: Math.min(e.amount, 1e10), note: String(e.note || ''), date: e.date, at: numOr(e.at, 0) };
      if (e.via === 'pay') o.via = 'pay';
      return o;
    });
    s.goals = (Array.isArray(s.goals) ? s.goals : []).filter(g => g && typeof g === 'object').map(g => {
      const k = KINDS[g.kind] ? g.kind : 'other', d = newGoal(k, '', 0, addMonths(thisMonth(), 12));
      return {
        id: String(g.id || uid()), name: String(g.name || kindLabel(k)), kind: k,
        price: clampN(g.price, 0, 1e12, 0), by: isMonth(g.by) ? g.by : d.by,
        start: clampN(g.start, 0, 1e12, 0), monthly: clampN(g.monthly, 0, 1e10, 0),
        loan: !!g.loan, downPct: clampN(g.downPct, 0, 100, d.downPct), feesPct: clampN(g.feesPct, 0, 100, d.feesPct),
        feesLabel: String(g.feesLabel || d.feesLabel), rate: clampN(g.rate, 0, 50, d.rate), years: clampN(g.years, 0, 40, d.years),
        moves: (Array.isArray(g.moves) ? g.moves : []).filter(m => m && isMonth(m.month) && numOr(m.amount, -1) >= 0)
          .map(m => ({ id: String(m.id || uid()), amount: Math.min(m.amount, 1e12), month: m.month, date: isDay(m.date) ? m.date : m.month + '-01' })),
      };
    });
    s.savedAt = numOr(s.savedAt, 0);
    s.version = 2;
    return s;
  }

  let fellBack = false;
  function load() {
    let raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { /* storage unavailable */ }
    if (raw) {
      try {
        const s = JSON.parse(raw);
        if (valid(s)) {
          if (s.version === 1) { try { localStorage.setItem(KEY + '.pre-goals', raw); } catch (e) { /* best effort */ } }
          return normalize(migrate(s));
        }
      } catch (e) { /* unreadable */ }
      // Keep the unreadable copy aside instead of silently replacing it.
      try { if (localStorage.getItem(KEY + '.unreadable') !== raw) localStorage.setItem(KEY + '.unreadable', raw); } catch (e) { /* best effort */ }
    }
    fellBack = true;
    return defaults();
  }

  // On the phone, every save is also mirrored to a file that the twice-daily backup copies.
  const native = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const NB = native ? (Cap.registerPlugin ? Cap.registerPlugin('NestBackup') : Cap.Plugins && Cap.Plugins.NestBackup) : null;
  let mirrorT, nativeReady = !NB;   // nothing is pushed to the phone copy until it has been compared on start
  function mirror(opts = {}) {
    if (!NB || !nativeReady) return;
    clearTimeout(mirrorT);
    const send = () => { try { NB.saveState({ json: JSON.stringify(S), force: !!opts.force }).catch(() => {}); } catch (e) { /* ignore */ } };
    if (opts.soft) mirrorT = setTimeout(send, 500); else send();
  }
  function persistLocal() { try { localStorage.setItem(KEY, JSON.stringify(S)); return true; } catch (e) { return false; } }
  function save(opts = {}) {
    S.savedAt = Date.now();
    fellBack = false;
    if (!persistLocal()) toast('Could not save on this device. Free up some space.');
    mirror(opts);
  }

  let S = load();
  const bootFellBack = fellBack;      // decided once at start, before any save can change it
  const bootAt = Date.now();
  if (!fellBack) persistLocal();
  let view = 'home';
  let viewMonth = thisMonth();
  let filter = 'all';
  let searchQ = '';
  let searchAll = false;
  let selectedDow = -1;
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
  const firstMonth = () => [S.created, ...S.entries.map(e => e.date.slice(0, 7))].sort()[0];
  const planSavings = () => incomeFor(thisMonth()) - plannedTotal();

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
    overBy += other;
    // A closed month counts only what was actually spent.
    const closed = month < thisMonth();
    if (closed) { committed = spent; left = 0; varLeft = 0; }
    const income = incomeFor(month);
    return { es, by, other, spent, planned, committed, left, varLeft, overBy, groups, income, closed, onTrack: income - committed };
  }

  const goalOf = id => S.goals.find(g => g.id === id);
  const cashNeed = g => (g.loan ? g.price * g.downPct / 100 : g.price) + g.price * g.feesPct / 100;
  const fundOf = g => g.start + sum(g.moves, m => m.amount);
  // How much goes into each goal per month. Set amounts first, then each goal's own track record,
  // then whatever the plan leaves is shared among the rest, so nothing is counted twice.
  function goalRates() {
    const now = thisMonth(), res = {}, auto = [];
    let pool = planSavings();
    for (const g of S.goals) {
      if (g.monthly > 0) { res[g.id] = { rate: g.monthly, basis: `the ${inr(g.monthly)} a month you set` }; pool -= g.monthly; continue; }
      if (fundOf(g) >= cashNeed(g)) { res[g.id] = { rate: 0, basis: '' }; continue; }
      const past = g.moves.filter(m => m.month < now && m.amount > 0);
      if (past.length) {
        const first = past.map(m => m.month).sort()[0];
        const avg = sum(past, m => m.amount) / (mIdx(now) - mIdx(first));
        if (avg > 0) { res[g.id] = { rate: avg, basis: `your average of ${inr(avg)} a month since ${monthShort(first)}` }; pool -= avg; continue; }
      }
      auto.push(g);
    }
    const share = auto.length ? Math.max(pool, 0) / auto.length : 0;
    for (const g of auto) res[g.id] = { rate: share, basis: S.goals.length > 1 ? `its share of what your plan leaves, ${inr(share)} a month` : `what your plan leaves, ${inr(share)} a month` };
    return res;
  }
  function goalMath(g) {
    const fees = g.price * g.feesPct / 100;
    const down = g.loan ? g.price * g.downPct / 100 : g.price;
    const need = down + fees;
    const movedTotal = sum(g.moves, m => m.amount);
    const fund = g.start + movedTotal;
    const remaining = Math.max(need - fund, 0);
    const { rate, basis } = goalRates()[g.id] || { rate: 0, basis: '' };
    // This month counts as the first month of saving.
    let monthsToGo = remaining === 0 ? 0 : rate > 0 ? Math.ceil(remaining / rate) : Infinity;
    if (monthsToGo > 1200) monthsToGo = Infinity;
    const reach = remaining === 0 ? thisMonth() : Number.isFinite(monthsToGo) ? addMonths(thisMonth(), monthsToGo - 1) : null;
    const monthsLeft = mIdx(g.by) - mIdx(thisMonth()) + 1;
    const passed = monthsLeft <= 0;
    const needPerMonth = passed ? remaining : Math.ceil(remaining / monthsLeft);
    const slack = Number.isFinite(monthsToGo) ? monthsLeft - monthsToGo : -Infinity;
    const P = g.loan ? Math.max(g.price - down, 0) : 0, r = g.rate / 1200, n = Math.round(g.years * 12);
    const emi = g.loan && n > 0 ? (r > 0 ? P * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1) : P / n) : 0;
    return { down, fees, need, fund, movedTotal, remaining, rate, basis, monthsToGo, reach, monthsLeft, passed, needPerMonth, slack, loan: P, emi, n };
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
  const NAV = [['home', 'Home'], ['activity', 'Activity'], ['insights', 'Insights'], ['goals', 'Goals'], ['plan', 'Plan']];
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
      <button data-act="prev" aria-label="Previous month" ${viewMonth <= firstMonth() ? 'disabled' : ''}>${chev('M10 3.5L5.5 8l4.5 4.5')}</button>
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
    const spentIn = shortfall ? Math.min(st.spent, inc) : Math.min(st.spent, scale);
    const planIn = shortfall ? Math.max(inc - spentIn, 0) : st.left;
    const flow = `<div class="flow" role="img" aria-label="Spent ${inr(st.spent)}, still planned ${inr(st.left)}, ${shortfall ? `over by ${inr(shortfall)}` : `saving ${inr(saveAmt)}`}">
      ${seg('spent', spentIn)}${seg('planned', planIn)}${seg('save', saveAmt)}${shortfall ? seg('over', shortfall) : ''}</div>`;

    const hero = `
      <section class="hero rv" style="--i:${i++}">
        <span class="eyebrow">${isNow ? 'On track to save' : 'Saved this month'}</span>
        <span class="big ${st.onTrack < 0 ? 'neg' : ''}">${num(st.onTrack, 'h-save')}</span>
        <span class="sub">${st.onTrack < 0
          ? (st.closed ? `You spent ${inr(-st.onTrack)} more than your take-home` : `Your spends plus what is still planned come to ${inr(-st.onTrack)} more than your take-home`)
          : `${pct(st.onTrack, st.income)}% of your ${inr(st.income)} take-home${isNow ? `, if the rest of ${mName(viewMonth)} goes to plan` : ''}`}</span>
        ${flow}
        <div class="stats">
          <div><span class="k"><i class="sw-spent"></i>Spent</span><span class="v">${inr(st.spent)}</span></div>
          ${st.closed ? '' : `<div><span class="k"><i class="sw-plan"></i>Still planned</span><span class="v">${inr(st.left)}</span></div>`}
          <div><span class="k"><i class="sw-save"></i>Saving</span><span class="v">${inr(saveAmt)}</span></div>
        </div>
      </section>`;

    let callout = '';
    if (isNow) {
      const spendable = st.onTrack < 0 ? Math.max(st.varLeft + st.onTrack, 0) : st.varLeft;
      callout = `<div class="callout rv" style="--i:${i++}"><span class="k">You can spend about</span><strong>${inr(spendable / Math.max(dLeft, 1))}<small>/day</small></strong><p><b>${inr(spendable)}</b> left for spending, ${plural(dLeft, 'day')} to go</p></div>`;
      if (st.overBy > 0) callout += `<div class="callout warn slim rv" style="--i:${i++}"><p><b>${inr(st.overBy)}</b> over budget so far${st.other ? `, including ${inr(st.other)} not in your plan` : ''}. It comes out of what you save.</p></div>`;
    } else if (st.overBy > 0) {
      callout = `<div class="callout warn slim rv" style="--i:${i++}"><p><b>${inr(st.overBy)}</b> went over budget in ${mName(viewMonth)}${st.other ? `, including ${inr(st.other)} not in your plan` : ''}.</p></div>`;
    }

    // Bills
    const bills = S.items.filter(x => x.fixed && x.planned > 0);
    const paidCount = bills.filter(b => (st.by[b.id] || 0) >= b.planned).length;
    const due = sum(bills, b => Math.max(b.planned - (st.by[b.id] || 0), 0));
    const billRows = bills.map(b => {
      const s = st.by[b.id] || 0, paid = s >= b.planned, part = s > 0 && !paid, extra = s - b.planned;
      const sub = part ? `${inrX(s)} paid, ${inr(b.planned - s)} due` : paid && extra > 0 ? `${inrX(s)} paid, <span class="over-t">${inrX(extra)} over</span>` : inr(b.planned);
      return `<div class="bill ${paid ? 'paid' : ''}">
        <button class="name" data-act="add" data-item="${b.id}" data-amt="${paid ? '' : Math.max(b.planned - s, 0)}" aria-label="Log a different amount for ${esc(b.name)}"><b>${esc(b.name)}</b><small>${sub}</small></button>
        <button class="pay ${paid ? 'done' : ''} ${justPaid === b.id ? 'just' : ''}" data-act="${paid ? 'unpay' : 'pay'}" data-item="${b.id}" aria-pressed="${paid}" aria-label="${paid ? `${esc(b.name)} paid. Tap to mark unpaid` : `Pay ${esc(b.name)}, ${inr(b.planned - s)}`}">${paid ? `${tick}Paid` : 'Pay'}</button>
      </div>`;
    }).join('');
    justPaid = null;
    const pips = bills.length > 1 && bills.length <= 16 ? `<div class="pips" aria-hidden="true">${bills.map((_, k) => `<i class="${k < paidCount ? 'on' : ''}"></i>`).join('')}</div>` : '';

    const catRows = list => list.map(c => {
      const s = st.by[c.id] || 0, rem = c.planned - s;
      const w = c.planned > 0 ? Math.min(s / c.planned * 100, 100) : (s > 0 ? 100 : 0);
      const cls = rem < 0 ? 'is-over' : (s > 0 && rem === 0 ? 'is-done' : '');
      return `<button class="cat" data-act="add" data-item="${c.id}" aria-label="${esc(c.name)}: ${rem < 0 ? `${inr(-rem)} over` : `${inr(rem)} left`} of ${inr(c.planned)}. Tap to add a spend">
        <span class="name">${esc(c.name)}</span>
        <span class="left ${rem < 0 ? 'over-t' : ''}">${rem < 0 ? `${inr(-rem)} over` : `${inr(rem)} <small>left</small>`}</span>
        <span class="bar ${cls}"><i style="--w:${w}%"></i></span>
        <span class="meta">${inrX(s)} of ${inr(c.planned)}</span>
      </button>`;
    }).join('');
    const everyday = S.items.filter(x => !x.fixed && x.group === 'needs');
    const wants = S.items.filter(x => !x.fixed && x.group === 'wants');
    const leftOf = list => sum(list, c => Math.max(c.planned - (st.by[c.id] || 0), 0));

    const sec = (title, aside, body, extra = '') => body ? `<section class="section rv" style="--i:${i++}">
        <div class="sec-head"><h2>${title}</h2><span class="aside">${aside}</span></div>
        ${extra}<div class="list">${body}</div></section>` : '';

    const other = st.other > 0 ? sec('Unplanned', inrX(st.other), `<button class="cat" data-act="nav" data-view="activity"><span class="name">Spends not in your plan</span><span class="left">${inrX(st.other)}</span></button>`) : '';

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
      ${!S.items.length || !st.income ? `<div class="banner rv"><strong>Set up your plan</strong><p>Add your take-home and your monthly budget lines, and Home starts showing what you can spend and save.</p><button class="primary" data-act="nav" data-view="plan">Open Plan</button></div>` : ''}
      ${hero}${callout}
      ${sec('Bills', bills.length ? `${paidCount} of ${bills.length} paid${due ? `, ${inr(due)} due` : ''}` : '', billRows, pips)}
      ${sec('Everyday', `${inr(leftOf(everyday))} left`, catRows(everyday))}
      ${sec('Wants', `${inr(leftOf(wants))} left`, catRows(wants))}
      ${other}${fundBit}`;
  }

  /* ================= ACTIVITY ================= */
  function activityBody() {
    const st = stats(viewMonth);
    const pool = searchAll ? S.entries : st.es;
    const used = [...new Set(pool.map(e => itemOf(e.itemId) ? e.itemId : 'other'))];
    if (filter !== 'all' && !used.includes(filter)) filter = 'all';
    const q = searchQ.trim().toLowerCase();
    const es = pool.filter(e => {
      if (filter !== 'all' && (itemOf(e.itemId) ? e.itemId : 'other') !== filter) return false;
      if (!q) return true;
      return itemName(e.itemId).toLowerCase().includes(q)
        || (e.note || '').toLowerCase().includes(q)
        || String(e.amount).includes(q)
        || inrX(e.amount).toLowerCase().includes(q);
    }).sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0));
    const days = {};
    es.forEach(e => (days[e.date] = days[e.date] || []).push(e));
    const shownTotal = sum(es, e => e.amount);
    let i = 1;

    const chips = used.length > 1 ? `<div class="filters" role="radiogroup" aria-label="Filter">
        <button class="chip" role="radio" aria-checked="${filter === 'all'}" data-act="filter" data-f="all">All</button>
        ${used.map(id => `<button class="chip" role="radio" aria-checked="${filter === id}" data-act="filter" data-f="${id}">${esc(id === 'other' ? 'Other' : itemName(id))}</button>`).join('')}
      </div>` : '';

    const summary = es.length
      ? `<p class="summary-line"><b>${inrX(shownTotal)}</b> across ${plural(es.length, 'spend')}${filter !== 'all' ? ` on ${esc(filter === 'other' ? 'Other' : itemName(filter))}` : ''}${q ? ` matching “${esc(searchQ.trim())}”` : ''}${searchAll ? ' across all months' : ''}. Tap one to edit.</p>`
      : '';

    const allBtn = !searchAll ? '<br><button class="secondary" data-act="toggle-scope" style="margin-top:16px">Search all months</button>' : '';
    const body = es.length ? Object.keys(days).map(d => `
      <section class="day rv" style="--i:${i++}">
        <div class="day-head"><span>${relDay(d)}</span><span class="num">${inrX(sum(days[d], e => e.amount))}</span></div>
        <div class="list">${days[d].map(e => `<button class="entry" data-act="edit" data-id="${e.id}">
          <span class="txt"><b>${esc(itemName(e.itemId))}</b>${e.note ? `<small>${esc(e.note)}</small>` : ''}</span>
          <span class="amt">${inrX(e.amount)}</span></button>`).join('')}</div>
      </section>`).join('')
      : (q || filter !== 'all'
        ? `<div class="list"><div class="empty-state"><strong>No matching spends</strong>${q ? `Nothing matched “${esc(searchQ.trim())}”` : 'Nothing in this category'}${searchAll ? '' : ` in ${mName(viewMonth)}`}.${allBtn}</div></div>`
        : `<div class="list rv"><div class="empty-state"><strong>Nothing logged yet</strong>Spends you add in ${mName(viewMonth)} show up here. Tap one to edit it.<br><button class="primary" data-act="add">Add a spend</button></div></div>`);

    return `${summary}${chips}${body}`;
  }
  function viewActivity() {
    const searchBar = S.entries.length ? `<div class="search-row rv">
      <div class="search-box">
        <input type="search" id="actSearch" class="search-input" value="${esc(searchQ)}" placeholder="Search notes, categories, amounts" aria-label="Search spends">
        <button type="button" class="search-clear" id="actClear" data-act="clear-search" aria-label="Clear search" ${searchQ ? '' : 'hidden'}>×</button>
      </div>
      <button type="button" class="chip scope-chip" role="switch" aria-checked="${searchAll}" data-act="toggle-scope">All months</button>
    </div>` : '';
    return `
      <header class="top rv"><div><h1>Activity</h1><p>${searchAll ? 'All months' : monthLabel(viewMonth)}</p></div>${searchAll ? '' : stepper()}</header>
      ${searchBar}
      <div id="actBody">${activityBody()}</div>`;
  }

  /* ================= GOALS ================= */
  function goalStatus(g, m) {
    if (m.remaining === 0) return ['You have the full amount.', 'good-t'];
    if (m.passed) return [`The date you set, ${monthShort(g.by)}, has passed. Pick a new date under Customise.`, 'over-t'];
    if (!m.reach) return [m.rate > 0 ? 'At this pace it takes more than 100 years. Put in more each month or lower the target.' : 'Nothing is going into this goal each month yet.', 'over-t'];
    if (m.slack >= 0) return [m.slack === 0 ? `Right on time for ${monthShort(g.by)}.` : `${dur(m.slack)} ahead of ${monthShort(g.by)}.`, 'good-t'];
    return [`${dur(-m.slack)} behind ${monthShort(g.by)}. Save ${inr(m.needPerMonth)} a month to catch up.`, 'over-t'];
  }

  function goalAllocation() {
    const allocated = sum(S.goals.filter(x => x.monthly > 0 && fundOf(x) < cashNeed(x)), x => x.monthly);
    const avail = Math.max(planSavings(), 0);
    return { allocated, avail, excess: Math.max(allocated - avail, 0) };
  }
  const allocWarnHtml = (i = 1) => {
    const a = goalAllocation();
    return a.excess > 0 ? `<div class="callout warn slim rv" style="--i:${i};margin:0 0 20px"><p>Your goals allocate <b>${inr(a.allocated)}/month</b>, which is <b>${inr(a.excess)}</b> more than the ${inr(a.avail)} your Plan leaves.</p></div>` : '';
  };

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
      facts.push(['EMI', m.n > 0 ? `<span class="${emiShare > 40 ? 'over-t' : ''}">${inr(m.emi)}</span>` : 'Set a tenure', m.n > 0 ? `${emiShare}% of take-home` : 'loan tenure is 0 years']);
    } else {
      facts.push(['Target', big(g.price), m.fees ? `plus ${big(m.fees)} for ${esc(g.feesLabel.toLowerCase())}` : 'paid in full, no loan']);
      facts.push(['Saved so far', big(m.fund), `${pct(m.fund, m.need)}% of the way`]);
    }
    return `
      <section class="fund rv" style="--i:1">
        <span class="eyebrow">Saved for ${esc(g.name)}</span>
        <span class="big">${num(m.fund, 'g-' + g.id, 'big')}</span>
        <span class="sub">of ${big(m.need)}${g.loan ? ' cash needed' : ''}, ${pct(m.fund, m.need)}% there</span>
        <div class="meter ${m.fund <= 0 ? 'zero' : ''}"><i style="--w:${Math.min(pct(m.fund, m.need), 100)}%"></i></div>
        <p class="status ${cls}">${status}</p>
      </section>
      ${g.monthly > 0 ? allocWarnHtml(2) : ''}
      <div class="facts rv" style="--i:2">${facts.map(([k, v, d]) => `<div class="fact"><span class="k">${k}</span><span class="v">${v}</span><span class="d">${d}</span></div>`).join('')}</div>`;
  }

  function monthsHtml() {
    const firsts = [S.created, ...S.entries.map(e => e.date.slice(0, 7)), ...allMoves().map(m => m.month)].sort();
    const start = Math.max(mIdx(firsts[0]), mIdx(thisMonth()) - 11);
    const months = [];
    for (let k = mIdx(thisMonth()); k >= start; k--) months.push(mKey(k));
    const rows = months.map(m => {
      const st = stats(m), isNow = m === thisMonth();
      const saved = st.onTrack;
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
        <span class="meter ${m.fund <= 0 ? 'zero' : ''}"><i style="--w:${Math.min(pct(m.fund, m.need), 100)}%"></i></span>
      </button>`;
    }).join('');
    const body = S.goals.length
      ? `<div class="list rv" style="--i:1">${cards}<button class="add-line" data-act="new-goal">+ Add a goal</button></div>`
      : `<div class="list rv" style="--i:1"><div class="empty-state"><strong>What are you saving for?</strong>A house, a car, a trip, an emergency fund. Add a goal and Nest shows when you get there.<br><button class="primary" data-act="new-goal">Add a goal</button></div></div>`;
    return `
      <header class="top rv"><div><h1>Goals</h1><p>${S.goals.length ? `${big(total)} saved across ${plural(S.goals.length, 'goal')}` : 'Save toward the things you want'}</p></div></header>
      ${allocWarnHtml(1)}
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
        <label class="field"><span>${k.loan ? 'Total price (₹)' : 'Target amount (₹)'}</span><input type="number" id="ngPrice" inputmode="numeric" min="1" value="${k.price}" data-words><span class="hint words">= ₹${lakhWords(k.price)}</span></label>
        <label class="field"><span>Reach it by</span><input type="month" id="ngBy" min="${thisMonth()}" value="${addMonths(thisMonth(), k.months)}"></label>
      </div>
      <p class="muted rv" style="--i:3;font-size:13px;margin:12px 2px 0">${k.loan ? `Starts with a ${k.downPct}% down payment, a loan and ${k.feesPct}% for ${k.feesLabel.toLowerCase()}. All of it can be changed.` : 'Starts without a loan. You can add one, extra costs and a monthly amount later.'}</p>
      <button class="primary rv" style="--i:4;width:100%;margin-top:20px" data-act="create-goal">Create goal</button>`;
  }

  function goalMini(g) {
    const m = goalMath(g);
    if (m.remaining === 0) return 'Fully saved';
    return `${m.reach ? `Reach ${monthShort(m.reach)}` : 'No finish date yet'}. Needs ${inr(m.needPerMonth)} a month for ${monthShort(g.by)}.`;
  }
  function viewGoal(g) {
    const f = (key, label, type, attrs = '', hint = '') => `<label class="field"><span>${label}</span><input type="${type}" data-g="${key}" data-gid="${g.id}" value="${esc(g[key])}" ${attrs}>${hint ? `<span class="hint">${hint}</span>` : ''}</label>`;
    const money = (key, label, hint = '') => f(key, label, 'number', 'inputmode="numeric" min="0" data-words', `${g[key] >= 1000 ? `= ₹${lakhWords(g[key])}` : ''}${hint && g[key] >= 1000 ? '. ' : ''}${hint}`).replace('class="hint"', 'class="hint words"');
    const form = `<p class="goal-mini" id="goalMini">${goalMini(g)}</p><div class="form-grid">
        ${f('name', 'Name', 'text', 'maxlength="40"')}
        <label class="field"><span>Type</span><select data-g="kind" data-gid="${g.id}">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${g.kind === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
        ${money('price', g.loan ? 'Total price (₹)' : 'Target amount (₹)')}
        ${f('by', 'Reach it by', 'month', `min="${thisMonth()}"`)}
        <div class="field"><span>Part of it on a loan?</span><span class="seg" role="group" aria-label="Loan"><button data-act="set-loan" data-gid="${g.id}" data-v="1" aria-pressed="${g.loan}">Yes</button><button data-act="set-loan" data-gid="${g.id}" data-v="0" aria-pressed="${!g.loan}">No</button></span></div>
        ${g.loan ? f('downPct', 'Down payment (%)', 'number', 'inputmode="decimal" min="0" max="100"')
          + f('rate', 'Loan rate (% a year)', 'number', 'inputmode="decimal" min="0" max="30" step="0.05"')
          + f('years', 'Loan tenure (years)', 'number', 'inputmode="numeric" min="1" max="30"') : ''}
        ${f('feesPct', 'Extra one-time costs (%)', 'number', 'inputmode="decimal" min="0" max="50" step="0.5"', '0 if there are none')}
        ${f('feesLabel', 'What those costs are', 'text', 'maxlength="40"')}
        ${money('start', 'Already saved for it (₹)')}
        ${money('monthly', 'Put in each month (₹)', '0 shares what your plan leaves')}
      </div>`;
    const moves = [...g.moves].sort((a, b) => b.month.localeCompare(a.month) || b.date.localeCompare(a.date));
    const depHtml = `<div class="list">
        <div class="dep">
          <label class="field"><span>Saved in</span><input type="month" id="depMonth" max="${thisMonth()}" value="${thisMonth()}"></label>
          <label class="field"><span>Amount (₹)</span><input type="number" inputmode="numeric" min="1" id="depAmt" placeholder="0"></label>
          <button class="primary" data-act="deposit" data-gid="${g.id}">Add</button>
        </div>
        ${moves.map(m => `<div class="dep">
          <label class="field"><span>Saved in</span><input type="month" max="${thisMonth()}" value="${m.month}" data-move="${m.id}" data-gid="${g.id}" data-k="month"></label>
          <label class="field"><span>Amount (₹)</span><input type="number" inputmode="numeric" min="0" value="${m.amount}" data-move="${m.id}" data-gid="${g.id}" data-k="amount"></label>
          <button class="x" data-act="del-move" data-id="${m.id}" data-gid="${g.id}">Delete</button>
        </div>`).join('')}
      </div>`;
    return `
      <header class="top rv"><div><button class="link back-link" data-act="goals-home">‹ All goals</button><h1 id="goalName">${esc(g.name)}</h1><p id="goalKind" ${g.name.trim().toLowerCase() === kindLabel(g.kind).toLowerCase() ? 'hidden' : ''}>${esc(kindLabel(g.kind))}</p></div></header>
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
            <input class="iamt num" type="number" inputmode="numeric" min="0" value="${it.planned}" data-item="${it.id}" data-k="planned" aria-label="Monthly amount for ${esc(it.name)}" placeholder="0">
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
            ? `<p class="muted" style="font-size:14px;margin-bottom:6px">Nest backs up by itself about twice a day, around 3 pm and 3 am, into <b>Documents/Nest</b> on this phone, and again whenever you open it after a missed one. Recent backups and one per month are kept, and they stay even if you uninstall the app.</p>
               <p class="muted" id="backupStatus" style="font-size:14px;margin-bottom:14px">Checking the last backup...</p>`
            : `<p class="muted" style="font-size:14px;margin-bottom:14px">In the phone app, backups happen by themselves twice a day. Here you can copy one or restore from a file.</p>`}
          ${pendingRestore ? `<div class="restore-confirm" role="alert">
              <p><b>Replace everything with this backup?</b> It has ${plural(pendingRestore.entries.length, 'spend')}, ${plural(pendingRestore.goals.length, 'goal')} and ${plural(pendingRestore.items.length, 'budget line')}${pendingRestore.savedAt ? `, saved ${esc(relDay(isoOf(new Date(pendingRestore.savedAt))))}` : ''}. You now have ${plural(S.entries.length, 'spend')} and ${plural(S.goals.length, 'goal')}.</p>
              <div class="backup-actions"><button class="primary" data-act="restore-confirm">Replace</button><button class="secondary" data-act="restore-cancel">Cancel</button></div>
            </div>` : ''}
          <div class="backup-actions">
            ${native ? '<button class="primary" data-act="backup-now">Back up now</button>' : ''}
            <button class="secondary" data-act="restore-file">Restore from a file</button>
            <button class="secondary" data-act="copy-backup">Copy backup</button>
          </div>
          <input type="file" id="restoreFile" hidden>
          <details class="paste-restore"><summary class="muted" style="font-size:13px;margin-top:10px;cursor:pointer">Restore from pasted text</summary>
            <textarea id="backupText" placeholder="Paste a backup here, then tap Restore" aria-label="Backup text" style="margin-top:10px"></textarea>
            <button class="secondary" data-act="restore" style="margin-top:8px">Restore</button>
          </details>
        </div>
      </section>
      <section class="section danger-zone rv" style="--i:5">
        <div class="sec-head"><h2>Start over</h2></div>
        <div class="pane"><p class="muted" style="font-size:14px;margin-bottom:12px">Erases every spend, goal and budget line on this phone${native ? ', after saving one last backup' : ''}.</p>
          <button class="secondary danger" data-act="reset">Start over</button></div>
      </section>`;
  }

  /* ================= side (desktop) ================= */
  function renderSide() {
    const side = $('#side');
    if (!side || getComputedStyle(side).display === 'none') return;
    const st = stats(thisMonth());
    const recent = [...S.entries].sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0)).slice(0, 5);
    const due = S.items.filter(b => b.fixed && b.planned > 0 && (st.by[b.id] || 0) < b.planned);
    const monthBit = view === 'home'
      ? (due.length ? `<section><h2>Bills due</h2><dl>${due.map(b => `<dt>${esc(b.name)}</dt><dd>${inr(b.planned - (st.by[b.id] || 0))}</dd>`).join('')}</dl></section>` : '')
      : `<section><h2>This month</h2><span class="v ${st.onTrack < 0 ? 'over-t' : ''}">${num(st.onTrack, 's-save')}</span><p>on track to save</p>
        <dl><dt>Spent</dt><dd>${inr(st.spent)}</dd><dt>Still planned</dt><dd>${inr(st.left)}</dd>${st.overBy ? `<dt>Over budget</dt><dd class="over-t">${inr(st.overBy)}</dd>` : ''}</dl></section>`;
    side.innerHTML = `
      ${monthBit}
      ${S.goals.slice(0, 3).map(g => { const m = goalMath(g); return `<section><h2>${esc(g.name)}</h2><span class="v">${num(m.fund, 's-' + g.id, 'big')}</span><p>of ${big(m.need)} needed</p>
        <div class="meter"><i style="--w:${Math.min(pct(m.fund, m.need), 100)}%"></i></div>
        <dl><dt>You get there</dt><dd>${m.remaining === 0 ? 'Now' : m.reach ? monthShort(m.reach) : 'Never'}</dd><dt>Target</dt><dd>${monthShort(g.by)}</dd></dl></section>`; }).join('')}
      ${recent.length ? `<section><h2>Recent</h2><dl>${recent.map(e => `<dt>${esc(itemName(e.itemId))}<small>${esc(relDay(e.date))}</small></dt><dd>${inrX(e.amount)}</dd>`).join('')}</dl></section>` : ''}`;
    runCounters(side);
  }

  /* ================= INSIGHTS ================= */
  const compactInr = n => {
    const a = Math.abs(n), sg = n < 0 ? '-' : '';
    if (a >= 1e7) return `${sg}₹${+(a / 1e7).toFixed(1)}Cr`;
    if (a >= 1e5) return `${sg}₹${+(a / 1e5).toFixed(1)}L`;
    if (a >= 1e3) return `${sg}₹${+(a / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k`;
    return `${sg}₹${Math.round(a)}`;
  };

  function viewInsights() {
    const st = stats(viewMonth);
    const isNow = viewMonth === thisMonth();
    const daysElapsed = isNow ? Math.max(new Date().getDate(), 1) : daysInMonth(viewMonth);
    const totalDays = daysInMonth(viewMonth);
    const saveAmt = Math.max(st.onTrack, 0);
    const savePct = pct(st.onTrack, st.income);
    let i = 0;

    // Compare against previous month when available
    const prevM = addMonths(viewMonth, -1);
    const hasPrev = prevM >= firstMonth();
    const prevSt = hasPrev ? stats(prevM) : null;
    const prevSavePct = prevSt ? pct(prevSt.onTrack, prevSt.income) : 0;
    const rateDiff = prevSt ? savePct - prevSavePct : 0;
    const heroSub = st.onTrack < 0
      ? `Over take-home by ${inr(-st.onTrack)} in ${mName(viewMonth)}`
      : (prevSt && prevSt.income > 0
        ? `${rateDiff === 0 ? 'Same savings rate as' : `${Math.abs(rateDiff)}% ${rateDiff > 0 ? 'higher' : 'lower'} than`} ${mName(prevM)} (${inr(saveAmt)} saved)`
        : `Saving ${inr(saveAmt)} of your ${inr(st.income)} take-home`);

    const hero = `
      <section class="hero rv" style="--i:${i++}">
        <span class="eyebrow">${isNow ? 'Projected savings rate' : 'Savings rate'}</span>
        <span class="big ${st.onTrack < 0 ? 'neg' : ''}">${savePct}%</span>
        <span class="sub">${heroSub}</span>
      </section>`;

    // 1. Money Mix Donut Chart (Needs / Wants & Unplanned / Saving)
    const nSpent = st.groups.needs, wSpent = st.groups.wants + st.other;
    const donutSegs = [
      { label: 'Needs', val: nSpent, cls: 'd-needs', sw: 'sw-spent' },
      { label: st.other ? 'Wants & other' : 'Wants', val: wSpent, cls: 'd-wants', sw: 'sw-plan' },
      ...(st.left > 0 ? [{ label: 'Still planned', val: st.left, cls: 'd-left', sw: 'sw-left' }] : []),
      { label: st.onTrack < 0 ? 'Over budget' : 'Saving', val: st.onTrack < 0 ? -st.onTrack : saveAmt, cls: st.onTrack < 0 ? 'd-over' : 'd-save', sw: st.onTrack < 0 ? 'sw-over' : 'sw-save' },
    ];
    const donutTotal = Math.max(sum(donutSegs, s => s.val), 1);
    const R = 46, C = 2 * Math.PI * R;
    let offset = 0;
    const arcs = donutSegs.filter(s => s.val > 0).map(s => {
      const len = (s.val / donutTotal) * C;
      const gap = donutSegs.filter(x => x.val > 0).length > 1 ? Math.min(3, len * 0.25) : 0;
      const arc = `<circle class="d-arc ${s.cls}" cx="64" cy="64" r="${R}" stroke-dasharray="${Math.max(len - gap, 0).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}"/>`;
      offset += len;
      return arc;
    }).join('');
    const donutHtml = `
      <section class="section rv" style="--i:${i++}">
        <div class="sec-head"><h2>Money mix</h2><span class="aside">${inr(st.income)} take-home</span></div>
        <div class="pane chart-card donut-card">
          <svg class="donut-svg" viewBox="0 0 128 128" role="img" aria-label="Money mix: Needs ${inr(nSpent)}, Wants ${inr(wSpent)}, ${st.onTrack < 0 ? `Over by ${inr(-st.onTrack)}` : `Saving ${inr(saveAmt)}`}">
            <circle class="d-track" cx="64" cy="64" r="${R}"/>
            <g transform="rotate(-90 64 64)">${arcs}</g>
            <text class="d-center-v" x="64" y="60" text-anchor="middle">${compactInr(st.spent)}</text>
            <text class="d-center-k" x="64" y="76" text-anchor="middle">spent</text>
          </svg>
          <div class="donut-leg">
            ${donutSegs.map(s => `<div class="d-row"><span class="d-lbl"><i class="${s.sw}"></i>${s.label}</span><span class="d-val num"><b>${inr(s.val)}</b><small>${pct(s.val, st.income)}%</small></span></div>`).join('')}
          </div>
        </div>
      </section>`;

    // 2. Cumulative Daily Spend Pace Line/Area Graph
    const dailyTotals = Array(totalDays + 1).fill(0);
    st.es.forEach(e => { const d = +e.date.slice(8, 10); if (d >= 1 && d <= totalDays) dailyTotals[d] += e.amount; });
    const cum = [];
    let running = 0;
    for (let d = 1; d <= daysElapsed; d++) { running += dailyTotals[d]; cum.push({ d, v: running }); }
    const planBudget = Math.max(st.planned, 0);
    const paceMax = Math.max(planBudget, running, 1000) * 1.1;
    const W = 320, H = 156, pL = 44, pR = 12, pT = 14, pB = 26;
    const xOf = d => pL + ((d - 1) / Math.max(totalDays - 1, 1)) * (W - pL - pR);
    const yOf = v => pT + (1 - Math.min(v / paceMax, 1)) * (H - pT - pB);
    const linePts = cum.map(p => `${xOf(p.d).toFixed(1)},${yOf(p.v).toFixed(1)}`).join(' ');
    const areaPts = cum.length ? `${xOf(1).toFixed(1)},${(H - pB).toFixed(1)} ${linePts} ${xOf(daysElapsed).toFixed(1)},${(H - pB).toFixed(1)}` : '';
    const expectedNow = planBudget * (daysElapsed / totalDays);
    const paceOver = planBudget > 0 && running > expectedNow * 1.05;
    const yTicks = [0, 0.5, 1].map(f => ({ y: yOf(paceMax * f), lbl: compactInr(paceMax * f) }));
    const xTicks = [1, 10, 20, totalDays];
    const paceChart = `
      <section class="section rv" style="--i:${i++}">
        <div class="sec-head"><h2>Spending pace</h2><span class="aside">${planBudget > 0 ? (paceOver ? 'ahead of budget' : 'within budget pace') : 'cumulative spend'}</span></div>
        <div class="pane chart-card">
          <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Cumulative spending pace: ${inr(running)} spent by day ${daysElapsed} of ${totalDays}${planBudget ? `, compared to ${inr(planBudget)} monthly plan` : ''}">
            ${yTicks.map(t => `<line class="c-grid" x1="${pL}" y1="${t.y.toFixed(1)}" x2="${W - pR}" y2="${t.y.toFixed(1)}"/><text class="c-axis" x="${pL - 6}" y="${(t.y + 3.5).toFixed(1)}" text-anchor="end">${t.lbl}</text>`).join('')}
            ${planBudget > 0 ? `<line class="c-guide" x1="${xOf(1).toFixed(1)}" y1="${yOf(0).toFixed(1)}" x2="${xOf(totalDays).toFixed(1)}" y2="${yOf(planBudget).toFixed(1)}"/>` : ''}
            ${areaPts ? `<polygon class="c-area ${paceOver ? 'is-over' : ''}" points="${areaPts}"/>` : ''}
            ${linePts ? `<polyline class="c-line ${paceOver ? 'is-over' : ''}" points="${linePts}"/>` : ''}
            ${cum.length ? `<circle class="c-dot ${paceOver ? 'is-over' : ''}" cx="${xOf(daysElapsed).toFixed(1)}" cy="${yOf(running).toFixed(1)}" r="4"/>` : ''}
            ${xTicks.map(d => `<text class="c-axis" x="${xOf(d).toFixed(1)}" y="${H - 6}" text-anchor="middle">${d === 1 ? 'Day 1' : d}</text>`).join('')}
          </svg>
          <div class="chart-leg">
            <span><i class="${paceOver ? 'sw-over' : 'sw-save'}"></i>Actual (${inr(running)})</span>
            ${planBudget > 0 ? `<span><i class="sw-dash"></i>Plan pace (${inr(planBudget)})</span>` : ''}
          </div>
        </div>
      </section>`;

    // Snapshot facts
    const biggest = st.es.reduce((a, b) => (!a || b.amount > a.amount ? b : a), null);
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const dayShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const byDow = [0, 0, 0, 0, 0, 0, 0], dowCounts = [0, 0, 0, 0, 0, 0, 0];
    st.es.forEach(e => { const d = new Date(e.date + 'T00:00:00').getDay(); byDow[d] += e.amount; dowCounts[d] += 1; });
    let peakDow = -1, peakAmt = 0;
    byDow.forEach((v, idx) => { if (v > peakAmt) { peakAmt = v; peakDow = idx; } });
    const avgDaily = st.spent / daysElapsed;
    const avgSpend = st.es.length ? st.spent / st.es.length : 0;

    const facts = `
      <div class="facts rv" style="--i:${i++}">
        <div class="fact"><span class="k">Daily average</span><span class="v">${inr(avgDaily)}</span><span class="d">across ${plural(daysElapsed, 'day')}${isNow ? ` of ${totalDays}` : ''}</span></div>
        <div class="fact"><span class="k">Spends logged</span><span class="v">${st.es.length}</span><span class="d">${st.es.length ? `avg ${inr(avgSpend)} per spend` : 'none logged yet'}</span></div>
        <div class="fact"><span class="k">Biggest spend</span><span class="v">${biggest ? inrX(biggest.amount) : 'None'}</span><span class="d">${biggest ? `${esc(itemName(biggest.itemId))}, ${shortDate(biggest.date)}` : 'no spends yet'}</span></div>
        <div class="fact"><span class="k">Heaviest day</span><span class="v">${peakDow >= 0 ? dayNames[peakDow] : 'None'}</span><span class="d">${peakDow >= 0 ? `${inr(peakAmt)} total` : 'no spends yet'}</span></div>
      </div>`;

    // 3. Spending by Day of Week Vertical Column Chart (tap a day to inspect)
    const dowMax = Math.max(peakAmt, 1);
    const dW = 320, dH = 136, dTop = 22, dBot = 24, dPlotH = dH - dTop - dBot;
    const dowCols = byDow.map((v, idx) => {
      const slot = dW / 7;
      const bw = 22;
      const x = idx * slot + (slot - bw) / 2;
      const bh = v > 0 ? Math.max((v / dowMax) * dPlotH, 4) : 2;
      const y = dTop + (dPlotH - bh);
      const isSel = selectedDow === idx;
      const isPeak = idx === peakDow && v > 0;
      return `<g class="c-hit" data-act="pick-dow" data-dow="${idx}" role="button" tabindex="0" aria-pressed="${isSel}" aria-label="${dayNames[idx]}: ${inr(v)} across ${plural(dowCounts[idx], 'spend')}">
        <rect class="c-hit-bg ${isSel ? 'is-sel' : ''}" x="${(idx * slot + 2).toFixed(1)}" y="4" width="${(slot - 4).toFixed(1)}" height="${dH - 8}" rx="8"/>
        ${v > 0 ? `<text class="c-val ${isSel || isPeak ? 'is-peak' : ''}" x="${(x + bw / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}" text-anchor="middle">${compactInr(v)}</text>` : ''}
        <rect class="c-col ${v === 0 ? 'is-zero' : isSel || isPeak ? 'is-peak' : ''}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw}" height="${bh.toFixed(1)}" rx="5"/>
        <text class="c-axis ${isSel ? 'is-sel' : ''}" x="${(x + bw / 2).toFixed(1)}" y="${dH - 6}" text-anchor="middle">${dayShort[idx]}</text>
      </g>`;
    }).join('');
    const dowNote = selectedDow >= 0
      ? (dowCounts[selectedDow]
        ? `<b>${dayNames[selectedDow]}</b>: ${inrX(byDow[selectedDow])} across ${plural(dowCounts[selectedDow], 'spend')} (avg ${inr(byDow[selectedDow] / dowCounts[selectedDow])})`
        : `<b>${dayNames[selectedDow]}</b>: no spends logged`)
      : (peakDow >= 0 ? 'Tap any day to inspect its breakdown' : 'Log spends to see weekday patterns');
    const dowChart = `
      <section class="section rv" style="--i:${i++}">
        <div class="sec-head"><h2>By day of week</h2><span class="aside">${peakDow >= 0 ? `peaks on ${dayNames[peakDow]}` : 'no spends yet'}</span></div>
        <div class="pane chart-card">
          <svg class="chart-svg" viewBox="0 0 ${dW} ${dH}" role="img" aria-label="Spending by day of week${peakDow >= 0 ? `, highest on ${dayNames[peakDow]} at ${inr(peakAmt)}` : ''}">
            <line class="c-grid" x1="6" y1="${dTop + dPlotH}" x2="${dW - 6}" y2="${dTop + dPlotH}"/>
            ${dowCols}
          </svg>
          <p class="chart-note">${dowNote}</p>
        </div>
      </section>`;

    // Top spending categories (tappable to jump to filtered Activity)
    const catList = S.items.map(it => ({ id: it.id, name: it.name, spent: st.by[it.id] || 0, planned: it.planned }))
      .filter(c => c.spent > 0);
    if (st.other > 0) catList.push({ id: 'other', name: 'Other (unplanned)', spent: st.other, planned: 0 });
    catList.sort((a, b) => b.spent - a.spent);
    const maxCat = catList.length ? catList[0].spent : 1;
    const topCats = catList.length
      ? `<div class="list">${catList.map(c => {
          const over = c.planned > 0 && c.spent > c.planned;
          const share = pct(c.spent, st.spent);
          return `<button class="cat" data-act="insight-filter" data-f="${c.id}" aria-label="${esc(c.name)}: ${inrX(c.spent)}, ${share}% of spending. Tap to view in Activity">
            <span class="name">${esc(c.name)}</span>
            <span class="left ${over ? 'over-t' : ''}">${inrX(c.spent)} <small>${share}%</small></span>
            <span class="bar ${over ? 'is-over' : ''}"><i style="--w:${c.spent / maxCat * 100}%"></i></span>
            <span class="meta">${c.planned > 0 ? (over ? `${inrX(c.spent - c.planned)} over ${inr(c.planned)} plan` : `${inrX(c.spent)} of ${inr(c.planned)} plan`) : 'Not in your monthly plan'}</span>
          </button>`;
        }).join('')}</div>`
      : `<div class="list"><div class="empty-state"><strong>No spending insights yet</strong>Log spends in ${mName(viewMonth)} to see your top categories and habits.<br><button class="primary" data-act="add">Add a spend</button></div></div>`;

    // 4. 6-Month Spent vs. Saved Grouped Bar Graph (tap a month to switch Insights to it)
    const nowIdx = mIdx(thisMonth()), vmIdx = mIdx(viewMonth);
    const trendEnd = nowIdx - vmIdx < 6 ? nowIdx : vmIdx;
    const trendStart = Math.max(mIdx(firstMonth()), trendEnd - 5);
    const trendMonths = [];
    for (let k = trendStart; k <= trendEnd; k++) trendMonths.push(mKey(k));
    const trendRows = trendMonths.map(m => { const s = stats(m); return { m, spent: s.spent, saved: s.onTrack, income: s.income }; });
    const maxBar = Math.max(1, ...trendRows.map(r => Math.max(r.spent, Math.abs(r.saved))));
    const avgTrendSpend = sum(trendRows, r => r.spent) / Math.max(trendRows.length, 1);
    const avgTrendSave = sum(trendRows, r => r.saved) / Math.max(trendRows.length, 1);
    const tW = 320, tH = 158, tL = 44, tR = 10, tT = 16, tB = 26, tPlotH = tH - tT - tB;
    const tPlotW = tW - tL - tR;
    const tSlot = tPlotW / Math.max(trendRows.length, 1);
    const tBw = Math.min(16, Math.max(8, (tSlot - 14) / 2));
    const tTicks = [0, 0.5, 1].map(f => ({ y: tT + (1 - f) * tPlotH, lbl: compactInr(maxBar * f) }));
    const tBars = trendRows.map((r, idx) => {
      const cx = tL + idx * tSlot + tSlot / 2;
      const sh = r.spent > 0 ? Math.max((r.spent / maxBar) * tPlotH, 3) : 2;
      const vh = Math.abs(r.saved) > 0 ? Math.max((Math.abs(r.saved) / maxBar) * tPlotH, 3) : 2;
      const lbl = mName(r.m).slice(0, 3) + (r.m.slice(0, 4) !== thisMonth().slice(0, 4) ? ` '${r.m.slice(2, 4)}` : '');
      const isCur = r.m === viewMonth;
      return `<g class="c-hit" data-act="pick-trend" data-m="${r.m}" role="button" tabindex="0" aria-pressed="${isCur}" aria-label="${monthLabel(r.m)}: spent ${inr(r.spent)}, saved ${inr(r.saved)}">
        <rect class="c-hit-bg ${isCur ? 'is-sel' : ''}" x="${(tL + idx * tSlot + 3).toFixed(1)}" y="6" width="${Math.max(tSlot - 6, 20).toFixed(1)}" height="${tH - 10}" rx="8"/>
        <rect class="c-col ${r.spent === 0 ? 'is-zero' : ''}" x="${(cx - tBw - 1.5).toFixed(1)}" y="${(tT + tPlotH - sh).toFixed(1)}" width="${tBw}" height="${sh.toFixed(1)}" rx="4"/>
        <rect class="c-col ${r.saved < 0 ? 'is-over' : 'is-save'}" x="${(cx + 1.5).toFixed(1)}" y="${(tT + tPlotH - vh).toFixed(1)}" width="${tBw}" height="${vh.toFixed(1)}" rx="4"/>
        <text class="c-axis ${isCur ? 'is-sel' : ''}" x="${cx.toFixed(1)}" y="${tH - 6}" text-anchor="middle">${lbl}</text>
      </g>`;
    }).join('');
    const trendHtml = `
      <div class="pane chart-card">
        <svg class="chart-svg" viewBox="0 0 ${tW} ${tH}" role="img" aria-label="Monthly spent versus saved trend across ${plural(trendRows.length, 'month')}">
          ${tTicks.map(t => `<line class="c-grid" x1="${tL}" y1="${t.y.toFixed(1)}" x2="${tW - tR}" y2="${t.y.toFixed(1)}"/><text class="c-axis" x="${tL - 6}" y="${(t.y + 3.5).toFixed(1)}" text-anchor="end">${t.lbl}</text>`).join('')}
          ${tBars}
        </svg>
        <div class="chart-leg">
          <span><i class="sw-spent"></i>Avg spent ${inr(avgTrendSpend)}</span>
          <span><i class="sw-save"></i>Avg saved ${inr(avgTrendSave)}</span>
        </div>
        <p class="chart-note"><b>${mName(viewMonth)}</b>: ${inr(st.spent)} spent, ${st.onTrack < 0 ? `${inr(-st.onTrack)} over` : `${inr(st.onTrack)} saved`}${trendRows.length > 1 ? ' · tap any month to view' : ''}</p>
      </div>`;

    // Rule-based watchouts & highlights
    const notes = [];
    const overCats = S.items.map(it => ({ name: it.name, over: (st.by[it.id] || 0) - it.planned })).filter(x => x.over > 0).sort((a, b) => b.over - a.over);
    if (overCats.length) {
      const top = overCats[0];
      notes.push({ warn: true, text: `<b>${esc(top.name)}</b> is ${inrX(top.over)} over budget${overCats.length > 1 ? `, along with ${plural(overCats.length - 1, 'other category', 'other categories')}` : ''}.` });
    }
    if (isNow) {
      const near = S.items.filter(it => !it.fixed && it.planned > 0 && (st.by[it.id] || 0) < it.planned && (st.by[it.id] || 0) / it.planned >= 0.8);
      if (near.length) notes.push({ warn: false, text: `<b>${esc(near.map(x => x.name).join(', '))}</b> ${near.length === 1 ? 'is' : 'are'} above 80% of budget with ${plural(totalDays - daysElapsed + 1, 'day')} left.` });
    }
    if (st.spent > 0) {
      const fixedSpent = sum(S.items.filter(x => x.fixed), it => st.by[it.id] || 0);
      const fixedPct = pct(fixedSpent, st.spent);
      notes.push({ warn: false, text: `<b>${fixedPct}%</b> of spending went to fixed bills (${inr(fixedSpent)}), and <b>${100 - fixedPct}%</b> to flexible spending (${inr(st.spent - fixedSpent)}).` });
    }
    if (prevSt && prevSt.spent > 0 && st.spent > 0) {
      const delta = st.spent - prevSt.spent;
      if (Math.abs(delta) >= 100) {
        notes.push({ warn: delta > 0, text: `Total spending is <b>${inr(Math.abs(delta))} ${delta > 0 ? 'higher' : 'lower'}</b> than ${mName(prevM)} (${inr(prevSt.spent)}).` });
      }
    }
    const notesHtml = notes.length ? `<section class="section rv" style="--i:${i++}">
      <div class="sec-head"><h2>Highlights</h2></div>
      <div class="list insight-notes">${notes.map(n => `<div class="inote ${n.warn ? 'warn' : ''}"><p>${n.text}</p></div>`).join('')}</div>
    </section>` : '';

    return `
      <header class="top rv"><div><h1>Insights</h1><p>${monthLabel(viewMonth)}</p></div>${stepper()}</header>
      ${hero}${donutHtml}${paceChart}${facts}${notesHtml}${dowChart}
      <section class="section rv" style="--i:${i++}"><div class="sec-head"><h2>Top categories</h2><span class="aside">${catList.length ? 'tap to inspect' : ''}</span></div>${topCats}</section>
      <section class="section rv" style="--i:${i++}"><div class="sec-head"><h2>Monthly trend</h2><span class="aside">spent vs saved</span></div>${trendHtml}</section>`;
  }

  /* ================= render ================= */
  const PAGES = { home: viewHome, activity: viewActivity, insights: viewInsights, goals: viewGoals, plan: viewPlan };
  function render(enter = false, dir = 0) {
    renderNav();
    document.body.dataset.view = view;
    const main = $('#main');
    main.style.setProperty('--dx', `${dir * 18}px`);
    main.classList.remove('enter');
    let html;
    try { html = PAGES[view](); }
    catch (err) {
      console.error(err);
      html = `<div class="list"><div class="empty-state"><strong>This page could not be shown</strong>Your data is safe. ${view === 'goals' ? 'A goal may have a value Nest cannot work with; open it from All goals and check its numbers.' : ''}<br><button class="primary" data-act="nav" data-view="home">Go to Home</button>${view === 'goals' && goalId ? ' <button class="secondary" data-act="goals-home">All goals</button>' : ''}</div></div>`;
    }
    main.innerHTML = html;
    lockUntil = Date.now() + 350;
    if (enter) { void main.offsetWidth; main.classList.add('enter'); }
    runCounters(main);
    try { renderSide(); } catch (err) { console.error(err); }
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
    $('#fSave').textContent = n > 0 ? `${sh.editing ? 'Save' : 'Add'} ${inrX(n)}${sh.item ? ` to ${itemName(sh.item === 'other' ? '' : sh.item)}` : ''}` : (sh.editing ? 'Save' : 'Enter an amount');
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

  const lastDayOf = k => `${k}-${pad(daysInMonth(k))}`;
  const defaultDate = () => viewMonth === thisMonth() ? todayISO() : (viewMonth > thisMonth() ? todayISO() : lastDayOf(viewMonth));
  function openSheet(itemId, entry, prefill) {
    const wasOpen = sheet.classList.contains('open');
    sh.editing = entry ? entry.id : null;
    sh.all = false;
    sh.item = entry ? (itemOf(entry.itemId) ? entry.itemId : 'other') : (itemId || chipOrder()[0]?.id || 'other');
    sh.date = entry ? entry.date : defaultDate();
    sh.amt = entry ? String(+entry.amount.toFixed(2)) : (prefill > 0 ? String(+(+prefill).toFixed(2)) : '');
    $('#fNote').value = entry ? entry.note || '' : '';
    $('#sheetTitle').textContent = entry ? 'Edit spend' : 'Add spend';
    $('#fDelete').hidden = !entry;
    $('#fItems').scrollLeft = 0;
    renderChips(); renderDate(); renderAmt(false);
    sheet.style.setProperty('--drag', '0px');
    sheet.classList.add('open');
    clearTimeout(toastTimer); $('#toast').classList.remove('show'); undoFn = null;
    sheet.setAttribute('aria-hidden', 'false');
    sheet.inert = false; $('.app').inert = true; $('.tabbar').inert = true; $('.fab').inert = true;
    setTimeout(() => { const p = $('.sheet-panel'); if (p) p.focus({ preventScroll: true }); }, 60);
    if (!wasOpen) { closingPop = false; history.pushState({ sheet: 1 }, ''); }
  }
  let closingPop = false;
  function closeSheet(fromPop) {
    if (!sheet.classList.contains('open')) return;
    sheet.classList.remove('open');
    sheet.setAttribute('aria-hidden', 'true');
    if (document.activeElement) document.activeElement.blur();
    sheet.inert = true; $('.app').inert = false; $('.tabbar').inert = false; $('.fab').inert = false;
    if (!fromPop && history.state && history.state.sheet) { closingPop = true; history.back(); }
  }
  window.addEventListener('popstate', () => { if (closingPop) { closingPop = false; return; } closeSheet(true); });

  $('#sheetForm').addEventListener('submit', e => {
    e.preventDefault();
    const amount = toNum(sh.amt);
    if (amount <= 0 || !sh.item) { const a = $('#fAmount'); a.classList.remove('shake'); void a.offsetWidth; a.classList.add('shake'); haptic(); return; }
    const itemId = sh.item, note = $('#fNote').value.trim(), date = sh.date > todayISO() ? todayISO() : sh.date;
    const existing = sh.editing && S.entries.find(x => x.id === sh.editing);
    const before = JSON.stringify(S);
    if (existing) { Object.assign(existing, { itemId, amount, note, date }); delete existing.via; }
    else S.entries.push({ id: uid(), itemId, amount, note, date, at: Date.now() });
    save();
    haptic('MEDIUM');
    closeSheet();
    viewMonth = date.slice(0, 7);
    render();
    toast(existing ? 'Spend updated' : `${inrX(amount)} added to ${itemName(itemId)}`, () => { S = JSON.parse(before); save({ force: true }); render(); });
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

  $('#fDate').addEventListener('change', e => {
    const v = e.target.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
    if (v > todayISO()) { sh.date = todayISO(); toast('Spends can only be dated today or earlier'); }
    else sh.date = v;
    renderDate();
  });
  sheet.inert = true;

  /* ================= toast ================= */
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
    change(); save({ force: true }); render();
    toast(msg, () => { S = JSON.parse(before); save({ force: true }); render(); });
  }

  /* ================= actions ================= */
  const refreshGoal = g => { const el = $('#goalTop'); if (el && g) { el.classList.add('static'); el.innerHTML = goalTop(g); runCounters(el); } renderSide(); };
  function loadBackupStatus() {
    const el = $('#backupStatus');
    if (!el || !NB) return;
    NB.status().then(r => {
      if (!el.isConnected) return;
      el.classList.remove('over-t');
      el.innerHTML = r && r.last ? `Last backup: <b>${esc(relDay(isoOf(new Date(r.last))))}, ${new Date(r.last).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</b>` : 'No backup yet. The first one runs at the next 3 pm or 3 am, or tap Back up now.';
      if (r && r.last && Date.now() - r.last > 36 * 3600e3) { el.classList.add('over-t'); el.innerHTML += '. That is over a day and a half ago: if this keeps happening, set Nest to "No restrictions" in the phone\'s battery settings.'; }
    }).catch(() => { el.textContent = 'Could not read the backup status.'; });
  }
  // Restores are checked and shown first, and the current data is backed up before it is replaced.
  let pendingRestore = null;
  function restoreFrom(raw) {
    let s; try { s = JSON.parse(raw); } catch (e) { toast('That is not a Nest backup'); return; }
    if (!valid(s)) { toast('That is not a Nest backup'); return; }
    try { s = normalize(migrate(s)); } catch (e) { toast('That backup is damaged'); return; }
    pendingRestore = s;
    if (view !== 'plan') view = 'plan';
    render();
    const c = $('.restore-confirm'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  async function snapshot() {
    if (!NB) return;
    try { await NB.backupNow({ json: JSON.stringify(S), force: true }); } catch (e) { /* best effort */ }
  }
  const refreshPlan = () => {
    const el = $('#planTotals'); if (el) { el.classList.add('static'); el.innerHTML = planTotals(); }
    ['needs', 'wants'].forEach(g => { const t = document.querySelector(`[data-gtotal="${g}"]`); if (t) t.textContent = inr(sum(S.items.filter(i => i.group === g), i => i.planned)); });
    renderSide();
  };

  const actions = {
    nav: t => go(t.dataset.view),
    prev: () => { if (viewMonth <= firstMonth()) return; viewMonth = addMonths(viewMonth, -1); selectedDow = -1; haptic(); render(true, -1); },
    next: () => { if (viewMonth < thisMonth()) { viewMonth = addMonths(viewMonth, 1); selectedDow = -1; haptic(); render(true, 1); } },
    add: t => openSheet(t.dataset.item, null, toNum(t.dataset.amt || 0)),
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
      const date = defaultDate();
      haptic('MEDIUM'); justPaid = it.id;
      withUndo(`${it.name} paid, ${inr(amount)}`, () => S.entries.push({ id: uid(), itemId: it.id, amount, note: '', date, at: Date.now(), via: 'pay' }));
    },
    unpay: t => {
      const it = itemOf(t.dataset.item); if (!it) return;
      const mine = S.entries.filter(e => e.itemId === it.id && e.date.slice(0, 7) === viewMonth);
      const viaPay = mine.filter(e => e.via === 'pay');
      if (!viaPay.length) {
        // Paid with spends typed in by hand: send the user to them instead of deleting their entries.
        filter = it.id; view = 'activity'; render(true, 1); window.scrollTo(0, 0);
        toast(`Edit ${it.name}'s spends here to change it`); return;
      }
      haptic();
      withUndo(`${it.name} marked unpaid`, () => { const ids = new Set(viaPay.map(e => e.id)); S.entries = S.entries.filter(e => !ids.has(e.id)); });
    },
    filter: t => { filter = t.dataset.f; render(); },
    'clear-search': () => { searchQ = ''; const inp = $('#actSearch'); if (inp) { inp.value = ''; inp.focus(); } const clr = $('#actClear'); if (clr) clr.hidden = true; const b = $('#actBody'); if (b) b.innerHTML = activityBody(); },
    'toggle-scope': () => { searchAll = !searchAll; haptic(); render(); },
    'pick-dow': t => { const d = +t.dataset.dow; selectedDow = selectedDow === d ? -1 : d; haptic(); render(); },
    'pick-trend': t => { const m = t.dataset.m; if (!isMonth(m) || m === viewMonth) return; const dir = m < viewMonth ? -1 : 1; viewMonth = m; selectedDow = -1; haptic(); render(true, dir); },
    'insight-filter': t => { filter = t.dataset.f; searchQ = ''; searchAll = false; view = 'activity'; haptic(); window.scrollTo(0, 0); render(true, -1); },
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
      if (month > thisMonth()) { toast('Deposits can only be for this month or earlier'); $('#depMonth').focus(); return; }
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
      if (by < thisMonth()) { toast('Pick a month from now on'); $('#ngBy').focus(); return; }
      const g = newGoal(newKind, name, Math.min(price, 1e12), by);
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
      if (!nativeReady) { toast('Still checking the copy on this phone. Try again in a moment.'); reconcile(); return; }
      t.disabled = true; t.textContent = 'Backing up...';
      try { const r = await NB.backupNow({ json: JSON.stringify(S), force: false }); haptic('MEDIUM'); toast(r && r.skipped ? 'Already backed up, nothing changed' : 'Saved to Documents/Nest'); loadBackupStatus(); }
      catch (e) { toast('Backup failed. Try again.'); }
      t.disabled = false; t.textContent = 'Back up now';
    },
    'restore-file': () => { const i = $('#restoreFile'); if (i) { i.value = ''; i.click(); } },
    'restore-confirm': async () => {
      if (!pendingRestore) return;
      const next = pendingRestore; pendingRestore = null;
      await snapshot();
      goalId = null;
      withUndo('Backup restored', () => { S = next; });
    },
    'restore-cancel': () => { pendingRestore = null; render(); },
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
      catch (e) {
        const ta = $('#backupText'), det = ta && ta.closest('details');
        if (det) det.open = true;
        if (ta) { ta.value = text; ta.focus(); ta.select(); }
        try { if (document.execCommand('copy')) toast('Backup copied'); else toast('Select the text and copy it'); } catch (_) { toast('Select the text and copy it'); }
      }
    },
    restore: () => {
      const raw = $('#backupText').value.trim();
      if (!raw) { toast('Paste a backup into the box first'); $('#backupText').focus(); return; }
      restoreFrom(raw);
    },
    reset: t => {
      if (t.dataset.armed !== '1') { t.dataset.armed = '1'; t.textContent = 'Tap again to erase all'; setTimeout(() => { t.dataset.armed = ''; t.textContent = 'Start over'; }, 4000); return; }
      snapshot().finally(() => withUndo('Started over', () => { S = defaults(); goalId = null; }));
    },
    undo: () => { if (undoFn) { const f = undoFn; undoFn = null; f(); $('#toast').classList.remove('show'); haptic(); } },
  };

  document.addEventListener('click', e => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    if (t.tagName !== 'LABEL') e.preventDefault();
    const FAST = ['key', 'pick-item', 'pick-date', 'undo', 'toggle', 'toggle-m', 'sheet-close', 'pick-goal', 'pick-kind', 'nav', 'prev', 'next', 'goals-home', 'clear-search', 'toggle-scope', 'pick-dow', 'pick-trend'];
    if (!FAST.includes(t.dataset.act) && Date.now() < lockUntil) return;
    const fn = actions[t.dataset.act];
    if (fn) fn(t, e);
  });

  // Editable fields save as you type and refresh only the numbers, so focus is never lost.
  const LIMITS = { price: [0, 1e12], downPct: [0, 100], feesPct: [0, 100], rate: [0, 50], years: [0, 40], start: [0, 1e12], monthly: [0, 1e10] };
  document.addEventListener('input', e => {
    const el = e.target, d = el.dataset;
    if (el.id === 'actSearch') {
      searchQ = el.value;
      const clr = $('#actClear'); if (clr) clr.hidden = !searchQ;
      const b = $('#actBody'); if (b) b.innerHTML = activityBody();
      return;
    }
    // Any typed edit ends the chance to undo the last action, so Undo never wipes it.
    if (undoFn && !el.closest('#sheet')) { undoFn = null; clearTimeout(toastTimer); $('#toast').classList.remove('show'); }
    if ('words' in d) { const h = el.parentElement.querySelector('.words'); const n = toNum(el.value); if (h) h.textContent = n >= 1000 ? `= ₹${lakhWords(n)}` : ''; }
    // An emptied number field is mid-edit: wait for a value instead of saving 0.
    if (el.type === 'number' && el.value === '' && (d.g || d.item || 'income' in d || d.move)) return;
    if (d.g && d.gid) {
      const g = goalOf(d.gid); if (!g) return;
      const k = d.g;
      if (k === 'name' || k === 'feesLabel') { g[k] = el.value.trim() || (k === 'name' ? kindLabel(g.kind) : 'One-time extra costs'); if (k === 'name') { const h = $('#goalName'); if (h) h.textContent = g.name; } }
      else if (k === 'kind') { if (KINDS[el.value]) g.kind = el.value; }
      else if (k === 'by') { if (!/^\d{4}-\d{2}$/.test(el.value)) return; g.by = el.value; }
      else { const [lo, hi] = LIMITS[k] || [0, 1e12]; g[k] = Math.min(Math.max(toNum(el.value), lo), hi); }
      save({ soft: true }); refreshGoal(g);
      const kl = $('#goalKind'); if (kl) { kl.textContent = kindLabel(g.kind); kl.hidden = g.name.trim().toLowerCase() === kindLabel(g.kind).toLowerCase(); }
      const mini = $('#goalMini'); if (mini) mini.textContent = goalMini(g);
    } else if ('income' in d) {
      const row = S.incomes.find(r => r.from === d.from); if (!row) return;
      if (d.k === 'amount') row.amount = Math.max(toNum(el.value), 0);
      else {
        if (!/^\d{4}-\d{2}$/.test(el.value)) return;
        if (S.incomes.some(r => r !== row && r.from === el.value)) { toast(`There is already a salary line for ${monthLabel(el.value)}`); return; }
        row.from = el.value;
        $$('[data-from]', el.closest('.inc')).forEach(x => { x.dataset.from = el.value; });
      }
      save({ soft: true }); refreshPlan();
    } else if (d.move) {
      const g = goalOf(d.gid); const m = g && g.moves.find(x => x.id === d.move); if (!m) return;
      if (d.k === 'amount') m.amount = Math.min(Math.max(toNum(el.value), 0), 1e12);
      else if (/^\d{4}-\d{2}$/.test(el.value)) { if (el.value > thisMonth()) { toast('Deposits can only be for this month or earlier'); return; } m.month = el.value; } else return;
      save({ soft: true }); refreshGoal(g);
      const t = $('#depTotal'); if (t) t.textContent = inr(sum(g.moves, x => x.amount));
    } else if (d.item && d.k) {
      const it = itemOf(d.item); if (!it) return;
      if (d.k === 'name') { it.name = el.value.trim() || 'Untitled'; const a = el.parentElement.querySelector('[data-k="planned"]'); if (a) a.setAttribute('aria-label', `Monthly amount for ${it.name}`); }
      else if (d.k === 'planned') it.planned = Math.min(Math.max(toNum(el.value), 0), 1e10);
      save({ soft: true }); refreshPlan();
    }
  });

  // Physical keyboard for the amount pad, Activity search, and interactive SVG charts
  document.addEventListener('keydown', e => {
    const ae = document.activeElement;
    if (!sheet.classList.contains('open')) {
      if (e.key === 'Escape' && ae && ae.id === 'actSearch' && searchQ) { e.preventDefault(); actions['clear-search'](); return; }
      if ((e.key === 'Enter' || e.key === ' ') && ae && ae.classList && ae.classList.contains('c-hit') && ae.dataset.act) {
        e.preventDefault(); const fn = actions[ae.dataset.act]; if (fn) fn(ae, e);
      }
      return;
    }
    if (e.key === 'Escape') { closeSheet(); return; }
    if (ae && (ae.id === 'fNote' || ae.id === 'fDate')) return;
    if (e.key === 'Enter' && ae && ae.tagName === 'BUTTON' && ae.type === 'button') return;
    if (/^[0-9.]$/.test(e.key)) { e.preventDefault(); pressKey(e.key); }
    else if (e.key === 'Backspace') { e.preventDefault(); pressKey('back'); }
    else if (e.key === 'Enter') { e.preventDefault(); $('#sheetForm').requestSubmit(); }
  });

  /* ================= Android integration ================= */
  function handleLink(url) {
    if (!url || !/^(nest:\/\/add|#add$)/.test(url)) return;
    if (sheet.classList.contains('open')) return;
    view = 'home'; viewMonth = thisMonth(); render(true);
    setTimeout(() => openSheet(), 150);
  }
  const hashLink = () => { if (location.hash === '#add') { history.replaceState(null, '', location.pathname + location.search); setTimeout(() => handleLink('#add'), 200); } };
  hashLink();
  window.addEventListener('hashchange', hashLink);
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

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
    App.addListener('resume', () => { if (!sheet.classList.contains('open')) render(); if (!nativeReady) reconcile(); else autoBackup(); });
    App.addListener('pause', () => mirror());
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

  document.addEventListener('visibilitychange', () => { if (document.hidden) mirror(); });

  // Shrink the Add spend button while scrolling down, bring it back on the way up.
  let lastY = 0;
  window.addEventListener('scroll', () => {
    const y = window.scrollY;
    if (Math.abs(y - lastY) < 8) return;
    document.body.classList.toggle('scrolled', y > lastY && y > 120);
    lastY = y;
  }, { passive: true });

  // If the scheduled backup was skipped (battery savers often do this), catch up when the app opens.
  function autoBackup() {
    if (!NB || !nativeReady || fellBack) return;
    NB.status().then(r => {
      if (r && r.last && Date.now() - r.last < 13 * 3600e3) return;
      return NB.backupNow({ json: JSON.stringify(S) }).then(() => { if (view === 'plan') loadBackupStatus(); });
    }).catch(() => {});
  }
  // Compare with the phone's own copy before anything is written to it, and keep whichever is newer.
  // If reading the phone copy fails while local data is missing, nothing is written to it this session.
  async function reconcile() {
    if (!NB || nativeReady) return;
    let read = false;
    try {
      const r = await NB.loadState();
      read = true;
      let n = null;
      if (r && r.json) { try { n = JSON.parse(r.json); } catch (e) { n = null; } }
      if (n && valid(n)) {
        n = normalize(migrate(n));
        if (bootFellBack || n.savedAt > (S.savedAt || 0)) {
          // Keep any spends added in the moments before this check finished.
          const known = new Set(n.entries.map(e => e.id));
          const fresh = S.entries.filter(e => !known.has(e.id) && (e.at || 0) >= bootAt);
          S = n; S.entries.push(...fresh);
          fellBack = false; persistLocal(); render();
          if (bootFellBack) toast('Your data was restored from the copy on this phone');
        }
      }
    } catch (e) { read = false; }
    if (!read && bootFellBack) return;   // try again next time the app comes back
    nativeReady = true;
    if (!fellBack) mirror();
    autoBackup();
  }

  render(true);
  reconcile();
})();
