# Paisa Implementation Plan

> Executed natively in one session (Ryan asked to build straight away). Steps use checkboxes.

**Goal:** A home-screen web app that turns Federal/IOB bank SMS into a daily "safe to spend" number that lasts until payday.

**Architecture:** Static site (GitHub Pages), plain ES modules, no build step. Pure logic lives in `parse.js` (SMS → transaction) and `engine.js` (money maths), both tested with `node --test`. `store.js` keeps state in localStorage and, when configured, syncs one JSON blob plus an insert-only `sms_inbox` table in Supabase. `app.js` renders the UI.

**Tech Stack:** HTML/CSS/JS modules, Supabase (supabase-js v2 from jsDelivr, loaded only when configured), SheetJS for the Excel export, service worker for offline use.

**Spec:** `Paisa-design.md`

## Global Constraints
- iPhone home-screen web app. Sign-in uses a **6-digit email code**, not a magic link, because a link opens Safari, which doesn't share storage with the home-screen app.
- Colours: Placid Blue 60% main, Vintage Mint 30% second, Punk Pink `#FF2D87` 10% accents only.
- No humour on rent, money for home, or medical/shock costs.
- Transfer window 15 min; fixed-cost match ±10%; salary threshold ₹20,000 (editable).
- All amounts editable; nothing about Ryan's money hard-coded outside default settings.

## Review Focus
1. The same SMS imported twice (shortcut + paste) → must not double count. Dedupe on bank+amount+ref+date.
2. An SMS from an unknown bank or format → kept as "unread" with raw text, never dropped or crashed.
3. A transfer whose other half never arrives (one SMS missed) → Federal debit to own name still counts as a transfer, not a spend.
4. Running the app before any salary has arrived → home shows setup state, no divide-by-zero.
5. Last day before payday (days left = 1) and the payday itself → daily maths stays finite and correct.

## Files
- `index.html`, `styles.css`, `app.js` — UI
- `parse.js` — SMS readers
- `engine.js` — classification, daily number, runway, suggestions, warnings
- `lines.js` — Manglish lines (Ryan can edit)
- `store.js`, `config.js` — local state + Supabase sync
- `sw.js`, `manifest.webmanifest`, `icons/` — install + offline
- `supabase/schema.sql`, `SETUP.md` — backend + Shortcut guide
- `tests/parse.test.mjs`, `tests/engine.test.mjs`

## Tasks
- [ ] **1. Readers.** `parseSms(text, receivedAt?) -> {bank, dir, amount, payee, date, time, ref, balance, method} | null`. Test against all 7 real samples: exact amounts, payees, refs, Federal balances; unknown text → null.
- [ ] **2. Engine.** `classify(txns, settings)` marks salary / transfer pairs / own-name transfers; `refsMatch(a,b)` allows masked `x`; `monthSummary(state, today)` returns living, spent, safeToday, daysLeft, runway; `fixedSuggestion`, `topupWarnings`, `canAfford`. Tests: December living = ₹6,109; ₹20,000 pair matched; review-focus cases 1, 3, 4, 5.
- [ ] **3. Store + Supabase.** localStorage state, inbox import with dedupe, blob sync (last-write-wins by `updated_at`), schema with RLS (insert-only anon with secret; owner email reads). Setup guide incl. Shortcut steps.
- [ ] **4. UI.** Home (day strip, safe today, runway, can-I-afford, paste, cash add), Inbox (tag, payee memory, phone names, "Is this rent?", lend/payback/shock), Payday split, Kadam, Month review + Excel, Settings. Preloader: clay kudukka (money pot) with a coin dropping in.
- [ ] **5. Verify.** Tests pass; load in headless browser with sample SMS pasted; screenshot home and check numbers by hand.
