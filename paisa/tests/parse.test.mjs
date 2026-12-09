import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSms, splitMessages } from '../parse.js';

const S = {
  iobDebit1: 'Your a/c XXXXX97 debited for payee REAL TASTY for Rs. 170.00 on 2026-12-03, ref 106493650xxx.If not you, report to your bank immediately-IOB.',
  iobDebit2: 'Your a/c XXXXX97 debited for payee SOCIAL KIT for Rs. 69.00 on 2026-12-02, ref 63365476xxx3.If not you, report to your bank immediately-IOB.',
  iobDebit3: 'Your a/c XXXXX97 debited for payee 7012146193 for Rs. 100.00 on 2026-12-01, ref 67xxx8099052.If not you, report to your bank immediately-IOB.',
  iobCredit: 'Your a/c no. XXXXX97 is credited by Rs.20000.00 on 2026-12-01 21:21:01.792  from MOHAMMED R-7902631156@ybl(UPI Ref no 8070xxx77406)- IOB',
  fedCredit: 'Rs 29784 credited to your A/c XX2034 via NEFT on 01DEC2026 21:10:18 Bal:Rs 29786.32 -Federal Bank',
  fedDebit1: 'Debited Rs 20000.00 from a/c X2034 on 01Dec26 21:21 via UPI to MOHAMMED  RA. Ref 807014277406.Bal Rs 9786.32. Not you?Call 18004251199 -Federal Bank',
  fedDebit2: 'Debited Rs 460.00 from a/c X2034 on 19Nov26 12:45 via UPI to MOHAMMED  RA. Ref 253354157693.Bal Rs 2.32. Not you?Call 18004251199 -Federal Bank',
};

test('IOB debit: merchant payee', () => {
  assert.deepEqual(parseSms(S.iobDebit1), {
    bank: 'IOB', dir: 'debit', amount: 170, payee: 'REAL TASTY', date: '2026-12-03',
    time: null, ref: '106493650xxx', balance: null, method: 'UPI',
  });
});

test('IOB debit: other merchants and phone-number payee', () => {
  const a = parseSms(S.iobDebit2);
  assert.equal(a.amount, 69); assert.equal(a.payee, 'SOCIAL KIT'); assert.equal(a.date, '2026-12-02');
  const b = parseSms(S.iobDebit3);
  assert.equal(b.amount, 100); assert.equal(b.payee, '7012146193'); assert.equal(b.ref, '67xxx8099052');
});

test('IOB credit: from own UPI id', () => {
  assert.deepEqual(parseSms(S.iobCredit), {
    bank: 'IOB', dir: 'credit', amount: 20000, payee: 'MOHAMMED R', date: '2026-12-01',
    time: '21:21', ref: '8070xxx77406', balance: null, method: 'UPI',
  });
});

test('Federal credit: salary by NEFT with balance', () => {
  assert.deepEqual(parseSms(S.fedCredit), {
    bank: 'Federal', dir: 'credit', amount: 29784, payee: null, date: '2026-12-01',
    time: '21:10', ref: null, balance: 29786.32, method: 'NEFT',
  });
});

test('Federal debit: UPI to self with balance', () => {
  assert.deepEqual(parseSms(S.fedDebit1), {
    bank: 'Federal', dir: 'debit', amount: 20000, payee: 'MOHAMMED RA', date: '2026-12-01',
    time: '21:21', ref: '807014277406', balance: 9786.32, method: 'UPI',
  });
  const b = parseSms(S.fedDebit2);
  assert.equal(b.amount, 460); assert.equal(b.date, '2026-11-19'); assert.equal(b.balance, 2.32);
});

test('unknown text returns null, never throws', () => {
  assert.equal(parseSms('Your OTP is 123456'), null);
  assert.equal(parseSms(''), null);
  assert.equal(parseSms(undefined), null);
});

test('amounts with commas', () => {
  const t = 'Your a/c XXXXX97 debited for payee BIKE SHOP for Rs. 5,000.00 on 2026-11-10, ref 1234.If not you, report to your bank immediately-IOB.';
  assert.equal(parseSms(t).amount, 5000);
});

test('pasting several messages at once', () => {
  const block = Object.values(S).join('\n\n') + '\nrandom line';
  const msgs = splitMessages(block);
  assert.equal(msgs.length, 8);
  assert.equal(msgs.map(parseSms).filter(Boolean).length, 7);
});

export { S as SAMPLES };
