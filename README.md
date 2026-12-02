# Expo Cards

Scan visiting cards at exhibitions on your phone. Each card lands in a Google Sheet, its photo in Google Drive, and the person in Google Contacts, with one-tap WhatsApp follow-up.

- **`frontend/`**: the phone app (installable PWA, works offline). Vite + TypeScript + Preact. Hosted free on GitHub Pages.
- **`backend/`**: Google Apps Script web app (JSON API) that writes to Sheets, Drive and Google Contacts and reads cards with Gemini.

**Start here: [SETUP.md](SETUP.md)** (step by step, no coding needed). Before an exhibition, run the [desk test](TEST-CHECKLIST.md).

## How it fits together

```
Phone (PWA on GitHub Pages)                 Apps Script web app (runs as the owner)
- camera, compress to 1600px                - doPost JSON API, PIN token on every call
- IndexedDB queue (works offline)   --->    - Gemini reads the card
- review form, duplicate banner             - Sheet = database, Drive = card photos
- WhatsApp / Call / .vcf buttons            - People API = Google Contacts (syncs to phone)
```

- Every card gets a UUID on the phone. The server ignores a UUID it already saved, so retries never duplicate.
- Sync runs on app open, when the phone comes back online, after each capture, every 30 s while cards wait, and from **Sync now**. (No Background Sync: iPhone does not support it.)
- The app sends `Content-Type: text/plain` JSON so Apps Script needs no CORS preflight (see `backend/src/Main.gs`).
- Secrets (Gemini key, HMAC secret, admin PIN) live only in Apps Script **Script Properties**, never in this repo.

## For developers

```bash
cd backend && npm test            # 25 tests: phones, duplicates, templates, auth, router with mocked Gemini
cd backend && npm run mock        # local fake Apps Script API on :8787 (Akshat/1234, Ravi/4321)
cd backend && npm run bundle      # writes dist/ExpoCards.gs (single file to paste into Apps Script)
cd frontend && npm install && npm run dev    # then paste http://localhost:8787/exec on the Connect screen
cd frontend && npm test && npm run build
```

`backend/src/Logic.js` holds all business logic and runs both in Apps Script and in Node (tests and the mock server). Google services are injected from `Services.gs` (real) or `dev/fakes.js` (in-memory).

clasp users: `npm i -g @google/clasp && clasp login`, copy `backend/.clasp.json.example` to `backend/.clasp.json` with your script ID, then `cd backend && clasp push`.
