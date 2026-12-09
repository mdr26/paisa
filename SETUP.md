# Paisa: setup

Do these in order. Each step ends with a check, so you know it worked before moving on.

---

## Step 1: Put Paisa online (GitHub Pages)

1. Create a new GitHub repo, for example `paisa`.
2. Upload **every file and folder** from this zip (keep the folders as they are).
3. Repo → **Settings → Pages** → Source: *Deploy from a branch* → Branch: `main`, folder `/ (root)` → Save.
4. Wait a minute, then open `https://<your-username>.github.io/paisa/` on your iPhone in **Safari**.
5. Tap **Share → Add to Home Screen**.

**Check:** the Paisa icon is on your home screen. It opens with the kudukka loading screen, then asks for your salary details.

At this point Paisa already works on its own. You can paste SMS by hand. The steps below add automatic capture and a backup.

---

## Step 2: Create the Supabase project

1. Go to supabase.com → **New project** (the free plan is enough). Name it `paisa`.
2. Make up a long random secret, about 30+ characters, for example by mashing the keyboard. Save it in your notes. The Shortcut uses it in Step 4.
3. Open `supabase/schema.sql` from this zip. Replace:
   - `YOUR_EMAIL@example.com` with the email you'll sign in with (3 places)
   - `CHANGE-ME-LONG-RANDOM` with your secret (1 place)
4. Supabase → **SQL Editor** → paste it all → **Run**.

**Check:** **Table Editor** shows two tables, `sms_inbox` and `paisa_state`.

---

## Step 3: Make sign-in send a code, not a link

On iPhone, a sign-in *link* opens Safari, and Safari can't see the home-screen app's data. So Paisa signs in with a **6-digit code** instead.

1. Supabase → **Authentication → Email Templates → Magic Link**.
2. Replace the body with:
   ```
   <h2>Paisa code</h2>
   <p>Your code: <strong>{{ .Token }}</strong></p>
   ```
3. Save.
4. Supabase → **Project Settings → API**. Copy the **Project URL** and the **anon public** key.
5. In your GitHub repo, edit `config.js` and paste both values in:
   ```js
   supabaseUrl: 'https://xxxx.supabase.co',
   supabaseAnonKey: 'eyJ...',
   ```
   Commit, and wait a minute for Pages to update.
6. In Paisa → **More → Backup & sync** → enter your email → **Send code** → type the 6-digit code from your email.
7. Once you're signed in: Supabase → **Authentication → Sign In / Providers** → turn off **Allow new users to sign up**. Nobody else can create an account on your project after this.

**Check:** Paisa → More shows "Signed in as …".

---

## Step 4: The iPhone Shortcut (automatic SMS capture)

You'll make **two** automations: one for "debited" and one for "credited". They are identical apart from that word.

1. Open **Shortcuts** → **Automation** tab → **+** (New Automation).
2. Choose **Message**.
3. **Message Contains:** `debited`. Leave Sender empty.
4. Select **Run Immediately**. Turn **Notify When Run** off if you want it fully silent. → **Next**.
5. Choose **New Blank Automation** → **Add Action** → search **Get Contents of URL**.
6. Tap the URL and type: `https://xxxx.supabase.co/rest/v1/sms_inbox` (your Project URL + `/rest/v1/sms_inbox`).
7. Tap the arrow (**›**) to expand the action:
   - **Method:** POST
   - **Headers** (add 4):
     | Key | Text |
     |---|---|
     | `apikey` | your anon key |
     | `Authorization` | `Bearer ` + your anon key (with one space after Bearer) |
     | `Content-Type` | `application/json` |
     | `Prefer` | `return=minimal` |
   - **Request Body:** JSON, add 2 fields:
     | Key | Type | Value |
     |---|---|---|
     | `body` | Text | tap → choose **Shortcut Input**, then tap it again and pick **Content** |
     | `secret` | Text | your secret from Step 2 |
8. **Done**.
9. Repeat steps 1–8 with `credited` in step 3.

**Check (the important one):** make a small UPI payment, say ₹1 to a friend. Within a few seconds Supabase → **Table Editor → sms_inbox** should show a new row. Open Paisa: the payment appears in the inbox and the row disappears from Supabase.

**If no row appears:**
- Check whether the bank SMS went into Messages' **Transactions** filter. If the automation doesn't fire for filtered messages, go to **Settings → Apps → Messages → Unknown & Spam** and turn off **SMS Filtering**, then test again.
- Make sure **Run Immediately** is on, not "Run After Confirmation".
- Still nothing? Use **Paste SMS** in Paisa. Copy the message from Messages and paste it in. Paste accepts several messages at once, one per line, and anything already imported is skipped automatically.

---

## Step 5: First run in Paisa

1. **More → Settings:** check the salary threshold (₹20,000), payday (1st) and your name as it appears in UPI (`MOHAMMED R`). Paisa uses that name to recognise your own Federal ↔ IOB moves.
2. **More → IOB opening balance:** enter what IOB shows right now. IOB SMS don't include a balance, so Paisa counts from here.
3. **Paste this month's SMS** (salary, the ₹20,000 move and your spends so far). Paisa spots the salary and opens the **payday split**.
4. Fill in rent, home and petrol. Your friend's ₹6,000 is pulled in from **Kadam** if you add it there first. Choose a shock fund amount and confirm.

**Check:** the home screen shows **ഇന്നത്തെ പൈസ** with today's number, and the day strip runs to 31 Dec.

---

## Editing the Manglish lines

All the jokes live in `lines.js`. Each situation has a list, and Paisa picks a different one each day. Add, change or delete lines freely, but keep the quotes and commas. Lines for rent, home and medical costs are deliberately plain.

## Running the tests (optional)

If you have Node installed: `npm test` inside the folder. It checks that your real SMS formats are read correctly and that the money maths adds up.
