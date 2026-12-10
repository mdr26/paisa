// Paisa — screens and actions.
import { splitMessages } from './parse.js';
import {
  ingest, addManual, classify, startMonth, monthSummary, canAfford, fixedSuggestion, topupWarnings,
  balances, peopleBalances, monthReview, inbox, visitsThisWeek, reserved, currentMonth, monthEnd,
  daysBetween, uid, norm, addDays, addSalary, linkBigPayments, editTxn, deleteTxn, startFromBalance,
} from './engine.js';
import { line } from './lines.js';
import { load, saveLocal, schedulePush, sync, cloudConfigured, currentEmail, signIn, signUp, signOut } from './store.js';

// ---------- helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rupee = (n) => (n < 0 ? '−₹' : '₹') + Math.round(Math.abs(n)).toLocaleString('en-IN');
const todayStr = () => {
  const q = new URLSearchParams(location.search).get('today'); // for testing: ?today=2026-12-03
  if (q && /^\d{4}-\d{2}-\d{2}$/.test(q)) return q;
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const niceDate = (s) => new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const isPhone = (p) => /^\d{10}$/.test(String(p || '').trim());
const BIG_SPEND = 500;
const FUN_CATS = ['Shopping', 'Outing'];

let S = load();
let tab = 'today';

function commit(next, msg) {
  S = saveLocal(next);
  schedulePush(S);
  render();
  if (msg) toast(msg);
}
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 3200);
}
const displayPayee = (p) => S.payees[norm(p)]?.name || S.payees[p]?.name || p || 'Cash';

// ---------- after new SMS arrive ----------
function afterIngest(next, added) {
  next = linkBigPayments(next); // quick-adds tagged Rent / Home pay those big payments
  // open a month for any new salary credit
  const k = classify(next);
  const salaries = next.txns.filter((t) => k.get(t.id).kind === 'salary' && !next.months.some((m) => m.salaryTxnId === t.id));
  const lastStart = next.months.at(-1)?.start || '';
  const newest = salaries.filter((t) => t.date > lastStart).at(-1);
  if (newest) next = startMonth(next, newest.id);
  commit(next, added ? `${added} new ${added === 1 ? 'entry' : 'entries'} read` : 'Nothing new. Already have these.');
  const open = next.months.find((m) => !m.confirmed);
  if (open) openPaydaySheet(open.id);
}

// ================= SCREENS =================
function render() {
  const app = $('#app');
  const n = inbox(S).length + S.unread.length;
  $('#inbox-count').textContent = n || '';
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  app.innerHTML = { today: viewToday, inbox: viewInbox, kadam: viewKadam, month: viewMonth, more: viewMore }[tab]();
  if (tab === 'today') {
    const t = $('.day.today');
    t?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }
}

// ---------- Today ----------
function viewToday() {
  const today = todayStr();
  const m = monthSummary(S, today);
  if (!m) {
    return `
      <div class="hero"><h1>ഇന്നത്തെ പൈസ</h1></div>
      <div class="chit">Namaskaaram! Salary vannal paranjaal mathi, njaan kanakku thudangaam.</div>
      <section class="panel stack">
        <h2>Start with your salary</h2>
        <p>Enter the salary you got this month. Paisa takes out rent and anything you owe, then works out how much you can spend each day until the next one.</p>
        <div class="btns"><button class="btn pink" data-act="salary">Salary came</button><button class="btn ghost" data-act="balance">Start from my balance</button></div>
      </section>`;
  }
  const seed = today;
  const neg = m.safeToday < 0;
  let talk;
  if (m.spentToday === 0) talk = line('fresh', {}, seed);
  else if (neg) talk = line('over', {}, seed);
  else talk = line('under', { n: Math.round(m.safeToday) }, seed);
  if (m.month.start === today) talk = line('payday', {}, seed);
  const k = classify(S);
  if (S.txns.some((t) => t.date === today && t.dir === 'debit' && k.get(t.id).category === 'Health')) {
    talk = neg ? 'Some of today\'s money went on health costs. The days ahead have been adjusted.' : talk;
  }

  const r = m.runway;
  const runwayText = r.short
    ? line('runwayShort', { left: m.daysLeft, cover: Math.max(0, Math.floor(r.daysCovered)), date: niceDate(r.runOut) }, seed)
    : line('runwayOk', {}, seed);

  const warn = topupWarnings(S, m.month).at(-1);
  const bal = balances(S);
  const strip = m.strip.map((d) => `<div class="day ${d.status}" title="${niceDate(d.date)}: ${rupee(d.spent)}">${+d.date.slice(8)}<b>${new Date(d.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'narrow' })}</b></div>`).join('');

  return `
    <div class="hero">
      <h1>ഇന്നത്തെ പൈസ</h1>
      <div class="big num ${neg ? 'neg' : ''}" aria-label="Safe to spend today ${rupee(m.safeToday)}"><small>${neg ? '−₹' : '₹'}</small>${Math.round(Math.abs(m.safeToday)).toLocaleString('en-IN')}</div>
      <div class="of">left to spend today, out of ${rupee(m.base)}${m.spentToday ? `, spent ${rupee(m.spentToday)} so far` : ''}</div>
      <div class="chit">${esc(talk)}</div>
    </div>

    <div class="strip" aria-label="Days until payday">${strip}</div>
    <div class="strip-key"><span class="k-ok">within plan</span><span class="k-over">went over</span><span class="k-dry">money gone at this pace</span></div>

    <div class="facts">
      <div><strong class="num">${rupee(m.remaining)}</strong><span>left till payday</span></div>
      <div><strong class="num">${m.daysLeft}</strong><span>${m.daysLeft === 1 ? 'day' : 'days'} to salary</span></div>
      <div><strong class="num">${rupee(m.tomorrow)}</strong><span>for each day after today</span></div>
    </div>
    <div class="chit ${r.short ? '' : 'plain'}">${esc(runwayText)}${r.avg ? ` <span class="muted">(you're spending about ${rupee(r.avg)} a day)</span>` : ''}</div>

    ${warn ? `<section class="panel warn">
      <h2>Borrowed from later</h2>
      <p>${rupee(warn.excess)} moved from Federal to IOB on ${niceDate(warn.date)}, beyond this month's plan of ${rupee(m.month.moveToIob)}.${warn.unpaid.length ? ` Still unpaid: ${esc(warn.unpaid.join(', '))}.` : ''}</p>
      <div class="chit">${esc(line('topup', {}, warn.txnId))}</div>
    </section>` : ''}

    <section class="panel">
      <h2>Can I afford this?</h2>
      <input class="amount-in num" id="afford" inputmode="decimal" placeholder="₹ amount">
      <div class="afford-out" id="afford-out"></div>
    </section>

    <section class="panel">
      <div class="btns">
        <button class="btn pink" data-act="cash">Add a spend</button>
        <button class="btn" data-act="salary">Salary came</button>
        <button class="btn ghost" data-act="balance">Start from my balance</button>
        <button class="btn ghost" data-act="shock-use">Use shock fund</button>
      </div>
    </section>

    <section class="panel">
      <h2>Set aside</h2>
      <ul class="list">
        ${bal.federal ? `<li><span>Federal</span><span class="num">${rupee(bal.federal.amount)} <span class="muted">on ${niceDate(bal.federal.date)}</span></span></li>` : ''}
        ${bal.iob != null ? `<li><span>IOB</span><span class="num">${rupee(bal.iob)} <span class="muted">worked out</span></span></li>` : ''}
        <li><span>Shock fund</span><span class="num">${rupee(S.shock.balance)}</span></li>
        <li><span>Savings this month</span><span class="num">${rupee(m.month.savings)}</span></li>
      </ul>
    </section>
    ${S.unread.length ? `<p class="screen-sub" style="margin-top:12px">${S.unread.length} message${S.unread.length > 1 ? 's' : ''} Paisa couldn't read. <button class="link" style="color:var(--mint)" data-go="inbox">See them</button></p>` : ''}
  `;
}

// ---------- Inbox ----------
function viewInbox() {
  const today = todayStr();
  const month = currentMonth(S, today);
  const items = inbox(S);
  const k = classify(S);
  const credits = S.txns.filter((t) => t.dir === 'credit' && !t.kind && k.get(t.id).kind === 'income').reverse();
  const cats = S.settings.categories;

  const card = (t) => {
    const sug = fixedSuggestion(S, month, t);
    const visits = t.payee && t.bank !== 'Cash' ? visitsThisWeek(S, t.payee, t.date) : 0;
    const needsName = isPhone(t.payee) && !S.payees[t.payee]?.name;
    const quip = visits >= 3 ? line('samePlace', { p: displayPayee(t.payee), n: visits }, t.id)
      : t.amount >= BIG_SPEND && !sug ? line('bigSpend', {}, t.id) : '';
    return `
    <article class="txn" data-id="${t.id}">
      <div class="txn-head"><span class="txn-payee">${esc(displayPayee(t.payee))}</span><span class="txn-amt num">${rupee(t.amount)}</span></div>
      <div class="txn-meta">${niceDate(t.date)}${t.time ? ', ' + t.time : ''} from ${t.bank}</div>
      ${needsName ? `<div class="row" style="margin-top:10px"><input placeholder="Who is ${esc(t.payee)}?" data-name-for="${esc(t.payee)}"><button class="btn small" data-act="name" data-payee="${esc(t.payee)}">Save</button></div>` : ''}
      ${sug ? `<div class="suggest"><span>Is this ${esc(sug.type === 'debt' ? 'paying back ' + sug.name : sug.name)}?</span><button class="btn small pink" data-act="sug" data-type="${sug.type}" data-ref="${sug.id}" data-id="${t.id}">Yes</button></div>` : ''}
      ${quip ? `<div class="chit">${esc(quip)}</div>` : ''}
      <div class="chips">${cats.map((c) => `<button class="chip" data-act="tag" data-cat="${esc(c)}" data-id="${t.id}">${esc(c)}</button>`).join('')}</div>
      <details class="more-acts"><summary>More options</summary>
        <div class="btns" style="margin-top:8px">
          <button class="btn small ghost" data-act="lend" data-id="${t.id}">I lent this</button>
          <button class="btn small ghost" data-act="repay" data-id="${t.id}">Paying back a debt</button>
          <button class="btn small ghost" data-act="shock" data-id="${t.id}">Take from shock fund</button>
          ${month ? `<button class="btn small ghost" data-act="fixedpick" data-id="${t.id}">A big payment (rent, home…)</button>` : ''}
          <button class="btn small ghost" data-act="ignore" data-id="${t.id}">Ignore</button>
        </div>
      </details>
    </article>`;
  };

  const creditCard = (t) => `
    <article class="txn">
      <div class="txn-head"><span class="txn-payee">${esc(displayPayee(t.payee) || 'Money in')}</span><span class="txn-amt num">+${rupee(t.amount)}</span></div>
      <div class="txn-meta">${niceDate(t.date)} into ${t.bank}</div>
      <div class="btns" style="margin-top:10px">
        <button class="btn small" data-act="repaid" data-id="${t.id}">Someone paid me back</button>
        <button class="btn small ghost" data-act="keepin" data-id="${t.id}">Extra income</button>
        <button class="btn small ghost" data-act="ignore" data-id="${t.id}">Ignore</button>
      </div>
    </article>`;

  return `
    <h1 class="screen-title">പുതിയത്</h1>
    <p class="screen-sub">Tag each spend once. Paisa remembers the shop next time.</p>
    ${items.length || credits.length || S.unread.length ? '' : `<div class="chit">${esc(line('inboxEmpty', {}, todayStr()))}</div>`}
    ${items.map(card).join('')}
    ${credits.length ? `<h2 class="screen-sub" style="margin-top:22px;font-weight:800;opacity:1">Money in</h2>${credits.map(creditCard).join('')}` : ''}
    ${S.unread.length ? `<section class="panel"><h2>Couldn't read these</h2>
      <p class="muted">New bank or a changed format. Add it by hand with "Add cash spend" if it's a spend, then remove it here.</p>
      ${S.unread.map((u) => `<div class="row between" style="margin-top:10px"><span class="raw">${esc(u.raw)}</span><button class="x" aria-label="Remove" data-act="unread-x" data-id="${u.id}">×</button></div>`).join('')}
    </section>` : ''}
    <div class="btns" style="margin-top:16px"><button class="btn pink" data-act="paste">Paste SMS</button></div>
  `;
}

// ---------- Kadam ----------
function viewKadam() {
  const people = peopleBalances(S).filter((p) => p.open.length);
  const today = todayStr();
  const iOwe = people.filter((p) => p.net < 0), theyOwe = people.filter((p) => p.net > 0);
  const old = theyOwe.find((p) => daysBetween(p.oldest, today) >= 14);
  const row = (p) => `
    <li><div style="flex:1">
      <div class="person"><strong>${esc(p.name)}</strong><span class="${p.net > 0 ? 'pos' : 'neg'} num">${rupee(Math.abs(p.net))}</span></div>
      ${p.open.map((i) => `<div class="row between muted"><span>${niceDate(i.date)}${i.note ? ', ' + esc(i.note) : ''}: ${rupee(i.amount)}</span><button class="link" data-act="settle" data-id="${i.id}">Settled</button></div>`).join('')}
    </div></li>`;
  return `
    <h1 class="screen-title">കടം</h1>
    <p class="screen-sub">Who owes whom. Debts you owe are set aside on payday.</p>
    ${old ? `<div class="chit">${esc(line('owedOld', { p: old.name, d: daysBetween(old.oldest, today) }, today))}</div>` : ''}
    <section class="panel"><h2>You owe</h2>${iOwe.length ? `<ul class="list">${iOwe.map(row).join('')}</ul>` : '<p class="muted">Nobody. Nalla kaaryam.</p>'}</section>
    <section class="panel"><h2>Owed to you</h2>${theyOwe.length ? `<ul class="list">${theyOwe.map(row).join('')}</ul>` : '<p class="muted">Nobody owes you right now.</p>'}</section>
    <section class="panel stack">
      <h2>Add an entry</h2>
      <label class="field"><span>Person</span><input id="k-name" list="k-people" placeholder="Name"></label>
      <datalist id="k-people">${S.people.map((p) => `<option value="${esc(p.name)}">`).join('')}</datalist>
      <label class="field"><span>Amount</span><input id="k-amt" class="num" inputmode="decimal" placeholder="₹"></label>
      <label class="field"><span>Note</span><input id="k-note" placeholder="e.g. used his card for bike repair"></label>
      <div class="btns"><button class="btn pink" data-act="kadam-add" data-dir="iOwe">I owe them</button><button class="btn" data-act="kadam-add" data-dir="theyOwe">They owe me</button></div>
    </section>`;
}

// ---------- Month ----------
let monthIdx = null;
let showAllEntries = false;
const KIND_LABEL = { debt: 'Paid back a debt', lend: 'Lent', repaid: 'Paid back to you', shock: 'From shock fund',
  ignore: 'Ignored', transfer: 'Moved between your accounts', income: 'Money in', salary: 'Salary' };
function entryLabel(t, info, month) {
  if (info.kind === 'fixed') return month.fixed.find((f) => f.id === t.fixedId)?.name || 'Big payment';
  if (info.kind === 'spend') return info.category || 'Not tagged yet';
  return KIND_LABEL[info.kind] || info.kind;
}
function viewMonth() {
  if (!S.months.length) return `<h1 class="screen-title">മാസം</h1><div class="chit">Salary vannittu kaanaam. Month review starts from your first payday.</div>`;
  const today = todayStr();
  const idx = monthIdx ?? S.months.indexOf(currentMonth(S, today) || S.months.at(-1));
  const month = S.months[idx];
  const end = monthEnd(S, month);
  const rv = monthReview(S, month);
  const sm = monthSummary(S, today < end ? today : addDays(end, -1));
  const ended = today >= end;
  const living = month.salary - reserved(S, month);
  const cats = Object.entries(rv.byCat).sort((a, b) => b[1] - a[1]);
  const maxCat = Math.max(1, ...cats.map((c) => c[1]));
  const warns = topupWarnings(S, month);
  const label = new Date(month.start + 'T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

  return `
    <h1 class="screen-title">മാസം</h1>
    <div class="row between"><p class="screen-sub">${label}: ${niceDate(month.start)} to ${niceDate(addDays(end, -1))}</p>
      <select id="month-pick" style="width:auto;padding:6px 10px">${S.months.map((m, i) => `<option value="${i}" ${i === idx ? 'selected' : ''}>${niceDate(m.start)}</option>`).join('')}</select></div>
    ${ended && sm && sm.remaining >= 0 ? `<div class="chit">${esc(line('monthWon', {}, month.id))}</div>` : ''}

    <section class="panel">
      <h2>The plan</h2>
      <ul class="list">
        <li><span>${month.kind === 'balance' ? `Balance on ${niceDate(month.start)}` : 'Salary'}</span><span class="num">${rupee(month.salary)}</span></li>
        ${month.keepFund ? `<li><span>Shock fund money already saved</span><span class="num">${rupee(month.keepFund)}</span></li>` : ''}
        ${rv.fixedActual.map((f) => `<li><span>${esc(f.name)}</span><span class="num">${f.paid ? `${rupee(f.actual)} <span class="muted">paid, guessed ${rupee(f.planned)}</span>` : `${rupee(f.planned)} <span class="muted">guess, not paid yet</span>`}</span></li>`).join('')}
        ${month.debts.map((d) => `<li><span>Debt: ${esc(d.name)}</span><span class="num">${rupee(d.amount)}</span></li>`).join('')}
        <li><span>Shock fund</span><span class="num">${rupee(month.shock)}</span></li>
        <li><span>Savings</span><span class="num">${rupee(month.savings)}</span></li>
        <li><strong>To live on</strong><strong class="num">${rupee(living)}</strong></li>
      </ul>
      <button class="btn small ghost" data-act="split" data-id="${month.id}" style="margin-top:8px">Change the plan</button>
    </section>

    <section class="panel">
      <h2>Where it went</h2>
      ${cats.length ? cats.map(([c, v]) => `<div class="cat"><div class="row between"><span>${esc(c)}</span><span class="num">${rupee(v)}</span></div><div class="bar"><i style="width:${(v / maxCat) * 100}%"></i></div></div>`).join('') : '<p class="muted">No spends yet.</p>'}
    </section>

    <section class="panel">
      <h2>Entries this month</h2>
      <p class="muted">Tap one to fix the amount, category or date, or to delete it.</p>
      ${(() => {
        const list = [...rv.txns].reverse();
        const shown = showAllEntries ? list : list.slice(0, 15);
        return list.length ? `<ul class="list">${shown.map((t) => {
          const info = rv.kinds.get(t.id);
          return `<li><button class="entry" data-act="entry" data-id="${t.id}">
            <span><strong>${esc(t.bank === 'Quick' ? entryLabel(t, info, month) : displayPayee(t.payee))}</strong><br>
            <span class="muted">${niceDate(t.date)}${t.time ? ', ' + t.time : ''}${t.bank === 'Quick' ? '' : ', ' + esc(entryLabel(t, info, month))}</span></span>
            <span class="num">${t.dir === 'credit' ? '+' : ''}${rupee(t.amount)}</span></button></li>`;
        }).join('')}</ul>
        ${list.length > shown.length ? `<button class="link" data-act="entries-all">Show all ${list.length}</button>` : ''}` : '<p class="muted">Nothing logged yet.</p>';
      })()}
    </section>

    <section class="panel">
      <h2>Biggest payees</h2>
      ${rv.topPayees.length ? `<ul class="list">${rv.topPayees.map(([p, v]) => `<li><span>${esc(displayPayee(p))}</span><span class="num">${rupee(v)}</span></li>`).join('')}</ul>` : '<p class="muted">None yet.</p>'}
    </section>

    ${sm ? `<section class="panel"><h2>Days</h2><p>${sm.strip.filter((d) => d.status === 'over').length} days over the plan of about ${rupee(sm.dailyPlan)} a day.</p></section>` : ''}
    ${warns.length ? `<section class="panel warn"><h2>Top-ups beyond the plan</h2><ul class="list">${warns.map((w) => `<li><span>${niceDate(w.date)}</span><span class="num">${rupee(w.excess)}</span></li>`).join('')}</ul></section>` : ''}
    ${rv.shockUsed.length ? `<section class="panel"><h2>Shock fund used</h2><ul class="list">${rv.shockUsed.map((l) => `<li><span>${esc(l.note)}</span><span class="num">${rupee(l.amount)}</span></li>`).join('')}</ul></section>` : ''}

    <div class="btns" style="margin-top:16px"><button class="btn pink" data-act="excel" data-id="${month.id}">Download Excel</button></div>`;
}

// ---------- More ----------
function viewMore() {
  const st = S.settings;
  return `
    <h1 class="screen-title">ബാക്കി</h1>
    <section class="panel stack" id="cloud"><h2>Backup & sync</h2><p class="muted">Checking…</p></section>

    <section class="panel stack">
      <h2>IOB opening balance</h2>
      <p class="muted">IOB messages don't show your balance, so Paisa counts from a number you give it once.</p>
      <div class="row"><input id="iob-amt" class="num" inputmode="decimal" placeholder="₹ balance now" value="${st.iobOpening.date ? st.iobOpening.amount : ''}"><button class="btn" data-act="iob">Save</button></div>
      ${st.iobOpening.date ? `<p class="muted">Counting from ${niceDate(st.iobOpening.date)}.</p>` : ''}
    </section>

    <section class="panel stack">
      <h2>Shock fund</h2>
      <p>${rupee(S.shock.balance)} ready for surprises. It's topped up from each payday plan.</p>
      <div class="row"><input id="shock-add" class="num" inputmode="decimal" placeholder="₹ add now"><button class="btn" data-act="shock-add">Add</button></div>
    </section>

    <section class="panel stack">
      <h2>Settings</h2>
      <label class="field"><span>Salary is any Federal NEFT credit of at least</span><input id="set-min" class="num" inputmode="decimal" value="${st.salaryMin}"></label>
      <label class="field"><span>Payday (day of the month)</span><input id="set-day" class="num" inputmode="numeric" value="${st.paydayDay}"></label>
      <label class="field"><span>Your name as it shows in UPI (for your own transfers)</span><input id="set-names" value="${esc(st.ownNames.join(', '))}"></label>
      <label class="field"><span>Categories</span><input id="set-cats" value="${esc(st.categories.join(', '))}"></label>
      <button class="btn" data-act="settings">Save settings</button>
    </section>

    <section class="panel stack">
      <h2>Your data</h2>
      <div class="btns"><button class="btn ghost" data-act="export-json">Save a backup file</button>
      <label class="btn ghost" style="display:inline-block">Restore from file<input type="file" id="import-json" accept="application/json" hidden></label></div>
      <button class="link" data-act="reset" style="color:var(--pink)">Erase everything on this phone</button>
    </section>`;
}

async function renderCloud() {
  const box = $('#cloud');
  if (!box) return;
  if (!cloudConfigured()) {
    box.innerHTML = '<h2>Backup & sync</h2><p>Not connected yet. Paisa is saving on this phone only. Follow Steps 2–4 in SETUP.md to turn on automatic SMS capture and backup.</p>';
    return;
  }
  const email = await currentEmail();
  if (email) {
    box.innerHTML = `<h2>Backup & sync</h2><p>Signed in as <strong>${esc(email)}</strong>. New SMS from the Shortcut come in when you open Paisa.</p>
      <div class="btns"><button class="btn" data-act="sync">Sync now</button><button class="btn ghost" data-act="signout">Sign out</button></div>`;
  } else {
    box.innerHTML = `<h2>Backup & sync</h2>
      <label class="field"><span>Email</span><input id="em" type="email" autocomplete="username" placeholder="you@gmail.com"></label>
      <label class="field"><span>Password</span><input id="pw" type="password" autocomplete="current-password"></label>
      <div class="btns"><button class="btn pink" data-act="signin">Sign in</button><button class="btn ghost" data-act="signup">First time? Create account</button></div>`;
  }
}

// ================= SHEETS =================
function openSheet(html) {
  const sh = $('#sheet');
  sh.innerHTML = html;
  sh.hidden = false;
  $('#sheet-backdrop').hidden = false;
  sh.querySelector('input, textarea')?.focus();
}
function closeSheet() {
  $('#sheet').hidden = true;
  $('#sheet-backdrop').hidden = true;
}

const currentMonthOf = (t) => S.months.find((m) => t.date >= m.start && t.date < monthEnd(S, m));
function openEntry(id) {
  const t = S.txns.find((x) => x.id === id);
  if (!t) return;
  const info = classify(S).get(t.id);
  const isSalary = info.kind === 'salary';
  const canTag = t.dir === 'debit' && ['spend', 'fixed'].includes(info.kind);
  const cats = [...S.settings.categories, 'Rent', 'Home'];
  const itemKind = info.kind === 'fixed' ? currentMonthOf(t)?.fixed.find((f) => f.id === t.fixedId)?.kind : null;
  const cur = info.kind === 'fixed' ? (t.category || { rent: 'Rent', home: 'Home' }[itemKind] || '') : (info.category || '');
  openSheet(`
    <h2>${esc(t.bank === 'Quick' ? 'Quick-add entry' : displayPayee(t.payee))}</h2>
    <div class="stack" style="margin-top:10px">
      <label class="field"><span>Amount</span><input id="en-amt" class="amount-in num" inputmode="decimal" value="${t.amount}"></label>
      ${canTag ? `<label class="field"><span>What for</span><select id="en-cat" data-was="${esc(cur)}">
        ${cur ? '' : '<option value="">Not tagged yet</option>'}
        ${cats.map((c) => `<option ${c === cur ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
        <p class="muted">Rent and Home pay this month's big payment instead of counting as daily spending.</p>` : ''}
      ${isSalary ? '<p class="muted">Salary can\'t be deleted. If the amount was wrong, fix it here and the month\'s plan updates.</p>'
        : `<label class="field"><span>Day</span><input id="en-date" type="date" value="${t.date}"></label>`}
      <div class="btns"><button class="btn pink" data-act="entry-save" data-id="${t.id}">Save</button>
        ${isSalary ? '' : `<button class="btn ghost" data-act="entry-del" data-id="${t.id}">Delete</button>`}
        <button class="btn ghost" data-act="close">Cancel</button></div>
    </div>`);
}

function openPaste() {
  openSheet(`
    <h2>Paste SMS</h2>
    <p class="muted" style="margin:6px 0 10px">Copy one or more bank messages from Messages and paste them here, one per line. Anything Paisa already has is skipped.</p>
    <textarea id="paste-box" placeholder="Your a/c XXXXX97 debited for payee …"></textarea>
    <div class="btns" style="margin-top:12px"><button class="btn pink" data-act="paste-go">Read messages</button><button class="btn ghost" data-act="close">Cancel</button></div>`);
}

function openCash() {
  openSheet(`
    <h2>Add a spend</h2>
    <div class="stack" style="margin-top:10px">
      <input id="cash-amt" class="amount-in num" inputmode="decimal" placeholder="₹ amount">
      <select id="cash-cat">${S.settings.categories.map((c) => `<option>${esc(c)}</option>`).join('')}</select>
      <input id="cash-note" placeholder="What was it? (optional)">
      <div class="btns"><button class="btn pink" data-act="cash-go">Add</button><button class="btn ghost" data-act="close">Cancel</button></div>
    </div>`);
}

function openSalary() {
  openSheet(`
    <h2 class="ml">ശമ്പളം വന്നു!</h2>
    <div class="stack" style="margin-top:10px">
      <label class="field"><span>How much came in</span><input id="sal-amt" class="amount-in num" inputmode="decimal" placeholder="₹ salary"></label>
      <label class="field"><span>On which day</span><input id="sal-date" type="date" value="${todayStr()}"></label>
      <div class="btns"><button class="btn pink" data-act="salary-go">Plan the month</button><button class="btn ghost" data-act="close">Cancel</button></div>
    </div>`);
}

function openShockUse(txnId) {
  const t = S.txns.find((x) => x.id === txnId);
  openSheet(`
    <h2>Use shock fund</h2>
    <p class="muted" style="margin:6px 0 10px">For surprises like a bike repair, phone or medical cost. It comes out of the fund, not your daily money. Fund now: ${rupee(S.shock.balance)}.</p>
    <div class="stack">
      <input id="sh-amt" class="amount-in num" inputmode="decimal" placeholder="₹ amount" value="${t ? t.amount : ''}" ${t ? 'readonly' : ''}>
      <input id="sh-note" placeholder="What happened? e.g. bike service">
      <div class="btns"><button class="btn pink" data-act="shock-go" data-id="${txnId || ''}">Take from fund</button><button class="btn ghost" data-act="close">Cancel</button></div>
    </div>`);
}

function openPersonPick(kind, txnId) {
  const t = S.txns.find((x) => x.id === txnId);
  if (kind === 'lend') {
    openSheet(`
      <h2>Lent ${rupee(t.amount)}</h2>
      <div class="stack" style="margin-top:10px">
        <input id="pp-name" list="pp-people" placeholder="To whom?" value="${isPhone(t.payee) ? esc(S.payees[t.payee]?.name || '') : ''}">
        <datalist id="pp-people">${S.people.map((p) => `<option value="${esc(p.name)}">`).join('')}</datalist>
        <div class="btns"><button class="btn pink" data-act="lend-go" data-id="${txnId}">Save</button><button class="btn ghost" data-act="close">Cancel</button></div>
      </div>`);
    return;
  }
  const dir = kind === 'repay' ? 'iOwe' : 'theyOwe';
  const open = S.ious.filter((i) => i.dir === dir && !i.settled);
  openSheet(`
    <h2>${kind === 'repay' ? 'Which debt are you paying?' : 'Who paid you back?'}</h2>
    ${open.length ? `<ul class="list" style="margin-top:8px">${open.map((i) => `<li><span>${esc(S.people.find((p) => p.id === i.personId)?.name)}: ${rupee(i.amount)}${i.note ? ` <span class="muted">${esc(i.note)}</span>` : ''}</span>
      <button class="btn small pink" data-act="${kind}-go" data-id="${txnId}" data-iou="${i.id}">This one</button></li>`).join('')}</ul>`
      : `<p class="muted" style="margin-top:8px">Nothing open in Kadam. Add it there first.</p>`}
    <button class="btn ghost" data-act="close" style="margin-top:12px">Cancel</button>`);
}

function openFixedPick(txnId) {
  const month = currentMonth(S, todayStr());
  openSheet(`
    <h2>Which big payment?</h2>
    <ul class="list" style="margin-top:8px">${month.fixed.map((f) => `<li><span>${esc(f.name)} <span class="muted">${rupee(f.amount)}</span></span>
      <button class="btn small pink" data-act="sug" data-type="fixed" data-ref="${f.id}" data-id="${txnId}">This one</button></li>`).join('')}</ul>
    <button class="btn ghost" data-act="close" style="margin-top:12px">Cancel</button>`);
}

// Payday split: the plan for the month
let draft = null;
function openPaydaySheet(monthId) {
  const m = S.months.find((x) => x.id === monthId);
  if (!m) return;
  draft = structuredClone(m);
  // pull in any new open debts
  for (const i of S.ious.filter((i) => i.dir === 'iOwe' && !i.settled)) {
    if (!draft.debts.some((d) => d.iouId === i.id)) draft.debts.push({ iouId: i.id, name: S.people.find((p) => p.id === i.personId)?.name || 'Someone', amount: i.amount });
  }
  drawSplit();
}
function drawSplit() {
  const m = draft;
  const days = daysBetween(m.start, monthEnd(S, m));
  const living = m.salary - reserved(S, m);
  const kinds = { rent: 'Rent', home: 'Money for home', other: 'Other' };
  const paid = (f) => S.txns.filter((t) => t.fixedId === f.id && t.date >= m.start && t.date < monthEnd(S, m)).reduce((a, t) => a + t.amount, 0);
  const isBal = m.kind === 'balance';
  const startWord = isBal ? 'Balance' : 'Salary';
  openSheet(`
    ${m.confirmed ? `<h2>This month's plan</h2>
    <p style="margin-top:6px;color:var(--blue-deep)">${startWord} <strong class="num">${rupee(m.salary)}</strong> on ${niceDate(m.start)}. Change any guess, add or remove a payment, then save.</p>`
    : isBal ? `<h2>Starting from today</h2>
    <p style="margin-top:6px;color:var(--blue-deep)">You have <strong class="num">${rupee(m.salary)}</strong> on ${niceDate(m.start)}. Remove anything below that's already paid. Keep only what still has to go out before payday.</p>`
    : `<h2 class="ml">ശമ്പളം വന്നു!</h2>
    <div class="chit">${esc(line('payday', {}, m.id))}</div>
    <p style="margin-top:10px;color:var(--blue-deep)">Salary <strong class="num">${rupee(m.salary)}</strong> on ${niceDate(m.start)}. First take out what's already spoken for.</p>`}

    <h3 style="margin-top:14px;color:var(--blue-deep)">${isBal ? 'Still to pay before payday' : 'Big payments this month'}</h3>
    <p class="muted">Your best guess for each. When you pay it, the real amount replaces the guess. You can change these any time in the month.</p>
    ${m.fixed.map((f, i) => `<div class="plan-item"><div class="plan-row">
      <input value="${esc(f.name)}" data-plan="fixed" data-i="${i}" data-k="name" aria-label="Name">
      <input class="num" inputmode="decimal" value="${f.amount}" data-plan="fixed" data-i="${i}" data-k="amount" aria-label="${esc(f.name)} amount">
      <button class="x" data-act="plan-del" data-i="${i}" aria-label="Remove ${esc(f.name)}">×</button></div>
      <div class="row"><select data-plan="fixed" data-i="${i}" data-k="kind" aria-label="Type of payment">${Object.entries(kinds).map(([k, v]) => `<option value="${k}" ${f.kind === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      ${paid(f) ? `<span class="muted">paid ${rupee(paid(f))} so far, this counts instead of the guess</span>` : ''}</div></div>`).join('')}
    <button class="link" data-act="plan-add" style="margin-top:10px;display:block">+ Add a big payment</button>

    <h3 style="margin-top:16px;color:var(--blue-deep)">Debts to clear</h3>
    ${m.debts.length ? m.debts.map((d, i) => `<div class="plan-row"><span>${esc(d.name)}</span>
      <input class="num" inputmode="decimal" value="${d.amount}" data-plan="debts" data-i="${i}" data-k="amount" aria-label="Debt to ${esc(d.name)}">
      <button class="x" data-act="debt-del" data-i="${i}" aria-label="Not this month">×</button></div>`).join('') : '<p class="muted">None. Add debts in Kadam and they show up here.</p>'}

    <h3 style="margin-top:16px;color:var(--blue-deep)">Set aside</h3>
    ${m.keepFund ? `<p class="muted">Your shock fund already holds ${rupee(m.keepFund)}. That money is part of your balance, so it stays aside. Add more below only if you want to.</p>` : ''}
    <div class="plan-row"><span>Shock fund (bike, phone, medical)</span><input class="num" inputmode="decimal" value="${m.shock}" data-plan="root" data-k="shock" aria-label="Shock fund"><span></span></div>
    <div class="plan-row"><span>Savings</span><input class="num" inputmode="decimal" value="${m.savings}" data-plan="root" data-k="savings" aria-label="Savings"><span></span></div>

    <div class="live" id="live"><span>To live on</span><br><strong class="num">${rupee(living)}</strong> <span>= about ${rupee(living / days)} a day for ${days} days</span></div>
    <div class="btns" style="margin-top:14px"><button class="btn pink wide" data-act="split-save">${m.confirmed ? 'Save the plan' : 'Lock the plan'}</button></div>`);
}
function updateLive() {
  const days = daysBetween(draft.start, monthEnd(S, draft));
  const living = draft.salary - reserved(S, draft);
  $('#live').innerHTML = `<span>To live on</span><br><strong class="num">${rupee(living)}</strong> <span>= about ${rupee(living / days)} a day for ${days} days</span>`;
}

// ================= ACTIONS =================
const numIn = (id) => { const v = parseFloat(String($(id)?.value || '').replace(/[₹,\s]/g, '')); return Number.isFinite(v) ? v : NaN; };
const findOrAddPerson = (s, name) => {
  let p = s.people.find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (!p) { p = { id: uid(), name }; s.people.push(p); }
  return p;
};
const edit = (fn) => { const s = structuredClone(S); fn(s); return s; };
const txnIn = (s, id) => s.txns.find((t) => t.id === id);

const ACTIONS = {
  close: closeSheet,
  paste: openPaste,
  cash: openCash,
  'shock-use': () => openShockUse(null),
  salary: openSalary,
  balance: () => openSheet(`
    <h2>Start from my balance</h2>
    <p class="muted" style="margin:6px 0 10px">For starting mid-month. Paisa forgets what you spent before today (it's already gone from your balance) and plans from what you have now until payday.</p>
    <div class="stack">
      <label class="field"><span>All the money you have right now: Federal + IOB + cash</span><input id="bal-amt" class="amount-in num" inputmode="decimal" placeholder="₹ total"></label>
      <div class="btns"><button class="btn pink" data-act="balance-go">Plan the rest of the month</button><button class="btn ghost" data-act="close">Cancel</button></div>
    </div>`),
  'balance-go': () => {
    const amount = numIn('#bal-amt');
    if (!(amount >= 0) || $('#bal-amt').value.trim() === '') return toast('Type the total you have right now.');
    const s = startFromBalance(S, { amount, date: todayStr() });
    const id = s.months.find((m) => m.start === todayStr() && m.kind === 'balance').id;
    closeSheet();
    commit(s);
    openPaydaySheet(id);
  },
  'salary-go': () => {
    const amount = numIn('#sal-amt');
    const date = $('#sal-date').value;
    if (!(amount > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return toast('Type the salary amount and pick the day.');
    if (S.months.some((m) => m.start === date)) return toast('There is already a month starting that day. Edit it from the Month tab.');
    const s = addSalary(S, { amount, date });
    closeSheet();
    commit(s);
    openPaydaySheet(s.months.at(-1).id);
  },
  'paste-go': () => {
    const texts = splitMessages($('#paste-box').value);
    if (!texts.length) return toast('Paste at least one message first.');
    const { state, added } = ingest(S, texts, 'paste');
    closeSheet();
    afterIngest(state, added);
  },
  'cash-go': () => {
    const amount = numIn('#cash-amt');
    if (!(amount > 0)) return toast('Type the amount you spent.');
    const s = addManual(S, { amount, category: $('#cash-cat').value, note: $('#cash-note').value.trim(), date: todayStr() });
    closeSheet();
    commit(s, 'Added.');
  },
  tag: (el) => {
    const s = edit((s) => {
      const t = txnIn(s, el.dataset.id);
      t.category = el.dataset.cat;
      if (t.payee && t.bank !== 'Cash') s.payees[norm(t.payee)] = { ...(s.payees[norm(t.payee)] || {}), ...(s.payees[t.payee] || {}), category: el.dataset.cat };
    });
    const t = txnIn(s, el.dataset.id);
    const fun = el.dataset.cat === 'Petrol' ? line('petrol', {}, t.id) : FUN_CATS.includes(el.dataset.cat) && t.amount >= BIG_SPEND ? line('bigSpend', {}, t.id) : '';
    commit(s, fun || `${displayPayee(t.payee)} is ${el.dataset.cat} now. Next time it's automatic.`);
  },
  name: (el) => {
    const payee = el.dataset.payee;
    const name = document.querySelector(`[data-name-for="${CSS.escape(payee)}"]`).value.trim();
    if (!name) return toast('Type a name first.');
    commit(edit((s) => { s.payees[payee] = { ...(s.payees[payee] || {}), name }; }), `${payee} is ${name} from now on.`);
  },
  sug: (el) => {
    const s = edit((s) => {
      const t = txnIn(s, el.dataset.id);
      if (el.dataset.type === 'fixed') { t.kind = 'fixed'; t.fixedId = el.dataset.ref; }
      else { t.kind = 'debt'; t.iouId = el.dataset.ref; const i = s.ious.find((i) => i.id === el.dataset.ref); if (i) { i.settled = true; i.settledDate = t.date; } }
    });
    closeSheet();
    commit(s, el.dataset.type === 'debt' ? line('payback', {}, el.dataset.id) : 'Done. The real amount now counts instead of your guess.');
  },
  fixedpick: (el) => openFixedPick(el.dataset.id),
  lend: (el) => openPersonPick('lend', el.dataset.id),
  'lend-go': (el) => {
    const name = $('#pp-name').value.trim();
    if (!name) return toast('Who did you lend it to?');
    const s = edit((s) => {
      const t = txnIn(s, el.dataset.id);
      const p = findOrAddPerson(s, name);
      t.kind = 'lend';
      s.ious.push({ id: uid(), personId: p.id, dir: 'theyOwe', amount: t.amount, date: t.date, note: '', settled: false, txnId: t.id });
      if (isPhone(t.payee) && !s.payees[t.payee]?.name) s.payees[t.payee] = { ...(s.payees[t.payee] || {}), name };
    });
    closeSheet();
    commit(s, line('lend', {}, el.dataset.id));
  },
  repay: (el) => openPersonPick('repay', el.dataset.id),
  'repay-go': (el) => ACTIONS.sug({ dataset: { id: el.dataset.id, type: 'debt', ref: el.dataset.iou } }),
  repaid: (el) => openPersonPick('repaid', el.dataset.id),
  'repaid-go': (el) => {
    const s = edit((s) => {
      const t = txnIn(s, el.dataset.id);
      t.kind = 'repaid'; t.iouId = el.dataset.iou;
      const i = s.ious.find((i) => i.id === el.dataset.iou);
      if (i) { i.settled = true; i.settledDate = t.date; }
    });
    closeSheet();
    commit(s, line('repaid', {}, el.dataset.id));
  },
  keepin: (el) => commit(edit((s) => { txnIn(s, el.dataset.id).kind = 'income'; }), 'Added to your money for this month.'),
  ignore: (el) => commit(edit((s) => { txnIn(s, el.dataset.id).kind = 'ignore'; }), 'Ignored. It won\'t count anywhere.'),
  shock: (el) => openShockUse(el.dataset.id),
  'shock-go': (el) => {
    const amount = numIn('#sh-amt');
    const note = $('#sh-note').value.trim() || 'Surprise cost';
    if (!(amount > 0)) return toast('Type the amount.');
    const s = edit((s) => {
      if (el.dataset.id) { const t = txnIn(s, el.dataset.id); t.kind = 'shock'; }
      s.shock.balance -= amount;
      s.shock.log.push({ date: todayStr(), amount, note, txnId: el.dataset.id || null });
    });
    closeSheet();
    commit(s, s.shock.balance < 0 ? `Fund is short by ${rupee(-s.shock.balance)}. Top it up next payday.` : line('shock', {}, todayStr()));
  },
  'unread-x': (el) => commit(edit((s) => { s.unread = s.unread.filter((u) => u.id !== el.dataset.id); })),
  'kadam-add': (el) => {
    const name = $('#k-name').value.trim(), amount = numIn('#k-amt');
    if (!name || !(amount > 0)) return toast('Add a name and an amount.');
    const s = edit((s) => {
      const p = findOrAddPerson(s, name);
      s.ious.push({ id: uid(), personId: p.id, dir: el.dataset.dir, amount, date: todayStr(), note: $('#k-note').value.trim(), settled: false });
    });
    commit(s, el.dataset.dir === 'theyOwe' ? line('lend', {}, String(Date.now())) : 'Noted. It\'ll be set aside on payday.');
  },
  settle: (el) => commit(edit((s) => { const i = s.ious.find((i) => i.id === el.dataset.id); i.settled = true; i.settledDate = todayStr(); }), line('payback', {}, el.dataset.id)),
  split: (el) => openPaydaySheet(el.dataset.id),
  'plan-add': () => { draft.fixed.push({ id: uid(), name: 'New payment', amount: 0, kind: 'other' }); drawSplit(); },
  'plan-del': (el) => { draft.fixed.splice(+el.dataset.i, 1); drawSplit(); },
  'debt-del': (el) => { draft.debts.splice(+el.dataset.i, 1); drawSplit(); },
  'split-save': () => {
    const s = edit((s) => {
      const i = s.months.findIndex((m) => m.id === draft.id);
      const addShock = !s.months[i].shockAdded ? draft.shock : draft.shock - (s.months[i].shockAddedAmount || 0);
      s.months[i] = { ...draft, confirmed: true, shockAdded: true, shockAddedAmount: draft.shock };
      s.shock.balance += addShock;
      if (draft.kind !== 'balance') s.settings.defaults = { fixed: draft.fixed.map((f) => ({ ...f })), shock: draft.shock, savings: draft.savings };
    });
    closeSheet();
    tab = 'today';
    commit(s, 'Plan locked. Ini kanakku nokki chilavaakkaam.');
  },
  iob: () => {
    const v = numIn('#iob-amt');
    if (!Number.isFinite(v)) return toast('Type the balance IOB shows now.');
    commit(edit((s) => { s.settings.iobOpening = { amount: v, date: todayStr() }; }), 'IOB balance saved.');
  },
  'shock-add': () => {
    const v = numIn('#shock-add');
    if (!(v > 0)) return toast('Type an amount.');
    commit(edit((s) => { s.shock.balance += v; }), `Shock fund is now ${rupee(S.shock.balance + v)}.`);
  },
  settings: () => {
    const min = numIn('#set-min'), day = Math.round(numIn('#set-day'));
    if (!(min > 0) || !(day >= 1 && day <= 31)) return toast('Check the salary amount and payday (1–31).');
    commit(edit((s) => {
      s.settings.salaryMin = min; s.settings.paydayDay = day;
      s.settings.ownNames = $('#set-names').value.split(',').map((x) => x.trim()).filter(Boolean);
      const cats = $('#set-cats').value.split(',').map((x) => x.trim()).filter(Boolean);
      if (cats.length) s.settings.categories = cats;
    }), 'Settings saved.');
  },
  'export-json': () => download(new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' }), `Paisa-backup-${todayStr()}.json`),
  reset: () => {
    if (!confirm('Erase all Paisa data on this phone? Your Supabase backup (if any) stays.')) return;
    localStorage.removeItem('paisa.v1');
    location.reload();
  },
  signin: async () => {
    const email = $('#em').value.trim(), pw = $('#pw').value;
    if (!email || !pw) return toast('Type your email and password.');
    try { await signIn(email, pw); toast('Signed in.'); await doSync(); renderCloud(); }
    catch (e) { toast('Sign-in failed: ' + e.message); }
  },
  signup: async () => {
    const email = $('#em').value.trim(), pw = $('#pw').value;
    if (!email || pw.length < 8) return toast('Type your email and a password of 8+ characters.');
    try { await signUp(email, pw); toast('Account created and signed in.'); await doSync(); renderCloud(); }
    catch (e) { toast(e.message); }
  },
  sync: async () => { await doSync(true); renderCloud(); },
  signout: async () => { await signOut(); renderCloud(); },
  excel: (el) => exportExcel(S.months.find((m) => m.id === el.dataset.id)),
  'entries-all': () => { showAllEntries = true; render(); },
  entry: (el) => openEntry(el.dataset.id),
  'entry-save': (el) => {
    const t = S.txns.find((x) => x.id === el.dataset.id);
    const amount = numIn('#en-amt');
    if (!(amount > 0)) return toast('Type an amount above zero.');
    const changes = { amount };
    if ($('#en-date')) changes.date = $('#en-date').value || t.date;
    if ($('#en-cat') && $('#en-cat').value !== $('#en-cat').dataset.was) changes.category = $('#en-cat').value;
    closeSheet();
    commit(editTxn(S, t.id, changes), 'Fixed.');
  },
  'entry-del': (el) => {
    if (el.dataset.sure !== 'yes') { el.dataset.sure = 'yes'; el.textContent = 'Tap again to delete'; return; }
    closeSheet();
    commit(deleteTxn(S, el.dataset.id), 'Deleted. Today\'s number has been updated.');
  },
};

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function loadScript(src) {
  return new Promise((ok, fail) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = fail; document.head.appendChild(s); });
}

async function exportExcel(month) {
  try {
    if (!window.XLSX) await loadScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
  } catch { return toast('Excel export needs internet the first time.'); }
  const X = window.XLSX;
  const rv = monthReview(S, month);
  const living = month.salary - reserved(S, month);
  const plan = [['Item', 'Guess', 'Paid'], [month.kind === 'balance' ? 'Balance on ' + month.start : 'Salary', month.salary, month.salary],
    ...rv.fixedActual.map((f) => [f.name, f.planned, f.actual]),
    ...month.debts.map((d) => ['Debt: ' + d.name, d.amount, '']),
    ['Shock fund', month.shock, ''], ['Savings', month.savings, ''], ['To live on', living, '']];
  const txns = [['Date', 'Time', 'Bank', 'In/Out', 'Payee', 'Amount', 'Type', 'Category'],
    ...rv.txns.map((t) => { const k = rv.kinds.get(t.id); return [t.date, t.time || '', t.bank, t.dir === 'debit' ? 'Out' : 'In', displayPayee(t.payee), t.amount, k.kind, k.category || '']; })];
  const cats = [['Category', 'Spent'], ...Object.entries(rv.byCat)];
  const kadam = [['Person', 'Direction', 'Amount', 'Date', 'Note', 'Settled'],
    ...S.ious.map((i) => [S.people.find((p) => p.id === i.personId)?.name, i.dir === 'iOwe' ? 'I owe' : 'They owe', i.amount, i.date, i.note || '', i.settled ? 'Yes' : 'No'])];
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(plan), 'Plan');
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(txns), 'Transactions');
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(cats), 'Categories');
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(kadam), 'Kadam');
  const label = new Date(month.start + 'T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }).replace(' ', '-');
  X.writeFile(wb, `Paisa-${label}.xlsx`);
}

async function doSync(loud) {
  const r = await sync(S);
  if (r.error && loud) toast('Sync failed: ' + r.error);
  if (r.state !== S) {
    if (r.added) return afterIngest(r.state, r.added);
    S = r.state;
    render();
  } else if (loud) toast('Up to date.');
}

// ================= EVENTS =================
document.addEventListener('click', (e) => {
  const tabBtn = e.target.closest('#tabs button');
  if (tabBtn) { tab = tabBtn.dataset.tab; monthIdx = null; render(); if (tab === 'more') renderCloud(); window.scrollTo(0, 0); return; }
  const go = e.target.closest('[data-go]');
  if (go) { tab = go.dataset.go; render(); if (tab === 'more') renderCloud(); window.scrollTo(0, 0); return; }
  const a = e.target.closest('[data-act]');
  if (a && ACTIONS[a.dataset.act]) { e.preventDefault(); ACTIONS[a.dataset.act](a); }
});
$('#sheet-backdrop').addEventListener('click', closeSheet);

document.addEventListener('input', (e) => {
  if (e.target.id === 'afford') {
    const v = parseFloat(e.target.value.replace(/[₹,\s]/g, ''));
    const out = $('#afford-out');
    const m = monthSummary(S, todayStr());
    if (!m || !(v > 0)) { out.textContent = ''; return; }
    const r = canAfford(m, v);
    out.innerHTML = r.ok
      ? `After this, each day after today gets <b class="${r.newTomorrow < m.dailyPlan * 0.6 ? 'bad' : ''}">${rupee(r.newTomorrow)}</b> instead of ${rupee(r.tomorrow)}.`
      : `<b class="bad">No.</b> That's more than the ${rupee(m.remaining)} left until payday.`;
  }
  const p = e.target.dataset?.plan;
  if (p && draft) {
    const { i, k } = e.target.dataset;
    const val = k === 'name' || k === 'kind' ? e.target.value : (parseFloat(e.target.value) || 0);
    if (p === 'root') draft[k] = val; else draft[p][+i][k] = val;
    updateLive();
  }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'month-pick') { monthIdx = +e.target.value; render(); }
  if (e.target.dataset?.plan && e.target.dataset.k === 'kind') { draft.fixed[+e.target.dataset.i].kind = e.target.value; }
  if (e.target.id === 'import-json') {
    const f = e.target.files[0];
    if (!f) return;
    f.text().then((txt) => {
      try { const data = JSON.parse(txt); if (!data.txns || !data.settings) throw new Error(); commit(data, 'Backup restored.'); }
      catch { toast('That file isn\'t a Paisa backup.'); }
    });
  }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') doSync(false); });

// ================= START =================
(async function start() {
  const minShow = new Promise((r) => setTimeout(r, 1100)); // let the coin drop once
  render();
  await Promise.all([minShow, doSync(false).catch(() => {})]);
  $('#app').hidden = false;
  $('#tabs').hidden = false;
  $('#loader').classList.add('gone');
  setTimeout(() => $('#loader').remove(), 400);
  const open = S.months.find((m) => !m.confirmed);
  if (open) openPaydaySheet(open.id);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
})();
