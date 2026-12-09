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

export function emptyState() {
  return {
    v: 1,
    settings: {
      salaryMin: 20000, paydayDay: 1, ownNames: ['MOHAMMED R'],
      transferWindowMin: 15, fixedTolerance: 0.1,
      iobOpening: { amount: 0, date: null },
      categories: [...DEFAULT_CATEGORIES],
      defaults: {
        fixed: [
          { id: 'rent', name: 'Rent', amount: 6800, kind: 'rent' },
          { id: 'home', name: 'Money for home', amount: 9000, kind: 'home' },
          { id: 'petrol', name: 'Petrol', amount: 1875, kind: 'petrol' },
        ],
        shock: 500, savings: 0,
      },
    },
    txns: [], months: [], payees: {}, people: [], ious: [],
    shock: { balance: 0, log: [] }, unread: [], updatedAt: 0,
  };
}

const uid = () => Math.random().toString(36).slice(2, 10);
const keyOf = (t) => [t.bank, t.dir, t.amount, t.ref || t.time || '', t.date].join('|');

/** Read raw SMS texts into the state. Duplicates are skipped; unknown texts go to `unread`. */
export function ingest(state, texts, source, now = Date.now()) {
  const s = structuredClone(state);
  const seen = new Set(s.txns.map(keyOf));
  const seenUnread = new Set(s.unread.map((u) => u.raw));
  let added = 0;
  for (const raw of texts) {
    const p = parseSms(raw);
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
  const prev = s.months[s.months.length - 1];
  const base = prev || s.settings.defaults;
  const k = classify(s);
  const firstMove = s.txns.find((t) => t.bank === 'Federal' && t.dir === 'debit' && t.date >= sal.date && k.get(t.id).kind === 'transfer');
  const debts = s.ious.filter((i) => i.dir === 'iOwe' && !i.settled)
    .map((i) => ({ iouId: i.id, name: s.people.find((p) => p.id === i.personId)?.name || 'Someone', amount: i.amount }));
  const fixed = base.fixed.map((f) => ({ ...f }));
  const month = {
    id: uid(), salaryTxnId, start: sal.date, salary: sal.amount, fixed, debts,
    shock: base.shock || 0, savings: base.savings || 0, moveToIob: firstMove?.amount ?? 0, confirmed: false,
  };
  month.moveToIob ||= month.salary - sumPlanned({ ...month, fixed: fixed.filter((f) => f.kind !== 'rent' && f.kind !== 'home'), debts: [] });
  s.months.push(month);
  return s;
}

const sum = (xs, f = (x) => x) => xs.reduce((a, x) => a + f(x), 0);
export const sumPlanned = (m) => sum(m.fixed, (f) => +f.amount || 0) + sum(m.debts, (d) => +d.amount || 0) + (+m.shock || 0) + (+m.savings || 0);
export const monthEnd = (state, m) => nextPayday(m.start, state.settings.paydayDay);
export const currentMonth = (state, today) => [...state.months].reverse().find((m) => m.start <= today) || null;
export const inMonth = (state, m, t) => t.date >= m.start && t.date < monthEnd(state, m);

/** How much a txn takes out of (or puts back into) the living money. Petrol is handled separately. */
function livingEffect(info, t) {
  if (info.kind === 'spend' || info.kind === 'lend') return info.category === 'Petrol' ? 0 : t.amount;
  if (info.kind === 'income' || info.kind === 'repaid') return -t.amount;
  return 0; // salary, transfer, fixed, debt, shock, ignore
}

export function monthSummary(state, today) {
  const month = currentMonth(state, today);
  if (!month) return null;
  const end = monthEnd(state, month);
  const k = classify(state);
  const txns = state.txns.filter((t) => inMonth(state, month, t));
  const living = month.salary - sumPlanned(month);
  const petrolPlan = sum(month.fixed.filter((f) => f.kind === 'petrol'), (f) => +f.amount);
  const isPetrol = (t) => { const i = k.get(t.id); return i.kind === 'spend' && i.category === 'Petrol'; };

  const byDay = {};
  for (const t of txns) byDay[t.date] = (byDay[t.date] || 0) + livingEffect(k.get(t.id), t);
  const petrolBefore = sum(txns.filter((t) => isPetrol(t) && t.date < today), (t) => t.amount);
  const petrolAll = sum(txns.filter((t) => isPetrol(t) && t.date <= today), (t) => t.amount);
  const overBefore = Math.max(0, petrolBefore - petrolPlan);
  const overToday = Math.max(0, petrolAll - petrolPlan) - overBefore;

  const spentBefore = sum(Object.entries(byDay).filter(([d]) => d < today), ([, v]) => v) + overBefore;
  const spentToday = (byDay[today] || 0) + overToday;
  const daysLeft = Math.max(1, daysBetween(today, end));
  const base = (living - spentBefore) / daysLeft;
  const remaining = living - spentBefore - spentToday;
  const tomorrow = remaining / Math.max(1, daysLeft - 1);

  // runway: last 7 days' pace projected forward
  const span = Math.min(7, daysBetween(month.start, today) + 1);
  const from = addDays(today, -(span - 1));
  const windowSpent = sum(Object.entries(byDay).filter(([d]) => d >= from && d <= today), ([, v]) => v) + Math.max(0, petrolAll - petrolPlan);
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
    month, end, living, petrolPlan, petrolSpent: petrolAll, spentBefore, spentToday,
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

/** "Is this rent?" — an unpaid fixed cost or debt within the tolerance of this debit. */
export function fixedSuggestion(state, month, txn) {
  if (!month || txn.dir !== 'debit' || txn.kind) return null;
  const tol = state.settings.fixedTolerance;
  const close = (a) => Math.abs(txn.amount - a) <= a * tol;
  const paidF = paidIds(state, month, 'fixedId');
  const f = month.fixed.find((f) => f.kind !== 'petrol' && !paidF.has(f.id) && close(+f.amount));
  if (f) return { type: 'fixed', id: f.id, name: f.name, amount: +f.amount };
  const paidD = paidIds(state, month, 'iouId');
  const d = month.debts.find((d) => !paidD.has(d.iouId) && close(+d.amount));
  if (d) return { type: 'debt', id: d.iouId, name: d.name, amount: +d.amount };
  return null;
}

export function unpaidItems(state, month) {
  const paidF = paidIds(state, month, 'fixedId');
  const paidD = paidIds(state, month, 'iouId');
  return [
    ...month.fixed.filter((f) => f.kind !== 'petrol' && !paidF.has(f.id)).map((f) => f.name),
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
  const paidF = paidIds(state, month, 'fixedId');
  const fixedActual = month.fixed.map((f) => ({
    name: f.name, planned: +f.amount,
    actual: f.kind === 'petrol' ? sum(spends.filter((t) => k.get(t.id).category === 'Petrol'), (t) => t.amount)
      : sum(txns.filter((t) => t.fixedId === f.id), (t) => t.amount),
    paid: f.kind === 'petrol' || paidF.has(f.id),
  }));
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
