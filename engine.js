// Paisa — money engine. Pure functions only: state in, numbers out.
import { parseSms } from './parse.js';

// ---------- dates (all as 'YYYY-MM-DD' strings, UTC maths) ----------
const D = (s) => new Date(s + 'T00:00:00Z');
const iso = (d) => d.toISOString().slice(0, 10);
export const addDays = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const daysBetween = (a, b) => Math.round((D(b) - D(a)) / 86400000);
export function nextPayday(start, paydayDay) {
  const d = D(start);
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(y, m, Math.min(paydayDay, last))));
}
const minutes = (t) => (t.time ? D(t.date).getTime() / 60000 + +t.time.slice(0, 2) * 60 + +t.time.slice(3, 5) : null);

// ---------- state ----------
export const DEFAULT_CATEGORIES = ['Food', 'Petrol', 'Travel', 'Shopping', 'Outing', 'Recharge', 'People', 'Health', 'Other'];
// Quick-add categories that pay a big payment instead of counting as daily spending.
export const BIG_KINDS = { Rent: 'rent', Home: 'home' };
const BIG_NAMES = { rent: 'Rent', home: 'Money for home' };

export function emptyState() {
  return {
    v: 1,
    settings: {
      salaryMin: 20000, paydayDay: 1, ownNames: ['MOHAMMED R'],
      transferWindowMin: 15, fixedTolerance: 0.25,
      iobOpening: { amount: 0, date: null },
      categories: [...DEFAULT_CATEGORIES],
      defaults: {
        // Guesses, not fixed amounts: the real payment replaces the guess once made.
        fixed: [
          { id: 'rent', name: 'Rent', amount: 6800, kind: 'rent' },
          { id: 'home', name: 'Money for home', amount: 9000, kind: 'home' },
        ],
        shock: 500, savings: 0,
      },
    },
    txns: [], months: [], payees: {}, people: [], ious: [],
    shock: { balance: 0, log: [] }, unread: [], updatedAt: 0,
  };
}

/** Bring older saved data up to date: petrol is daily spending now, money for home is a big payment. */
export function migrate(state) {
  const s = { ...emptyState(), ...structuredClone(state) };
  const noPetrol = (xs) => (xs || []).filter((f) => f.kind !== 'petrol');
  s.settings.defaults.fixed = noPetrol(s.settings.defaults.fixed);
  s.months = s.months.map((m) => ({ ...m, fixed: noPetrol(m.fixed) }));
  s.settings.categories = s.settings.categories.filter((c) => c !== 'Home');
  if (s.settings.fixedTolerance < 0.25) s.settings.fixedTolerance = 0.25;
  return s;
}

const uid = () => Math.random().toString(36).slice(2, 10);
const keyOf = (t) => [t.bank, t.dir, t.amount, t.ref || t.time || '', t.date].join('|');

/** Read raw messages into the state. Each item is a string, or { text, date, time, ref } when the
 *  arrival time is known (Supabase rows). Duplicates are skipped; unknown texts go to `unread`. */
export function ingest(state, items, source, now = Date.now()) {
  const s = structuredClone(state);
  const seen = new Set(s.txns.map(keyOf));
  const seenUnread = new Set(s.unread.map((u) => u.raw));
  let added = 0;
  for (const item of items) {
    const raw = typeof item === 'string' ? item : item.text;
    const p = parseSms(raw, typeof item === 'string' ? {} : item);
    if (!p) {
      if (raw && raw.trim() && !seenUnread.has(raw.trim())) {
        s.unread.push({ id: uid(), raw: raw.trim(), at: now });
        seenUnread.add(raw.trim());
      }
      continue;
    }
    const k = keyOf(p);
    if (seen.has(k)) continue;
    seen.add(k);
    s.txns.push({ id: uid(), ...p, raw, source, at: now });
    added++;
  }
  s.txns.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  return { state: s, added };
}

/** Salary entered by hand (no bank SMS): records it and opens the month's payday plan. */
export function addSalary(state, { amount, date }) {
  const s = structuredClone(state);
  const id = uid();
  s.txns.push({ id, bank: 'Salary', dir: 'credit', amount, payee: 'Salary', date, time: null, ref: null,
    balance: null, method: 'MANUAL', kind: 'salary', source: 'manual', at: Date.now() });
  s.txns.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  return startMonth(s, id);
}

/** Add a hand-entered spend (cash etc). */
export function addManual(state, { amount, category, note, date }) {
  const s = structuredClone(state);
  s.txns.push({ id: uid(), bank: 'Cash', dir: 'debit', amount, payee: note || category, date, time: null,
    ref: null, balance: null, method: 'CASH', category, source: 'manual', at: Date.now() });
  return s;
}

// ---------- classification ----------
const norm = (s) => String(s || '').toUpperCase().replace(/\s+/g, ' ').trim();
const isOwn = (state, payee) => state.settings.ownNames.some((n) => norm(payee).startsWith(norm(n)));

export function refsMatch(a, b) {
  if (!a || !b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i].toLowerCase(), y = b[i].toLowerCase();
    if (x !== 'x' && y !== 'x' && x !== y) return false;
  }
  return true;
}

/** Returns Map(txnId -> { kind, pairId, category }). User choices on the txn always win. */
export function classify(state) {
  const out = new Map();
  const { txns, settings } = state;
  for (const t of txns) {
    let kind = t.kind;
    if (!kind) {
      if (t.dir === 'credit' && t.bank === 'Federal' && t.method === 'NEFT' && t.amount >= settings.salaryMin) kind = 'salary';
      else kind = t.dir === 'debit' ? 'spend' : 'income';
    }
    out.set(t.id, { kind, pairId: null, category: t.category ?? state.payees[norm(t.payee)]?.category ?? state.payees[t.payee]?.category ?? null });
  }
  // pair debits and credits across two banks: same amount, close in time, refs compatible
  const debits = txns.filter((t) => t.dir === 'debit' && !t.kind);
  const credits = txns.filter((t) => t.dir === 'credit' && !t.kind);
  const used = new Set();
  for (const d of debits) {
    const c = credits.find((c) => {
      if (used.has(c.id) || c.bank === d.bank || c.amount !== d.amount || !refsMatch(d.ref, c.ref)) return false;
      const md = minutes(d), mc = minutes(c);
      return md != null && mc != null ? Math.abs(md - mc) <= settings.transferWindowMin : d.date === c.date;
    });
    if (c) {
      used.add(c.id);
      out.set(d.id, { ...out.get(d.id), kind: 'transfer', pairId: c.id });
      out.set(c.id, { ...out.get(c.id), kind: 'transfer', pairId: d.id });
    } else if (isOwn(state, d.payee)) {
      out.set(d.id, { ...out.get(d.id), kind: 'transfer' });
    }
  }
  for (const c of credits) if (!used.has(c.id) && out.get(c.id).kind === 'income' && isOwn(state, c.payee)) {
    out.set(c.id, { ...out.get(c.id), kind: 'transfer' });
  }
  return out;
}

// ---------- months ----------
/** Open a new month from a salary credit, pre-filling the split from last month / defaults. */
export function startMonth(state, salaryTxnId) {
  const s = structuredClone(state);
  const sal = s.txns.find((t) => t.id === salaryTxnId);
  if (!sal || s.months.some((m) => m.salaryTxnId === salaryTxnId)) return s;
  const last = s.months[s.months.length - 1];
  const prev = last && last.kind !== 'balance' ? last : null; // a mid-month balance start only lists what was left, so use the defaults after it
  const base = prev || s.settings.defaults;
  const k = classify(s);
  const firstMove = s.txns.find((t) => t.bank === 'Federal' && t.dir === 'debit' && t.date >= sal.date && k.get(t.id).kind === 'transfer');
  const debts = s.ious.filter((i) => i.dir === 'iOwe' && !i.settled)
    .map((i) => ({ iouId: i.id, name: s.people.find((p) => p.id === i.personId)?.name || 'Someone', amount: i.amount }));
  const fixed = base.fixed.filter((f) => f.kind !== 'petrol').map((f) => {
    const paid = prev ? paidFor(s, prev, 'fixedId', f.id) : 0;
    return { ...f, amount: paid || f.amount };
  });
  const month = {
    id: uid(), salaryTxnId, start: sal.date, salary: sal.amount, fixed, debts,
    shock: base.shock || 0, savings: base.savings || 0, moveToIob: firstMove?.amount ?? 0, confirmed: false,
  };
  month.moveToIob ||= month.salary - (+month.shock || 0) - (+month.savings || 0);
  s.months.push(month);
  return s;
}

const sum = (xs, f = (x) => x) => xs.reduce((a, x) => a + f(x), 0);
export const monthEnd = (state, m) => nextPayday(m.start, state.settings.paydayDay);
export const currentMonth = (state, today) => [...state.months].reverse().find((m) => m.start <= today) || null;
export const inMonth = (state, m, t) => t.date >= m.start && t.date < monthEnd(state, m);
/** What has actually been paid this month towards one big payment or debt. */
const paidFor = (state, m, field, id) => sum(state.txns.filter((t) => t[field] === id && inMonth(state, m, t)), (t) => t.amount);

/** Money set aside this month: each big payment and debt at its real amount once paid (its guess until then), plus shock fund and savings. */
export function reserved(state, m) {
  return sum(m.fixed, (f) => paidFor(state, m, 'fixedId', f.id) || +f.amount || 0)
    + sum(m.debts, (d) => paidFor(state, m, 'iouId', d.iouId) || +d.amount || 0)
    + (+m.shock || 0) + (+m.savings || 0) + (+m.keepFund || 0);
}

/** Start counting from the money you have right now (mid-month), instead of from the salary.
 *  Replaces the month that covers `date`. Big payments already paid are left out; money already
 *  in the shock fund is part of the balance, so it is kept aside (`keepFund`). */
export function startFromBalance(state, { amount, date }) {
  const s = structuredClone(state);
  const cur = currentMonth(s, date);
  const stillToPay = cur ? cur.fixed.filter((f) => !paidFor(s, cur, 'fixedId', f.id)) : s.settings.defaults.fixed;
  if (cur) s.months = s.months.filter((m) => m.id !== cur.id);
  const debts = s.ious.filter((i) => i.dir === 'iOwe' && !i.settled)
    .map((i) => ({ iouId: i.id, name: s.people.find((p) => p.id === i.personId)?.name || 'Someone', amount: i.amount }));
  s.months.push({
    id: uid(), kind: 'balance', salaryTxnId: null, start: date, salary: amount,
    fixed: stillToPay.map((f) => ({ ...f })), debts, shock: 0, savings: 0,
    keepFund: Math.max(0, s.shock.balance), moveToIob: 0, confirmed: false,
  });
  s.months.sort((a, b) => a.start.localeCompare(b.start));
  return s;
}

/** Quick-adds tagged Rent or Home pay that big payment, so they don't count as daily spending. */
export function linkBigPayments(state) {
  const s = structuredClone(state);
  for (const t of s.txns) {
    const kind = BIG_KINDS[t.category];
    if (!kind || t.kind || t.dir !== 'debit') continue;
    const m = s.months.find((m) => inMonth(s, m, t));
    if (!m) continue;
    let item = m.fixed.find((f) => f.kind === kind);
    if (!item) { item = { id: kind + '-' + m.id, name: BIG_NAMES[kind], amount: 0, kind }; m.fixed.push(item); }
    t.kind = 'fixed';
    t.fixedId = item.id;
  }
  return s;
}

// ---------- fixing mistakes ----------
/** Change an entry's amount, category or date, keeping everything that depends on it in step. */
export function editTxn(state, id, { amount, category, date } = {}) {
  let s = structuredClone(state);
  const t = s.txns.find((x) => x.id === id);
  if (!t) return state;
  if (Number.isFinite(amount) && amount > 0 && amount !== t.amount) {
    if (t.kind === 'shock') {
      s.shock.balance += t.amount - amount;
      for (const l of s.shock.log) if (l.txnId === id) l.amount = amount;
    }
    if (t.kind === 'salary') for (const m of s.months) if (m.salaryTxnId === id) m.salary = amount;
    if (t.kind === 'lend') for (const i of s.ious) if (i.txnId === id) i.amount = amount;
    t.amount = amount;
  }
  if (date && t.kind !== 'salary') t.date = date;
  if (category !== undefined && category !== t.category) {
    t.category = category;
    if (t.kind === 'fixed') { delete t.kind; delete t.fixedId; } // re-linked below if it's Rent or Home
    s = linkBigPayments(s);
  }
  s.txns.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  return s;
}

/** Remove an entry and undo its side effects (debts re-opened, lends removed, shock fund refunded). Salary can't be deleted. */
export function deleteTxn(state, id) {
  const t = state.txns.find((x) => x.id === id);
  if (!t || t.kind === 'salary') return state;
  const s = structuredClone(state);
  s.txns = s.txns.filter((x) => x.id !== id);
  if (t.kind === 'lend') s.ious = s.ious.filter((i) => i.txnId !== id);
  if ((t.kind === 'debt' || t.kind === 'repaid') && t.iouId) {
    const i = s.ious.find((i) => i.id === t.iouId);
    if (i) { i.settled = false; delete i.settledDate; }
  }
  const refunds = s.shock.log.filter((l) => l.txnId === id);
  s.shock.balance += sum(refunds, (l) => l.amount);
  s.shock.log = s.shock.log.filter((l) => l.txnId !== id);
  return s;
}

/** How much a txn takes out of (or puts back into) the living money. */
function livingEffect(info, t) {
  if (info.kind === 'spend' || info.kind === 'lend') return t.amount;
  if (info.kind === 'income' || info.kind === 'repaid') return -t.amount;
  return 0; // salary, transfer, fixed, debt, shock, ignore
}

export function monthSummary(state, today) {
  const month = currentMonth(state, today);
  if (!month) return null;
  const end = monthEnd(state, month);
  const k = classify(state);
  const txns = state.txns.filter((t) => inMonth(state, month, t));
  const living = month.salary - reserved(state, month);

  const byDay = {};
  for (const t of txns) byDay[t.date] = (byDay[t.date] || 0) + livingEffect(k.get(t.id), t);

  const spentBefore = sum(Object.entries(byDay).filter(([d]) => d < today), ([, v]) => v);
  const spentToday = byDay[today] || 0;
  const daysLeft = Math.max(1, daysBetween(today, end));
  const base = (living - spentBefore) / daysLeft;
  const remaining = living - spentBefore - spentToday;
  const tomorrow = remaining / Math.max(1, daysLeft - 1);

  // runway: last 7 days' pace projected forward
  const span = Math.min(7, daysBetween(month.start, today) + 1);
  const from = addDays(today, -(span - 1));
  const windowSpent = sum(Object.entries(byDay).filter(([d]) => d >= from && d <= today), ([, v]) => v);
  const avg = Math.round(Math.max(0, windowSpent) / span * 100) / 100;
  const daysCovered = avg > 0 ? remaining / avg : Infinity;
  const runOut = Number.isFinite(daysCovered) ? addDays(today, Math.max(0, Math.floor(daysCovered))) : null;
  const short = runOut !== null && runOut < addDays(end, -1);
  const runway = { avg, daysCovered, runOut, short, shortBy: short ? daysBetween(runOut, end) - 1 : 0 };

  // day strip
  const totalDays = daysBetween(month.start, end);
  const dailyPlan = living / totalDays;
  const strip = [];
  for (let d = month.start; d < end; d = addDays(d, 1)) {
    let status;
    if (d < today) status = (byDay[d] || 0) <= dailyPlan ? 'ok' : 'over';
    else if (d === today) status = 'today';
    else status = runOut && d > runOut ? 'dry' : 'ahead';
    strip.push({ date: d, spent: byDay[d] || 0, status });
  }

  return {
    month, end, living, spentBefore, spentToday,
    daysLeft, base, safeToday: base - spentToday, remaining, tomorrow, runway, strip, dailyPlan,
  };
}

export function canAfford(summary, amount) {
  const after = summary.remaining - amount;
  const n = Math.max(1, summary.daysLeft - 1);
  return { tomorrow: summary.tomorrow, newTomorrow: after / n, ok: after >= 0 };
}

// ---------- suggestions & warnings ----------
const paidIds = (state, month, field) => new Set(state.txns.filter((t) => inMonth(state, month, t) && t[field]).map((t) => t[field]));

/** "Is this rent?" — the unpaid big payment or debt whose guess is closest to this debit, within the tolerance. */
export function fixedSuggestion(state, month, txn) {
  if (!month || txn.dir !== 'debit' || txn.kind) return null;
  const tol = state.settings.fixedTolerance;
  const paidF = paidIds(state, month, 'fixedId');
  const paidD = paidIds(state, month, 'iouId');
  const options = [
    ...month.fixed.filter((f) => !paidF.has(f.id)).map((f) => ({ type: 'fixed', id: f.id, name: f.name, amount: +f.amount })),
    ...month.debts.filter((d) => !paidD.has(d.iouId)).map((d) => ({ type: 'debt', id: d.iouId, name: d.name, amount: +d.amount })),
  ].filter((o) => o.amount > 0 && Math.abs(txn.amount - o.amount) <= o.amount * tol);
  options.sort((a, b) => Math.abs(txn.amount - a.amount) - Math.abs(txn.amount - b.amount));
  return options[0] || null;
}

export function unpaidItems(state, month) {
  const paidF = paidIds(state, month, 'fixedId');
  const paidD = paidIds(state, month, 'iouId');
  return [
    ...month.fixed.filter((f) => !paidF.has(f.id)).map((f) => f.name),
    ...month.debts.filter((d) => !paidD.has(d.iouId)).map((d) => d.name),
  ];
}

/** Federal → IOB moves beyond what the payday plan allowed. */
export function topupWarnings(state, month) {
  const k = classify(state);
  const moves = state.txns.filter((t) => inMonth(state, month, t) && t.bank === 'Federal' && t.dir === 'debit' && k.get(t.id).kind === 'transfer');
  let total = 0;
  const out = [];
  for (const t of moves) {
    const before = total;
    total += t.amount;
    if (total > month.moveToIob) {
      out.push({ txnId: t.id, date: t.date, excess: total - Math.max(before, month.moveToIob), unpaid: unpaidItems(state, month) });
    }
  }
  return out;
}

// ---------- balances, people, review ----------
export function balances(state) {
  const fed = [...state.txns].reverse().find((t) => t.bank === 'Federal' && t.balance != null);
  const o = state.settings.iobOpening;
  let iob = null;
  if (o.date) {
    iob = +o.amount + sum(state.txns.filter((t) => t.bank === 'IOB' && t.date >= o.date), (t) => (t.dir === 'credit' ? t.amount : -t.amount));
  }
  return { federal: fed ? { amount: fed.balance, date: fed.date } : null, iob };
}

/** Net per person: positive = they owe you, negative = you owe them. */
export function peopleBalances(state) {
  return state.people.map((p) => {
    const open = state.ious.filter((i) => i.personId === p.id && !i.settled);
    const net = sum(open, (i) => (i.dir === 'theyOwe' ? i.amount : -i.amount));
    const oldest = open.map((i) => i.date).sort()[0] || null;
    return { ...p, net, open, oldest };
  });
}

export function monthReview(state, month) {
  const k = classify(state);
  const txns = state.txns.filter((t) => inMonth(state, month, t));
  const spends = txns.filter((t) => ['spend', 'lend'].includes(k.get(t.id).kind));
  const byCat = {};
  for (const t of spends) { const c = k.get(t.id).category || 'Untagged'; byCat[c] = (byCat[c] || 0) + t.amount; }
  const byPayee = {};
  for (const t of spends) byPayee[t.payee || '—'] = (byPayee[t.payee || '—'] || 0) + t.amount;
  const topPayees = Object.entries(byPayee).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const fixedActual = month.fixed.map((f) => {
    const actual = paidFor(state, month, 'fixedId', f.id);
    return { name: f.name, planned: +f.amount, actual, paid: actual > 0 };
  });
  const shockUsed = state.shock.log.filter((l) => l.date >= month.start && l.date < monthEnd(state, month));
  return { byCat, topPayees, fixedActual, shockUsed, txns, kinds: k };
}

/** Untagged spends waiting in the inbox. */
export function inbox(state) {
  const k = classify(state);
  return state.txns.filter((t) => { const i = k.get(t.id); return i.kind === 'spend' && !i.category; }).reverse();
}

/** How many times this payee was paid in the 7 days up to `date`. */
export function visitsThisWeek(state, payee, date) {
  const from = addDays(date, -6);
  return state.txns.filter((t) => t.dir === 'debit' && t.payee === payee && t.date >= from && t.date <= date).length;
}

export { uid, norm };
