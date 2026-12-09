/**
 * Expo Cards - real Google services wired into the core logic (Logic.js).
 */

function props_() { return PropertiesService.getScriptProperties(); }

function spreadsheet_() {
  var id = props_().getProperty('SPREADSHEET_ID');
  if (!id) throw EC.err('not_setup', 'The server is not set up yet. Run setup() in Apps Script first.');
  return SpreadsheetApp.openById(id);
}

/** A sheet tab as a simple table of objects keyed by header. Each row carries _row (sheet row number). */
function sheetTable_(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh) throw EC.err('not_setup', 'Sheet tab "' + name + '" is missing. Run setup() again.');
  var headersCache = null;
  function headers() {
    if (!headersCache) {
      var lastCol = Math.max(sh.getLastColumn(), 1);
      headersCache = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
    }
    return headersCache;
  }
  return {
    all: function () {
      var lastRow = sh.getLastRow();
      if (lastRow < 2) return [];
      var h = headers();
      var values = sh.getRange(2, 1, lastRow - 1, h.length).getValues();
      var out = [];
      values.forEach(function (r, i) {
        var o = { _row: i + 2 };
        var any = false;
        h.forEach(function (k, j) { if (k) { o[k] = r[j]; if (r[j] !== '') any = true; } });
        if (any) out.push(o);
      });
      return out;
    },
    append: function (obj) {
      var h = headers();
      sh.appendRow(h.map(function (k) { return obj[k] === undefined || obj[k] === null ? '' : obj[k]; }));
      return sh.getLastRow();
    },
    update: function (rowNum, obj) {
      var h = headers();
      Object.keys(obj).forEach(function (k) {
        var c = h.indexOf(k);
        if (c >= 0) sh.getRange(rowNum, c + 1).setValue(obj[k] === undefined || obj[k] === null ? '' : obj[k]);
      });
    }
  };
}

function folderIdFromUrl_(url) {
  var m = String(url || '').match(/[-\w]{25,}/);
  return m ? m[0] : '';
}

function childFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function rootFolder_() {
  var id = props_().getProperty('ROOT_FOLDER_ID');
  if (!id) throw EC.err('not_setup', 'Run setup() first.');
  return DriveApp.getFolderById(id);
}

var DriveSvc_ = {
  ensureExpoFolder: function (name) {
    var f = childFolder_(rootFolder_(), name);
    EC.CATEGORIES.forEach(function (c) { childFolder_(f, c.label); });
    return f.getUrl();
  },
  saveImage: function (expoFolderUrl, subfolder, fileName, b64, mime) {
    var expo = DriveApp.getFolderById(folderIdFromUrl_(expoFolderUrl));
    var sub = childFolder_(expo, subfolder);
    var blob = Utilities.newBlob(Utilities.base64Decode(b64), mime || 'image/jpeg', fileName);
    return sub.createFile(blob).getUrl();
  }
};

// ------------------------------------------------------------ Google Contacts
// Uses the People API advanced service (Services > People API). ContactsApp is shut down.

function labelCache_() {
  try { return JSON.parse(props_().getProperty('LABEL_CACHE') || '{}'); } catch (e) { return {}; }
}
function saveLabelCache_(c) { props_().setProperty('LABEL_CACHE', JSON.stringify(c)); }

function findOrCreateLabel_(name) {
  var cache = labelCache_();
  if (cache[name]) return cache[name];
  var pageToken = null, found = null;
  do {
    var res = People.ContactGroups.list({ pageSize: 1000, pageToken: pageToken });
    (res.contactGroups || []).forEach(function (g) {
      if (!found && (g.name === name || g.formattedName === name)) found = g.resourceName;
    });
    pageToken = res.nextPageToken;
  } while (!found && pageToken);
  if (!found) found = People.ContactGroups.create({ contactGroup: { name: name } }).resourceName;
  cache[name] = found;
  saveLabelCache_(cache);
  return found;
}

var ContactsSvc_ = {
  create: function (person) {
    return People.People.createContact(person).resourceName;
  },
  addToLabels: function (resourceName, names) {
    names.forEach(function (n) {
      var group = findOrCreateLabel_(n);
      try {
        People.ContactGroups.Members.modify({ resourceNamesToAdd: [resourceName] }, group);
      } catch (e) {
        // Label may have been deleted in Google Contacts: forget it and try once more.
        var c = labelCache_(); delete c[n]; saveLabelCache_(c);
        People.ContactGroups.Members.modify({ resourceNamesToAdd: [resourceName] }, findOrCreateLabel_(n));
      }
    });
  },
  appendNote: function (resourceName, text) {
    var p = People.People.get(resourceName, { personFields: 'biographies' });
    var cur = (p.biographies && p.biographies[0] && p.biographies[0].value) || '';
    People.People.updateContact(
      { etag: p.etag, biographies: [{ value: cur ? cur + '\n\n' + text : text, contentType: 'TEXT_PLAIN' }] },
      resourceName, { updatePersonFields: 'biographies' });
  }
};

// --------------------------------------------------------------------- Gemini

function geminiReadCard_(images) {
  var key = props_().getProperty('GEMINI_API_KEY');
  if (!key) throw EC.err('bad_key', 'Card reading is not set up (GEMINI_API_KEY missing). Fields are editable.');
  var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + CONFIG.GEMINI_MODEL + ':generateContent';
  var body = EC.buildGeminiRequest(images, CONFIG.GEMINI_TEMPERATURE);
  var res;
  try {
    res = UrlFetchApp.fetch(url, {
      method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': key },
      payload: JSON.stringify(body), muteHttpExceptions: true
    });
  } catch (e) {
    throw EC.err('gemini_busy', 'Could not reach the card reading service. Try again.');
  }
  return EC.parseGeminiResponse(res.getResponseCode(), res.getContentText());
}

// ------------------------------------------------------------------ deps

function realDeps_() {
  var ss = null;
  var tables = {};
  function db() {
    if (!ss) ss = spreadsheet_();
    return ss;
  }
  return {
    db: { table: function (name) { if (!tables[name]) tables[name] = sheetTable_(db(), name); return tables[name]; } },
    drive: DriveSvc_,
    contacts: ContactsSvc_,
    readCard: geminiReadCard_,
    hmac: function (s) {
      var secret = props_().getProperty('HMAC_SECRET');
      if (!secret) throw EC.err('not_setup', 'HMAC_SECRET missing. Run setup() again.');
      return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(s, secret)).replace(/=+$/, '');
    },
    b64e: function (s) { return Utilities.base64EncodeWebSafe(s, Utilities.Charset.UTF_8).replace(/=+$/, ''); },
    b64d: function (s) {
      while (s.length % 4) s += '=';
      return Utilities.newBlob(Utilities.base64DecodeWebSafe(s)).getDataAsString('UTF-8');
    },
    props: { get: function (k) { return props_().getProperty(k); }, set: function (k, v) { props_().setProperty(k, v); } },
    cache: (function () {
      var c = CacheService.getScriptCache();
      return { get: function (k) { return c.get(k); }, put: function (k, v, s) { c.put(k, v, s); }, remove: function (k) { c.remove(k); } };
    })(),
    withLock: function (fn) {
      var lock = LockService.getScriptLock();
      if (!lock.tryLock(25000)) throw EC.err('busy', 'Server is busy. It will retry.');
      try { return fn(); } finally { lock.releaseLock(); }
    },
    now: function () { return new Date(); },
    uuid: function () { return Utilities.getUuid(); },
    log: function (m) { console.error(m); }
  };
}

/** Run from the editor: creates Google Contacts for rows where it failed earlier. */
function retryFailedContacts() {
  var res = EC.createApi(realDeps_()).retryContacts(200);
  Logger.log('Contacts created: ' + res.created + ', still failing: ' + res.failed);
  return res;
}
