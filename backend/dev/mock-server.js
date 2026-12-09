/**
 * Local stand-in for the Apps Script web app, for testing the PWA on your computer.
 *   npm run mock            -> http://localhost:8787/exec   (admin: Akshat / 1234, staff: Ravi / 4321)
 * Env: MOCK_DELAY_MS=800 (simulate slow network), MOCK_READ=fail (simulate card reading failure)
 *
 * Card reading: by default it returns SAMPLE details (not read from the photo).
 * To read real cards with Gemini, put your key in backend/dev/gemini-key.txt
 * (git-ignored) or set GEMINI_API_KEY. Model: same as Config.gs.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const KEY_FILE = path.join(__dirname, 'gemini-key.txt');
const GEMINI_KEY = (process.env.GEMINI_API_KEY || (fs.existsSync(KEY_FILE) ? fs.readFileSync(KEY_FILE, 'utf8') : '')).trim();
const MODEL = (fs.readFileSync(path.join(__dirname, '..', 'src', 'Config.gs'), 'utf8').match(/GEMINI_MODEL:\s*'([^']+)'/) || [])[1] || 'gemini-3.5-flash-lite';

/** Calls the real Gemini API (same request and parsing as the Apps Script server). */
async function geminiRead(images) {
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + MODEL + ':generateContent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_KEY },
    body: JSON.stringify(EC.buildGeminiRequest(images, 0))
  });
  return EC.parseGeminiResponse(res.status, await res.text());
}
const EC = require('../src/Logic.js');
const { createFakes } = require('../dev/fakes.js');

const SAMPLES = [
  { full_name: 'Rahul Shah', designation: 'Purchase Head', company: 'ABC Foods Pvt Ltd', mobile: '98765 43210', alt_phone: '020-26123456', email: 'rahul@abcfoods.in', website: 'www.abcfoods.in', address: '12 MG Road, Camp, Pune', city: 'Pune', state: 'Maharashtra', pincode: '411001', gstin: '', products_or_services: 'Spices' },
  { full_name: 'Meera Iyer', designation: 'HR Manager', company: 'Infotech Solutions', mobile: '+91 91234 56789', alt_phone: '', email: 'meera@infotech.com', website: 'infotech.com', address: 'Whitefield, Bengaluru', city: 'Bengaluru', state: 'Karnataka', pincode: '560066', gstin: '', products_or_services: '' },
  { full_name: 'Imran Qureshi', designation: 'Director', company: 'Kashmir Saffron Co', mobile: '9906012345', alt_phone: '0194 2456789', email: 'imran@ksaffron.in', website: 'ksaffron.in', address: 'Lal Chowk, Srinagar', city: 'Srinagar', state: 'J&K', pincode: '190001', gstin: '01ABCDE1234F1Z5', products_or_services: 'Saffron, walnuts, almonds' }
];
let n = 0;
let nextRead = null; // result of a real Gemini call made just before the (synchronous) API handler runs
const fakes = createFakes({
  // FIRST_RUN=1 starts with no admin PIN, to try the app's first-run screen.
  props: process.env.FIRST_RUN ? { ADMIN_PIN: '' } : {},
  readCard: () => {
    if (process.env.MOCK_READ === 'fail') throw EC.err('quota', 'Card reading limit reached for now. Fields are editable; try again in a minute.');
    if (nextRead) { const r = nextRead; nextRead = null; if (r.error) throw r.error; return r.data; }
    return SAMPLES[n++ % SAMPLES.length];
  }
});
const PRACTICE = GEMINI_KEY ? 'gemini' : 'sample';
fakes.setNow(new Date());
setInterval(() => fakes.setNow(new Date()), 1000);
// One active exhibition to start with
const adminToken = fakes.api.handle({ action: 'login', name: 'Akshat', pin: '1234' }).token;
fakes.api.handle({ action: 'saveExhibition', token: adminToken, exhibition: { name: 'Aahar', city: 'New Delhi', venue: 'Bharat Mandapam', start: '2026-12-02', end: '2026-12-06', stallCost: '120000' } });

const delay = parseInt(process.env.MOCK_DELAY_MS || '300', 10);
const cors = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' };

let netDown = false; // GET /__net?down=1 makes every API call fail like a dead network (for offline tests)

http.createServer((req, res) => {
  if (req.method === 'GET' && req.url.startsWith('/__net')) {
    netDown = /down=1/.test(req.url);
    res.writeHead(200, cors); return res.end(JSON.stringify({ netDown }));
  }
  if (req.method === 'POST' && netDown) { req.socket.destroy(); return; }
  if (req.method === 'GET' && req.url.startsWith('/__state')) {
    res.writeHead(200, cors);
    return res.end(JSON.stringify({ contacts: fakes.tables.Contacts.rows, log: fakes.tables['Sync Log'].rows, calls: { readCard: fakes.calls.readCard, contactsCreate: fakes.calls.contactsCreate, images: fakes.calls.images.length } }, null, 1));
  }
  if (req.method === 'OPTIONS') {
    // Real Apps Script cannot answer preflight. Fail loudly so the PWA never relies on it.
    res.writeHead(405); return res.end('Preflight not supported (same as Apps Script). Use text/plain.');
  }
  if (req.method !== 'POST') { res.writeHead(200, cors); return res.end(JSON.stringify({ ok: true, app: 'Expo Cards mock' })); }
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    setTimeout(async () => {
      let out;
      try {
        const data = JSON.parse(body);
        if (GEMINI_KEY) {
          const imgs = data.action === 'readCard' ? data.images
            : data.action === 'saveEntry' && data.entry && data.entry.autoRead ? [data.entry.images.front, data.entry.images.back] : null;
          const list = (imgs || []).filter((x) => x && x.data).slice(0, 2);
          if (list.length) {
            try { nextRead = { data: await geminiRead(list) }; } catch (e) { nextRead = { error: e.code ? e : EC.err('gemini_error', String(e.message || e)) }; }
          }
        }
        out = fakes.api.handle(data);
        nextRead = null;
        if (data.action === 'bootstrap' && out.ok) out.practice = PRACTICE;
      } catch (e) { out = { ok: false, error: 'bad_request', message: String(e) }; }
      res.writeHead(200, cors);
      res.end(JSON.stringify(out));
    }, delay);
  });
}).listen(Number(process.env.PORT) || 8787, () => console.log('Mock Apps Script API on http://localhost:' + (Number(process.env.PORT) || 8787) + '/exec  (Akshat/1234, Ravi/4321). Card reading: ' + (GEMINI_KEY ? 'REAL Gemini (' + MODEL + ')' : 'SAMPLE data')));
