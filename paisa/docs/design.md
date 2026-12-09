# Paisa: salary app design

*3 Dec 2026, for Ryan. Status: waiting for your approval.*

## Why this exists

The salary runs out by the middle of the month. There are two causes, and they happen together:

1. **Big payments early in the month.** Rent, money for home, and a debt to a friend all go out in the first week.
2. **Small daily spends that nobody counts.** UPI payments of ₹69 or ₹170 add up without anyone noticing. When IOB runs low, money gets moved from Federal, which empties the pot meant for fixed costs (Federal was at ₹2.32 on 19 Nov).

On top of that, one surprise bill (a ₹5,000 bike repair in November) had nothing set aside for it and wrecked the whole plan.

**What success looks like:** each morning you see one honest number, what you can spend today, and the salary lasts until the next payday. Surprises come out of a fund that was set aside for them, not out of food money.

## Goals

- On payday, split the salary into what's already spoken for and what's left to live on.
- Show a **"safe to spend today"** number, recalculated after every spend.
- Show the **runway**: at your current pace, the date the money runs out. Compare it with the next payday.
- Capture every bank debit and credit **automatically** from SMS on the iPhone, with no typing.
- Tell apart real spending and **moving your own money** between Federal and IOB.
- Track money you **owe** friends and money friends **owe you**.
- Keep a **shock fund** for bike, phone and medical surprises.
- Flag a Federal → IOB top-up beyond the plan as **"borrowing from later in the month"**.

## Not doing (v1)

- Android version, bank-account linking, investments, credit score.
- Use by anyone else. This is a single-user app.
- Spending caps per category. The daily number is the only limit. One budget is easier to follow than ten.
- Push notifications. They're possible on iPhone, but they need extra server work. Possible for v2.

## What would make it a failure, even if it works

- Numbers you can't trust. If a transfer gets counted twice, or a spend gets missed, you'll stop opening the app.
- Needing daily effort beyond a few seconds of tagging.
- Looking like Punchd, Saya or Ascend.

## Your money, as the app sees it

| | Monthly |
|---|---|
| Salary (Federal, NEFT, around the 1st) | ₹29,784 |
| Rent | ₹6,800 |
| Money for home | ₹9,000 (December; you can change it each month) |
| Petrol | about ₹62/day, so about ₹1,875 |
| Owed to friend (card) | ₹6,000 (December only) |
| **Left to live on in December** | **₹6,109, about ₹200/day** |

The shock fund and savings come out of "left to live on". You choose the amounts on payday, and the app shows how each choice changes the daily number before you confirm. Every amount above can be edited in Settings. None of it is hard-coded.

## How it works

### 1. Capture (iPhone → Supabase)

- An iPhone **Shortcuts automation** triggers on messages from your banks that contain "debited" or "credited", and runs without asking you.
- The shortcut sends the raw SMS text and the time to a Supabase table, `sms_inbox`, with one web request.
- Security: the shortcut can only **add** rows. Reading anything requires you to be signed in to the app. A leaked shortcut can't read your data.
- **Fallback:** a "Paste SMS" box in the app. You can paste one or many messages, and they go through the same reader.
- I'll write the step-by-step setup for the Shortcut. **Open risk:** we haven't confirmed yet that the automation fires on SMS sorted into iOS's "Transactions" filter. This is the first thing to test once the app is built. Paste is the fallback.

### 2. Reading the SMS

The app reads new inbox rows each time it opens. Every row becomes one of: **spend**, **income**, **transfer between your accounts**, or **unreadable** (it shows the raw text so you can fix it by hand).

The readers are built from your real messages:

| Bank | Type | Example | Reads |
|---|---|---|---|
| IOB | Debit | `debited for payee REAL TASTY for Rs. 170.00 on 2026-12-03, ref 106493650xxx` | amount, payee, date, ref |
| IOB | Credit | `credited by Rs.20000.00 on 2026-12-01 21:21:01.792 from MOHAMMED R-...@ybl(UPI Ref no 8070xxx77406)` | amount, from, date, ref |
| Federal | Debit | `Debited Rs 20000.00 from a/c X2034 on 01Dec26 21:21 via UPI to MOHAMMED  RA. Ref 807014277406.Bal Rs 9786.32` | amount, to, date, ref, **balance** |
| Federal | Credit | `Rs 29784 credited to your A/c XX2034 via NEFT on 01DEC2026 21:10:18 Bal:Rs 29786.32` | amount, method, date, **balance** |

**Spotting transfers:** a Federal debit and an IOB credit with the same amount, within a few minutes of each other, and the ref numbers match where both are visible (807014277406 against 8070xxx77406). A payee name matching "MOHAMMED R" also counts as a sign. Matched pairs are shown as one "moved" entry, and neither counts as spending.

**Spotting payday:** a NEFT credit into Federal above ₹20,000 (you can change this) starts a new month and opens the payday split.

**Balances:** Federal's balance comes straight from its SMS. IOB's is worked out from what the app has seen, starting from a balance you enter once, and you can correct it any time.

### 3. Tagging

- New spends land in an **inbox** to tag. One tap picks a category (Food, Petrol, Travel, Shopping, Recharge, People, Other, and you can add your own).
- **The app learns payees.** Tag "REAL TASTY" as Food once, and every future Real Tasty payment gets tagged automatically.
- **Phone-number payees** (like 7012146193) ask "who is this?" once. The name you give sticks.
- **Cash spends:** a quick manual add (amount + category).

### 4. Payday split

When the salary arrives, the app walks you through one screen:

1. Fixed costs (rent, home, petrol), pre-filled from last month and editable.
2. Debts to clear (from the owe list).
3. Shock fund top-up.
4. Savings (optional).
5. **What's left → your daily number** for the month, shown live as you change things above.

**Fixed costs vs daily spends (my call):** a "month" runs from payday to payday. When a debit is close to an unpaid fixed cost (for example ₹6,800 around rent time), the app asks once, "Is this rent?". If you say yes, it ticks rent off the plan instead of eating into daily money. Petrol-tagged spends come out of the petrol amount set aside, and only go into the daily number if petrol runs over.

### 5. Daily number and runway

- **Safe today** = (what's left to live on − spent so far this month) ÷ days until next payday. Spend less today and tomorrow's number goes up.
- **Runway**: average daily spend over the last 7 days, projected forward. "At this pace, money runs out on 22 Dec, 9 days before salary." This is the warning that comes early enough to act on.
- **"Can I afford this?"**: type an amount and see what it does to the daily number before you pay.

### 6. Owe / owed

- People list: who owes you, and whom you owe, with a history.
- Unpaid debts appear in the payday split.
- Marking a UPI payment as "paying back X" or "X paid me back" updates the list.

### 7. Shock fund

- Topped up on payday. When a surprise happens (bike, phone, medical), you take the cost from the fund, not from daily money.
- It shows what's in the fund and what it has covered so far.

### 8. Top-up warning

A Federal → IOB transfer that wasn't part of the payday plan is labelled **"borrowed from later"**. The app shows which fixed cost it is now eating into.

### 9. Month review

- At month end: planned vs actual for each category, the biggest payees, the days you went over, and how the shock fund was used.
- **Export to Excel** for the month (your Punchd pattern).

## How it's built

- **Web app installed on the iPhone home screen**, a single-page app hosted on GitHub Pages (your usual setup).
- **Supabase**: sign-in (email), the database, and the shortcut endpoint. The app keeps a local copy so it opens instantly and works offline, and syncs when it's back online.
- **Readers** (SMS parsers) are plain functions with tests against your real sample messages. Adding a bank later means adding one more reader.

## Look and feel

- **Name:** *Paisa* (your pick).
- **Colours (your pick, from the reference you sent):** 60 / 30 / 10.
  - **Placid Blue**, the main colour: backgrounds, the day strip, headers.
  - **Vintage Mint**, the second colour: cards, panels, text on blue.
  - **Punk Pink `#FF2D87`**, used only for accents: the daily number, buttons, warnings. Pink stays rare so it always means "look here".
  - I'll pick exact blue and mint codes from the image during the design pass. None of this is shared with Punchd's xanthous/burgundy.
- **Visual idea (my call):** the home screen is a horizontal strip of the days from today to payday. Each day is coloured by whether you're on track, with a pink marker showing where the money runs out at your current pace.
- **Loading screen:** its own, unlike any of your other apps. I'll show you options in the design pass.

### Naadan vibe: Malayalam + humour

The app talks like a friend from home who is a little too honest about your spending. It's mostly Manglish (Malayalam in English letters, the way people actually text), with a few Malayalam-script headings for character.

**Malayalam-script touches (headings):**
- Home: **ഇന്നത്തെ പൈസ** (today's money), above the daily number.
- Payday screen: **ശമ്പളം വന്നു!** (salary's here!)
- Owe list: **കടം** (debts).

**Example lines (Manglish), by situation:**

| When | Line |
|---|---|
| Payday | "Salary vannu! Ini ethra naal pidichu nilkkum ennu nokkaam." |
| Under budget today | "Kollaam mone! Naale ₹40 extra." |
| Over budget today | "Innathe quota theernnu. Ini naale kaanaam." |
| Big spend on shopping / outings | "Ithu sherikkum venamaayirunno? 🤔" |
| Same food place 3rd time this week | "Real Tasty kkarku ninte per vare ipo ariyam." (your wording) |
| Lending money | "Kadam kodukkunnathu nallathaa… thirichu kittiyaal." |
| Friend hasn't paid back in 2+ weeks | "Avan ithuvare thannittilla. Oru 'hi' ayakkaam?" |
| Paying back a friend | "Kadam theerthu. Manassamadhaanam. 😌" |
| Federal → IOB top-up | "Ithu adutha aazhchathe chorinte paisa aanu, ketto." |
| Runway short of payday | "Masam theeraan 12 divasam, paisa 4 divasathekku. Plan B?" |
| Petrol spend | "Vandikku vishannu." |
| Shock fund used | "Ithinaanu shock fund. Tension venda." |
| Month ended on track | "Ee maasam jayichu! 🏆" |

**Rules for the humour:**
- Jokes go on everyday moments: food, shopping, lending, top-ups. **Never** on medical costs, money sent home, or rent. Those get plain, kind wording.
- A few lines rotate for each situation so it doesn't get stale. I'll write 3–5 per row above, and you can edit or add your own in a simple list file.
- Numbers and buttons stay plain and clear. The humour goes around the numbers, never in place of them.
- I'm reasonably confident in the Malayalam, but you're the native speaker. Please correct any line that sounds off or isn't how people at home would actually say it.

## Order of building

1. Readers + tests against your 7 sample messages → **check:** every sample reads correctly, and the ₹20,000 pair is matched as a transfer.
2. Supabase tables, security rules and the Shortcut setup guide → **check:** a test SMS from the shortcut lands in the inbox, and can't be read without signing in.
3. Payday split + daily number + runway → **check:** December's figures give ₹6,109 to live on, and the daily number adds up by hand.
4. Inbox, tagging and payee memory.
5. Owe list, shock fund, top-up warning.
6. Month review + Excel export.
7. Design pass + loading screen.

## Left for me to decide while building

- Exact database layout and file structure.
- Default category list (you can edit it in the app).
- How long the "within a few minutes" transfer window is (I'll start at 15 minutes).
- How close a debit has to be to a fixed cost before the app asks "Is this rent?" (I'll start at ±10%).
