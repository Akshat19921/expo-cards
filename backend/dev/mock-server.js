/**
 * Local stand-in for the Apps Script web app, for testing the PWA on your computer.
 *   npm run mock            -> http://localhost:8787/exec   (admin: Akshat / 1234, staff: Ravi / 4321)
 * Env: MOCK_DELAY_MS=800 (simulate slow network), MOCK_READ=fail (simulate card reading failure)
 */
const http = require('node:http');
const EC = require('../src/Logic.js');
const { createFakes } = require('../dev/fakes.js');

const SAMPLES = [
  { full_name: 'Rahul Shah', designation: 'Purchase Head', company: 'ABC Foods Pvt Ltd', mobile: '98765 43210', alt_phone: '020-26123456', email: 'rahul@abcfoods.in', website: 'www.abcfoods.in', address: '12 MG Road, Camp, Pune', city: 'Pune', state: 'Maharashtra', pincode: '411001', gstin: '', products_or_services: 'Spices' },
  { full_name: 'Meera Iyer', designation: 'HR Manager', company: 'Infotech Solutions', mobile: '+91 91234 56789', alt_phone: '', email: 'meera@infotech.com', website: 'infotech.com', address: 'Whitefield, Bengaluru', city: 'Bengaluru', state: 'Karnataka', pincode: '560066', gstin: '', products_or_services: '' },
  { full_name: 'Imran Qureshi', designation: 'Director', company: 'Kashmir Saffron Co', mobile: '9906012345', alt_phone: '0194 2456789', email: 'imran@ksaffron.in', website: 'ksaffron.in', address: 'Lal Chowk, Srinagar', city: 'Srinagar', state: 'J&K', pincode: '190001', gstin: '01ABCDE1234F1Z5', products_or_services: 'Saffron, walnuts, almonds' }
];
let n = 0;
const fakes = createFakes({
  now: undefined,
  readCard: () => {
    if (process.env.MOCK_READ === 'fail') throw EC.err('quota', 'Card reading limit reached for now. Fields are editable; try again in a minute.');
    return SAMPLES[n++ % SAMPLES.length];
  }
});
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
    setTimeout(() => {
      let out;
      try { out = fakes.api.handle(JSON.parse(body)); } catch (e) { out = { ok: false, error: 'bad_request', message: String(e) }; }
      res.writeHead(200, cors);
      res.end(JSON.stringify(out));
    }, delay);
  });
}).listen(8787, () => console.log('Mock Apps Script API on http://localhost:8787/exec  (Akshat/1234, Ravi/4321)'));
