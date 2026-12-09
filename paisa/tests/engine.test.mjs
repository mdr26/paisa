import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLES as S } from './parse.test.mjs';
import {
  emptyState, ingest, classify, refsMatch, startMonth, monthSummary, canAfford,
  fixedSuggestion, topupWarnings, nextPayday, addDays,
} from '../engine.js';

// December 2026 exactly as Ryan described it.
function december(extraSms = []) {
  let s = emptyState();
  s.settings.defaults.fixed = [
    { id: 'rent', name: 'Rent', amount: 6800, kind: 'rent' },
    { id: 'home', name: 'Home', amount: 9000, kind: 'home' },
    { id: 'petrol', name: 'Petrol', amount: 1875, kind: 'petrol' },
  ];
  s.settings.defaults.shock = 0;
  s.people.push({ id: 'p1', name: 'Friend' });
  s.ious.push({ id: 'i1', personId: 'p1', dir: 'iOwe', amount: 6000, date: '2026-11-20', note: 'card', settled: false });
  ({ state: s } = ingest(s, [S.fedCredit, S.fedDebit1, S.iobCredit, S.iobDebit3, S.iobDebit2, S.iobDebit1, ...extraSms], 'paste'));
  const salary = s.txns.find((t) => classify(s).get(t.id).kind === 'salary');
  s = startMonth(s, salary.id);
  return s;
}

test('refs match with masked digits', () => {
  assert.ok(refsMatch('807014277406', '8070xxx77406'));
  assert.ok(!refsMatch('807014277406', '8071xxx77406'));
  assert.ok(refsMatch(null, '8070xxx77406')); // unknown ref doesn't block a match
});

test('December: ₹6,109 left to live on', () => {
  const s = december();
  const m = monthSummary(s, '2026-12-03');
  assert.equal(m.living, 6109);
  assert.equal(m.month.moveToIob, 20000); // first Federal → IOB move after salary
});

test('₹20,000 Federal → IOB is one transfer pair, not spending', () => {
  const s = december();
  const k = classify(s);
  const fed = s.txns.find((t) => t.bank === 'Federal' && t.dir === 'debit');
  const iob = s.txns.find((t) => t.bank === 'IOB' && t.dir === 'credit');
  assert.equal(k.get(fed.id).kind, 'transfer');
  assert.equal(k.get(iob.id).kind, 'transfer');
  assert.equal(k.get(fed.id).pairId, iob.id);
});

test('salary is spotted from a Federal NEFT credit above the threshold', () => {
  const s = december();
  assert.equal(s.months[0].start, '2026-12-01');
  assert.equal(s.months[0].salary, 29784);
});

test('daily number on 3 Dec', () => {
  const m = monthSummary(december(), '2026-12-03');
  assert.equal(m.daysLeft, 29);                 // 3 Dec .. 31 Dec
  assert.equal(m.spentBefore, 169);             // 100 + 69
  assert.equal(m.spentToday, 170);
  assert.equal(Math.round(m.safeToday * 100) / 100, Math.round(((6109 - 169) / 29 - 170) * 100) / 100);
  assert.equal(m.remaining, 6109 - 339);
});

test('runway: at this pace money lasts past payday', () => {
  const m = monthSummary(december(), '2026-12-03');
  assert.equal(m.runway.avg, 113);              // 339 over 3 days
  assert.equal(m.runway.short, false);
});

test('runway: overspending shows the run-out date and days short', () => {
  const big = 'Your a/c XXXXX97 debited for payee MALL for Rs. 4000.00 on 2026-12-03, ref 9.If not you, report to your bank immediately-IOB.';
  const m = monthSummary(december([big]), '2026-12-03');
  // remaining 6109-4339 = 1770, avg 4339/3 = 1446.33 -> lasts 1 more day
  assert.equal(m.runway.short, true);
  assert.equal(m.runway.runOut, '2026-12-04');
});

test('same SMS twice (shortcut + paste) is counted once', () => {
  let s = december();
  const before = s.txns.length;
  const r = ingest(s, [S.iobDebit1], 'shortcut');
  assert.equal(r.state.txns.length, before);
  assert.equal(r.added, 0);
});

test('unknown messages are kept as unread, not dropped', () => {
  const r = ingest(emptyState(), ['Some new bank format Rs 50'], 'paste');
  assert.equal(r.state.unread.length, 1);
  assert.equal(r.state.unread[0].raw, 'Some new bank format Rs 50');
});

test('Federal debit to own name with no IOB half still counts as a transfer', () => {
  const { state } = ingest(emptyState(), [S.fedDebit2], 'paste');
  assert.equal(classify(state).get(state.txns[0].id).kind, 'transfer');
});

test('before any salary there is no month, and no crash', () => {
  assert.equal(monthSummary(emptyState(), '2026-12-03'), null);
});

test('last day before payday and payday itself stay finite', () => {
  const s = december();
  const last = monthSummary(s, '2026-12-31');
  assert.equal(last.daysLeft, 1);
  assert.ok(Number.isFinite(last.safeToday));
  const first = monthSummary(s, '2026-12-01');
  assert.equal(first.daysLeft, 31);
  assert.equal(first.spentBefore, 0);
});

test('payday rolls into the next month', () => {
  assert.equal(nextPayday('2026-12-01', 1), '2027-01-01');
  assert.equal(nextPayday('2027-01-31', 31), '2027-02-28');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('petrol comes out of its own pot until it runs over', () => {
  let s = december();
  const pump = (amt, d) => `Your a/c XXXXX97 debited for payee HP PUMP for Rs. ${amt}.00 on ${d}, ref ${amt}${d.slice(-2)}.If not you, report to your bank immediately-IOB.`;
  ({ state: s } = ingest(s, [pump(250, '2026-12-02')], 'paste'));
  s.payees['HP PUMP'] = { category: 'Petrol' };
  assert.equal(monthSummary(s, '2026-12-03').spentBefore, 169);       // petrol not counted
  ({ state: s } = ingest(s, [pump(1700, '2026-12-03')], 'paste'));
  assert.equal(monthSummary(s, '2026-12-03').spentToday, 170 + 75);   // 1950 - 1875 over
});

test('"Is this rent?" suggestion within ±10%', () => {
  const s = december();
  const month = s.months[0];
  const t = (amount) => ({ id: 'x', bank: 'IOB', dir: 'debit', amount, payee: 'OWNER', date: '2026-12-05' });
  assert.equal(fixedSuggestion(s, month, t(6800)).name, 'Rent');
  assert.equal(fixedSuggestion(s, month, t(7400)).name, 'Rent');
  assert.equal(fixedSuggestion(s, month, t(5000)), null);
  assert.equal(fixedSuggestion(s, month, t(6000)).name, 'Friend');   // the debt
});

test('top-up beyond the payday plan is flagged as borrowed from later', () => {
  const extra = 'Debited Rs 460.00 from a/c X2034 on 19Dec26 12:45 via UPI to MOHAMMED  RA. Ref 253354157693.Bal Rs 2.32. Not you?Call 18004251199 -Federal Bank';
  const s = december([extra]);
  const w = topupWarnings(s, s.months[0]);
  assert.equal(w.length, 1);
  assert.equal(w[0].excess, 460);
  assert.deepEqual(w[0].unpaid, ['Rent', 'Home', 'Friend']);
});

test('can I afford this?', () => {
  const m = monthSummary(december(), '2026-12-03');
  const a = canAfford(m, 500);
  assert.ok(a.newTomorrow < a.tomorrow);
  assert.equal(canAfford(m, 999999).ok, false);
});
