(() => {
  'use strict';

  /* ================= helpers ================= */
  const KEY = 'nest.v1';
  const $ = (s, r = document) => r.querySelector(s);
  const uid = () => Math.random().toString(36).slice(2, 10);
  const pad = n => String(n).padStart(2, '0');
  const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const thisMonth = () => todayISO().slice(0, 7);
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const mIdx = k => { const [y, m] = k.split('-').map(Number); return y * 12 + m - 1; };
  const mKey = i => `${Math.floor(i / 12)}-${pad(i % 12 + 1)}`;
  const addMonths = (k, n) => mKey(mIdx(k) + n);
  const monthLabel = k => `${MONTHS[+k.slice(5) - 1]} ${k.slice(0, 4)}`;
  const monthShort = k => `${MONTHS[+k.slice(5) - 1].slice(0, 3)} ${k.slice(0, 4)}`;
  const dayLabel = iso => {
    const d = new Date(iso + 'T00:00:00');
    return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  };
  const inr = n => (n < 0 ? '-' : '') + '₹' + Math.round(Math.abs(n)).toLocaleString('en-IN');
  const big = n => n >= 1e7 ? `₹${+(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `₹${+(n / 1e5).toFixed(2)}L` : inr(n);
  const pct = (a, b) => b > 0 ? Math.round(a / b * 100) : 0;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toNum = v => { const n = parseFloat(String(v).replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const dur = m => {
    if (m <= 0) return '0 months';
    const y = Math.floor(m / 12), r = m % 12;
    return [y ? plural(y, 'year') : '', r ? plural(r, 'month') : ''].filter(Boolean).join(' ');
  };

  /* ================= state ================= */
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
      goal: { price: 7500000, downPct: 20, feesPct: 7, target: addMonths(thisMonth(), 36), rate: 8.5, years: 20 },
    };
  };

  const valid = s => s && s.version === 1 && Array.isArray(s.items) && Array.isArray(s.entries) && s.fund && s.goal && Array.isArray(s.incomes);

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) { const s = JSON.parse(raw); if (valid(s)) return s; }
    } catch (e) { /* fall through to defaults */ }
    return defaults();
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); }
    catch (e) { toast('Could not save on this device'); }
  }

  let S = load();
  save();
  let view = 'month';
  let viewMonth = thisMonth();

  /* ================= maths ================= */
  const incomeFor = k => {
    const sorted = [...S.incomes].sort((a, b) => a.from.localeCompare(b.from));
    let amt = sorted[0] ? sorted[0].amount : 0;
    for (const r of sorted) if (r.from <= k) amt = r.amount;
    return amt;
  };
  const plannedTotal = () => S.items.reduce((a, i) => a + i.planned, 0);
  const itemName = id => (S.items.find(i => i.id === id) || {}).name || 'Other';

  function stats(month) {
    const es = S.entries.filter(e => e.date.slice(0, 7) === month);
    const ids = new Set(S.items.map(i => i.id));
    const by = {};
    let other = 0, spent = 0;
    for (const e of es) {
      spent += e.amount;
      if (ids.has(e.itemId)) by[e.itemId] = (by[e.itemId] || 0) + e.amount; else other += e.amount;
    }
    let planned = 0, committed = other, left = 0;
    const over = [];
    const groups = { needs: { planned: 0, spent: 0 }, wants: { planned: 0, spent: 0 } };
    for (const it of S.items) {
      const s = by[it.id] || 0;
      planned += it.planned;
      committed += Math.max(s, it.planned);
      left += Math.max(it.planned - s, 0);
      groups[it.group].planned += it.planned;
      groups[it.group].spent += s;
      if (s > it.planned) over.push({ it, by: s - it.planned });
    }
    const income = incomeFor(month);
    return { es, by, other, spent, planned, committed, left, over, groups, income, onTrack: income - committed };
  }

  function house() {
    const g = S.goal;
    const down = g.price * g.downPct / 100;
    const fees = g.price * g.feesPct / 100;
    const need = down + fees;
    const fund = S.fund.start + S.fund.moves.reduce((a, m) => a + m.amount, 0);
    const remaining = Math.max(need - fund, 0);

    let rate, basis;
    if (S.fund.moves.length) {
      const months = S.fund.moves.map(m => m.month).sort();
      const span = mIdx(months[months.length - 1]) - mIdx(months[0]) + 1;
      rate = S.fund.moves.reduce((a, m) => a + m.amount, 0) / span;
      basis = `your average of ${inr(rate)} a month into the fund`;
    } else {
      rate = incomeFor(thisMonth()) - plannedTotal();
      basis = `your planned savings of ${inr(rate)} a month`;
    }
    const monthsToGo = remaining === 0 ? 0 : rate > 0 ? Math.ceil(remaining / rate) : Infinity;
    const reach = Number.isFinite(monthsToGo) ? addMonths(thisMonth(), monthsToGo) : null;
    const monthsLeft = Math.max(mIdx(g.target) - mIdx(thisMonth()), 0);
    const needPerMonth = remaining / Math.max(monthsLeft, 1);
    const slack = Number.isFinite(monthsToGo) ? monthsLeft - monthsToGo : -Infinity;

    const P = Math.max(g.price - down, 0), r = g.rate / 1200, n = Math.round(g.years * 12);
    const emi = n > 0 ? (r > 0 ? P * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1) : P / n) : 0;
    const totalInterest = emi * n - P;

    return { down, fees, need, fund, remaining, rate, basis, monthsToGo, reach, monthsLeft, needPerMonth, slack, loan: P, emi, totalInterest };
  }

  /* ================= counters ================= */
  const shown = {};
  const reduceMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const num = (n, key, fmt = 'inr') => `<span class="num" data-count="${n}" data-key="${key}" data-fmt="${fmt}">${fmt === 'big' ? big(n) : inr(n)}</span>`;
  function runCounters(root) {
    root.querySelectorAll('[data-count]').forEach(el => {
      const key = el.dataset.key, to = +el.dataset.count, f = el.dataset.fmt === 'big' ? big : inr;
      const from = key in shown ? shown[key] : 0;
      shown[key] = to;
      if (from === to || reduceMotion()) { el.textContent = f(to); return; }
      const t0 = performance.now(), d = 700;
      const step = now => {
        const p = Math.min((now - t0) / d, 1);
        el.textContent = f(from + (to - from) * (1 - Math.pow(1 - p, 3)));
        if (p < 1) requestAnimationFrame(step);
      };
      el.textContent = f(from);
      requestAnimationFrame(step);
    });
  }

  /* ================= views ================= */
  const NAV = [['month', 'Month'], ['log', 'Log'], ['house', 'House'], ['budget', 'Budget'], ['history', 'History']];

  function renderNav() {
    document.querySelectorAll('[data-nav]').forEach(n => {
      n.innerHTML = NAV.map(([v, l]) => `<button data-act="nav" data-view="${v}" ${v === view ? 'aria-current="page"' : ''}>${l}</button>`).join('');
    });
  }

  const monthHead = (title, sub) => `
    <header class="view-head reveal">
      <div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>
      <div class="stepper">
        <button data-act="prev" aria-label="Previous month">‹</button>
        <button data-act="next" aria-label="Next month" ${viewMonth >= thisMonth() ? 'disabled' : ''}>›</button>
      </div>
    </header>`;

  function viewMonthPage() {
    const st = stats(viewMonth);
    const isNow = viewMonth === thisMonth();
    let i = 1;
    const group = (g, title) => {
      const items = S.items.filter(x => x.group === g);
      const gs = st.groups[g];
      return `
      <section class="group reveal" style="--i:${i++}">
        <div class="group-head"><h2>${title}</h2><span class="num">${inr(gs.spent)} of ${inr(gs.planned)}</span></div>
        <ul class="rows">${items.map(it => {
          const s = st.by[it.id] || 0;
          const overBy = s - it.planned;
          const w = Math.min(it.planned > 0 ? s / it.planned * 100 : (s > 0 ? 100 : 0), 100);
          const cls = overBy > 0 ? 'is-over' : (s >= it.planned && s > 0 ? 'is-full' : '');
          const fig = overBy > 0 ? `<b>${inr(s)}</b>, ${inr(overBy)} over` : `<b>${inr(s)}</b> of ${inr(it.planned)}`;
          let side = '';
          if (it.fixed) side = s >= it.planned && s > 0 ? `<span class="chip done">Paid</span>` : `<button class="chip go" data-act="pay" data-item="${it.id}">Pay ${inr(it.planned - s)}</button>`;
          return `<li class="row ${cls} reveal" style="--i:${i++}">
            <button class="row-main" data-act="add" data-item="${it.id}" aria-label="Add spend to ${esc(it.name)}">
              <span class="row-name">${esc(it.name)}</span>
              <span class="row-fig">${fig}</span>
              <span class="bar"><i style="--w:${w}%"></i></span>
            </button>${side}
          </li>`;
        }).join('')}</ul>
      </section>`;
    };

    const moved = S.fund.moves.filter(m => m.month === viewMonth).reduce((a, m) => a + m.amount, 0);
    const suggest = Math.max(st.onTrack - moved, 0);
    const fundPanel = `
      <section class="panel reveal" style="--i:${i++}">
        <h2>House fund for ${MONTHS[+viewMonth.slice(5) - 1]}</h2>
        <p>${moved > 0 ? `You have moved ${inr(moved)} into the house fund from this month.` : `Once the month's money has settled, move what you saved into the house fund.`}
        ${suggest > 0 ? ` On current numbers that is about ${inr(suggest)}${moved > 0 ? ' more' : ''}.` : ''}</p>
        <div class="inline-form">
          <input id="moveAmt" type="number" inputmode="decimal" min="1" value="${suggest > 0 ? Math.round(suggest) : ''}" placeholder="Amount" aria-label="Amount to move">
          <button class="primary" data-act="move">Move to house fund</button>
        </div>
      </section>`;

    const overNote = st.over.length ? `<div class="note reveal">Over budget on ${st.over.map(o => `${esc(o.it.name)} by ${inr(o.by)}`).join(', ')}. That comes straight out of savings.</div>` : '';
    const otherRow = st.other > 0 ? `<section class="group reveal"><div class="group-head"><h2>Unplanned</h2><span class="num">${inr(st.other)}</span></div></section>` : '';

    return `
      ${monthHead(monthLabel(viewMonth), isNow ? 'Tap a line to log a spend against it.' : 'A past month. You can still add or remove spends.')}
      <section class="stats reveal">
        <div class="stat"><span class="label">Take-home</span><span class="fig">${num(st.income, 'm-inc')}</span></div>
        <div class="stat"><span class="label">Spent</span><span class="fig">${num(st.spent, 'm-spent')}</span><small>${pct(st.spent, st.planned)}% of plan</small></div>
        <div class="stat"><span class="label">Still planned</span><span class="fig">${num(st.left, 'm-left')}</span></div>
        <div class="stat key"><span class="label">On track to save</span><span class="fig">${num(st.onTrack, 'm-save')}</span><small>${pct(st.onTrack, st.income)}% of take-home</small></div>
      </section>
      ${overNote}
      ${group('needs', 'Needs')}
      ${group('wants', 'Wants')}
      ${otherRow}
      ${fundPanel}`;
  }

  function viewLog() {
    const st = stats(viewMonth);
    const days = {};
    [...st.es].sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at).forEach(e => (days[e.date] = days[e.date] || []).push(e));
    const keys = Object.keys(days);
    let i = 1;
    const body = keys.length ? keys.map(d => `
      <section class="day reveal" style="--i:${i++}">
        <h3>${dayLabel(d)}</h3>
        ${days[d].map(e => `<div class="entry">
          <button class="entry-btn" data-act="edit-entry" data-id="${e.id}" aria-label="Edit this spend">
            <span class="entry-text">${esc(itemName(e.itemId))}${e.note ? `<span>${esc(e.note)}</span>` : ''}</span>
            <span class="num">${inr(e.amount)}</span>
          </button>
          <button class="x" data-act="del-entry" data-id="${e.id}" aria-label="Delete">Delete</button>
        </div>`).join('')}
      </section>`).join('') : `<p class="empty reveal">Nothing logged in ${monthLabel(viewMonth)} yet.</p>`;
    return monthHead(`Log`, `Tap a spend to edit it. ${monthLabel(viewMonth)}, ${st.es.length === 1 ? '1 entry' : `${st.es.length} entries`}, ${inr(st.spent)} in all`) + body;
  }

  function houseOut() {
    const h = house(), g = S.goal;
    const w = Math.min(pct(h.fund, h.need), 100);
    let status;
    if (h.remaining === 0) status = `<span class="ahead">You have the full amount.</span>`;
    else if (!h.reach) status = `<span class="behind">At this rate you never get there. Savings need to be above zero.</span>`;
    else if (h.slack >= 0) status = `<span class="ahead">${h.slack === 0 ? 'Right on your target' : `${dur(h.slack)} ahead of your target`}.</span>`;
    else status = `<span class="behind">${dur(-h.slack)} behind your target.</span>`;
    const emiShare = pct(h.emi, incomeFor(thisMonth()));
    return `
      <div class="goal-big reveal">
        <span class="label">House fund</span>
        <span class="fig">${num(h.fund, 'h-fund', 'big')}</span>
        <span class="of">of ${big(h.need)} needed in cash</span>
        <div class="meter"><i style="--w:${w}%"></i></div>
        <div>${status}</div>
      </div>
      <div class="facts reveal" style="--i:1">
        <div class="fact"><span class="label">Down payment</span><span class="fig">${big(h.down)}</span><small>${g.downPct}% of ${big(g.price)}</small></div>
        <div class="fact"><span class="label">Stamp duty and registration</span><span class="fig">${big(h.fees)}</span><small>${g.feesPct}%, banks do not lend this</small></div>
        <div class="fact"><span class="label">You get there</span><span class="fig">${h.remaining === 0 ? 'Now' : h.reach ? monthShort(h.reach) : 'Never'}</span><small>${h.remaining === 0 ? '' : h.reach ? `in ${dur(h.monthsToGo)}, at ${h.basis}` : ''}</small></div>
        <div class="fact"><span class="label">To hit ${monthShort(g.target)}</span><span class="fig">${inr(h.needPerMonth)}</span><small>a month from now on</small></div>
        <div class="fact"><span class="label">Home loan</span><span class="fig">${big(h.loan)}</span><small>${g.rate}% for ${plural(g.years, 'year')}</small></div>
        <div class="fact"><span class="label">EMI</span><span class="fig ${emiShare > 40 ? 'behind' : ''}">${inr(h.emi)}</span><small>${emiShare}% of today's take-home, ${big(h.totalInterest)} interest overall</small></div>
      </div>`;
  }

  function viewHouse() {
    const g = S.goal;
    const moves = [...S.fund.moves].sort((a, b) => b.date.localeCompare(a.date));
    const f = (key, label, type, attrs = '') => `<label class="field"><span>${label}</span><input type="${type}" data-goal="${key}" value="${esc(g[key])}" ${attrs}></label>`;
    return `
      <header class="view-head reveal"><div><h1>House</h1><p>Edit the numbers below. Everything updates as you go.</p></div></header>
      <div id="houseOut">${houseOut()}</div>
      <section class="panel reveal" style="--i:2">
        <h2>Your target</h2>
        <p>Rough numbers are fine. Change them whenever the plan firms up.</p>
        <div class="form-grid">
          ${f('price', 'House price (₹)', 'number', 'inputmode="numeric" min="0" step="100000"')}
          ${f('downPct', 'Down payment (%)', 'number', 'inputmode="decimal" min="0" max="100" step="1"')}
          ${f('feesPct', 'Stamp duty and registration (%)', 'number', 'inputmode="decimal" min="0" max="20" step="0.5"')}
          ${f('target', 'Buy by', 'month')}
          ${f('rate', 'Loan rate (% a year)', 'number', 'inputmode="decimal" min="0" max="20" step="0.05"')}
          ${f('years', 'Loan tenure (years)', 'number', 'inputmode="numeric" min="1" max="30" step="1"')}
          <label class="field"><span>Already saved for it (₹)</span><input type="number" inputmode="numeric" min="0" data-fundstart value="${S.fund.start}"></label>
        </div>
      </section>
      <section class="group reveal" style="--i:3">
        <div class="group-head"><h2>Moved into the fund</h2><span class="num" id="movesTotal">${inr(S.fund.moves.reduce((a, m) => a + m.amount, 0))}</span></div>
        ${moves.length ? moves.map(m => `<div class="move-row">
          <label class="field"><span>Saved in</span><input type="month" value="${m.month}" data-move="${m.id}" data-k="month"></label>
          <label class="field"><span>Amount (₹)</span><input type="number" inputmode="numeric" min="0" value="${m.amount}" data-move="${m.id}" data-k="amount"></label>
          <button class="x" data-act="del-move" data-id="${m.id}">Delete</button>
        </div>`).join('') : `<p class="empty">Nothing moved yet. Use the house fund box at the bottom of the Month page.</p>`}
      </section>`;
  }

  function budgetTotals() {
    const n = S.items.filter(i => i.group === 'needs').reduce((a, i) => a + i.planned, 0);
    const w = S.items.filter(i => i.group === 'wants').reduce((a, i) => a + i.planned, 0);
    const inc = incomeFor(thisMonth());
    const save = inc - n - w;
    return `
      <div class="split"><i class="n" style="width:${Math.min(pct(n, inc), 100)}%"></i><i class="w" style="width:${Math.min(pct(w, inc), 100 - Math.min(pct(n, inc), 100))}%"></i></div>
      <div class="legend">
        <span>Needs <b>${inr(n)}</b> ${pct(n, inc)}%</span>
        <span>Wants <b>${inr(w)}</b> ${pct(w, inc)}%</span>
        <span>Left to save <b class="${save < 0 ? 'behind' : ''}">${inr(save)}</b> ${pct(save, inc)}%</span>
      </div>`;
  }

  function viewBudget() {
    const group = (g, title, i) => {
      const items = S.items.filter(x => x.group === g);
      const total = items.reduce((a, x) => a + x.planned, 0);
      return `<section class="group reveal" style="--i:${i}">
        <div class="group-head"><h2>${title}</h2><span class="num" data-gtotal="${g}">${inr(total)}</span></div>
        ${items.map(it => `<div class="edit-row">
          <input type="text" value="${esc(it.name)}" data-item="${it.id}" data-k="name" aria-label="Name">
          <input type="number" inputmode="numeric" min="0" value="${it.planned}" data-item="${it.id}" data-k="planned" aria-label="Monthly amount for ${esc(it.name)}">
          <select data-item="${it.id}" data-k="group" aria-label="Group for ${esc(it.name)}"><option value="needs" ${it.group === 'needs' ? 'selected' : ''}>Need</option><option value="wants" ${it.group === 'wants' ? 'selected' : ''}>Want</option></select>
          <label class="fixed-toggle"><input type="checkbox" ${it.fixed ? 'checked' : ''} data-item="${it.id}" data-k="fixed">Fixed</label>
          <button class="x" data-act="del-item" data-id="${it.id}" aria-label="Remove ${esc(it.name)}">Remove</button>
        </div>`).join('')}
        <button class="link" data-act="add-item" data-group="${g}">Add a line to ${title.toLowerCase()}</button>
      </section>`;
    };
    return `
      <header class="view-head reveal"><div><h1>Budget</h1><p>Your monthly plan. Every field here can be changed. Fixed lines get a one-tap Pay button on the Month page.</p></div></header>
      <section class="panel reveal" style="--i:1">
        <h2>Take-home</h2>
        <p>Add a line when your salary changes. Each amount applies from its month until the next line.</p>
        ${[...S.incomes].sort((a, b) => a.from.localeCompare(b.from)).map((r, i) => `<div class="income-row">
          <label class="field"><span>From</span><input type="month" value="${r.from}" data-income="${i}" data-k="from" data-from="${r.from}"></label>
          <label class="field"><span>Monthly (₹)</span><input type="number" inputmode="numeric" min="0" value="${r.amount}" data-income="${i}" data-k="amount" data-from="${r.from}"></label>
          ${S.incomes.length > 1 ? `<button class="x" data-act="del-income" data-from="${r.from}">Remove</button>` : '<span></span>'}
        </div>`).join('')}
        <button class="link" data-act="add-income">Add a salary change</button>
        <div id="budgetTotals">${budgetTotals()}</div>
      </section>
      ${group('needs', 'Needs', 2)}
      ${group('wants', 'Wants', 3)}
      <section class="panel reveal" style="--i:4">
        <h2>Backup</h2>
        <p>Your data lives only on this phone. Copy a backup now and then and keep it somewhere safe, like a note to yourself. Paste one in to restore it.</p>
        <div class="inline-form" style="margin-bottom:10px">
          <button class="secondary" data-act="copy-backup">Copy backup</button>
          <button class="secondary" data-act="restore">Restore from pasted text</button>
          <button class="secondary danger" data-act="reset">Start over</button>
        </div>
        <textarea id="backupText" placeholder="Paste a backup here, then tap Restore" aria-label="Backup text"></textarea>
      </section>`;
  }

  function viewHistory() {
    const firsts = [S.created, ...S.entries.map(e => e.date.slice(0, 7)), ...S.fund.moves.map(m => m.month)].sort();
    const start = Math.max(mIdx(firsts[0]), mIdx(thisMonth()) - 23);
    const months = [];
    for (let k = mIdx(thisMonth()); k >= start; k--) months.push(mKey(k));
    const rows = months.map((m, i) => {
      const st = stats(m);
      const inc = st.income || 1;
      const n = st.groups.needs.spent, w = st.groups.wants.spent, o = st.other;
      const actualSaved = st.income - st.spent;
      const isNow = m === thisMonth();
      const saved = isNow ? st.onTrack : actualSaved;
      const moved = S.fund.moves.filter(x => x.month === m).reduce((a, x) => a + x.amount, 0);
      const top = Object.entries(st.by).sort((a, b) => b[1] - a[1]).slice(0, 4);
      return `<div class="hrow reveal" style="--i:${i}">
        <button data-act="toggle-h" aria-expanded="false">
          <span>${monthShort(m)}</span>
          <span class="hbar" style="--i:${i}"><i class="n" style="width:${Math.min(n / inc * 100, 100)}%"></i><i class="w" style="width:${Math.min(w / inc * 100, 100)}%"></i><i class="o" style="width:${Math.min(o / inc * 100, 100)}%"></i></span>
          <span class="num">${inr(saved)}<small>${isNow ? 'on track' : 'saved'}, ${pct(saved, st.income)}%</small></span>
        </button>
        <div class="hdetail"><div><ul>
          <li>Needs spent<b>${inr(n)}</b></li>
          <li>Wants spent<b>${inr(w)}</b></li>
          ${o ? `<li>Unplanned<b>${inr(o)}</b></li>` : ''}
          <li>Moved to house fund<b>${inr(moved)}</b></li>
          ${top.length ? `<li style="padding-top:8px">Biggest lines</li>` + top.map(([id, v]) => `<li>${esc(itemName(id))}<b>${inr(v)}</b></li>`).join('') : ''}
        </ul></div></div>
      </div>`;
    }).join('');
    return `
      <header class="view-head reveal"><div><h1>History</h1><p>Bars show spending as a share of take-home: needs, then wants. The rest was saved. Past months count only what you logged.</p></div></header>
      <section>${rows}</section>`;
  }

  function renderSide() {
    const side = $('#side');
    if (!side || getComputedStyle(side).display === 'none') return;
    const h = house(), st = stats(thisMonth());
    side.innerHTML = `
      <section>
        <h2>This month</h2>
        <span class="fig">${num(st.onTrack, 's-save')}</span>
        <p>on track to save, ${pct(st.onTrack, st.income)}% of take-home</p>
        <dl>
          <dt>Spent so far</dt><dd>${inr(st.spent)}</dd>
          <dt>Still planned</dt><dd>${inr(st.left)}</dd>
          ${st.over.length ? `<dt>Over budget</dt><dd class="behind">${inr(st.over.reduce((a, o) => a + o.by, 0))}</dd>` : ''}
        </dl>
      </section>
      <section>
        <h2>House</h2>
        <span class="fig">${num(h.fund, 's-fund', 'big')}</span>
        <p>of ${big(h.need)} cash needed</p>
        <div class="meter"><i style="--w:${Math.min(pct(h.fund, h.need), 100)}%"></i></div>
        <dl>
          <dt>You get there</dt><dd>${h.remaining === 0 ? 'Now' : h.reach ? monthShort(h.reach) : 'Never'}</dd>
          <dt>Target</dt><dd>${monthShort(S.goal.target)}</dd>
          <dt>EMI after</dt><dd>${inr(h.emi)}</dd>
        </dl>
      </section>`;
    runCounters(side);
  }

  function render(enter = false) {
    renderNav();
    document.body.dataset.view = view;
    const main = $('#main');
    const pages = { month: viewMonthPage, log: viewLog, house: viewHouse, budget: viewBudget, history: viewHistory };
    main.innerHTML = pages[view]();
    main.classList.toggle('enter', enter);
    runCounters(main);
    renderSide();
  }

  /* ================= sheet ================= */
  const sheet = $('#sheet');
  let editingId = null;
  function openSheet(itemId, entry) {
    editingId = entry ? entry.id : null;
    const sel = $('#fItem');
    const opt = g => S.items.filter(i => i.group === g).map(i => `<option value="${i.id}">${esc(i.name)}</option>`).join('');
    sel.innerHTML = `<optgroup label="Needs">${opt('needs')}</optgroup><optgroup label="Wants">${opt('wants')}</optgroup><option value="other">Other, not in the plan</option>`;
    sel.value = itemId || (S.items.find(i => i.name.toLowerCase().includes('eating')) || S.items[0] || { id: 'other' }).id;
    const t = todayISO();
    $('#fDate').value = viewMonth === thisMonth() ? t : `${viewMonth}-01`;
    $('#fDate').max = t;
    $('#fAmount').value = entry ? entry.amount : '';
    $('#fNote').value = entry ? entry.note || '' : '';
    if (entry) { sel.value = S.items.some(i => i.id === entry.itemId) ? entry.itemId : 'other'; $('#fDate').value = entry.date; }
    $('#sheetTitle').textContent = entry ? 'Edit spend' : 'Add spend';
    $('#fDelete').hidden = !entry;
    sheet.classList.add('open');
    sheet.setAttribute('aria-hidden', 'false');
    setTimeout(() => $('#fAmount').focus(), 80);
  }
  function closeSheet() {
    sheet.classList.remove('open');
    sheet.setAttribute('aria-hidden', 'true');
    document.activeElement && document.activeElement.blur();
  }
  $('#sheetForm').addEventListener('submit', e => {
    e.preventDefault();
    const amount = toNum($('#fAmount').value);
    const date = $('#fDate').value;
    if (amount <= 0) { $('#fAmount').focus(); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { $('#fDate').focus(); return; }
    const itemId = $('#fItem').value, note = $('#fNote').value.trim();
    const existing = editingId && S.entries.find(x => x.id === editingId);
    if (existing) Object.assign(existing, { itemId, amount, note, date });
    else S.entries.push({ id: uid(), itemId, amount, note, date, at: Date.now() });
    save();
    closeSheet();
    viewMonth = date.slice(0, 7);
    render();
    toast(existing ? 'Spend updated' : `${inr(amount)} added to ${itemName(itemId)}`);
  });

  /* ================= toast with undo ================= */
  let toastTimer, undoFn = null;
  function toast(msg, undo) {
    const t = $('#toast');
    undoFn = undo || null;
    t.innerHTML = esc(msg) + (undo ? '<button data-act="undo">Undo</button>' : '');
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.classList.remove('show'); undoFn = null; }, undo ? 5000 : 2200);
  }
  const snapshot = () => JSON.stringify(S);
  const withUndo = (msg, change) => {
    const before = snapshot();
    change();
    save();
    render();
    toast(msg, () => { S = JSON.parse(before); save(); render(); });
  };

  /* ================= actions ================= */
  const actions = {
    nav: t => { view = t.dataset.view; if (view === 'month' || view === 'log') { /* keep viewMonth */ } render(true); window.scrollTo(0, 0); },
    prev: () => { viewMonth = addMonths(viewMonth, -1); render(true); },
    next: () => { if (viewMonth < thisMonth()) { viewMonth = addMonths(viewMonth, 1); render(true); } },
    add: t => openSheet(t.dataset.item),
    'sheet-close': closeSheet,
    'edit-entry': t => { const e = S.entries.find(x => x.id === t.dataset.id); if (e) openSheet(e.itemId, e); },
    'sheet-delete': () => { const id = editingId; closeSheet(); if (id) withUndo('Spend deleted', () => { S.entries = S.entries.filter(e => e.id !== id); }); },
    'add-income': () => {
      let from = thisMonth();
      while (S.incomes.some(r => r.from === from)) from = addMonths(from, 1);
      S.incomes.push({ from, amount: incomeFor(from) });
      save(); render();
    },
    'del-income': t => withUndo('Salary line removed', () => { S.incomes = S.incomes.filter(r => r.from !== t.dataset.from); }),
    pay: t => {
      const it = S.items.find(i => i.id === t.dataset.item);
      if (!it) return;
      const paid = stats(viewMonth).by[it.id] || 0;
      const amount = Math.max(it.planned - paid, 0);
      if (!amount) return;
      const date = viewMonth === thisMonth() ? todayISO() : `${viewMonth}-01`;
      withUndo(`${it.name} marked paid, ${inr(amount)}`, () => S.entries.push({ id: uid(), itemId: it.id, amount, note: '', date, at: Date.now() }));
    },
    'del-entry': t => withUndo('Spend deleted', () => { S.entries = S.entries.filter(e => e.id !== t.dataset.id); }),
    move: () => {
      const amount = toNum($('#moveAmt').value);
      if (amount <= 0) { $('#moveAmt').focus(); return; }
      withUndo(`${inr(amount)} moved to the house fund`, () => S.fund.moves.push({ id: uid(), amount, month: viewMonth, date: todayISO() }));
    },
    'del-move': t => withUndo('Removed from the fund', () => { S.fund.moves = S.fund.moves.filter(m => m.id !== t.dataset.id); }),
    'add-item': t => {
      S.items.push({ id: uid(), name: 'New line', group: t.dataset.group, planned: 0, fixed: false });
      save(); render();
      const inputs = document.querySelectorAll(`[data-k="name"]`);
      const last = [...inputs].find(x => x.dataset.item === S.items[S.items.length - 1].id);
      if (last) { last.focus(); last.select(); }
    },
    'del-item': t => {
      const it = S.items.find(i => i.id === t.dataset.id);
      if (!it) return;
      withUndo(`${it.name} removed. Its past spends now show as unplanned.`, () => { S.items = S.items.filter(i => i.id !== it.id); });
    },
    'copy-backup': async () => {
      const text = JSON.stringify(S);
      try { await navigator.clipboard.writeText(text); toast('Backup copied'); }
      catch (e) { const ta = $('#backupText'); ta.value = text; ta.select(); try { document.execCommand('copy'); toast('Backup copied'); } catch (_) { toast('Select the text and copy it'); } }
    },
    restore: () => {
      const raw = $('#backupText').value.trim();
      if (!raw) { toast('Paste a backup into the box first'); return; }
      let s; try { s = JSON.parse(raw); } catch (e) { toast('That does not look like a Nest backup'); return; }
      if (!valid(s)) { toast('That does not look like a Nest backup'); return; }
      withUndo('Backup restored', () => { S = s; });
    },
    reset: t => {
      if (t.dataset.armed !== '1') { t.dataset.armed = '1'; t.textContent = 'Tap again to erase everything'; setTimeout(() => { t.dataset.armed = ''; t.textContent = 'Start over'; }, 4000); return; }
      withUndo('Started over', () => { S = defaults(); });
    },
    'toggle-h': t => { const row = t.parentElement; const open = row.classList.toggle('open'); t.setAttribute('aria-expanded', open); },
    undo: () => { if (undoFn) { const f = undoFn; undoFn = null; f(); $('#toast').classList.remove('show'); } },
  };

  document.addEventListener('click', e => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    e.preventDefault();
    const fn = actions[t.dataset.act];
    if (fn) fn(t, e);
  });

  // Settings fields: save on input, refresh only the computed parts so focus is kept.
  document.addEventListener('input', e => {
    const el = e.target;
    if (el.dataset.goal) {
      const k = el.dataset.goal;
      if (k === 'target') { if (/^\d{4}-\d{2}$/.test(el.value)) S.goal.target = el.value; else return; }
      else S.goal[k] = Math.max(toNum(el.value), 0);
      save(); $('#houseOut').innerHTML = houseOut(); runCounters($('#houseOut')); renderSide();
    } else if ('fundstart' in el.dataset) {
      S.fund.start = Math.max(toNum(el.value), 0);
      save(); $('#houseOut').innerHTML = houseOut(); runCounters($('#houseOut')); renderSide();
    } else if ('income' in el.dataset) {
      const row = S.incomes.find(r => r.from === el.dataset.from);
      if (!row) return;
      if (el.dataset.k === 'amount') row.amount = Math.max(toNum(el.value), 0);
      else {
        if (!/^\d{4}-\d{2}$/.test(el.value) || S.incomes.some(r => r !== row && r.from === el.value)) return;
        row.from = el.value;
        el.closest('.income-row').querySelectorAll('[data-from]').forEach(x => { x.dataset.from = el.value; });
      }
      save(); $('#budgetTotals').innerHTML = budgetTotals(); renderSide();
    } else if (el.dataset.move) {
      const m = S.fund.moves.find(x => x.id === el.dataset.move);
      if (!m) return;
      if (el.dataset.k === 'amount') m.amount = Math.max(toNum(el.value), 0);
      else if (/^\d{4}-\d{2}$/.test(el.value)) m.month = el.value; else return;
      save();
      $('#houseOut').innerHTML = houseOut(); runCounters($('#houseOut'));
      $('#movesTotal').textContent = inr(S.fund.moves.reduce((a, x) => a + x.amount, 0));
      renderSide();
    } else if (el.dataset.item && el.dataset.k) {
      const it = S.items.find(i => i.id === el.dataset.item);
      if (!it) return;
      if (el.dataset.k === 'name') it.name = el.value.trim() || 'Untitled';
      else if (el.dataset.k === 'planned') it.planned = Math.max(toNum(el.value), 0);
      else if (el.dataset.k === 'fixed') it.fixed = el.checked;
      else if (el.dataset.k === 'group') { it.group = el.value === 'wants' ? 'wants' : 'needs'; save(); render(); return; }
      save();
      $('#budgetTotals').innerHTML = budgetTotals();
      const gt = document.querySelector(`[data-gtotal="${it.group}"]`);
      if (gt) gt.textContent = inr(S.items.filter(i => i.group === it.group).reduce((a, i) => a + i.planned, 0));
      renderSide();
    }
  });

  document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheet.classList.contains('open')) closeSheet(); });

  // Shortcuts (long-press icon, Quick Settings tile) open nest://add.
  function handleLink(url) {
    if (!url || !/add/.test(url)) return;
    view = 'month'; viewMonth = thisMonth(); render(true);
    setTimeout(() => openSheet(), 120);
  }
  if (location.hash === '#add') setTimeout(() => handleLink('add'), 300);

  // Android back button (Capacitor). Close the sheet, then go to Month, then leave.
  const Cap = window.Capacitor;
  if (Cap && Cap.Plugins && Cap.Plugins.App) {
    Cap.Plugins.App.addListener('backButton', () => {
      if (sheet.classList.contains('open')) closeSheet();
      else if (view !== 'month') { view = 'month'; render(true); }
      else Cap.Plugins.App.exitApp();
    });
    Cap.Plugins.App.addListener('appUrlOpen', e => handleLink(e && e.url));
    Cap.Plugins.App.getLaunchUrl().then(r => handleLink(r && r.url)).catch(() => {});
    // Re-check the month when the app comes back to the foreground, in case a month rolled over.
    Cap.Plugins.App.addListener('resume', () => render());
  }

  let lastWide = matchMedia('(min-width: 960px)').matches;
  window.addEventListener('resize', () => { const w = matchMedia('(min-width: 960px)').matches; if (w !== lastWide) { lastWide = w; renderSide(); } });

  render(true);
})();
