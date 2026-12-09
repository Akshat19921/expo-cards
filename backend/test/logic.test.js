const test = require('node:test');
const assert = require('node:assert/strict');
const EC = require('../src/Logic.js');
const { createFakes } = require('../dev/fakes.js');

const IMG = { data: 'aGVsbG8=', mime: 'image/jpeg' };

function login(api, name = 'Akshat', pin = '1234') {
  const r = api.handle({ action: 'login', name, pin });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.token;
}

function newExpo(api, token, extra = {}) {
  const r = api.handle({ action: 'saveExhibition', token, exhibition: Object.assign({ name: 'Aahar', city: 'Delhi', venue: 'Pragati Maidan', start: '2026-12-10', end: '2026-12-14', stallCost: '150000' }, extra) });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.exhibition;
}

function entry(expo, over = {}) {
  return Object.assign({
    entryId: 'e-' + Math.random().toString(36).slice(2),
    exhibitionId: expo.id, exhibitionName: expo.name, category: 'BUYER',
    fields: { fullName: 'Rahul Shah', company: 'ABC Foods', mobile: '9876543210', email: 'rahul@abc.in' },
    priority: 'Hot', followUp: '2026-12-05', tags: ['Bulk', 'Diwali'], notes: 'Wants 500 hampers',
    images: { front: IMG }, mode: 'new'
  }, over);
}

// ---------------------------------------------------------------- phones

test('normalizePhone handles Indian formats', () => {
  assert.equal(EC.normalizePhone('98765 43210'), '+919876543210');
  assert.equal(EC.normalizePhone('+91 98765-43210'), '+919876543210');
  assert.equal(EC.normalizePhone('09876543210'), '+919876543210');
  assert.equal(EC.normalizePhone('91 9876543210'), '+919876543210');
  assert.equal(EC.normalizePhone('0091 98765 43210'), '+919876543210');
  assert.equal(EC.normalizePhone('020-2612 3456'), '+912026123456');
  assert.equal(EC.normalizePhone('+971 50 123 4567'), '+971501234567');
  assert.equal(EC.normalizePhone(''), '');
  assert.equal(EC.normalizePhone('1800-123'), '1800123');
});

test('splitPhones and mobile detection', () => {
  assert.deepEqual(EC.splitPhones('98765 43210 / 91234-56789, 022 2345 6789'), ['+919876543210', '+919123456789', '+912223456789']);
  assert.equal(EC.isIndianMobile('+919876543210'), true);
  assert.equal(EC.isIndianMobile('+912026123456'), false);
  assert.equal(EC.last10('+91 98765 43210'), '9876543210');
});

test('normalizeFields puts the mobile first and others in alt', () => {
  const f = EC.normalizeFields({ mobile: '020 2612 3456', alt_phone: '98765 43210, 98765-43210', email: ' Rahul@ABC.IN ', website: 'HTTPS://WWW.ABC.IN/', full_name: 'Mr. Rahul Kumar Shah', pincode: '411 001', gstin: '27abcde1234f1z5' });
  assert.equal(f.mobile, '+919876543210');
  assert.equal(f.altPhone, '+912026123456');
  assert.equal(f.email, 'rahul@abc.in');
  assert.equal(f.website, 'www.abc.in');
  assert.equal(f.firstName, 'Rahul');
  assert.equal(f.lastName, 'Kumar Shah');
  assert.equal(f.pincode, '411001');
  assert.equal(f.gstin, '27ABCDE1234F1Z5');
});

test('normalizeFields strips formula injection', () => {
  const f = EC.normalizeFields({ company: '=HYPERLINK("x")' });
  assert.equal(f.company, 'HYPERLINK("x")');
});

test('fillEmpty never overwrites typed values', () => {
  const out = EC.fillEmpty({ fullName: 'Typed Name', mobile: '' }, { fullName: 'Card Name', mobile: '+919999999999', email: 'a@b.c' });
  assert.equal(out.fullName, 'Typed Name');
  assert.equal(out.mobile, '+919999999999');
  assert.equal(out.email, 'a@b.c');
});

// ------------------------------------------------------------- templates

test('templates fill placeholders and tidy blanks', () => {
  const t = EC.defaultTemplate('BUYER');
  assert.match(t, /^Hi \{first_name\}, this is \{my_name\} from \{brand\}\./);
  assert.match(t, /\{website\}$/);
  const msg = EC.fillTemplate(t, { first_name: 'Rahul', my_name: 'Akshat', brand: 'The Gourmet Stories', expo: 'Aahar Delhi', website: 'thegourmetstories.com' });
  assert.equal(msg, 'Hi Rahul, this is Akshat from The Gourmet Stories. Thanks for visiting our stall at Aahar Delhi. Sharing our catalogue shortly. Happy to help with gifting or bulk orders. thegourmetstories.com');
  const noName = EC.fillTemplate('Hi {first_name}, this is {my_name}.', { my_name: 'A' });
  assert.equal(noName, 'Hi, this is A.');
  assert.equal(EC.waLink('+91 98765 43210', 'Hi & bye'), 'https://wa.me/919876543210?text=Hi%20%26%20bye');
  assert.equal(EC.firstNameOf({ fullName: 'Dr. Meera Iyer' }), 'Meera');
});

// ----------------------------------------------------------------- Gemini

test('Gemini request has schema, temperature 0 and both images', () => {
  const body = EC.buildGeminiRequest([IMG, IMG], 0);
  assert.equal(body.generationConfig.temperature, 0);
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  assert.ok(body.generationConfig.responseSchema.properties.mobile);
  assert.equal(body.contents[0].parts.filter((p) => p.inline_data).length, 2);
});

test('Gemini responses map to friendly errors', () => {
  const good = JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"full_name":"A"}' }] } }] });
  assert.deepEqual(EC.parseGeminiResponse(200, good), { full_name: 'A' });
  assert.throws(() => EC.parseGeminiResponse(429, '{}'), (e) => e.code === 'quota');
  assert.throws(() => EC.parseGeminiResponse(400, JSON.stringify({ error: { message: 'API key not valid' } })), (e) => e.code === 'bad_key');
  assert.throws(() => EC.parseGeminiResponse(200, JSON.stringify({ candidates: [{ content: { parts: [{ text: 'not json' }] } }] })), (e) => e.code === 'card_unreadable');
  assert.throws(() => EC.parseGeminiResponse(503, ''), (e) => e.code === 'gemini_busy');
});

// ---------------------------------------------------------------- auth

test('login, token and team rules', () => {
  const { api, deps } = createFakes();
  assert.deepEqual(api.handle({ action: 'teamList' }).names, ['Akshat', 'Ravi']);
  assert.equal(api.handle({ action: 'login', name: 'Akshat', pin: '0000' }).error, 'bad_pin');
  assert.equal(api.handle({ action: 'login', name: 'Old Staff', pin: '1111' }).error, 'bad_pin');
  const admin = api.handle({ action: 'login', name: 'akshat', pin: '1234' });
  assert.equal(admin.role, 'Admin');
  const staff = api.handle({ action: 'login', name: 'Ravi', pin: '4321' });
  assert.equal(staff.role, 'Staff');
  assert.equal(api.handle({ action: 'bootstrap', token: staff.token }).ok, true);
  assert.equal(api.handle({ action: 'bootstrap', token: staff.token + 'x' }).error, 'auth');
  assert.equal(api.handle({ action: 'bootstrap' }).error, 'auth');
  // Staff cannot create exhibitions
  assert.equal(api.handle({ action: 'saveExhibition', token: staff.token, exhibition: { name: 'X' } }).error, 'forbidden');
  // Lockout after 5 wrong PINs
  for (let i = 0; i < 5; i++) api.handle({ action: 'login', name: 'Ravi', pin: '9999' });
  assert.equal(api.handle({ action: 'login', name: 'Ravi', pin: '4321' }).error, 'locked');
  // Deactivated staff lose access immediately
  const f2 = createFakes();
  const t = login(f2.api, 'Ravi', '4321');
  f2.tables.Team.update(3, { Active: 'No' });
  assert.equal(f2.api.handle({ action: 'bootstrap', token: t }).error, 'auth');
  void deps;
});

test('token expires after 30 days', () => {
  const f = createFakes();
  const t = login(f.api);
  f.setNow('2027-01-05T00:00:00Z');
  assert.equal(f.api.handle({ action: 'bootstrap', token: t }).error, 'auth');
});

// ------------------------------------------------------------- exhibitions

test('admin creates and closes exhibitions; staff only see active', () => {
  const { api } = createFakes();
  const t = login(api);
  const ex = newExpo(api, t);
  assert.match(ex.id, /^EX-202612-/);
  assert.match(ex.folderUrl, /FAKE_/);
  const staff = login(api, 'Ravi', '4321');
  assert.equal(api.handle({ action: 'bootstrap', token: staff }).exhibitions.length, 1);
  api.handle({ action: 'saveExhibition', token: t, exhibition: Object.assign({}, ex, { status: 'Closed' }) });
  assert.equal(api.handle({ action: 'bootstrap', token: staff }).exhibitions.length, 0);
  assert.equal(api.handle({ action: 'bootstrap', token: t }).exhibitions[0].status, 'Closed');
});

// ------------------------------------------------------------- save entry

test('saveEntry writes sheet, drive, contact with labels', () => {
  const f = createFakes();
  const t = login(f.api, 'Ravi', '4321');
  const at = login(f.api);
  const ex = newExpo(f.api, at);
  const r = f.api.handle({ action: 'saveEntry', token: t, entry: entry(ex) });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.contactId, 'people/c1');
  const row = f.tables.Contacts.rows[0];
  assert.equal(row['Captured By'], 'Ravi');
  assert.equal(row['Mobile'], '+919876543210');
  assert.equal(row['Category'], 'Buyers');
  assert.equal(row['Tags'], 'Bulk, Diwali');
  assert.equal(row['Google Contact ID'], 'people/c1');
  assert.equal(row['Card Front URL'], 'https://drive.google.com/file/d/IMG1/view');
  assert.equal(f.calls.images[0].sub, 'Buyers');
  assert.match(f.calls.images[0].fileName, /^Rahul Shah - front - \w{6}\.jpg$/);
  assert.deepEqual(f.calls.labels[0].names, ['Expo - Aahar Delhi', 'Expo Buyers']);
  assert.equal(f.calls.lastPerson.names[0].familyName, 'Shah (ABC Foods)');
  assert.match(f.calls.lastPerson.biographies[0].value, /^Buyers \| Met at Aahar, Delhi on 2026-12-02 \| Priority: Hot \| Follow up: 2026-12-05/);
  assert.match(f.calls.lastPerson.biographies[0].value, /Captured by: Ravi$/);
  // counts
  const boot = f.api.handle({ action: 'bootstrap', token: t });
  assert.equal(boot.exhibitions[0].today, 1);
});

test('retrying the same entry never creates a duplicate', () => {
  const f = createFakes();
  const t = login(f.api);
  const ex = newExpo(f.api, t);
  const e = entry(ex);
  const a = f.api.handle({ action: 'saveEntry', token: t, entry: e });
  const b = f.api.handle({ action: 'saveEntry', token: t, entry: e });
  assert.equal(a.ok && b.ok, true);
  assert.equal(b.alreadySaved, true);
  assert.equal(b.contactId, a.contactId);
  assert.equal(f.tables.Contacts.rows.length, 1);
  assert.equal(f.calls.contactsCreate, 1);
  assert.equal(f.calls.images.length, 1);
});

test('concurrent save of the same entry answers busy', () => {
  const f = createFakes();
  const t = login(f.api);
  const ex = newExpo(f.api, t);
  const e = entry(ex);
  f.cache.set('inflight:' + e.entryId, '1');
  assert.equal(f.api.handle({ action: 'saveEntry', token: t, entry: e }).error, 'busy');
  assert.equal(f.tables.Contacts.rows.length, 0);
});

test('offline entry with photo only is read by Gemini during sync (mocked)', () => {
  const f = createFakes();
  const t = login(f.api);
  const ex = newExpo(f.api, t);
  const e = entry(ex, { fields: {}, autoRead: true, category: 'VENDOR' });
  const r = f.api.handle({ action: 'saveEntry', token: t, entry: e });
  assert.equal(r.ok, true);
  assert.equal(f.calls.readCard, 1);
  const row = f.tables.Contacts.rows[0];
  assert.equal(row['Full Name'], 'Rahul Shah');
  assert.equal(row['Mobile'], '+919876543210');
  assert.equal(row['Alt Phone'], '+912026123456');
  assert.equal(row['Email'], 'rahul@abcfoods.in');
  assert.equal(row['Website'], 'www.abcfoods.in');
  assert.equal(row['GSTIN'], '27ABCDE1234F1Z5');
  assert.equal(row['Interest / Offering'], 'Spices and dry fruits');
  assert.equal(r.fields.fullName, 'Rahul Shah');
});

test('Gemini failure keeps the photo, saves the row and notes it', () => {
  const f = createFakes({ readCard: () => { throw EC.err('quota', 'Card reading limit reached'); } });
  const t = login(f.api);
  const ex = newExpo(f.api, t);
  const r = f.api.handle({ action: 'saveEntry', token: t, entry: entry(ex, { fields: {}, autoRead: true }) });
  assert.equal(r.ok, true);
  assert.equal(r.readFailed, true);
  const row = f.tables.Contacts.rows[0];
  assert.match(row['Sync Note'], /Could not read card/);
  assert.ok(row['Card Front URL']);
  assert.equal(row['Google Contact ID'], '');
  // readCard action reports the friendly error
  const rc = f.api.handle({ action: 'readCard', token: t, images: [IMG] });
  assert.equal(rc.ok, false);
  assert.equal(rc.error, 'quota');
});

test('blank card read counts as unreadable', () => {
  const f = createFakes({ readCard: () => ({ full_name: '', mobile: '' }) });
  const t = login(f.api);
  assert.equal(f.api.handle({ action: 'readCard', token: t, images: [IMG] }).error, 'card_unreadable');
});

test('contact failure still saves the row, retry creates it later', () => {
  const f = createFakes();
  const t = login(f.api);
  const ex = newExpo(f.api, t);
  f.state.contactsFail = true;
  const r = f.api.handle({ action: 'saveEntry', token: t, entry: entry(ex) });
  assert.equal(r.ok, true);
  assert.equal(f.tables.Contacts.rows.length, 1);
  assert.match(f.tables.Contacts.rows[0]['Sync Note'], /Contact not created: People API quota/);
  f.state.contactsFail = false;
  const rr = f.api.handle({ action: 'retryContacts', token: t });
  assert.equal(rr.created, 1);
  assert.equal(f.tables.Contacts.rows[0]['Google Contact ID'], 'people/c1');
});

test('drive failure returns an error so the phone keeps the entry', () => {
  const f = createFakes();
  const t = login(f.api);
  const ex = newExpo(f.api, t);
  f.state.driveFail = true;
  const e = entry(ex);
  const r = f.api.handle({ action: 'saveEntry', token: t, entry: e });
  assert.equal(r.ok, false);
  assert.equal(f.tables.Contacts.rows.length, 0);
  f.state.driveFail = false;
  assert.equal(f.api.handle({ action: 'saveEntry', token: t, entry: e }).ok, true);
  assert.equal(f.tables.Contacts.rows.length, 1);
});

// ------------------------------------------------------------- duplicates

test('duplicate check matches last 10 digits or email', () => {
  const f = createFakes();
  const t = login(f.api);
  const ex = newExpo(f.api, t);
  f.api.handle({ action: 'saveEntry', token: t, entry: entry(ex) });
  const m1 = f.api.handle({ action: 'checkDuplicate', token: t, mobile: '098765 43210' });
  assert.equal(m1.match.name, 'Rahul Shah');
  assert.equal(m1.match.exhibitionName, 'Aahar');
  assert.equal(m1.match.capturedBy, 'Akshat');
  const m2 = f.api.handle({ action: 'checkDuplicate', token: t, email: 'RAHUL@abc.in' });
  assert.ok(m2.match);
  const m3 = f.api.handle({ action: 'checkDuplicate', token: t, mobile: '9000000000', email: 'x@y.z' });
  assert.equal(m3.match, null);
});

test('save as new records Duplicate Of; update existing merges', () => {
  const f = createFakes();
  const t = login(f.api);
  const ex1 = newExpo(f.api, t);
  const ex2 = newExpo(f.api, t, { name: 'Gulfood', city: 'Dubai', start: '2027-02-10' });
  const first = entry(ex1);
  f.api.handle({ action: 'saveEntry', token: t, entry: first });

  const asNew = f.api.handle({ action: 'saveEntry', token: t, entry: entry(ex2, { fields: { fullName: 'Rahul S', mobile: '+91 98765 43210' } }) });
  assert.equal(asNew.duplicateOf, first.entryId);
  assert.equal(f.tables.Contacts.rows[1]['Duplicate Of'], first.entryId);

  const upd = entry(ex2, { mode: 'update', duplicateOf: first.entryId, notes: 'Met again, wants samples', tags: ['Export'], priority: 'Warm', fields: { mobile: '9876543210', designation: 'Director' } });
  const r = f.api.handle({ action: 'saveEntry', token: t, entry: upd });
  assert.equal(r.action, 'merged');
  assert.equal(f.tables.Contacts.rows.length, 2); // no new row
  const row = f.tables.Contacts.rows[0];
  assert.match(row['Notes'], /Wants 500 hampers\n\[2026-12-02 Gulfood, Buyers, by Akshat\] Met again, wants samples/);
  assert.equal(row['Tags'], 'Bulk, Diwali, Export');
  assert.equal(row['Priority'], 'Hot'); // Warm does not downgrade Hot
  assert.equal(row['Designation'], 'Director'); // empty field filled
  assert.deepEqual(f.calls.labels.at(-1), { id: 'people/c1', names: ['Expo - Gulfood Dubai', 'Expo Buyers'] });
  assert.equal(f.calls.notes.length, 1);
  assert.equal(f.calls.contactsCreate, 2); // first + "save as new"; merge creates none
  // merge is idempotent too
  const again = f.api.handle({ action: 'saveEntry', token: t, entry: upd });
  assert.equal(again.alreadySaved, true);
  assert.equal(f.calls.notes.length, 1);
});

// --------------------------------------------------------- views & admin

test('summary computes counts and cost per lead', () => {
  const f = createFakes();
  const t = login(f.api);
  const ex = newExpo(f.api, t);
  f.api.handle({ action: 'saveEntry', token: t, entry: entry(ex) });
  f.api.handle({ action: 'saveEntry', token: t, entry: entry(ex, { category: 'RESELLER', priority: 'Warm', fields: { fullName: 'B', mobile: '9811111111' } }) });
  f.api.handle({ action: 'saveEntry', token: t, entry: entry(ex, { category: 'VENDOR', priority: 'Cold', fields: { fullName: 'C', mobile: '9822222222' } }) });
  const s = f.api.handle({ action: 'summary', token: t, exhibitionId: ex.id });
  assert.equal(s.total, 3);
  assert.equal(s.byCategory.BUYER, 1);
  assert.equal(s.byCategory.VENDOR, 1);
  assert.equal(s.leads, 2);
  assert.equal(s.costPerLead, 75000);
  assert.equal(s.hotLeads.length, 1);
  const rec = f.api.handle({ action: 'recentEntries', token: t, exhibitionId: ex.id });
  assert.equal(rec.entries[0].name, 'C');
});

test('admin edits templates and tags', () => {
  const f = createFakes();
  const t = login(f.api);
  const r = f.api.handle({ action: 'saveTemplates', token: t, templates: { BUYER: 'Hi {first_name}! {expo}' }, tags: ['Bulk', 'Wedding'] });
  assert.equal(r.templates.BUYER, 'Hi {first_name}! {expo}');
  assert.deepEqual(r.tags, ['Bulk', 'Wedding']);
  const staff = login(f.api, 'Ravi', '4321');
  assert.equal(f.api.handle({ action: 'saveTemplates', token: staff, templates: {} }).error, 'forbidden');
});

test('unknown action and bad input are handled', () => {
  const { api } = createFakes();
  const t = login(api);
  assert.equal(api.handle({ action: 'nope', token: t }).error, 'bad_request');
  assert.equal(api.handle(null).error, 'bad_request');
  assert.equal(api.handle({ action: 'saveEntry', token: t, entry: { entryId: 'x', category: 'ALIEN' } }).error, 'bad_request');
});

// -------------------------------------------------------------- digest

test('follow-up digest picks due and overdue, skips Done', () => {
  const rows = [
    { 'Full Name': 'Due Today', 'Follow-up Date': '2026-12-02', Status: 'New', 'Exhibition Name': 'Aahar', Category: 'Buyers', Mobile: '+919876543210' },
    { 'Full Name': 'Overdue', 'Follow-up Date': '28/11/2026', Status: 'Contacted', 'Exhibition Name': 'Aahar', Category: 'Buyers' },
    { 'Full Name': 'Done one', 'Follow-up Date': '2026-11-01', Status: 'Done', 'Exhibition Name': 'Aahar' },
    { 'Full Name': 'Future', 'Follow-up Date': '2026-12-20', Status: 'New', 'Exhibition Name': 'Gulfood' },
    { 'Full Name': 'Sheet date', 'Follow-up Date': new Date('2026-11-30T18:30:00Z'), Status: '', 'Exhibition Name': 'Gulfood' }
  ];
  const d = EC.buildDigest(rows, '2026-12-02', { brand: 'TGS' });
  assert.equal(d.count, 3);
  assert.match(d.html, /Overdue/);
  assert.match(d.html, /wa\.me\/919876543210/);
  assert.doesNotMatch(d.html, /Done one|Future/);
  assert.equal(EC.toYmd(new Date('2026-11-30T18:30:00Z')), '2026-12-01');
});

// ---------------------------------------------------------------- first run

test('first run: admin chooses PIN and key in the app, only once', () => {
  const f = createFakes({ props: { ADMIN_PIN: '', GEMINI_API_KEY: '' } });
  const api = f.api;
  const tl = api.handle({ action: 'teamList' });
  assert.equal(tl.firstRun, true);
  assert.equal(tl.adminName, 'Akshat');
  // Admin cannot sign in before a PIN exists.
  assert.equal(api.handle({ action: 'login', name: 'Akshat', pin: '' }).ok, false);
  assert.equal(api.handle({ action: 'claimAdmin', pin: '12' }).error, 'bad_request');
  assert.equal(api.handle({ action: 'claimAdmin', pin: '482916', geminiKey: 'nope' }).error, 'bad_request');
  const r = api.handle({ action: 'claimAdmin', pin: '482916', geminiKey: ' AIzaSyTestKey_1234567890abcdef ' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.role, 'Admin');
  assert.equal(f.deps.props.get('ADMIN_PIN'), '482916');
  assert.equal(f.deps.props.get('GEMINI_API_KEY'), 'AIzaSyTestKey_1234567890abcdef');
  // Second claim is refused; normal login works; teamList no longer flags first run.
  assert.equal(api.handle({ action: 'claimAdmin', pin: '111111' }).error, 'already_set');
  assert.equal(api.handle({ action: 'teamList' }).firstRun, undefined);
  const token = login(api, 'Akshat', '482916');
  assert.equal(api.handle({ action: 'bootstrap', token }).geminiSet, true);
});

test('admin can replace the Gemini key; staff cannot', () => {
  const f = createFakes({ props: { GEMINI_API_KEY: '' } });
  const admin = login(f.api);
  assert.equal(f.api.handle({ action: 'bootstrap', token: admin }).geminiSet, false);
  assert.equal(f.api.handle({ action: 'saveGeminiKey', token: admin, key: 'AIzaSyAnother_key_0987654321xyz' }).ok, true);
  assert.equal(f.deps.props.get('GEMINI_API_KEY'), 'AIzaSyAnother_key_0987654321xyz');
  // New-style AI Studio keys start with "AQ." and contain a dot.
  assert.equal(f.api.handle({ action: 'saveGeminiKey', token: admin, key: 'AQ.Ab8RN6_test-key_0123456789abcdefABCDEF' }).ok, true);
  const staff = login(f.api, 'Ravi', '4321');
  assert.equal(f.api.handle({ action: 'saveGeminiKey', token: staff, key: 'AIzaSyAnother_key_0987654321xyz' }).error, 'forbidden');
  assert.equal(f.api.handle({ action: 'bootstrap', token: staff }).geminiSet, undefined);
});
