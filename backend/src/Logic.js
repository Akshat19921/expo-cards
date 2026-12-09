/**
 * Expo Cards - core logic.
 *
 * This file is plain JavaScript that runs in BOTH places:
 *   - Google Apps Script (as a normal script file; it defines the global `EC`)
 *   - Node.js (for local tests and the local mock server; via module.exports)
 *
 * It never touches Google services directly. Everything Google-specific
 * (Sheets, Drive, People API, Gemini over UrlFetch, locks, cache) is passed in
 * as `deps` by Services.gs (real) or dev/fakes.js (in-memory, for tests).
 */
var EC = (function () {
  'use strict';

  // ---------------------------------------------------------------- constants

  var CATEGORIES = [
    { key: 'BUYER', label: 'Buyers', who: 'Visited our stall', extra: 'Interested in',
      msg: 'Thanks for visiting our stall at {expo}. Sharing our catalogue shortly. Happy to help with gifting or bulk orders.' },
    { key: 'VENDOR', label: 'Vendors', who: 'Stalls I visited', extra: 'What they supply',
      msg: 'Great meeting you at your stall at {expo}. Please share your catalogue and price list.' },
    { key: 'RESELLER', label: 'Resellers', who: 'Want to stock or distribute TGS', extra: 'Region / outlet type',
      msg: 'Great meeting you at {expo}. Sharing our reseller catalogue and margins shortly.' },
    { key: 'NETWORK', label: 'Network', who: 'Useful people, no immediate deal', extra: 'Why useful',
      msg: 'Great connecting with you at {expo}. Let us stay in touch.' },
    { key: 'TALENT', label: 'Talent', who: 'Possible hires', extra: 'Role fit',
      msg: 'Nice meeting you at {expo}. Please share your CV on this number.' }
  ];

  var SHEETS = {
    EXHIBITIONS: 'Exhibitions',
    CONTACTS: 'Contacts',
    TEAM: 'Team',
    TEMPLATES: 'Templates',
    SETTINGS: 'Settings',
    LOG: 'Sync Log'
  };

  var HEADERS = {
    Exhibitions: ['Exhibition ID', 'Name', 'City', 'Venue', 'Start Date', 'End Date', 'Stall Cost',
      'Status', 'Drive Folder URL', 'Created By', 'Created At'],
    Contacts: ['Entry ID', 'Saved At', 'Captured By', 'Exhibition ID', 'Exhibition Name', 'Category',
      'Full Name', 'Designation', 'Company', 'Mobile', 'Alt Phone', 'Email', 'Website', 'Address',
      'City', 'State', 'Pincode', 'GSTIN', 'Interest / Offering', 'Tags', 'Priority', 'Follow-up Date',
      'Notes', 'Card Front URL', 'Card Back URL', 'Extra Photo URL', 'Google Contact ID',
      'Duplicate Of', 'Status', 'Sync Note'],
    Team: ['Name', 'PIN', 'Role', 'Active'],
    Templates: ['Category', 'WhatsApp Message'],
    Settings: ['Key', 'Value'],
    'Sync Log': ['Entry ID', 'Time', 'Action', 'Target', 'By']
  };

  var DEFAULT_TAGS = ['Corporate gifting', 'Diwali', 'Bulk', 'Retail', 'Export', 'Hamper', 'Private label', 'Urgent'];

  var DEFAULT_SETTINGS = [
    ['Brand Name', 'The Gourmet Stories'],
    ['My Display Name', ''],
    ['Website', 'thegourmetstories.com'],
    ['Default Country Code', '91'],
    ['Quick Tags', DEFAULT_TAGS.join(', ')],
    ['Digest Hour (IST)', '9'],
    ['Digest Email', ''],
    ['Contact Name With Company', 'Yes']
  ];

  // App field key -> Contacts sheet header
  var FIELD_COLS = {
    fullName: 'Full Name', designation: 'Designation', company: 'Company', mobile: 'Mobile',
    altPhone: 'Alt Phone', email: 'Email', website: 'Website', address: 'Address', city: 'City',
    state: 'State', pincode: 'Pincode', gstin: 'GSTIN', interest: 'Interest / Offering'
  };
  var FIELD_KEYS = Object.keys(FIELD_COLS);

  var PRIORITY_RANK = { Hot: 3, Warm: 2, Cold: 1 };

  // ------------------------------------------------------------------ helpers

  function err(code, message) {
    var e = new Error(message || code);
    e.code = code;
    return e;
  }

  function str(v) {
    if (v === null || v === undefined) return '';
    return String(v).trim();
  }

  /** Clean user/AI text before it goes into the sheet. */
  function clean(v, max) {
    var s = str(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
    // Never let a value act as a spreadsheet formula.
    while (/^[=]/.test(s)) s = s.slice(1);
    return s.slice(0, max || 2000);
  }

  function oneLine(v) {
    return str(v).replace(/\s+/g, ' ');
  }

  function category(v) {
    var s = str(v).toUpperCase();
    for (var i = 0; i < CATEGORIES.length; i++) {
      var c = CATEGORIES[i];
      if (c.key === s || c.label.toUpperCase() === s) return c;
    }
    // allow singular labels ("Buyer")
    for (var j = 0; j < CATEGORIES.length; j++) {
      if (CATEGORIES[j].label.toUpperCase().replace(/S$/, '') === s) return CATEGORIES[j];
    }
    return null;
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /** India Standard Time parts for a Date (IST has no daylight saving). */
  function istParts(d) {
    var t = new Date(d.getTime() + 330 * 60000);
    return {
      y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(),
      hh: t.getUTCHours(), mm: t.getUTCMinutes()
    };
  }

  function ymdIST(d) {
    var p = istParts(d);
    return p.y + '-' + pad2(p.m) + '-' + pad2(p.d);
  }

  function stampIST(d) {
    var p = istParts(d);
    return p.y + '-' + pad2(p.m) + '-' + pad2(p.d) + ' ' + pad2(p.hh) + ':' + pad2(p.mm);
  }

  /** Accepts Date, 'yyyy-mm-dd', 'dd/mm/yyyy', 'dd-mm-yyyy', 'dd.mm.yyyy'. Returns 'yyyy-mm-dd' or ''. */
  function toYmd(v) {
    if (!v) return '';
    if (Object.prototype.toString.call(v) === '[object Date]') {
      return isNaN(v.getTime()) ? '' : ymdIST(v);
    }
    var s = str(v);
    var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return m[1] + '-' + pad2(+m[2]) + '-' + pad2(+m[3]);
    m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
    if (m) return m[3] + '-' + pad2(+m[2]) + '-' + pad2(+m[1]);
    return '';
  }

  function addDaysYmd(ymd, n) {
    var p = ymd.split('-');
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n));
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  function shortId(id) { return str(id).replace(/-/g, '').slice(0, 6); }

  // ------------------------------------------------------------------- phones

  /**
   * Normalize one phone number. Indian numbers without a country code become
   * +91XXXXXXXXXX. Numbers we cannot place are returned as digits.
   */
  function normalizePhone(raw, cc) {
    cc = str(cc).replace(/\D/g, '') || '91';
    var s = str(raw);
    if (!s) return '';
    var hasPlus = /^\+/.test(s);
    var digits = s.replace(/\D/g, '');
    if (!digits) return '';
    if (hasPlus) return '+' + digits;
    if (digits.indexOf('00') === 0 && digits.length > 11) return '+' + digits.slice(2);
    if (digits.length === 10) return '+' + cc + digits;
    if (digits.length === 11 && digits.charAt(0) === '0') return '+' + cc + digits.slice(1);
    if (digits.length === cc.length + 10 && digits.indexOf(cc) === 0) return '+' + digits;
    if (digits.length > 10) return '+' + digits;
    return digits;
  }

  /** Split a string that may hold several numbers ("98xxx / 97xxx, 022-xxxx"). */
  function splitPhones(raw, cc) {
    var parts = str(raw).split(/\s*(?:\/|,|;|\||\bor\b|\n)\s*/i);
    var out = [];
    parts.forEach(function (p) {
      var n = normalizePhone(p, cc);
      if (n && n.replace(/\D/g, '').length >= 6) out.push(n);
    });
    return out;
  }

  function last10(p) {
    var d = str(p).replace(/\D/g, '');
    return d.length >= 10 ? d.slice(-10) : '';
  }

  function isIndianMobile(p) {
    return /^\+91[6-9]\d{9}$/.test(str(p));
  }

  // --------------------------------------------------------------- card data

  var EMPTY_FIELDS = {
    fullName: '', firstName: '', lastName: '', designation: '', company: '', mobile: '',
    altPhone: '', email: '', website: '', address: '', city: '', state: '', pincode: '',
    gstin: '', interest: ''
  };

  var HONORIFICS = /^(mr|mrs|ms|miss|dr|shri|smt|sri|ca|er|prof|adv)\.?$/i;

  function splitName(full) {
    var words = oneLine(full).split(' ').filter(Boolean);
    while (words.length > 1 && HONORIFICS.test(words[0])) words.shift();
    return { first: words[0] || '', last: words.slice(1).join(' ') };
  }

  /**
   * Clean up fields coming from Gemini (snake_case) or from the app (camelCase).
   * Returns camelCase app fields. Never invents anything.
   */
  function normalizeFields(raw, cc) {
    raw = raw || {};
    function pick(a, b) { return oneLine(raw[a] !== undefined ? raw[a] : raw[b]); }
    var f = {
      fullName: pick('fullName', 'full_name'),
      firstName: pick('firstName', 'first_name'),
      lastName: pick('lastName', 'last_name'),
      designation: pick('designation', 'designation'),
      company: pick('company', 'company'),
      mobile: str(raw.mobile),
      altPhone: str(raw.altPhone !== undefined ? raw.altPhone : raw.alt_phone),
      email: pick('email', 'email'),
      website: pick('website', 'website'),
      address: oneLine(raw.address),
      city: pick('city', 'city'),
      state: pick('state', 'state'),
      pincode: pick('pincode', 'pincode'),
      gstin: pick('gstin', 'gstin'),
      interest: oneLine(raw.interest !== undefined ? raw.interest : raw.products_or_services)
    };

    // Names
    if (!f.fullName && (f.firstName || f.lastName)) f.fullName = oneLine(f.firstName + ' ' + f.lastName);
    if (f.fullName && !f.firstName) {
      var sn = splitName(f.fullName);
      f.firstName = sn.first;
      if (!f.lastName) f.lastName = sn.last;
    }

    // Phones: mobile = first Indian mobile; everything else goes to alt.
    var all = splitPhones(f.mobile, cc).concat(splitPhones(f.altPhone, cc));
    var seen = {};
    var uniq = [];
    all.forEach(function (p) {
      var k = last10(p) || p;
      if (!seen[k]) { seen[k] = true; uniq.push(p); }
    });
    var mobileIdx = -1;
    for (var i = 0; i < uniq.length; i++) { if (isIndianMobile(uniq[i])) { mobileIdx = i; break; } }
    if (mobileIdx === -1 && uniq.length && uniq[0].replace(/\D/g, '').length >= 10 && !/^\+91/.test(uniq[0])) {
      mobileIdx = 0; // foreign number: still best guess for "mobile"
    }
    f.mobile = mobileIdx >= 0 ? uniq[mobileIdx] : '';
    f.altPhone = uniq.filter(function (_, j) { return j !== mobileIdx; }).join(', ');

    // Email / website
    var em = f.email.toLowerCase().replace(/^mailto:/, '').replace(/\s+/g, '');
    f.email = em.split(/[,;\/]/)[0] || '';
    f.website = f.website.toLowerCase().replace(/\s+/g, '').replace(/^https?:\/\//, '').replace(/\/$/, '');

    // Pincode / GSTIN
    var pin = f.pincode.replace(/\D/g, '');
    f.pincode = pin.length === 6 ? pin : (f.pincode ? f.pincode : '');
    f.gstin = f.gstin.toUpperCase().replace(/\s+/g, '');

    Object.keys(f).forEach(function (k) { f[k] = clean(f[k], 500); });
    return f;
  }

  /** Copy values from `src` into `target` only where target is empty. */
  function fillEmpty(target, src) {
    var out = {};
    Object.keys(EMPTY_FIELDS).forEach(function (k) {
      var t = str(target && target[k]);
      out[k] = t || str(src && src[k]);
    });
    return out;
  }

  function hasAnyField(f) {
    return ['fullName', 'company', 'mobile', 'email', 'altPhone', 'website'].some(function (k) { return str(f && f[k]); });
  }

  // ------------------------------------------------------------------ Gemini

  var CARD_PROMPT = [
    'You read business (visiting) cards from India. One or two images are given: the front and maybe the back of the SAME card.',
    'Cards may contain Hindi or other Indian-language text; read it but prefer the English version when both exist.',
    'Return JSON with exactly these keys: full_name, first_name, last_name, designation, company, mobile, alt_phone,',
    'email, website, address, city, state, pincode, gstin, products_or_services.',
    'Rules:',
    '- Use an empty string "" for anything not printed on the card. Never guess or invent.',
    '- mobile: the number that looks like an Indian mobile (10 digits starting with 6, 7, 8 or 9). If several, the first one.',
    '- alt_phone: all other phone numbers (landline, second mobile, toll free), separated by ", ".',
    '- If a number has no country code, write it as +91 followed by the 10 digits. Keep other country codes as printed.',
    '- email and website in lowercase. Website without http://.',
    '- address: the full postal address on one line. Also fill city, state and the 6-digit pincode if printed.',
    '- gstin: the 15-character GST number only if printed.',
    '- designation: job title (e.g. Director, Purchase Manager).',
    '- products_or_services: a short phrase of what the company makes or sells, only if printed.',
    '- If the image is not a visiting card or is unreadable, return all fields as "".'
  ].join('\n');

  var CARD_KEYS = ['full_name', 'first_name', 'last_name', 'designation', 'company', 'mobile', 'alt_phone',
    'email', 'website', 'address', 'city', 'state', 'pincode', 'gstin', 'products_or_services'];

  function buildGeminiRequest(images, temperature) {
    var parts = [{ text: CARD_PROMPT }];
    (images || []).forEach(function (img, i) {
      if (!img || !img.data) return;
      parts.push({ text: i === 0 ? 'Front of card:' : 'Back of card:' });
      parts.push({ inline_data: { mime_type: img.mime || 'image/jpeg', data: img.data } });
    });
    var props = {};
    CARD_KEYS.forEach(function (k) { props[k] = { type: 'STRING' }; });
    return {
      contents: [{ role: 'user', parts: parts }],
      generationConfig: {
        temperature: temperature === undefined ? 0 : temperature,
        responseMimeType: 'application/json',
        responseSchema: { type: 'OBJECT', properties: props, required: CARD_KEYS }
      }
    };
  }

  /** Turn a Gemini HTTP response into card fields, or throw a friendly error. */
  function parseGeminiResponse(status, text) {
    var body = null;
    try { body = JSON.parse(text); } catch (e) { body = null; }
    if (status === 429) throw err('quota', 'Card reading limit reached for now. Fields are editable; try again in a minute.');
    if (status === 400 && body && body.error && /api key/i.test(body.error.message || '')) {
      throw err('bad_key', 'The Gemini API key is not valid. Ask the admin to check GEMINI_API_KEY.');
    }
    if (status === 401 || status === 403) throw err('bad_key', 'The Gemini API key is not allowed. Ask the admin to check GEMINI_API_KEY.');
    if (status === 404) throw err('gemini_error', 'Card reading model not found. Ask the admin to update GEMINI_MODEL in Config.gs.');
    if (status >= 500) throw err('gemini_busy', 'Card reading service is busy. Try again shortly.');
    if (status !== 200 || !body) throw err('gemini_error', 'Could not read card (error ' + status + ').');
    var cand = body.candidates && body.candidates[0];
    var partsOut = cand && cand.content && cand.content.parts;
    var out = '';
    (partsOut || []).forEach(function (p) { if (p.text && !p.thought) out += p.text; });
    if (!out) throw err('card_unreadable', 'Could not read card. Please type the details.');
    var data;
    try { data = JSON.parse(out); } catch (e2) { throw err('card_unreadable', 'Could not read card. Please type the details.'); }
    return data;
  }

  // --------------------------------------------------------------- templates

  function defaultTemplate(catKey) {
    var c = category(catKey) || CATEGORIES[0];
    return 'Hi {first_name}, this is {my_name} from {brand}. ' + c.msg + ' {website}';
  }

  function fillTemplate(tpl, vars) {
    var s = str(tpl).replace(/\{(\w+)\}/g, function (_, k) {
      var v = vars && vars[k];
      return v === undefined || v === null ? '' : String(v);
    });
    return s.replace(/[ \t]+/g, ' ').replace(/ +([,.!?])/g, '$1').replace(/\bHi,/, 'Hi,').trim();
  }

  function firstNameOf(f) {
    if (str(f && f.firstName)) return str(f.firstName);
    return splitName(f && f.fullName).first;
  }

  function waLink(phone, text) {
    var d = str(phone).replace(/\D/g, '');
    return 'https://wa.me/' + d + (text ? '?text=' + encodeURIComponent(text) : '');
  }

  // ---------------------------------------------------------------- contacts

  function contactNote(f, meta) {
    var parts = [meta.categoryLabel, 'Met at ' + [meta.expoName, meta.expoCity].filter(Boolean).join(', ') + ' on ' + meta.date];
    if (str(f.interest)) parts.push('Interest: ' + f.interest);
    if (str(meta.priority)) parts.push('Priority: ' + meta.priority);
    if (str(meta.followUp)) parts.push('Follow up: ' + meta.followUp);
    if (meta.tags && meta.tags.length) parts.push('Tags: ' + meta.tags.join(', '));
    if (str(meta.notes)) parts.push('Notes: ' + oneLine(meta.notes));
    parts.push('Captured by: ' + meta.capturedBy);
    return parts.join(' | ');
  }

  function contactLabels(meta) {
    return [oneLine('Expo - ' + meta.expoName + ' ' + (meta.expoCity || '')), 'Expo ' + meta.categoryLabel];
  }

  /** People API Person resource for createContact. */
  function buildPerson(f, meta, opts) {
    var first = str(f.firstName);
    var last = str(f.lastName);
    if (!first && !last && f.fullName) { var sn = splitName(f.fullName); first = sn.first; last = sn.last; }
    if (!first && !last) first = str(f.company) || 'Unknown';
    else if (opts && opts.nameWithCompany && str(f.company)) last = oneLine(last + ' (' + f.company + ')');
    var p = { names: [{ givenName: first, familyName: last }] };
    if (f.company || f.designation) p.organizations = [{ name: str(f.company), title: str(f.designation) }];
    var phones = [];
    if (f.mobile) phones.push({ value: f.mobile, type: 'mobile' });
    str(f.altPhone).split(/\s*,\s*/).filter(Boolean).forEach(function (n) { phones.push({ value: n, type: 'work' }); });
    if (phones.length) p.phoneNumbers = phones;
    if (f.email) p.emailAddresses = [{ value: f.email, type: 'work' }];
    if (f.website) p.urls = [{ value: f.website, type: 'work' }];
    if (f.address || f.city || f.state || f.pincode) {
      p.addresses = [{ streetAddress: str(f.address), city: str(f.city), region: str(f.state),
        postalCode: str(f.pincode), country: 'India', type: 'work' }];
    }
    p.biographies = [{ value: contactNote(f, meta), contentType: 'TEXT_PLAIN' }];
    return p;
  }

  // --------------------------------------------------------------- follow-ups

  function followupsDue(rows, todayYmd) {
    var out = [];
    rows.forEach(function (r) {
      var st = str(r['Status']).toLowerCase();
      if (st === 'done') return;
      var due = toYmd(r['Follow-up Date']);
      if (!due || due > todayYmd) return;
      out.push(r);
    });
    out.sort(function (a, b) { return toYmd(a['Follow-up Date']) < toYmd(b['Follow-up Date']) ? -1 : 1; });
    return out;
  }

  function escapeHtml(s) {
    return str(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function buildDigest(rows, todayYmd, settings) {
    var due = followupsDue(rows, todayYmd);
    var groups = {};
    var order = [];
    due.forEach(function (r) {
      var g = str(r['Exhibition Name']) || 'No exhibition';
      if (!groups[g]) { groups[g] = []; order.push(g); }
      groups[g].push(r);
    });
    var html = ['<div style="font-family:Arial,sans-serif;color:#3B2414">',
      '<h2 style="margin:0 0 8px">Follow-ups for ' + escapeHtml(todayYmd) + '</h2>',
      '<p style="margin:0 0 16px">' + due.length + ' contact(s) due today or overdue. Mark Status "Done" in the sheet to stop reminders.</p>'];
    order.forEach(function (g) {
      html.push('<h3 style="margin:16px 0 6px;color:#8A6A2F">' + escapeHtml(g) + ' (' + groups[g].length + ')</h3><ul style="padding-left:18px">');
      groups[g].forEach(function (r) {
        var d = toYmd(r['Follow-up Date']);
        var overdue = d < todayYmd ? ' <b style="color:#B3261E">overdue since ' + d + '</b>' : '';
        var name = str(r['Full Name']) || str(r['Company']) || '(no name)';
        var first = splitName(r['Full Name']).first;
        var phone = str(r['Mobile']);
        var wa = phone ? ' &middot; <a href="' + escapeHtml(waLink(phone, 'Hi ' + first + ', ')) + '">WhatsApp</a>' : '';
        var call = phone ? ' &middot; <a href="tel:' + escapeHtml(phone) + '">' + escapeHtml(phone) + '</a>' : '';
        html.push('<li style="margin-bottom:8px"><b>' + escapeHtml(name) + '</b>' +
          (r['Company'] && r['Full Name'] ? ' (' + escapeHtml(r['Company']) + ')' : '') +
          ' &middot; ' + escapeHtml(r['Category']) + (r['Priority'] ? ' &middot; ' + escapeHtml(r['Priority']) : '') +
          overdue + call + wa +
          (r['Notes'] ? '<br><span style="color:#6b5a4a">' + escapeHtml(String(r['Notes']).slice(0, 200)) + '</span>' : '') +
          '</li>');
      });
      html.push('</ul>');
    });
    html.push('<p style="color:#8a7a6a;font-size:12px">Sent by Expo Cards for ' + escapeHtml(settings && settings.brand) + '.</p></div>');
    return { count: due.length, subject: 'Expo Cards: ' + due.length + ' follow-up(s) due ' + todayYmd, html: html.join('') };
  }

  // ------------------------------------------------------------------ the API

  /**
   * deps = {
   *   db: { table(name) -> { all(), append(obj), update(rowNum, partial) } }   rows carry _row
   *   drive: { ensureExpoFolder(name) -> url, saveImage(expoFolderUrl, subfolder, fileName, b64, mime) -> url }
   *   contacts: { create(person) -> resourceName, addToLabels(resourceName, names[]), appendNote(resourceName, text) }
   *   readCard(images[]) -> raw fields (throws err with code on failure)
   *   hmac(str) -> string, b64e(str) -> string, b64d(str) -> string
   *   props: { get(key), set(key, value) }    cache: { get(k), put(k, v, sec), remove(k) }
   *   withLock(fn)    now() -> Date    uuid() -> string
   * }
   */
  function createApi(d) {
    var TOKEN_DAYS = 30;

    function table(name) { return d.db.table(name); }

    function settings() {
      var map = {};
      table(SHEETS.SETTINGS).all().forEach(function (r) { map[str(r['Key'])] = str(r['Value']); });
      DEFAULT_SETTINGS.forEach(function (kv) { if (!(kv[0] in map)) map[kv[0]] = kv[1]; });
      var tags = (map['Quick Tags'] || '').split(',').map(str).filter(Boolean);
      return {
        brand: map['Brand Name'],
        myName: map['My Display Name'] || str(d.props.get('ADMIN_NAME')),
        website: map['Website'],
        countryCode: map['Default Country Code'] || '91',
        tags: tags,
        digestHour: parseInt(map['Digest Hour (IST)'], 10) || 9,
        digestEmail: map['Digest Email'],
        nameWithCompany: !/^(no|false|off|0)$/i.test(map['Contact Name With Company'] || 'Yes')
      };
    }

    function templates() {
      var out = {};
      CATEGORIES.forEach(function (c) { out[c.key] = defaultTemplate(c.key); });
      table(SHEETS.TEMPLATES).all().forEach(function (r) {
        var c = category(r['Category']);
        if (c && str(r['WhatsApp Message'])) out[c.key] = str(r['WhatsApp Message']);
      });
      return out;
    }

    function isActive(v) {
      var s = str(v).toLowerCase();
      return s === '' || s === 'yes' || s === 'true' || s === 'y' || s === 'active' || s === '1';
    }

    function team() {
      return table(SHEETS.TEAM).all().filter(function (r) { return str(r['Name']) && isActive(r['Active']); });
    }

    function findMember(name) {
      var n = str(name).toLowerCase();
      var list = team();
      for (var i = 0; i < list.length; i++) if (str(list[i]['Name']).toLowerCase() === n) return list[i];
      return null;
    }

    function roleOf(member) {
      return /admin/i.test(str(member['Role'])) ? 'Admin' : 'Staff';
    }

    // ---- auth

    function makeToken(name, role) {
      var payload = d.b64e(JSON.stringify({ n: name, r: role, e: d.now().getTime() + TOKEN_DAYS * 86400000 }));
      return payload + '.' + d.hmac(payload);
    }

    function verifyToken(token) {
      var t = str(token);
      var i = t.lastIndexOf('.');
      if (i < 1) throw err('auth', 'Please sign in again.');
      var payload = t.slice(0, i);
      if (d.hmac(payload) !== t.slice(i + 1)) throw err('auth', 'Please sign in again.');
      var data;
      try { data = JSON.parse(d.b64d(payload)); } catch (e) { throw err('auth', 'Please sign in again.'); }
      if (!data || !data.n || !data.e || data.e < d.now().getTime()) throw err('auth', 'Your sign-in expired. Please sign in again.');
      var m = findMember(data.n);
      if (!m) throw err('auth', 'Your access was removed. Ask the admin.');
      return { name: str(m['Name']), role: roleOf(m) };
    }

    function login(req) {
      var name = str(req.name);
      var pin = str(req.pin);
      if (!name || !pin) throw err('bad_request', 'Pick your name and enter your PIN.');
      var failKey = 'fail:' + name.toLowerCase();
      var fails = parseInt(d.cache.get(failKey) || '0', 10);
      if (fails >= 5) throw err('locked', 'Too many wrong PINs. Wait 15 minutes and try again.');
      var m = findMember(name);
      var ok = false;
      if (m) {
        var sheetPin = str(m['PIN']);
        if (sheetPin && sheetPin === pin) ok = true;
        var adminName = str(d.props.get('ADMIN_NAME')).toLowerCase();
        var adminPin = str(d.props.get('ADMIN_PIN'));
        if (!ok && adminName && adminName === str(m['Name']).toLowerCase() && adminPin && adminPin === pin) ok = true;
      }
      if (!ok) {
        d.cache.put(failKey, String(fails + 1), 900);
        throw err('bad_pin', 'Wrong name or PIN.');
      }
      d.cache.remove(failKey);
      var role = roleOf(m);
      return { token: makeToken(str(m['Name']), role), name: str(m['Name']), role: role };
    }

    // ---- first run: the admin chooses a PIN (and pastes the Gemini key) in the app,
    // so nobody has to type secrets into the Apps Script settings page.

    function adminPinSet() { return /^\d{4,6}$/.test(str(d.props.get('ADMIN_PIN'))); }

    function cleanKey(k) {
      var key = str(k).replace(/\s+/g, '');
      if (!/^[A-Za-z0-9_\-]{20,200}$/.test(key)) throw err('bad_request', 'That does not look like a Gemini API key. It usually starts with AIza.');
      return key;
    }

    function claimAdmin(req) {
      var pin = str(req.pin);
      if (!/^\d{4,6}$/.test(pin)) throw err('bad_request', 'Choose a PIN of 4 to 6 digits.');
      var key = str(req.geminiKey) ? cleanKey(req.geminiKey) : '';
      var adminName = str(d.props.get('ADMIN_NAME'));
      if (!adminName) throw err('not_setup', 'The server is not set up yet. Add ADMIN_NAME and run setup.');
      return d.withLock(function () {
        // Only possible once: after a PIN exists, the admin signs in normally.
        if (adminPinSet()) throw err('already_set', 'The admin PIN is already set. Sign in with it.');
        var m = findMember(adminName);
        if (!m) throw err('not_setup', 'The server is not set up yet. Run setup.');
        d.props.set('ADMIN_PIN', pin);
        if (key) d.props.set('GEMINI_API_KEY', key);
        if (d.log) d.log('Admin PIN set from the app' + (key ? ' (with Gemini key)' : ''));
        return { token: makeToken(str(m['Name']), 'Admin'), name: str(m['Name']), role: 'Admin' };
      });
    }

    function saveGeminiKey(req, user) {
      requireAdmin(user);
      d.props.set('GEMINI_API_KEY', cleanKey(req.key));
      return { geminiSet: true };
    }

    function requireAdmin(user) {
      if (user.role !== 'Admin') throw err('forbidden', 'Only the admin can do this.');
    }

    // ---- exhibitions

    function exhibitionRows() { return table(SHEETS.EXHIBITIONS).all(); }

    function findExhibition(id) {
      var rows = exhibitionRows();
      for (var i = 0; i < rows.length; i++) if (str(rows[i]['Exhibition ID']) === str(id)) return rows[i];
      return null;
    }

    function expoOut(r, counts) {
      var id = str(r['Exhibition ID']);
      var c = (counts && counts[id]) || { today: 0, total: 0 };
      return {
        id: id, name: str(r['Name']), city: str(r['City']), venue: str(r['Venue']),
        start: toYmd(r['Start Date']), end: toYmd(r['End Date']), stallCost: str(r['Stall Cost']),
        status: /closed/i.test(str(r['Status'])) ? 'Closed' : 'Active',
        folderUrl: str(r['Drive Folder URL']), today: c.today, total: c.total
      };
    }

    function expoFolderName(name, city, start) {
      var ym = (toYmd(start) || ymdIST(d.now())).slice(0, 7);
      return [oneLine(name), oneLine(city), ym].filter(Boolean).join(' - ').replace(/[\/\\]/g, '-');
    }

    function saveExhibition(req, user) {
      requireAdmin(user);
      var x = req.exhibition || {};
      var name = clean(x.name, 120);
      if (!name) throw err('bad_request', 'Exhibition name is required.');
      var data = {
        'Name': name, 'City': clean(x.city, 80), 'Venue': clean(x.venue, 160),
        'Start Date': toYmd(x.start), 'End Date': toYmd(x.end),
        'Stall Cost': clean(x.stallCost, 20).replace(/[^\d.]/g, ''),
        'Status': /closed/i.test(str(x.status)) ? 'Closed' : 'Active'
      };
      if (x.id) {
        var row = findExhibition(x.id);
        if (!row) throw err('not_found', 'Exhibition not found.');
        return d.withLock(function () {
          table(SHEETS.EXHIBITIONS).update(row._row, data);
          var merged = {};
          Object.keys(row).forEach(function (k) { merged[k] = row[k]; });
          Object.keys(data).forEach(function (k) { merged[k] = data[k]; });
          return { exhibition: expoOut(merged) };
        });
      }
      var now = d.now();
      var ymd = ymdIST(now).replace(/-/g, '').slice(0, 6);
      data['Exhibition ID'] = 'EX-' + ymd + '-' + shortId(d.uuid()).slice(0, 4).toUpperCase();
      data['Drive Folder URL'] = d.drive.ensureExpoFolder(expoFolderName(data['Name'], data['City'], data['Start Date']));
      data['Created By'] = user.name;
      data['Created At'] = stampIST(now);
      d.withLock(function () { table(SHEETS.EXHIBITIONS).append(data); });
      return { exhibition: expoOut(data) };
    }

    function ensureExpoFolderUrl(ex) {
      if (str(ex['Drive Folder URL'])) return str(ex['Drive Folder URL']);
      var url = d.drive.ensureExpoFolder(expoFolderName(ex['Name'], ex['City'], ex['Start Date']));
      table(SHEETS.EXHIBITIONS).update(ex._row, { 'Drive Folder URL': url });
      ex['Drive Folder URL'] = url;
      return url;
    }

    // ---- contacts sheet

    function contactRows() { return table(SHEETS.CONTACTS).all(); }

    function countsByExpo(rows) {
      var today = ymdIST(d.now());
      var out = {};
      rows.forEach(function (r) {
        var id = str(r['Exhibition ID']);
        if (!out[id]) out[id] = { today: 0, total: 0 };
        out[id].total++;
        if (str(r['Saved At']).slice(0, 10) === today) out[id].today++;
      });
      return out;
    }

    function rowSummary(r) {
      var c = category(r['Category']);
      return {
        entryId: str(r['Entry ID']), savedAt: str(r['Saved At']), capturedBy: str(r['Captured By']),
        exhibitionId: str(r['Exhibition ID']), exhibitionName: str(r['Exhibition Name']),
        category: c ? c.key : str(r['Category']), name: str(r['Full Name']), company: str(r['Company']),
        designation: str(r['Designation']), mobile: str(r['Mobile']), email: str(r['Email']),
        priority: str(r['Priority']), followUp: toYmd(r['Follow-up Date']), status: str(r['Status']) || 'New'
      };
    }

    function findDuplicate(rows, mobile, email, altPhone, excludeId) {
      var keys = {};
      [mobile].concat(str(altPhone).split(/\s*,\s*/)).forEach(function (p) { var k = last10(p); if (k) keys[k] = true; });
      var em = str(email).toLowerCase();
      if (!Object.keys(keys).length && !em) return null;
      for (var i = rows.length - 1; i >= 0; i--) {
        var r = rows[i];
        if (excludeId && str(r['Entry ID']) === excludeId) continue;
        var hit = false;
        [r['Mobile']].concat(str(r['Alt Phone']).split(/\s*,\s*/)).forEach(function (p) {
          var k = last10(p);
          if (k && keys[k]) hit = true;
        });
        if (!hit && em && str(r['Email']).toLowerCase() === em) hit = true;
        if (hit) return r;
      }
      return null;
    }

    function findLog(entryId) {
      var rows = table(SHEETS.LOG).all();
      for (var i = rows.length - 1; i >= 0; i--) if (str(rows[i]['Entry ID']) === entryId) return rows[i];
      return null;
    }

    function findRowByEntry(rows, entryId) {
      for (var i = rows.length - 1; i >= 0; i--) if (str(rows[i]['Entry ID']) === entryId) return rows[i];
      return null;
    }

    // ---- card reading

    function readImages(images, cc) {
      var imgs = (images || []).filter(function (x) { return x && x.data; }).slice(0, 2);
      if (!imgs.length) throw err('bad_request', 'No card photo.');
      var raw = d.readCard(imgs);
      var f = normalizeFields(raw, cc);
      if (!hasAnyField(f)) throw err('card_unreadable', 'Could not read card. Please type the details or retake the photo.');
      return f;
    }

    function readCardAction(req) {
      var s = settings();
      return { fields: readImages(req.images, s.countryCode) };
    }

    // ---- save entry

    function sanitizeEntry(e, s) {
      var cat = category(e.category);
      if (!cat) throw err('bad_request', 'Pick a category.');
      var f = normalizeFields(e.fields || {}, s.countryCode);
      var pr = str(e.priority);
      var tags = (Array.isArray(e.tags) ? e.tags : str(e.tags).split(',')).map(function (t) { return clean(t, 40); }).filter(Boolean);
      return {
        entryId: clean(e.entryId, 64),
        exhibitionId: clean(e.exhibitionId, 64),
        exhibitionName: clean(e.exhibitionName, 160),
        cat: cat,
        fields: f,
        priority: PRIORITY_RANK[pr] ? pr : '',
        followUp: toYmd(e.followUp),
        tags: tags,
        notes: clean(e.notes, 3000),
        images: e.images || {},
        autoRead: !!e.autoRead,
        mode: e.mode === 'update' ? 'update' : 'new',
        duplicateOf: clean(e.duplicateOf, 64)
      };
    }

    function imageName(f, side, entryId) {
      var base = oneLine(f.fullName || f.company || 'Card').replace(/[\/\\:*?"<>|]/g, '').slice(0, 60);
      return base + ' - ' + side + ' - ' + shortId(entryId) + '.jpg';
    }

    function uploadImages(e, folderUrl) {
      var urls = { front: '', back: '', extra: '' };
      ['front', 'back', 'extra'].forEach(function (side) {
        var img = e.images[side];
        if (img && img.data) {
          urls[side] = d.drive.saveImage(folderUrl, e.cat.label, imageName(e.fields, side, e.entryId), img.data, img.mime || 'image/jpeg');
        }
      });
      return urls;
    }

    function saveEntry(req, user) {
      var s = settings();
      var e = sanitizeEntry(req.entry || {}, s);
      if (!e.entryId) throw err('bad_request', 'Missing entry id.');
      var inflightKey = 'inflight:' + e.entryId;

      // 1) Idempotency: if this entry was already saved, return the earlier result.
      var early = d.withLock(function () {
        var log = findLog(e.entryId);
        if (log) return { already: log };
        if (d.cache.get(inflightKey)) return { busy: true };
        d.cache.put(inflightKey, '1', 300);
        return {};
      });
      if (early.already) {
        var prev = findRowByEntry(contactRows(), str(early.already['Target']) || e.entryId);
        return {
          entryId: e.entryId, alreadySaved: true, action: str(early.already['Action']),
          contactId: prev ? str(prev['Google Contact ID']) : '', fields: prev ? rowFields(prev) : e.fields
        };
      }
      if (early.busy) throw err('busy', 'This card is being saved right now. It will retry.');

      try {
        return saveEntryInner(e, s, user);
      } finally {
        d.cache.remove(inflightKey);
      }
    }

    function rowFields(r) {
      var f = {};
      FIELD_KEYS.forEach(function (k) { f[k] = str(r[FIELD_COLS[k]]); });
      var sn = splitName(f.fullName);
      f.firstName = sn.first; f.lastName = sn.last;
      return f;
    }

    function saveEntryInner(e, s, user) {
      var notes = [];
      var readFailed = false;

      // 2) Card reading for entries captured offline.
      if (e.autoRead && e.images.front && e.images.front.data) {
        try {
          var read = readImages([e.images.front, e.images.back], s.countryCode);
          var keepInterest = e.cat.key === 'VENDOR' ? read.interest : '';
          read.interest = keepInterest;
          e.fields = fillEmpty(e.fields, read);
        } catch (x) {
          readFailed = true;
          notes.push('Could not read card: ' + (x.message || x));
        }
      }

      var ex = e.exhibitionId ? findExhibition(e.exhibitionId) : null;
      var expoName = ex ? str(ex['Name']) : (e.exhibitionName || 'No exhibition');
      var expoCity = ex ? str(ex['City']) : '';
      var folderUrl = ex ? ensureExpoFolderUrl(ex) : d.drive.ensureExpoFolder('No exhibition');
      var now = d.now();
      var rows = contactRows();

      // 3) "Update existing" path: merge into the earlier row + contact.
      if (e.mode === 'update' && e.duplicateOf) {
        var target = findRowByEntry(rows, e.duplicateOf);
        if (target) return mergeIntoExisting(e, s, user, target, folderUrl, expoName, expoCity, now, notes);
        notes.push('Original entry ' + e.duplicateOf + ' not found, saved as new');
      }

      var dup = findDuplicate(rows, e.fields.mobile, e.fields.email, e.fields.altPhone, null);
      var duplicateOf = e.mode === 'new' && dup ? str(dup['Entry ID']) : '';

      // 4) Images to Drive (throws on failure so the phone keeps the entry and retries).
      var urls = uploadImages(e, folderUrl);

      // 5) Sheet row (under lock), then log for idempotency.
      var row = {
        'Entry ID': e.entryId, 'Saved At': stampIST(now), 'Captured By': user.name,
        'Exhibition ID': e.exhibitionId, 'Exhibition Name': expoName, 'Category': e.cat.label,
        'Tags': e.tags.join(', '), 'Priority': e.priority, 'Follow-up Date': e.followUp, 'Notes': e.notes,
        'Card Front URL': urls.front, 'Card Back URL': urls.back, 'Extra Photo URL': urls.extra,
        'Google Contact ID': '', 'Duplicate Of': duplicateOf, 'Status': 'New',
        'Sync Note': notes.join('; ')
      };
      FIELD_KEYS.forEach(function (k) { row[FIELD_COLS[k]] = e.fields[k]; });
      var rowNum = d.withLock(function () {
        var n = table(SHEETS.CONTACTS).append(row);
        table(SHEETS.LOG).append({ 'Entry ID': e.entryId, 'Time': stampIST(now), 'Action': 'saved', 'Target': e.entryId, 'By': user.name });
        return n;
      });

      // 6) Google Contact. A failure here never loses the row; it is noted for retry.
      var contactId = '';
      var meta = {
        categoryLabel: e.cat.label, expoName: expoName, expoCity: expoCity, date: ymdIST(now),
        priority: e.priority, followUp: e.followUp, tags: e.tags, notes: e.notes, capturedBy: user.name
      };
      if (hasAnyField(e.fields)) {
        try {
          contactId = d.contacts.create(buildPerson(e.fields, meta, { nameWithCompany: s.nameWithCompany }));
          try { d.contacts.addToLabels(contactId, contactLabels(meta)); } catch (le) { notes.push('Label error: ' + (le.message || le)); }
        } catch (ce) {
          notes.push('Contact not created: ' + (ce.message || ce));
        }
      } else {
        notes.push('No details yet, contact not created');
      }
      table(SHEETS.CONTACTS).update(rowNum, { 'Google Contact ID': contactId, 'Sync Note': notes.join('; ') });

      return {
        entryId: e.entryId, action: 'saved', contactId: contactId, duplicateOf: duplicateOf,
        syncNote: notes.join('; '), readFailed: readFailed, fields: e.fields
      };
    }

    function mergeIntoExisting(e, s, user, target, folderUrl, expoName, expoCity, now, notes) {
      var urls = uploadImages(e, folderUrl);
      var stamp = ymdIST(now);
      var line = '[' + stamp + ' ' + expoName + ', ' + e.cat.label + ', by ' + user.name + '] ' +
        (e.notes || 'Met again') + (urls.front ? ' (card: ' + urls.front + ')' : '');
      var oldNotes = str(target['Notes']);
      var patch = { 'Notes': oldNotes ? oldNotes + '\n' + line : line };
      // Fill empty fields with anything new.
      FIELD_KEYS.forEach(function (k) {
        if (!str(target[FIELD_COLS[k]]) && e.fields[k]) patch[FIELD_COLS[k]] = e.fields[k];
      });
      var tagSet = {};
      str(target['Tags']).split(/\s*,\s*/).concat(e.tags).forEach(function (t) { if (t) tagSet[t] = true; });
      patch['Tags'] = Object.keys(tagSet).join(', ');
      if (e.priority && (PRIORITY_RANK[e.priority] || 0) >= (PRIORITY_RANK[str(target['Priority'])] || 0)) patch['Priority'] = e.priority;
      if (e.followUp) patch['Follow-up Date'] = e.followUp;
      if (str(target['Status']).toLowerCase() === 'done' && e.followUp) patch['Status'] = 'New';

      d.withLock(function () {
        table(SHEETS.CONTACTS).update(target._row, patch);
        table(SHEETS.LOG).append({ 'Entry ID': e.entryId, 'Time': stampIST(now), 'Action': 'merged', 'Target': str(target['Entry ID']), 'By': user.name });
      });

      var contactId = str(target['Google Contact ID']);
      var meta = {
        categoryLabel: e.cat.label, expoName: expoName, expoCity: expoCity, date: stamp,
        priority: e.priority, followUp: e.followUp, tags: e.tags, notes: e.notes, capturedBy: user.name
      };
      var merged = rowFields(target);
      FIELD_KEYS.forEach(function (k) { if (patch[FIELD_COLS[k]]) merged[k] = patch[FIELD_COLS[k]]; });
      try {
        if (contactId) {
          d.contacts.appendNote(contactId, contactNote(merged, meta));
        } else {
          contactId = d.contacts.create(buildPerson(merged, meta, { nameWithCompany: s.nameWithCompany }));
          table(SHEETS.CONTACTS).update(target._row, { 'Google Contact ID': contactId });
        }
        d.contacts.addToLabels(contactId, contactLabels(meta));
      } catch (ce) {
        notes.push('Contact not updated: ' + (ce.message || ce));
        var sn = str(target['Sync Note']);
        table(SHEETS.CONTACTS).update(target._row, { 'Sync Note': (sn ? sn + '; ' : '') + notes.join('; ') });
      }
      return {
        entryId: e.entryId, action: 'merged', mergedInto: str(target['Entry ID']), contactId: contactId,
        syncNote: notes.join('; '), fields: merged
      };
    }

    // ---- retry contacts that failed earlier

    function retryContacts(limit) {
      var s = settings();
      var rows = contactRows();
      var done = 0, failed = 0;
      var expos = {};
      exhibitionRows().forEach(function (x) { expos[str(x['Exhibition ID'])] = x; });
      for (var i = 0; i < rows.length && done + failed < (limit || 50); i++) {
        var r = rows[i];
        if (str(r['Google Contact ID'])) continue;
        var f = rowFields(r);
        if (!hasAnyField(f)) continue;
        var ex = expos[str(r['Exhibition ID'])];
        var cat = category(r['Category']) || CATEGORIES[0];
        var meta = {
          categoryLabel: cat.label, expoName: str(r['Exhibition Name']), expoCity: ex ? str(ex['City']) : '',
          date: str(r['Saved At']).slice(0, 10), priority: str(r['Priority']), followUp: toYmd(r['Follow-up Date']),
          tags: str(r['Tags']).split(/\s*,\s*/).filter(Boolean), notes: str(r['Notes']), capturedBy: str(r['Captured By'])
        };
        try {
          var id = d.contacts.create(buildPerson(f, meta, { nameWithCompany: s.nameWithCompany }));
          try { d.contacts.addToLabels(id, contactLabels(meta)); } catch (le) { /* labels can be fixed later */ }
          table(SHEETS.CONTACTS).update(r._row, { 'Google Contact ID': id, 'Sync Note': 'Contact created on retry ' + ymdIST(d.now()) });
          done++;
        } catch (x) {
          table(SHEETS.CONTACTS).update(r._row, { 'Sync Note': 'Contact retry failed: ' + (x.message || x) });
          failed++;
        }
      }
      return { created: done, failed: failed };
    }

    // ---- read-only views

    function bootstrap(user) {
      var rows = contactRows();
      var counts = countsByExpo(rows);
      var expos = exhibitionRows().map(function (r) { return expoOut(r, counts); })
        .filter(function (x) { return x.id && (user.role === 'Admin' || x.status === 'Active'); });
      expos.sort(function (a, b) { return (b.start || '') < (a.start || '') ? -1 : 1; });
      var s = settings();
      return {
        user: user,
        settings: { brand: s.brand, website: s.website, myName: s.myName, countryCode: s.countryCode, tags: s.tags },
        categories: CATEGORIES.map(function (c) { return { key: c.key, label: c.label, who: c.who, extra: c.extra }; }),
        templates: templates(),
        exhibitions: expos,
        geminiSet: user.role === 'Admin' ? !!str(d.props.get('GEMINI_API_KEY')) : undefined,
        serverTime: d.now().toISOString()
      };
    }

    function recentEntries(req) {
      var id = str(req.exhibitionId);
      var limit = Math.min(parseInt(req.limit, 10) || 30, 200);
      var rows = contactRows().filter(function (r) { return !id || str(r['Exhibition ID']) === id; });
      return { entries: rows.slice(-limit).reverse().map(rowSummary) };
    }

    function summary(req) {
      var id = str(req.exhibitionId);
      var ex = findExhibition(id);
      var rows = contactRows().filter(function (r) { return str(r['Exhibition ID']) === id; });
      var byCategory = {}, byPriority = { Hot: 0, Warm: 0, Cold: 0 }, byCapturer = {};
      CATEGORIES.forEach(function (c) { byCategory[c.key] = 0; });
      var today = ymdIST(d.now());
      var todayCount = 0;
      rows.forEach(function (r) {
        var c = category(r['Category']);
        if (c) byCategory[c.key]++;
        var p = str(r['Priority']);
        if (byPriority[p] !== undefined) byPriority[p]++;
        var who = str(r['Captured By']) || '?';
        byCapturer[who] = (byCapturer[who] || 0) + 1;
        if (str(r['Saved At']).slice(0, 10) === today) todayCount++;
      });
      var hot = rows.filter(function (r) { return str(r['Priority']) === 'Hot'; }).reverse().slice(0, 25).map(rowSummary);
      var cost = ex ? parseFloat(str(ex['Stall Cost'])) : NaN;
      var leads = byCategory.BUYER + byCategory.RESELLER;
      return {
        exhibition: ex ? expoOut(ex) : null, total: rows.length, today: todayCount,
        byCategory: byCategory, byPriority: byPriority, byCapturer: byCapturer, hotLeads: hot,
        stallCost: isNaN(cost) ? null : cost,
        leads: leads,
        costPerLead: !isNaN(cost) && leads ? Math.round(cost / leads) : null,
        costPerContact: !isNaN(cost) && rows.length ? Math.round(cost / rows.length) : null
      };
    }

    function checkDuplicate(req) {
      var s = settings();
      var mobile = normalizePhone(req.mobile, s.countryCode);
      var alt = splitPhones(req.altPhone, s.countryCode).join(', ');
      var r = findDuplicate(contactRows(), mobile, req.email, alt, str(req.excludeEntryId));
      return { match: r ? rowSummary(r) : null };
    }

    function saveTemplates(req, user) {
      requireAdmin(user);
      return d.withLock(function () {
        if (req.templates) {
          var t = table(SHEETS.TEMPLATES);
          var rows = t.all();
          CATEGORIES.forEach(function (c) {
            var msg = req.templates[c.key];
            if (msg === undefined) return;
            msg = clean(msg, 1000);
            var row = null;
            rows.forEach(function (r) { var rc = category(r['Category']); if (rc && rc.key === c.key) row = r; });
            if (row) t.update(row._row, { 'WhatsApp Message': msg });
            else t.append({ 'Category': c.label, 'WhatsApp Message': msg });
          });
        }
        if (req.tags) {
          var st = table(SHEETS.SETTINGS);
          var tagStr = (Array.isArray(req.tags) ? req.tags : []).map(function (x) { return clean(x, 40); }).filter(Boolean).join(', ');
          var found = null;
          st.all().forEach(function (r) { if (str(r['Key']) === 'Quick Tags') found = r; });
          if (found) st.update(found._row, { 'Value': tagStr });
          else st.append({ 'Key': 'Quick Tags', 'Value': tagStr });
        }
        return { templates: templates(), tags: settings().tags };
      });
    }

    // ---- router

    function route(req) {
      var a = str(req.action);
      if (a === 'ping') return { pong: true, time: d.now().toISOString() };
      if (a === 'teamList') {
        var out = { names: team().map(function (m) { return str(m['Name']); }) };
        if (!adminPinSet()) { out.firstRun = true; out.adminName = str(d.props.get('ADMIN_NAME')); }
        return out;
      }
      if (a === 'login') return login(req);
      if (a === 'claimAdmin') return claimAdmin(req);

      var user = verifyToken(req.token);
      switch (a) {
        case 'bootstrap': return bootstrap(user);
        case 'saveExhibition': return saveExhibition(req, user);
        case 'readCard': return readCardAction(req);
        case 'checkDuplicate': return checkDuplicate(req);
        case 'saveEntry': return saveEntry(req, user);
        case 'recentEntries': return recentEntries(req);
        case 'summary': return summary(req);
        case 'saveTemplates': return saveTemplates(req, user);
        case 'retryContacts': requireAdmin(user); return retryContacts(req.limit);
        case 'saveGeminiKey': return saveGeminiKey(req, user);
        default: throw err('bad_request', 'Unknown action: ' + a);
      }
    }

    function handle(req) {
      try {
        if (!req || typeof req !== 'object') throw err('bad_request', 'Bad request');
        var data = route(req);
        data.ok = true;
        return data;
      } catch (e) {
        var known = !!e.code;
        if (!known && d.log) d.log('Unexpected error: ' + (e && e.stack || e));
        return { ok: false, error: e.code || 'server_error', message: known ? e.message : 'Something went wrong on the server: ' + (e && e.message || e) };
      }
    }

    return {
      handle: handle,
      retryContacts: retryContacts,
      settings: settings,
      contactRows: contactRows,
      makeToken: makeToken
    };
  }

  return {
    CATEGORIES: CATEGORIES, SHEETS: SHEETS, HEADERS: HEADERS, DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    DEFAULT_TAGS: DEFAULT_TAGS, FIELD_COLS: FIELD_COLS,
    err: err, category: category, normalizePhone: normalizePhone, splitPhones: splitPhones, last10: last10,
    isIndianMobile: isIndianMobile, normalizeFields: normalizeFields, fillEmpty: fillEmpty, splitName: splitName,
    buildGeminiRequest: buildGeminiRequest, parseGeminiResponse: parseGeminiResponse,
    defaultTemplate: defaultTemplate, fillTemplate: fillTemplate, firstNameOf: firstNameOf, waLink: waLink,
    contactNote: contactNote, contactLabels: contactLabels, buildPerson: buildPerson,
    followupsDue: followupsDue, buildDigest: buildDigest, toYmd: toYmd, ymdIST: ymdIST, stampIST: stampIST,
    addDaysYmd: addDaysYmd, createApi: createApi
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = EC;
