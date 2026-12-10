// Paisa — bank SMS readers.
// Each reader turns one bank's SMS format into a plain transaction object.
// Add a new bank by adding one entry to READERS.

const MONTHS = { JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06',
  JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12' };

const num = (s) => Number(String(s).replace(/,/g, '').replace(/\.$/, ''));
const clean = (s) => String(s).replace(/\s+/g, ' ').trim();
const ddMonYY = (d, mon, y) => `${y.length === 2 ? '20' + y : y}-${MONTHS[mon.toUpperCase()]}-${d}`;

const READERS = [
  {
    // From the iPhone quick-add button: PAISA|amount|category, optionally |note and |2026-12-10 10:45:12.
    // With no date in the line, the time it reached Supabase is used (passed in as `when`).
    // Spaces around the | are allowed (easy to slip in when typing on the phone).
    re: /^\s*PAISA\s*\|\s*([\d,]+(?:\.\d+)?)\s*\|\s*([^|]+?)\s*(?:\|\s*(?:([^|]*?)\s*\|\s*)?(?:(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2})?))?\s*)?$/i,
    read: (m, when) => {
      const date = m[4] || when.date, time = m[5] ? m[5].slice(0, 5) : when.time || null;
      return { bank: 'Quick', dir: 'debit', amount: num(m[1]), payee: clean(m[3] || '') || clean(m[2]),
        date, time, ref: m[4] ? `${m[4]} ${m[5]}` : when.ref || null, balance: null, method: 'QUICK', category: clean(m[2]) };
    },
  },
  {
    // Your a/c XXXXX97 debited for payee REAL TASTY for Rs. 170.00 on 2026-12-03, ref 106493650xxx.
    re: /debited for payee (.+?) for Rs\.?\s*([\d,]+(?:\.\d+)?) on (\d{4}-\d{2}-\d{2}),?\s*ref\s*(\w+).*IOB/is,
    read: (m) => ({ bank: 'IOB', dir: 'debit', amount: num(m[2]), payee: clean(m[1]), date: m[3],
      time: null, ref: m[4], balance: null, method: 'UPI' }),
  },
  {
    // Your a/c no. XXXXX97 is credited by Rs.20000.00 on 2026-12-01 21:21:01.792 from MOHAMMED R-79..@ybl(UPI Ref no 8070xxx77406)- IOB
    re: /credited by Rs\.?\s*([\d,]+(?:\.\d+)?) on (\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})[\d:.]*\s+from\s+(.+?)\s*\(UPI Ref no\s*(\w+)\).*IOB/is,
    read: (m) => ({ bank: 'IOB', dir: 'credit', amount: num(m[1]), payee: clean(m[4].replace(/-[^-]*@\w+$/, '')),
      date: m[2], time: m[3], ref: m[5], balance: null, method: 'UPI' }),
  },
  {
    // Debited Rs 20000.00 from a/c X2034 on 01Dec26 21:21 via UPI to MOHAMMED  RA. Ref 807014277406.Bal Rs 9786.32. ... -Federal Bank
    re: /Debited Rs\.?\s*([\d,]+(?:\.\d+)?) from a\/c\s*\S+ on (\d{2})([A-Za-z]{3})(\d{2,4}) (\d{2}:\d{2}) via (\w+) to (.+?)\.\s*Ref\s*(\w+)\.?\s*Bal Rs\.?\s*([\d,]+(?:\.\d{1,2})?).*Federal/is,
    read: (m) => ({ bank: 'Federal', dir: 'debit', amount: num(m[1]), payee: clean(m[7]), date: ddMonYY(m[2], m[3], m[4]),
      time: m[5], ref: m[8], balance: num(m[9]), method: m[6].toUpperCase() }),
  },
  {
    // Rs 29784 credited to your A/c XX2034 via NEFT on 01DEC2026 21:10:18 Bal:Rs 29786.32 -Federal Bank
    re: /Rs\.?\s*([\d,]+(?:\.\d+)?) credited to your A\/c\s*\S+ via (\w+) on (\d{2})([A-Za-z]{3})(\d{2,4}) (\d{2}:\d{2})[\d:]*\s*Bal:?\s*Rs\.?\s*([\d,]+(?:\.\d{1,2})?).*Federal/is,
    read: (m) => ({ bank: 'Federal', dir: 'credit', amount: num(m[1]), payee: null, date: ddMonYY(m[3], m[4], m[5]),
      time: m[6], ref: null, balance: num(m[7]), method: m[2].toUpperCase() }),
  },
];

/** Returns a transaction object, or null if no reader understands the text. Never throws.
 *  `when` ({date, time, ref}) dates a quick-add line that has no date of its own. */
export function parseSms(text, when = {}) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const t0 = text.trim();
  for (const r of READERS) {
    const m = t0.match(r.re);
    if (m) {
      const t = r.read(m, when);
      if (Number.isFinite(t.amount) && t.amount > 0 && t.date) return t;
    }
  }
  return null;
}

/** Split a pasted block into separate messages: one message per line. */
export function splitMessages(block) {
  if (typeof block !== 'string') return [];
  return block.split(/\n+/).map((s) => s.trim()).filter(Boolean);
}
