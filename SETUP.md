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

## Step 3: Connect the app and turn on password sign-in

Paisa signs in with **email + password inside the app**. No email links, because on iPhone a link opens Safari, which can't see the home-screen app's data.

1. Supabase → **Authentication → Sign In / Providers → Email**. Turn **off** "Confirm email" → **Save**.
2. Supabase → **Project Settings → API Keys → Legacy API keys** tab. Copy the **anon public** key (starts with `eyJ`).
3. In your GitHub repo, edit `config.js` and fill in the Project URL and that key. Commit, and wait a minute.
4. In Paisa → **More → Backup & sync** → type your email and a password → **First time? Create account**.
5. Once you're signed in: Supabase → **Authentication → Sign In / Providers** → turn off **Allow new users to sign up**. Nobody else can make an account on your project after this.

**Check:** Paisa → More shows "Signed in as …". Next time, use **Sign in**.

---

## Step 4: The "I just paid" button (quick-add)

One tap after paying: type the amount, pick what it was for, done. It goes to the same Supabase inbox, and Paisa picks it up next time you open it.

**First, switch off the SMS automation** if you made one: Shortcuts → **Automation** → swipe left on "When I get a message containing ebited" → **Delete**. If a bank SMS ever arrives while it's on, that spend would be counted twice (once from the SMS, once from your quick-add).

1. **Shortcuts** app → **Shortcuts** tab → **+**. Tap the name at the top and call it `Paisa spend`.
2. Add **Ask for Input**. Tap "Text" and change it to **Number**. Tap "Prompt" and type `How much? ₹`.
3. Add **List**. Make 11 items: `Food`, `Petrol`, `Travel`, `Shopping`, `Outing`, `Recharge`, `People`, `Health`, `Other`, `Rent`, `Home`.
   - **Rent** and **Home** are special: they pay that month's big payment, so the real amount replaces your guess instead of eating your daily money.
4. Add **Choose from List**. It picks up the List automatically. Set the prompt to `What for?`.
5. Add **Format Date**. Set Date to **Current Date** and Date Format to **Custom**, then type `yyyy-MM-dd HH:mm:ss` as the format.
6. Add **Text** and build exactly this line, with no spaces, inserting each variable from the bar above the keyboard:
   `PAISA|`**Provided Input**`|`**Chosen Item**`|`**Formatted Date**
7. Add **Get Contents of URL**:
   - URL: `https://knuaedgldzdktgvshasa.supabase.co/rest/v1/sms_inbox`
   - Method: **POST**
   - Headers (4): `apikey` = your anon key · `Authorization` = `Bearer ` + your anon key · `Content-Type` = `application/json` · `Prefer` = `return=minimal`
   - Request Body: **JSON**, two Text fields: `body` = the **Text** variable from step 6 · `secret` = your secret
8. Add **Show Notification** → `Logged in Paisa`.
9. Tap **Done**.

**Make it one tap:** Settings → **Accessibility → Touch → Back Tap → Double Tap** → choose **Paisa spend**. Now double-tap the back of the phone after any payment.

**Check:** run it, enter ₹1 and choose Other. Supabase → **sms_inbox** shows a row like `PAISA|1|Other|2026-12-10 10:45:12`. Open Paisa and the ₹1 shows up as spent today.

---

## Optional: automatic SMS capture

Only useful if your bank SMS arrive reliably. Same idea as Step 4, but the iPhone sends each bank SMS on its own.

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

1. **Kadam:** add anything you owe, like your friend's ₹6,000. It gets set aside on payday.
2. **Today → Salary came:** enter the amount and the day it arrived. The payday plan opens.
3. The plan only holds **rent** (plus debts, shock fund and savings if you want them). Home money and petrol are logged as spends whenever they happen, so the daily number adjusts on that day. Tap **Lock the plan**.
4. Log what you've already spent this month with **Add a spend** (or the Back Tap button), choosing the right day's category.

**Check:** the home screen shows **ഇന്നത്തെ പൈസ** with today's number, and the day strip runs to the next payday.

---

## Editing the Manglish lines

All the jokes live in `lines.js`. Each situation has a list, and Paisa picks a different one each day. Add, change or delete lines freely, but keep the quotes and commas. Lines for rent, home and medical costs are deliberately plain.

## Running the tests (optional)

If you have Node installed: `npm test` inside the folder. It checks that your real SMS formats are read correctly and that the money maths adds up.
