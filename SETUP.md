# Expo Cards setup guide

About 30 to 40 minutes, once. No coding. Do steps 1 to 7 on a laptop. Steps 8 onwards happen on phones.

Use your **main Google account** (the one that should own all the cards, sheets and contacts) for every Google step. If Chrome is signed in to more than one Google account, use a private/incognito window signed in only to the main account. Mixed accounts are the most common cause of "permission" errors in Apps Script.

You will need:
- This project folder (or the GitHub repository).
- About 5 minutes of quiet time for step 4 (Google asks you to approve permissions).

---

## 1. Get a Gemini API key (reads the cards)

1. Open **https://aistudio.google.com** and sign in with your main Google account.
2. Click **Get API key** (left menu), then **Create API key**.
3. If it asks for a project, choose **Create API key in new project**.
4. Click the key, then **Copy key**. New keys start with `AQ.`, older ones with `AIza…`. Both work. Keep it in a note for step 7 and do not share it.

> Cost: the free tier covers a normal exhibition (a few hundred cards a day). On the free tier Google may use what is sent to improve its products. If you would rather it did not, open **Billing** in AI Studio and add a card. Reading one card then costs a tiny fraction of a rupee.

## 2. Create the Apps Script project (the server)

1. Open **https://script.google.com** and click **New project** (top left).
2. Click **Untitled project** at the top and rename it to `Expo Cards API`. Click **Rename**.
3. You will see a file `Code.gs` with a few lines. Select everything in it (Ctrl+A or Cmd+A) and delete it.
4. On your laptop, open `backend/dist/ExpoCards.gs` from this project in any text editor. Select all, copy, and paste it into `Code.gs`.
5. Click the **Save** icon (💾) or press Ctrl+S / Cmd+S.
6. Turn on the Google Contacts connection:
   - In the left menu, click **+** next to **Services**.
   - Scroll to **People API**, click it, leave Identifier as `People`, and click **Add**.
7. Set the time zone and permissions file:
   - Click the **gear icon (Project Settings)** in the left menu.
   - Tick **Show "appsscript.json" manifest file in editor**.
   - Click **< > Editor** in the left menu. A new file `appsscript.json` appears.
   - Open it, select everything, delete it, and paste the contents of `backend/dist/appsscript.json`. Save.

## 3. Add your secret settings (Script Properties)

1. Click the **gear icon (Project Settings)** again and scroll to **Script Properties**.
2. Click **Add script property** and add one row:

   | Property | Value |
   |---|---|
   | `ADMIN_NAME` | your name as it should show in the app, e.g. `Akshat` |

3. Click **Save script properties**.

That is the only one you type here. Your admin PIN and Gemini key are entered on the app's one-time welcome screen (step 7) and saved here automatically. `HMAC_SECRET`, `SPREADSHEET_ID` and `ROOT_FOLDER_ID` are created by step 4. None of these values are ever in the app or on GitHub.

## 4. Run setup (creates the Drive folder and the Sheet)

1. Click **< > Editor**. At the top, open the dropdown next to **Debug** and choose **`setup`**.
2. Click **Run**.
3. A box says **Authorization required**. Click **Review permissions** and choose your main Google account.
4. You will see **"Google hasn't verified this app"**. This is normal for a script you wrote yourself: Google shows it for any private script that has not been through Google's public review. It is safe because the script is yours, runs only in your account, and nobody else can install it.
   - Click **Advanced** (small link at the bottom left).
   - Click **Go to Expo Cards API (unsafe)**.
   - Review the list (Sheets, Drive, Contacts, sending email as you, connecting to the Gemini service) and click **Allow** (or tick **Select all**, then **Continue**).
5. Wait for **Execution completed** at the bottom. The log shows two links: the **Exhibition Cards** Drive folder and the **Exhibition Contacts DB** sheet. Open the sheet to check that it has tabs: Exhibitions, Contacts, Team, Templates, Settings.
6. Turn on the daily follow-up email: choose **`installTriggers`** in the same dropdown and click **Run**. Every morning at 9:00 IST you will get an email listing follow-ups due today or overdue.

Running `setup` again later is safe. It only adds what is missing.

## 5. Publish the server (web app)

1. Click the blue **Deploy** button (top right), then **New deployment**.
2. Click the **gear** next to "Select type" and choose **Web app**.
3. Fill in:
   - Description: `v1`
   - Execute as: **Me**
   - Who has access: **Anyone**
4. Click **Deploy**. Copy the **Web app URL**. It looks like `https://script.google.com/macros/s/AKfy…/exec`.
5. Quick test: paste that URL into a new browser tab. You should see a short message ending with `It is working.`

"Anyone" is required so phones can reach it without a Google login. Every request still needs a valid PIN sign-in (a signed token), so strangers cannot read or write anything.

## 6. Put the server address into the app

The app reads the server address from `frontend/public/config.js`.

- **Easiest:** send the Web app URL to Claude and it will put it in and publish. (Already done for the current server.)
- **Or yourself on GitHub:** open the repository → `frontend` → `public` → `config.js` → click the **pencil (Edit)** icon → paste the URL between the quotes on the `apiUrl: ""` line → **Commit changes**. GitHub rebuilds the app in about 2 minutes.

## 7. Publish the app (GitHub Pages, free)

This is a one-time switch. (Claude can create the repository for you.)

The app is published from the `gh-pages` branch of the repository (Claude builds and pushes it). It is live at
`https://akshat19921.github.io/expo-cards/`. If you ever need to re-check: repository → **Settings** → **Pages** → Source **Deploy from a branch**, branch **gh-pages**, folder **/ (root)**.

1. Open that link. The first time, you see **Welcome, Akshat** (one-time setup).
2. Type the PIN you want twice (4 to 6 digits), paste your Gemini key from step 1, and click **Save and sign in**. This works only once: after that the screen is the normal sign-in. To change the key later, use **Settings → Card reading (Gemini key)**.
3. You should see **Active exhibitions** and **Hi Akshat**.
4. Create your first exhibition: tap **New**, fill in the name, city, venue and dates, and tap **Create exhibition**. A folder for it appears inside **Exhibition Cards** in Drive.

## 8. Install on phones

**Android (Chrome)**
1. Open the app link in **Chrome**.
2. Tap **Install Expo Cards** in the app, or the **⋮** menu → **Add to Home screen** → **Install**.
3. Open it from the home screen. The first time you scan, allow the camera.

**iPhone (Safari)**
1. Open the app link in **Safari** (not Chrome. Only Safari can add web apps to the home screen properly).
2. Tap the **Share** button (square with an arrow) → scroll down → **Add to Home Screen** → **Add**.
3. Open **Expo Cards** from the home screen. The first time you scan, allow the camera.

Tip for iPhone: open the app at least once every few days. iOS may clear the data of web apps that are not used for weeks. Cards waiting to sync are protected as far as iOS allows, but sync before leaving the exhibition.

## 9. Add your staff

1. Open the **Exhibition Contacts DB** sheet → **Team** tab.
2. Add one row per person:

   | Name | PIN | Role | Active |
   |---|---|---|---|
   | Ravi | 4821 | Staff | Yes |

   - PIN: 4 to 6 digits, different for each person.
   - Role: **Staff** (can scan and save) or **Admin** (can also add, edit and close exhibitions and edit messages).
   - Your own row has an empty PIN on purpose. Your PIN is the one you chose on the welcome screen (step 7). Forgot it? Delete `ADMIN_PIN` in Script Properties and the welcome screen comes back.
3. To remove someone, change **Active** to **No**. They are signed out on their next action.

Staff open the same app link, pick their name, and type their PIN. Every card records who captured it.

## 10. Share with your business Gmail

1. Open **Google Drive** → right-click the **Exhibition Cards** folder → **Share**.
2. Type your business Gmail address, set it to **Editor**, and click **Send**.

The sheet and all card photos are inside this folder, so they are shared too. Everything stays owned by your main account, which is the account the app runs as.

## 11. Make contacts appear on your phone

New contacts are created in the main account's **Google Contacts**, with labels like `Expo - Aahar New Delhi` and `Expo Buyers`. To see them on your phone:

**Android:** Settings → **Passwords & accounts** (or **Accounts**, or **Google**) → your main Google account → **Account sync** → turn **Contacts** on.

**iPhone:** Settings → **Apps** → **Contacts** → **Contacts Accounts** (older iPhones: Settings → **Contacts** → **Accounts**) → **Add Account** → **Google** → sign in with the main account → turn **Contacts** on.

Staff phones do not get these contacts (they belong to your account). Staff can tap **Save to my phone** after saving a card to download a contact file.

## 12. Updating the server later (keeps the same link)

When you get a new version of `backend/dist/ExpoCards.gs`:
1. In Apps Script, replace everything in `Code.gs` with the new file and **Save**.
2. Click **Deploy** → **Manage deployments**.
3. Click the **pencil (Edit)** icon on your existing deployment.
4. Under **Version**, choose **New version**. Click **Deploy**.

Do **not** use **New deployment**. That creates a new URL, and the phones would still talk to the old one.

App updates (the `frontend` folder) publish themselves when pushed to GitHub. Phones show **"New version ready. Tap to refresh."**

---

## Changing things without code

| What | Where |
|---|---|
| WhatsApp messages | App → ⚙ Settings (admin), or the **Templates** sheet. Placeholders: `{first_name}` `{my_name}` `{brand}` `{expo}` `{website}` |
| Quick tags | App → ⚙ Settings (admin), or **Settings** sheet → `Quick Tags` (comma separated) |
| Brand name, website | **Settings** sheet |
| Daily email time | **Settings** sheet → `Digest Hour (IST)`, then run `installTriggers` again |
| Send the daily email elsewhere | **Settings** sheet → `Digest Email` |
| Contact name without company | **Settings** sheet → `Contact Name With Company` = `No` |
| Stop reminders for a person | **Contacts** sheet → **Status** = `Done` |
| Card reading model | `CONFIG.GEMINI_MODEL` at the top of the code (then step 12) |

## If something goes wrong

| You see | Do this |
|---|---|
| "The server sent an unexpected reply" | Step 5: the deployment must be **Execute as: Me** and **Who has access: Anyone**. |
| "The server is not set up yet" | Run `setup` (step 4). |
| "Card reading is not set up" or "API key is not valid" | Paste the key again in the app under **Settings → Card reading (Gemini key)**. The photo is kept, so type the details or retry later. |
| "Card reading limit reached" | Free tier limit. Wait a minute, or add billing in AI Studio. |
| Sheet row saved but no Google Contact | The **Sync Note** column says why. In the app: ⚙ Settings → **Retry failed contacts** (admin). Or in Apps Script, run `retryFailedContacts`. |
| A card is stuck on a phone | Open the **Sync queue** (tap the sync badge at the top). Tap **Retry**. Nothing is deleted unless you tap **Delete**. |
| Staff member cannot sign in | Check their row in **Team**: name spelled the same, PIN digits only, Active = Yes. After 5 wrong PINs they must wait 15 minutes. |
