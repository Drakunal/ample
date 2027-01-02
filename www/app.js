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
  // Spends can be dated into next month, for bills paid early out of a salary that lands before the 1st.
  const nextMonth = () => { const d = new Date(); return isoOf(new Date(d.getFullYear(), d.getMonth() + 1, 1)).slice(0, 7); };
  const maxDayISO = () => { const d = new Date(); return isoOf(new Date(d.getFullYear(), d.getMonth() + 2, 0)); };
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
  const relDay = iso => iso === todayISO() ? 'Today' : iso === daysAgoISO(1) ? 'Yesterday' : iso === daysAgoISO(-1) ? 'Tomorrow'
    : new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', ...(iso.slice(0, 4) !== todayISO().slice(0, 4) ? { year: 'numeric' } : {}) });
  const inr = n => { const a = Math.round(Math.abs(n)); return (n < 0 && a > 0 ? '-' : '') + '₹' + a.toLocaleString('en-IN'); };
  // Exact amounts keep paise when there are any, for spends the user typed.
  const inrX = n => { const a = Math.round(Math.abs(n) * 100) / 100; return (n < 0 && a > 0 ? '-' : '') + '₹' + a.toLocaleString('en-IN', { minimumFractionDigits: a % 1 ? 2 : 0, maximumFractionDigits: 2 }); };
  const lakhWords = n => n >= 1e7 ? `${+(n / 1e7).toFixed(2)} crore` : n >= 1e5 ? `${+(n / 1e5).toFixed(2)} lakh` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)} thousand` : '';
  const big = n => { const a = Math.abs(n), sg = n < 0 ? '-' : ''; if (a >= 99995 * 100) return `${sg}₹${+(a / 1e7).toFixed(2)} Cr`; if (a >= 99999.5) return `${sg}₹${+(a / 1e5).toFixed(2)}L`; return inr(n); };
  const pct = (a, b) => b > 0 ? Math.round(a / b * 100) : 0;
  const r2 = n => Math.round(n * 100) / 100;
  const sum = (arr, f = x => x) => arr.reduce((a, x) => a + f(x), 0);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toNum = v => { const n = parseFloat(String(v).replace(/[,₹\s]/g, '')); return Number.isFinite(n) ? n : 0; };
  const plural = (n, w, p = w + 's') => `${n} ${n === 1 ? w : p}`;
  const dur = m => {
    if (m <= 0) return 'no time';
    const y = Math.floor(m / 12), r = m % 12;
    return [y ? plural(y, 'year') : '', r ? plural(r, 'month') : ''].filter(Boolean).join(' ');
  };

  const Cap = window.Capacitor;
  const haptic = (style = 'LIGHT') => { try { Cap && Cap.Plugins && Cap.Plugins.Haptics && Cap.Plugins.Haptics.impact({ style }); } catch (e) { /* no haptics */ } };
  let toastTimer, undoFn = null;   // declared early: save() may toast before the rest of the app is set up
  const undoStack = [];            // snapshots taken before each undoable action, newest last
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
  // Income sources: everything that comes in each month adds up to the month's income.
  const SRC = {
    salary: 'In-hand salary', freelance: 'Freelance', consult: 'Consultation', business: 'Business',
    rent: 'Rental income', interest: 'Interest and dividends', other: 'Other',
  };
  // Investments: money set aside that is not spending. Rates are only defaults for the projection.
  const INV = {
    emergency: { label: 'Emergency fund', rate: 6 },
    mf: { label: 'Mutual funds / SIP', rate: 12 },
    epf: { label: 'PPF / EPF', rate: 7.1 },
    fd: { label: 'FD / RD', rate: 7 },
    stocks: { label: 'Stocks', rate: 12 },
    gold: { label: 'Gold', rate: 8 },
    other: { label: 'Other', rate: 8 },
  };
  const newGoal = (kind, name, price, by) => {
    const k = KINDS[kind] || KINDS.other;
    return {
      id: uid(), name: name || k.label, kind, price, by, start: 0, moves: [], monthly: 0,
      loan: !!k.loan, downPct: k.downPct ?? 20, feesPct: k.feesPct ?? 0,
      feesLabel: k.feesLabel || 'One-time extra costs', rate: k.rate ?? 9, years: k.years ?? 5,
    };
  };
  // A fresh start is empty: the user adds their own take-home, costs and goals.
  const defaults = () => ({
    version: 2,
    created: thisMonth(),
    incomes: [{ from: thisMonth(), amount: 0 }],
    items: [],
    entries: [],
    goals: [],
    invest: [],
    contribs: [],
    sources: [],
    loans: [],
  });
  const base = s => s && Array.isArray(s.items) && Array.isArray(s.entries);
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
  const cleanOnce = o => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k, a]) => isMonth(k) && numOr(a, -1) >= 0).map(([k, a]) => [k, Math.min(a, 1e10)]));
  const clampN = (v, lo, hi, d) => Math.min(Math.max(numOr(v, d), lo), hi);
  // Ids go straight into the page, so a backup file from someone else must not be able to smuggle markup in through them.
  const safeId = v => (typeof v === 'string' || typeof v === 'number') ? String(v).replace(/[^\w:.-]/g, '').slice(0, 64) : '';
  // Repairs anything missing or out of range so a bad file can never break a screen.
  function normalize(s) {
    s.created = isMonth(s.created) ? s.created : thisMonth();
    s.incomes = (Array.isArray(s.incomes) ? s.incomes : []).filter(r => r && isMonth(r.from)).map(r => ({ from: r.from, amount: clampN(r.amount, 0, 1e10, 0) }));
    if (!s.incomes.length) s.incomes = [{ from: s.created, amount: 0 }];
    const orig = s.items.filter(i => i && typeof i === 'object');
    s.items = orig.map(i => ({
      id: safeId(i.id) || uid(), name: String(i.name || 'Untitled'), group: i.group === 'wants' ? 'wants' : 'needs',
      planned: clampN(i.planned, 0, 1e10, 0), fixed: !!i.fixed,
      from: isMonth(i.from) ? i.from : s.created, until: isMonth(i.until) ? i.until : null,
      hist: (Array.isArray(i.hist) ? i.hist : []).filter(h => h && isMonth(h.from)).map(h => ({ from: h.from, amount: clampN(h.amount, 0, 1e10, 0) })) }));
    // Lines saved before amounts had a history start with their current amount.
    s.items.forEach((i, idx) => {
      if (!i.hist.length) i.hist = [{ from: i.from, amount: i.planned }];
      i.hist.sort((a, b) => a.from.localeCompare(b.from));
      const raw = (orig[idx] && Array.isArray(orig[idx].fhist)) ? orig[idx].fhist : [];
      i.fhist = raw.filter(h => h && isMonth(h.from)).map(h => ({ from: h.from, fixed: !!h.fixed })).sort((a, b) => a.from.localeCompare(b.from));
      if (!i.fhist.length) i.fhist = [{ from: i.from, fixed: i.fixed }];
      // One-month changes to a fixed cost: { month: amount }, where 0 means skipped.
      i.once = cleanOnce(orig[idx] && orig[idx].once);
    });
    s.entries = s.entries.filter(e => e && isDay(e.date) && numOr(e.amount, 0) > 0).map(e => {
      const o = { id: safeId(e.id) || uid(), itemId: safeId(e.itemId) || 'other', amount: Math.min(e.amount, 1e10), note: String(e.note || ''), date: e.date, at: numOr(e.at, 0) };
      if (e.via === 'pay') o.via = 'pay';
      return o;
    });
    s.goals = (Array.isArray(s.goals) ? s.goals : []).filter(g => g && typeof g === 'object').map(g => {
      const k = KINDS[g.kind] ? g.kind : 'other', d = newGoal(k, '', 0, addMonths(thisMonth(), 12));
      return {
        id: safeId(g.id) || uid(), name: String(g.name || kindLabel(k)), kind: k,
        price: clampN(g.price, 0, 1e12, 0), by: isMonth(g.by) ? g.by : d.by,
        start: clampN(g.start, 0, 1e12, 0), monthly: clampN(g.monthly, 0, 1e10, 0),
        loan: !!g.loan, downPct: clampN(g.downPct, 0, 100, d.downPct), feesPct: clampN(g.feesPct, 0, 100, d.feesPct),
        feesLabel: String(g.feesLabel || d.feesLabel), rate: clampN(g.rate, 0, 50, d.rate), years: clampN(g.years, 0, 40, d.years),
        moves: (Array.isArray(g.moves) ? g.moves : []).filter(m => m && isMonth(m.month) && numOr(m.amount, -1) >= 0)
          .map(m => ({ id: safeId(m.id) || uid(), amount: Math.min(m.amount, 1e12), month: m.month > thisMonth() ? thisMonth() : m.month, date: isDay(m.date) ? m.date : m.month + '-01' })),
      };
    });
    if (!Array.isArray(s.sources)) {
      // Before income sources: one take-home figure over time becomes an In-hand salary source with the same history.
      const tl = s.incomes.filter(r => r.amount > 0 || s.incomes.length > 1).sort((a, b) => a.from.localeCompare(b.from));
      s.sources = tl.length ? [{ id: uid(), name: SRC.salary, kind: 'salary', from: tl[0].from, until: null, hist: tl.map(r => ({ from: r.from, amount: r.amount })) }] : [];
    }
    s.sources = s.sources.filter(x => x && typeof x === 'object').map(x => {
      const kind = SRC[x.kind] ? x.kind : 'other', from = isMonth(x.from) ? x.from : s.created;
      const hist = (Array.isArray(x.hist) ? x.hist : []).filter(h => h && isMonth(h.from)).map(h => ({ from: h.from, amount: clampN(h.amount, 0, 1e10, 0) })).sort((a, b) => a.from.localeCompare(b.from));
      return { id: safeId(x.id) || uid(), name: String(x.name || SRC[kind]), kind, from, until: isMonth(x.until) ? x.until : null, hist: hist.length ? hist : [{ from, amount: 0 }] };
    });
    s.invest = (Array.isArray(s.invest) ? s.invest : []).filter(v => v && typeof v === 'object').map(v => {
      const kind = INV[v.kind] ? v.kind : 'other', from = isMonth(v.from) ? v.from : s.created;
      const hist = (Array.isArray(v.hist) ? v.hist : []).filter(h => h && isMonth(h.from)).map(h => ({ from: h.from, amount: clampN(h.amount, 0, 1e10, 0) })).sort((a, b) => a.from.localeCompare(b.from));
      return { id: safeId(v.id) || uid(), name: String(v.name || INV[kind].label), kind, rate: clampN(v.rate, 0, 50, INV[kind].rate),
        base: clampN(v.base, 0, 1e12, 0), baseAt: numOr(v.baseAt, 0), from, until: isMonth(v.until) ? v.until : null,
        hist: hist.length ? hist : [{ from, amount: clampN(v.monthly, 0, 1e10, 0) }],
        goalId: safeId(v.goalId) || null, once: cleanOnce(v.once) };
    });
    s.contribs = (Array.isArray(s.contribs) ? s.contribs : []).filter(c => c && isDay(c.date) && numOr(c.amount, 0) > 0).map(c => {
      const o = { id: safeId(c.id) || uid(), invId: safeId(c.invId), amount: Math.min(c.amount, 1e12), date: c.date, at: numOr(c.at, 0) };
      if (c.via === 'pay') o.via = 'pay';
      return o;
    });
    // Money lent: where it came from, and each repayment with where it went.
    s.loans = (Array.isArray(s.loans) ? s.loans : []).filter(l => l && isDay(l.date) && numOr(l.amount, 0) > 0).map(l => ({
      id: safeId(l.id) || uid(), name: String(l.name || 'Someone').slice(0, 40), amount: Math.min(l.amount, 1e12), date: l.date,
      from: safeId(l.from) || 'cash', note: String(l.note || '').slice(0, 80), at: numOr(l.at, 0),
      repays: (Array.isArray(l.repays) ? l.repays : []).filter(r => r && isDay(r.date) && numOr(r.amount, 0) > 0)
        .map(r => ({ id: safeId(r.id) || uid(), amount: Math.min(r.amount, 1e12), date: r.date, to: safeId(r.to) || 'cash', at: numOr(r.at, 0) })),
    }));
    s.savedAt = numOr(s.savedAt, 0);
    s.version = 2;
    return s;
  }

  // Files and pasted backups share the same checks. Unlike startup recovery,
  // an explicit replacement must stop if repairing a row would lose data.
  const IPHONE_BACKUP_BYTES = 8 * 1024 * 1024;
  function inspectIPhoneBackup(raw, info = {}) {
    const invalid = () => { throw Error('invalid'); };
    const record = v => v && typeof v === 'object' && !Array.isArray(v);
    const timestamp = n => Number.isSafeInteger(n) && n >= 0 && Number.isFinite(new Date(n).getTime());
    if (typeof raw !== 'string') invalid();
    if (raw.length > IPHONE_BACKUP_BYTES || new TextEncoder().encode(raw).length > IPHONE_BACKUP_BYTES) throw Error('size');
    // Bound nesting before parsing. Delimiters inside quoted notes are text.
    for (let i = 0, depth = 0, quoted = false; i < raw.length; i++) {
      const c = raw[i];
      if (quoted && c === '\\') i++;
      else if (c === '"') quoted = !quoted;
      else if (!quoted && (c === '{' || c === '[')) { if (++depth > 64) invalid(); }
      else if (!quoted && (c === '}' || c === ']')) depth--;
    }

    let source;
    try { source = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch { invalid(); }
    if (!record(source) || !Number.isInteger(source.version)) invalid();
    const version = source.version;
    if (version !== 1 && version !== 2) throw Error('version');
    if (!valid(source) || (source.created !== undefined && !isMonth(source.created)) ||
        (source.savedAt !== undefined && !timestamp(source.savedAt))) invalid();
    if (version === 1) {
      const { goal, fund, goals } = source;
      if (!record(goal) || !Number.isFinite(goal.price) || !record(fund) ||
          (source.goalSet !== undefined && typeof source.goalSet !== 'boolean') ||
          (goal.target !== undefined && !isMonth(goal.target)) ||
          (fund.start !== undefined && (!Number.isFinite(fund.start) || fund.start < 0)) ||
          (goals !== undefined && (!Array.isArray(goals) || goals.length))) invalid();
    }

    // migrate changes the envelope. normalize rebuilds its arrays and records,
    // so a shallow copy keeps the originals available for comparison.
    let plan;
    try { plan = normalize({ ...migrate(source) }); } catch { invalid(); }
    const links = new Set(['id', 'itemId', 'invId', 'goalId', 'to']);
    function checkRows(before, after, key) {
      if (before === undefined) return;
      if (!Array.isArray(before) || (before.length && before.length !== after.length)) invalid();
      const history = key === 'hist' || key === 'fhist';
      if (history || key === 'incomes') {
        const value = key === 'fhist' ? 'fixed' : 'amount';
        if (!before.every(r => record(r) && isMonth(r.from) && r[value] !== undefined)) invalid();
        if (history) before.sort((a, b) => a.from.localeCompare(b.from));
      }
      const ids = new Set();
      before.forEach((row, i) => {
        const normalized = after[i];
        if (!record(row)) invalid();
        // These rows can otherwise acquire an ID and a zero balance from
        // nothing. Older lines can carry a single amount instead of history.
        if (key === 'items' && row.planned === undefined && !row.hist?.length) invalid();
        if (key === 'sources' && !row.hist?.length) invalid();
        if (key === 'invest' && row.base === undefined && row.monthly === undefined && !row.hist?.length) invalid();
        if (key === 'goals' && row.price === undefined && row.start === undefined && row.monthly === undefined && !row.moves?.length) invalid();
        if (normalized.id !== undefined) {
          if (!normalized.id || normalized.id in Object.prototype || ids.has(normalized.id)) invalid();
          ids.add(normalized.id);
        }
        if (key === 'contribs' && !normalized.invId) invalid();
        if (key === 'invest' && !row.hist?.length && row.monthly !== undefined && row.monthly !== normalized.hist[0].amount) invalid();
        for (const field of Object.keys(normalized)) {
          const expected = row[field], actual = normalized[field];
          if (expected === undefined) continue; // Defaults in older backups.
          if (Array.isArray(actual)) {
            checkRows(expected, actual, field);
          } else if (field === 'once') {
            if (!record(expected) || Object.keys(expected).some(k => expected[k] !== actual[k])) invalid();
          } else {
            const link = links.has(field) || (key === 'loans' && field === 'from');
            const value = link && Number.isSafeInteger(expected) ? String(expected) : expected;
            if (field === 'month' && isMonth(value) && value !== actual) throw Error('month');
            if (field === 'kind' && typeof value === 'string' && value in Object.prototype) invalid();
            if ((field === 'at' || field === 'baseAt') && !timestamp(value)) invalid();
            if (value !== actual) invalid();
          }
        }
        if (row.via !== undefined && row.via !== normalized.via) invalid();
      });
    }
    for (const key of ['items', 'entries', 'goals', 'incomes', 'sources', 'invest', 'contribs', 'loans']) {
      checkRows(source[key], plan[key], key);
    }
    info.version = version;
    return plan;
  }

  let fellBack = false;
  // Preserve the exact bytes read even if the startup normalization write fails.
  // A new installation has no key, while an unreadable record still occupies it.
  let localCopy = null, unreadableAtLoad = null;
  function load() {
    let raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { /* storage unavailable */ }
    if (raw) {
      try {
        const s = JSON.parse(raw);
        if (valid(s)) {
          if (s.version === 1) { try { localStorage.setItem(KEY + '.pre-goals', raw); } catch (e) { /* best effort */ } }
          const plan = normalize(migrate(s));
          localCopy = raw;
          return plan;
        }
      } catch (e) { /* unreadable */ }
      // Keep the unreadable copy aside instead of silently replacing it.
      try { if (localStorage.getItem(KEY + '.unreadable') !== raw) localStorage.setItem(KEY + '.unreadable', raw); } catch (e) { /* best effort */ }
    }
    // Only an explicit reset may replace these same unreadable bytes.
    unreadableAtLoad = raw;
    fellBack = true;
    return defaults();
  }

  // The private recovery copy and Android's dated exports are separate features.
  const native = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const platform = native ? Cap.getPlatform?.() : 'web';
  const android = platform === 'android' || (native && !platform); // older Android bridges omit getPlatform
  // The iPhone target requires recovery even if plugin registration failed.
  const requiresIPhoneCopy = platform === 'ios' && window.ampleRequiresPhoneCopy === true;
  function phoneStorage() {
    if (!native) return {};
    try {
      // registerPlugin can return a proxy even when no implementation exists.
      const available = Cap.isPluginAvailable?.('NestBackup');
      const store = available === false ? null : Cap.Plugins?.NestBackup ||
        (available || android ? Cap.registerPlugin?.('NestBackup') : null);
      const required = platform === 'android' || requiresIPhoneCopy || available || !!store;
      const recovery = typeof store?.loadState === 'function' && typeof store.saveState === 'function' ? store : null;
      const dated = android && !!recovery && typeof store.status === 'function' && typeof store.backupNow === 'function';
      return { required, recovery, dated };
    } catch {
      // A broken bridge might still have an existing file. Protect it.
      return { required: true };
    }
  }
  let { required, recovery: NB, dated: datedBackups } = phoneStorage();
  // The iPhone store rejects older revisions even for Undo and reset. Keep
  // edits ordered across clock corrections without changing transaction dates.
  let lastIPhoneSave = 0, initialIPhoneCopy = null;
  function editTime() {
    const now = Date.now();
    if (!requiresIPhoneCopy) return now;
    lastIPhoneSave = Math.max(now, lastIPhoneSave + 1);
    return lastIPhoneSave;
  }
  let mirrorT, nativeReady = !required;
  let mirrorAttempt = 0, mirrorFailed = false;
  // A restore may intentionally clear a collection. Keep its original private
  // bytes until the copy succeeds or another local edit supersedes it.
  let pendingPhoneWrite = null, copyRetry = null;
  function mirrorNotice() {
    const el = $('#mirrorStatus');
    if (!el) return;
    el.hidden = !mirrorFailed;
    el.innerHTML = mirrorFailed
      ? 'Couldn’t update the phone copy. <button class="link" data-act="retry-mirror">Retry phone copy</button>' : '';
    if (mirrorFailed && copyRetry?.protected) {
      el.innerHTML += 'The previous copy has records your current plan leaves out. ' +
        '<button class="link" data-act="replace-phone-copy">Replace phone copy with current plan</button>';
    }
  }
  function mirror(opts = {}) {
    if (!NB || !nativeReady || fellBack) return;
    clearTimeout(mirrorT);
    const attempt = ++mirrorAttempt;
    const send = async () => {
      let written = false;
      try {
        // A manual retry copies only the current acknowledged plan. It must
        // never replay a spend or force an overwrite of a protected file.
        const json = JSON.stringify(S);
        // Recovery may have loaded a newer phone plan that could not be saved locally.
        if (opts.retry && (json !== localCopy || localStorage.getItem(KEY) !== json)) {
          toast('Saved data changed. Reopen Ample before retrying the phone copy.');
          return;
        }
        // Normalization can fill defaults and reorder keys without an edit.
        // Replay the original bytes for that exact plan so the native store
        // can still detect a different file at the same revision.
        const copy = initialIPhoneCopy?.normalized === json ? initialIPhoneCopy.original : json;
        const request = { json: copy, force: !!opts.force };
        if (android && opts.resetCleanup) request.resetCleanup = opts.resetCleanup;
        if (android && opts.ackCleanup) request.ackCleanup = opts.ackCleanup;
        if (copyRetry && copyRetry.baseline === json) request.expectedJSON = copyRetry.expected;
        const result = await NB.saveState(request);
        written = requiresIPhoneCopy ? result?.written === true : result?.written !== false;
        if (requiresIPhoneCopy && result?.written === false && opts.retry && attempt === mirrorAttempt) {
          // A callback may have been lost, or a restart may have cleared the
          // in-memory retry. Never promise a forced retry for an unknown revision.
          const previous = phoneJSON(await NB.loadState());
          if (attempt !== mirrorAttempt || localCopy !== json) return;
          if (previous === copy) written = true;
          else if (previous !== null && (!copyRetry || previous === copyRetry.expected)) {
            const old = JSON.parse(previous);
            if (valid(old) && (old.savedAt ?? 0) < S.savedAt) {
              copyRetry = { baseline: json, expected: previous, protected: true };
            }
          }
        }
        if (attempt === mirrorAttempt && written) copyRetry = null;
      } catch (e) { /* a bridge failure does not undo a successful local save */ }
      if (attempt !== mirrorAttempt) return;
      mirrorFailed = !written;
      mirrorNotice();
    };
    const start = () => {
      mirrorT = null;
      const write = send();
      if (requiresIPhoneCopy) pendingPhoneWrite = write;
    };
    if (opts.soft) mirrorT = setTimeout(start, 500); else start();
  }
  function persistLocal(state = S) {
    let json;
    try {
      json = JSON.stringify(state);
      localStorage.setItem(KEY, json);
    } catch (e) { return false; }
    localCopy = json;
    unreadableAtLoad = null;
    if (initialIPhoneCopy && initialIPhoneCopy.normalized !== json) initialIPhoneCopy = null;
    if (copyRetry && copyRetry.baseline !== json) copyRetry = null;
    // Inline edits can change the plan without rendering the whole screen.
    if (fileUndo && fileUndo.baseline !== json) {
      fileUndo = null;
      $('#fileUndo')?.remove();
    }
    if (fileReview && fileReview.baseline !== json) {
      fileReview = null;
      $('#fileReviewPanel')?.remove();
    }
    return true;
  }
  function save(opts = {}) {
    // Undo steps are whole snapshots: a change that is not one of them ends them, so Undo can never wipe it.
    if (!opts.force && undoStack.length) { undoStack.length = 0; if (undoFn) { undoFn = null; $('#toast').classList.remove('show'); } }
    S.savedAt = editTime();
    fellBack = false;
    if (!persistLocal()) toast('Could not save on this device. Free up some space.');
    mirror(opts);
  }

  let fileJob = null, fileSelection = null, fileReview = null, fileUndo = null;
  let S = load();
  const bootFellBack = fellBack;      // decided once at start, before any save can change it
  const bootAt = Date.now();
  if (!fellBack) persistLocal();
  let view = 'home';
  let viewMonth = thisMonth();
  let seenMonth = thisMonth();   // the month when the app last looked; a new month moves the view to it
  function rollMonth() {
    const m = thisMonth();
    if (m === seenMonth) return false;
    seenMonth = m; viewMonth = m; selectedDow = -1;
    return true;
  }
  let filter = 'all';
  let searchQ = '';
  let searchAll = false;
  let selectedDow = -1;
  let insAllCats = false;
  // Insights is split into three short views instead of one long scroll.
  let insTab = (() => { try { const t = localStorage.getItem('nest.insTab'); return ['month', 'time', 'wealth'].includes(t) ? t : 'month'; } catch (e) { return 'month'; } })();
  let projYears = 10, projRate = null;   // Wealth projection settings
  let backTo = null;        // where Android Back returns to after a jump between tabs   // Insights: show every category instead of the top 5
  const open = {};
  let goalId = null;      // null: all goals, 'new': create form, else a goal id
  let newKind = 'house';
  let moveGoal = null;

  /* ================= maths ================= */
  // A recurring edit lasts until the next explicit change. Keep later rows even
  // when their value matches today's, so an earlier edit cannot erase a reset.
  function writeHistory(rows, month, field, value, activeFrom) {
    const before = rows.filter(r => r.from < month);
    // Readers use the first value for any active months before the first row.
    if (!before.length && rows.length && activeFrom < month && rows[0][field] !== value) {
      before.push({ ...rows[0], from: activeFrom });
    }
    return before.concat({ from: month, [field]: value }, rows.filter(r => r.from > month));
  }

  const srcActive = (x, k) => x.from <= k && (!x.until || k <= x.until);
  const srcAmount = (x, k) => { let a = x.hist[0] ? x.hist[0].amount : 0; for (const r of x.hist) if (r.from <= k) a = r.amount; return a; };
  const sourcesFor = k => S.sources.filter(x => srcActive(x, k)).map(x => Object.assign({}, x, { amount: srcAmount(x, k) }));
  const incomeFor = k => sum(sourcesFor(k), x => x.amount);
  function setSrcAmount(x, amount) { x.hist = writeHistory(x.hist, thisMonth(), 'amount', amount, x.from); }
  // Budget lines change from a month on: past months keep the amounts they had.
  // A line counts from its start month, or from its earliest spend if that came first.
  function startOf(it, firstSpend) {
    let from = it.from || '0000-00';
    if (firstSpend) {
      const first = firstSpend.get(it.id);
      return first && first < from ? first : from;
    }
    for (const e of S.entries) if (e.itemId === it.id && e.date.slice(0, 7) < from) from = e.date.slice(0, 7);
    return from;
  }
  // Only a change at or before the first row needs to check for backdated spends.
  const historyStart = (it, rows, month) => rows[0]?.from >= month ? startOf(it) : it.from;
  const activeIn = (it, k, from = startOf(it)) => from <= k && (!it.until || k <= it.until);
  const fixedFor = (it, k) => { const h = it.fhist && it.fhist.length ? it.fhist : [{ from: '0000-00', fixed: it.fixed }]; let f = h[0].fixed; for (const r of h) if (r.from <= k) f = r.fixed; return f; };
  function setFixed(it, fixed, month) {
    it.fhist = writeHistory(it.fhist, month, 'fixed', fixed, historyStart(it, it.fhist, month));
    it.fixed = fixed;
  }
  const plannedFor = (it, k) => {
    const h = it.hist && it.hist.length ? it.hist : [{ from: it.from || '0000-00', amount: it.planned }];
    let amt = h[0].amount;
    for (const r of h) if (r.from <= k) amt = r.amount;
    return amt;
  };
  const itemsFor = k => S.items.filter(it => activeIn(it, k)).map(it => Object.assign({}, it, { planned: plannedFor(it, k), fixed: fixedFor(it, k) }));
  // A fixed cost can be changed or skipped for one month. The plan itself, and every other month, stay as they were.
  // Spending on a skipped cost brings it back.
  const onceFor = (it, k, spent = 0) => { const a = (it.once || {})[k]; return a == null || (a === 0 && spent > 0) ? null : a; };
  function setOnce(it, k, amount) {
    it.once = Object.assign({}, it.once);
    if (amount == null) delete it.once[k]; else it.once[k] = r2(amount);
  }
  function setPlanned(it, amount) {
    const month = thisMonth();
    it.hist = writeHistory(it.hist, month, 'amount', amount, historyStart(it, it.hist, month));
    it.planned = amount;
  }
  const itemOf = id => S.items.find(i => i.id === id);
  const itemName = id => (itemOf(id) || {}).name || 'Other';
  const firstMonth = () => [S.created, ...S.entries.map(e => e.date.slice(0, 7))].sort()[0];

  function stats(month, draft) {
    const es = S.entries.filter(e => e.date.slice(0, 7) === month);
    const by = {};
    let other = 0;
    let items = itemsFor(month);
    const active = new Set(items.map(i => i.id));
    for (const e of es) { if (active.has(e.itemId)) by[e.itemId] = r2((by[e.itemId] || 0) + e.amount); else other = r2(other + e.amount); }
    const spent = r2(sum(es, e => e.amount));
    items = items.map(it => {
      // Preview a total budget on the derived item. The spend below is still a floor.
      if (!it.fixed && draft?.month === month && it.id === draft.id) return { ...it, planned: draft.amount };
      const a = it.fixed ? onceFor(it, month, by[it.id] || 0) : null;
      return a == null || a === it.planned ? it : Object.assign({}, it, { usual: it.planned, planned: a, skipped: a === 0 });
    });
    const closed = month < thisMonth();
    let planned = 0, committed = other, fixedCommitted = 0, left = 0, varLeft = 0, overBy = 0;
    const groups = { needs: 0, wants: 0 };
    const settled = new Set(es.filter(e => e.via === 'pay').map(e => e.itemId));
    for (const it of items) {
      const s = by[it.id] || 0;
      const pl = it.planned;
      const paid = it.fixed && settled.has(it.id);
      const cost = closed || paid ? s : Math.max(s, pl);
      planned += pl;
      committed += cost;
      if (it.fixed) fixedCommitted += cost;
      groups[it.group] += s;
      if (paid) continue;
      left += Math.max(pl - s, 0);
      if (!it.fixed) varLeft += Math.max(pl - s, 0);
      overBy += Math.max(s - it.planned, 0);
    }
    overBy += other;
    // A closed month counts only what was actually spent.
    if (closed) { committed = spent; left = 0; varLeft = 0; }
    const income = incomeFor(month);
    return { es, by, other, spent, planned, committed, fixedCommitted, left, varLeft, overBy, groups, income, closed, items, settled, onTrack: income - committed };
  }

  const goalOf = id => S.goals.find(g => g.id === id);
  const cashNeed = g => (g.loan ? g.price * g.downPct / 100 : g.price) + g.price * g.feesPct / 100;
  // Investments saving for a goal feed it directly, so the same money is never entered twice.
  const linkedTo = g => S.invest.filter(v => v.goalId === g.id);
  const fundOf = g => g.start + sum(g.moves, m => m.amount) + sum(linkedTo(g), v => invValue(v));
  const goalReached = g => r2(cashNeed(g) - fundOf(g)) <= 0;
  // Reuse the current row as the forecast advances through sorted history.
  // Match the Plan readers: the first amount also covers earlier active months.
  function scheduledAmount(line, from = line.from) {
    let i = 0;
    return month => {
      if (month < from || (line.until && month > line.until)) return 0;
      if (i && line.hist[i].from > month) i = 0;
      while (i + 1 < line.hist.length && line.hist[i + 1].from <= month) i++;
      return line.hist[i].amount;
    };
  }

  // A pause or end date must not switch a linked goal to spending the cash
  // surplus. Ignore rows superseded on the same date or outside active months.
  function hasScheduledAmount(v) {
    return v.hist.some((h, i) => {
      const start = i === 0 || h.from < v.from ? v.from : h.from;
      return h.amount > 0 && (!v.until || start <= v.until)
        && (!v.hist[i + 1] || start < v.hist[i + 1].from);
    });
  }

  function forecastHoldings() {
    // Valuations use the transaction timestamp. Payment credit always belongs
    // to the assigned calendar month, even if the valuation already includes it.
    const payments = new Map();
    for (const c of S.contribs) {
      if (!payments.has(c.invId)) payments.set(c.invId, new Map());
      const months = payments.get(c.invId), k = c.date.slice(0, 7);
      months.set(k, (months.get(k) || 0) + c.amount);
    }
    return S.invest.map(v => ({
      v, value: invValue(v),
      paid: k => r2(payments.get(v.id)?.get(k) || 0),
    }));
  }

  // Holdings and payment totals can be shared. Each projection advances its
  // own history cursors, even when the other one has already reached its limit.
  function forecastFunds(holdings) {
    return holdings.map(f => ({ ...f, scheduled: scheduledAmount(f.v) }));
  }

  // An overpayment in one fund never covers another fund or a later month.
  function forecastMonth(funds, month) {
    let planned = 0, due = 0, count = 0;
    for (const f of funds) {
      const amount = f.scheduled(month);
      if (amount > 0) count++;
      planned += amount;
      due += Math.max(amount - f.paid(month), 0);
    }
    return { planned, due, count };
  }

  // The recurring plan reserves gross investments once. One-month overrides
  // and actual spending affect Home, not the recurring savings available here.
  function plannedSavings(items, firstSpend) {
    const costs = items.map(it => scheduledAmount(it, startOf(it, firstSpend)));
    const income = S.sources.map(x => scheduledAmount(x));
    const investments = S.invest.map(v => scheduledAmount(v));
    return k => sum(income, amount => amount(k)) - sum(costs, amount => amount(k)) - sum(investments, amount => amount(k));
  }

  // A variable cost edit cannot change opening balances or allocation groups.
  // Only an actually funded goal releases its share.
  function goalInputs() {
    const firstSpend = new Map();
    for (const e of S.entries) {
      const k = e.date.slice(0, 7);
      if (!firstSpend.has(e.itemId) || k < firstSpend.get(e.itemId)) firstSpend.set(e.itemId, k);
    }
    const links = new Map(S.goals.map(g => [g.id, []]));
    for (const f of forecastHoldings()) links.get(f.v.goalId)?.push(f);
    const automatic = new Set();
    let allocated = 0;
    for (const g of S.goals) {
      const funds = links.get(g.id);
      const held = g.start + sum(g.moves, m => m.amount) + sum(funds, f => f.value);
      if (r2(cashNeed(g) - held) <= 0) continue;
      if (g.monthly > 0) allocated += g.monthly;
      else if (!funds.some(f => hasScheduledAmount(f.v))) automatic.add(g);
    }
    return { firstSpend, links, automatic, allocated };
  }

  const FORECAST_MONTHS = 1200;
  function goalForecasts(now = thisMonth(), items = S.items, inputs = goalInputs()) {
    const { firstSpend, links, automatic, allocated } = inputs;
    const savings = plannedSavings(items, firstSpend);
    const results = new Map(), balances = [];
    // Also used for commitments when there are no automatic goals.
    function available(month, offset) {
      if (balances[offset] === undefined) balances[offset] = Math.max(savings(month), 0);
      return balances[offset];
    }
    function share(month, offset) {
      return Math.max(available(month, offset) - allocated, 0) / automatic.size;
    }
    function forGoal(g) {
      if (!results.has(g)) {
        const funds = forecastFunds(links.get(g.id));
        results.set(g, goalMath(g, funds, now, automatic.has(g) ? share : null, automatic.size));
      }
      return results.get(g);
    }
    return { forGoal, allocated, avail: available(now, 0), inputs, available };
  }
  // Actual average of past months' deposits, shown for information only.
  function goalAverage(g) {
    const now = thisMonth(), past = g.moves.filter(m => m.month < now && m.amount > 0);
    if (!past.length) return null;
    const first = past.map(m => m.month).sort()[0];
    return { avg: sum(past, m => m.amount) / (mIdx(now) - mIdx(first)), first };
  }
  function goalMath(g, funds, now, share, sharingCount) {
    const fees = g.price * g.feesPct / 100;
    const down = g.loan ? g.price * g.downPct / 100 : g.price;
    const need = down + fees;
    const movedTotal = sum(g.moves, m => m.amount);
    const linkedValue = sum(funds, f => f.value);
    const fund = g.start + movedTotal + linkedValue;
    const remaining = Math.max(r2(need - fund), 0);
    const start = mIdx(now), next = mKey(start + 1);
    const inPlain = sum(g.moves.filter(m => m.month === now), m => m.amount);
    const paidWithinTarget = inPlain + sum(funds, f => f.paid(now)) + (next <= g.by ? sum(funds, f => f.paid(next)) : 0);
    let monthsToGo = remaining === 0 ? 0 : Infinity, basis = '', gapPaise = null;
    if (remaining > 0) {
      // Only linked holdings grow. A zero contribution today can still have a
      // future start, so use the entire schedule up to the existing 100-year cap.
      const lr = linkedValue > 0 ? sum(funds, f => f.value * f.v.rate) / linkedValue
        : (funds.length ? sum(funds, f => f.v.rate) / funds.length : 0);
      const mr = lr / 1200;
      let inv = linkedValue, cash = g.start + movedTotal;
      let firstCash, firstLinked, varies = false;
      for (let i = 0; i < FORECAST_MONTHS; i++) {
        const month = mKey(start + i);
        const linked = forecastMonth(funds, month);
        const plain = share ? share(month, i) : g.monthly;
        if (!i) { firstCash = plain; firstLinked = linked.planned; }
        if (plain !== firstCash || linked.planned !== firstLinked) varies = true;
        inv = inv * (1 + mr) + linked.due;
        cash += i === 0 ? Math.max(plain - inPlain, 0) : plain;
        // Measure after the deadline month's deposits, with the same rounding
        // as the finish check. A known gap survives even if no finish is found.
        const shortPaise = Math.round((need - (inv + cash)) * 100);
        if (shortPaise <= 0) { monthsToGo = i + 1; break; }
        if (month === g.by) gapPaise = shortPaise;
      }
      if (varies) basis = share ? 'based on your scheduled plan' : 'based on your scheduled contributions';
      else if (share) basis = sharingCount > 1 ? `at an even share of what your plan leaves, ${inr(firstCash)} a month`
        : `at what your plan leaves, ${inr(firstCash)} a month`;
      else {
        const parts = [g.monthly > 0 ? `the ${inr(g.monthly)} a month you set` : '', firstLinked > 0 ? `${inr(firstLinked)} a month from linked investments` : ''].filter(Boolean);
        basis = parts.length ? 'at ' + parts.join(' plus ') : 'from growth on linked investments';
      }
    }
    const reach = remaining === 0 ? now : Number.isFinite(monthsToGo) ? addMonths(now, monthsToGo - 1) : null;
    const monthsLeft = mIdx(g.by) - mIdx(now) + 1;
    const passed = monthsLeft <= 0;
    if (!passed && reach && reach <= g.by) gapPaise = 0;
    // Include deposits for the months being averaged so paying early doesn't lower the target.
    const needPerMonth = passed || remaining === 0 ? remaining : Math.ceil(r2(remaining + paidWithinTarget) / monthsLeft);
    const slack = Number.isFinite(monthsToGo) ? monthsLeft - monthsToGo : -Infinity;
    const P = g.loan ? Math.max(g.price - down, 0) : 0, r = g.rate / 1200, n = Math.round(g.years * 12);
    const emi = g.loan && n > 0 ? (r > 0 ? P * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1) : P / n) : 0;
    return { down, fees, need, fund, movedTotal, remaining, linkedValue, basis, monthsToGo, reach, monthsLeft, passed, gapPaise, needPerMonth, slack, loan: P, emi, n };
  }
  const allMoves = () => S.goals.flatMap(g => g.moves);
  const invActive = (v, k) => v.from <= k && (!v.until || k <= v.until);
  const invMonthly = (v, k) => { let a = v.hist[0] ? v.hist[0].amount : 0; for (const r of v.hist) if (r.from <= k) a = r.amount; return a; };
  const invFor = k => S.invest.filter(v => invActive(v, k)).map(v => Object.assign({}, v, { monthly: invMonthly(v, k) }));
  const invIn = (id, k) => r2(sum(S.contribs.filter(c => c.invId === id && c.date.slice(0, 7) === k), c => c.amount));
  // What an investment holds now: the last value the user gave, plus what went in after that.
  const invValue = v => v.base + sum(S.contribs.filter(c => c.invId === v.id && (c.at || 0) > v.baseAt), c => c.amount)
    + sum(S.loans.flatMap(l => l.repays).filter(r => r.to === v.id && (r.at || 0) > v.baseAt), r => r.amount)
    - sum(S.loans.filter(l => l.from === v.id && (l.at || 0) > v.baseAt), l => l.amount);
  const investPlanned = k => sum(invFor(k), v => v.monthly);
  // This month's investments, with any one-month amount. Plan, goals and the projection keep the usual one.
  const invMonth = k => invFor(k).map(v => {
    const a = onceFor(v, k, invIn(v.id, k));
    return a == null || a === v.monthly ? v : Object.assign({}, v, { usual: v.monthly, monthly: a, skipped: a === 0 });
  });
  const invTapped = (id, k) => S.contribs.some(c => c.invId === id && c.via === 'pay' && c.date.slice(0, 7) === k);
  // A closed month counts only what actually went in; an open month also counts what is still to go in.
  // Tapping Invest settles the line at the amount put in, as Pay does for a bill.
  const investingIn = (k, st) => sum(invMonth(k), v => st.closed || invTapped(v.id, k) ? invIn(v.id, k) : Math.max(v.monthly, invIn(v.id, k)));
  function monthMoney(k, draft) {
    const st = stats(k, draft), investing = investingIn(k, st);
    const lent = sum(S.loans.filter(l => l.from === 'cash' && l.date.slice(0, 7) === k), l => l.amount);
    const back = sum(S.loans.flatMap(l => l.repays).filter(r => r.to === 'cash' && r.date.slice(0, 7) === k), r => r.amount);
    return { st, investing, lent, back, left: st.income + back - st.committed - investing - lent };
  }
  function setInvMonthly(v, amount) { v.hist = writeHistory(v.hist, thisMonth(), 'amount', amount, v.from); }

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
  // The Lent page sits under Home, so Home stays highlighted there.
  const navView = () => view === 'lent' ? (lentReturn || 'activity') : view;
  function renderNav() {
    const idx = NAV.findIndex(([v]) => v === navView());
    $$('[data-nav]').forEach(n => {
      n.innerHTML = NAV.map(([v, l]) => `<button data-act="nav" data-view="${v}" ${v === navView() ? 'aria-current="page"' : ''}>${l}</button>`).join('');
    });
    $$('.tabbar, .rail-links').forEach(n => n.style.setProperty('--idx', idx));
  }
  const chev = d => `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="${d}" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const tick = '<svg viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M2.5 7.4l2.9 2.9 6.1-6.6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const maxView = () => view === 'insights' ? thisMonth() : nextMonth();
  const stepper = () => `<div class="stepper">
      <button data-act="prev" aria-label="Previous month" ${viewMonth <= firstMonth() ? 'disabled' : ''}>${chev('M10 3.5L5.5 8l4.5 4.5')}</button>
      <button data-act="next" aria-label="Next month" ${viewMonth >= maxView() ? 'disabled' : ''}>${chev('M6 3.5L10.5 8 6 12.5')}</button>
    </div>`;
  const pencil = '<svg class="pen" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M7.6 2.2l2.2 2.2M2 10l.5-2.3 5.6-5.6a1 1 0 0 1 1.4 0l.4.4a1 1 0 0 1 0 1.4L4.3 9.5 2 10z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>';
  let justPaid = null;
  let heroTip = false;   // the explanation under Home's big number, shown on tap
  let justAdded = null;   // { id, itemId } of the spend just logged, for a brief highlight
  const disclose = (key, title, body, i) => `
    <section class="disclose rv ${open[key] ? 'open' : ''}" style="--i:${i}" data-key="${key}">
      <button data-act="toggle" data-key="${key}" aria-expanded="${!!open[key]}"><h2>${title}</h2><span class="chev" aria-hidden="true"></span></button>
      <div class="body"><div>${body}</div></div>
    </section>`;

  /* ================= HOME ================= */
  function viewHome() {
    const st = stats(viewMonth);
    const isNow = viewMonth === thisMonth(), ahead = viewMonth > thisMonth();
    const dLeft = isNow ? daysInMonth(viewMonth) - new Date().getDate() + 1 : 0;
    let i = 0;

    // Where the month's money goes. Investing and lending leave the account just like spending,
    // so the big number is what is actually left at the end of the month.
    const mm = monthMoney(viewMonth), investing = mm.investing, leftOver = mm.left, mn = mName(viewMonth);
    const invs = invMonth(viewMonth);
    const invDoneM = sum(invs, v => invIn(v.id, viewMonth)), toInvest = Math.max(investing - invDoneM, 0);
    const avail = st.income + mm.back;
    const outs = [['spent', st.spent], ['planned', st.left], ['invest', invDoneM], ['invest-plan', toInvest], ['lent', mm.lent]];
    const outTotal = sum(outs, o => o[1]);
    const scale = Math.max(avail, outTotal, 1);
    const seg = (cls, v) => v > 0 ? `<i class="${cls}" style="width:${v / scale * 100}%"></i>` : '';
    let room = avail, bar = '';
    for (const [cls, v] of outs) { bar += seg(cls, Math.min(v, Math.max(room, 0))); room -= v; }
    bar += leftOver > 0 ? seg('save', leftOver) : seg('over', Math.max(outTotal - avail, 0));
    const flow = `<div class="flow" role="img" aria-label="Spent ${inr(st.spent)}, still to spend ${inr(st.left)}, invested ${inr(invDoneM)}, still to invest ${inr(toInvest)}${mm.lent ? `, lent ${inr(mm.lent)}` : ''}, ${leftOver < 0 ? `short by ${inr(-leftOver)}` : `left over ${inr(leftOver)}`}">${bar}</div>`;
    // The explanation stays out of the way: tap the number to see it.
    const goneOut = st.spent + invDoneM + mm.lent, morePlanned = st.left + Math.max(investing - invDoneM, 0);
    // Lending from the savings account changes this month's figure, so the tip says why.
    const cashLoans = S.loans.filter(l => l.from === 'cash' && l.date.slice(0, 7) === viewMonth);
    const who = [...new Set(cashLoans.map(l => l.name))];
    const lentNote = (mm.lent ? ` ${inr(mm.lent)} lent${who.length === 1 ? ` to ${esc(who[0])}` : ''} in ${mName(viewMonth)}.` : '')
      + (mm.back ? ` ${inr(mm.back)} paid back to you in ${mName(viewMonth)}.` : '');
    const fix = leftOver < 0 ? ` Cut ${inr(-leftOver)} to make the month fit.` : '';
    const tip = (st.closed
      ? (leftOver < 0 ? `${mn}'s spending and investing came to ${inr(-leftOver)} more than your income.` : `Left from ${mn}'s ${inr(st.income)} income.`)
      : ahead
        ? `${goneOut ? `${inr(goneOut)} paid early for ${mn}.` : `Nothing paid for ${mn} yet.`} The month starts on 1 ${mn.slice(0, 3)}.${fix}`
        : `Of ${inr(st.income)} income, ${inr(goneOut)} has gone out. ${st.left || toInvest ? `${inr(st.left)} more to spend${toInvest ? ` and ${inr(toInvest)} to invest` : ''}.` : 'Nothing more is planned.'}${fix}`)
      + lentNote;
    const label = st.closed ? 'Left over' : 'Left at month end';
    const info = '<svg class="info" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.3"/><path d="M8 7.2v3.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="5" r=".9" fill="currentColor"/></svg>';

    const hero = `
      <section class="hero rv" style="--i:${i++}">
        <button class="hero-head" data-act="hero-tip" aria-expanded="${heroTip}" aria-controls="heroTip" aria-label="${label}: ${inr(leftOver)}. Tap for how this is worked out">
          <span class="eyebrow">${label}${info}</span>
          <span class="big ${leftOver < 0 ? 'neg' : ''}" style="--len:${inr(leftOver).length}">${num(leftOver, 'h-left')}</span>
        </button>
        <p class="hero-tip" id="heroTip" role="note" ${heroTip ? '' : 'hidden'}>${tip}</p>
        ${flow}
        <div class="stats four">
          <div><span class="k"><i class="sw-spent"></i>Spent</span><span class="v">${inr(st.spent)}</span></div>
          ${st.closed ? '' : `<div><span class="k"><i class="sw-plan"></i>Still to spend</span><span class="v">${inr(st.left)}</span></div>`}
          <div><span class="k"><i class="sw-invest"></i>Invested</span><span class="v">${inr(invDoneM)}</span></div>
          ${st.closed || !toInvest ? '' : `<div><span class="k"><i class="sw-invest-plan"></i>Still to invest</span><span class="v">${inr(toInvest)}</span></div>`}
        </div>
      </section>`;

    let callout = '';
    if (isNow) {
      const spendable = Math.max(st.varLeft - st.overBy, 0);
      callout = `<div class="callout rv" style="--i:${i++}"><span class="k">Left to spend per day</span><strong>${inr(spendable / Math.max(dLeft, 1))}<small>/day</small></strong><p><b>${inr(spendable)}</b> left for spending, ${plural(dLeft, 'day')} to go</p></div>`;
      const nm = nextMonth(), earlyPaid = stats(nm).spent, earlyInv = sum(S.contribs.filter(c => c.date.slice(0, 7) === nm), c => c.amount);
      if (earlyPaid + earlyInv > 0) callout += `<button class="callout slim ahead go rv" style="--i:${i++}" data-act="next" aria-label="${inr(earlyPaid + earlyInv)} already logged for ${mName(nm)}. Open ${mName(nm)}"><p><b>${inr(earlyPaid + earlyInv)}</b> already logged for ${mName(nm)}. It counts there, not in ${mName(thisMonth())}.</p>${chev('M6 3.5L10.5 8 6 12.5')}</button>`;
      if (st.overBy > 0) callout += `<div class="callout warn slim rv" style="--i:${i++}"><p>${st.other >= st.overBy ? `<b>${inr(st.other)}</b> spent outside your plan` : `<b>${inr(st.overBy)}</b> over budget so far${st.other ? `, including ${inr(st.other)} not in your plan` : ''}`}. The daily amount above already allows for it.</p></div>`;
    } else if (st.overBy > 0) {
      callout = `<div class="callout warn slim rv" style="--i:${i++}"><p><b>${inr(st.overBy)}</b> went over budget in ${mName(viewMonth)}${st.other ? `, including ${inr(st.other)} not in your plan` : ''}.</p></div>`;
    }

    // Bills
    const allBills = st.items.filter(x => x.fixed && (x.planned > 0 || x.skipped || (st.by[x.id] || 0) > 0));
    const bills = allBills.filter(x => !x.skipped);
    const isPaid = b => st.settled.has(b.id) || (st.by[b.id] || 0) >= b.planned;
    const paidCount = bills.filter(isPaid).length;
    const due = sum(bills.filter(b => !isPaid(b)), b => Math.max(b.planned - (st.by[b.id] || 0), 0));
    const dueButton = (key, x, due) => `<button class="due" data-act="edit-due" data-key="${key}" data-amt="${due}" aria-label="Change or skip ${esc(x.name)} for ${mName(viewMonth)}, now ${inrX(due)}">${inrX(due)}${pencil}</button>${x.usual != null ? ` <span class="muted">usually ${inr(x.usual)}</span>` : ''}`;
    const bringBack = (kind, x) => `<button class="pay" data-act="unskip" data-kind="${kind}" data-item="${x.id}" aria-label="Bring back ${esc(x.name)} for ${mName(viewMonth)}">Bring back</button>`;
    const skippedRow = (kind, x) => `<div class="bill skipped" data-row="${kind}:${x.id}:${viewMonth}">
        <div class="name"><b>${esc(x.name)}</b><small>Skipped in ${mName(viewMonth)}</small></div>${bringBack(kind, x)}
      </div>`;
    const billRows = [...bills, ...allBills.filter(x => x.skipped)].map(b => {
      if (b.skipped) return skippedRow('b', b);
      const s = st.by[b.id] || 0, paid = isPaid(b), part = s > 0 && !paid, extra = s - b.planned;
      const key = `b:${b.id}:${viewMonth}`, dueNow = r2(Math.max(b.planned - s, 0));
      const dueBtn = dueButton(key, b, dueNow);
      const sub = paid ? (extra > 0 && !st.settled.has(b.id) ? `${inrX(s)} paid, <span class="over-t">${inrX(extra)} over</span>` : `${inrX(s)} paid${b.usual > s && !st.settled.has(b.id) ? `. <button class="link inline-link" data-act="unskip" data-kind="b" data-item="${b.id}">Use ${inr(b.usual)} again</button>` : ''}`) : part ? `${inrX(s)} paid, ${dueBtn} due` : dueBtn;
      return `<div class="bill ${paid ? 'paid' : ''}" data-row="${key}">
        <div class="name"><b>${esc(b.name)}</b><small>${sub}</small></div>
        <button class="pay ${paid ? 'done' : ''} ${justPaid === b.id ? 'just' : ''}" data-act="${paid ? 'unpay' : 'pay'}" data-item="${b.id}" aria-pressed="${paid}" aria-label="${paid ? `${esc(b.name)} paid. Tap to mark unpaid` : `Pay ${esc(b.name)}, ${inr(dueNow)}`}">${paid ? `${tick}Paid` : 'Pay'}</button>
      </div>`;
    }).join('');
    justPaid = null;
    const pips = bills.length > 1 && bills.length <= 16 ? `<div class="pips" aria-hidden="true">${bills.map((_, k) => `<i class="${k < paidCount ? 'on' : ''}"></i>`).join('')}</div>` : '';

    const catRows = list => list.map(c => {
      const s = st.by[c.id] || 0, rem = c.planned - s;
      const w = c.planned > 0 ? Math.min(s / c.planned * 100, 100) : (s > 0 ? 100 : 0);
      const cls = rem < 0 ? 'is-over' : (s > 0 && rem === 0 ? 'is-done' : '');
      const word = st.closed ? 'under' : 'left';
      return `<button class="cat ${justAdded && justAdded.itemId === c.id ? 'just' : ''}" data-act="add" data-item="${c.id}" aria-label="${esc(c.name)}: ${rem < 0 ? `${inr(-rem)} over` : `${inr(rem)} ${word}`} of ${inr(c.planned)}. Tap to add a spend">
        <span class="name">${esc(c.name)}</span>
        <span class="left ${rem < 0 ? 'over-t' : ''}">${rem < 0 ? `${inr(-rem)} over` : `${inr(rem)} <small>${word}</small>`}</span>
        <span class="bar ${cls}"><i style="--w:${w}%"></i></span>
        <span class="meta">${inrX(s)} of ${inr(c.planned)}</span>
      </button>`;
    }).join('');
    // Investments: one tap when the month's amount goes in; the amount can be changed for this month first.
    const invAll = invs.filter(v => v.monthly > 0 || v.skipped || invIn(v.id, viewMonth) > 0), invShown = invAll.filter(v => !v.skipped);
    const invIsDone = v => invTapped(v.id, viewMonth) || (invIn(v.id, viewMonth) >= v.monthly && invIn(v.id, viewMonth) > 0);
    const invDone = invShown.filter(invIsDone).length;
    const invRows = [...invShown, ...invAll.filter(v => v.skipped)].map(v => {
      if (v.skipped) return skippedRow('i', v);
      const put = invIn(v.id, viewMonth), done = invIsDone(v);
      const key = `i:${v.id}:${viewMonth}`, dueNow = r2(Math.max(v.monthly - put, 0)), dueBtn = dueButton(key, v, dueNow);
      const sub = done ? `${inrX(put)} invested` : put > 0 ? `${inrX(put)} in, ${dueBtn} to go` : dueBtn;
      return `<div class="bill inv-row ${done ? 'paid' : ''}" data-row="${key}">
        <div class="name"><b>${esc(v.name)}</b><small>${sub}</small></div>
        <button class="pay ${done ? 'done' : ''} ${justPaid === v.id ? 'just' : ''}" data-act="${done ? 'uninvest' : 'invest'}" data-inv="${v.id}" aria-pressed="${done}" aria-label="${done ? `${esc(v.name)} invested. Tap to undo` : `Invest ${inr(dueNow)} in ${esc(v.name)}`}">${done ? `${tick}Invested` : 'Invest'}</button>
      </div>`;
    }).join('');
    const invDue = sum(invShown.filter(v => !invIsDone(v)), v => Math.max(v.monthly - invIn(v.id, viewMonth), 0));
    const variable = [...st.items.filter(x => !x.fixed && x.group === 'needs'), ...st.items.filter(x => !x.fixed && x.group === 'wants')];
    const leftOf = list => sum(list, c => Math.max(c.planned - (st.by[c.id] || 0), 0));

    const sec = (title, aside, body, extra = '') => body ? `<section class="section rv" style="--i:${i++}">
        <div class="sec-head"><h2>${title}</h2><span class="aside">${aside}</span></div>
        ${extra}<div class="list">${body}</div></section>` : '';

    const other = st.other > 0 ? sec('Unplanned', inrX(st.other), `<button class="cat" data-act="nav" data-view="activity"><span class="name">Spends not in your plan</span><span class="left">${inrX(st.other)}</span></button>`) : '';

    // Goal nudge: last week of the month, or any past month
    const moved = sum(allMoves().filter(m => m.month === viewMonth), m => m.amount);
    const suggest = Math.max(leftOver - moved, 0);   // money already going into investments or lent is not offered again
    let fundBit = '';
    if ((st.closed || (isNow && dLeft <= 7)) && suggest > 0) {
      if (!S.goals.length) {
        fundBit = `<section class="nudge rv" style="--i:${i++}">
          <h2>Put ${mName(viewMonth)}'s savings toward something</h2>
          <p>You saved about ${inr(suggest)}. Add a goal, like a house, a car or a trip, and track it here.</p>
          <button class="primary" data-act="new-goal">Add a goal</button>
        </section>`;
      } else {
        const open = S.goals.filter(x => !goalReached(x));
        const cand = open.length ? open : S.goals;
        if (!cand.some(x => x.id === moveGoal)) moveGoal = cand[0].id;
        const pick = cand.length > 1 ? `<div class="chips" style="margin-bottom:12px" role="radiogroup" aria-label="Goal">${cand.map(g => `<button class="chip" role="radio" aria-checked="${g.id === moveGoal}" data-act="pick-goal" data-gid="${g.id}">${esc(g.name)}</button>`).join('')}</div>` : '';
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
      <header class="top rv"><div><h1>${isNow ? mName(viewMonth) : monthLabel(viewMonth)}</h1>${ahead ? `<button class="link preview-link" data-act="preview">Plan ${mn} ›</button>` : `<p>${isNow ? `${viewMonth.slice(0, 4)}, ${plural(dLeft, 'day')} left` : 'Past month, still editable'}</p>`}</div>${stepper()}</header>
      ${!S.items.length || !st.income ? `<div class="banner rv"><strong>Set up your plan</strong><p>Add your income and your monthly budget lines, and Home starts showing what you can spend and save.</p><button class="primary" data-act="nav" data-view="plan">Open Plan</button></div>` : ''}
      ${hero}${callout}
      ${sec('Fixed costs', !bills.length && allBills.length ? 'all skipped' : bills.length ? `${paidCount} of ${bills.length} paid${due ? `, ${inr(due)} due` : ''}` : '', billRows, pips)}
      ${sec('Investments', !invShown.length && invAll.length ? 'all skipped' : invShown.length ? `${invDone} of ${invShown.length} done${invDue ? `, ${inr(invDue)} to go` : ''}` : '', invRows)}
      ${sec('Variable costs', `${inr(leftOf(variable))} ${st.closed ? 'under' : 'left'}`, catRows(variable))}
      ${other}${fundBit}`;
  }

  /* ================= ACTIVITY ================= */
  function activityBody() {
    const st = stats(viewMonth);
    const pool = searchAll ? S.entries : st.es;
    const useCount = {};
    pool.forEach(e => { const k = itemOf(e.itemId) ? e.itemId : 'other'; useCount[k] = (useCount[k] || 0) + 1; });
    const used = Object.keys(useCount).sort((a, b) => useCount[b] - useCount[a]);
    if (filter !== 'all' && !used.includes(filter)) filter = 'all';
    const q = searchQ.trim().toLowerCase();
    const es = pool.filter(e => {
      if (filter !== 'all' && (itemOf(e.itemId) ? e.itemId : 'other') !== filter) return false;
      if (!q) return true;
      const qn = q.replace(/[₹,\s]/g, '');
      return itemName(e.itemId).toLowerCase().includes(q)
        || (e.note || '').toLowerCase().includes(q)
        || (qn && /^[\d.]+$/.test(qn) && String(e.amount).includes(qn))
        || inrX(e.amount).toLowerCase().includes(q);
    }).sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0));
    // Money lent and paid back shows on its day, apart from spends: not in totals, and only under All.
    const evs = filter !== 'all' ? [] : S.loans.flatMap(l => [
      { k: 'lend', id: l.id, date: l.date, amount: l.amount, at: l.at, name: l.name, note: l.note, place: placeName(l.from) },
      ...l.repays.map(r => ({ k: 'back', id: l.id, date: r.date, amount: r.amount, at: r.at, name: l.name, note: '', place: placeName(r.to) })),
    ]).filter(ev => (searchAll || ev.date.slice(0, 7) === viewMonth) && (!q || ev.name.toLowerCase().includes(q) || (ev.note || '').toLowerCase().includes(q) || inrX(ev.amount).toLowerCase().includes(q)));
    const days = {}, dayEvs = {};
    es.forEach(e => (days[e.date] = days[e.date] || []).push(e));
    evs.forEach(ev => (dayEvs[ev.date] = dayEvs[ev.date] || []).push(ev));
    const dayKeys = [...new Set([...Object.keys(days), ...Object.keys(dayEvs)])].sort((a, b) => b.localeCompare(a));
    const shownTotal = sum(es, e => e.amount);
    const evRow = ev => `<button class="entry loan-ev ${ev.k}" data-act="open-loan" data-id="${ev.id}">
          <span class="txt"><b><span class="ev-ic" aria-hidden="true">${ev.k === 'lend' ? '↗' : '↙'}</span>${ev.k === 'lend' ? `Lent to ${esc(ev.name)}` : `Got back from ${esc(ev.name)}`}</b><small>${ev.k === 'lend' ? 'from' : 'into'} ${esc(ev.place)} · <span class="loan-tag">Loan</span></small></span>
          <span class="amt">${ev.k === 'back' ? '+' : ''}${inrX(ev.amount)}</span></button>`;
    let i = 1;

    const chips = used.length > 1 ? `<div class="filters" role="radiogroup" aria-label="Filter">
        <button class="chip" role="radio" aria-checked="${filter === 'all'}" data-act="filter" data-f="all">All</button>
        ${used.map(id => `<button class="chip" role="radio" aria-checked="${filter === id}" data-act="filter" data-f="${id}">${esc(id === 'other' ? 'Other' : itemName(id))}</button>`).join('')}
      </div>` : '';

    const summary = es.length
      ? `<p class="summary-line"><b>${inrX(shownTotal)}</b> across ${plural(es.length, 'spend')}${filter !== 'all' ? ` on ${esc(filter === 'other' ? 'Other' : itemName(filter))}` : ''}${q ? ` matching “${esc(searchQ.trim())}”` : ''}${searchAll ? ' across all months' : ''}. Tap one to edit.</p>`
      : '';

    const allBtn = !searchAll ? '<br><button class="secondary" data-act="toggle-scope" style="margin-top:16px">Search all months</button>' : '';
    const body = es.length || evs.length ? `<div class="list days rv" style="--i:1">${dayKeys.map(d => `
        <div class="day-sub"><span>${relDay(d)}${d > todayISO() ? ' <span class="up-tag">Upcoming</span>' : ''}</span><span class="num">${days[d] ? inrX(sum(days[d], e => e.amount)) : ''}</span></div>
        ${(days[d] || []).map(e => `<button class="entry ${justAdded && justAdded.id === e.id ? 'just' : ''}" data-act="edit" data-id="${e.id}">
          <span class="txt"><b>${esc(itemName(e.itemId))}</b>${e.note ? `<small>${esc(e.note)}</small>` : ''}</span>
          <span class="amt">${inrX(e.amount)}</span></button>`).join('')}${(dayEvs[d] || []).map(evRow).join('')}`).join('')}</div>`
      : (q || filter !== 'all'
        ? `<div class="list"><div class="empty-state"><strong>No matching spends</strong>${q ? `Nothing matched “${esc(searchQ.trim())}”` : 'Nothing in this category'}${filter !== 'all' ? ` in ${esc(filter === 'other' ? 'Other' : itemName(filter))}` : ''}${searchAll ? '' : ` in ${mName(viewMonth)}`}.${filter !== 'all' ? '<br><button class="secondary" data-act="filter" data-f="all" style="margin-top:16px">Search all categories</button>' : allBtn}</div></div>`
        : `<div class="list rv"><div class="empty-state"><strong>Nothing logged yet</strong>Spends you add in ${mName(viewMonth)} show up here. Tap one to edit it.<br><button class="primary" data-act="add">Add a spend</button></div></div>`);

    return `${summary}${chips}${body}`;
  }
  // What people owe you now, shown whatever month Activity is on. Once all is repaid it stays a few weeks, then goes.
  function lentLine() {
    if (!S.loans.length) return '';
    const open = S.loans.filter(l => outOf(l) > 0);
    const chevR = chev('M6 3.5L10.5 8 6 12.5');
    if (open.length) {
      const people = new Set(open.map(l => l.name.trim().toLowerCase())).size;
      return `<button class="lent-line rv" data-act="open-lent"><span>Lent out <b>${inr(sum(open, outOf))}</b> with ${plural(people, 'person', 'people')}</span>${chevR}</button>`;
    }
    const last = S.loans.flatMap(l => l.repays.map(r => r.date)).sort().pop() || '';
    return last && last >= daysAgoISO(30) ? `<button class="lent-line done rv" data-act="open-lent"><span>Lent: all paid back</span>${chevR}</button>` : '';
  }
  function viewActivity() {
    const searchBar = S.entries.length ? `<div class="search-row rv">
      <div class="search-box">
        <input type="search" id="actSearch" class="search-input" value="${esc(searchQ)}" placeholder="Search spends" aria-label="Search spends">
        <button type="button" class="search-clear" id="actClear" data-act="clear-search" aria-label="Clear search" ${searchQ ? '' : 'hidden'}>×</button>
      </div>
      <button type="button" class="chip scope-chip" role="switch" aria-checked="${searchAll}" data-act="toggle-scope">All months</button>
    </div>` : '';
    return `
      <header class="top rv"><div><h1>Activity</h1><p>${searchAll ? 'All months' : monthLabel(viewMonth)}</p></div>${searchAll ? '' : stepper()}</header>
      ${searchBar}
      ${lentLine()}
      <div id="actBody">${activityBody()}</div>`;
  }

  /* ================= GOALS ================= */
  function goalStatus(g, m) {
    if (g.price <= 0) return ['Set a target amount under Customise.', 'over-t'];
    if (m.remaining === 0) return ['You have the full amount.', 'good-t'];
    if (m.passed) return [`The date you set, ${monthShort(g.by)}, has passed. Pick a new date under Customise.`, 'over-t'];
    if (!m.reach) return ['No finish date on this plan. Try a larger monthly amount or a lower target.', 'over-t'];
    if (m.slack >= 0) return [m.slack === 0 ? `Right on time for ${monthShort(g.by)}.` : `${dur(m.slack)} ahead of ${monthShort(g.by)}.`, 'good-t'];
    return [`${dur(-m.slack)} behind ${monthShort(g.by)}. ${inrX(m.remaining)} left to save.`, 'over-t'];
  }

  const allocWarnHtml = ({ allocated, avail }, i = 1) => {
    const excess = Math.max(allocated - avail, 0);
    return excess > 0 ? `<div class="callout warn slim rv" style="--i:${i};margin:0 0 20px"><p>Your goals allocate <b>${inr(allocated)}/month</b>, which is <b>${inr(excess)}</b> more than the ${inr(avail)} your Plan leaves.</p></div>` : '';
  };

  function goalTop(g, forecast) {
    const m = forecast.forGoal(g), [status, cls] = goalStatus(g, m);
    const emiShare = pct(m.emi, incomeFor(thisMonth()));
    const facts = [
      ['You get there', m.remaining === 0 ? 'Now' : m.reach ? monthShort(m.reach) : 'No date yet', m.reach && m.remaining ? m.basis : ''],
      [`To hit ${monthShort(g.by)}`, inr(m.needPerMonth), m.remaining === 0 ? '' : 'a month on average'],
    ];
    const av = goalAverage(g);
    if (g.loan) {
      facts.push(['Down payment', big(m.down), `${g.downPct}% of ${big(g.price)}`]);
      if (m.fees) facts.push([esc(g.feesLabel), big(m.fees), `${g.feesPct}%, not covered by the loan`]);
      facts.push(['Loan', big(m.loan), `${g.rate}% for ${plural(g.years, 'year')}`]);
      facts.push(['EMI', m.n > 0 ? `<span class="${emiShare > 40 ? 'over-t' : ''}">${inr(m.emi)}</span>` : 'Set a tenure', m.n > 0 ? `${emiShare}% of income` : 'loan tenure is 0 years']);
    } else {
      facts.push(['Target', big(g.price), m.fees ? `plus ${big(m.fees)} for ${esc(g.feesLabel.toLowerCase())}` : 'paid in full, no loan']);
      facts.push(['Saved so far', big(m.fund), `${pct(m.fund, m.need)}% of the way`]);
    }
    if (av && av.avg > 0) facts.push(['You have averaged', inr(av.avg), `a month since ${monthShort(av.first)}`]);
    const links = linkedTo(g);
    if (links.length) facts.push(['Funded by investments', inr(m.linkedValue), links.map(v => esc(v.name)).join(', ')]);
    return `
      <section class="fund rv" style="--i:1">
        <span class="eyebrow">Saved for ${esc(g.name)}</span>
        <span class="big">${num(m.fund, 'g-' + g.id)}</span>
        <span class="sub">of ${inr(m.need)}${g.loan ? ' cash needed' : ''}, ${pct(m.fund, m.need)}% there</span>
        <div class="meter ${m.fund <= 0 ? 'zero' : ''}"><i style="--w:${Math.min(pct(m.fund, m.need), 100)}%"></i></div>
        <p class="status ${cls}">${status}</p>
      </section>
      ${g.monthly > 0 ? allocWarnHtml(forecast, 2) : ''}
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
          <span class="num ${r.saved < 0 ? 'over-t' : ''}">${inr(r.saved)}<small>${r.isNow ? (r.saved < 0 ? 'over so far' : 'on track') : `${pct(r.saved, r.st.income)}% saved`}</small></span>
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

  function viewGoals(forecast) {
    if (goalId === 'new') return viewNewGoal();
    const g = goalOf(goalId);
    if (g) return viewGoal(g, forecast);
    goalId = null;
    const total = sum(S.goals, x => forecast.forGoal(x).fund);
    const cards = S.goals.map(x => {
      const m = forecast.forGoal(x);
      const dates = !x.price ? 'Set a target amount' : !m.remaining ? 'Fully saved'
        : `Target ${monthShort(x.by)} · ${m.reach ? 'Expected ' + monthShort(m.reach) : 'No finish date yet'}`;
      return `<button class="gcard" data-act="open-goal" data-gid="${x.id}">
        <span class="gname"><b>${esc(x.name)}</b><small>${esc(kindLabel(x.kind))}</small></span>
        <span class="gamt">${big(m.fund)}<small>of ${big(m.need)}</small></span>
        <span class="goal-dates">${dates}</span>
        <span class="meter ${m.fund <= 0 ? 'zero' : ''}"><i style="--w:${Math.min(pct(m.fund, m.need), 100)}%"></i></span>
      </button>`;
    }).join('');
    const body = S.goals.length
      ? `<div class="list rv" style="--i:1">${cards}<button class="add-line" data-act="new-goal">+ Add a goal</button></div>`
      : `<div class="list rv" style="--i:1"><div class="empty-state"><strong>What are you saving for?</strong>A house, a car, a trip, an emergency fund. Add a goal and Ample shows when you get there.<br><button class="primary" data-act="new-goal">Add a goal</button></div></div>`;
    return `
      <header class="top rv"><div><h1>Goals</h1><p>${S.goals.length ? `${big(total)} saved across ${plural(S.goals.length, 'goal')}` : 'Save toward the things you want'}. <button class="link inline-link" data-act="tour-goals">How goals work</button></p></div></header>
      ${allocWarnHtml(forecast)}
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
      <p class="muted rv" style="--i:3;font-size:0.8125rem;margin:12px 2px 0">${k.loan ? `Starts with a ${k.downPct}% down payment, a loan and ${k.feesPct}% for ${k.feesLabel.toLowerCase()}. All of it can be changed.` : 'Starts without a loan. You can add one, extra costs and a monthly amount later.'}</p>
      <button class="primary rv" style="--i:4;width:100%;margin-top:20px" data-act="create-goal">Create goal</button>`;
  }

  function goalMini(g, m) {
    if (m.remaining === 0) return 'Fully saved';
    return `${m.reach ? `Reach ${monthShort(m.reach)}` : 'No finish date yet'}. ${inr(m.needPerMonth)} a month on average for ${monthShort(g.by)}.`;
  }
  function viewGoal(g, forecast) {
    const f = (key, label, type, attrs = '', hint = '') => `<label class="field"><span>${label}</span><input type="${type}" data-g="${key}" data-gid="${g.id}" value="${esc(g[key])}" ${attrs}>${hint ? `<span class="hint">${hint}</span>` : ''}</label>`;
    const money = (key, label, hint = '') => f(key, label, 'number', 'inputmode="numeric" min="0" data-words', `${g[key] >= 1000 ? `= ₹${lakhWords(g[key])}` : ''}${hint && g[key] >= 1000 ? '. ' : ''}${hint}`).replace('class="hint"', 'class="hint words"');
    const form = `<p class="goal-mini" id="goalMini">${goalMini(g, forecast.forGoal(g))}</p><div class="form-grid">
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
      <div id="goalTop">${goalTop(g, forecast)}</div>
      ${disclose('t-' + g.id, 'Customise this goal', form, 3)}
      ${disclose('d-' + g.id, `Deposits <span class="muted" id="depTotal" style="font-weight:500;font-size:0.875rem">${inr(sum(g.moves, m => m.amount))}</span>`, depHtml, 4)}
      <div class="rv" style="--i:5;margin-top:32px"><button class="secondary danger" style="width:100%" data-act="del-goal" data-gid="${g.id}">Delete this goal</button></div>`;
  }

  /* ================= PLAN ================= */
  function planTotals() {
    const inc = incomeFor(thisMonth());
    const cur = itemsFor(thisMonth());
    const n = sum(cur.filter(i => i.fixed), i => i.planned);
    const w = sum(cur.filter(i => !i.fixed), i => i.planned);
    const iv = investPlanned(thisMonth());
    const s = inc - n - w, tot = Math.max(inc, n + w, 1);
    return `<div class="split"><i class="n" style="width:${n / tot * 100}%"></i><i class="w" style="width:${w / tot * 100}%"></i>${s > 0 ? `${iv > 0 ? `<i class="iv" style="width:${Math.min(iv, s) / tot * 100}%"></i>` : ''}${s - iv > 0 ? `<i class="s" style="width:${(s - Math.min(iv, s)) / tot * 100}%"></i>` : ''}` : ''}</div>
      <div class="stats">
        <div><span class="k"><i class="sw-spent"></i>Fixed ${pct(n, inc)}%</span><span class="v">${inr(n)}</span></div>
        <div><span class="k"><i class="sw-plan"></i>Variable ${pct(w, inc)}%</span><span class="v">${inr(w)}</span></div>
        <div><span class="k"><i class="sw-save"></i>Save ${pct(s, inc)}%</span><span class="v ${s < 0 ? 'over-t' : ''}">${inr(s)}</span></div>
      </div>
      ${iv > 0 ? `<p class="muted" style="font-size:0.8125rem;margin-top:10px">${inr(iv)} a month of that goes into your investments${s - iv < 0 ? `, which is ${inr(iv - s)} more than the plan leaves` : `, leaving ${inr(s - iv)}`}.</p>` : ''}`;
  }

  function investSection() {
    const list = invFor(thisMonth());
    const opts = v => Object.entries(INV).map(([k, x]) => `<option value="${k}" ${v.kind === k ? 'selected' : ''}>${x.label}</option>`).join('');
    return `<section class="section rv" style="--i:3">
        <div class="sec-head"><h2>Investments</h2><span class="num" id="invTotal">${inr(investPlanned(thisMonth()))}<small> a month</small></span></div>
        <p class="sec-note">Emergency fund, SIPs, PPF, FDs and more. Not counted as spending. Tap Invested on Home each month.</p>
        <div class="list">
          ${list.map(v => `<div class="item inv-item">
            <input class="iname" type="text" value="${esc(v.name)}" data-inv="${v.id}" data-k="name" aria-label="Name">
            <input class="iamt num" type="text" inputmode="numeric" value="${inr(v.monthly)}" data-inv="${v.id}" data-k="monthly" aria-label="Monthly amount for ${esc(v.name)}">
            <div class="inv-fields">
              <label class="mini"><span>Type</span><select data-inv="${v.id}" data-k="kind">${opts(v)}</select></label>
              <label class="mini"><span>Value now</span><input class="iamt num" type="text" inputmode="numeric" value="${inr(invValue(v))}" data-inv="${v.id}" data-k="value"></label>
              <label class="mini"><span>Return %</span><input class="num" type="number" inputmode="decimal" min="0" max="50" step="0.1" value="${v.rate}" data-inv="${v.id}" data-k="rate"></label>
              <label class="mini mini-wide"><span>Saving for</span><select data-inv="${v.id}" data-k="goalId"><option value="">No goal</option>${S.goals.map(g => `<option value="${g.id}" ${v.goalId === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
              <button class="x" data-act="del-inv" data-id="${v.id}" aria-label="Delete ${esc(v.name)}">Delete</button>
            </div>
          </div>`).join('')}
          <button class="add-line" data-act="add-inv">+ Add an investment</button>
        </div>
      </section>`;
  }

  function viewPlan() {
    const incomes = [...S.incomes].sort((a, b) => a.from.localeCompare(b.from));
    const group = (g, title, i, note) => {
      const items = itemsFor(thisMonth()).filter(x => (g === 'fixed') === !!x.fixed);
      return `<section class="section rv" style="--i:${i}">
        <div class="sec-head"><h2>${title}</h2><span class="num" data-gtotal="${g}">${inr(sum(items, x => x.planned))}</span></div>
        <p class="sec-note">${note}</p>
        <div class="list">
          ${items.map(it => `<div class="item">
            <input class="iname" type="text" value="${esc(it.name)}" data-item="${it.id}" data-k="name" aria-label="Name">
            <input class="iamt num" type="text" inputmode="numeric" value="${inr(it.planned)}" data-item="${it.id}" data-k="planned" aria-label="Monthly amount for ${esc(it.name)}" placeholder="0">
            <div class="opts">
              <span class="seg" role="group" aria-label="Group">
                <button data-act="set-group" data-item="${it.id}" data-g="needs" aria-pressed="${it.group === 'needs'}">Need</button>
                <button data-act="set-group" data-item="${it.id}" data-g="wants" aria-pressed="${it.group === 'wants'}">Want</button>
              </span>
              <button class="move" data-act="set-fixed" data-item="${it.id}" data-v="${it.fixed ? 0 : 1}" aria-label="Move ${esc(it.name)} to ${it.fixed ? 'variable' : 'fixed'} costs">To ${it.fixed ? 'variable' : 'fixed'}</button>
              <button class="x" data-act="del-item" data-id="${it.id}" aria-label="Remove ${esc(it.name)}">Remove</button>
            </div>
          </div>`).join('')}
          <button class="add-line" data-act="add-item" data-fixed="${g === 'fixed' ? 1 : 0}">+ Add a ${g === 'fixed' ? 'fixed' : 'variable'} cost</button>
        </div>
      </section>`;
    };
    return `
      <header class="top plan-top rv"><div><h1>Plan</h1><p>From ${mName(thisMonth())} on · <button class="link inline-link" data-act="tour-start">Take the tour</button></p></div>
        <button class="secondary preview-link" data-act="preview">Preview ${mName(nextMonth())} ›</button>
        ${requiresIPhoneCopy ? '<a class="link" id="privacyLink" href="#privacyPolicy" data-act="privacy" aria-controls="privacyPolicy" aria-expanded="false">Privacy policy</a>' : ''}
      </header>
      ${requiresIPhoneCopy ? iPhonePrivacyPolicy() : ''}
      <section class="pane rv" style="--i:1">
        <div class="sec-head" style="padding:0 0 4px"><h2>Income</h2><span class="num" id="incTotal">${inr(incomeFor(thisMonth()))}<small> a month</small></span></div>
        <p>Everything that comes in each month: salary in hand, freelance, consultation, business and more. Changes apply from ${mName(thisMonth())} on.</p>
        <div class="src-list">
          ${sourcesFor(thisMonth()).map(x => `<div class="item src-item">
            <input class="iname" type="text" value="${esc(x.name)}" data-src="${x.id}" data-k="name" aria-label="Name">
            <input class="iamt num" type="text" inputmode="numeric" value="${inr(x.amount)}" data-src="${x.id}" data-k="amount" aria-label="Monthly amount for ${esc(x.name)}">
            <div class="opts">
              <select class="src-kind" data-src="${x.id}" data-k="kind" aria-label="Type">${Object.entries(SRC).map(([k, l]) => `<option value="${k}" ${x.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
              <button class="x" data-act="del-src" data-id="${x.id}" aria-label="Remove ${esc(x.name)}">Remove</button>
            </div>
          </div>`).join('')}
        </div>
        <button class="link" data-act="add-src">+ Add income</button>
        <div id="planTotals">${planTotals()}</div>
      </section>
      ${group('fixed', 'Fixed costs', 2, 'Rent, bills, EMIs, subscriptions. Set the amount once and tap Pay on Home each month.')}
      ${group('variable', 'Variable costs', 3, 'Groceries, food, shopping. Log these as you spend.')}
      ${investSection()}
      <p class="muted rv" style="--i:3;font-size:0.8125rem;margin:12px 2px 0">Changing an amount, adding or removing a line applies from ${mName(thisMonth())} on. Earlier months keep what they had.</p>
      <section class="section rv" style="--i:4">
        <div class="sec-head"><h2>Backup</h2></div>
        <div class="pane">
          ${requiresIPhoneCopy ? iPhoneBackupPanel() : `
          ${datedBackups
            ? `<p class="muted" style="font-size:0.875rem;margin-bottom:6px">Ample backs up by itself about twice a day, around 3 pm and 3 am, into <b>Documents/Ample</b> on this phone, and again whenever you open it after a missed one. Recent backups and one per month are kept, and they stay even if you uninstall the app.</p>
               <p class="muted" id="backupStatus" style="font-size:0.875rem;margin-bottom:14px">Checking the last backup...</p>`
            : `<p class="muted" style="font-size:0.875rem;margin-bottom:14px">Your data stays ${native ? 'on this device' : 'in this browser'}. Copy a backup to keep separately, or restore from a file.</p>`}
          ${NB ? '<div id="mirrorStatus" role="status" hidden></div>' : ''}
          ${unreadableRaw() ? `<div class="restore-confirm" role="alert"><p><b>Some saved data could not be read.</b> A copy was kept. You can try to load it; anything unusable in it is skipped.</p><div class="backup-actions"><button class="secondary" data-act="restore-unreadable">Try to load it</button></div></div>` : ''}
          ${pendingRestore ? `<div class="restore-confirm" role="alert">
              <p><b>Replace everything with this backup?</b> It has ${plural(pendingRestore.entries.length, 'spend')}, ${plural(pendingRestore.goals.length, 'goal')} and ${plural(pendingRestore.items.length, 'budget line')}${pendingRestore.savedAt ? `, saved ${esc(relDay(isoOf(new Date(pendingRestore.savedAt))))}` : ''}. You now have ${plural(S.entries.length, 'spend')} and ${plural(S.goals.length, 'goal')}.</p>
              <div class="backup-actions"><button class="primary" data-act="restore-confirm">Replace</button><button class="secondary" data-act="restore-cancel">Cancel</button></div>
            </div>` : ''}
          <div class="backup-actions">
            ${datedBackups ? '<button class="primary" data-act="backup-now">Back up now</button>' : ''}
            <button class="secondary" data-act="restore-file" aria-describedby="restoreHint">Restore from a file</button>
            <button class="secondary" data-act="copy-backup">Copy backup</button>
          </div>
          <p class="muted" id="restoreHint" style="font-size:0.78125rem;margin-top:8px">${datedBackups ? 'In the file picker, open the menu and go to Documents, then Ample. Backups from before the rename are in Documents, then Nest.' : 'Choose an Ample backup file to review before restoring.'}</p>
          `}
          <details class="paste-restore"><summary class="muted" style="font-size:0.8125rem;margin-top:10px;cursor:pointer">Restore from pasted text</summary>
            <textarea id="backupText" placeholder="Paste a backup here, then tap Restore" aria-label="Backup text" style="margin-top:10px"></textarea>
            <button class="secondary" data-act="restore" style="margin-top:8px">Restore</button>
          </details>
        </div>
      </section>
      <section class="section danger-zone rv" style="--i:5">
        <div class="sec-head"><h2>Start over</h2></div>
        <div class="pane"><p class="muted" style="font-size:0.875rem;margin-bottom:12px">Clears your plan and old local copies kept for migration or recovery. Undo restores only the plan. ${datedBackups ? 'Ample tries to save one last backup first. ' : ''}Saved backup files are kept.</p>
          <button class="secondary danger" data-act="reset">Start over</button></div>
      </section>`;
  }

  /* ================= next month's budget ================= */
  // The preview has its own month and draft. Home's navigation and Plan's live
  // fields keep their usual meaning, and a backup can only see committed data.
  let budget = null;
  const balanceText = n => n < 0 ? `${inrX(-n)} short` : inrX(n);
  const budgetRow = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
  function renderPreview() {
    const { month } = budget;
    const { st, investing, lent, back, left } = monthMoney(month);
    const variable = st.items.filter(it => !it.fixed);
    const costs = r2(st.committed - st.fixedCommitted - st.other);
    const rows = variable.map(it => {
      const scheduled = it.hist.some(h => h.from === month);
      const spent = st.by[it.id] || 0;
      const note = [scheduled ? `Scheduled from ${mName(month)}` : '', spent ? `${inrX(spent)} spent` : ''].filter(Boolean).join(' · ');
      return `<button class="budget-line" data-act="budget-edit" data-id="${it.id}">
        <span>${esc(it.name)}${note ? `<small>${note}</small>` : ''}</span>
        <b>${inrX(it.planned)}</b><span class="budget-edit">Edit</span></button>`;
    }).join('');
    $('#preview').innerHTML = `<header class="top"><div>
        <button class="link back-link" data-act="preview-close">‹ ${view === 'home' ? 'Home' : 'Plan'}</button>
        <h1>${monthLabel(month)}</h1><p>Next month’s budget</p></div></header>
      <div id="budgetNotice" role="alert" hidden></div>
      <div class="budget-overview">
        <section class="pane">
          <span class="eyebrow">Left at month end</span>
          <strong class="budget-total ${left < 0 ? 'over-t' : ''}">${balanceText(r2(left))}</strong>
          <dl class="budget-rows">
            ${budgetRow('Income', inrX(st.income))}
            ${back ? budgetRow('Paid back to you', inrX(back)) : ''}
            ${budgetRow('Fixed costs', inrX(st.fixedCommitted))}
            ${budgetRow('Variable costs', inrX(costs))}
            ${st.other ? budgetRow('Unplanned spending', inrX(st.other)) : ''}
            ${budgetRow('Investments', inrX(investing))}
            ${lent ? budgetRow('Lent out', inrX(lent)) : ''}
          </dl>
          ${st.spent ? `<p>Includes ${inrX(st.spent)} already spent.</p>` : ''}
        </section>
        <section><div class="sec-head"><h2>Variable costs</h2></div>
          <div class="list">${rows || '<p class="empty-state">Add a variable cost in Plan to set its budget for next month.</p>'}</div>
        </section>
      </div>`;
  }

  function openPreview(fromPop = false) {
    if (budget || sheet.classList.contains('open')) return;
    budget = { month: nextMonth(), baseline: localCopy };
    $('.app').inert = $('.tabbar').inert = $('.fab').inert = true;
    $('#budget').hidden = false;
    if (requiresIPhoneCopy) $('#budget').setAttribute('aria-owns', 'toast');
    $('#budget').scrollTop = 0;
    renderPreview();
    checkBudget();
    $('[data-act="preview-close"]').focus({ preventScroll: true });
    if (!fromPop) pushLayer({ budget: 1 });
  }

  function closePreview(fromPop = false) {
    budget = null;
    $('#budget').hidden = true;
    if (requiresIPhoneCopy) $('#budget').removeAttribute('aria-owns');
    $('#preview').innerHTML = '';
    $('.app').inert = $('.tabbar').inert = $('.fab').inert = false;
    $('[data-act="preview"]')?.focus({ preventScroll: true });
    // Wait for Back to reach the base entry before pushing a queued spend.
    if (!native && !fromPop && history.state?.budget) leaveLayer();
    else if (pendingAdd) requestAdd();
  }

  function budgetScope(it, month) {
    const now = thisMonth();
    const later = it.hist.find(h => h.from > month && (!it.until || h.from <= it.until));
    const label = k => k.slice(0, 4) === month.slice(0, 4) ? mName(k) : monthLabel(k);
    const current = activeIn(it, now) ? budgetRow(`${mName(now)} stays at`, inrX(plannedFor(it, now))) : budgetRow('Starts in', monthLabel(month));
    const end = later ? budgetRow(`${label(later.from)} stays at`, inrX(plannedFor(it, later.from)))
      : it.until ? budgetRow('Last month', label(it.until)) : '<div><dt>Continues until you change it</dt></div>';
    const fixed = it.fhist.find(h => h.from > month && (!it.until || h.from <= it.until) && fixedFor(it, h.from));
    return current + end + (fixed ? budgetRow('Becomes a fixed cost', label(fixed.from)) : '');
  }

  function editBudget(id, fromPop = false) {
    if (!budget || budget.item || !checkBudget()) return;
    const { month } = budget;
    const mm = monthMoney(month);
    const it = mm.st.items.find(x => x.id === id && !x.fixed);
    if (!it || S.items.filter(x => x.id === id).length !== 1) {
      toast('Could not identify this cost. Check your plan.'); return;
    }
    budget.item = it;
    budget.before = mm.left;
    budget.lastId = id;
    $('#preview').inert = true;
    $(`[data-act="budget-edit"][data-id="${id}"]`)?.classList.add('selected');
    const editor = $('#budgetEditor');
    editor.innerHTML = `<div class="budget-scrim" data-act="budget-cancel"></div>
      <section class="budget-panel">
        <div class="budget-grab"><span class="handle" aria-hidden="true"></span>
          <span class="eyebrow">${monthLabel(month)} · Draft</span>
          <h2 id="budgetTitle">${esc(it.name)}</h2>
        </div>
        <label for="budgetAmount">Monthly budget · currently ${inrX(it.planned)}</label>
        <div class="budget-field"><span id="budgetPrefix" aria-hidden="true">₹</span>
          <input type="text" inputmode="decimal" autocomplete="off" id="budgetAmount" aria-label="${esc(it.name)} monthly budget in rupees from ${monthLabel(month)}" aria-describedby="budgetScope budgetError"></div>
        <dl id="budgetScope" class="budget-rows">${budgetScope(it, month)}</dl>
        <div id="budgetImpact" role="status" aria-atomic="true"></div>
        <section id="budgetGoals" aria-label="Effect on your goals" hidden></section>
        <div id="budgetGoalStatus" class="sr" role="status" aria-live="polite" aria-atomic="true"></div>
        <p id="budgetError" role="alert" class="over-t"></p>
        <div class="budget-actions">
          <button class="secondary" data-act="budget-cancel">Cancel</button>
          <button class="primary save" id="budgetSave" data-act="budget-save">Save from ${mName(month)}</button>
        </div>
      </section>`;
    editor.hidden = false;
    editor.style.setProperty('--drag', '0px');
    swipeToClose($('.budget-grab'), editor, () => closeBudgetEditor());
    const input = $('#budgetAmount');
    input.value = String(it.planned);
    updateBudget(input);
    positionBudget();
    if (!fromPop) pushLayer({ budget: 2 });
    input.focus({ preventScroll: true });
    input.select();
  }

  function closeBudgetEditor(fromPop = false) {
    const id = budget.item.id;
    clearBudgetGoals();
    budget.item = null;
    budget.forecast = null;
    $('#budgetEditor').hidden = true;
    $('#budgetEditor').innerHTML = '';
    $('#preview').inert = false;
    const row = $(`[data-act="budget-edit"][data-id="${id}"]`);
    row?.classList.remove('selected');
    row?.focus();
    if (!native && !fromPop && history.state?.budget === 2) history.back();
    checkBudget();
  }

  // Unlike the ordinary Plan field, an empty or partially typed number cannot
  // mean zero. Accept ungrouped digits and Indian or western thousands groups.
  function budgetAmount(text) {
    const raw = text.trim().replace(/^₹\s*/, '');
    if (!/^(?:\d+|\d{1,2}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(raw)) return null;
    const n = Number(raw.replace(/,/g, ''));
    return n <= 1e10 ? r2(n) : null;
  }

  function updateBudget(input) {
    clearBudgetGoals();
    const { item, month, before } = budget;
    // Pasted amounts may already include the currency symbol.
    $('#budgetPrefix').hidden = input.value.trimStart().startsWith('₹');
    const amount = budgetAmount(input.value);
    const bad = amount === null;
    $('#budgetSave').disabled = bad || amount === item.planned || !!budget.stale;
    input.setAttribute('aria-invalid', String(bad));
    if (budget.stale) return;
    $('#budgetError').textContent = bad ? (input.value.trim() ? 'Enter a valid amount with up to two decimal places.' : 'Enter an amount, or 0 for no budget.') : '';
    const impact = $('#budgetImpact');
    impact.hidden = bad;
    if (bad) return;
    const after = monthMoney(month, { month, id: item.id, amount });
    const delta = (Math.round(after.left * 100) - Math.round(before * 100)) / 100;
    const spent = after.st.by[item.id] || 0;
    impact.innerHTML = `<span>Left <span class="cash-prefix">at the end of </span><span class="cash-short">in </span>${mName(month)}</span>
      <div class="budget-change"><span>${balanceText(r2(before))}</span><span aria-hidden="true">→</span>
        <strong class="${after.left < 0 ? 'over-t' : ''}">${balanceText(r2(after.left))}</strong></div>
      <b>${delta ? `${inrX(Math.abs(delta))} ${delta < 0 ? 'less' : 'more'} than planned` : 'No change to money left'}</b>
      ${spent ? `<p>${inrX(spent)} already spent on ${esc(item.name)}.</p>` : ''}`;
    // Recorded spending can mask a change to the recurring plan.
    if (S.goals.length && amount !== item.planned) scheduleBudgetGoals(spent, r2(amount - item.planned));
  }

  // Check the actual saved content too. A storage event from another tab can
  // arrive after a tap, and two saves can share the same millisecond.
  const planChanged = 'Your plan changed. Review the latest amounts before editing.';
  function storageProblem(baseline, stored = baseline) {
    if (!nativeReady) return readingPhone ? 'Still checking the copy on this phone. Try again in a moment.'
      : 'Could not check the copy on this phone. Try again.';
    try {
      if (localCopy !== baseline || localStorage.getItem(KEY) !== stored) {
        return planChanged;
      }
    } catch (e) { return 'Could not read your saved plan. Try again.'; }
    return '';
  }

  function budgetProblem(month, baseline, now = thisMonth()) {
    if (month !== addMonths(now, 1)) return 'The month changed. Close the preview and check your plan.';
    return storageProblem(baseline);
  }

  function checkBudget() {
    if (!budget) return false;
    const wasStale = budget.stale;
    budget.forecast = null;
    const reason = budgetProblem(budget.month, budget.baseline);
    budget.stale = !!reason;
    const notice = $('#budgetNotice');
    notice.hidden = !reason;
    if (reason) {
      notice.innerHTML = reason + (budget.month === nextMonth() ? ' <button class="link" data-act="budget-review">Review plan</button>' : '');
      if (budget.item) {
        clearBudgetGoals();
        $('#budgetError').textContent = reason;
        $('#budgetSave').disabled = true;
        $('#budgetImpact').hidden = true;
      }
    } else if (wasStale && budget.item) updateBudget($('#budgetAmount'));
    return !reason;
  }

  function reviewBudget() {
    if (!budget || budget.item || budget.month !== nextMonth()) return;
    if (!nativeReady) { reconcile(); return; }
    // Re-read only on explicit request. Never replace an unreadable copy with defaults.
    try {
      const raw = localStorage.getItem(KEY);
      const data = JSON.parse(raw);
      if (!valid(data)) throw new Error();
      S = normalize(migrate(data));
      localCopy = raw;
      if (requiresIPhoneCopy) lastIPhoneSave = Math.max(lastIPhoneSave, S.savedAt);
    } catch (e) { toast('Could not read the latest plan.'); return; }
    undoStack.length = 0;
    undoFn = null;
    $('#toast').classList.remove('show');
    budget.baseline = localCopy;
    render();
    renderPreview();
    checkBudget();
    $('[data-act="preview-close"]').focus();
  }

  // Build exactly the same recurring history for comparison and Save. Work
  // from the original item, not the display row produced by monthMoney.
  function draftBudget() {
    const { month, item, forecast } = budget;
    const amount = budgetAmount($('#budgetAmount').value);
    if (amount === null) return { status: 'invalid' };
    const matches = S.items.filter(x => x.id === item.id);
    if (matches.length !== 1) return { status: 'invalid' };
    const it = matches[0];
    const from = startOf(it, forecast?.inputs.firstSpend);
    if (!activeIn(it, month, from) || fixedFor(it, month)) return { status: 'invalid' };
    if (amount === plannedFor(it, month)) return { status: 'unchanged' };
    const hist = writeHistory(it.hist, month, 'amount', amount, from);
    return { status: 'ready', it, items: budgetItems(it, hist) };
  }

  function budgetItems(it, hist) {
    return S.items.map(x => x === it ? { ...it, hist } : x);
  }

  function goalEstimate(m) {
    return {
      reachStatus: m.remaining === 0 ? 'funded' : m.reach ? 'projected' : 'beyondHorizon',
      reach: m.reach,
      deadlineStatus: m.passed ? 'past' : m.gapPaise === null ? 'unknown' : 'known',
      gapPaise: m.gapPaise
    };
  }

  // A fixed contribution stays in the goal forecast even when the plan cannot
  // cover it. Report the first change once, capped at the total committed.
  function commitmentChange(saved, draft, it, now) {
    if (!saved.allocated) return null;
    const start = mIdx(now), next = mKey(start + 1);
    const reset = it.hist.find(h => h.from > next);
    for (let i = 1; i < FORECAST_MONTHS; i++) {
      const k = mKey(start + i);
      if ((reset && k >= reset.from) || (it.until && k > it.until)) break;
      const uncovered = f => Math.max(0, Math.round((f.allocated - f.available(k, i)) * 100));
      const savedPaise = uncovered(saved), draftPaise = uncovered(draft);
      if (savedPaise !== draftPaise) return { month: k, savedPaise, draftPaise };
    }
    return null;
  }

  // On demand only. Keep the saved forecast for this editor, never an old
  // draft. Cash can stay unchanged even when the recurring budget moves a goal.
  function compareBudgetGoals() {
    if (!budget?.item) return { status: 'invalid' };
    const now = thisMonth(), { month, baseline } = budget;
    if (budget.stale || budgetProblem(month, baseline, now)) {
      budget.forecast = null;
      return { status: 'stale' };
    }
    const change = draftBudget();
    if (change.status !== 'ready') return change;
    if (!budget.forecast) budget.forecast = goalForecasts(now);
    const saved = budget.forecast;
    const draft = goalForecasts(now, change.items, saved.inputs);
    const goals = S.goals.map(g => ({
      id: g.id, target: g.by,
      saved: goalEstimate(saved.forGoal(g)), draft: goalEstimate(draft.forGoal(g))
    }));
    return { status: 'ready', referenceMonth: now, editMonth: month, goals,
      firstCommitmentChange: commitmentChange(saved, draft, change.it, now) };
  }

  // A finish month can stay the same even as the shortfall grows. Compare
  // exact paise, keeping unknown and past deadlines distinct from a zero gap.
  function budgetGoalChange({ target, saved, draft }, goal, month) {
    if (!goal.price || draft.reachStatus === 'funded') return null;
    const before = saved.gapPaise, after = draft.gapPaise;
    if (saved.reach === draft.reach && before === after && saved.deadlineStatus === draft.deadlineStatus) return null;
    const change = before !== null && after !== null ? after - before : 0;
    const shift = saved.reach && draft.reach ? mIdx(draft.reach) - mIdx(saved.reach) : 0;
    const missed = before === 0 && change > 0;
    const lost = saved.reach && !draft.reach;
    const priority = missed ? 0 : lost ? 1 : change > 0 ? 2 : shift > 0 ? 3 : 4;
    const restored = after === 0 && change < 0;
    const label = restored ? 'Back on track' : shift ? `${dur(Math.abs(shift))} ${shift > 0 ? 'later' : 'sooner'}`
      : lost ? 'No finish in forecast' : !saved.reach && draft.reach ? 'New estimate'
      : change > 0 ? 'Larger shortfall' : change < 0 ? 'Smaller shortfall' : 'Estimate changed';
    const tone = change < 0 || shift < 0 ? 'good-t'
      : missed || lost || change > 0 || (shift > 0 && after > 0) ? 'over-t' : '';
    const by = target === month ? mName(target) : monthLabel(target);
    let gap = '';
    if (draft.deadlineStatus === 'past') gap = 'The target date has passed.';
    else if (draft.deadlineStatus === 'unknown') gap = 'Shortfall unavailable for this target date.';
    else if (restored) gap = `The ${inrX(before / 100)} ${by} shortfall is covered.`;
    else if (before > 0 && change) gap = `${by} shortfall ${change > 0 ? 'grows' : 'falls'} from ${inrX(before / 100)} to ${inrX(after / 100)}.`;
    else if (after > 0) gap = `${inrX(after / 100)} short by the end of ${by}.`;
    const estimate = x => x.reach ? monthShort(x.reach) : 'No finish date in the forecast';
    return { name: goal.name, priority, change, label, tone, gap,
      target: monthShort(target), saved: estimate(saved), draft: estimate(draft) };
  }

  function budgetGoalRow(row) {
    return `<div class="impact-goal">
      <div class="impact-heading"><h3>${esc(row.name)}</h3><b class="${row.tone}">${row.label}</b></div>
      <dl class="impact-dates">
        <div><dt>Target</dt><dd>${row.target}</dd></div>
        <div class="impact-saved"><dt>Saved estimate</dt><dd>${row.saved}</dd></div>
        <div><dt>Draft estimate</dt><dd>${row.draft}</dd></div>
      </dl>
      ${row.gap ? `<p>${row.gap}</p>` : ''}
    </div>`;
  }

  // Fixed contributions stay in the forecast. Show their funding gap once
  // for the whole plan, even when none of the goal dates have moved.
  function commitmentMessage({ month, savedPaise, draftPaise }) {
    const when = monthLabel(month), amount = inrX(draftPaise / 100);
    if (!savedPaise) return `${when} savings fall ${amount} short of fixed goal contributions.`;
    if (!draftPaise) return `${when} savings now cover fixed goal contributions. Previously ${inrX(savedPaise / 100)} short.`;
    return `${when} shortfall for fixed goal contributions changes from ${inrX(savedPaise / 100)} to ${amount}.`;
  }

  function renderBudgetGoals(result, spent, difference) {
    // Pair names before sorting. Older backups can have duplicate IDs.
    const rows = result.goals.map((g, i) => budgetGoalChange(g, S.goals[i], result.editMonth))
      .filter(Boolean).sort((a, b) => a.priority - b.priority || b.change - a.change);
    const first = rows[0], fixed = result.firstCommitmentChange;
    if (!first && !fixed) return;
    const plan = fixed ? commitmentMessage(fixed) : '';
    const region = $('#budgetGoals');
    let summary = plan, html = plan ? `<p class="impact-fixed ${fixed.draftPaise > fixed.savedPaise ? 'over-t' : 'good-t'}">${plan}</p>` : '';
    if (first) {
      const name = esc(budget.item.name);
      const recorded = spent ? `Cash already counts ${inrX(spent)} spent on ${name}. ` : '';
      const why = `Goals use your recurring plan. This draft sets aside ${inrX(Math.abs(difference))} ${difference > 0 ? 'more' : 'less'} for ${name} from ${mName(result.editMonth)}.`;
      const more = rows.length > 1;
      html += budgetGoalRow(first) + `
        <button class="link impact-toggle" data-act="budget-details" aria-expanded="false" aria-controls="budgetGoalDetails">
          ${more ? `<span>See all ${rows.length} changes</span><span>Show fewer changes</span>` : 'Why did this change?'}
        </button>
        <div id="budgetGoalDetails" hidden>
          <p class="impact-original">Saved estimate for ${esc(first.name)} · ${first.saved}</p>
          <p>${recorded}${why}</p>
          ${rows.slice(1).map(budgetGoalRow).join('')}
        </div>`;
      summary = `${first.name}. ${first.label}. Target ${first.target}. Draft estimate ${first.draft}. ${first.gap}`
        + (more ? ` ${rows.length} goals affected.` : '') + (plan ? ' ' + plan : '');
    }
    region.innerHTML = `<span class="eyebrow" aria-hidden="true">Effect on your goals</span>${html}`;
    region.hidden = false;
    $('#budgetGoalStatus').textContent = summary.trim();
  }

  function cancelGoalTimer() {
    clearTimeout(budget.goalTimer);
    budget.goalTimer = null;
  }

  function clearBudgetGoals() {
    cancelGoalTimer();
    const region = $('#budgetGoals');
    if (region.contains(document.activeElement)) $('#budgetAmount').focus({ preventScroll: true });
    region.hidden = true;
    region.innerHTML = '';
    $('#budgetGoalStatus').textContent = '';
  }

  function scheduleBudgetGoals(spent, difference) {
    // The timer identifies this revision, even if the same cost is reopened.
    const session = budget;
    const timer = setTimeout(() => {
      if (session !== budget || session.goalTimer !== timer) return;
      session.goalTimer = null;
      const result = compareBudgetGoals();
      if (result.status === 'stale') checkBudget();
      if (result.status === 'ready') renderBudgetGoals(result, spent, difference);
    }, 200);
    session.goalTimer = timer;
  }

  // Only a successful write can replace the current state, trigger a mirror or be undone.
  function commitBudget(items) {
    const candidate = { ...S, items, savedAt: editTime() };
    if (!persistLocal(candidate)) return false;
    S = candidate;
    undoStack.length = 0;
    mirror();
    render();
    lockUntil = 0;
    if (budget) {
      budget.baseline = localCopy;
      renderPreview();
    }
    return true;
  }

  function saveBudget() {
    if (!budget?.item || !checkBudget()) return;
    cancelGoalTimer();
    const { month } = budget;
    const { status, it, items } = draftBudget();
    if (status !== 'ready') return;
    if (!commitBudget(items)) {
      $('#budgetError').textContent = 'Could not save on this device. Free up space and try again.';
      return;
    }
    const saved = budget.baseline;
    closeBudgetEditor();
    haptic();
    toast(`${it.name} saved from ${mName(month)}`, true, () => {
      if (budgetProblem(month, saved)) { toast('Your plan changed. Review it before editing.'); return; }
      if (!commitBudget(budgetItems(itemOf(it.id), it.hist))) { toast('Could not undo on this device.'); return; }
      if (budget) $(`[data-act="budget-edit"][data-id="${it.id}"]`)?.focus();
    });
  }

  /* ================= side (desktop) ================= */
  function renderSide(forecast) {
    const side = $('#side');
    if (!side || getComputedStyle(side).display === 'none') return;
    if (!forecast && S.goals.length) forecast = goalForecasts();
    const st = stats(thisMonth());
    const recent = [...S.entries].sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0)).slice(0, 5);
    const due = st.items.filter(b => b.fixed && b.planned > 0 && !st.settled.has(b.id) && (st.by[b.id] || 0) < b.planned);
    const monthBit = view === 'home'
      ? (due.length ? `<section><h2>Fixed costs due</h2><dl>${due.map(b => `<dt>${esc(b.name)}</dt><dd>${inr(b.planned - (st.by[b.id] || 0))}</dd>`).join('')}</dl></section>` : '')
      : (() => { const mm = monthMoney(thisMonth()); return `<section><h2>This month</h2><span class="v ${mm.left < 0 ? 'over-t' : ''}">${num(mm.left, 's-left')}</span><p>left at month end</p>
        <dl><dt>Spent</dt><dd>${inr(st.spent)}</dd><dt>Still planned</dt><dd>${inr(st.left)}</dd><dt>Invested</dt><dd>${inr(sum(invFor(thisMonth()), v => invIn(v.id, thisMonth())))}</dd>${mm.lent ? `<dt>Lent</dt><dd>${inr(mm.lent)}</dd>` : ''}${st.overBy ? `<dt>Over budget</dt><dd class="over-t">${inr(st.overBy)}</dd>` : ''}</dl></section>`; })();
    const openL = S.loans.filter(l => outOf(l) > 0);
    const lentBit = openL.length ? `<section><h2>Lent out</h2><span class="v">${inr(sum(openL, outOf))}</span><p>with ${plural(new Set(openL.map(l => l.name.trim().toLowerCase())).size, 'person', 'people')}. <button class="link" data-act="open-lent">See who</button></p></section>` : '';
    side.innerHTML = `
      ${monthBit}${lentBit}
      ${S.goals.slice(0, 3).map(g => { const m = forecast.forGoal(g); return `<section><h2>${esc(g.name)}</h2><span class="v">${num(m.fund, 's-' + g.id, 'big')}</span><p>of ${big(m.need)} needed</p>
        <div class="meter"><i style="--w:${Math.min(pct(m.fund, m.need), 100)}%"></i></div>
        <dl><dt>You get there</dt><dd>${m.remaining === 0 ? 'Now' : m.reach ? monthShort(m.reach) : 'No date yet'}</dd><dt>Target</dt><dd>${monthShort(g.by)}</dd></dl></section>`; }).join('')}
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

  function wealthTotals() {
    const now = thisMonth(), list = forecastFunds(forecastHoldings());
    const total = sum(list, x => x.value);
    const { planned: monthly, count } = forecastMonth(list, now);
    const w = list.length ? (total > 0 ? sum(list, x => x.value * x.v.rate) / total : sum(S.invest, v => v.rate) / S.invest.length) : 10;
    const rate = projRate == null ? Math.round(w * 2) / 2 : projRate;
    return { list, total, monthly, count, now, rate };
  }
  function projHtml(t, bodyOnly) {
    const rate = t.rate, n = projYears * 12, r = rate / 1200;
    let val = t.total, put = t.total;
    const pts = [{ m: 0, val, put }];
    // Wealth opens with today's holdings. Only future unpaid amounts are added.
    const start = mIdx(t.now);
    let varies = false;
    for (let m = 1; m <= n; m++) {
      const add = forecastMonth(t.list, mKey(start + m)).due;
      if (add !== t.monthly) varies = true;
      val = val * (1 + r) + add;
      put += add;
      if (m % Math.max(1, Math.round(n / 60)) === 0 || m === n) pts.push({ m, val, put });
    }
    const W = 320, H = 168, pL = 46, pR = 12, pT = 14, pB = 26, maxV = Math.max(val, 1) * 1.06;
    const x = m => pL + (m / n) * (W - pL - pR), y = v => pT + (1 - v / maxV) * (H - pT - pB);
    const line = k => pts.map(p => `${x(p.m).toFixed(1)},${y(p[k]).toFixed(1)}`).join(' ');
    const area = k => `${x(0).toFixed(1)},${(H - pB).toFixed(1)} ${line(k)} ${x(n).toFixed(1)},${(H - pB).toFixed(1)}`;
    const ticksX = [0, Math.round(projYears / 2), projYears];
    const body = `
      <div class="proj-head">
        <span class="k">In ${plural(projYears, 'year')}</span>
        <span class="proj-big">${big(val)}</span>
        <span class="d">${big(put)} put in, <b>${big(val - put)}</b> growth</span>
      </div>
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Projection: ${inr(val)} in ${plural(projYears, 'year')} at ${rate}% a year, of which ${inr(put)} put in">
        ${[0, .5, 1].map(f => `<line class="c-grid" x1="${pL}" y1="${y(maxV * f).toFixed(1)}" x2="${W - pR}" y2="${y(maxV * f).toFixed(1)}"/><text class="c-axis" x="${pL - 6}" y="${(y(maxV * f) + 3.5).toFixed(1)}" text-anchor="end">${compactInr(maxV * f)}</text>`).join('')}
        <polygon class="w-grow" points="${area('val')}"/>
        <polygon class="w-put" points="${area('put')}"/>
        <polyline class="w-line" points="${line('val')}"/>
        ${ticksX.map(yv => `<text class="c-axis" x="${x(yv * 12).toFixed(1)}" y="${H - 6}" text-anchor="middle">${yv === 0 ? 'Now' : `${yv}y`}</text>`).join('')}
      </svg>
      <div class="chart-leg"><span><i class="sw-put"></i>Put in</span><span><i class="sw-save"></i>Growth</span></div>
      <p class="chart-note">${varies ? 'Uses your scheduled contributions' : `Adds ${inr(t.monthly)} a month`} at ${rate}% a year, compounded monthly. Real returns vary; this is a guide, not a promise.</p>`;
    if (bodyOnly) return body;
    return `<div id="projBody">${body}</div>
      <div class="proj-controls">
        <label class="field"><span>Return: <b id="projRateVal">${rate}% a year</b></span>
          <input type="range" id="projRate" min="0" max="20" step="0.5" value="${rate}" aria-label="Expected return per year"></label>
        <div class="chips tight" role="radiogroup" aria-label="Period">${[1, 3, 5, 10, 15, 20, 30].map(yv => `<button class="chip" role="radio" aria-checked="${yv === projYears}" data-act="proj-years" data-y="${yv}">${yv}y</button>`).join('')}</div>
      </div>`;
  }
  // Only the figures and chart redraw, so the slider keeps working while it is dragged.
  function refreshProj() {
    const b = $('#projBody'); if (!b) return;
    const t = wealthTotals();
    b.innerHTML = projHtml(t, true);
    const lab = $('#projRateVal'); if (lab) lab.textContent = `${t.rate}% a year`;
    document.querySelectorAll('[data-act="proj-years"]').forEach(c => c.setAttribute('aria-checked', String(+c.dataset.y === projYears)));
  }
  function wealthHtml(i) {
    if (!S.invest.length) return `<section class="section rv" style="--i:${i}"><div class="sec-head"><h2>Wealth</h2></div>
      <div class="list"><div class="empty-state"><strong>Track what you are building</strong>Add your emergency fund, SIPs, PPF or FDs in Plan, with what they hold today, and see how they can grow.<br><button class="primary" data-act="nav" data-view="plan">Open Plan</button></div></div></section>`;
    const t = wealthTotals(), yr = t.now.slice(0, 4);
    const tints = [100, 72, 50, 34, 22, 14, 8];
    const rows = [...t.list].sort((a, b) => b.value - a.value);
    const ef = sum(t.list.filter(x => x.v.kind === 'emergency'), x => x.value);
    const needs = sum(itemsFor(t.now).filter(x => x.group === 'needs'), x => x.planned);
    const months = needs > 0 ? ef / needs : 0;
    const addedYear = sum(S.contribs.filter(c => c.date.slice(0, 4) === yr), c => c.amount);
    return `<section class="section wealth rv" style="--i:${i}">
      <div class="sec-head"><h2>Wealth</h2><span class="aside">${plural(S.invest.length, 'investment')}</span></div>
      <div class="pane chart-card">
        <span class="k">All your investments now</span>
        <span class="wealth-big">${num(t.total, 'w-total')}</span>
        <div class="flow wealth-bar" role="img" aria-label="${rows.map(x => `${esc(x.v.name)} ${inr(x.value)}`).join(', ')}">
          ${rows.map((x, k) => x.value > 0 ? `<i style="width:${x.value / Math.max(t.total, 1) * 100}%;background:color-mix(in srgb, var(--accent) ${tints[k % tints.length]}%, var(--track))"></i>` : '').join('')}
        </div>
        <div class="mix-rows">${rows.map((x, k) => {
          // Name, amount and share on one line; what it is for and what is lent out underneath.
          const g = x.v.goalId && goalOf(x.v.goalId), lentOut = sum(S.loans.filter(l => l.from === x.v.id), outOf);
          const meta = [g && g.name.trim().toLowerCase() !== x.v.name.trim().toLowerCase() ? `for ${esc(g.name)}` : '', lentOut > 0 ? `${inr(lentOut)} lent out` : ''].filter(Boolean).join(' · ');
          return `<div class="wrow"><div class="wrow-top"><span class="k"><i style="background:color-mix(in srgb, var(--accent) ${tints[k % tints.length]}%, var(--track))"></i><span class="wname">${esc(x.v.name)}</span></span><b class="num">${inr(x.value)}</b><small>${pct(x.value, t.total)}%</small></div>${meta ? `<p class="wrow-meta">${meta}</p>` : ''}</div>`;
        }).join('')}</div>
      </div>
      <div class="facts">
        <div class="fact"><span class="k">Planned this month</span><span class="v">${inr(t.monthly)}</span><span class="d">across ${plural(t.count, 'investment')}</span></div>
        <div class="fact"><span class="k">Added in ${yr}</span><span class="v">${inr(addedYear)}</span><span class="d">marked Invested on Home</span></div>
      </div>
      ${S.invest.some(v => v.kind === 'emergency') ? `<div class="pane ef-card">
        <div class="ef-top"><span class="k">Emergency fund</span><span class="v">${needs > 0 ? `${months.toFixed(1)} months` : inr(ef)}</span></div>
        <div class="meter ${months <= 0 ? 'zero' : ''}"><i style="--w:${Math.min(months / 6 * 100, 100)}%"></i></div>
        <p class="d">${needs > 0 ? (months >= 6 ? `Covers your ${inr(needs)} of monthly needs for over 6 months. A comfortable cushion.` : `Covers ${months.toFixed(1)} months of your ${inr(needs)} monthly needs. About ${inr(Math.max(needs * 6 - ef, 0))} more reaches 6 months.`) : 'Add your needs in Plan to see how many months this covers.'}</p>
      </div>` : ''}
      <div class="pane chart-card" id="projBox">${projHtml(t)}</div>
    </section>`;
  }

  function viewInsights() {
    if (viewMonth > thisMonth()) viewMonth = thisMonth();
    const st = stats(viewMonth);
    const isNow = viewMonth === thisMonth();
    const totalDays = daysInMonth(viewMonth);
    const daysElapsed = isNow ? Math.max(new Date().getDate(), 1) : totalDays;
    const saveAmt = Math.max(st.onTrack, 0), shortfall = Math.max(-st.onTrack, 0);
    const savePct = pct(st.onTrack, st.income);
    let i = 0;

    // Bills are known in advance; habits show up in everyday spending, so most of this page looks at that.
    const isBill = (id, m) => { const it = itemOf(id); return !!(it && fixedFor(it, m)); };
    const flexEs = st.es.filter(e => !isBill(e.itemId, viewMonth));
    const flexSpent = sum(flexEs, e => e.amount);
    const flexPlan = sum(st.items.filter(x => !x.fixed), x => x.planned);
    const billsSpent = st.spent - flexSpent;

    const prevM = addMonths(viewMonth, -1);
    const prevSt = prevM >= firstMonth() ? stats(prevM) : null;
    const prevPct = prevSt && prevSt.income > 0 ? pct(prevSt.onTrack, prevSt.income) : null;
    const diff = prevPct === null ? 0 : savePct - prevPct;
    // Kept = saved plus invested: money from income that was not spent.
    const strip = st.income > 0 ? `<p class="ins-strip rv" style="--i:${i++}">${shortfall
      ? `Spending <b class="over-t">${inr(shortfall)}</b> more than your income`
      : `${isNow ? 'On track to keep' : 'Kept'} <b>${savePct}%</b> of your income${prevPct !== null ? `, ${diff === 0 ? 'the same as' : `${plural(Math.abs(diff), 'point')} ${diff > 0 ? 'up on' : 'down on'}`} ${mName(prevM)}` : ''}`}</p>` : '';

    // 2. Everyday spending pace against its own budget. Red only when the month is heading over.
    const daily = Array(totalDays + 1).fill(0);
    flexEs.forEach(e => { const d = +e.date.slice(8, 10); if (d >= 1 && d <= totalDays) daily[d] += e.amount; });
    const cum = [];
    let running = 0;
    for (let d = 1; d <= daysElapsed; d++) { running += daily[d]; cum.push({ d, v: running }); }
    const projected = daysElapsed > 0 ? running / daysElapsed * totalDays : running;
    const paceOver = flexPlan > 0 && (isNow ? (daysElapsed >= 5 && projected > flexPlan * 1.05) : running > flexPlan);
    const paceMax = Math.max(flexPlan, running, 1000) * 1.1;
    const W = 320, H = 156, pL = 44, pR = 12, pT = 14, pB = 26;
    const xOf = d => pL + ((d - 1) / Math.max(totalDays - 1, 1)) * (W - pL - pR);
    const yOf = v => pT + (1 - Math.min(v / paceMax, 1)) * (H - pT - pB);
    const linePts = cum.map(p => `${xOf(p.d).toFixed(1)},${yOf(p.v).toFixed(1)}`).join(' ');
    const areaPts = cum.length ? `${xOf(1).toFixed(1)},${(H - pB).toFixed(1)} ${linePts} ${xOf(daysElapsed).toFixed(1)},${(H - pB).toFixed(1)}` : '';
    const yTicks = [0, 0.5, 1].map(f => ({ y: yOf(paceMax * f), lbl: compactInr(paceMax * f) }));
    const xTicks = [1, 10, 20, totalDays];
    const paceAside = flexPlan <= 0 ? 'no everyday budget set'
      : paceOver ? (isNow ? `heading for ${inr(projected)}` : `${inr(running - flexPlan)} over`)
      : isNow ? `on pace for ${inr(projected)}` : 'within budget';
    const paceChart = `
      <section class="section rv" style="--i:${i++}">
        <div class="sec-head"><h2>Spending pace</h2><span class="aside ${paceOver ? 'over-t' : ''}">${paceAside}</span></div>
        <div class="pane chart-card">
          <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Everyday spending: ${inr(running)} by day ${daysElapsed} of ${totalDays}${flexPlan ? ` against a ${inr(flexPlan)} budget` : ''}">
            ${yTicks.map(t => `<line class="c-grid" x1="${pL}" y1="${t.y.toFixed(1)}" x2="${W - pR}" y2="${t.y.toFixed(1)}"/><text class="c-axis" x="${pL - 6}" y="${(t.y + 3.5).toFixed(1)}" text-anchor="end">${t.lbl}</text>`).join('')}
            ${flexPlan > 0 ? `<line class="c-guide" x1="${xOf(1).toFixed(1)}" y1="${yOf(0).toFixed(1)}" x2="${xOf(totalDays).toFixed(1)}" y2="${yOf(flexPlan).toFixed(1)}"/>` : ''}
            ${areaPts ? `<polygon class="c-area ${paceOver ? 'is-over' : ''}" points="${areaPts}"/>` : ''}
            ${linePts ? `<polyline class="c-line ${paceOver ? 'is-over' : ''}" points="${linePts}"/>` : ''}
            ${cum.length ? `<circle class="c-dot ${paceOver ? 'is-over' : ''}" cx="${xOf(daysElapsed).toFixed(1)}" cy="${yOf(running).toFixed(1)}" r="4"/>` : ''}
            ${xTicks.map(d => `<text class="c-axis" x="${xOf(d).toFixed(1)}" y="${H - 6}" text-anchor="middle">${d === 1 ? 'Day 1' : d}</text>`).join('')}
          </svg>
          <div class="chart-leg">
            <span><i class="${paceOver ? 'sw-over' : 'sw-save'}"></i>Spent (${inr(running)})</span>
            ${flexPlan > 0 ? `<span><i class="sw-dash"></i>Even pace to ${inr(flexPlan)}</span>` : ''}
          </div>
          <p class="chart-note"><b>${inr(running / daysElapsed)}</b> a day so far. Fixed costs are left out.</p>
        </div>
      </section>`;

    // Facts about everyday spending
    const biggest = flexEs.reduce((a, b) => (!a || b.amount > a.amount ? b : a), null);
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const dayShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    // One month of weekdays is noise, so the pattern uses the last 3 months.
    const dowFrom = addMonths(viewMonth, -2);
    const dowEs = S.entries.filter(e => { const m = e.date.slice(0, 7); return m >= dowFrom && m <= viewMonth && e.date <= todayISO() && !isBill(e.itemId, m); });
    const byDow = [0, 0, 0, 0, 0, 0, 0], dowCounts = [0, 0, 0, 0, 0, 0, 0];
    dowEs.forEach(e => { const d = new Date(e.date + 'T00:00:00').getDay(); byDow[d] += e.amount; dowCounts[d] += 1; });
    let peakDow = -1, peakAmt = 0;
    byDow.forEach((v, idx) => { if (v > peakAmt) { peakAmt = v; peakDow = idx; } });

    // 3. Day of week, everyday spending only. The peak is drawn in ink, not the "good" green.
    const dowMax = Math.max(peakAmt, 1);
    const dW = 320, dH = 136, dTop = 22, dBot = 24, dPlotH = dH - dTop - dBot;
    const dowCols = byDow.map((v, idx) => {
      const slot = dW / 7, bw = 22, x = idx * slot + (slot - bw) / 2;
      const bh = v > 0 ? Math.max((v / dowMax) * dPlotH, 4) : 2;
      const y = dTop + (dPlotH - bh);
      const isSel = selectedDow === idx, isPeak = idx === peakDow && v > 0;
      return `<g class="c-hit" data-act="pick-dow" data-dow="${idx}" role="button" tabindex="0" aria-pressed="${isSel}" aria-label="${dayNames[idx]}: ${inr(v)} across ${plural(dowCounts[idx], 'spend')}">
        <rect class="c-hit-bg ${isSel ? 'is-sel' : ''}" x="${(idx * slot + 1).toFixed(1)}" y="2" width="${(slot - 2).toFixed(1)}" height="${dH - 4}" rx="8"/>
        ${v > 0 ? `<text class="c-val ${isSel || isPeak ? 'is-peak' : ''}" x="${(x + bw / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}" text-anchor="middle">${compactInr(v)}</text>` : ''}
        <rect class="c-col ${v === 0 ? 'is-zero' : isSel || isPeak ? 'is-peak' : ''}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw}" height="${bh.toFixed(1)}" rx="5"/>
        <text class="c-axis ${isSel ? 'is-sel' : ''}" x="${(x + bw / 2).toFixed(1)}" y="${dH - 6}" text-anchor="middle">${dayShort[idx]}</text>
      </g>`;
    }).join('');
    const dowNote = selectedDow >= 0
      ? (dowCounts[selectedDow]
        ? `<b>${dayNames[selectedDow]}</b>: ${inrX(byDow[selectedDow])} across ${plural(dowCounts[selectedDow], 'spend')}, ${inr(byDow[selectedDow] / dowCounts[selectedDow])} each on average.`
        : `<b>${dayNames[selectedDow]}</b>: nothing logged.`)
      : (peakDow >= 0 ? 'Tap a day to see its total.' : 'Log variable spends to see weekday patterns.');
    const dowChart = `
      <section class="section rv" style="--i:${i++}">
        <div class="sec-head"><h2>By weekday</h2><span class="aside">${peakDow >= 0 ? `most on ${dayNames[peakDow]}, last 3 months` : 'last 3 months'}</span></div>
        <div class="pane chart-card">
          <svg class="chart-svg" viewBox="0 0 ${dW} ${dH}" role="img" aria-label="Everyday spending by weekday${peakDow >= 0 ? `, highest on ${dayNames[peakDow]} at ${inr(peakAmt)}` : ''}">
            <line class="c-grid" x1="6" y1="${dTop + dPlotH}" x2="${dW - 6}" y2="${dTop + dPlotH}"/>
            ${dowCols}
          </svg>
          <p class="chart-note">${dowNote}</p>
        </div>
      </section>`;

    // Categories: everyday ones plus unplanned, bar = spent against plan (as on Home), top 5 first
    const cats = st.items.filter(it => !it.fixed).map(it => ({ id: it.id, name: it.name, spent: st.by[it.id] || 0, planned: it.planned })).filter(c => c.spent > 0);
    if (st.other > 0) cats.push({ id: 'other', name: 'Not in your plan', spent: st.other, planned: 0 });
    cats.sort((a, b) => b.spent - a.spent);
    const shownCats = insAllCats ? cats : cats.slice(0, 5);
    const topCats = cats.length
      ? `<div class="list">${shownCats.map(c => {
          const over = c.planned > 0 && c.spent > c.planned;
          const w = c.planned > 0 ? Math.min(c.spent / c.planned * 100, 100) : 100;
          return `<button class="cat" data-act="insight-filter" data-f="${c.id}" aria-label="${esc(c.name)}: ${inrX(c.spent)}${c.planned ? ` of ${inr(c.planned)}` : ''}. Tap to see these spends">
            <span class="name">${esc(c.name)}</span>
            <span class="left ${over ? 'over-t' : ''}">${inrX(c.spent)}</span>
            <span class="bar ${over || !c.planned ? 'is-over' : ''}"><i style="--w:${w}%"></i></span>
            <span class="meta">${c.planned > 0 ? (over ? `${inrX(c.spent - c.planned)} over the ${inr(c.planned)} plan` : `${pct(c.spent, c.planned)}% of the ${inr(c.planned)} plan`) : c.id === 'other' ? 'spends with no budget line' : 'no monthly amount set'}</span>
          </button>`;
        }).join('')}${cats.length > 5 ? `<button class="add-line" data-act="ins-cats">${insAllCats ? 'Show the top 5' : `Show all ${cats.length}`}</button>` : ''}</div>`
      : `<div class="list"><div class="empty-state"><strong>No variable spends yet</strong>Log spends in ${mName(viewMonth)} to see where the money goes.<br><button class="primary" data-act="add">Add a spend</button></div></div>`;

    // 4. Monthly trend (tap a month to switch to it)
    const nowIdx = mIdx(thisMonth()), vmIdx = mIdx(viewMonth);
    const trendEnd = nowIdx - vmIdx < 6 ? nowIdx : vmIdx;
    const trendStart = Math.max(mIdx(firstMonth()), trendEnd - 5);
    const trendMonths = [];
    for (let k = trendStart; k <= trendEnd; k++) trendMonths.push(mKey(k));
    const trendRows = trendMonths.map(m => { const s2 = stats(m); return { m, spent: s2.spent, saved: s2.onTrack }; });
    const maxBar = Math.max(1000, ...trendRows.map(r => Math.max(r.spent, Math.abs(r.saved))));
    const avgSpend = sum(trendRows, r => r.spent) / Math.max(trendRows.length, 1);
    const avgSave = sum(trendRows, r => r.saved) / Math.max(trendRows.length, 1);
    const tW = 320, tH = 158, tL = 44, tR = 10, tT = 16, tB = 26, tPlotH = tH - tT - tB, tPlotW = tW - tL - tR;
    const tSlot = tPlotW / Math.max(trendRows.length, 1);
    const tBw = Math.min(16, Math.max(8, (tSlot - 14) / 2));
    const tTicks = [0, 0.5, 1].map(f => ({ y: tT + (1 - f) * tPlotH, lbl: compactInr(maxBar * f) }));
    const tBars = trendRows.map((r, idx) => {
      const cx = tL + idx * tSlot + tSlot / 2;
      const sh = r.spent > 0 ? Math.max((r.spent / maxBar) * tPlotH, 3) : 2;
      const vh = Math.abs(r.saved) > 0 ? Math.max((Math.abs(r.saved) / maxBar) * tPlotH, 3) : 2;
      const lbl = MONTHS[+r.m.slice(5) - 1].slice(0, 3) + (r.m.slice(0, 4) !== thisMonth().slice(0, 4) ? ` ${r.m.slice(2, 4)}` : '');
      const isCur = r.m === viewMonth;
      return `<g class="c-hit" data-act="pick-trend" data-m="${r.m}" role="button" tabindex="0" aria-pressed="${isCur}" aria-label="${monthLabel(r.m)}: spent ${inr(r.spent)}, ${r.saved < 0 ? `over by ${inr(-r.saved)}` : `saved ${inr(r.saved)}`}">
        <rect class="c-hit-bg ${isCur ? 'is-sel' : ''}" x="${(tL + idx * tSlot + 3).toFixed(1)}" y="6" width="${Math.max(tSlot - 6, 20).toFixed(1)}" height="${tH - 10}" rx="8"/>
        <rect class="c-col ${r.spent === 0 ? 'is-zero' : ''}" x="${(cx - tBw - 1.5).toFixed(1)}" y="${(tT + tPlotH - sh).toFixed(1)}" width="${tBw}" height="${sh.toFixed(1)}" rx="4"/>
        <rect class="c-col ${r.saved < 0 ? 'is-over' : 'is-save'}" x="${(cx + 1.5).toFixed(1)}" y="${(tT + tPlotH - vh).toFixed(1)}" width="${tBw}" height="${vh.toFixed(1)}" rx="4"/>
        <text class="c-axis ${isCur ? 'is-sel' : ''}" x="${cx.toFixed(1)}" y="${tH - 6}" text-anchor="middle">${lbl}</text>
      </g>`;
    }).join('');
    const trendHtml = `
      <div class="pane chart-card">
        <svg class="chart-svg" viewBox="0 0 ${tW} ${tH}" role="img" aria-label="Spent and saved over ${plural(trendRows.length, 'month')}">
          ${tTicks.map(t => `<line class="c-grid" x1="${tL}" y1="${t.y.toFixed(1)}" x2="${tW - tR}" y2="${t.y.toFixed(1)}"/><text class="c-axis" x="${tL - 6}" y="${(t.y + 3.5).toFixed(1)}" text-anchor="end">${t.lbl}</text>`).join('')}
          ${tBars}
        </svg>
        <div class="chart-leg">
          <span><i class="sw-spent"></i>Spent, ${inr(avgSpend)} a month on average</span>
          <span><i class="sw-save"></i>Kept, ${inr(avgSave)} a month on average</span>
        </div>
        ${trendRows.length > 1 ? '<p class="chart-note">Tap a month to open it.</p>' : ''}
      </div>`;

    // Highlights, one line per point; like-for-like days when comparing with last month
    const notes = [];
    st.items.map(it => ({ it, over: (st.by[it.id] || 0) - it.planned })).filter(x => x.over > 0).sort((a, b) => b.over - a.over).slice(0, 3)
      .forEach(x => notes.push({ warn: true, text: `<b>${esc(x.it.name)}</b> is ${inrX(x.over)} over its ${inr(x.it.planned)} plan.` }));
    if (st.other > 0) notes.push({ warn: true, text: `<b>${inrX(st.other)}</b> spent on things that are not in your plan.` });
    if (isNow) {
      st.items.filter(it => !it.fixed && it.planned > 0 && (st.by[it.id] || 0) < it.planned && (st.by[it.id] || 0) / it.planned >= 0.8).slice(0, 3)
        .forEach(it => notes.push({ warn: false, text: `<b>${esc(it.name)}</b> has used ${pct(st.by[it.id], it.planned)}% of its plan, with ${plural(totalDays - daysElapsed + 1, 'day')} left.` }));
    }
    if (prevSt) {
      const cut = isNow ? daysElapsed : 31;
      const upTo = (m, n) => sum(S.entries.filter(e => e.date.slice(0, 7) === m && +e.date.slice(8, 10) <= n && !isBill(e.itemId, m)), e => e.amount);
      const nowFlex = upTo(viewMonth, cut), prevFlex = upTo(prevM, cut);
      if (prevFlex > 0 && nowFlex > 0) {
        const d = nowFlex - prevFlex, rel = Math.round(Math.abs(d) / prevFlex * 100);
        if (rel >= 5) notes.push({ warn: d > 0 && rel >= 10, text: `Variable spending is <b>${inr(Math.abs(d))} ${d > 0 ? 'higher' : 'lower'}</b> than ${isNow ? `the first ${plural(cut, 'day')} of ` : ''}${mName(prevM)}, ${rel}% ${d > 0 ? 'more' : 'less'}.` });
      }
    }
    if (notes.length < 3 && biggest) notes.push({ warn: false, text: `Biggest spend: <b>${inrX(biggest.amount)}</b> on ${esc(itemName(biggest.itemId))}, ${shortDate(biggest.date)}.` });
    const top3 = notes.sort((a, b) => b.warn - a.warn).slice(0, 3);
    const notesHtml = `<section class="section rv" style="--i:${i++}">
      <div class="sec-head"><h2>Highlights</h2></div>
      <div class="list insight-notes">${top3.length ? top3.map(n => `<div class="inote ${n.warn ? 'warn' : ''}"><p>${n.text}</p></div>`).join('') : `<div class="inote"><p>Nothing stands out in ${mName(viewMonth)} yet.</p></div>`}</div>
    </section>`;

    const segBtn = (t, l) => `<button role="tab" data-act="ins-tab" data-t="${t}" aria-selected="${insTab === t}">${l}</button>`;
    const seg = `<div class="seg rv" role="tablist" aria-label="Insights view">${segBtn('month', 'This month')}${segBtn('time', 'Over time')}${segBtn('wealth', 'Wealth')}</div>`;
    const catsSec = `<section class="section rv" style="--i:${i++}"><div class="sec-head"><h2>Variable costs</h2><span class="aside">${cats.length ? 'tap to see spends' : ''}</span></div>${topCats}</section>`;
    const body = insTab === 'time'
      ? `<section class="section rv" style="--i:1"><div class="sec-head"><h2>Month by month</h2><span class="aside">spent and kept</span></div>${trendHtml}</section>${dowChart}`
      : insTab === 'wealth'
        ? wealthHtml(1)
        : `${strip}${notesHtml}<div class="ins-grid"><div class="ins-col">${paceChart}</div><div class="ins-col">${catsSec}</div></div>`;
    const sub = insTab === 'month' ? monthLabel(viewMonth) : insTab === 'time' ? 'The last 6 months' : 'Everything you have invested';
    return `
      <header class="top rv"><div><h1>Insights</h1><p>${sub}</p></div>${insTab === 'month' ? stepper() : ''}</header>
      ${seg}
      ${body}`;
  }

  /* ================= render ================= */
  /* ================= LENT ================= */
  let lendForm = null, lendFrom = 'cash', recvFor = null, recvTo = 'cash', showSettled = false, lendPrefill = '';
  let lentReturn = 'activity';
  function openLent(o = {}) {
    lendForm = o.form || null; recvFor = o.recv || null; recvTo = 'cash'; lendFrom = 'cash'; lendPrefill = o.amt || '';
    if (view !== 'lent') lentReturn = view;
    if (o.focus) { const l = S.loans.find(x => x.id === o.focus); if (l && outOf(l) === 0) showSettled = true; }
    backTo = null; view = 'lent'; window.scrollTo(0, 0); render(true, 1);
    if (o.focus) setTimeout(() => { const c = $(`#loan-${o.focus}`); if (c) { c.scrollIntoView({ block: 'center', behavior: 'smooth' }); c.classList.add('just'); setTimeout(() => c.classList.remove('just'), 1600); } }, 120);
    if (lendForm) setTimeout(() => { const n = $('#lnName'); if (n) n.focus(); }, 120);
    if (recvFor) setTimeout(() => { const b = $(`[data-act="recv-save"][data-id="${recvFor}"]`); if (b) b.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 120);
  }
  // Back from the Lent page goes to wherever it was opened from.
  function lentBack() {
    lendForm = null; recvFor = null; view = lentReturn || 'activity'; window.scrollTo(0, 0); render(true, -1);
  }
  const repaidOf = l => sum(l.repays, r => r.amount);
  const outOf = l => Math.max(Math.round((l.amount - repaidOf(l)) * 100) / 100, 0);
  const placeName = id => id === 'cash' ? 'Savings account' : ((S.invest.find(v => v.id === id) || {}).name || 'a removed investment');
  const dayLabel = d => shortDate(d) + (d.slice(0, 4) !== todayISO().slice(0, 4) ? ` ${d.slice(0, 4)}` : '');
  const placeChips = (act, cur, label) => `<div class="chips" role="radiogroup" aria-label="${label}">${[['cash', 'Savings account'], ...S.invest.map(v => [v.id, v.name])]
    .map(([id, n]) => `<button type="button" class="chip" role="radio" aria-checked="${cur === id}" data-act="${act}" data-id="${id}">${esc(n)}</button>`).join('')}</div>`;
  function lendFormHtml() {
    const l = lendForm === 'new' ? null : S.loans.find(x => x.id === lendForm);
    const names = [...new Set(S.loans.map(x => x.name))];
    return `<section class="pane lend-form rv" style="--i:1">
      <h2>${l ? 'Edit loan' : 'Lend money'}</h2>
      <label class="field"><span>Who</span><input type="text" id="lnName" maxlength="40" list="lnNames" value="${l ? esc(l.name) : ''}" placeholder="Name" autocomplete="off"></label>
      <datalist id="lnNames">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <div class="lend-row">
        <label class="field"><span>Amount (₹)</span><input type="number" inputmode="decimal" min="1" id="lnAmt" value="${l ? l.amount : lendPrefill}" placeholder="0"></label>
        <label class="field"><span>Date</span><input type="date" id="lnDate" max="${maxDayISO()}" value="${l ? l.date : todayISO()}"></label>
      </div>
      <div class="field"><span>Taken from</span>${placeChips('pick-from', lendFrom, 'Taken from')}</div>
      <label class="field"><span>Note</span><input type="text" id="lnNote" maxlength="80" value="${l ? esc(l.note || '') : ''}" placeholder="Optional"></label>
      <div class="lend-actions"><button class="primary" data-act="lend-save">${l ? 'Save' : 'Add loan'}</button><button class="secondary" data-act="lend-cancel">Cancel</button>${l ? `<button class="link danger" data-act="lend-del" data-id="${l.id}">Delete</button>` : ''}</div>
    </section>`;
  }
  function recvHtml(l) {
    return `<div class="recv">
      <div class="lend-row">
        <label class="field"><span>Amount back (₹)</span><input type="number" inputmode="decimal" min="1" id="rcAmt" value="${outOf(l)}"></label>
        <label class="field"><span>Date</span><input type="date" id="rcDate" min="${l.date}" max="${maxDayISO()}" value="${todayISO() < l.date ? l.date : todayISO()}"></label>
      </div>
      <div class="field"><span>Put it into</span>${placeChips('pick-to', recvTo, 'Put it into')}</div>
      <div class="lend-actions"><button class="primary" data-act="recv-save" data-id="${l.id}">Add</button><button class="secondary" data-act="recv-cancel">Cancel</button></div>
    </div>`;
  }
  function loanCard(l) {
    const back = repaidOf(l), out = outOf(l), done = out === 0;
    const reps = [...l.repays].sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0));
    return `<div class="loan ${done ? 'done' : ''}" id="loan-${l.id}">
      <div class="loan-top">
        <div class="loan-who"><b>${esc(l.name)}</b><small>${dayLabel(l.date)}, from ${esc(placeName(l.from))}${l.note ? `. ${esc(l.note)}` : ''}</small></div>
        <div class="loan-amt"><span class="num">${inrX(done ? l.amount : out)}</span><small>${done ? 'all paid back' : back ? `still out of ${inrX(l.amount)}` : 'still out'}</small></div>
      </div>
      ${back && !done ? `<div class="meter slim"><i style="--w:${pct(back, l.amount)}%"></i></div>` : ''}
      ${reps.length ? `<div class="repays">${reps.map(r => `<div class="repay"><span>${dayLabel(r.date)}: ${inrX(r.amount)} back into ${esc(placeName(r.to))}</span><button class="x" data-act="repay-del" data-lid="${l.id}" data-id="${r.id}" aria-label="Remove this repayment">Remove</button></div>`).join('')}</div>` : ''}
      ${recvFor === l.id ? recvHtml(l) : `<div class="lend-actions">${done ? '' : `<button class="primary" data-act="recv-open" data-id="${l.id}">Got money back</button>`}<button class="secondary" data-act="lend-edit" data-id="${l.id}">Edit</button></div>`}
    </div>`;
  }
  function viewLent() {
    const open = S.loans.filter(l => outOf(l) > 0).sort((a, b) => b.date.localeCompare(a.date));
    const settled = S.loans.filter(l => outOf(l) === 0).sort((a, b) => b.date.localeCompare(a.date));
    const out = sum(open, outOf), people = new Set(open.map(l => l.name.trim().toLowerCase())).size;
    let i = 1;
    return `
      <header class="top rv"><div><button class="link back-link" data-act="lent-back">‹ ${(NAV.find(([k]) => k === lentReturn) || [0, 'Back'])[1]}</button><h1>Lent</h1><p>${open.length ? `${inr(out)} still out with ${plural(people, 'person', 'people')}` : 'Money you lend, and what comes back'}</p></div></header>
      ${lendForm ? lendFormHtml() : `<div class="rv" style="--i:${i++}"><button class="primary lend-new" data-act="lend-new">Lend money</button></div>`}
      ${open.length ? `<section class="section rv" style="--i:${i++}"><div class="sec-head"><h2>Still out</h2><span class="aside">${inr(out)}</span></div><div class="loans">${open.map(loanCard).join('')}</div></section>`
        : !settled.length && !lendForm ? `<div class="list rv" style="--i:${i++}"><div class="empty-state"><strong>Nothing lent yet</strong>Add money you lend with the date and where it came from: your savings account or an investment. When it comes back, put it into whichever you like.</div></div>` : ''}
      ${settled.length ? `<section class="section rv" style="--i:${i++}"><div class="sec-head"><h2>Paid back</h2><button class="link" data-act="lent-settled" aria-expanded="${showSettled}">${showSettled ? 'Hide' : `Show ${settled.length}`}</button></div>${showSettled ? `<div class="loans">${settled.map(loanCard).join('')}</div>` : ''}</section>` : ''}`;
  }

  const PAGES = { home: viewHome, activity: viewActivity, insights: viewInsights, goals: viewGoals, lent: viewLent, plan: viewPlan };
  let drawnOn = '';
  function render(enter = false, dir = 0) {
    if (view !== 'plan') fileJob = fileSelection = fileReview = null;
    drawnOn = todayISO();
    renderNav();
    document.body.dataset.view = view;
    const main = $('#main');
    main.style.setProperty('--dx', `${dir * 18}px`);
    main.classList.remove('enter');
    let html, forecast;
    try {
      if (view === 'goals') forecast = goalForecasts();
      html = PAGES[view](forecast);
    }
    catch (err) {
      console.error(err);
      html = `<div class="list"><div class="empty-state"><strong>This page could not be shown</strong>Your data is safe. ${view === 'goals' ? 'A goal may have a value Ample cannot work with; open it from All goals and check its numbers.' : ''}<br><button class="primary" data-act="nav" data-view="home">Go to Home</button>${view === 'goals' && goalId ? ' <button class="secondary" data-act="goals-home">All goals</button>' : ''}</div></div>`;
    }
    main.innerHTML = (nativeReady ? '' : '<div class="restore-confirm" id="recoveryStatus" role="status" hidden></div>') + html;
    if (!nativeReady) recoveryStatus();
    lockUntil = Date.now() + 350;
    if (enter) { void main.offsetWidth; main.classList.add('enter'); }
    runCounters(main);
    try { renderSide(forecast); } catch (err) { console.error(err); }
    if (view === 'plan') loadBackupStatus();
  }
  // A tab opens on the current month, so a month picked elsewhere never follows you around.
  // Going back to where a jump came from (keep) leaves the month as it was.
  function go(v, keep = false) {
    backTo = null;
    if (!keep && v !== view) { viewMonth = thisMonth(); selectedDow = -1; }
    if (v === view) {
      if (v === 'goals' && goalId) { goalId = null; window.scrollTo(0, 0); render(true, -1); return; }
      window.scrollTo({ top: 0, behavior: 'smooth' }); return;
    }
    if (v === 'goals') goalId = null;
    if (view === 'activity' && v !== 'activity') { searchQ = ''; searchAll = false; }
    const order = NAV.map(([k]) => k), at = k => order.indexOf(k === 'lent' ? lentReturn : k);
    const dir = view === 'lent' && v === lentReturn ? -1 : Math.sign(at(v) - at(view));
    view = v; window.scrollTo(0, 0); render(true, dir);
    if (v === 'goals') maybeGoalsTour();
  }

  /* ================= sheet ================= */
  const sheet = $('#sheet');
  const sh = { editing: null, item: null, date: todayISO(), amt: '', all: false };
  let spendSession = null;

  $('#keypad').innerHTML = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back']
    .map(k => `<button type="button" data-act="key" data-k="${k}" ${k === 'back' ? 'class="back" aria-label="Delete digit"' : ''}>${k === 'back' ? '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6-7 6-7z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12.5 9.5l5 5m0-5l-5 5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' : k}</button>`).join('');

  if (requiresIPhoneCopy) {
    document.body.classList.add('ios');
    sheet.classList.add('iphone');
    $('#fNote').setAttribute('enterkeyhint', 'done');
    // Focusing the note hides the categories, resetting the scroll offset.
    // Once they return, keep the note in view without moving focus.
    $('#fNote').addEventListener('blur', () => {
      const session = spendSession;
      if (!session) return;
      requestAnimationFrame(() => {
        if (session !== spendSession) return;
        const fields = $('#spendFields');
        fields.scrollTop = fields.scrollHeight;
      });
    });
    $('#keypad [data-k="."]').setAttribute('aria-label', 'Decimal point');
    // An invisible dialog owning the toast can hide Undo from VoiceOver.
    $('#budget').removeAttribute('aria-owns');
  }

  function chipOrder() {
    const since = daysAgoISO(90), uses = Object.create(null);
    S.entries.forEach(e => { if (e.date >= since) uses[e.itemId] = (uses[e.itemId] || 0) + 1; });
    // A restored plan can contain repeated IDs. Keep the first line in plan order.
    const seen = new Set(['other']);
    const items = itemsFor(thisMonth()).filter(it => {
      if (seen.has(it.id)) return false;
      seen.add(it.id);
      return true;
    });
    return items.map((it, idx) => ({ it, idx })).sort((a, b) =>
      (a.it.fixed - b.it.fixed) || ((uses[b.it.id] || 0) - (uses[a.it.id] || 0)) || (a.idx - b.idx)).map(x => x.it);
  }
  function renderChips(ranked) {
    // An older expense or a Home shortcut can refer to a line that has ended.
    // Offer it for this session only, without changing the active plan.
    const selected = sh.item !== 'other' && itemOf(sh.item);
    if (selected && !ranked.some(it => it.id === selected.id)) {
      ranked.push({ ...selected, fixed: fixedFor(selected, sh.date.slice(0, 7)), previous: true });
    }
    const variable = ranked.filter(it => !it.fixed);
    variable.splice(2, 0, { id: 'other', name: 'Other' });
    const choices = [...variable, ...ranked.filter(it => it.fixed)];
    $('#fItems').innerHTML = choices.map(({ id, name, fixed, previous }) => {
      const checked = sh.item === id;
      const label = name + (previous ? ', previous category' : '') + (fixed ? ', fixed cost' : '');
      return `<button type="button" class="chip" role="radio" aria-checked="${checked}" data-act="pick-item" data-id="${id}" tabindex="${checked ? 0 : -1}" aria-label="${esc(label)}">${esc(name)}${previous ? ' (previous)' : ''}</button>`;
    }).join('');
    layoutChips();
  }

  // Show a short list until the user asks for all categories.
  // A pick never changes their positions. Only layout and disclosure do.
  function layoutChips() {
    const box = $('#fItems'), more = $('#fMore'), form = $('#sheetForm');
    const chips = $$('#fItems .chip');
    const optional = chips.filter(c => c.dataset.id !== 'other' && c.dataset.id !== sh.item);
    const limit = sh.item === 'other' ? 4 : 3;
    for (const chip of chips) chip.hidden = false;
    // A wide dialog can show the full list unless it would crowd out the form.
    const fits = wide && !(box.offsetHeight > form.clientHeight / 3);
    if (!fits && !sh.all) {
      for (const chip of optional.slice(limit)) chip.hidden = true;
      // With long names and large text, keep room for Other and the selection.
      for (let i = Math.min(limit, optional.length) - 1; i >= 0 && box.offsetHeight > 100; i--) optional[i].hidden = true;
    }
    const expanded = !fits && sh.all;
    const hideMore = !expanded && !chips.some(c => c.hidden);
    if (hideMore && document.activeElement === more) chips.find(c => c.dataset.id === sh.item)?.focus();
    more.hidden = hideMore;
    more.setAttribute('aria-expanded', String(expanded));
    more.textContent = expanded ? 'Show fewer' : 'More categories';
  }

  function pickItem(t) {
    sh.item = t.dataset.id;
    for (const c of $$('#fItems .chip')) {
      const checked = c.dataset.id === sh.item;
      c.setAttribute('aria-checked', String(checked));
      c.tabIndex = checked ? 0 : -1;
    }
    haptic();
    renderAmt(false);
    t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  const chipDay = d => d === '0' ? todayISO() : d === 'next' ? `${nextMonth()}-01` : daysAgoISO(1);
  function renderDate() {
    const t = todayISO(), y = daysAgoISO(1), n1 = chipDay('next');
    // The "1 Dec" chip shows in the last week of the month, or when that date is already picked.
    const nb = $('#fNextChip'), lastWeek = daysInMonth(thisMonth()) - new Date().getDate() < 7;
    nb.hidden = !(lastWeek || sh.date === n1);
    nb.textContent = `1 ${mName(nextMonth()).slice(0, 3)}`;
    $$('[data-act="pick-date"]').forEach(b => b.setAttribute('aria-checked', String(chipDay(b.dataset.d) === sh.date)));
    const other = sh.date !== t && sh.date !== y && !(sh.date === n1 && !nb.hidden);
    const dc = $('.date-chip');
    dc.classList.toggle('on', other);
    $('#fDateLabel').textContent = other ? shortDate(sh.date) : 'Other day';
    $('#fDate').value = sh.date;
    $('#fDate').max = maxDayISO();
  }
  function fmtAmt(s) {
    if (!s) return '0';
    const [a, d] = s.split('.');
    return (a ? Number(a).toLocaleString('en-IN') : '0') + (d !== undefined ? '.' + d : '');
  }
  function renderAmt(bump) {
    const el = $('#fAmount');
    el.textContent = fmtAmt(sh.amt);
    if (requiresIPhoneCopy) el.style.setProperty('--digits', el.textContent.length);
    el.classList.toggle('empty', !sh.amt);
    if (bump) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
    const n = toNum(sh.amt);
    const ok = n > 0 && !!sh.item && !spendSession?.stale;
    $('#fSave').disabled = !ok;
    $('#fSave').textContent = spendSession?.stale ? 'Plan changed' : spendSession?.failed ? 'Try again'
      : n > 0 ? `${sh.editing ? 'Save' : 'Add'} ${inrX(n)}${sh.item ? ` to ${itemName(sh.item === 'other' ? '' : sh.item)}` : ''}` : (sh.editing ? 'Save' : 'Enter an amount');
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
  const defaultDate = () => viewMonth === thisMonth() ? todayISO() : viewMonth > thisMonth() ? `${viewMonth}-01` : lastDayOf(viewMonth);
  function openSheet(itemId, entry, prefill, opener = document.activeElement, replace = false) {
    if (spendSession) return;
    pendingAdd = false;
    deferWelcome();
    if (rollMonth()) render();
    const session = spendSession = { id: ++sheetId, baseline: localCopy, plan: S, opener };
    sh.editing = entry ? entry.id : null;
    sh.all = false;
    const ranked = chipOrder();
    sh.item = entry ? (itemOf(entry.itemId) ? entry.itemId : 'other') : (itemId || ranked[0]?.id || 'other');
    sh.date = entry ? entry.date : defaultDate();
    sh.amt = entry ? String(+entry.amount.toFixed(2)) : (prefill > 0 ? String(+(+prefill).toFixed(2)) : '');
    $('#fNote').value = entry ? entry.note || '' : '';
    $('#sheetTitle').textContent = entry ? 'Edit spend' : 'Add spend';
    $('#fDelete').hidden = !entry;
    $('#fLend').hidden = !!entry;
    renderDate(); renderAmt(false);
    renderChips(ranked);
    $('.sheet-panel').scrollTop = 0;
    if (requiresIPhoneCopy) $('#spendFields').scrollTop = 0;
    sheet.style.setProperty('--drag', '0px');
    sheet.classList.add('open');
    clearTimeout(toastTimer); $('#toast').classList.remove('show'); undoFn = null;
    sheet.setAttribute('aria-hidden', 'false');
    sheet.inert = false; $('.app').inert = true; $('.tabbar').inert = true; $('.fab').inert = true;
    setTimeout(() => {
      if (session === spendSession && !sheet.contains(document.activeElement)) $('#sheetForm').focus({ preventScroll: true });
    }, 60);
    pushLayer({ sheet: session.id }, replace);
  }

  // Back, a swipe or the scrim should not silently lose a rejected draft.
  function dismissSpend(fromPop = false) {
    if (!spendSession?.failed) { closeSheet(fromPop); return; }
    if (fromPop) pushLayer({ sheet: spendSession.id });
    sheet.style.setProperty('--drag', '0px');
    if (spendSession.confirming) { keepSpend(); return; }
    spendSession.confirming = true;
    $('#sheetForm').inert = true;
    $('#sheetDiscard').hidden = false;
    $('[data-act="keep-spend"]').focus();
  }
  function keepSpend() {
    spendSession.confirming = false;
    $('#sheetDiscard').hidden = true;
    $('#sheetForm').inert = false;
    ($('#fSave').disabled ? $('#sheetForm') : $('#fSave')).focus();
  }
  function closeSheet(fromPop) {
    if (!spendSession) return;
    const { opener } = spendSession;
    spendSession = null;
    $('#sheetDiscard').hidden = true;
    $('#sheetForm').inert = false;
    $('#spendError').textContent = '';
    sheet.classList.remove('open');
    sheet.setAttribute('aria-hidden', 'true');
    if (document.activeElement) document.activeElement.blur();
    sheet.inert = true; $('.app').inert = false; $('.tabbar').inert = false; $('.fab').inert = false;
    if (opener && opener !== document.body) {
      // Saving redraws the list. Return keyboard users to the replacement
      // row, or to the current page if the edit moved it out of view.
      let target = opener;
      if (!target.isConnected) {
        const { act, id, item } = opener.dataset;
        target = $$('#main [data-act]').find(el => el.dataset.act === act && el.dataset.id === id && el.dataset.item === item);
      }
      (target || $('#main')).focus({ preventScroll: true });
    } else {
      (visibleEl('.fab, .rail-add') || $('#main')).focus({ preventScroll: true });
    }
    if (!native && !fromPop && history.state?.sheet) leaveLayer();
  }

  // Android has its own Back handler. On web, remember which layer owns
  // the current entry so a fragment change can't masquerade as Back.
  let sheetId = 0, pendingAdd = false, leavingLayer = false;
  const position = () => window.navigation?.currentEntry?.index ?? history.length;
  let layerPosition = position(), currentLayer = history.state;
  function pushLayer(layer, replace = false) {
    if (native) return;
    currentLayer = { ...layer, session: bootAt };
    if (replace) history.replaceState(currentLayer, '');
    else history.pushState(currentLayer, '');
    layerPosition = position();
  }
  function leaveLayer() {
    leavingLayer = true;
    history.back();
  }
  window.addEventListener('popstate', () => {
    // Native iPhone sheets never push history. A late popstate after a
    // consumed hashchange must not dismiss the draft or its confirmation.
    if (hashLink() || requiresIPhoneCopy) return;
    layerPosition = position();
    const state = history.state;
    const owned = state?.session === bootAt;
    const previous = currentLayer;
    currentLayer = state;
    // Skip copies on the way back, never on Forward or a second event
    // for this same entry. No draft data goes into history.
    if (owned && previous?.repeat > (state.repeat || 0)
      && previous.sheet === state.sheet && previous.budget === state.budget) {
      history.back();
      return;
    }
    leavingLayer = false;
    if (spendSession) {
      if (!owned || state.sheet !== spendSession.id) dismissSpend(true);
      return;
    }
    const layer = owned && state.budget;
    if (budget?.item && layer !== 2) closeBudgetEditor(true);
    if (budget && !layer) closePreview(true);
    else if (!budget && layer) openPreview(true);
    // Forward can only reopen an eligible line from saved data. Skip the
    // orphaned editor entry if the original preview was already discarded.
    if (layer === 2 && budget && !budget.item) {
      if (budget.lastId) editBudget(budget.lastId, true);
      if (!budget.item) history.back();
    }
    if (!budget && pendingAdd) requestAdd();
  });

  // Copy the affected row as well as the list. A failed edit must not leak
  // through an old reference when the next save or phone backup runs.
  function draftSpend(entries, editing, fields, fixed) {
    const { itemId, amount, note, date } = fields;
    const next = entries.slice();
    if (editing) {
      const index = entries.findIndex(x => x.id === editing);
      if (index < 0) return null;
      const old = entries[index];
      next[index] = { ...old, ...fields };
      // Correcting only the date or note keeps a bill marked as paid.
      if (old.itemId !== itemId || r2(old.amount) !== r2(amount)) delete next[index].via;
      return { entries: next, message: 'Spend updated' };
    }
    // Logging the same tapped bill again moves the payment to its real day.
    const index = fixed ? entries.findIndex(x => x.via === 'pay' && x.itemId === itemId
      && r2(x.amount) === r2(amount) && x.date.slice(0, 7) === date.slice(0, 7)) : -1;
    if (index >= 0) {
      const old = entries[index];
      next[index] = { ...old, date, note: note || old.note };
      const action = old.date === date ? 'is already paid on' : 'payment moved to';
      return { entries: next, message: `${itemName(itemId)} ${action} ${shortDate(date)}` };
    }
    const id = uid();
    // Match normalize() so opening another tab leaves the saved bytes unchanged.
    next.push({ id, ...fields, at: Date.now() });
    return { entries: next, id };
  }

  function commitPlan(candidate, { savedAt = editTime(), resetCleanup } = {}) {
    candidate.savedAt = savedAt;
    if (!persistLocal(candidate)) return false;
    S = candidate;
    fellBack = false;
    mirror({ force: true, resetCleanup });
    return true;
  }

  function spendError(message = 'Couldn’t save this spend. Your details are still here.') {
    spendSession.failed = true;
    spendSession.stale = message === planChanged;
    $('#spendError').textContent = spendSession.stale
      ? 'Your saved data changed. Cancel and reopen Ample to review it.' : message;
    $('#fLend').hidden = $('#fDelete').hidden = true;
    // Move focus before disabling a stale submit button. Keep note focus intact.
    if (document.activeElement === document.body || (spendSession.stale && document.activeElement === $('#fSave'))) {
      $('#sheetForm').focus({ preventScroll: true });
    }
    renderAmt(false);
  }

  $('#sheetForm').addEventListener('submit', e => {
    e.preventDefault();
    const session = spendSession;
    if (!session || session.confirming || session.saving || session.stale) return;
    const amount = toNum(sh.amt);
    if (amount <= 0 || !sh.item) { const a = $('#fAmount'); a.classList.remove('shake'); void a.offsetWidth; a.classList.add('shake'); haptic(); return; }
    const problem = storageProblem(session.baseline);
    if (problem) {
      if (!nativeReady) reconcile();
      return spendError(problem);
    }
    const itemId = sh.item, note = $('#fNote').value.trim(), date = sh.date;
    if (!isDay(date) || date > maxDayISO()) return spendError('Check the date and try again.');
    const fixed = fixedFor(itemOf(itemId) || {}, date.slice(0, 7));
    const draft = draftSpend(S.entries, sh.editing, { itemId, amount, note, date }, fixed);
    if (!draft || session.plan !== S) return spendError(planChanged);
    const monthBefore = viewMonth;
    let before;
    try { before = JSON.stringify(S); } catch (e) { return spendError(); }
    session.saving = true;
    if (!commitPlan({ ...S, entries: draft.entries })) {
      session.saving = false;
      return spendError();
    }
    undoStack.push({ before, spend: true, afterUndo: () => { viewMonth = monthBefore; } });
    if (undoStack.length > 10) undoStack.shift();
    if (draft.id) {
      justAdded = { id: draft.id, itemId };
      setTimeout(() => { if (justAdded?.id === draft.id) justAdded = null; }, 2600);
    }
    haptic('MEDIUM');
    if (!searchAll) viewMonth = date.slice(0, 7);
    // A new spend must be visible: drop a search or filter that would hide it.
    if (!sh.editing && (searchQ || filter !== 'all')) { searchQ = ''; filter = 'all'; }
    render();
    closeSheet();
    if (draft.message) { showUndo(draft.message, true); return; }
    const lineNow = itemsFor(date.slice(0, 7)).find(x => x.id === itemId);
    const leftNow = lineNow && lineNow.planned > 0 && !lineNow.fixed ? lineNow.planned - (stats(date.slice(0, 7)).by[itemId] || 0) : null;
    showUndo(`${inrX(amount)} added to ${itemName(itemId)}${leftNow === null ? '' : leftNow >= 0 ? `. ${inr(leftNow)} left` : `. ${inr(-leftNow)} over`}`, true);
  });

  // Both phone sheets support the same drag gesture.
  function swipeToClose(grab, surface, close) {
    let y0 = null, dy = 0;
    grab.addEventListener('pointerdown', e => {
      if (e.target.closest('button') || (surface !== sheet && wide)) return;
      y0 = e.clientY; dy = 0; surface.classList.add('dragging'); grab.setPointerCapture(e.pointerId);
    });
    grab.addEventListener('pointermove', e => {
      if (y0 === null) return;
      dy = Math.max(0, e.clientY - y0);
      surface.style.setProperty('--drag', dy + 'px');
    });
    const end = () => {
      if (y0 === null) return;
      y0 = null; surface.classList.remove('dragging');
      if (dy > 90) close(); else surface.style.setProperty('--drag', '0px');
    };
    grab.addEventListener('pointerup', end);
    grab.addEventListener('pointercancel', end);
  }
  swipeToClose($('#sheetGrab'), sheet, dismissSpend);

  $('#fDate').addEventListener('change', e => {
    const v = e.target.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) { renderDate(); return; }
    if (v > maxDayISO()) { sh.date = maxDayISO(); toast(`Dates go up to ${shortDate(maxDayISO())}`); }
    else sh.date = v;
    renderDate();
  });
  sheet.inert = true;
  $('#fNote').addEventListener('focus', () => {
    const session = spendSession;
    setTimeout(() => {
      if (session === spendSession && document.activeElement === $('#fNote')) $('#fSave').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 350);
  });
  // Pressing Save while typing a note must not move focus first: that would bring the chips and keypad
  // back, shift Save down and make the tap miss.
  $('#fSave').addEventListener('mousedown', e => { if (document.activeElement && document.activeElement.id === 'fNote') e.preventDefault(); });

  /* ================= toast ================= */
  function toast(msg, ok, undo, retry = false) {
    if (typeof ok === 'function') { undo = ok; ok = false; }
    const t = $('#toast');
    t.classList.toggle('ok', !!ok);
    t.classList.toggle('retry', retry);
    if (ok) { t.classList.remove('show'); void t.offsetWidth; }
    undoFn = undo || null;
    t.innerHTML = `<span>${esc(msg)}</span>` + (undo ? `<button data-act="undo">${retry ? 'Try Undo again' : 'Undo'}</button>` : '');
    t.classList.add('show');
    clearTimeout(toastTimer);
    if (!retry) toastTimer = setTimeout(() => { t.classList.remove('show'); undoFn = null; }, undo ? 5000 : 2400);
  }
  function withUndo(msg, change, afterUndo) {
    const before = JSON.stringify(S);
    change(); save({ force: true }); render();
    lockUntil = Date.now() + 700;   // a second tap must not land on the row that just moved up
    undoStack.push({ before, afterUndo });
    if (undoStack.length > 10) undoStack.shift();
    showUndo(msg);
  }
  function undoCommit(previous, baseline, retry, options) {
    const problem = storageProblem(baseline);
    if (problem === planChanged) {
      toast('Saved data changed. Reopen Ample before editing.');
      return false;
    }
    if (problem || !commitPlan(previous, options)) {
      toast(problem || 'Couldn’t undo. Changes are still saved.', false, retry, true);
      return false;
    }
    return true;
  }
  function showUndo(msg, ok) {
    const baseline = localCopy;
    const u = undoStack[undoStack.length - 1];
    function undo() {
      if (!u || u !== undoStack[undoStack.length - 1]) return;
      const previous = JSON.parse(u.before);
      if (u.spend) {
        if (!undoCommit(previous, baseline, undo)) return;
      } else S = previous;
      undoStack.pop();
      if (u.afterUndo) u.afterUndo();
      if (!u.spend) save({ force: true });
      render();
      const next = undoStack[undoStack.length - 1];
      if (next) setTimeout(() => {
        if (!spendSession && !undoFn && next === undoStack[undoStack.length - 1]) showUndo('Undone. Undo again for the step before');
      }, 50);
    }
    toast(msg, ok, undo);
  }

  /* ================= actions ================= */
  function refreshGoal(g) {
    const forecast = goalForecasts(), el = $('#goalTop'), mini = $('#goalMini');
    if (el && g) { el.classList.add('static'); el.innerHTML = goalTop(g, forecast); runCounters(el); }
    if (mini && g) mini.textContent = goalMini(g, forecast.forGoal(g));
    renderSide(forecast);
  }
  function loadBackupStatus() {
    mirrorNotice();
    const el = $('#backupStatus');
    if (!el || !datedBackups) return;
    NB.status().then(r => {
      if (!el.isConnected) return;
      el.classList.remove('over-t');
      el.innerHTML = r && r.last ? `Last backup: <b>${esc(relDay(isoOf(new Date(r.last))))}, ${new Date(r.last).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</b>` : 'No backup yet. The first one runs at the next 3 pm or 3 am, or tap Back up now.';
      if (r && r.last && Date.now() - r.last > 36 * 3600e3) { el.classList.add('over-t'); el.innerHTML += '. That is over a day and a half ago: if this keeps happening, set Ample to "No restrictions" in the phone\'s battery settings.'; }
    }).catch(() => { el.textContent = 'Could not read the backup status.'; });
  }
  /* ================= iPhone Files ================= */
  function filesPlugin() {
    try {
      if (requiresIPhoneCopy && Cap.isPluginAvailable?.('AmpleFiles')) {
        return Cap.Plugins?.AmpleFiles || Cap.registerPlugin?.('AmpleFiles');
      }
    } catch { /* Copy and paste are still available. */ }
  }
  function iPhonePrivacyPolicy() {
    return `<article class="pane" id="privacyPolicy" aria-labelledby="privacyTitle" hidden>
      <header>
        <h2 id="privacyTitle" tabindex="-1">Privacy policy</h2>
        <button class="link" data-act="privacy">Close</button>
      </header>
      <p>Ample for iPhone works offline. You don’t need an account. Ample doesn’t connect to your bank, show ads, collect analytics or track you across apps or websites.</p>
      <h3>Your plan</h3>
      <p>Ample uses the income, expenses, budgets, goals, investments and loans you enter to calculate balances and projections on your iPhone. Your plan, including names and notes, isn’t sent to the developer.</p>
      <h3>Copies on your iPhone</h3>
      <p>Ample keeps your plan between visits and saves a second copy inside the app for recovery. If an update fails, this copy may still hold older details. Choose <strong>Retry phone copy</strong> in Plan when prompted.</p>
      <p>Ample asks iOS to exclude the recovery folder from device backups. Other app data may be backed up depending on your settings. Deleting Ample can remove both copies on your phone.</p>
      <h3>Backups you control</h3>
      <p>Backups you save to Files or copy to the clipboard contain your full plan in plain text. Anyone who can read the backup can see your financial details. Choose a private location. Your Files provider or Universal Clipboard may sync the copy to other devices.</p>
      <p>You can review a backup before choosing <strong>Replace</strong>. Ample tries to remove temporary transfer files after use and when it next opens. The original file stays where you saved it.</p>
      <h3>Starting over</h3>
      <p>In Plan, tap <strong>Start over</strong> twice to confirm. After saving a fresh plan, Ample tries to update the recovery copy and remove old local copies kept during upgrades or after read errors. Check for warnings if a step fails. <strong>Undo</strong> restores only the previous plan.</p>
      <p>Some preferences may remain. Resetting doesn’t clear your clipboard, exported files or existing device backups. Manage those separately on your devices and with your storage provider.</p>
      <button class="link" data-act="privacy">Back to Plan</button>
    </article>`;
  }

  // Keep the Plan fields and any pending Files review in place while reading.
  function togglePrivacy() {
    const policy = $('#privacyPolicy'), link = $('#privacyLink');
    policy.hidden = !policy.hidden;
    link.setAttribute('aria-expanded', String(!policy.hidden));
    const target = policy.hidden ? link : $('#privacyTitle');
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: policy.hidden ? 'center' : 'start' });
  }

  function iPhoneBackupPanel() {
    const files = filesPlugin();
    const saveFile = typeof files?.exportFile === 'function';
    const loadFile = typeof files?.importFile === 'function';
    return `<div class="phone-files">
      <p id="fileHint">Keep a copy before deleting Ample. Backups include financial details in plain text.${saveFile ? ' Your Files provider may sync them.' : ''}</p>
      <div id="mirrorStatus" role="status" hidden></div>
      ${unreadableRaw() ? '<p role="alert">Some saved data could not be read. The original copy has been kept.</p>' : ''}
      ${fileReview ? reviewPanel(fileReview) : ''}
      ${fileUndo && !fileReview ? '<div id="fileUndo" class="restore-confirm"><b>Backup restored</b><button class="link" data-act="undo-restore">Undo restore</button></div>' : ''}
      <p id="fileStatus" role="status" aria-live="polite" aria-atomic="true"></p>
      <div class="backup-actions">
        ${saveFile ? '<button class="primary" data-act="save-file" aria-describedby="fileHint">Save to Files</button>' : ''}
        <button class="secondary" data-act="restore-file">${loadFile ? 'Restore from Files' : 'Restore from a file'}</button>
        <button class="link" data-act="copy-backup" aria-describedby="fileHint">Copy backup</button>
      </div>
    </div>`;
  }
  function reviewPanel({ plan, version }) {
    const empty = ![plan.entries, plan.items, plan.goals, plan.sources, plan.invest, plan.contribs, plan.loans].some(rows => rows.length);
    const row = (label, key) => `<tr><th scope="row">${label}</th><td>${S[key].length}</td><td>${plan[key].length}</td></tr>`;
    return `<div class="restore-confirm" id="fileReviewPanel">
      <h3 id="fileReview" tabindex="-1">Review backup</h3>
      ${plan.savedAt ? `<p>Saved ${esc(new Date(plan.savedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }))}</p>` : ''}
      ${version === 1 ? '<p>Ample will convert this older backup to the current format.</p>' : ''}
      <table aria-label="Compare plans"><thead><tr><td></td><th scope="col">Now</th><th scope="col">Backup</th></tr></thead>
        <tbody>${row('Spends', 'entries')}${row('Budget lines', 'items')}${row('Goals', 'goals')}</tbody></table>
      ${empty ? '<p><b>This backup is empty.</b></p>' : ''}
      <p id="replaceHint">Replace removes your current plan. Save a separate copy first.</p>
      <div class="backup-actions"><button class="secondary" data-act="restore-cancel">Cancel</button>
        <button class="primary" data-act="restore-confirm" aria-describedby="replaceHint">Replace</button></div>
    </div>`;
  }
  function fileMessage(text, trigger) {
    const status = $('#fileStatus');
    if (status) status.textContent = text;
    if (!trigger) return;
    const control = $(`[data-act="${trigger}"]`);
    const details = control?.closest?.('details');
    if (details) details.open = true;
    control?.focus({ preventScroll: true });
    control?.scrollIntoView({ block: 'center' });
  }
  function canTransfer(baseline, exporting = false) {
    let problem = storageProblem(baseline);
    if (fellBack && unreadableRaw()) problem = 'Could not read the saved plan. Keep the original and check the phone copy before transferring.';
    try {
      if (!problem && !(fellBack && baseline === null) && JSON.stringify(S) !== baseline) problem = planChanged;
    } catch { problem = 'Could not read the current plan.'; }
    if (!problem && exporting && !baseline) problem = 'Save a plan before making a backup.';
    if (problem) {
      if (fileReview && problem === planChanged) { fileReview = null; render(); }
      fileMessage(problem);
    }
    return !problem;
  }
  function inspectTransfer(raw, trigger) {
    if (fileJob || view !== 'plan') return;
    fileSelection = null;
    if (fileReview) { fileReview = null; render(); }
    if (!canTransfer(localCopy)) return;
    try {
      const info = {};
      const plan = inspectIPhoneBackup(raw, info);
      fileReview = { plan, trigger, version: info.version, baseline: localCopy, month: thisMonth() };
      render();
      const heading = $('#fileReview');
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: 'start' });
    } catch (err) {
      const reason = {
        size: 'Choose a backup of 8 MiB or less.',
        version: 'This backup needs a different version of Ample.',
        month: 'A deposit falls in a future month. Check the date and time zone on this phone.'
      };
      fileMessage(reason[err.message] || 'Could not verify this backup. Check the original and try again.', trigger);
    }
  }
  async function openFiles(method) {
    const files = filesPlugin();
    if (fileJob || view !== 'plan') return;
    fileSelection = null;
    const exporting = method === 'exportFile';
    const trigger = exporting ? 'save-file' : 'restore-file';
    if (!exporting && fileReview) { fileReview = null; render(); }
    const baseline = localCopy;
    if (!canTransfer(baseline, exporting)) return;
    if (typeof files?.[method] !== 'function') {
      if (exporting) fileMessage('Files is unavailable. Try Copy backup.', trigger);
      else {
        fileSelection = { baseline };
        const input = $('#restoreFile');
        input.value = '';
        input.click();
      }
      return;
    }
    if (exporting && new TextEncoder().encode(baseline).length > IPHONE_BACKUP_BYTES) {
      fileMessage('This plan exceeds the 8 MiB Files limit.', trigger);
      return;
    }
    const job = fileJob = {};
    fileMessage('Opening Files…');
    try {
      const result = await files[method](exporting ? { json: baseline } : {});
      if (fileJob !== job) return;
      fileJob = null;
      if (result?.cancelled === true) fileMessage('Cancelled. Your plan is unchanged.', trigger);
      else if (result?.cancelled !== false) fileMessage('Files did not finish. Please try again.', trigger);
      else if (exporting) fileMessage('Backup saved to Files.', trigger);
      else if (canTransfer(baseline)) inspectTransfer(result.json, trigger);
    } catch (err) {
      if (fileJob !== job) return;
      fileJob = null;
      fileMessage(err?.code === 'TOO_LARGE' ? 'Choose a backup of 8 MiB or less.'
        : 'Could not ' + (exporting ? 'save' : 'open') + ' that file. Try another location.', trigger);
    }
  }
  // Keep the manual input when the native picker isn't registered. Bind the
  // selected file to the saved plan at launch, just like the native path.
  if (requiresIPhoneCopy) $('#restoreFile').addEventListener('cancel', () => { fileSelection = null; });
  async function readManualFile(file) {
    const selection = fileSelection;
    if (!selection) return;
    try {
      if (file.size > IPHONE_BACKUP_BYTES) return fileMessage('Choose a backup of 8 MiB or less.', 'restore-file');
      const bytes = await file.arrayBuffer();
      if (fileSelection === selection && canTransfer(selection.baseline)) {
        inspectTransfer(new TextDecoder('utf-8', { fatal: true }).decode(bytes), 'restore-file');
      }
    } catch {
      if (fileSelection === selection) fileMessage('Could not read that file.', 'restore-file');
    } finally {
      if (fileSelection === selection) fileSelection = null;
    }
  }
  function phoneJSON(result) {
    if (result && typeof result === 'object' && !Array.isArray(result)) {
      if (!Object.keys(result).length) return null;
      if (typeof result.json === 'string') return result.json;
    }
    throw Error('Invalid phone response');
  }
  // Each confirmation belongs to a single review. Switching tabs or cancelling
  // invalidates the token, even if Files or a phone read completes much later.
  async function checkPhoneCopy(review, action) {
    if (fileJob || view !== 'plan') return;
    const job = fileJob = {};
    const { baseline } = review;
    const current = () => fileJob === job && canTransfer(baseline);
    try {
      if (!current()) return;
      if (mirrorT) mirror();
      await pendingPhoneWrite;
      if (!current()) return;
      const result = await NB.loadState();
      if (!current()) return;
      const expected = initialIPhoneCopy?.normalized === baseline ? initialIPhoneCopy.original : baseline;
      const previous = phoneJSON(result);
      // Undo remains available if the preceding local replacement succeeded
      // but the phone still holds the exact pre-replacement file.
      const retrying = action !== 'replace' && copyRetry?.baseline === baseline && previous === copyRetry.expected;
      if (previous !== expected && !retrying) {
        if (fileReview) { fileReview = null; render(); }
        fileMessage('The phone copy changed. Reopen Ample to check your plan.');
        return;
      }
      if (action === 'retry') {
        if (review === copyRetry) mirror({ retry: true, force: true });
        return;
      }
      if (action === 'replace' && review.month !== thisMonth()) {
        fileReview = null;
        render();
        fileMessage('The month changed. Review the backup again.');
        return;
      }
      const replacing = action === 'replace';
      const before = S;
      const next = { ...review.plan, savedAt: editTime() };
      if (!persistLocal(next)) {
        fileMessage('Could not save. Free up space and try again. Your plan is unchanged.');
        return;
      }
      S = next;
      fellBack = false;
      goalId = null;
      viewMonth = thisMonth();
      undoStack.length = 0;
      undoFn = null;
      $('#toast').classList.remove('show');
      fileReview = null;
      fileUndo = replacing ? { plan: before, baseline: localCopy } : null;
      copyRetry = { expected: previous, baseline: localCopy };
      mirror({ force: true });
      render();
      fileMessage(replacing ? 'Plan replaced on this iPhone.' : 'Previous plan restored.', replacing ? 'undo-restore' : 'restore-file');
    } catch {
      if (fileJob === job) fileMessage('Could not check the phone copy. Try again.');
    } finally {
      if (fileJob === job) fileJob = null;
    }
  }

  // Browser and Android restores retain their original confirmation and snapshot.
  let pendingRestore = null;
  const unreadableRaw = () => { try { return localStorage.getItem(KEY + '.unreadable'); } catch (e) { return null; } };
  function restoreFrom(raw) {
    let s; try { s = JSON.parse(raw); } catch (e) { toast('That is not an Ample backup'); return; }
    if (!valid(s)) { toast('That is not an Ample backup'); return; }
    try { s = normalize(migrate(s)); } catch (e) { toast('That backup is damaged'); return; }
    pendingRestore = s;
    if (view !== 'plan') view = 'plan';
    render();
    const c = $('.restore-confirm'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  async function snapshot() {
    if (!datedBackups || !nativeReady) return;
    try { await NB.backupNow({ json: JSON.stringify(S), force: true }); } catch (e) { /* best effort */ }
  }
  const resetKeys = [KEY + '.pre-goals', KEY + '.unreadable'];
  function removeResetCopies() {
    let removed = true;
    for (const key of resetKeys) {
      try { localStorage.removeItem(key); } catch { removed = false; }
    }
    return removed;
  }

  // Android may persist the private reset before WebView flushes localStorage.
  // Bind a retry to the exact reset and old copies without sending their contents
  // to the bridge. Older bridges can ignore the optional fingerprint.
  async function resetFingerprint(json, copies) {
    if (!copies.some(value => value !== null) || !window.crypto?.subtle) return null;
    const bytes = new TextEncoder().encode(JSON.stringify([json, ...copies]));
    const digest = await window.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  async function androidResetOptions(plan, copies) {
    // A stale WebView batch can have a future timestamp after a clock change.
    // The confirmed reset and its immediate Undo both need to win on relaunch.
    const savedAt = Math.max(Date.now(), (S.savedAt || 0) + 1);
    try {
      const resetCleanup = await resetFingerprint(JSON.stringify({ ...plan, savedAt }), copies);
      return { savedAt, resetCleanup };
    } catch { return { savedAt }; } // Ordinary cleanup still works without Web Crypto.
  }

  async function resumeResetCleanup(json, fingerprint) {
    try {
      const copies = resetKeys.map(key => localStorage.getItem(key));
      // A cold load that no longer has either old key can retire the receipt.
      // A pause or a second kill during recovery must leave it available.
      if (copies.every(value => value === null)) return fingerprint;
      const match = await resetFingerprint(json, copies);
      if (!match || localCopy !== json || localStorage.getItem(KEY) !== json ||
          resetKeys.some((key, i) => localStorage.getItem(key) !== copies[i])) return;
      if (match !== fingerprint) return fingerprint;
      if (!removeResetCopies()) toast('Could not remove all old local copies.');
    } catch { /* If comparison is unavailable, leave recovery data alone. */ }
  }

  let resetting = false;
  async function startOver(button) {
    if (resetting) return;
    if (button.dataset.armed !== '1') {
      button.dataset.armed = '1';
      button.textContent = 'Tap again to start over';
      setTimeout(() => { button.dataset.armed = ''; button.textContent = 'Start over'; }, 6000);
      return;
    }
    button.dataset.armed = '';
    button.textContent = 'Start over';
    const baseline = localCopy, stored = fellBack ? unreadableAtLoad : baseline;
    const problem = storageProblem(baseline, stored);
    if (problem) return toast(problem);
    const next = defaults();
    let copies, options;
    if (datedBackups) {
      resetting = true;
      try {
        await snapshot();
        copies = resetKeys.map(key => localStorage.getItem(key));
        options = await androidResetOptions(next, copies);
      } catch { return toast('Could not check the old local copies. Try again.'); }
      finally { resetting = false; }
      // The Android backup may finish after another edit or a change in another tab.
      const changed = storageProblem(baseline, stored);
      if (changed) return toast(changed);
    }

    const previous = S;
    if (!commitPlan(next, options)) return toast('Could not start over. Your plan is unchanged.');
    // Remove only these two keys after the local ledger write succeeds.
    const removed = removeResetCopies();
    goalId = pendingRestore = null;
    undoStack.length = 0;
    render();
    lockUntil = Date.now() + 700;
    // Keep the old plan only for this Undo. A later edit must not offer it again.
    const resetCopy = localCopy;
    async function undoReset() {
      // Bind the retry to the exact restored plan if Undo beats WebView's flush.
      const undoOptions = copies ? await androidResetOptions(previous, copies) : undefined;
      if (undoCommit(previous, resetCopy, undoReset, undoOptions)) render();
    }
    toast(removed ? 'Started over' : 'Started over. Could not remove all old local copies.', false, undoReset);
  }
  const refreshPlan = () => {
    const el = $('#planTotals'); if (el) { el.classList.add('static'); el.innerHTML = planTotals(); }
    const it = $('#invTotal'); if (it) it.innerHTML = `${inr(investPlanned(thisMonth()))}<small> a month</small>`;
    const ic = $('#incTotal'); if (ic) ic.innerHTML = `${inr(incomeFor(thisMonth()))}<small> a month</small>`;
    ['fixed', 'variable'].forEach(g => { const t = document.querySelector(`[data-gtotal="${g}"]`); if (t) t.textContent = inr(sum(itemsFor(thisMonth()).filter(i => (g === 'fixed') === !!i.fixed), i => i.planned)); });
    renderSide();
  };

  const actions = {
    privacy: togglePrivacy,
    preview: () => openPreview(),
    'preview-close': () => closePreview(),
    'budget-edit': t => editBudget(t.dataset.id),
    'budget-details': t => {
      const details = $('#budgetGoalDetails');
      details.hidden = !details.hidden;
      t.setAttribute('aria-expanded', String(!details.hidden));
      if (!details.hidden) t.scrollIntoView({ block: 'center' });
    },
    'budget-cancel': () => closeBudgetEditor(),
    'budget-save': saveBudget,
    'budget-review': reviewBudget,
    nav: t => go(t.dataset.view),
    'hero-tip': () => { heroTip = !heroTip; haptic(); const p = $('#heroTip'), h = $('.hero-head'); if (p) p.hidden = !heroTip; if (h) h.setAttribute('aria-expanded', String(heroTip)); },
    'open-lent': () => { haptic(); openLent(); },
    'open-loan': t => { haptic(); openLent({ focus: t.dataset.id }); },
    'recv-home': t => { haptic(); openLent({ recv: t.dataset.id }); },
    'lent-back': () => lentBack(),
    'sheet-lend': () => { const a = toNum(sh.amt); closeSheet(); setTimeout(() => openLent({ form: 'new', amt: a > 0 ? String(a) : '' }), 80); },
    'lend-new': () => { lendPrefill = ''; lendForm = 'new'; lendFrom = 'cash'; recvFor = null; haptic(); render(); setTimeout(() => { const n = $('#lnName'); if (n) n.focus(); }, 80); },
    'lend-edit': t => { const l = S.loans.find(x => x.id === t.dataset.id); if (!l) return; lendForm = l.id; lendFrom = l.from; recvFor = null; haptic(); render(); window.scrollTo(0, 0); },
    'lend-cancel': () => { lendForm = null; lendPrefill = ''; render(); },
    'pick-from': t => { lendFrom = t.dataset.id; $$('[data-act="pick-from"]').forEach(c => c.setAttribute('aria-checked', String(c.dataset.id === lendFrom))); haptic(); },
    'pick-to': t => { recvTo = t.dataset.id; $$('[data-act="pick-to"]').forEach(c => c.setAttribute('aria-checked', String(c.dataset.id === recvTo))); haptic(); },
    'lend-save': () => {
      const name = $('#lnName').value.trim(), amount = Math.round(toNum($('#lnAmt').value) * 100) / 100, date = $('#lnDate').value, note = $('#lnNote').value.trim();
      if (!name) { toast('Add who you lent it to'); $('#lnName').focus(); return; }
      if (!(amount > 0)) { toast('Enter the amount'); $('#lnAmt').focus(); return; }
      if (!isDay(date) || date > maxDayISO()) { toast(`Pick a date up to ${shortDate(maxDayISO())}`); return; }
      const editing = lendForm !== 'new' ? S.loans.find(x => x.id === lendForm) : null;
      if (editing && amount < repaidOf(editing)) { toast(`${inrX(repaidOf(editing))} has already come back`); $('#lnAmt').focus(); return; }
      if (editing && editing.repays.some(r => r.date < date)) { toast(`Some came back on ${dayLabel([...editing.repays].map(r => r.date).sort()[0])}. Pick that day or earlier`); return; }
      let from = lendFrom;
      if (from !== 'cash') {
        const v = S.invest.find(x => x.id === from);
        if (!v) from = editing ? editing.from : 'cash';   // taken from an investment since removed
        else { const have = invValue(v) + (editing && editing.from === v.id ? editing.amount : 0); if (amount > have) { toast(`${v.name} has ${inr(have)}`); return; } }
      }
      haptic('MEDIUM'); lendForm = null; lendPrefill = '';
      if (editing) withUndo('Loan updated', () => Object.assign(editing, { name, amount, date, from, note }));
      else withUndo(`${inrX(amount)} lent to ${name}`, () => S.loans.push({ id: uid(), name, amount, date, from, note, at: Date.now(), repays: [] }));
    },
    'lend-del': t => { const l = S.loans.find(x => x.id === t.dataset.id); if (!l) return; lendForm = null; haptic(); withUndo(`Loan to ${l.name} deleted`, () => { S.loans = S.loans.filter(x => x.id !== l.id); }); },
    'recv-open': t => { recvFor = t.dataset.id; recvTo = 'cash'; lendForm = null; haptic(); render(); },
    'recv-cancel': () => { recvFor = null; render(); },
    'recv-save': t => {
      const l = S.loans.find(x => x.id === t.dataset.id); if (!l) return;
      const amount = Math.round(toNum($('#rcAmt').value) * 100) / 100, date = $('#rcDate').value;
      if (!(amount > 0)) { toast('Enter the amount'); $('#rcAmt').focus(); return; }
      if (amount > outOf(l)) { toast(`Only ${inrX(outOf(l))} is still out`); $('#rcAmt').value = outOf(l); return; }
      if (!isDay(date) || date > maxDayISO()) { toast(`Pick a date up to ${shortDate(maxDayISO())}`); return; }
      if (date < l.date) { toast(`It was lent on ${dayLabel(l.date)}. Pick that day or later`); return; }
      const to = recvTo === 'cash' || S.invest.some(v => v.id === recvTo) ? recvTo : 'cash';
      const full = amount === outOf(l);
      recvFor = null; haptic('MEDIUM');
      withUndo(`${inrX(amount)} from ${l.name} into ${placeName(to)}${full ? '. All paid back' : ''}`, () => l.repays.push({ id: uid(), amount, date, to, at: Date.now() }));
    },
    'repay-del': t => { const l = S.loans.find(x => x.id === t.dataset.lid); if (!l) return; haptic(); withUndo('Repayment removed', () => { l.repays = l.repays.filter(r => r.id !== t.dataset.id); }); },
    'lent-settled': () => { showSettled = !showSettled; render(); },
    prev: () => { if (viewMonth <= firstMonth()) return; viewMonth = addMonths(viewMonth, -1); selectedDow = -1; haptic(); render(true, -1); },
    next: () => { if (viewMonth < maxView()) { viewMonth = addMonths(viewMonth, 1); selectedDow = -1; haptic(); render(true, 1); } },
    add: t => {
      if (!backupBlocksAdd()) openSheet(t.dataset.item, null, toNum(t.dataset.amt || 0), t);
    },
    edit: t => { const e = S.entries.find(x => x.id === t.dataset.id); if (e) openSheet(null, e, null, t); },
    'sheet-close': () => requiresIPhoneCopy ? dismissSpend() : closeSheet(),
    'dismiss-spend': () => dismissSpend(),
    'keep-spend': keepSpend,
    'discard-spend': () => closeSheet(),
    'sheet-delete': () => {
      const id = sh.editing;
      if (!id || !spendSession || spendSession.failed) return;
      // A newer phone copy can contain the same ID with a different amount.
      if (spendSession.plan !== S || storageProblem(spendSession.baseline)) {
        $('#sheetForm').focus({ preventScroll: true });
        return spendError(planChanged);
      }
      closeSheet();
      haptic('MEDIUM'); withUndo('Spend deleted', () => { S.entries = S.entries.filter(e => e.id !== id); });
    },
    key: t => pressKey(t.dataset.k),
    'pick-item': pickItem,
    'toggle-items': () => { sh.all = !sh.all; layoutChips(); },
    'pick-date': t => { sh.date = chipDay(t.dataset.d); haptic(); renderDate(); },
    pay: t => {
      const it = itemOf(t.dataset.item); if (!it) return;
      const st = stats(viewMonth), line = st.items.find(x => x.id === it.id);
      const amount = r2(Math.max((line ? line.planned : plannedFor(it, viewMonth)) - (st.by[it.id] || 0), 0)); if (!amount) return;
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
    invest: t => {
      const v = S.invest.find(x => x.id === t.dataset.inv); if (!v) return;
      const line = invMonth(viewMonth).find(x => x.id === v.id);
      const amount = r2(Math.max((line ? line.monthly : invMonthly(v, viewMonth)) - invIn(v.id, viewMonth), 0)); if (!amount) return;
      haptic('MEDIUM'); justPaid = v.id;
      withUndo(`${inr(amount)} invested in ${v.name}`, () => S.contribs.push({ id: uid(), invId: v.id, amount, date: defaultDate(), at: Date.now(), via: 'pay' }));
    },
    uninvest: t => {
      const v = S.invest.find(x => x.id === t.dataset.inv); if (!v) return;
      haptic();
      withUndo(`${v.name} marked not done`, () => { S.contribs = S.contribs.filter(c => !(c.invId === v.id && c.date.slice(0, 7) === viewMonth && c.via === 'pay')); });
    },
    'edit-due': t => {
      const inp = document.createElement('input');
      inp.type = 'text'; inp.inputMode = 'decimal'; inp.className = 'due-input num';
      inp.value = String(+t.dataset.amt || ''); inp.dataset.due = t.dataset.key; inp.dataset.orig = t.dataset.amt;
      inp.setAttribute('aria-label', 'Amount for this month only');
      const [kind, id, month] = t.dataset.key.split(':'), row = t.closest('.bill');
      t.replaceWith(inp);
      if (row && month >= thisMonth()) {
        const it = lineOf(kind, id), bar = document.createElement('div');
        bar.className = 'once-bar';
        bar.innerHTML = `<span>For ${mName(month)} only</span><button type="button" class="link" data-act="skip-bill" data-kind="${kind}" data-item="${id}" aria-label="Skip ${esc(it ? it.name : '')} in ${mName(month)}">Skip ${mName(month)}</button>`;
        row.appendChild(bar);
      }
      inp.focus(); inp.select();
    },
    'skip-bill': t => {
      const it = lineOf(t.dataset.kind, t.dataset.item); if (!it) return;
      const inp = document.querySelector('.due-input'); if (inp) inp.dataset.due = '';   // the half-typed amount no longer applies
      haptic();
      // Part-paid costs keep what was paid and drop the rest.
      withUndo(`${it.name} skipped in ${mName(viewMonth)}`, () => setOnce(it, viewMonth, putIn(t.dataset.kind, it.id, viewMonth)));
    },
    unskip: t => {
      const it = lineOf(t.dataset.kind, t.dataset.item); if (!it) return;
      haptic(); withUndo(`${it.name} is back in ${mName(viewMonth)}`, () => setOnce(it, viewMonth, null));
    },
    'add-src': () => {
      const kind = S.sources.some(x => x.kind === 'salary' && srcActive(x, thisMonth())) ? 'freelance' : 'salary', m = thisMonth();
      const x = { id: uid(), name: SRC[kind], kind, from: m, until: null, hist: [{ from: m, amount: 0 }] };
      S.sources.push(x); save(); render();
      const el = $(`[data-src="${x.id}"][data-k="amount"]`); if (el) { el.focus(); }
    },
    'del-src': t => {
      const x = S.sources.find(y => y.id === t.dataset.id); if (!x) return;
      withUndo(`${x.name} removed from ${mName(thisMonth())} on`, () => {
        if (x.from >= thisMonth()) S.sources = S.sources.filter(y => y.id !== x.id);
        else x.until = addMonths(thisMonth(), -1);
      });
    },
    'add-inv': () => {
      const kind = S.invest.some(v => v.kind === 'emergency') ? 'mf' : 'emergency', m = thisMonth();
      const v = { id: uid(), name: INV[kind].label, kind, rate: INV[kind].rate, base: 0, baseAt: 0, from: m, until: null, hist: [{ from: m, amount: 0 }] };
      S.invest.push(v); save(); render();
      const el = $(`[data-inv="${v.id}"][data-k="name"]`); if (el) { el.focus(); el.select(); }
    },
    'del-inv': t => {
      const v = S.invest.find(x => x.id === t.dataset.id); if (!v) return;
      if (t.dataset.armed !== '1') { t.dataset.armed = '1'; t.textContent = 'Confirm'; toast(`Deletes ${v.name} and its history. Tap Confirm.`); setTimeout(() => { if (t.isConnected) { t.dataset.armed = ''; t.textContent = 'Delete'; } }, 6000); return; }
      withUndo(`${v.name} deleted`, () => { S.invest = S.invest.filter(x => x.id !== v.id); S.contribs = S.contribs.filter(c => c.invId !== v.id); });
    },
    'proj-years': t => { projYears = +t.dataset.y; haptic(); refreshProj(); },
    'clear-search': () => { searchQ = ''; const inp = $('#actSearch'); if (inp) { inp.value = ''; inp.focus(); } const clr = $('#actClear'); if (clr) clr.hidden = true; const b = $('#actBody'); if (b) b.innerHTML = activityBody(); },
    'toggle-scope': () => { searchAll = !searchAll; haptic(); render(); },
    'pick-dow': t => { const d = +t.dataset.dow; selectedDow = selectedDow === d ? -1 : d; haptic(); const y = window.scrollY; render(); window.scrollTo(0, y); const f = document.querySelector(`[data-act="pick-dow"][data-dow="${d}"]`); if (f) f.focus({ preventScroll: true }); },
    'ins-cats': () => { insAllCats = !insAllCats; const y = window.scrollY; render(); window.scrollTo(0, y); },
    'pick-trend': t => { const m = t.dataset.m; if (!isMonth(m)) return; const dir = m < viewMonth ? -1 : 1; viewMonth = m; selectedDow = -1; insTab = 'month'; try { localStorage.setItem('nest.insTab', insTab); } catch (e) { /* ignore */ } haptic(); window.scrollTo(0, 0); render(true, dir); },
    'ins-tab': t => { const v = t.dataset.t; if (v === insTab) return; insTab = v; try { localStorage.setItem('nest.insTab', v); } catch (e) { /* ignore */ } haptic(); window.scrollTo(0, 0); render(); },
    'insight-filter': t => { backTo = 'insights'; filter = t.dataset.f; insAllCats = false; searchQ = ''; searchAll = false; view = 'activity'; haptic(); window.scrollTo(0, 0); render(true, -1); },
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
      withUndo(`${g.name} deleted`, () => { S.goals = S.goals.filter(x => x.id !== g.id); S.invest.forEach(v => { if (v.goalId === g.id) v.goalId = null; }); }, () => { goalId = g.id; });
    },
    'retry-recovery': () => reconcile(),
    'retry-mirror': () => { if (mirrorFailed) mirror({ retry: true }); },
    'replace-phone-copy': () => { if (copyRetry?.protected) checkPhoneCopy(copyRetry, 'retry'); },
    'save-file': () => openFiles('exportFile'),
    'undo-restore': () => { if (fileUndo) checkPhoneCopy(fileUndo, 'undo'); },
    'backup-now': async t => {
      if (!datedBackups) return;
      if (!nativeReady) { toast('Still checking the copy on this phone. Try again in a moment.'); reconcile(); return; }
      t.disabled = true; t.textContent = 'Backing up...';
      try { const r = await NB.backupNow({ json: JSON.stringify(S), force: false }); haptic('MEDIUM'); toast(r && r.skipped ? 'Already backed up, nothing changed' : 'Saved to Documents/Ample'); loadBackupStatus(); }
      catch (e) { toast('Backup failed. Try again.'); }
      t.disabled = false; t.textContent = 'Back up now';
    },
    'restore-file': () => {
      if (requiresIPhoneCopy) return openFiles('importFile');
      const i = $('#restoreFile'); if (i) { i.value = ''; i.click(); }
    },
    'restore-confirm': async () => {
      if (requiresIPhoneCopy) return fileReview && checkPhoneCopy(fileReview, 'replace');
      if (!pendingRestore) return;
      const next = pendingRestore; pendingRestore = null;
      await snapshot();
      goalId = null;
      withUndo('Backup restored', () => { S = next; viewMonth = thisMonth(); try { localStorage.removeItem(KEY + '.unreadable'); } catch (e) { /* ignore */ } });
    },
    'restore-cancel': () => {
      if (requiresIPhoneCopy) {
        const trigger = fileReview?.trigger;
        fileJob = fileReview = null;
        render();
        fileMessage('Restore cancelled. Your plan is unchanged.', trigger);
        return;
      }
      pendingRestore = null; render();
    },
    'restore-unreadable': () => { const raw = unreadableRaw(); if (raw) restoreFrom(raw); },
    toggle: t => {
      const k = t.dataset.key; open[k] = !open[k];
      const sec = t.closest('.disclose'); sec.classList.toggle('open', open[k]); t.setAttribute('aria-expanded', open[k]);
    },
    'toggle-m': t => { const w = t.closest('.mwrap'); const o = w.classList.toggle('open'); t.setAttribute('aria-expanded', o); },
    'set-group': t => { const it = itemOf(t.dataset.item); if (!it || it.group === t.dataset.g) return; it.group = t.dataset.g; save(); haptic(); render(); },
    'set-fixed': t => {
      const it = itemOf(t.dataset.item), fixed = t.dataset.v === '1', month = thisMonth();
      if (!it || fixedFor(it, month) === fixed) return;
      haptic();
      withUndo(`${it.name} is now a ${fixed ? 'fixed' : 'variable'} cost from ${mName(month)} on`, () => setFixed(it, fixed, month));
    },
    'add-item': t => {
      const fx = t.dataset.fixed === '1';
      const it = { id: uid(), name: 'New line', group: 'needs', planned: 0, fixed: fx, from: thisMonth(), until: null, hist: [{ from: thisMonth(), amount: 0 }], fhist: [{ from: thisMonth(), fixed: fx }] };
      S.items.push(it); save(); render();
      const el = $(`[data-item="${it.id}"][data-k="name"]`); if (el) { el.focus(); el.select(); }
    },
    'del-item': t => {
      const it = itemOf(t.dataset.id); if (!it) return;
      const n = S.entries.filter(e => e.itemId === it.id && e.date.slice(0, 7) >= thisMonth()).length;
      if (n && t.dataset.armed !== '1') {
        t.dataset.armed = '1'; t.textContent = 'Confirm';
        toast(`${plural(n, 'spend')} this month will show as unplanned. Tap Confirm to remove.`);
        setTimeout(() => { if (t.isConnected) { t.dataset.armed = ''; t.textContent = 'Remove'; } }, 4000);
        return;
      }
      // Ends the line from this month on; earlier months keep it. A line added this month is simply removed.
      withUndo(`${it.name} removed from ${mName(thisMonth())} on`, () => {
        if (startOf(it) >= thisMonth()) S.items = S.items.filter(i => i.id !== it.id);
        else it.until = addMonths(thisMonth(), -1);
      });
    },
    'add-income': () => {
      let from = addMonths(thisMonth(), 1);
      while (S.incomes.some(r => r.from === from)) from = addMonths(from, 1);
      S.incomes.push({ from, amount: incomeFor(from) }); save(); render();
      const el = $(`[data-income][data-k="amount"][data-from="${from}"]`); if (el) { el.focus(); el.select(); }
    },
    'del-income': t => withUndo('Salary line removed', () => { S.incomes = S.incomes.filter(r => r.from !== t.dataset.from); }),
    'copy-backup': async () => {
      if (requiresIPhoneCopy && !canTransfer(localCopy, true)) return;
      const text = requiresIPhoneCopy ? localCopy : JSON.stringify(S);
      try { await navigator.clipboard.writeText(text); toast('Backup copied. Paste it somewhere safe.'); }
      catch (e) {
        const ta = $('#backupText'), det = ta && ta.closest('details');
        if (det) det.open = true;
        if (ta) { ta.value = text; ta.focus(); ta.select(); }
        try { if (document.execCommand('copy')) toast('Backup copied'); else toast('Select the text and copy it'); } catch (_) { toast('Select the text and copy it'); }
      }
    },
    restore: () => {
      const raw = requiresIPhoneCopy ? $('#backupText').value : $('#backupText').value.trim();
      if (!raw) { toast('Paste a backup into the box first'); $('#backupText').focus(); return; }
      if (requiresIPhoneCopy) return inspectTransfer(raw, 'restore');
      restoreFrom(raw);
    },
    reset: startOver,
    undo: () => { if (undoFn && !budget?.item) { const f = undoFn; undoFn = null; $('#toast').classList.remove('show'); f(); haptic(); } },
  };

  // These actions change the current plan before calling save(). Keep navigation
  // and draft entry available while the existing copy is being checked.
  const planWrites = new Set([
    'lend-save', 'lend-del', 'recv-save', 'repay-del', 'sheet-delete', 'pay', 'unpay', 'invest', 'uninvest',
    'edit-due', 'skip-bill', 'unskip', 'add-src', 'del-src', 'add-inv', 'del-inv', 'move', 'deposit', 'del-move',
    'create-goal', 'set-loan', 'del-goal', 'set-group', 'set-fixed', 'add-item', 'del-item', 'add-income',
    'del-income', 'restore-confirm', 'reset', 'undo'
  ]);
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    if (t.tagName !== 'LABEL') e.preventDefault();
    const FAST = ['skip-bill', 'open-loan', 'ins-tab', 'hero-tip', 'pick-from', 'pick-to', 'lend-new', 'recv-open', 'open-lent', 'recv-home', 'lent-back', 'sheet-lend', 'add-src', 'tour-goals', 'edit-due', 'proj-years', 'tour-next', 'tour-skip', 'tour-start', 'key', 'pick-item', 'toggle-items', 'pick-date', 'undo', 'toggle', 'toggle-m', 'sheet-close', 'pick-goal', 'pick-kind', 'nav', 'prev', 'next', 'goals-home', 'clear-search', 'toggle-scope', 'pick-dow', 'pick-trend'];
    if (!FAST.includes(t.dataset.act) && Date.now() < lockUntil) return;
    const fn = actions[t.dataset.act];
    if (!nativeReady && planWrites.has(t.dataset.act)) { toast(storageProblem(localCopy)); return; }
    if (fn) fn(t, e);
  });

  // Editable fields save as you type and refresh only the numbers, so focus is never lost.
  const LIMITS = { price: [0, 1e12], downPct: [0, 100], feesPct: [0, 100], rate: [0, 50], years: [0, 40], start: [0, 1e12], monthly: [0, 1e10] };
  document.addEventListener('input', e => {
    const el = e.target, d = el.dataset;
    if (el.id === 'budgetAmount') { if (budget?.item) updateBudget(el); return; }
    if (el.id === 'actSearch') {
      searchQ = el.value;
      const clr = $('#actClear'); if (clr) clr.hidden = !searchQ;
      const b = $('#actBody'); if (b) b.innerHTML = activityBody();
      return;
    }
    if (!nativeReady && (d.g || d.item || d.inv || d.src || 'income' in d || d.move)) return;
    // Any typed edit ends the chance to undo the last action, so Undo never wipes it.
    if (undoFn && !el.closest('#sheet')) { undoFn = null; clearTimeout(toastTimer); $('#toast').classList.remove('show'); }
    if (!el.closest('#sheet')) undoStack.length = 0;
    if ('words' in d) { const h = el.parentElement.querySelector('.words'); const n = toNum(el.value); if (h) h.textContent = n >= 1000 ? `= ₹${lakhWords(n)}` : ''; }
    // An emptied number field is mid-edit: wait for a value instead of saving 0.
    if (el.id === 'projRate') { projRate = +el.value; refreshProj(); return; }
    if ((el.type === 'number' || el.classList.contains('iamt')) && el.value.trim() === '' && (d.g || d.item || d.inv || d.src || 'income' in d || d.move)) return;
    if (d.g && d.gid) {
      const g = goalOf(d.gid); if (!g) return;
      const k = d.g;
      if (k === 'name' || k === 'feesLabel') { g[k] = el.value.trim() || (k === 'name' ? kindLabel(g.kind) : 'One-time extra costs'); if (k === 'name') { const h = $('#goalName'); if (h) h.textContent = g.name; } }
      else if (k === 'kind') { if (KINDS[el.value]) g.kind = el.value; }
      else if (k === 'by') { if (!/^\d{4}-\d{2}$/.test(el.value)) return; g.by = el.value; }
      else { const [lo, hi] = LIMITS[k] || [0, 1e12]; g[k] = Math.min(Math.max(toNum(el.value), lo), hi); }
      save({ soft: true }); refreshGoal(g);
      const kl = $('#goalKind'); if (kl) { kl.textContent = kindLabel(g.kind); kl.hidden = g.name.trim().toLowerCase() === kindLabel(g.kind).toLowerCase(); }
    } else if ('income' in d) {
      const row = S.incomes.find(r => r.from === d.from); if (!row) return;
      if (d.k === 'amount') row.amount = Math.max(toNum(el.value), 0);
      else {
        if (!/^\d{4}-\d{2}$/.test(el.value)) return;
        if (S.incomes.some(r => r !== row && r.from === el.value)) { toast(`There is already a salary line for ${monthLabel(el.value)}`); el.value = row.from; return; }
        row.from = el.value;
        $$('[data-from]', el.closest('.inc')).forEach(x => { x.dataset.from = el.value; });
      }
      save({ soft: true }); refreshPlan();
    } else if (d.move) {
      const g = goalOf(d.gid); const m = g && g.moves.find(x => x.id === d.move); if (!m) return;
      if (d.k === 'amount') m.amount = Math.min(Math.max(toNum(el.value), 0), 1e12);
      else if (/^\d{4}-\d{2}$/.test(el.value)) { if (el.value > thisMonth()) { toast('Deposits can only be for this month or earlier'); el.value = m.month; return; } m.month = el.value; } else return;
      save({ soft: true }); refreshGoal(g);
      const t = $('#depTotal'); if (t) t.textContent = inr(sum(g.moves, x => x.amount));
    } else if (d.src && d.k) {
      const x = S.sources.find(y => y.id === d.src); if (!x) return;
      if (d.k === 'name') x.name = el.value.trim() || SRC[x.kind];
      else if (d.k === 'kind') { if (SRC[el.value]) { const wasDefault = x.name === SRC[x.kind]; x.kind = el.value; if (wasDefault) { x.name = SRC[x.kind]; const n = el.closest('.src-item').querySelector('[data-k="name"]'); if (n) n.value = x.name; } } }
      else if (d.k === 'amount') setSrcAmount(x, Math.min(Math.max(toNum(el.value), 0), 1e10));
      save({ soft: true }); refreshPlan();
    } else if (d.inv && d.k) {
      const v = S.invest.find(x => x.id === d.inv); if (!v) return;
      if (d.k === 'name') v.name = el.value.trim() || INV[v.kind].label;
      else if (d.k === 'kind') { if (INV[el.value]) { const keepRate = v.rate !== INV[v.kind].rate; v.kind = el.value; if (!keepRate) { v.rate = INV[v.kind].rate; const r = el.closest('.inv-item').querySelector('[data-k="rate"]'); if (r) r.value = v.rate; } } }
      else if (d.k === 'monthly') setInvMonthly(v, Math.min(Math.max(toNum(el.value), 0), 1e10));
      else if (d.k === 'value') { v.base = Math.min(Math.max(toNum(el.value), 0), 1e12); v.baseAt = Date.now(); }
      else if (d.k === 'rate') v.rate = Math.min(Math.max(toNum(el.value), 0), 50);
      else if (d.k === 'goalId') v.goalId = goalOf(el.value) ? el.value : null;
      save({ soft: true }); refreshPlan();
    } else if (d.item && d.k) {
      const it = itemOf(d.item); if (!it) return;
      if (d.k === 'name') { it.name = el.value.trim() || 'Untitled'; const a = el.parentElement.querySelector('[data-k="planned"]'); if (a) a.setAttribute('aria-label', `Monthly amount for ${it.name}`); }
      else if (d.k === 'planned') setPlanned(it, Math.min(Math.max(toNum(el.value), 0), 1e10));
      save({ soft: true }); refreshPlan();
    }
  });

  // Physical keyboard for the amount pad, Activity search, and interactive SVG charts
  document.addEventListener('keydown', e => {
    const ae = document.activeElement;
    if (e.key === 'Enter' && e.repeat && (spendSession || ['add', 'edit', 'undo'].includes(ae?.dataset?.act))) {
      e.preventDefault(); return;
    }
    if (budget) {
      if (e.isComposing) return;
      if (e.key === 'Tab') {
        const root = budget.item ? $('#budgetEditor') : $('#preview');
        const controls = $$('button:enabled, input:enabled', root);
        const first = controls[0];
        const last = (!budget.item && $('#toast.show button')) || controls[controls.length - 1];
        if (e.shiftKey && ae === first) { e.preventDefault(); last.focus(); }
        if (!e.shiftKey && ae === last) { e.preventDefault(); first.focus(); }
      }
      if (e.key === 'Escape') { e.preventDefault(); if (budget.item) closeBudgetEditor(); else closePreview(); }
      if (e.key === 'Enter' && ae?.id === 'budgetAmount') {
        e.preventDefault();
        if (native || matchMedia('(pointer: coarse)').matches) ae.blur();
        else if (!e.repeat) saveBudget();
      }
      return;
    }
    if (!sheet.classList.contains('open')) {
      if (e.key === 'Escape' && ae?.closest?.('#privacyPolicy')) { e.preventDefault(); togglePrivacy(); return; }
      if (e.key === 'Escape' && ae && ae.id === 'actSearch' && searchQ) { e.preventDefault(); actions['clear-search'](); return; }
      if (e.key === 'Enter' && ae && ae.id === 'actSearch') { e.preventDefault(); ae.blur(); return; }
      if (e.key === 'Enter' && ae && ae.classList && ae.classList.contains('iamt')) { e.preventDefault(); ae.blur(); return; }
      if ((e.key === 'Enter' || e.key === ' ') && ae && ae.classList && ae.classList.contains('c-hit') && ae.dataset.act) {
        e.preventDefault(); const fn = actions[ae.dataset.act]; if (fn) fn(ae, e);
      }
      return;
    }
    if (e.isComposing) return;
    if (requiresIPhoneCopy && ae?.id === 'fNote' && (e.key === 'Enter' || e.key === 'Escape')) {
      e.preventDefault();
      $('#sheetForm').focus({ preventScroll: true });
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); dismissSpend(); return; }
    if (e.key === 'Tab') {
      // Leave the date input's native day/month/year navigation intact.
      // WebKit can otherwise skip buttons entirely, including the retry action.
      if (ae?.id === 'fDate') return;
      const root = spendSession.confirming ? $('#sheetDiscard') : $('#sheetForm');
      const controls = $$('button:enabled, input:enabled', root).filter(el => el.tabIndex >= 0 && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
      const index = controls.indexOf(ae);
      const target = e.shiftKey ? controls[index - 1] || controls[controls.length - 1] : controls[index + 1] || controls[0];
      if (target) { e.preventDefault(); target.focus(); }
      return;
    }
    if (spendSession.confirming) return;
    if (ae && (ae.id === 'fNote' || ae.id === 'fDate')) return;
    if (ae?.dataset?.act === 'pick-item' && ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      const chips = $$('#fItems .chip').filter(c => !c.hidden);
      const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
      const next = chips[(chips.indexOf(ae) + step + chips.length) % chips.length];
      next.focus({ preventScroll: true });
      pickItem(next);
      return;
    }
    if (e.key === 'Enter' && ae && ae.tagName === 'BUTTON' && ae.type === 'button') return;
    if (/^[0-9.]$/.test(e.key)) { e.preventDefault(); pressKey(e.key); }
    else if (e.key === 'Backspace') { e.preventDefault(); pressKey('back'); }
    else if (e.key === 'Enter') { e.preventDefault(); $('#sheetForm').requestSubmit(); }
  });

  /* ================= Add spend shortcuts ================= */
  // Rendering Home invalidates a Files review. Consume the request here so
  // it can't open an expense later against a newly restored plan.
  function backupBlocksAdd() {
    if (!requiresIPhoneCopy || view !== 'plan') return false;
    let message;
    if (fileJob || fileSelection || fileReview) message = 'Finish or cancel the backup first.';
    else if ($('#backupText')?.value?.trim()) message = 'Review or clear the pasted backup first.';
    else return false;
    pendingAdd = false;
    // Plan may be scrolled away or behind Preview. Don't replace an Undo.
    if (undoFn) fileMessage(message);
    else toast(message);
    return true;
  }

  function requestAdd(replace = false) {
    if (spendSession || backupBlocksAdd()) return;
    if (requiresIPhoneCopy) {
      // Navigating Home would replace the fields containing this draft.
      if ((view === 'goals' && goalId === 'new') || (view === 'lent' && (lendForm || recvFor))) {
        pendingAdd = false;
        if (!undoFn) toast('Finish or cancel this form before adding a spend.');
        return;
      }
      // A cold shortcut can arrive before the phone's newer plan. Binding a
      // form to the old categories would make its first save stale.
      if (!nativeReady) { pendingAdd = !readFailed; return; }
    }
    if (budget || leavingLayer) { pendingAdd = true; deferWelcome(); return; }
    if (view !== 'home' || viewMonth !== thisMonth()) {
      view = 'home'; viewMonth = thisMonth(); render(true);
    }
    openSheet(null, null, null, null, replace);
  }

  // Handle a live fragment before the browser adds an entry or moves focus.
  window.navigation?.addEventListener('navigate', e => {
    if (!e.hashChange || !e.cancelable || e.navigationType === 'traverse') return;
    if (new URL(e.destination.url).hash !== '#add') return;
    e.preventDefault();
    requestAdd();
  });
  // Initial URLs and browsers without cancellable navigation. Either
  // popstate or hashchange can arrive first. Cleaning the URL consumes both.
  function hashLink() {
    if (location.hash !== '#add') return false;
    // Appending can also shorten history by replacing several Forward slots.
    const appended = position() !== layerPosition;
    const active = spendSession || budget || leavingLayer;
    const clean = location.pathname + location.search;
    if (active && !native) {
      // Older browsers can't reliably distinguish an append over Forward
      // history from a replacement. Preserve the layer until a real Back.
      currentLayer = { ...currentLayer, repeat: (currentLayer.repeat || 0) + 1 };
      history.replaceState(currentLayer, '', clean);
    } else {
      history.replaceState(appended ? history.state : currentLayer, '', clean);
    }
    requestAdd(appended && !active);
    return true;
  }
  window.addEventListener('hashchange', hashLink);
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  /* ================= Android integration ================= */
  async function listenForAdd(App) {
    // Capacitor retains the initial VIEW intent for appUrlOpen. The launch
    // snapshot can describe that same tap long after the form was dismissed.
    const isAdd = event => /^nest:\/\/add\/?(?:[?#]|$)/.test(event?.url);
    let listening = false;
    try {
      await App.addListener('appUrlOpen', event => { if (isAdd(event)) requestAdd(); });
      listening = true;
    } catch { /* A missing listener can still use the cold launch URL. */ }
    let launch;
    try { launch = await App.getLaunchUrl(); } catch { return; }
    if (!isAdd(launch) || welcomeDeferred) return;
    if (listening) deferWelcome();
    else requestAdd();
  }
  function registerApp(App) {
    if (!App.addListener) return listenForAdd(App);
    const typing = () => document.querySelector('.due-input:not([data-closed])');
    if (android) App.addListener('backButton', () => {
      if (budget) { if (budget.item) closeBudgetEditor(); else closePreview(); return; }
      const open = typing();
      if (open) { open.blur(); commitDue(open); return; }
      if (document.body.classList.contains('touring')) endTour();
      else if (sheet.classList.contains('open')) dismissSpend();
      else if (view === 'goals' && goalId) { goalId = null; render(true, -1); }
      else if (backTo && view === 'activity') go(backTo, true);
      else if (view === 'lent' && (lendForm || recvFor)) { lendForm = null; recvFor = null; render(); }
      else if (view === 'lent') lentBack();
      else if (view !== 'home') go('home');
      else if (viewMonth !== thisMonth()) { const d = viewMonth > thisMonth() ? -1 : 1; viewMonth = thisMonth(); haptic(); render(true, d); }
      else App.exitApp();
    });
    App.addListener('resume', () => {
      const rolled = rollMonth();
      if (spendSession) renderDate();
      if (rolled || (drawnOn !== todayISO() && !sheet.classList.contains('open'))) render();
      else if (view === 'plan') loadBackupStatus();
      if (!nativeReady) reconcile(); else autoBackup();
      if (budget) checkBudget();
    });
    App.addListener('pause', () => { commitDue(typing()); lastFlush = Date.now(); mirror(); });
    return listenForAdd(App);
  }

  let wide = matchMedia('(min-width: 960px)').matches;
  // WebKit updates its system text styles when Dynamic Type changes. Measure
  // one em independently of our root size so custom fonts can follow along.
  if (requiresIPhoneCopy && window.ResizeObserver) {
    const measure = document.createElement('span');
    measure.className = 'system-body';
    document.body.appendChild(measure);
    const applySize = () => {
      // iOS Body is 17pt at Large. Preserve the default design and allow 2x.
      const scale = Math.min(2, Math.max(1, measure.getBoundingClientRect().width / 17));
      document.documentElement.style.fontSize = 16 * scale + 'px';
      document.body.classList.toggle('larger-type', scale > 1);
      if (spendSession) layoutChips();
    };
    applySize();
    new ResizeObserver(applySize).observe(measure);
  }
  // The sticky footer grows when a name wraps or a save fails. Keep keyboard
  // focus clear of the actual footer, including at increased text sizes.
  if (!requiresIPhoneCopy && window.ResizeObserver) {
    const actions = $('.spend-actions');
    new ResizeObserver(() => {
      $('#sheetForm').style.setProperty('--action-height', actions.offsetHeight + 'px');
    }).observe(actions);
  }
  // Some keyboards shrink only the visual viewport, leaving fixed actions under the keys.
  const viewport = window.visualViewport;
  function positionSheet() {
    const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
    sheet.style.setProperty('--sheet-inset', inset + 'px');
  }
  viewport?.addEventListener('resize', positionSheet);
  viewport?.addEventListener('scroll', positionSheet);
  function positionBudget() {
    if (!budget?.item) return;
    const inset = viewport ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
    $('#budgetEditor').classList.toggle('compact', S.goals.length > 0 && (viewport?.height || window.innerHeight) <= 560);
    $('#budgetEditor').style.setProperty('--budget-inset', inset + 'px');
  }
  viewport?.addEventListener('resize', positionBudget);
  viewport?.addEventListener('scroll', positionBudget);
  window.addEventListener('resize', () => { const w = matchMedia('(min-width: 960px)').matches; if (w !== wide) { wide = w; renderSide(); } });

  // When a number field loses focus, show the value actually kept (limits may have applied).
  document.addEventListener('change', e => {
    const el = e.target, d = el.dataset;
    if (el.type !== 'number' || !d.g || !d.gid) return;
    const g = goalOf(d.gid); if (g && typeof g[d.g] === 'number') el.value = g[d.g];
  });
  document.addEventListener('change', e => {
    if (e.target.id !== 'restoreFile' || !e.target.files || !e.target.files[0]) return;
    if (requiresIPhoneCopy) return readManualFile(e.target.files[0]);
    const r = new FileReader();
    r.onload = () => restoreFrom(String(r.result || ''));
    r.onerror = () => toast('Could not read that file');
    r.readAsText(e.target.files[0]);
  });

  // When the keyboard opens, keep the field and its row label below the status bar.
  document.addEventListener('focusin', e => {
    const el = e.target;
    if (!el.matches || !el.matches('main input, main select, main textarea')) return;
    setTimeout(() => {
      if (document.activeElement !== el) return;
      const row = el.closest('.bill, .item, .field, .pane') || el;
      let probe = $('#satProbe');
      if (!probe) { probe = document.createElement('div'); probe.id = 'satProbe'; probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:var(--sat);visibility:hidden;pointer-events:none'; document.body.appendChild(probe); }
      const top = row.getBoundingClientRect().top, safe = (probe.getBoundingClientRect().height || 24) + 16;
      if (top < safe) window.scrollBy({ top: top - safe - 8, behavior: 'smooth' });
    }, 380);
  });
  // Plan amounts read as ₹20,000 and turn into plain digits while being edited.
  document.addEventListener('focusin', e => { const el = e.target; if (el.classList && el.classList.contains('iamt')) { el.value = String(toNum(el.value) || ''); setTimeout(() => el.select(), 0); } });
  document.addEventListener('focusout', e => {
    const el = e.target;
    if (el.classList && el.classList.contains('iamt')) {
      if (el.dataset.src) { const x = S.sources.find(y => y.id === el.dataset.src); el.value = inr(x ? srcAmount(x, thisMonth()) : toNum(el.value)); }
      else if (el.dataset.inv) { const v = S.invest.find(x => x.id === el.dataset.inv); el.value = inr(!v ? toNum(el.value) : el.dataset.k === 'value' ? invValue(v) : invMonthly(v, thisMonth())); }
      else { const it = itemOf(el.dataset.item); el.value = inr(it ? plannedFor(it, thisMonth()) : toNum(el.value)); }
    }
    if (!el.closest || !(el.classList.contains('due-input') || el.dataset.act === 'skip-bill')) return;
    const row = el.closest('.bill');
    if (row && e.relatedTarget && row.contains(e.relatedTarget) && e.relatedTarget.closest('.due-input, [data-act="skip-bill"]')) return;   // moving between the amount and Skip
    commitDue(row && row.querySelector('.due-input'));
  });
  let pressed = false;
  document.addEventListener('pointerdown', () => { pressed = true; }, true);
  ['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, () => { pressed = false; }, true));
  const lineOf = (kind, id) => kind === 'i' ? S.invest.find(v => v.id === id) : itemOf(id);
  const putIn = (kind, id, k) => kind === 'i' ? invIn(id, k) : stats(k).by[id] || 0;
  // A this-month amount typed on Home: keep it for its month only.
  function commitDue(inp) {
    if (!nativeReady || !inp || inp.dataset.closed) return;
    inp.dataset.closed = '1';
    const n = toNum(inp.value), key = inp.dataset.due;
    if (key && /\d/.test(inp.value) && n >= 0 && String(n) !== String(+inp.dataset.orig)) {
      const [kind, id, month] = key.split(':'), it = lineOf(kind, id);
      // The amount is saved for its month: what already went out plus what is now due. Typing 0 skips it.
      const put = () => setOnce(it, month, putIn(kind, id, month) + n);
      if (it && n === 0) { withUndo(`${it.name} skipped in ${mName(month)}`, put); lockUntil = 0; }
      else if (it) { put(); save(); }
    }
    // Redraw once the finger is up, so a tap on Pay or Invest that ended the edit still lands.
    const settle = () => {
      if (pressed) { setTimeout(settle, 60); return; }
      if (view !== 'home') return;
      const next = document.querySelector('.due-input:not([data-closed])'), old = inp.closest('.bill');
      if (!next) { render(); lockUntil = 0; return; }
      if (!old || !old.isConnected) return;
      const tmp = document.createElement('div'); tmp.innerHTML = viewHome();   // another amount is being typed: redraw this row only
      const fresh = tmp.querySelector(`[data-row="${key || old.dataset.row}"]`); if (fresh) old.replaceWith(fresh);
    };
    setTimeout(settle, 180);
  }
  document.addEventListener('mousedown', e => { if (e.target.closest && e.target.closest('[data-act="skip-bill"]')) e.preventDefault(); });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || e.shiftKey || !e.target.classList.contains('due-input')) return;
    const skip = e.target.closest('.bill').querySelector('[data-act="skip-bill"]'); if (skip) { e.preventDefault(); skip.focus(); }
  });
  document.addEventListener('keydown', e => { const el = e.target; if (el.classList && el.classList.contains('due-input') && (e.key === 'Enter' || e.key === 'Escape')) { if (e.key === 'Escape') el.value = el.dataset.orig; el.blur(); } });
  let lastFlush = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && Date.now() - lastFlush > 1500) mirror();
    if (!document.hidden && rollMonth()) render();
    if (!document.hidden && spendSession) renderDate();
    if (!document.hidden && budget) checkBudget();
  });
  window.addEventListener('storage', e => { if (budget && (!e.key || e.key === KEY)) checkBudget(); });
  setInterval(() => {
    if (!document.hidden && !sheet.classList.contains('open') && !document.querySelector('.due-input') && rollMonth()) {
      render();
      if (budget) checkBudget();
    }
  }, 20000);
  // The page shrinks when the on-screen keyboard opens; give that space to the content.
  let fullH = window.innerHeight, fullW = window.innerWidth;
  window.addEventListener('resize', () => {
    if (spendSession && window.innerWidth !== fullW) layoutChips();
    if (window.innerWidth !== fullW) { fullW = window.innerWidth; fullH = window.innerHeight; }
    fullH = Math.max(fullH, window.innerHeight);
    document.body.classList.toggle('kb', window.innerHeight < fullH - 150);
  });

  // Swipe left or right anywhere on a page to move between tabs.
  (() => {
    let x0 = null, y0 = 0, t0 = 0;
    const blocked = el => document.body.classList.contains('touring') || el.closest('input, textarea, select, #fItems, .filters, .chips, .seg, .chart-svg, .flow, .split, .sheet') || (view === 'goals' && goalId === 'new');
    const mainEl = $('#main');
    let dragging = false;
    document.addEventListener('touchmove', e => {
      if (x0 === null) return;
      const t = e.touches[0], dx = t.clientX - x0, dy = t.clientY - y0;
      if (!dragging && Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.8) dragging = true;
      if (dragging) { mainEl.style.transition = 'none'; mainEl.style.transform = `translateX(${dx * 0.22}px)`; mainEl.style.opacity = String(1 - Math.min(Math.abs(dx) / 1400, .12)); }
    }, { passive: true });
    const settle = () => { if (!dragging) return; dragging = false; mainEl.style.transition = 'transform .28s var(--ease), opacity .28s'; mainEl.style.transform = ''; mainEl.style.opacity = ''; setTimeout(() => { mainEl.style.transition = ''; }, 300); };
    document.addEventListener('touchcancel', settle, { passive: true });
    document.addEventListener('touchstart', e => {
      x0 = null;
      if (budget || e.touches.length !== 1 || sheet.classList.contains('open') || view === 'lent') return;
      const t = e.touches[0];
      if (t.clientX < 28 || t.clientX > window.innerWidth - 28) return;   // leave the edges to Android's back gesture
      if (blocked(e.target)) return;
      x0 = t.clientX; y0 = t.clientY; t0 = Date.now();
    }, { passive: true });
    document.addEventListener('touchend', e => {
      if (x0 === null) return;
      const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0, dt = Date.now() - t0;
      x0 = null;
      settle();
      if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.8 || dt > 700) return;
      const order = NAV.map(([k]) => k), idx = order.indexOf(view), next = order[idx + (dx < 0 ? 1 : -1)];
      if (!next) return;
      haptic();
      go(next);
    }, { passive: true });
  })();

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
    if (!datedBackups || !nativeReady || fellBack) return;
    NB.status().then(r => {
      if (r && r.last && Date.now() - r.last < 13 * 3600e3) return;
      return NB.backupNow({ json: JSON.stringify(S) }).then(() => { if (view === 'plan') loadBackupStatus(); });
    }).catch(() => {});
  }
  // Compare with the phone's own copy before anything is written to it, and keep whichever is newer.
  // Review and resume can retry a failed read. Never let a second read started
  // during recovery finish after a new save and replace it with an old copy.
  let readingPhone = false, readFailed = false;
  function recoveryStatus() {
    const status = $('#recoveryStatus');
    if (!status) return;
    // Auto-saving fields must not appear to accept changes while protected.
    if (nativeReady) {
      for (const field of $$('#main [data-recovery-lock]')) {
        field.disabled = false;
        delete field.dataset.recoveryLock;
      }
    } else {
      for (const field of $$('#main :is(input, select):enabled:is([data-k], [data-g], [data-income])')) {
        field.disabled = true;
        field.dataset.recoveryLock = '';
      }
    }
    status.hidden = !readFailed;
    if (readFailed && !status.querySelector('[data-act="retry-recovery"]')) {
      status.innerHTML = '<p>Could not check the copy on this phone. Changes are paused to protect your data.</p>' +
        '<button class="secondary" data-act="retry-recovery">Retry phone check</button>';
    }
  }
  async function reconcile() {
    if (nativeReady || readingPhone) return;
    let ackCleanup;
    readingPhone = true;
    if (budget) checkBudget();
    try {
      // A required plugin may be available on a subsequent resume or retry.
      if (!NB) {
        ({ recovery: NB, dated: datedBackups } = phoneStorage());
        if (!NB) return;
      }
      const r = await NB.loadState();
      // Only {} means there is no file. Never overwrite a broken or newer-format copy.
      if (!r || typeof r !== 'object' || Array.isArray(r)) return;
      let restored = false;
      if (Object.keys(r).length) {
        if (typeof r.json !== 'string') return;
        const raw = JSON.parse(r.json);
        if (!valid(raw)) return;
        const preserveBytes = requiresIPhoneCopy && raw.version === 2;
        const n = normalize(migrate(raw));
        if (bootFellBack || n.savedAt > (S.savedAt || 0)) {
          pendingRestore = null;
          S = n;
          fellBack = false; persistLocal();
          restored = true;
          if (bootFellBack && [n.entries, n.items, n.sources, n.goals, n.invest, n.loans].some(x => x.length)) toast('Your data was restored from the copy on this phone');
        }
        if (android && typeof r.resetCleanup === 'string') {
          ackCleanup = await resumeResetCleanup(r.json, r.resetCleanup);
        }
        if (preserveBytes) {
          const normalized = JSON.stringify(n);
          if (normalized !== r.json && normalized === JSON.stringify(S)) {
            initialIPhoneCopy = { normalized, original: r.json };
          }
        }
      }
      if (requiresIPhoneCopy) lastIPhoneSave = S.savedAt || 0;
      const retryFocused = document.activeElement?.dataset?.act === 'retry-recovery';
      nativeReady = true;
      // The store may have appeared on an earlier retry that still failed to read.
      if (restored || (readFailed && view === 'plan')) render();
      if (retryFocused) $('#main').focus({ preventScroll: true });
    } catch (e) { return; }   // don't mirror until the phone copy has been checked
    finally {
      readingPhone = false;
      readFailed = !nativeReady;
      recoveryStatus();
      if (budget) checkBudget();
      // A failed check must leave Retry accessible. Repairing the copy or
      // resuming later must never replay a failed launch request.
      if (requiresIPhoneCopy && pendingAdd) {
        pendingAdd = false;
        if (nativeReady) requestAdd();
      }
    }
    if (!fellBack) mirror({ ackCleanup });
    autoBackup();
  }

  /* ================= tours ================= */
  const quickActionHint = android ? ' You can also long-press the Ample icon, or add the Add spend tile to your quick settings.'
    : requiresIPhoneCopy ? ' On the Home Screen, touch and hold Ample, then tap Add spend.' : '';
  // The app tour runs on first launch; the Goals tour the first time someone opens Goals.
  const TOURS = {
    app: {
      key: 'nest.tourDone', view: 'home', finish: 'Set up my plan',
      steps: [
        { title: 'Welcome to Ample', text: 'Plan your month, log spends in seconds, and watch your savings grow toward the things you want. Here is a quick look around.' },
        { title: 'Start with your plan', text: 'In Plan, add your monthly income, then your fixed costs like rent and bills, your variable costs like groceries and eating out, and any investments.', target: '[data-nav] [data-view="plan"]' },
        { title: 'Log a spend in seconds', text: `Tap Add spend, type the amount and pick what it was for.${quickActionHint} Lent someone money? Tap Lending, not spending in the same sheet.`, target: '.fab, .rail-add' },
        { title: 'See how the month is going', text: 'Home shows what you are on track to save and how much you can still spend each day. Tap Pay when a fixed cost goes out, and Invest when an investment does.', target: '.hero' },
        { title: 'Goals, insights and backups', text: `Save toward a house, a car or a trip in Goals, and see your patterns and wealth in Insights. Swipe left or right to move between tabs. ${datedBackups ? 'Ample backs itself up to Documents/Ample.' : 'Copy or restore a backup in Plan.'}`, target: '[data-nav] [data-view="goals"]' },
      ],
    },
    goals: {
      key: 'nest.tourGoalsDone', view: 'goals', finish: 'Got it',
      steps: [
        { title: 'Your goals', text: 'A goal is something you are saving up for: a house, a car, a trip, a wedding. Give it a target and a date, and Ample shows when you get there and what it needs each month.', target: '.gcard, .add-line[data-act="new-goal"], .empty-state [data-act="new-goal"]' },
        { title: 'Fund it from an investment', text: 'If a SIP or FD is meant for this goal, open Plan, Investments, and set Saving for. Its value and monthly amount then count toward the goal by themselves, once, and grow at its expected return.', target: '[data-nav] [data-view="plan"]' },
        { title: 'Moving savings in', text: 'Near the end of each month, Home offers to move what you saved into a goal. It leaves out money already going into investments. Use a goal\'s Deposits only for money kept elsewhere, like a savings account.' },
      ],
    },
  };
  let tourAt = -1, tourName = 'app', welcomeDeferred = false, tourTimer, tourFocus;
  const curTour = () => TOURS[tourName];
  const visibleEl = sel => [...document.querySelectorAll(sel)].find(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; });
  function startTour(name = 'app') {
    if (spendSession || budget || pendingAdd) return;
    clearTimeout(tourTimer);
    tourName = name;
    const T = curTour();
    if (view !== T.view || (T.view === 'goals' && goalId)) { view = T.view; goalId = null; render(true); }
    window.scrollTo(0, 0);
    document.body.classList.remove('scrolled');
    let el = $('#tour');
    if (!el) {
      el = document.createElement('div');
      el.id = 'tour'; el.className = 'tour'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'tourTitle');
      el.setAttribute('aria-describedby', 'tourStep tourText');
      el.innerHTML = '<div class="tour-spot" aria-hidden="true"></div><div class="tour-card"><p id="tourStep" class="tour-step"></p><h2 id="tourTitle" tabindex="-1"></h2><p id="tourText" class="tour-text"></p><div class="tour-actions"><button class="link tour-skip" data-act="tour-skip">Skip</button><span class="tour-dots" aria-hidden="true"></span><button class="primary" data-act="tour-next">Next</button></div></div>';
      document.body.appendChild(el);
    }
    document.body.classList.add('touring');
    $('.app').inert = true; $('.tabbar').inert = true; $('.fab').inert = true;
    tourAt = 0; showStep();
  }
  function showStep() {
    const T = curTour(), step = T.steps[tourAt], el = $('#tour'), card = el.querySelector('.tour-card'), spot = el.querySelector('.tour-spot');
    el.querySelector('.tour-step').textContent = `${tourAt + 1} of ${T.steps.length}`;
    el.querySelector('#tourTitle').textContent = step.title;
    el.querySelector('.tour-text').textContent = step.text;
    el.querySelector('.tour-dots').innerHTML = T.steps.map((_, k) => `<i class="${k === tourAt ? 'on' : ''}"></i>`).join('');
    el.querySelector('[data-act="tour-next"]').textContent = tourAt === T.steps.length - 1 ? T.finish : 'Next';
    el.querySelector('.tour-skip').hidden = tourAt === T.steps.length - 1;
    // Spotlighting an inert card exposes text that cannot be explored with
    // VoiceOver. Use a self-contained, scrollable dialog on iPhone instead.
    const t = !requiresIPhoneCopy && step.target && visibleEl(step.target);
    card.style.top = card.style.bottom = '';
    card.classList.remove('center');
    el.classList.toggle('no-target', !t);
    if (!t) { card.classList.add('center'); spot.style.opacity = '0'; }
    else {
      const r = t.getBoundingClientRect(), pad = 8;
      Object.assign(spot.style, { opacity: '1', left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
      if (r.top + r.height / 2 > window.innerHeight / 2) card.style.bottom = `${window.innerHeight - r.top + pad + 14}px`;
      else card.style.top = `${r.bottom + pad + 14}px`;
    }
    card.classList.remove('in'); void card.offsetWidth; card.classList.add('in');
    clearTimeout(tourFocus);
    card.scrollTop = 0;
    tourFocus = setTimeout(() => el.querySelector(requiresIPhoneCopy ? '#tourTitle' : '[data-act="tour-next"]')?.focus({ preventScroll: true }), 60);
  }
  function removeTour() {
    clearTimeout(tourFocus);
    document.body.classList.remove('touring');
    $('.app').inert = false; $('.tabbar').inert = false; $('.fab').inert = false;
    $('#tour').remove(); tourAt = -1;
  }
  function deferWelcome() {
    welcomeDeferred = true;
    clearTimeout(tourTimer);
    if (tourAt >= 0) removeTour();
  }
  function endTour(finished) {
    if (tourAt < 0) return;
    try { localStorage.setItem(curTour().key, '1'); } catch (e) { /* ignore */ }
    removeTour();
    if (finished && tourName === 'app') go('plan');
    if (requiresIPhoneCopy) (tourName === 'goals' ? $('[data-act="tour-goals"]') : $('#main'))?.focus({ preventScroll: true });
  }
  const tourSeen = name => { try { return localStorage.getItem(TOURS[name].key) === '1'; } catch (e) { return true; } };
  actions['tour-start'] = () => startTour('app');
  actions['tour-goals'] = () => startTour('goals');
  actions['tour-skip'] = () => endTour(false);
  actions['tour-next'] = () => { haptic(); if (tourAt >= curTour().steps.length - 1) endTour(true); else { tourAt++; showStep(); } };
  window.addEventListener('resize', () => { if (tourAt >= 0 && !requiresIPhoneCopy) showStep(); });
  document.addEventListener('keydown', e => {
    if (tourAt < 0) return;
    if (e.key === 'Escape') { e.stopPropagation(); endTour(false); }
    if (requiresIPhoneCopy && e.key === 'Tab') {
      e.preventDefault();
      const skip = $('.tour-skip'), next = $('[data-act="tour-next"]');
      const first = skip.hidden ? next : skip;
      const current = document.activeElement;
      if (e.shiftKey) (current === next ? first : next).focus();
      else (current === skip ? next : first).focus();
    }
  }, true);
  // App tour: first run only, when nothing is saved yet.
  function maybeTour() {
    // A failed first read can look like an empty plan. Leave the retry button accessible.
    if (requiresIPhoneCopy && !nativeReady) return;
    const eligible = () => !welcomeDeferred && view === 'home' && tourAt < 0 && !tourSeen('app')
      && !S.items.length && !S.entries.length && !S.goals.length;
    if (eligible()) tourTimer = setTimeout(() => { if (eligible()) startTour('app'); }, 500);
  }
  // Goals tour: the first time Goals is opened on this device.
  function maybeGoalsTour() {
    clearTimeout(tourTimer);
    const eligible = () => view === 'goals' && !goalId && tourAt < 0 && !tourSeen('goals');
    if (eligible()) tourTimer = setTimeout(() => { if (eligible()) startTour('goals'); }, 450);
  }

  render(true);
  hashLink();
  const launch = Cap?.Plugins?.App && registerApp(Cap.Plugins.App);
  if (bootFellBack && unreadableRaw()) setTimeout(() => toast('Some saved data could not be read. See Plan, Backup.'), 600);
  Promise.all([reconcile(), launch]).then(maybeTour);
})();
